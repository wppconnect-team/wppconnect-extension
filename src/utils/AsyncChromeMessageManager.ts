import type ChromeMessageContentTypes from "../types/ChromeMessageContentTypes";

type MessageType = Extract<keyof ChromeMessageContentTypes, string>;

type MessageData<K extends MessageType> = {
  source: 'Wppconnect';
  type: K;
  payload: ChromeMessageContentTypes[K]["payload"];
  requestId?: string;
};

type MessageDataResponse<K extends MessageType> = {
  source: 'Wppconnect';
  type: `${K}_RESPONSE`;
  payload: ChromeMessageContentTypes[K]["response"];
  requestId?: string;
};

type MessageHandler<K extends MessageType> = (
  payload: ChromeMessageContentTypes[K]["payload"]
) => ChromeMessageContentTypes[K]["response"] | Promise<ChromeMessageContentTypes[K]["response"]>;

const MESSAGE_TIMEOUT_MS = 60000;
let nextRequestId = 0;

function createRequestId(type: string) {
  nextRequestId += 1;
  const randomPart = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${nextRequestId.toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `${type}-${randomPart}`;
}

export default class AsyncChromeMessageManager {
  private source: "popup" | "contentScript" | "webpage";

  constructor(source: "popup" | "contentScript" | "webpage") {
    this.source = source;
    if (this.source === "contentScript") {
      this.forwardMessagesFromWebpageToPopup();
      this.forwardResponsesFromPopupToWebpage();
    }
  }

  private forwardMessagesFromWebpageToPopup() {
    window.addEventListener("message", (event) => {
      if (
        event.source === window &&
        event.origin === window.location.origin &&
        event.data.source === 'Wppconnect' &&
        typeof event.data.type === 'string' &&
        event.data.type.endsWith('_RESPONSE')
      ) {
        void chrome.runtime.sendMessage(event.data).catch((error) => {
          if (!this.isReceivingEndError(error)) {
            console.error('Wppconnect.AsyncChromeMessageManager.forwardMessagesFromWebpageToPopup', error, event);
          }
          return;
        });
      }
    });
  }

  private forwardResponsesFromPopupToWebpage() {
    chrome.runtime.onMessage.addListener((message) => {
      if (message.source === 'Wppconnect') window.postMessage(message, window.location.origin);
    });
  }

  public addHandler<K extends MessageType>(type: K, handler: MessageHandler<K>) {
    try {
      if (this.source !== "webpage") {
        this.addExtensionMessageHandler(type, handler);
      }
      if (this.source !== "popup") {
        this.addWebpageMessageHandler(type, handler);
      }
    } catch (error) {
      console.error('Wppconnect.AsyncChromeMessageManager.addHandler', error);
    }
  }

  private addWebpageMessageHandler<K extends MessageType>(type: K, handler: MessageHandler<K>) {
    window.addEventListener("message", async (event) => {
      if (event.source === window && event.origin === window.location.origin && event.data.type === type && event.data.source === 'Wppconnect') {
        const requestId = event.data.requestId;
        try {
          const response = await handler(event.data.payload)
          window.postMessage({ source: 'Wppconnect', type: `${type}_RESPONSE`, payload: response, requestId }, window.location.origin);
        } catch (error) {
          console.error(`Wppconnect.AsyncChromeMessageManager.addWebpageMessageHandler ${type}_RESPONSE`, error);
        }
      }
    });
  }

  private addExtensionMessageHandler<K extends MessageType>(type: K, handler: MessageHandler<K>) {
    chrome.runtime.onMessage.addListener(async (message) => {
      if (message.source === 'Wppconnect' && message.type === type) {
        const requestId = message.requestId;
        try {
          const response = await handler(message.payload);
          void chrome.runtime.sendMessage({ source: 'Wppconnect', type: `${type}_RESPONSE`, payload: response, requestId }).catch((error) => {
            if (!this.isReceivingEndError(error)) {
              console.error(`Wppconnect.AsyncChromeMessageManager.addExtensionMessageHandler ${type}_RESPONSE`, error);
            }
          });
        } catch (error) {
          console.error(`Wppconnect.AsyncChromeMessageManager.addExtensionMessageHandler ${type}_RESPONSE`, error);
        }
      }
    });
  }

  public async sendMessage<K extends MessageType>(
    type: K,
    payload: ChromeMessageContentTypes[K]["payload"],
    timeoutMs = MESSAGE_TIMEOUT_MS
  ): Promise<ChromeMessageContentTypes[K]["response"]> {
    const requestId = createRequestId(type);
    const message: MessageData<K> = { source: 'Wppconnect', type, payload, requestId };

    return new Promise((resolve, reject) => {
      let removeWebpageListener = () => {};
      let timeoutId = 0;
      let runtimeListener: ((response: MessageDataResponse<K>) => void) | undefined;

      const cleanup = () => {
        clearTimeout(timeoutId);
        if (runtimeListener) chrome.runtime.onMessage.removeListener(runtimeListener);
        removeWebpageListener();
      };

      try {
        const listener = (response: MessageDataResponse<K>) => {
          if (response.source === 'Wppconnect' && response.type === `${type}_RESPONSE` && response.requestId === requestId) {
            cleanup();
            resolve(response.payload);
          }
        };
        runtimeListener = listener;

        timeoutId = window.setTimeout(() => {
          cleanup();
          reject(new Error(`Wppconnect message timeout: ${type}`));
        }, timeoutMs);

        if (this.source !== "popup") {
          removeWebpageListener = this.sendWebpageMessage(message, listener);
        }
        if (this.source !== "webpage") {
          this.sendExtensionMessage(message, listener, (error) => {
            cleanup();
            reject(error);
          });
        }
      } catch (error) {
        cleanup();
        console.error('Wppconnect.AsyncChromeMessageManager.sendMessage', error);
        reject(error);
      }
    });
  }

  private sendWebpageMessage<K extends MessageType>(
    message: MessageData<K>, listener: (response: MessageDataResponse<K>) => void
  ) {
    window.postMessage(message, window.location.origin);
    const responseListener = (event: MessageEvent) => {
      if (event.source === window && event.origin === window.location.origin && event.data.source === 'Wppconnect' && event.data.type === `${message.type}_RESPONSE` && event.data.requestId === message.requestId) {
        listener(event.data);
        window.removeEventListener("message", responseListener);
      }
    };
    window.addEventListener("message", responseListener);
    return () => window.removeEventListener("message", responseListener);
  }

  private sendExtensionMessage<K extends MessageType>(
    message: MessageData<K>,
    listener: (response: MessageDataResponse<K>) => void,
    reject: (error: Error) => void
  ) {
    chrome.runtime.onMessage.addListener(listener);

    if (this.source === "popup") {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (!tabs[0]?.id) {
          reject(new Error('Nenhuma aba ativa encontrada para conectar a extensão.'));
          return;
        }

        const response = chrome.tabs.sendMessage(tabs[0].id, message);
        void response.catch((error) => {
          reject(error instanceof Error ? error : new Error(String(error)));
        });
      });
    } else if (this.source === "contentScript") {
      void chrome.runtime.sendMessage(message).catch((error) => {
        console.error('Wppconnect.AsyncChromeMessageManager.sendExtensionMessage', error);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    }
  }

  private isReceivingEndError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('Receiving end does not exist') || message.includes('Could not establish connection');
  }
}
