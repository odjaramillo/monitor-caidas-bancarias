import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from './db.js';
import { createMaintenanceJob, runMaintenance } from './maintenance.js';
import { TEST_DATABASE_URL } from './testing/database.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

describe('runMaintenance', () => {
  // Every test runs inside a transaction that is rolled back, so the test leaves nothing behind.
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
  let client: pg.PoolClient;
  let db: Db;

  beforeEach(async () => {
    client = await pool.connect();
    await client.query('begin');
    db = client as unknown as Db;
  });
  afterEach(async () => {
    await client.query('rollback');
    client.release();
  });
  afterAll(() => pool.end());

  async function insertAt(at: Date) {
    await client.query(
      `insert into reports (origin, destination, type, created_at)
       values ('bancamiga', 'exterior', 'no_sale', $1)`,
      [at]
    );
  }

  async function rowsOf(sql: string) {
    const { rows } = await client.query<{ n: number }>(sql);
    return rows[0].n;
  }

  it('keeps 30 days of raw reports, and the totals of their hours', async () => {
    const now = new Date();
    const recent = new Date(now.getTime() - 2 * HOUR_MS);
    await insertAt(new Date(now.getTime() - 31 * DAY_MS));
    await insertAt(recent);

    const result = await runMaintenance(db, now);

    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(result.dropped).toEqual([]);
    expect(
      await rowsOf(
        `select count(*)::int as n from reports where origin = 'bancamiga' and destination = 'exterior'`
      )
    ).toBe(1);
    expect(
      await rowsOf(
        `select coalesce(sum(reports), 0)::int as n from report_hourly_totals
         where origin = 'bancamiga' and destination = 'exterior'`
      )
    ).toBe(1);
  });
});

// The steps run against fakes here: a real pass at another date would delete or drop the real
// partitions of the shared test database while other test files use them.
describe('runMaintenance steps', () => {
  const NOW = new Date('2026-12-09T14:05:30.000Z');
  const CUTOFF = new Date(NOW.getTime() - 30 * DAY_MS);
  const db = {} as Db;

  function fakeSteps(calls: string[]) {
    return {
      rollupHourlyTotals: vi.fn(async () => {
        calls.push('rollup');
      }),
      deleteReportsBefore: vi.fn(async () => {
        calls.push('delete');
        return 4;
      }),
      dropPartitionsBefore: vi.fn(async () => {
        calls.push('drop');
        return ['reports_2026_10'];
      }),
      ensureMonthPartitions: vi.fn(async () => {
        calls.push('ensure');
      })
    };
  }

  it('totals, deletes, drops and creates months in that order, 30 days back', async () => {
    const calls: string[] = [];
    const steps = fakeSteps(calls);

    const result = await runMaintenance(db, NOW, steps);

    expect(calls).toEqual(['rollup', 'delete', 'drop', 'ensure']);
    expect(steps.rollupHourlyTotals).toHaveBeenCalledWith(db, NOW);
    expect(steps.deleteReportsBefore).toHaveBeenCalledWith(db, CUTOFF);
    expect(steps.dropPartitionsBefore).toHaveBeenCalledWith(db, CUTOFF);
    expect(steps.ensureMonthPartitions).toHaveBeenCalledWith(db, NOW);
    expect(result).toEqual({ deleted: 4, dropped: ['reports_2026_10'] });
  });

  it('deletes nothing when the totals fail, so no report goes uncounted', async () => {
    const calls: string[] = [];
    const steps = fakeSteps(calls);
    steps.rollupHourlyTotals.mockRejectedValueOnce(new Error('connection refused'));

    await expect(runMaintenance(db, NOW, steps)).rejects.toThrow('connection refused');

    expect(calls).toEqual([]);
  });
});

describe('createMaintenanceJob', () => {
  const NOW = new Date('2026-12-09T14:05:30.000Z');

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function silentLog() {
    return { error: vi.fn() };
  }

  it('runs a pass at start, at the current time, and then once per interval', async () => {
    const run = vi.fn(async () => {});
    const job = createMaintenanceJob({ run, intervalMs: HOUR_MS, log: silentLog() });

    job.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(NOW);

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(run).toHaveBeenCalledTimes(2);

    await job.stop();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('logs a failed pass and keeps the interval running', async () => {
    const run = vi.fn(async () => {});
    run.mockRejectedValueOnce(new Error('connection refused'));
    const log = silentLog();
    const job = createMaintenanceJob({ run, intervalMs: HOUR_MS, log });

    job.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'maintenance pass failed'
    );

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(run).toHaveBeenCalledTimes(2);
    await job.stop();
  });
});
