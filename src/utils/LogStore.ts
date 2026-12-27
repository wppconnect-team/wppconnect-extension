import type Log from '../types/Log';

export const MAX_STORED_LOGS = 300;

export type LogStorageAdapter = {
    getLogs: () => Promise<Log[]>;
    setLogs: (logs: Log[]) => Promise<void>;
};

export function createLogStore({ getLogs, setLogs }: LogStorageAdapter, limit = MAX_STORED_LOGS) {
    let pendingWrite: Promise<void> = Promise.resolve();
    const maxEntries = limit > 0 ? limit : MAX_STORED_LOGS;

    return {
        append(entry: Log): Promise<Log[]> {
            const write = pendingWrite.then(async () => {
                const current = await getLogs();
                const next = [...(Array.isArray(current) ? current : []), entry].slice(-maxEntries);
                await setLogs(next);
                return next;
            });
            // Keep the chain alive after a failed read or write so later logs are not dropped.
            pendingWrite = write.then(() => undefined, () => undefined);
            return write;
        }
    };
}
