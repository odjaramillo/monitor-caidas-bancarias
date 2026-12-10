import type { Db } from './db.js';
import { createIntervalJob, type IntervalJob } from './interval-job.js';
import {
  deleteReportsBefore,
  dropPartitionsBefore,
  ensureMonthPartitions,
  RAW_REPORTS_RETENTION_DAYS,
  rollupHourlyTotals
} from './reports-repository.js';
import type { WorkerLog } from './status-worker.js';

// Once an hour: the totals only change when an hour closes, and the 30 days have no hurry.
export const MAINTENANCE_INTERVAL_MS = 3_600_000;

const DAY_MS = 86_400_000;

export interface MaintenanceResult {
  // Raw reports deleted because they were older than 30 days.
  deleted: number;
  // Month partitions dropped because all their reports were older than 30 days.
  dropped: string[];
}

// One pass of the retention of #39. The order matters: the closed hours are totalled before any
// report is deleted, and the next month gets its partition last, so a failure there (for example, a
// report already sitting in the default partition for that month) does not stop the rest. The steps
// are a parameter so their order can be tested without touching the shared test database.
export interface MaintenanceSteps {
  rollupHourlyTotals: (db: Db, now: Date) => Promise<void>;
  deleteReportsBefore: (db: Db, cutoff: Date) => Promise<number>;
  dropPartitionsBefore: (db: Db, cutoff: Date) => Promise<string[]>;
  ensureMonthPartitions: (db: Db, now: Date) => Promise<void>;
}

const REPOSITORY_STEPS: MaintenanceSteps = {
  rollupHourlyTotals,
  deleteReportsBefore,
  dropPartitionsBefore,
  ensureMonthPartitions
};

export async function runMaintenance(
  db: Db,
  now: Date,
  steps: MaintenanceSteps = REPOSITORY_STEPS
): Promise<MaintenanceResult> {
  await steps.rollupHourlyTotals(db, now);
  const cutoff = new Date(now.getTime() - RAW_REPORTS_RETENTION_DAYS * DAY_MS);
  const deleted = await steps.deleteReportsBefore(db, cutoff);
  const dropped = await steps.dropPartitionsBefore(db, cutoff);
  await steps.ensureMonthPartitions(db, now);
  return { deleted, dropped };
}

export interface MaintenanceJobDeps {
  run: (now: Date) => Promise<unknown>;
  intervalMs: number;
  log: WorkerLog;
}

// createMaintenanceJob runs the maintenance at start and then once per interval, inside the API
// process like the status worker (D1). A failed pass is logged and the next one retries: every step
// is safe to run again.
export function createMaintenanceJob({ run, intervalMs, log }: MaintenanceJobDeps): IntervalJob {
  return createIntervalJob(async () => {
    try {
      await run(new Date());
    } catch (err) {
      log.error({ err }, 'maintenance pass failed');
    }
  }, intervalMs);
}
