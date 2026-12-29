export type PollerTimerHandle = unknown;

export type PollerTimers = {
  setTimeout: (callback: () => void, delayMs: number) => PollerTimerHandle;
  clearTimeout: (handle: PollerTimerHandle) => void;
};

export type SingleFlightPollerOptions<TaskResult = void> = {
  task: () => Promise<TaskResult> | TaskResult;
  getDelayMs: (lastResult: TaskResult | undefined) => number;
  timers?: PollerTimers;
  onError?: (error: unknown) => void;
};

export type SingleFlightPoller = {
  start: () => void;
  stop: () => void;
  trigger: () => void;
  isRunning: () => boolean;
};

export const ACTIVE_POLL_DELAY_MS = 500;
export const IDLE_POLL_DELAY_MS = 5000;
export const LOGS_POLL_DELAY_MS = 30000;
export const SCHEDULED_POLL_DELAY_MS = 15000;

export function getStatusPollDelayMs(isProcessing: boolean): number {
  return isProcessing ? ACTIVE_POLL_DELAY_MS : IDLE_POLL_DELAY_MS;
}

const defaultTimers: PollerTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: handle => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)
};

/**
 * Runs a refresh task at most once at a time, waits for it to settle before
 * scheduling the next run, and coalesces concurrent trigger calls into one
 * follow-up run. This prevents slow extension messages from piling up behind
 * a short interval and prevents stale responses from overtaking newer ones.
 */
export function createSingleFlightPoller<TaskResult = void>({
  task,
  getDelayMs,
  timers = defaultTimers,
  onError
}: SingleFlightPollerOptions<TaskResult>): SingleFlightPoller {
  let active = false;
  let running = false;
  let timerHandle: PollerTimerHandle;
  let hasTimer = false;
  let rerunRequested = false;
  let generation = 0;
  let latestResult: TaskResult | undefined;

  const clearScheduled = () => {
    if (!hasTimer) return;
    timers.clearTimeout(timerHandle);
    hasTimer = false;
    timerHandle = undefined;
  };

  const schedule = (runGeneration: number) => {
    if (!active || runGeneration !== generation) return;
    clearScheduled();
    hasTimer = true;
    timerHandle = timers.setTimeout(() => {
      hasTimer = false;
      timerHandle = undefined;
      if (!active || runGeneration !== generation) return;
      void run(runGeneration);
    }, Math.max(0, getDelayMs(latestResult)));
  };

  const run = async (runGeneration: number): Promise<void> => {
    if (!active || runGeneration !== generation || running) return;
    running = true;
    let failure: unknown;
    let failed = false;
    try {
      latestResult = await task();
    } catch (error) {
      failure = error;
      failed = true;
    } finally {
      running = false;
    }
    if (failed && active && runGeneration === generation) {
      onError?.(failure);
    }
    if (!active) return;
    if (runGeneration !== generation) {
      rerunRequested = false;
      void run(generation);
      return;
    }
    if (rerunRequested) {
      rerunRequested = false;
      void run(runGeneration);
      return;
    }
    schedule(runGeneration);
  };

  return {
    start() {
      if (active) return;
      active = true;
      generation += 1;
      rerunRequested = false;
      clearScheduled();
      void run(generation);
    },
    stop() {
      active = false;
      generation += 1;
      rerunRequested = false;
      clearScheduled();
    },
    trigger() {
      if (!active) return;
      if (running) {
        rerunRequested = true;
        return;
      }
      clearScheduled();
      void run(generation);
    },
    isRunning() {
      return running;
    }
  };
}
