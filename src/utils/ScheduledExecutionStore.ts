import type { ScheduledExecution } from '../types/ScheduledExecution';

export type ScheduledExecutionStorage = {
    getExecutions: () => Promise<ScheduledExecution[]>;
    setExecutions: (executions: ScheduledExecution[]) => Promise<void>;
};

export type RunExclusive = <T>(name: string, callback: () => Promise<T>) => Promise<T>;

const EXECUTION_LOCK_NAME = 'wppconnect-extension:scheduled-executions';

const defaultRunExclusive: RunExclusive = (name, callback) => {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return callback();
    return locks.request(name, () => callback());
};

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
