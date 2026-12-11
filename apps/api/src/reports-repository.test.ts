import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db.js';
import {
  deleteReportsBefore,
  dropPartitionsBefore,
  ensureMonthPartitions,
  insertReport,
  listReportsSince,
  readHourlyHistory,
  replaceReportsOfPairs,
  rollupHourlyTotals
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

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

// The start of the UTC hour of an instant, as the hourly totals store it.
function hourStart(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

async function insertAtDate(origin: string, destination: string, at: Date) {
  await client.query(
    `insert into reports (origin, destination, type, created_at) values ($1, $2, 'no_sale', $3)`,
    [origin, destination, at]
  );
}

async function totalsOf(origin: string, destination: string) {
  const { rows } = await client.query<{ hour_start: Date; reports: number }>(
    `select hour_start, reports from report_hourly_totals
     where origin = $1 and destination = $2 order by hour_start`,
    [origin, destination]
  );
  return rows.map((row) => ({ hourStart: row.hour_start.toISOString(), reports: row.reports }));
}

describe('rollupHourlyTotals', () => {
  // Thirty minutes into the current hour, so every instant below has a clear hour.
  const now = new Date(hourStart(new Date()).getTime() + 30 * 60_000);
  const threeHoursAgo = new Date(hourStart(now).getTime() - 3 * HOUR_MS);

  it('adds up the reports of each pair per closed hour', async () => {
    await insertAtDate('banesco', 'mercantil', new Date(threeHoursAgo.getTime() + 5 * 60_000));
    await insertAtDate('banesco', 'mercantil', new Date(threeHoursAgo.getTime() + 55 * 60_000));
    await insertAtDate('banesco', 'mercantil', new Date(threeHoursAgo.getTime() + HOUR_MS));

    await rollupHourlyTotals(db, now);

    expect(await totalsOf('banesco', 'mercantil')).toEqual([
      { hourStart: threeHoursAgo.toISOString(), reports: 2 },
      { hourStart: new Date(threeHoursAgo.getTime() + HOUR_MS).toISOString(), reports: 1 }
    ]);
  });

  it('leaves out the hour that is still open', async () => {
    await insertAtDate('venezuela', 'provincial', new Date(now.getTime() - 60_000));

    await rollupHourlyTotals(db, now);

    expect(await totalsOf('venezuela', 'provincial')).toEqual([]);
  });

  it('gives the same totals when it runs twice', async () => {
    await insertAtDate('banesco', 'mercantil', threeHoursAgo);

    await rollupHourlyTotals(db, now);
    await rollupHourlyTotals(db, now);

    expect(await totalsOf('banesco', 'mercantil')).toEqual([
      { hourStart: threeHoursAgo.toISOString(), reports: 1 }
    ]);
  });

  it('recounts a closed hour, so a report dated back into it still counts', async () => {
    await insertAtDate('banesco', 'mercantil', threeHoursAgo);
    await rollupHourlyTotals(db, now);

    await insertAtDate('banesco', 'mercantil', threeHoursAgo);
    await rollupHourlyTotals(db, now);

    expect(await totalsOf('banesco', 'mercantil')).toEqual([
      { hourStart: threeHoursAgo.toISOString(), reports: 2 }
    ]);
  });

  it('leaves the totals of hours older than the 30 days of raw reports untouched', async () => {
    const oldHour = hourStart(new Date(now.getTime() - 40 * DAY_MS));
    await client.query(
      `insert into report_hourly_totals (origin, destination, hour_start, reports)
       values ('banesco', 'mercantil', $1, 7)`,
      [oldHour]
    );

    await rollupHourlyTotals(db, now);

    expect(await totalsOf('banesco', 'mercantil')).toEqual([
      { hourStart: oldHour.toISOString(), reports: 7 }
    ]);
  });
});

describe('readHourlyHistory', () => {
  const now = new Date();
  const window = {
    from: new Date(now.getTime() - 14 * DAY_MS),
    to: new Date(now.getTime() - HOUR_MS),
    at: now
  };

  it('counts the days and the reports of each pair at the hour of the given instant', async () => {
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - DAY_MS));
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - DAY_MS));
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - 2 * DAY_MS));
    // Twelve hours earlier is a different hour of the day, so it does not count.
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - 1.5 * DAY_MS));
    await rollupHourlyTotals(db, now);

    const history = await readHourlyHistory(db, window);

    expect(history.filter(ofPair('banesco', 'mercantil'))).toEqual([
      { origin: 'banesco', destination: 'mercantil', days: 2, reports: 3 }
    ]);
  });

  it('reads the hourly totals, not the raw reports', async () => {
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - DAY_MS));

    const history = await readHourlyHistory(db, window);

    expect(history.filter(ofPair('banesco', 'mercantil'))).toEqual([]);
  });

  it('counts the whole hour where the window starts', async () => {
    await insertAtDate('bnc', 'plaza', hourStart(window.from));
    await rollupHourlyTotals(db, now);

    const history = await readHourlyHistory(db, window);

    expect(history.filter(ofPair('bnc', 'plaza'))).toEqual([
      { origin: 'bnc', destination: 'plaza', days: 1, reports: 1 }
    ]);
  });

  it('leaves out the hours from the end of the window on', async () => {
    await insertAtDate('venezuela', 'provincial', new Date(now.getTime() - 30 * 60_000));
    await rollupHourlyTotals(db, now);

    const history = await readHourlyHistory(db, window);

    expect(history.filter(ofPair('venezuela', 'provincial'))).toEqual([]);
  });
});

