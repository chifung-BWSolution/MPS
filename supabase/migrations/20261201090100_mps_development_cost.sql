-- MPS-owned「開發成本」(development cost) — hourly-rate versions and labour cost.
--
-- Turns the append-only `mps_development_command_logs` completed duration into a
--港元 development-labour cost using one app-wide hourly rate. The rate is
-- versioned by effective date; a change inserts a new version (never overwrites
-- or deletes an old one) and writes an append-only audit snapshot.
--
-- Additive only: no MPS table, column, policy or function is changed. All
-- business dates are grouped by Asia/Hong_Kong; instants stay timestamptz/UTC.
--
--   * mps_development_cost_settings        — single settings cursor (revision).
--   * mps_development_hourly_rate_versions — append-only effective-dated rates.
--   * mps_development_cost_audit_snapshots — append-only audit snapshots.
--   * mps_development_rate_for_date(...)   — resolve the effective rate.
--   * mps_development_cost_aggregate(...)  — monthly aggregation.
--   * mps_development_cost_overview(...)   — reads (approved actor only).
--   * mps_development_cost_preview_rate(...) — read-only impact preview.
--   * mps_development_cost_save_rate(...)  — Super Admin write.
--
-- HKD 開發工時成本 and USD 來源工具成本 are kept strictly separate; the tool
-- cost is never added to the labour cost and no FX rate is applied.

begin;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.mps_development_cost_settings (
  setting_key text primary key check (setting_key = 'app_development_hourly_rate'),
  current_revision bigint not null default 0 check (current_revision >= 0),
  updated_at timestamptz,
  updated_by_auth_user_id uuid
);

comment on table public.mps_development_cost_settings is
  'MPS-owned single settings cursor for 開發成本. `current_revision` drives revision-conflict detection; the row is only touched by the save RPC in the same transaction as the new rate version and its audit snapshot.';

create table if not exists public.mps_development_hourly_rate_versions (
  id uuid primary key default gen_random_uuid(),
  revision_no bigint not null unique,
  effective_from date not null,
  hourly_rate_hkd numeric(12, 2) not null check (hourly_rate_hkd > 0),
  supersedes_version_id uuid references public.mps_development_hourly_rate_versions (id),
  change_reason text not null
    check (char_length(btrim(change_reason)) between 3 and 300),
  created_at timestamptz not null default now(),
  created_by_auth_user_id uuid
);

comment on table public.mps_development_hourly_rate_versions is
  'MPS-owned append-only 每小時開發成本 versions. A correction on the same effective date inserts a new version whose supersedes_version_id points at the replaced one; UPDATE/DELETE are rejected so history is never rewritten.';
comment on column public.mps_development_hourly_rate_versions.supersedes_version_id is
  'Same-day correction chain: points at the version this revision replaces. The replaced version is retained for audit but is no longer used to resolve a rate.';
comment on column public.mps_development_hourly_rate_versions.created_by_auth_user_id is
  'Internal audit only (auth.uid()). Resolved to a display name/email server-side; never returned as a raw id.';

create index if not exists mps_development_hourly_rate_versions_effective_idx
  on public.mps_development_hourly_rate_versions (effective_from desc, revision_no desc);

create table if not exists public.mps_development_cost_audit_snapshots (
  id uuid primary key default gen_random_uuid(),
  revision_no bigint not null unique,
  operation text not null check (operation in ('create_rate', 'correct_rate', 'schedule_rate')),
  snapshot jsonb not null,
  actor_auth_user_id uuid,
  actor_role text,
  created_at timestamptz not null default now()
);

comment on table public.mps_development_cost_audit_snapshots is
  'MPS-owned append-only audit snapshots of every 開發成本 rate change: the full effective timeline plus the change summary, the actor role snapshot and Hong Kong time is derived from created_at.';

create index if not exists mps_development_cost_audit_snapshots_revision_idx
  on public.mps_development_cost_audit_snapshots (revision_no desc);

