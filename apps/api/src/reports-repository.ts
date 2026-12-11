import type { Db } from './db.js';
import type { HourlyHistory, RecentReport } from './levels.js';

// This module owns every SQL statement on the reports table (#149). A column change, the monthly
// partition of #39 or the bank detail of #29 changes this file only. An ESLint rule rejects SQL on
// reports anywhere else.

// The closed list of failure types in docs/api.md. The bank list lives in the database (#4).
export const REPORT_TYPES = ['no_sale', 'sale_no_llega', 'error_app', 'punto_de_venta'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export interface NewReport {
  origin: string;
  destination: string;
  type: ReportType;
}

export interface SavedReport extends NewReport {
  id: number;
  createdAt: Date;
}

export async function insertReport(db: Db, report: NewReport): Promise<SavedReport> {
  const { rows } = await db.query<{ id: string; created_at: Date }>(
    'insert into reports (origin, destination, type) values ($1, $2, $3) returning id, created_at',
    [report.origin, report.destination, report.type]
  );
  // pg returns bigint columns as text; report ids stay far below 2^53.
  return { id: Number(rows[0].id), ...report, createdAt: rows[0].created_at };
}

// The reports created after `since`. The worker counts them per pair.
export async function listReportsSince(db: Db, since: Date): Promise<RecentReport[]> {
  const { rows } = await db.query<{ origin: string; destination: string; created_at: Date }>(
    'select origin, destination, created_at from reports where created_at > $1',
    [since]
  );
  return rows.map((row) => ({
    origin: row.origin,
    destination: row.destination,
    createdAt: row.created_at
  }));
}

export interface PairHistory extends HourlyHistory {
  origin: string;
  destination: string;
}

export interface HourlyHistoryWindow {
  // The totals of the hours from the hour of this instant (whole) to `to` (exclusive) count.
  from: Date;
  to: Date;
  // Only the hours at the hour of day of this instant count (Venezuela time).
  at: Date;
}

// Reports per pair at the hour of day of $3 (Venezuela time, UTC-4 with no DST) between $1 and $2,
// in one grouped query for all pairs. It reads the hourly totals (#39), not the raw reports, so the
// baseline keeps working after the raw reports are deleted. $2 is one hour before now, so the
// current hour today (the one being judged) never counts as its own baseline.
const HOURLY_HISTORY_SQL = `
  select origin, destination,
         count(distinct (hour_start at time zone 'America/Caracas')::date)::int as days,
         sum(reports)::int as reports
  from report_hourly_totals
  where hour_start >= date_trunc('hour', $1::timestamptz, 'UTC') and hour_start < $2
    and extract(hour from hour_start at time zone 'America/Caracas')
      = extract(hour from $3::timestamptz at time zone 'America/Caracas')
  group by origin, destination`;

export async function readHourlyHistory(
  db: Db,
  { from, to, at }: HourlyHistoryWindow
): Promise<PairHistory[]> {
  const { rows } = await db.query<PairHistory>(HOURLY_HISTORY_SQL, [from, to, at]);
  return rows;
}

// The raw reports stay this long (#39). The hourly totals keep the history the baseline needs.
export const RAW_REPORTS_RETENTION_DAYS = 30;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function startOfHour(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

// Counts the reports of each pair per UTC hour between $1 and $2 and saves the counts.
const ROLLUP_SQL = `
  insert into report_hourly_totals (origin, destination, hour_start, reports)
  select origin, destination, date_trunc('hour', created_at, 'UTC'), count(*)::int
  from reports
  where created_at >= $1 and created_at < $2
  group by 1, 2, 3
  on conflict (origin, destination, hour_start) do update set reports = excluded.reports`;

// Saves the totals of every closed hour whose reports are all still kept: from the first whole hour
// inside the 30 days to the start of the current hour. Each pass counts them all again, so a missed
// pass or a report dated back (seed:demo) heals on the next one, and running it twice changes nothing.
// A pair whose reports of an hour were all deleted (seed:demo replaces them) keeps its old total.
export async function rollupHourlyTotals(db: Db, now: Date): Promise<void> {
  const oldestKept = new Date(now.getTime() - RAW_REPORTS_RETENTION_DAYS * DAY_MS);
  const from = new Date(startOfHour(oldestKept).getTime() + HOUR_MS);
  await db.query(ROLLUP_SQL, [from, startOfHour(now)]);
}

// Deletes the raw reports older than the cutoff and returns how many it deleted.
export async function deleteReportsBefore(db: Db, cutoff: Date): Promise<number> {
  const result = await db.query('delete from reports where created_at < $1', [cutoff]);
  // pg types rowCount as number | null, but a delete always sets it.
  return Number(result.rowCount);
}

// The partition of a UTC month is named after it: reports_2026_12 holds December 2026.
const MONTH_PARTITION = /^reports_(\d{4})_(\d{2})$/;

function monthPartitionName(monthStart: Date): string {
  const month = String(monthStart.getUTCMonth() + 1).padStart(2, '0');
  return `reports_${monthStart.getUTCFullYear()}_${month}`;
}

// Creates the partitions of the month of `now` and of the next two, if they do not exist yet.
// Each month is ready well before its first report, so the default partition stays empty.
export async function ensureMonthPartitions(db: Db, now: Date): Promise<void> {
  const failed: { name: string; err: Error }[] = [];
  for (const offset of [0, 1, 2]) {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
    const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset + 1, 1));
    const name = monthPartitionName(from);
    // Each month is tried on its own: PostgreSQL refuses a month whose reports already sit in the
    // default partition, and that refusal must not stop the later months from being created.
    try {
      // DDL takes no parameters. The name and the bounds come from a Date, never from input.
      await db.query(
        `create table if not exists ${name} partition of reports
         for values from ('${from.toISOString()}') to ('${to.toISOString()}')`
      );
    } catch (err) {
      // pg rejects with an Error for every failed query.
      failed.push({ name, err: err as Error });
    }
  }
  if (failed.length === 0) return;
  // The reason of PostgreSQL stays in the message: a month stuck behind the default partition needs a
  // person to move its rows, while a lost connection heals on the next pass.
  const reasons = failed.map(({ name, err }) => `${name} (${err.message})`);
  throw new Error(`could not create the partitions ${reasons.join(', ')}`, {
    cause: failed.map(({ err }) => err)
  });
}

