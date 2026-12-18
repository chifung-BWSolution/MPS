-- Align settings-admin and AI usage with the permissions matrix, and remove 每日指令記錄.
-- is_mps_settings_admin() is the predicate used by RLS policies and settings RPCs.
-- It now reads staffs.user_role (Admin or Super Admin). ai_usage_summary no longer
-- checks a role; #settings/ai-usage remains the page gate.
-- Command-log tables and ingest are removed. 開發成本 keeps hourly-rate versions
-- and returns empty labour totals.

create or replace function public.is_mps_settings_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.users u
      join public.staffs s on s.id = u.staff_id
     where u.auth_user_id = (select auth.uid())
       and regexp_replace(lower(btrim(coalesce(s.user_role, ''))), '[[:space:]-]+', '_', 'g')
           in (
             'super_admin', 'superadmin', '超級管理員', '超级管理员',
             'admin', 'administrator', '管理員', '管理员'
           )
  );
$$;

comment on function public.is_mps_settings_admin() is
  'True when the signed-in user is linked to a staff whose user_role resolves to Admin or Super Admin. Called by settings RLS policies and scheduled-task RPCs. Does not read users.role_tag.';

create or replace function public.ai_usage_summary(p_days integer default 7)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  period_start timestamptz;
begin
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'Unsupported AI usage period' using errcode = '22023';
  end if;

  period_start := ((now() at time zone 'Asia/Hong_Kong')::date - (p_days - 1))::timestamp
    at time zone 'Asia/Hong_Kong';

  return (
    select coalesce(jsonb_agg(to_jsonb(usage_row) order by calls desc, feature, operation, provider, model), '[]'::jsonb)
    from (
      select
        feature,
        operation,
        provider,
        model,
        coalesce(sum(call_count), 0) as calls,
        count(*) filter (where status in ('http_error', 'network_error', 'invalid_response')) as errors,
        count(*) filter (where tokens_in is not null or tokens_out is not null) as records_with_tokens,
        count(estimated_cost_usd) as records_with_cost,
        count(legacy_id) as legacy_records,
        count(*) filter (where call_count is null) as records_without_call_count,
        coalesce(sum(tokens_in), 0) as tokens_in,
        coalesce(sum(tokens_out), 0) as tokens_out,
        coalesce(sum(estimated_cost_usd), 0) as estimated_cost_usd
      from public.ai_call_usage
      where created_at >= period_start and created_at <= now()
      group by feature, operation, provider, model
    ) as usage_row
  );
end;
$$;

comment on function public.ai_usage_summary(integer) is
  'AI usage totals for a signed-in caller. Page access stays on #settings/ai-usage; this function does not check a role.';

create or replace function public.mps_development_cost_aggregate(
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
  select
    null::date,
    0::bigint,
    0::bigint,
    0::numeric,
    0::numeric,
    0::numeric,
    0::numeric,
    0::numeric,
    0::bigint,
    null::numeric,
    null::numeric,
    0::integer
  where false;
$$;
create or replace function public.mps_development_cost_overview(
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

  v_earliest := null;
  v_earliest_unpriced := null;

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
create or replace function public.mps_development_cost_preview_rate(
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
    from (
      select null::timestamptz as started_at, null::integer as duration_seconds
      where false
    ) l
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
create or replace function public.mps_development_cost_save_rate(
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
    from (
      select null::timestamptz as started_at, null::integer as duration_seconds
      where false
    ) l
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
drop function if exists public.mps_dev_command_log_start(text, text, text, text);
drop function if exists public.mps_dev_command_log_complete(uuid, text, text, bigint, bigint, bigint, numeric, text, text, timestamptz);
drop function if exists public.mps_dev_command_log_import(jsonb);
drop function if exists public.mps_dev_command_logs_list(date, date, uuid, text, text, text, integer, integer);
drop function if exists public.mps_dev_command_logs_analytics(date, date, uuid, text, text, text);
drop function if exists public.mps_dev_command_log_delete(uuid);

drop view if exists public.mps_development_command_daily_stats;
drop table if exists public.mps_development_command_logs;
drop table if exists public.mps_development_command_log_deletions;

drop function if exists public.mps_development_command_logs_tombstone();
drop function if exists public.mps_development_command_log_reinsert_guard();
