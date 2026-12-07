import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db.js';
import {
  insertReport,
  listReportsSince,
  readHourlyHistory,
  replaceReportsOfPairs
} from './reports-repository.js';
import { TEST_DATABASE_URL } from './testing/database.js';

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

// The test database can hold reports that other runs committed, so each test looks at its own pair.
function ofPair(origin: string, destination: string) {
  return (row: { origin: string; destination: string }) =>
    row.origin === origin && row.destination === destination;
}

async function insertAt(origin: string, destination: string, ago: string) {
  await client.query(
    `insert into reports (origin, destination, type, created_at)
     values ($1, $2, 'no_sale', now() - $3::interval)`,
    [origin, destination, ago]
  );
}

async function countOf(origin: string, destination: string) {
  const { rows } = await client.query<{ n: number }>(
    'select count(*)::int as n from reports where origin = $1 and destination = $2',
    [origin, destination]
  );
  return rows[0].n;
}

describe('insertReport', () => {
  it('saves the report and returns it with its id and creation time', async () => {
    const saved = await insertReport(db, {
      origin: 'banesco',
      destination: 'mercantil',
      type: 'sale_no_llega'
    });

    expect(saved).toEqual({
      id: expect.any(Number),
      origin: 'banesco',
      destination: 'mercantil',
      type: 'sale_no_llega',
      createdAt: expect.any(Date)
    });
    const { rows } = await client.query(
      'select origin, destination, type from reports where id = $1',
      [saved.id]
    );
    expect(rows).toEqual([{ origin: 'banesco', destination: 'mercantil', type: 'sale_no_llega' }]);
  });
});

describe('listReportsSince', () => {
  it('returns only the reports newer than the given instant, with their dates', async () => {
    await insertAt('banesco', 'mercantil', '1 minute');
    await insertAt('banesco', 'mercantil', '20 minutes');

    const reports = await listReportsSince(db, new Date(Date.now() - 15 * 60_000));

    expect(reports.filter(ofPair('banesco', 'mercantil'))).toEqual([
      { origin: 'banesco', destination: 'mercantil', createdAt: expect.any(Date) }
    ]);
  });

  it('returns nothing when no report is newer', async () => {
    await insertAt('banesco', 'mercantil', '20 minutes');

    const reports = await listReportsSince(db, new Date(Date.now() - 15 * 60_000));

    expect(reports.filter(ofPair('banesco', 'mercantil'))).toEqual([]);
  });
});

describe('readHourlyHistory', () => {
  it('counts the days and the reports of each pair at the hour of the given instant', async () => {
    const now = new Date();
    await insertAt('banesco', 'mercantil', '1 day');
    await insertAt('banesco', 'mercantil', '1 day');
    await insertAt('banesco', 'mercantil', '2 days');
    // Twelve hours earlier is a different hour of the day, so it does not count.
    await insertAt('banesco', 'mercantil', '1 day 12 hours');

    const history = await readHourlyHistory(db, {
      from: new Date(now.getTime() - 14 * 86_400_000),
      to: new Date(now.getTime() - 3_600_000),
      at: now
    });

    expect(history.filter(ofPair('banesco', 'mercantil'))).toEqual([
      { origin: 'banesco', destination: 'mercantil', days: 2, reports: 3 }
    ]);
  });

  it('leaves out the reports from the end of the window on', async () => {
    const now = new Date();
    await insertAt('venezuela', 'provincial', '30 minutes');

    const history = await readHourlyHistory(db, {
      from: new Date(now.getTime() - 14 * 86_400_000),
      to: new Date(now.getTime() - 3_600_000),
      at: now
    });

    expect(history.filter(ofPair('venezuela', 'provincial'))).toEqual([]);
  });
});

describe('replaceReportsOfPairs', () => {
  const pairs = [{ origin: 'banesco', destination: 'mercantil' }];

  it('replaces the reports of the pairs and leaves the others untouched', async () => {
    await insertAt('banesco', 'mercantil', '3 minutes');
    await insertAt('venezuela', 'provincial', '3 minutes');

    const inserted = await replaceReportsOfPairs(db, pairs, [
      { origin: 'banesco', destination: 'mercantil', type: 'no_sale', minutesAgo: 1 },
      { origin: 'banesco', destination: 'mercantil', type: 'error_app', minutesAgo: 2 }
    ]);

    expect(inserted).toBe(2);
    expect(await countOf('banesco', 'mercantil')).toBe(2);
    expect(await countOf('venezuela', 'provincial')).toBe(1);
  });

  it('gives the same rows when it runs twice', async () => {
    const reports = [
      { origin: 'banesco', destination: 'mercantil', type: 'no_sale', minutesAgo: 1 }
    ];

    await replaceReportsOfPairs(db, pairs, reports);
    await replaceReportsOfPairs(db, pairs, reports);

    expect(await countOf('banesco', 'mercantil')).toBe(1);
  });

  it('dates each report relative to now', async () => {
    await replaceReportsOfPairs(db, pairs, [
      { origin: 'banesco', destination: 'mercantil', type: 'no_sale', minutesAgo: 10 }
    ]);

    const { rows } = await client.query<{ minutes: number }>(
      "select extract(epoch from now() - created_at)::int / 60 as minutes from reports where origin = 'banesco'"
    );
    expect(rows[0].minutes).toBe(10);
  });
});