-- Seed the single settings cursor.
insert into public.mps_development_cost_settings (setting_key)
values ('app_development_hourly_rate')
on conflict (setting_key) do nothing;

-- ---------------------------------------------------------------------------
-- Append-only guard: an hourly-rate version may never be updated or deleted,
-- even by the definer RPC (which only INSERTs).
-- ---------------------------------------------------------------------------

create or replace function public.mps_development_rate_version_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'rate_version_immutable' using errcode = '42501';
end;
$$;

drop trigger if exists mps_development_rate_version_no_mutation
  on public.mps_development_hourly_rate_versions;
create trigger mps_development_rate_version_no_mutation
  before update or delete on public.mps_development_hourly_rate_versions
  for each row execute function public.mps_development_rate_version_immutable();

-- ---------------------------------------------------------------------------
-- RLS / grants: no anon/authenticated direct table access; all reads and writes
-- go through the SECURITY DEFINER RPCs below.
-- ---------------------------------------------------------------------------

alter table public.mps_development_cost_settings enable row level security;
alter table public.mps_development_hourly_rate_versions enable row level security;
alter table public.mps_development_cost_audit_snapshots enable row level security;

revoke all on public.mps_development_cost_settings from public, anon, authenticated;
revoke all on public.mps_development_hourly_rate_versions from public, anon, authenticated;
revoke all on public.mps_development_cost_audit_snapshots from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rate resolution (9.5): for a 香港 business date, ignore versions replaced by a
-- same-day correction, then take the latest effective_from <= date; a tie (a
-- correction chain) resolves to the newest revision. No match → NULL (未定價).
-- The optional proposed rate lets the preview simulate a not-yet-saved version.
-- ---------------------------------------------------------------------------

create or replace function public.mps_development_rate_for_date(
  p_business_date date,
  p_proposed_rate numeric default null,
  p_proposed_from date default null,
  p_proposed_revision bigint default null
) returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  with effective as (
    select v.effective_from, v.hourly_rate_hkd, v.revision_no
    from public.mps_development_hourly_rate_versions v
    where not exists (
        select 1 from public.mps_development_hourly_rate_versions s
        where s.supersedes_version_id = v.id
      )
      and not (p_proposed_from is not null and v.effective_from = p_proposed_from)
    union all
    select p_proposed_from, p_proposed_rate, coalesce(p_proposed_revision, 9223372036854775807)
    where p_proposed_rate is not null
      and p_proposed_from is not null
      and p_business_date >= p_proposed_from
  )
  select e.hourly_rate_hkd
  from effective e
  where e.effective_from <= p_business_date
  order by e.effective_from desc, e.revision_no desc
  limit 1;
$$;

comment on function public.mps_development_rate_for_date(date, numeric, date, bigint) is
  'Resolves the effective 每小時開發成本 (HKD) for a 香港 business date from the append-only version timeline; NULL means 未定價. The optional proposed rate/date simulate an unsaved version for the impact preview.';

revoke all on function public.mps_development_rate_for_date(date, numeric, date, bigint)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Monthly aggregation. Only completed logs count; a completed log with a NULL
-- duration is excluded from hours (data-quality gap) but still counts as a
-- completed instruction; a 0-second completed log counts and costs HK$0.
-- Cost is accumulated in numeric and only rounded when displayed.
-- ---------------------------------------------------------------------------

