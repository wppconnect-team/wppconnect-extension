import type Log from '../types/Log';

export const MAX_STORED_LOGS = 300;
const LOG_LOCK_NAME = 'wppconnect-extension:logs';

export type LogStorageAdapter = {
    getLogs: () => Promise<Log[]>;
    setLogs: (logs: Log[]) => Promise<void>;
};

export type LogRunExclusive = <T>(name: string, callback: () => Promise<T>) => Promise<T>;

export type ChromeStorageAreaLike = {
    get: (keys: Record<string, unknown>, callback: (items: Record<string, unknown>) => void) => void;
    set: (items: Record<string, unknown>, callback: () => void) => void | Promise<void>;
};

export type ChromeRuntimeErrorLike = { message?: string } | undefined;

const defaultRunExclusive: LogRunExclusive = (name, callback) => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return callback();
    return locks.request(name, () => callback());
};

export function createLogStorage(
    area: ChromeStorageAreaLike,
    getLastError: () => ChromeRuntimeErrorLike,
    key = 'logs'
): LogStorageAdapter {
    const lastErrorToError = (fallback: string) => {
        const lastError = getLastError();
        return lastError ? new Error(lastError.message || fallback) : undefined;
    };

    return {
        getLogs: () => new Promise<Log[]>((resolve, reject) => {
            try {
                area.get({ [key]: [] }, data => {
                    const storageError = lastErrorToError('Failed to read logs.');
                    if (storageError) {
                        reject(storageError);
                        return;
                    }
                    const logs = data?.[key];
                    resolve(Array.isArray(logs) ? logs as Log[] : []);
                });
            } catch (error) {
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        }),
        setLogs: logs => new Promise<void>((resolve, reject) => {
            let settled = false;
            const finish = (error?: Error) => {
                if (settled) return;
                settled = true;
                if (error) reject(error);
                else resolve();
            };
            try {
                const result = area.set({ [key]: logs }, () => {
                    finish(lastErrorToError('Failed to save logs.'));
                });
                if (result && typeof result.then === 'function') {
                    void result.catch(error => finish(error instanceof Error ? error : new Error(String(error))));
                }
            } catch (error) {
                finish(error instanceof Error ? error : new Error(String(error)));
            }
        })
    };
}

export function createLogStore(
    { getLogs, setLogs }: LogStorageAdapter,
    limit = MAX_STORED_LOGS,
    runExclusive: LogRunExclusive = defaultRunExclusive
) {
    let pendingWrite: Promise<void> = Promise.resolve();
    const maxEntries = limit > 0 ? limit : MAX_STORED_LOGS;

    return {
        append(entry: Log): Promise<Log[]> {
            const write = pendingWrite.then(() => runExclusive(LOG_LOCK_NAME, async () => {
                const current = await getLogs();
                const next = [...(Array.isArray(current) ? current : []), entry].slice(-maxEntries);
                await setLogs(next);
                return next;
            }));
            // Keep the chain alive after a failed read or write so later logs are not dropped.
            pendingWrite = write.then(() => undefined, () => undefined);
            return write;
        }
    };
}

export const APPEND_LOG_MESSAGE_TYPE = 'WPPCONNECT_APPEND_LOG';

export type AppendLogMessage = {
    type: typeof APPEND_LOG_MESSAGE_TYPE;
    log: Log;
};

export type AppendLogResponse =
    | { ok: true; logs: Log[] }
    | { ok: false; error: string };

type LogAppender = {
    append: (entry: Log) => Promise<Log[]>;
};

function isAppendLogMessage(message: unknown): message is AppendLogMessage {
    if (!message || typeof message !== 'object') return false;
    const candidate = message as { type?: unknown; log?: unknown };
    if (candidate.type !== APPEND_LOG_MESSAGE_TYPE || !candidate.log || typeof candidate.log !== 'object') return false;
    const log = candidate.log as Partial<Log>;
    return typeof log.level === 'number' && typeof log.message === 'string';
}

export function createLogAppendHandler(store: LogAppender) {
    return (message: unknown, sendResponse: (response: AppendLogResponse) => void): boolean => {
        if (!isAppendLogMessage(message)) return false;
        void store.append(message.log).then(
            logs => sendResponse({ ok: true, logs }),
            error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
        );
        return true;
    };
}

export function createLogClient(runtime: { sendMessage: (message: AppendLogMessage) => Promise<unknown> }) {
    return {
        async append(log: Log): Promise<Log[]> {
            const response = await runtime.sendMessage({ type: APPEND_LOG_MESSAGE_TYPE, log });
            if (!response || typeof response !== 'object' || (response as { ok?: unknown }).ok !== true) {
                const error = response && typeof response === 'object' && typeof (response as { error?: unknown }).error === 'string'
                    ? (response as { error: string }).error
                    : 'Failed to append log.';
                throw new Error(error);
            }
            const logs = (response as { logs?: unknown }).logs;
            return Array.isArray(logs) ? logs as Log[] : [];
        }
    };
}
