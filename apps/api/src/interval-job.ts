export interface IntervalJob {
  runOnce(): Promise<void>;
  start(): void;
  // Stops the interval and waits for a pass in flight, so the pool can close right after.
  stop(): Promise<void>;
}

// createIntervalJob runs `pass` at start and then once per interval, inside the API process (D1).
// The status worker and the maintenance job share it. `pass` must catch its own errors: a pass that
// throws would leave an unhandled rejection behind.
export function createIntervalJob(pass: () => Promise<void>, intervalMs: number): IntervalJob {
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;

  // A slow database must not stack passes, so a tick is skipped while one is still running.
  function runOnce(): Promise<void> {
    inFlight ??= pass().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => void runOnce(), intervalMs);
      void runOnce();
    },
    async stop() {
      clearInterval(timer);
      timer = undefined;
      await inFlight;
    }
  };
}
