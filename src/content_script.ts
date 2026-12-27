import AsyncChromeMessageManager from './utils/AsyncChromeMessageManager';
import type ChromeMessageContentTypes from './types/ChromeMessageContentTypes';
import type Log from './types/Log';
import type { Message } from './types/Message';
import type { ScheduledExecution } from './types/ScheduledExecution';
import { ChromeMessageTypes } from './types/ChromeMessageTypes';
import { createLogStore } from './utils/LogStore';

const ContentScriptMessageManager = new AsyncChromeMessageManager('contentScript');
const SCHEDULED_EXECUTIONS_KEY = 'scheduledExecutions';
const SCHEDULE_RESPONSE_TIMEOUT_MS = 60000;
const scheduledTimers: Record<string, number> = {};

type MessageType = Extract<keyof ChromeMessageContentTypes, string>;

type MessageData<K extends MessageType> = {
  source: 'Wppconnect';
  type: K;
  payload: ChromeMessageContentTypes[K]['payload'];
};

type MessageDataResponse<K extends MessageType> = {
  source: 'Wppconnect';
  type: `${K}_RESPONSE`;
  payload: ChromeMessageContentTypes[K]['response'];
};

function executionDetailsFromSchedule(execution: ScheduledExecution): Log['executionDetails'] {
  return {
    label: execution.label,
    status: execution.status,
    target: execution.target,
    scheduledAt: execution.scheduledAt,
    createdAt: execution.createdAt,
    updatedAt: execution.updatedAt,
    payload: execution.payload,
    result: execution.result,
    error: execution.error
  };
}

function deliverWebhookLog(log: Log) {
  chrome.storage.local.get<{ webhookEnabled: boolean; webhookUrl: string; webhookSecret: string }>({ webhookEnabled: false, webhookUrl: '', webhookSecret: '' }, async data => {
    if (!data.webhookEnabled || !data.webhookUrl) return;

    const payload = JSON.stringify({
      source: 'wppconnect-extension',
      event: 'log.created',
      timestamp: new Date().toISOString(),
      log
    });

    try {
      await fetch(data.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(data.webhookSecret ? { 'X-Wppconnect-Secret': data.webhookSecret } : {})
        },
        body: payload
      });
    } catch (error) {
      try {
        await fetch(data.webhookUrl, { method: 'POST', mode: 'no-cors', body: payload });
      } catch (fallbackError) {
        // Webhooks must not interrupt the content script.
      }
    }
  });
}

const logStorage = createLogStore({
  getLogs: () => new Promise<Log[]>((resolve) => {
    chrome.storage.local.get<{ logs: Log[] }>({ logs: [] }, data => {
      resolve(Array.isArray(data.logs) ? data.logs : []);
    });
  }),
  setLogs: logs => new Promise<void>((resolve) => {
    chrome.storage.local.set({ logs }, () => resolve());
  })
});