// Drops the month partitions that end on or before the cutoff and returns their names. Their reports
// are all older than the cutoff, so deleteReportsBefore already emptied them; dropping the table gives
// the disk space back at once, which a delete alone does not.
export async function dropPartitionsBefore(db: Db, cutoff: Date): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `select c.relname as name from pg_inherits i join pg_class c on c.oid = i.inhrelid
     where i.inhparent = 'reports'::regclass order by c.relname`
  );
  const dropped: string[] = [];
  for (const { name } of rows) {
    const match = MONTH_PARTITION.exec(name);
    if (!match) continue;
    // Date.UTC counts months from 0, so the month number of the name is already the next month.
    const end = Date.UTC(Number(match[1]), Number(match[2]), 1);
    if (end > cutoff.getTime()) continue;
    await db.query(`drop table ${name}`);
    dropped.push(name);
  }
  return dropped;
}

export interface BackdatedReport {
  origin: string;
  destination: string;
  type: string;
  // How many minutes before now the report is dated.
  minutesAgo: number;
}

// Replaces the reports of the given pairs in one statement, so running it twice gives the same
// rows. Reports of every other pair stay untouched. Returns the number of reports inserted.
export async function replaceReportsOfPairs(
  db: Db,
  pairs: readonly { origin: string; destination: string }[],
  reports: readonly BackdatedReport[]
): Promise<number> {
  const result = await db.query(
    `with cleared as (
       delete from reports r
       using unnest($1::text[], $2::text[]) as demo(origin, destination)
       where r.origin = demo.origin and r.destination = demo.destination
     )
     insert into reports (origin, destination, type, created_at)
     select origin, destination, type, now() - make_interval(mins => minutes_ago)
     from unnest($3::text[], $4::text[], $5::text[], $6::int[])
       as demo(origin, destination, type, minutes_ago)`,
    [
      pairs.map((pair) => pair.origin),
      pairs.map((pair) => pair.destination),
      reports.map((report) => report.origin),
      reports.map((report) => report.destination),
      reports.map((report) => report.type),
      reports.map((report) => report.minutesAgo)
    ]
  );
  return result.rowCount ?? 0;
}
