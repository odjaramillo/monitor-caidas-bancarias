import type { Db } from './db.js';
import {
  BASELINE_LOOKBACK_DAYS,
  computeStatus,
  pairKey,
  WINDOW_MINUTES,
  type Bank,
  type Status
} from './levels.js';
import { listReportsSince, readHourlyHistory } from './reports-repository.js';
import type { StatusStore } from './status-store.js';

// The worker only needs error(), so tests pass a spy and the server passes app.log.
export interface WorkerLog {
  error(obj: object, msg: string): void;
}

export interface StatusWorkerDeps {
  db: Db;
  intervalMs: number;
  log: WorkerLog;
  // Where each pass leaves its result. The routes read it from the same store.
  store: StatusStore;
}

export interface StatusWorker {
  runOnce(): Promise<void>;
  start(): void;
  // Stops the interval and waits for a pass in flight, so the pool can close right after.
  stop(): Promise<void>;
}

// Reads what one pass needs: three queries, whatever the number of pairs. computeStatus does the counting.
async function readPassInputs(db: Db, now: Date) {
  const oldest = new Date(now.getTime() - WINDOW_MINUTES * 60_000);
  const [banks, reports, history] = await Promise.all([
    db.query<Bank>('select id, name from banks order by id'),
    listReportsSince(db, oldest),
    readHourlyHistory(db, {
      from: new Date(now.getTime() - BASELINE_LOOKBACK_DAYS * 86_400_000),
      to: new Date(now.getTime() - 3_600_000),
      at: now
    })
  ]);
  return { banks: banks.rows, reports, history };
}

type PassInputs = Awaited<ReturnType<typeof readPassInputs>>;

function statusFrom({ banks, reports, history }: PassInputs, now: Date): Status {
  const baselines = new Map(
    history.map((row) => [
      pairKey(row.origin, row.destination),
      { days: row.days, reports: row.reports }
    ])
  );
  return computeStatus({
    baselines,
    banks,
    reports,
    now
  });
}

// One pass: read, count, save. A failure keeps the last snapshot: a stale status is better than none,
// and the next pass retries.
async function runPass({ db, log, store }: Pick<StatusWorkerDeps, 'db' | 'log' | 'store'>) {
  const now = new Date();
  try {
    await store.set(statusFrom(await readPassInputs(db, now), now));
  } catch (err) {
    log.error({ err }, 'status pass failed');
  }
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
