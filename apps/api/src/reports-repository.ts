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
  // Reports from this instant (inclusive) to `to` (exclusive) count.
  from: Date;
  to: Date;
  // Only the reports at the hour of day of this instant count (Venezuela time).
  at: Date;
}

// Reports per pair at the hour of day of $3 (Venezuela time, UTC-4 with no DST) between $1 and $2,
// in one grouped query for all pairs. $2 is one hour before now, so the reports of the current
// hour today (the ones being judged) never count as their own baseline.
const HOURLY_HISTORY_SQL = `
  select origin, destination,
         count(distinct (created_at at time zone 'America/Caracas')::date)::int as days,
         count(*)::int as reports
  from reports
  where created_at >= $1 and created_at < $2
    and extract(hour from created_at at time zone 'America/Caracas')
      = extract(hour from $3::timestamptz at time zone 'America/Caracas')
  group by origin, destination`;

export async function readHourlyHistory(
  db: Db,
  { from, to, at }: HourlyHistoryWindow
): Promise<PairHistory[]> {
  const { rows } = await db.query<PairHistory>(HOURLY_HISTORY_SQL, [from, to, at]);
  return rows;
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
