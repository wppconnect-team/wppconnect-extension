import type { Message } from "types/Message";

const DATABASE_NAME = "WppconnectMessagesDB";
const MESSAGE_STORE_NAME = "WppconnectMessagesStore";

export class AsyncStorageManager {
    private database: IDBDatabase | null = null;

    async retrieveMessage(hash: number) {
        if (!this.database) this.database = await this.initializeDatabase();

        return new Promise<{ hash: string; message: Pick<Message, 'message' | 'attachment' | 'buttons'> }>((resolve, reject) => {
            const transaction = this.database!.transaction([MESSAGE_STORE_NAME], 'readonly');
            const messageStore = transaction.objectStore(MESSAGE_STORE_NAME);
            const request = messageStore.get(hash);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => resolve(request.result);
        });
    }

    async storeMessage(messageData: Pick<Message, 'message' | 'attachment' | 'buttons'>, hash?: number) {
        if (!this.database) this.database = await this.initializeDatabase();

        return new Promise<void>((resolve, reject) => {
            const transaction = this.database!.transaction([MESSAGE_STORE_NAME], 'readwrite');
            const messageStore = transaction.objectStore(MESSAGE_STORE_NAME);

            hash = hash || AsyncStorageManager.calculateMessageHash(messageData);

            const request = messageStore.add({
                hash, message: {
                    message: messageData.message,
                    attachment: messageData.attachment,
                    buttons: messageData.buttons
                }
            });

            request.onerror = () => {
                if (request.error?.name === 'ConstraintError')
                    resolve();
                else
                    reject(request.error);
            };
            request.onsuccess = () => resolve();
        });
    }

    private async initializeDatabase() {
        return new Promise<IDBDatabase>((resolve, reject) => {
            const openRequest = indexedDB.open(DATABASE_NAME, 1);

            openRequest.onerror = () => reject(openRequest.error);
            openRequest.onsuccess = () => resolve(openRequest.result);
            openRequest.onupgradeneeded = (event) => {
                const database = (event.target as IDBOpenDBRequest).result;
                if (!database.objectStoreNames.contains(MESSAGE_STORE_NAME)) {
                    database.createObjectStore(MESSAGE_STORE_NAME, { keyPath: "hash" });
                }
            };
        });
    }

    async clearDatabase() {
        if (!this.database) this.database = await this.initializeDatabase();

        return new Promise<void>((resolve, reject) => {
            const transaction = this.database!.transaction([MESSAGE_STORE_NAME], 'readwrite');
            const messageStore = transaction.objectStore(MESSAGE_STORE_NAME);
            const clearRequest = messageStore.clear();

            clearRequest.onerror = () => reject(clearRequest.error);
            clearRequest.onsuccess = () => resolve();
        });
    }

    static calculateMessageHash(messageData: Pick<Message, 'message' | 'attachment' | 'buttons'>): number {
        const serialized = JSON.stringify({
            message: messageData.message,
            attachment: {
                name: messageData.attachment?.name,
                lastModified: messageData.attachment?.lastModified,
                type: messageData.attachment?.type
            },
            buttons: messageData.buttons
        });
        const fnv1a = (seed: number) => {
            let hash = seed;
            for (let i = 0; i < serialized.length; i++) {
                hash ^= serialized.charCodeAt(i);
                hash = Math.imul(hash, 0x01000193);
            }
            return hash >>> 0;
        };
        // Two independent 32-bit FNV-1a passes combined into a 53-bit safe integer.
        // The previous char-code sum collided for any two messages with the same characters in a different order.
        const high = fnv1a(0x811c9dc5);
        const low = fnv1a(0x9e3779b9);
        return high * 0x200000 + (low & 0x1fffff);
    }
}

const storageManager = new AsyncStorageManager();

export default storageManager;