drop function if exists public.mps_development_cost_aggregate(numeric, date, bigint);
create function public.mps_development_cost_aggregate(
  p_proposed_rate numeric default null,
  p_proposed_from date default null,
  p_proposed_revision bigint default null
) returns table (
  month_start date,
  completed_count bigint,
  missing_duration_count bigint,
  duration_seconds numeric,
  priced_seconds numeric,
  unpriced_seconds numeric,
  labour_cost_hkd numeric,
  tool_cost_usd numeric,
  tool_cost_count bigint,
  rate_min numeric,
  rate_max numeric,
  rate_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with completed as (
    select
      date_trunc('month', (l.started_at at time zone 'Asia/Hong_Kong'))::date as month_start,
      l.duration_seconds,
      l.cost_usd,
      case
        when l.duration_seconds is not null and l.duration_seconds >= 0
        then public.mps_development_rate_for_date(
          (l.started_at at time zone 'Asia/Hong_Kong')::date,
          p_proposed_rate, p_proposed_from, p_proposed_revision)
        else null
      end as rate
    from public.mps_development_command_logs l
    where l.status = 'completed'
  )
  select
    c.month_start,
    count(*)::bigint as completed_count,
    count(*) filter (where c.duration_seconds is null)::bigint as missing_duration_count,
    coalesce(sum(c.duration_seconds) filter (where c.duration_seconds is not null), 0)::numeric as duration_seconds,
    coalesce(sum(c.duration_seconds) filter (where c.duration_seconds is not null and c.rate is not null), 0)::numeric as priced_seconds,
    coalesce(sum(c.duration_seconds) filter (where c.duration_seconds is not null and c.rate is null), 0)::numeric as unpriced_seconds,
    coalesce(sum((c.duration_seconds::numeric / 3600) * c.rate)
      filter (where c.duration_seconds is not null and c.rate is not null), 0)::numeric as labour_cost_hkd,
    coalesce(sum(c.cost_usd), 0)::numeric as tool_cost_usd,
    count(c.cost_usd)::bigint as tool_cost_count,
    min(c.rate) as rate_min,
    max(c.rate) as rate_max,
    count(distinct c.rate) filter (where c.rate is not null)::integer as rate_count
  from completed c
  group by c.month_start;
$$;

comment on function public.mps_development_cost_aggregate(numeric, date, bigint) is
  'Monthly 香港-month aggregation of completed command logs: instruction count, priced/unpriced/missing seconds, HKD labour cost (numeric, unrounded) and USD tool cost. Used by the overview and preview RPCs.';

revoke all on function public.mps_development_cost_aggregate(numeric, date, bigint)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reads (approved MPS actor only): current/scheduled rate, latest change,
-- month + app summaries, paginated monthly rows and the version timeline.
-- Actor ids are resolved to a display name/email; no raw UUID is returned.
-- ---------------------------------------------------------------------------

drop function if exists public.mps_development_cost_overview(date, date, integer, integer);
create function public.mps_development_cost_overview(
  p_month_from date default null,
  p_month_to date default null,
  p_limit integer default 15,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_today date := timezone('Asia/Hong_Kong', now())::date;
  v_month_start date := date_trunc('month', timezone('Asia/Hong_Kong', now()))::date;
  v_from date := case when p_month_from is null then null else date_trunc('month', p_month_from)::date end;
  v_to date := case when p_month_to is null then null else date_trunc('month', p_month_to)::date end;
  v_revision bigint;
  v_current_id uuid;
  v_current_rate numeric;
  v_current_from date;
  v_current_revision bigint;
  v_next jsonb;
  v_latest jsonb;
  v_month jsonb;
  v_app jsonb;
  v_months jsonb;
  v_total bigint;
  v_earliest date;
  v_earliest_unpriced date;
  v_versions jsonb;
begin
  v_role := private.mps_development_actor_role();
  if v_role is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select current_revision into v_revision
    from public.mps_development_cost_settings where setting_key = 'app_development_hourly_rate';
  v_revision := coalesce(v_revision, 0);

  -- Current effective version (for `目前有效` status and 生效日期).
  select v.id, v.hourly_rate_hkd, v.effective_from, v.revision_no
    into v_current_id, v_current_rate, v_current_from, v_current_revision
    from public.mps_development_hourly_rate_versions v
   where v.effective_from <= v_today
     and not exists (
       select 1 from public.mps_development_hourly_rate_versions s
       where s.supersedes_version_id = v.id)
   order by v.effective_from desc, v.revision_no desc
   limit 1;

  -- Next scheduled version (effective date in the future).
  select jsonb_build_object(
      'rate', v.hourly_rate_hkd,
      'effectiveFrom', v.effective_from,
      'revision', v.revision_no)
    into v_next
    from public.mps_development_hourly_rate_versions v
   where v.effective_from > v_today
     and not exists (
       select 1 from public.mps_development_hourly_rate_versions s
       where s.supersedes_version_id = v.id)
   order by v.effective_from asc, v.revision_no desc
   limit 1;

  -- Latest saved change with its display actor.
  select jsonb_build_object(
      'revision', v.revision_no,
      'effectiveFrom', v.effective_from,
      'rate', v.hourly_rate_hkd,
      'reason', v.change_reason,
      'createdAt', v.created_at,
      'createdByName', coalesce(nullif(btrim(s.full_name), ''), nullif(btrim(s.display_name), ''), au.email),
      'createdByEmail', au.email)
    into v_latest
    from public.mps_development_hourly_rate_versions v
    left join auth.users au on au.id = v.created_by_auth_user_id
    left join public.users u on u.auth_user_id = au.id
    left join public.staffs s on s.id = u.staff_id
   order by v.revision_no desc
   limit 1;

  -- Current month summary.
  select jsonb_build_object(
      'monthStart', a.month_start,
      'completedCount', a.completed_count,
      'missingDurationCount', a.missing_duration_count,
      'durationSeconds', a.duration_seconds,
      'pricedSeconds', a.priced_seconds,
      'unpricedSeconds', a.unpriced_seconds,
      'labourCostHkd', round(a.labour_cost_hkd, 2),
      'toolCostUsd', round(a.tool_cost_usd, 6),
      'toolCostCount', a.tool_cost_count,
      'rateMin', a.rate_min,
      'rateMax', a.rate_max,
      'rateCount', a.rate_count,
      'status', case when a.unpriced_seconds > 0 or a.missing_duration_count > 0 then 'partial' else 'priced' end)
    into v_month
    from public.mps_development_cost_aggregate(null, null, null) a
   where a.month_start = v_month_start;
  if v_month is null then
    v_month := jsonb_build_object(
      'monthStart', v_month_start, 'completedCount', 0, 'missingDurationCount', 0,
      'durationSeconds', 0, 'pricedSeconds', 0, 'unpricedSeconds', 0,
      'labourCostHkd', 0, 'toolCostUsd', 0, 'toolCostCount', 0,
      'rateMin', null, 'rateMax', null, 'rateCount', 0, 'status', 'priced');
  end if;

  -- App-wide summary across all completed logs.
  select jsonb_build_object(
      'completedCount', coalesce(sum(a.completed_count), 0),
      'missingDurationCount', coalesce(sum(a.missing_duration_count), 0),
      'durationSeconds', coalesce(sum(a.duration_seconds), 0),
      'pricedSeconds', coalesce(sum(a.priced_seconds), 0),
      'unpricedSeconds', coalesce(sum(a.unpriced_seconds), 0),
      'labourCostHkd', round(coalesce(sum(a.labour_cost_hkd), 0), 2),
      'toolCostUsd', round(coalesce(sum(a.tool_cost_usd), 0), 6),
      'toolCostCount', coalesce(sum(a.tool_cost_count), 0),
      'status', case
        when coalesce(sum(a.unpriced_seconds), 0) > 0 or coalesce(sum(a.missing_duration_count), 0) > 0 then 'partial'
        when coalesce(sum(a.duration_seconds), 0) = 0 then 'none'
        else 'priced' end)
    into v_app
    from public.mps_development_cost_aggregate(null, null, null) a;

  select min((l.started_at at time zone 'Asia/Hong_Kong')::date)
    into v_earliest
    from public.mps_development_command_logs l
   where l.status = 'completed';

  select min((l.started_at at time zone 'Asia/Hong_Kong')::date)
    into v_earliest_unpriced
    from public.mps_development_command_logs l
   where l.status = 'completed'
     and l.duration_seconds is not null
     and l.duration_seconds >= 0
     and public.mps_development_rate_for_date((l.started_at at time zone 'Asia/Hong_Kong')::date) is null;

  select count(*) into v_total
    from public.mps_development_cost_aggregate(null, null, null) a
   where (v_from is null or a.month_start >= v_from)
     and (v_to is null or a.month_start <= v_to);

  select coalesce(jsonb_agg(jsonb_build_object(
      'monthStart', m.month_start,
      'completedCount', m.completed_count,
      'missingDurationCount', m.missing_duration_count,
      'durationSeconds', m.duration_seconds,
      'pricedSeconds', m.priced_seconds,
      'unpricedSeconds', m.unpriced_seconds,
      'labourCostHkd', round(m.labour_cost_hkd, 2),
      'toolCostUsd', round(m.tool_cost_usd, 6),
      'toolCostCount', m.tool_cost_count,
      'rateMin', m.rate_min,
      'rateMax', m.rate_max,
      'rateCount', m.rate_count,
      'status', case when m.unpriced_seconds > 0 or m.missing_duration_count > 0 then 'partial' else 'priced' end)
      order by m.month_start desc), '[]'::jsonb)
    into v_months
    from (
      select * from public.mps_development_cost_aggregate(null, null, null) a
       where (v_from is null or a.month_start >= v_from)
         and (v_to is null or a.month_start <= v_to)
       order by a.month_start desc
       limit greatest(1, least(coalesce(p_limit, 15), 240))
       offset greatest(0, coalesce(p_offset, 0))
    ) m;

  select coalesce(jsonb_agg(jsonb_build_object(
      'revision', v.revision_no,
      'effectiveFrom', v.effective_from,
      'rate', v.hourly_rate_hkd,
      'reason', v.change_reason,
      'createdAt', v.created_at,
      'createdByName', coalesce(nullif(btrim(s.full_name), ''), nullif(btrim(s.display_name), ''), au.email),
      'createdByEmail', au.email,
      'operation', a.operation,
      'status', case
        when exists (
          select 1 from public.mps_development_hourly_rate_versions sx
          where sx.supersedes_version_id = v.id) then 'superseded'
        when v.effective_from > v_today then 'scheduled'
        when v.id = v_current_id then 'current'
        else 'historical' end)
      order by v.revision_no desc), '[]'::jsonb)
    into v_versions
    from public.mps_development_hourly_rate_versions v
    left join public.mps_development_cost_audit_snapshots a on a.revision_no = v.revision_no
    left join auth.users au on au.id = v.created_by_auth_user_id
    left join public.users u on u.auth_user_id = au.id
    left join public.staffs s on s.id = u.staff_id;

  return jsonb_build_object(
    'currentRevision', v_revision,
    'currentRate', case when v_current_id is null then null else jsonb_build_object(
        'rate', v_current_rate,
        'effectiveFrom', v_current_from,
        'revision', v_current_revision) end,
    'nextScheduledRate', v_next,
    'latestVersion', v_latest,
    'monthSummary', v_month,
    'appSummary', v_app,
    'monthlyRows', v_months,
    'monthlyTotal', v_total,
    'earliestCompletedDate', v_earliest,
    'earliestUnpricedDate', v_earliest_unpriced,
    'rateVersions', v_versions);
end;
$$;

comment on function public.mps_development_cost_overview(date, date, integer, integer) is
  'Approved MPS actor only: 開發成本 overview — current/scheduled rate, latest change, 香港 current-month and app-wide summaries, paginated monthly rows and the read-only rate-version timeline. No raw UUIDs are returned.';

-- ---------------------------------------------------------------------------
-- Impact preview (read-only): how a proposed rate/effective date would change
-- the already-completed records. Never persists anything; the save RPC
-- recomputes the same affected set before writing.
-- ---------------------------------------------------------------------------

drop function if exists public.mps_development_cost_preview_rate(numeric, date, bigint);
create function public.mps_development_cost_preview_rate(
  p_hourly_rate_hkd numeric,
  p_effective_from date,
  p_expected_revision bigint
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_today date := timezone('Asia/Hong_Kong', now())::date;
  v_start date;
  v_end date;
  v_months integer;
  v_count bigint;
  v_seconds numeric;
  v_current numeric;
  v_proposed numeric;
begin
  v_role := private.mps_development_actor_role();
  if v_role is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if p_hourly_rate_hkd is null or p_hourly_rate_hkd <= 0 or p_hourly_rate_hkd > 9999999999.99
    or p_hourly_rate_hkd <> round(p_hourly_rate_hkd, 2) then
    raise exception 'invalid_hourly_rate' using errcode = '22023';
  end if;
  if p_effective_from is null then
    raise exception 'invalid_effective_from' using errcode = '22023';
  end if;

  select
    min(a.business_date), max(a.business_date),
    count(distinct date_trunc('month', a.business_date)::date)::integer,
    count(*)::bigint,
    coalesce(sum(a.duration_seconds), 0)::numeric,
    coalesce(sum((a.duration_seconds::numeric / 3600) * coalesce(a.current_rate, 0)), 0)::numeric,
    coalesce(sum((a.duration_seconds::numeric / 3600) * coalesce(a.proposed_rate, 0)), 0)::numeric
  into v_start, v_end, v_months, v_count, v_seconds, v_current, v_proposed
  from (
    select
      (l.started_at at time zone 'Asia/Hong_Kong')::date as business_date,
      l.duration_seconds,
      public.mps_development_rate_for_date((l.started_at at time zone 'Asia/Hong_Kong')::date) as current_rate,
      public.mps_development_rate_for_date(
        (l.started_at at time zone 'Asia/Hong_Kong')::date,
        p_hourly_rate_hkd, p_effective_from, 9223372036854775807) as proposed_rate
    from public.mps_development_command_logs l
    where l.status = 'completed'
      and l.duration_seconds is not null
      and l.duration_seconds >= 0
  ) a
  where a.current_rate is distinct from a.proposed_rate;

  return jsonb_build_object(
    'effectiveFrom', p_effective_from,
    'startDate', v_start,
    'endDate', v_end,
    'monthCount', coalesce(v_months, 0),
    'completedCount', coalesce(v_count, 0),
    'durationSeconds', coalesce(v_seconds, 0),
    'currentCostHkd', round(coalesce(v_current, 0), 2),
    'proposedCostHkd', round(coalesce(v_proposed, 0), 2),
    'deltaHkd', round(coalesce(v_proposed, 0) - coalesce(v_current, 0), 2),
    'isHistoricalRecalc', v_start is not null and v_start <= v_today);
end;
$$;

comment on function public.mps_development_cost_preview_rate(numeric, date, bigint) is
  'Read-only 開發成本 impact preview for a proposed rate/effective date: affected date range, month count, completed count, hours, current/proposed cost and the delta. The expected revision is echoed by the caller flow but the save RPC re-validates it.';

-- ---------------------------------------------------------------------------
-- Write (approved active Super Admin only): append a new rate version, update
-- the settings cursor and write the audit snapshot in one transaction, with
-- revision-conflict detection.
-- ---------------------------------------------------------------------------

drop function if exists public.mps_development_cost_save_rate(numeric, date, text, bigint);
create function public.mps_development_cost_save_rate(
  p_hourly_rate_hkd numeric,
  p_effective_from date,
  p_change_reason text,
  p_expected_revision bigint
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_reason text;
  v_today date := timezone('Asia/Hong_Kong', now())::date;
  v_current_revision bigint;
  v_new_revision bigint;
  v_supersedes uuid;
  v_operation text;
  v_version public.mps_development_hourly_rate_versions;
  v_start date;
  v_end date;
  v_months integer;
  v_count bigint;
  v_seconds numeric;
  v_prev_cost numeric;
  v_new_cost numeric;
  v_timeline jsonb;
begin
  v_role := private.mps_development_actor_role();
  if v_role is distinct from 'super_admin' then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  if p_hourly_rate_hkd is null or p_hourly_rate_hkd <= 0 or p_hourly_rate_hkd <> round(p_hourly_rate_hkd, 2) then
    raise exception 'invalid_hourly_rate' using errcode = '22023';
  end if;
  if p_hourly_rate_hkd > 9999999999.99 then
    raise exception 'invalid_hourly_rate' using errcode = '22023';
  end if;
  if p_effective_from is null then
    raise exception 'invalid_effective_from' using errcode = '22023';
  end if;
  v_reason := btrim(coalesce(p_change_reason, ''));
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then
    raise exception 'invalid_change_reason' using errcode = '22023';
  end if;

  -- Lock the settings cursor and enforce revision-conflict detection.
  select current_revision into v_current_revision
    from public.mps_development_cost_settings
   where setting_key = 'app_development_hourly_rate'
   for update;
  v_current_revision := coalesce(v_current_revision, 0);
  if p_expected_revision is null or v_current_revision <> p_expected_revision then
    raise exception 'development_cost_revision_conflict' using errcode = '40001';
  end if;

  -- Compute the affected set BEFORE writing, so the preview matches.
  select
    min(a.business_date), max(a.business_date),
    count(distinct date_trunc('month', a.business_date)::date)::integer,
    count(*)::bigint,
    coalesce(sum(a.duration_seconds), 0)::numeric,
    coalesce(sum((a.duration_seconds::numeric / 3600) * coalesce(a.current_rate, 0)), 0)::numeric,
    coalesce(sum((a.duration_seconds::numeric / 3600) * coalesce(a.proposed_rate, 0)), 0)::numeric
  into v_start, v_end, v_months, v_count, v_seconds, v_prev_cost, v_new_cost
  from (
    select
      (l.started_at at time zone 'Asia/Hong_Kong')::date as business_date,
      l.duration_seconds,
      public.mps_development_rate_for_date((l.started_at at time zone 'Asia/Hong_Kong')::date) as current_rate,
      public.mps_development_rate_for_date(
        (l.started_at at time zone 'Asia/Hong_Kong')::date,
        p_hourly_rate_hkd, p_effective_from, 9223372036854775807) as proposed_rate
    from public.mps_development_command_logs l
    where l.status = 'completed'
      and l.duration_seconds is not null
      and l.duration_seconds >= 0
  ) a
  where a.current_rate is distinct from a.proposed_rate;

  -- If the effective date already has an effective version, this is a same-day
  -- correction; the previous version is retained but no longer resolves a rate.
  select v.id into v_supersedes
    from public.mps_development_hourly_rate_versions v
   where v.effective_from = p_effective_from
     and not exists (
       select 1 from public.mps_development_hourly_rate_versions s
       where s.supersedes_version_id = v.id)
   order by v.revision_no desc
   limit 1;

  if p_effective_from > v_today then
    v_operation := 'schedule_rate';
  elsif v_supersedes is not null then
    v_operation := 'correct_rate';
  else
    v_operation := 'create_rate';
  end if;

  v_new_revision := v_current_revision + 1;

  insert into public.mps_development_hourly_rate_versions (
    revision_no, effective_from, hourly_rate_hkd, supersedes_version_id,
    change_reason, created_by_auth_user_id)
  values (
    v_new_revision, p_effective_from, p_hourly_rate_hkd, v_supersedes,
    v_reason, auth.uid())
  returning * into v_version;

  -- Full effective timeline after the insert (append-only audit snapshot).
  select coalesce(jsonb_agg(jsonb_build_object(
      'effectiveFrom', e.effective_from,
      'rate', e.hourly_rate_hkd,
      'revision', e.revision_no)
      order by e.effective_from, e.revision_no), '[]'::jsonb)
    into v_timeline
    from public.mps_development_hourly_rate_versions e
   where not exists (
     select 1 from public.mps_development_hourly_rate_versions sx
     where sx.supersedes_version_id = e.id);

  insert into public.mps_development_cost_audit_snapshots (
    revision_no, operation, snapshot, actor_auth_user_id, actor_role)
  values (
    v_new_revision, v_operation,
    jsonb_build_object(
      'operation', v_operation,
      'effectiveFrom', p_effective_from,
      'hourlyRateHkd', p_hourly_rate_hkd,
      'changeReason', v_reason,
      'revision', v_new_revision,
      'previousRevision', v_current_revision,
      'superseded', v_supersedes is not null,
      'affected', jsonb_build_object(
        'startDate', v_start,
        'endDate', v_end,
        'monthCount', coalesce(v_months, 0),
        'completedCount', coalesce(v_count, 0),
        'durationSeconds', coalesce(v_seconds, 0),
        'previousCostHkd', round(coalesce(v_prev_cost, 0), 2),
        'newCostHkd', round(coalesce(v_new_cost, 0), 2)),
      'timeline', v_timeline),
    auth.uid(), v_role);

  update public.mps_development_cost_settings
     set current_revision = v_new_revision,
         updated_at = now(),
         updated_by_auth_user_id = auth.uid()
   where setting_key = 'app_development_hourly_rate';

  return jsonb_build_object(
    'revision', v_new_revision,
    'operation', v_operation,
    'currentRate', jsonb_build_object(
      'rate', v_version.hourly_rate_hkd,
      'effectiveFrom', v_version.effective_from,
      'revision', v_version.revision_no),
    'affected', jsonb_build_object(
      'effectiveFrom', p_effective_from,
      'startDate', v_start,
      'endDate', v_end,
      'monthCount', coalesce(v_months, 0),
      'completedCount', coalesce(v_count, 0),
      'durationSeconds', coalesce(v_seconds, 0),
      'previousCostHkd', round(coalesce(v_prev_cost, 0), 2),
      'newCostHkd', round(coalesce(v_new_cost, 0), 2),
      'deltaHkd', round(coalesce(v_new_cost, 0) - coalesce(v_prev_cost, 0), 2),
      'isHistoricalRecalc', v_start is not null and v_start <= v_today),
    'audit', jsonb_build_object(
      'revision', v_new_revision,
      'effectiveFrom', p_effective_from,
      'rate', v_version.hourly_rate_hkd,
      'reason', v_reason,
      'actorRole', v_role,
      'createdAt', v_version.created_at));
end;
$$;

comment on function public.mps_development_cost_save_rate(numeric, date, text, bigint) is
  'Approved active MPS Super Admin only: appends one 開發成本 hourly-rate version, refreshes the settings cursor and writes the append-only audit snapshot in one transaction. A stale expected revision raises development_cost_revision_conflict (40001) with no partial write.';

revoke all on function public.mps_development_cost_overview(date, date, integer, integer) from public, anon;
revoke all on function public.mps_development_cost_preview_rate(numeric, date, bigint) from public, anon;
revoke all on function public.mps_development_cost_save_rate(numeric, date, text, bigint) from public, anon;
grant execute on function public.mps_development_cost_overview(date, date, integer, integer) to authenticated;
grant execute on function public.mps_development_cost_preview_rate(numeric, date, bigint) to authenticated;
grant execute on function public.mps_development_cost_save_rate(numeric, date, text, bigint) to authenticated;

commit;
