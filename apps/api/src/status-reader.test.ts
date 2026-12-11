import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from './db.js';
import type { Status } from './levels.js';
import { rollupHourlyTotals } from './reports-repository.js';
import { readStatus } from './status-reader.js';
import { TEST_DATABASE_URL } from './testing/database.js';

const NOW = new Date('2026-10-28T14:05:30.000Z');

// A database that answers every query with no rows and keeps the calls.
function emptyDb() {
  const calls: unknown[][] = [];
  const query = async (...args: unknown[]) => {
    calls.push(args);
    return { rows: [] };
  };
  return { db: { query } as unknown as Db, calls };
}

describe('readStatus', () => {
  it('reads with three queries', async () => {
    const { db, calls } = emptyDb();

    const status = await readStatus(db, NOW);

    expect(calls).toHaveLength(3);
    expect(status.updatedAt).toBe(NOW.toISOString());
    expect(status.pairs).toEqual([]);
  });

  it('asks for the history of the last 14 days, leaving out the current hour', async () => {
    const { db, calls } = emptyDb();

    await readStatus(db, NOW);

    const historyParams = calls
      .map(([, params]) => params)
      .filter(
        (params): params is Date[] =>
          Array.isArray(params) && params.length === 3 && params.every((p) => p instanceof Date)
      );
    expect(historyParams).toHaveLength(1);
    expect(historyParams[0]).toEqual([
      new Date(NOW.getTime() - 14 * 24 * 3_600_000),
      new Date(NOW.getTime() - 3_600_000),
      NOW
    ]);
  });

  it('rejects when the database fails', async () => {
    const failure = new Error('connection refused');
    const db = { query: vi.fn().mockRejectedValue(failure) } as unknown as Db;

    await expect(readStatus(db, NOW)).rejects.toBe(failure);
  });
});

describe('readStatus against PostgreSQL', () => {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 1 });
  let client: pg.PoolClient;

  // The reports live inside a transaction that is rolled back, so the test leaves nothing behind.
  beforeEach(async () => {
    client = await pool.connect();
    await client.query('begin');
  });
  afterEach(async () => {
    await client.query('rollback');
    client.release();
  });
  afterAll(() => pool.end());

  // The shared database can hold committed reports of other runs, so tests look at one pair.
  function pairOf(status: Status, origin: string, destination: string) {
    return status.pairs.find((p) => p.origin === origin && p.destination === destination);
  }

  // The baseline reads the hourly totals, so the history is totalled first, as the maintenance job
  // does every hour (#39).
  async function readBanescoToMercantil() {
    const db = client as unknown as Db;
    const now = new Date();
    await rollupHourlyTotals(db, now);
    return pairOf(await readStatus(db, now), 'banesco', 'mercantil');
  }

  it('counts the recent reports of the seeded banks and ignores the old ones', async () => {
    await client.query(
      `insert into reports (origin, destination, type, created_at) values
         ('banesco', 'mercantil', 'no_sale', now() - interval '1 minute'),
         ('banesco', 'mercantil', 'error_app', now() - interval '5 minutes'),
         ('banesco', 'mercantil', 'no_sale', now() - interval '20 minutes')`
    );

    const status = await readStatus(client as unknown as Db, new Date());

    expect(status.pairs).toHaveLength(100);
    expect(status.pairs[0]).toMatchObject({
      origin: 'banesco',
      destination: 'mercantil',
      reports: 2,
      level: 'posibles_problemas'
    });
  });

  // Uses the real clock: the history is dated "n days ago" at this same time of day.
  async function insertHistoryOn(origin: string, destination: string, day: number, perDay: number) {
    await client.query(
      `insert into reports (origin, destination, type, created_at)
         select $1, $2, 'no_sale', now() - make_interval(days => $3::int)
         from generate_series(1, $4::int)`,
      [origin, destination, day, perDay]
    );
  }

  async function insertHistory(origin: string, destination: string, days: number, perDay: number) {
    for (let day = 1; day <= days; day++) {
      await insertHistoryOn(origin, destination, day, perDay);
    }
  }

  async function insertRecent(origin: string, destination: string, count: number) {
    await client.query(
      `insert into reports (origin, destination, type, created_at)
         select $1, $2, 'no_sale', now() - interval '1 minute' from generate_series(1, $3::int)`,
      [origin, destination, count]
    );
  }

  it('does not flag a pair that is busy at this hour on every earlier day', async () => {
    await insertHistory('banesco', 'mercantil', 3, 24);
    await insertRecent('banesco', 'mercantil', 6);

    expect(await readBanescoToMercantil()).toMatchObject({ reports: 6, level: 'normal' });
  });

  it('flags a pair well above its baseline at this hour', async () => {
    await insertHistory('banesco', 'mercantil', 3, 4);
    await insertRecent('banesco', 'mercantil', 6);

    expect(await readBanescoToMercantil()).toMatchObject({
      reports: 6,
      level: 'muchos_reportes'
    });
  });

  it('uses the fixed thresholds with fewer than three days of history', async () => {
    await insertHistory('banesco', 'mercantil', 2, 24);
    await insertRecent('banesco', 'mercantil', 6);

    expect(await readBanescoToMercantil()).toMatchObject({
      reports: 6,
      level: 'muchos_reportes'
    });
  });

  it('counts the history of 13 days ago but not of 15 days ago', async () => {
    await insertHistoryOn('banesco', 'mercantil', 1, 24);
    await insertHistoryOn('banesco', 'mercantil', 2, 24);
    await insertHistoryOn('banesco', 'mercantil', 13, 24);
    await insertRecent('banesco', 'mercantil', 6);
    expect(await readBanescoToMercantil()).toMatchObject({ reports: 6, level: 'normal' });

    await client.query('rollback');
    await client.query('begin');
    await insertHistoryOn('banesco', 'mercantil', 1, 24);
    await insertHistoryOn('banesco', 'mercantil', 2, 24);
    await insertHistoryOn('banesco', 'mercantil', 15, 24);
    await insertRecent('banesco', 'mercantil', 6);
    expect(await readBanescoToMercantil()).toMatchObject({
      reports: 6,
      level: 'muchos_reportes'
    });
  });
});
