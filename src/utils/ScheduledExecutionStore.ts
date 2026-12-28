import type { ScheduledExecution } from '../types/ScheduledExecution';

export type ScheduledExecutionStorage = {
    getExecutions: () => Promise<ScheduledExecution[]>;
    setExecutions: (executions: ScheduledExecution[]) => Promise<void>;
};

export type RunExclusive = <T>(name: string, callback: () => Promise<T>) => Promise<T>;

export type ChromeStorageAreaLike = {
    get: (keys: Record<string, unknown>, callback: (items: Record<string, unknown>) => void) => void;
    set: (items: Record<string, unknown>, callback: () => void) => void | Promise<void>;
};

export type ChromeRuntimeErrorLike = { message?: string } | undefined;

const EXECUTION_LOCK_NAME = 'wppconnect-extension:scheduled-executions';

const defaultRunExclusive: RunExclusive = (name, callback) => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return callback();
    return locks.request(name, () => callback());
};

export function createScheduledExecutionStorage(
    area: ChromeStorageAreaLike,
    getLastError: () => ChromeRuntimeErrorLike,
    key: string
): ScheduledExecutionStorage {
    const lastErrorToError = (fallback: string) => {
        const lastError = getLastError();
        return lastError ? new Error(lastError.message || fallback) : undefined;
    };

    return {
        getExecutions: () => new Promise<ScheduledExecution[]>((resolve, reject) => {
            try {
                area.get({ [key]: [] }, data => {
                    const storageError = lastErrorToError('Failed to read scheduled executions.');
                    if (storageError) {
                        reject(storageError);
                        return;
                    }
                    const executions = data?.[key];
                    resolve(Array.isArray(executions) ? executions as ScheduledExecution[] : []);
                });
            } catch (error) {
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        }),
        setExecutions: executions => new Promise<void>((resolve, reject) => {
            let settled = false;
            const finish = (error?: Error) => {
                if (settled) return;
                settled = true;
                if (error) reject(error);
                else resolve();
            };
            try {
                const result = area.set({ [key]: executions }, () => {
                    finish(lastErrorToError('Failed to save scheduled executions.'));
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
export function createScheduledExecutionStore(
    { getExecutions, setExecutions }: ScheduledExecutionStorage,
    runExclusive: RunExclusive = defaultRunExclusive
) {
    const read = async () => {
        const executions = await getExecutions();
        return Array.isArray(executions) ? executions : [];
    };

    return {
        list(): Promise<ScheduledExecution[]> {
            return read();
        },

        schedule(execution: ScheduledExecution): Promise<ScheduledExecution> {
            return runExclusive(EXECUTION_LOCK_NAME, async () => {
                const current = await read();
                const next = [...current.filter(item => item.id !== execution.id), execution];
                await setExecutions(next);
                return execution;
            });
        },

        update(id: string, patch: Partial<ScheduledExecution>): Promise<ScheduledExecution[]> {
            return runExclusive(EXECUTION_LOCK_NAME, async () => {
                const current = await read();
                const updated = current.map(execution => execution.id === id
                    ? { ...execution, ...patch, updatedAt: Date.now() }
                    : execution);
                await setExecutions(updated);
                return updated;
            });
        },

        claim(id: string): Promise<ScheduledExecution | undefined> {
            return runExclusive(EXECUTION_LOCK_NAME, async () => {
                const current = await read();
                const target = current.find(execution => execution.id === id);
                if (!target || target.status !== 'scheduled') return undefined;

                const claimed: ScheduledExecution = {
                    ...target,
                    status: 'running',
                    error: undefined,
                    updatedAt: Date.now()
                };
                const updated = current.map(execution => execution.id === id ? claimed : execution);
                await setExecutions(updated);
                return claimed;
            });
        }
    };
}
