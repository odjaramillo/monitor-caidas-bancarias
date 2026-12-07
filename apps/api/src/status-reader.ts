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

// Reads what one pass needs: three queries, whatever the number of pairs. computeStatus does the counting.
async function readInputs(db: Db, now: Date) {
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

// readStatus reads the database and computes the status of every pair at `now`.
// It knows nothing about timers or where the result goes: the worker (status-worker.ts) calls it.
export async function readStatus(db: Db, now: Date): Promise<Status> {
  const { banks, reports, history } = await readInputs(db, now);
  const baselines = new Map(
    history.map((row) => [
      pairKey(row.origin, row.destination),
      { days: row.days, reports: row.reports }
    ])
  );
  return computeStatus({ baselines, banks, reports, now });
}