describe('deleteReportsBefore', () => {
  it('deletes the reports older than the cutoff and keeps the newer ones', async () => {
    const now = new Date();
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - 31 * DAY_MS));
    await insertAtDate('banesco', 'mercantil', new Date(now.getTime() - 29 * DAY_MS));

    const deleted = await deleteReportsBefore(db, new Date(now.getTime() - 30 * DAY_MS));

    expect(deleted).toBeGreaterThanOrEqual(1);
    expect(await countOf('banesco', 'mercantil')).toBe(1);
  });
});

async function partitionsOfReports() {
  const { rows } = await client.query<{ name: string; bound: string }>(
    `select c.relname as name, pg_get_expr(c.relpartbound, c.oid) as bound
     from pg_inherits i join pg_class c on c.oid = i.inhrelid
     where i.inhparent = 'reports'::regclass order by c.relname`
  );
  return rows;
}

describe('ensureMonthPartitions', () => {
  // A month no other test uses, so the partitions it creates are only this test's.
  const now = new Date('2031-05-15T12:00:00Z');

  it('creates the partitions of the month of the given instant and of the next two', async () => {
    await ensureMonthPartitions(db, now);

    const partitions = (await partitionsOfReports()).filter((p) =>
      p.name.startsWith('reports_2031')
    );
    expect(partitions).toEqual([
      {
        name: 'reports_2031_05',
        bound: "FOR VALUES FROM ('2031-05-01 00:00:00+00') TO ('2031-06-01 00:00:00+00')"
      },
      {
        name: 'reports_2031_06',
        bound: "FOR VALUES FROM ('2031-06-01 00:00:00+00') TO ('2031-07-01 00:00:00+00')"
      },
      {
        name: 'reports_2031_07',
        bound: "FOR VALUES FROM ('2031-07-01 00:00:00+00') TO ('2031-08-01 00:00:00+00')"
      }
    ]);
  });

  // PostgreSQL refuses a month partition when the default partition already holds a report of that
  // month. The next months must still be created, or every later month would land in the default too.
  it('still creates the later months when one month fails, and then rejects', async () => {
    const attempted: string[] = [];
    const violation = new Error('partition constraint would be violated');
    const failing = {
      query: async (sql: string) => {
        const name = /create table if not exists (\w+)/.exec(sql)?.[1] ?? '';
        attempted.push(name);
        if (name === 'reports_2031_05') throw violation;
        return { rows: [] };
      }
    } as unknown as Db;

    const error = await ensureMonthPartitions(failing, now).catch((err: unknown) => err);

    expect(attempted).toEqual(['reports_2031_05', 'reports_2031_06', 'reports_2031_07']);
    // The reason of PostgreSQL reaches the log: a conflict with the default partition needs a person,
    // a lost connection does not.
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      'could not create the partitions reports_2031_05 (partition constraint would be violated)'
    );
    expect((error as Error).cause).toEqual([violation]);
  });

  it('does nothing when the partitions already exist', async () => {
    await ensureMonthPartitions(db, now);

    await expect(ensureMonthPartitions(db, now)).resolves.toBeUndefined();
  });

  it('rolls December over into January of the next year', async () => {
    await ensureMonthPartitions(db, new Date('2031-12-31T23:00:00Z'));

    const names = (await partitionsOfReports()).map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['reports_2031_12', 'reports_2032_01']));
  });
});

describe('dropPartitionsBefore', () => {
  it('drops the month partitions that end before the cutoff, and only those', async () => {
    await ensureMonthPartitions(db, new Date('2020-01-15T00:00:00Z'));

    const dropped = await dropPartitionsBefore(db, new Date('2020-02-10T00:00:00Z'));

    expect(dropped).toEqual(['reports_2020_01']);
    const names = (await partitionsOfReports()).map((p) => p.name);
    expect(names).toContain('reports_2020_02');
    expect(names).toContain('reports_default');
    expect(names).not.toContain('reports_2020_01');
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
