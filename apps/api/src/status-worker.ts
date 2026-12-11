import type { Status } from './levels.js';
import type { StatusStore } from './status-store.js';

// The worker only needs error(), so tests pass a spy and the server passes app.log.
export interface WorkerLog {
  error(obj: object, msg: string): void;
}

export interface StatusWorkerDeps {
  // Computes the status at the given time. The worker only schedules it and saves the result.
  readStatus: (now: Date) => Promise<Status>;
  intervalMs: number;
  log: WorkerLog;
  // Where each pass leaves its result. The routes read it from the same store.
  store: StatusStore;
  // Hears the result of each pass, so the metrics can count it. It must not throw.
  onPass?: (result: 'ok' | 'error') => void;
}

export interface StatusWorker {
  runOnce(): Promise<void>;
  start(): void;
  // Stops the interval and waits for a pass in flight, so the pool can close right after.
  stop(): Promise<void>;
}

// One pass: read, save. A failure keeps the last snapshot: a stale status is better than none,
// and the next pass retries.
async function runPass({
  readStatus,
  log,
  store,
  onPass
}: Pick<StatusWorkerDeps, 'readStatus' | 'log' | 'store' | 'onPass'>) {
  let result: 'ok' | 'error' = 'ok';
  try {
    await store.set(await readStatus(new Date()));
  } catch (err) {
    result = 'error';
    log.error({ err }, 'status pass failed');
  }
  onPass?.(result);
}

// createStatusWorker recalculates every pair in one pass (R1) and saves the result in the status store.
// GET /status reads that snapshot, so requests never wait for the database.
export function createStatusWorker(deps: StatusWorkerDeps): StatusWorker {
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> | undefined;

  // A slow database must not stack passes, so a tick is skipped while one is still running.
  function runOnce(): Promise<void> {
    inFlight ??= runPass(deps).finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      timer = setInterval(() => void runOnce(), deps.intervalMs);
      void runOnce();
    },
    async stop() {
      clearInterval(timer);
      timer = undefined;
      await inFlight;
    }
  };
}
