-- Up Migration

-- Issue #39. The raw reports are kept 30 days and the baseline reads hourly totals, so the table
-- stays small on the 500 MB free plan of Supabase. node-pg-migrate runs this file in one transaction:
-- if any step fails, nothing changes.

-- Month bounds are UTC whatever the time zone of the session.
set local time zone 'UTC';

-- One row per pair and closed hour that had reports. The maintenance job (maintenance.ts) writes it
-- every hour from the raw reports, and the baseline (#33) reads it.
create table report_hourly_totals (
  origin text not null references banks (id),
  destination text not null references banks (id),
  -- The start of the UTC hour. Venezuela is UTC-4 with no DST, so it is also a whole local hour.
  hour_start timestamptz not null,
  reports integer not null check (reports > 0),
  primary key (origin, destination, hour_start)
);

-- The baseline reads one hour of the day across all pairs and days.
create index report_hourly_totals_hour_start_idx on report_hourly_totals (hour_start);

-- reports becomes a table partitioned by month. The old table steps aside under another name, with
-- its index and sequence, so the new one can take the same names.
alter table reports rename to reports_unpartitioned;
alter index reports_pkey rename to reports_unpartitioned_pkey;
alter index reports_created_at_idx rename to reports_unpartitioned_created_at_idx;
alter sequence reports_id_seq rename to reports_unpartitioned_id_seq;

-- The same columns and rules as before. A partitioned table needs the partition column in its
-- primary key; the id alone stays unique because one identity sequence numbers every partition.
create table reports (
  id bigint generated always as identity,
  origin text not null references banks (id),
  destination text not null references banks (id),
  type text not null check (type in ('no_sale', 'sale_no_llega', 'error_app', 'punto_de_venta')),
  created_at timestamptz not null default now(),
  primary key (id, created_at)
) partition by range (created_at);

-- The worker counts the reports of the last 15 minutes on every pass.
create index reports_created_at_idx on reports (created_at);

-- A report with no month partition still gets saved. The maintenance job creates each month ahead,
-- so this partition stays empty.
create table reports_default partition of reports default;

-- One partition per UTC month, from the oldest report to the month after this one.
do $$
declare
  month timestamptz := date_trunc('month', coalesce((select min(created_at) from reports_unpartitioned), now()));
  last_month timestamptz := date_trunc('month', now()) + interval '1 month';
begin
  while month <= last_month loop
    execute format(
      'create table %I partition of reports for values from (%L) to (%L)',
      'reports_' || to_char(month, 'YYYY_MM'),
      month,
      month + interval '1 month'
    );
    month := month + interval '1 month';
  end loop;
end $$;

-- The reports keep their ids, and new ones continue after the highest.
insert into reports (id, origin, destination, type, created_at)
overriding system value
select id, origin, destination, type, created_at from reports_unpartitioned;

select setval(pg_get_serial_sequence('reports', 'id'), coalesce((select max(id) from reports), 0) + 1, false);

drop table reports_unpartitioned;

-- The baseline reads only the totals, so they are filled now with every closed hour. Otherwise the
-- first status passes after the deploy would see no history until the first maintenance pass.
insert into report_hourly_totals (origin, destination, hour_start, reports)
select origin, destination, date_trunc('hour', created_at), count(*)::int
from reports
where created_at < date_trunc('hour', now())
group by 1, 2, 3;

-- Down Migration

set local time zone 'UTC';

drop table report_hourly_totals;

alter table reports rename to reports_partitioned;
alter index reports_pkey rename to reports_partitioned_pkey;
alter index reports_created_at_idx rename to reports_partitioned_created_at_idx;
alter sequence reports_id_seq rename to reports_partitioned_id_seq;

create table reports (
  id bigint generated always as identity primary key,
  origin text not null references banks (id),
  destination text not null references banks (id),
  type text not null check (type in ('no_sale', 'sale_no_llega', 'error_app', 'punto_de_venta')),
  created_at timestamptz not null default now()
);

create index reports_created_at_idx on reports (created_at);

insert into reports (id, origin, destination, type, created_at)
overriding system value
select id, origin, destination, type, created_at from reports_partitioned;

select setval(pg_get_serial_sequence('reports', 'id'), coalesce((select max(id) from reports), 0) + 1, false);

-- Dropping the partitioned table drops every partition with it.
drop table reports_partitioned;