function addLog({ id, level, message, attachment = false, contact, executionDetails }: Log) {
  const nextLog: Log = {
    id: id || `log-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    level,
    message,
    attachment,
    contact,
    date: new Date().toLocaleString(),
    executionDetails
  };
  deliverWebhookLog(nextLog);
  return logStorage.append(nextLog).then(() => undefined, (error) => {
    console.error('Wppconnect.addLog', error);
  });
}

function getScheduledExecutions(): Promise<ScheduledExecution[]> {
  return new Promise(resolve => {
    chrome.storage.local.get<{ scheduledExecutions: ScheduledExecution[] }>({ [SCHEDULED_EXECUTIONS_KEY]: [] }, data => {
      resolve(data[SCHEDULED_EXECUTIONS_KEY] || []);
    });
  });
}

function setScheduledExecutions(executions: ScheduledExecution[]): Promise<void> {
  return new Promise(resolve => {
    chrome.storage.local.set({ [SCHEDULED_EXECUTIONS_KEY]: executions }, resolve);
  });
}

async function updateScheduledExecution(id: string, patch: Partial<ScheduledExecution>) {
  const executions = await getScheduledExecutions();
  const updated = executions.map(execution => execution.id === id
    ? { ...execution, ...patch, updatedAt: Date.now() }
    : execution);
  await setScheduledExecutions(updated);
  return updated;
}

function sendWebpageMessage<K extends MessageType>(
  type: K,
  payload: ChromeMessageContentTypes[K]['payload'],
  timeoutMs = SCHEDULE_RESPONSE_TIMEOUT_MS
): Promise<ChromeMessageContentTypes[K]['response']> {
  const message: MessageData<K> = { source: 'Wppconnect', type, payload };

  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      window.removeEventListener('message', responseListener);
      reject(new Error(`Wppconnect message timeout: ${type}`));
    }, timeoutMs);

    const responseListener = (event: MessageEvent<MessageDataResponse<K>>) => {
      if (
        event.source === window &&
        event.origin === window.location.origin &&
        event.data.source === 'Wppconnect' &&
        event.data.type === `${type}_RESPONSE`
      ) {
        window.clearTimeout(timeoutId);
        window.removeEventListener('message', responseListener);
        resolve(event.data.payload);
      }
    };

    window.addEventListener('message', responseListener);
    window.postMessage(message, window.location.origin);
  });
}

function getBulkQueueTimeoutMs(messages: Message[]) {
  const delaySeconds = Math.max(...messages.map(message => Number(message.delay) || 0), 0);
  const delayBudgetMs = delaySeconds * 1000 * Math.max(messages.length - 1, 0);
  const sendBudgetMs = Math.max(60000, messages.length * 45000);

  return Math.min(30 * 60 * 1000, delayBudgetMs + sendBudgetMs + 60000);
}

async function executeScheduledExecution(execution: ScheduledExecution) {
  const latest = await getScheduledExecutions();
  const current = latest.find(item => item.id === execution.id);
  if (!current || current.status !== 'scheduled') return;

  const runningExecution = { ...execution, status: 'running' as const, error: undefined, updatedAt: Date.now() };
  await updateScheduledExecution(execution.id, { status: 'running', error: undefined });
  addLog({
    level: 2,
    message: `Agendamento iniciado: ${execution.label}`,
    attachment: false,
    contact: execution.target,
    executionDetails: executionDetailsFromSchedule(runningExecution)
  });

  let result: unknown;
  try {
    const payload = execution.payload;

    if (payload.kind === 'wajs') {
      result = await sendWebpageMessage(ChromeMessageTypes.WAJS_LAB_EXECUTE, payload.labPayload);
      const response = result as ChromeMessageContentTypes[ChromeMessageTypes.WAJS_LAB_EXECUTE]['response'];
      if (!response.ok) throw new Error(response.error || 'Falha ao executar ação agendada.');
    } else if (payload.kind === 'archiveChats') {
      result = await sendWebpageMessage(ChromeMessageTypes.ARCHIVE_ALL_CHATS, { delayMs: payload.delayMs });
    } else {
      const batchId = execution.id;
      const messages: Message[] = payload.contacts.map(contact => ({
        contact,
        message: payload.message,
        attachment: payload.attachment,
        buttons: payload.buttons,
        delay: payload.delay,
        batchId
      }));
      const timeoutMs = getBulkQueueTimeoutMs(messages);

      for (const message of messages) {
        result = await sendWebpageMessage(ChromeMessageTypes.SEND_MESSAGE, message);
      }

      const queueStatus = await sendWebpageMessage(
        ChromeMessageTypes.WAIT_QUEUE_IDLE,
        { timeoutMs, batchId },
        timeoutMs + 10000
      );
      result = {
        queuedItems: messages.length,
        queueStatus
      };

      if (queueStatus.isProcessing) {
        throw new Error('Tempo limite aguardando a fila de envio terminar.');
      }
      if (queueStatus.failedItems > 0) {
        throw new Error(`${queueStatus.failedItems} mensagem(ns) falharam no envio agendado.`);
      }
    }

    const completedExecution = { ...execution, status: 'completed' as const, result, error: undefined, updatedAt: Date.now() };
    await updateScheduledExecution(execution.id, { status: 'completed', result });
    addLog({
      level: 3,
      message: `Agendamento executado: ${execution.label}`,
      attachment: false,
      contact: execution.target,
      executionDetails: executionDetailsFromSchedule(completedExecution)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failedExecution = { ...execution, status: 'failed' as const, result, error: message, updatedAt: Date.now() };
    await updateScheduledExecution(execution.id, { status: 'failed', result, error: message });
    addLog({
      level: 1,
      message: `Agendamento falhou: ${execution.label} - ${message}`,
      attachment: false,
      contact: execution.target,
      executionDetails: executionDetailsFromSchedule(failedExecution)
    });
  }
}

function clearScheduledTimers() {
  Object.values(scheduledTimers).forEach(timer => window.clearTimeout(timer));
  Object.keys(scheduledTimers).forEach(id => delete scheduledTimers[id]);
}

async function refreshScheduledTimers() {
  clearScheduledTimers();
  const executions = await getScheduledExecutions();
  executions
    .filter(execution => execution.status === 'scheduled')
    .forEach(execution => {
      const delay = Math.max(0, execution.scheduledAt - Date.now());
      scheduledTimers[execution.id] = window.setTimeout(() => {
        delete scheduledTimers[execution.id];
        void executeScheduledExecution(execution);
      }, delay);
    });
}

ContentScriptMessageManager.addHandler(ChromeMessageTypes.ADD_LOG, (log) => {
  try {
    addLog(log);
    return true;
  } catch (error) {
    return false;
  }
});

ContentScriptMessageManager.addHandler(ChromeMessageTypes.SCHEDULE_EXECUTION, async (execution) => {
  const executions = await getScheduledExecutions();
  const nextExecution = { ...execution, status: 'scheduled' as const, updatedAt: Date.now() };
  await setScheduledExecutions([...executions.filter(item => item.id !== execution.id), nextExecution]);
  await refreshScheduledTimers();
  addLog({
    level: 2,
    message: `Agendado: ${nextExecution.label}`,
    attachment: false,
    contact: nextExecution.target,
    executionDetails: executionDetailsFromSchedule(nextExecution)
  });
  return nextExecution;
});

ContentScriptMessageManager.addHandler(ChromeMessageTypes.LIST_SCHEDULED_EXECUTIONS, () => getScheduledExecutions());

ContentScriptMessageManager.addHandler(ChromeMessageTypes.CANCEL_SCHEDULED_EXECUTION, async ({ id }) => {
  if (scheduledTimers[id]) {
    window.clearTimeout(scheduledTimers[id]);
    delete scheduledTimers[id];
  }

  const executions = await updateScheduledExecution(id, { status: 'cancelled' });
  const cancelled = executions.find(execution => execution.id === id);
  if (cancelled) addLog({
    level: 2,
    message: `Agendamento cancelado: ${cancelled.label}`,
    attachment: false,
    contact: cancelled.target,
    executionDetails: executionDetailsFromSchedule(cancelled)
  });
  return executions;
});

void refreshScheduledTimers();
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes[SCHEDULED_EXECUTIONS_KEY]) {
    void refreshScheduledTimers();
  }
});
