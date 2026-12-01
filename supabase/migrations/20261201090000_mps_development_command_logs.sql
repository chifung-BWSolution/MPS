begin;

-- Authorize against service-managed metadata instead of the client-editable
-- MPS staff directory role. Read the live Auth row so revocation takes effect
-- even while the caller still has a valid access token.
create schema if not exists private;

create function private.mps_development_actor_role() returns text
language sql stable security definer set search_path = ''
as $$
  select au.raw_app_meta_data->>'mps_development_role'
    from auth.users au
   where au.id = auth.uid()
     and au.email_confirmed_at is not null
     and coalesce(au.banned_until <= now(), true)
     and au.raw_app_meta_data->>'mps_development_role' in ('viewer', 'super_admin')
     and exists (
       select 1 from public.users u join public.staffs s on s.id = u.staff_id
       where u.auth_user_id = au.id and lower(btrim(u.email)) = lower(au.email)
         and lower(btrim(s.status)) = 'active' and s.termination_date is null
     );
$$;
revoke all on function private.mps_development_actor_role() from public, anon, authenticated;

create function public.mps_development_capabilities() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'canManageRates', coalesce(role = 'super_admin', false),
    'canDeleteLogs', role is not null and exists (
      select 1 from auth.users where id = auth.uid() and lower(email) = 'cfb.system@chifung.net'
    )
  )
  from private.mps_development_actor_role() as role;
$$;
revoke all on function public.mps_development_capabilities() from public, anon;
grant execute on function public.mps_development_capabilities() to authenticated;

create table if not exists public.mps_development_command_logs (
  id uuid primary key default gen_random_uuid(),
  -- Nullable + SET NULL so a later MPS account deletion can never be blocked by
  -- a MPS log row; the retained name/email still identify the historical record.
  developer_auth_user_id uuid references auth.users(id) on delete set null,
  developer_name text not null,
  developer_email text not null,
  instruction_text text not null,
  task_reference text,
  model text,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed', 'cancelled')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  input_tokens bigint check (input_tokens is null or input_tokens >= 0),
  cached_input_tokens bigint check (cached_input_tokens is null or cached_input_tokens >= 0),
  output_tokens bigint check (output_tokens is null or output_tokens >= 0),
  credits_used numeric(18, 6) check (credits_used is null or credits_used >= 0),
  result_summary text,
  failure_reason text,
  created_at timestamptz not null default now(),
  constraint mps_development_command_logs_instruction_len
    check (char_length(instruction_text) <= 20000),
  constraint mps_development_command_logs_name_len
    check (char_length(developer_name) <= 200 and char_length(developer_email) <= 320),
  constraint mps_development_command_logs_summary_len
    check ((result_summary is null or char_length(result_summary) <= 5000)
      and (failure_reason is null or char_length(failure_reason) <= 2000)
      and (task_reference is null or char_length(task_reference) <= 300)
      and (model is null or char_length(model) <= 200))
);

comment on table public.mps_development_command_logs is
  'MPS-owned append-only log of developer/AI-tool commands: instruction text, start/complete times, duration, model, token usage and credits. Identity is resolved from MPS staff server-side. Writes only through the service-role ingest RPCs; reads only through the role-checked read RPCs. No direct grants to anon/authenticated.';

create index if not exists mps_development_command_logs_started_idx
  on public.mps_development_command_logs (started_at desc, id desc);
create index if not exists mps_development_command_logs_developer_idx
  on public.mps_development_command_logs (developer_auth_user_id, started_at desc);
create index if not exists mps_development_command_logs_status_idx
  on public.mps_development_command_logs (status);
create index if not exists mps_development_command_logs_model_idx
  on public.mps_development_command_logs (model);

alter table public.mps_development_command_logs enable row level security;
revoke all on public.mps_development_command_logs from public, anon, authenticated;
grant select, insert, update on public.mps_development_command_logs to service_role;

-- Daily aggregate per 香港日期 + 程式員. Security-invoker so it never bypasses the
-- table's RLS; access is revoked from anon/authenticated and only definer
-- functions/service role read it.
drop view if exists public.mps_development_command_daily_stats;
create view public.mps_development_command_daily_stats
with (security_invoker = true) as
select
  (started_at at time zone 'Asia/Hong_Kong')::date as business_date,
  developer_auth_user_id,
  developer_name,
  developer_email,
  count(*)::int as total_commands,
  count(*) filter (where status = 'completed')::int as completed_count,
  count(*) filter (where status = 'failed')::int as failed_count,
  count(*) filter (where status = 'cancelled')::int as cancelled_count,
  count(*) filter (where status = 'running')::int as running_count,
  coalesce(sum(credits_used), 0)::numeric as total_credits,
  coalesce(sum(duration_seconds), 0)::bigint as total_duration_seconds,
  case
    when count(*) filter (where status = 'completed') > 0
      then round(coalesce(sum(duration_seconds), 0)::numeric
        / (count(*) filter (where status = 'completed')))::bigint
    else null
  end as avg_completion_seconds,
  case
    when coalesce(sum(duration_seconds), 0) > 0
      then round((count(*) filter (where status = 'completed'))::numeric * 3600
        / sum(duration_seconds), 2)
    else 0
  end as completions_per_hour,
  case
    when count(*) > 0 then round(coalesce(sum(credits_used), 0) / count(*), 4)
    else 0
  end as avg_credit_per_command
from public.mps_development_command_logs
group by 1, 2, 3, 4;

comment on view public.mps_development_command_daily_stats is
  'Daily (Asia/Hong_Kong date) per-developer aggregation of command counts, completion rate, credits and duration. Security-invoker; no anon/authenticated access.';

revoke all on public.mps_development_command_daily_stats from public, anon, authenticated;
grant select on public.mps_development_command_daily_stats to service_role;

-- ---------------------------------------------------------------------------
-- Ingest (service role only): the external development/AI tool reports a command
-- start and, later, its completion. Identity is resolved from MPS staff; the
-- client never supplies an auth id, name or role.
-- ---------------------------------------------------------------------------

create or replace function public.mps_dev_command_log_start(
  p_developer_email text,
  p_instruction_text text,
  p_task_reference text default null,
  p_model text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_instruction text;
  v_user uuid;
  v_name text;
  v_id uuid;
begin
  v_email := lower(nullif(btrim(p_developer_email), ''));
  if v_email is null then
    raise exception 'developer_email_required' using errcode = '22023';
  end if;
  if position('@' in v_email) = 0 then
    raise exception 'developer_email_invalid' using errcode = '22023';
  end if;
  v_instruction := nullif(btrim(p_instruction_text), '');
  if v_instruction is null then
    raise exception 'instruction_text_required' using errcode = '22023';
  end if;
  if char_length(v_instruction) > 20000 then
    raise exception 'instruction_text_too_long' using errcode = '22023';
  end if;

  select au.id, coalesce(nullif(btrim(s.full_name), ''), nullif(btrim(s.display_name), ''), v_email)
    into v_user, v_name
    from auth.users au
    join public.users u on u.auth_user_id = au.id
    join public.staffs s on s.id = u.staff_id
   where lower(au.email) = v_email
     and lower(btrim(u.email)) = lower(au.email)
         and au.email_confirmed_at is not null
         and coalesce(au.banned_until <= now(), true)
         and s.termination_date is null
     and lower(btrim(s.status)) = 'active'
   limit 1;
  if v_user is null then
    raise exception 'unknown_developer' using errcode = 'P0002';
  end if;

  insert into public.mps_development_command_logs (
    developer_auth_user_id, developer_name, developer_email,
    instruction_text, task_reference, model, status, started_at
  ) values (
    v_user, v_name, v_email,
    v_instruction, nullif(btrim(p_task_reference), ''), nullif(btrim(p_model), ''),
    'running', now()
  ) returning id into v_id;

  return jsonb_build_object('id', v_id, 'status', 'running');
end;
$$;

comment on function public.mps_dev_command_log_start(text, text, text, text) is
  'Service-role ingest: opens a running command log for an approved active MPS developer resolved from the supplied email. Rejects unknown/disabled developers.';

create or replace function public.mps_dev_command_log_complete(
  p_id uuid,
  p_developer_email text,
  p_status text,
  p_input_tokens bigint default null,
  p_cached_input_tokens bigint default null,
  p_output_tokens bigint default null,
  p_credits_used numeric default null,
  p_result_summary text default null,
  p_failure_reason text default null,
  p_completed_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_row public.mps_development_command_logs;
  v_completed timestamptz;
begin
  if p_id is null then
    raise exception 'command_log_id_required' using errcode = '22023';
  end if;
  if p_status not in ('completed', 'failed', 'cancelled') then
    raise exception 'invalid_command_status' using errcode = '22023';
  end if;
  v_email := lower(nullif(btrim(p_developer_email), ''));
  if v_email is null then
    raise exception 'developer_email_required' using errcode = '22023';
  end if;
  if p_credits_used is not null and p_credits_used < 0 then
    raise exception 'invalid_credits' using errcode = '22023';
  end if;
  if p_result_summary is not null and char_length(p_result_summary) > 5000 then
    raise exception 'result_summary_too_long' using errcode = '22023';
  end if;
  if p_failure_reason is not null and char_length(p_failure_reason) > 2000 then
    raise exception 'failure_reason_too_long' using errcode = '22023';
  end if;

  select * into v_row
    from public.mps_development_command_logs
   where id = p_id
   for update;
  if v_row.id is null then
    raise exception 'command_log_not_found' using errcode = 'P0002';
  end if;
  if lower(v_row.developer_email) <> v_email then
    raise exception 'developer_mismatch' using errcode = '42501';
  end if;
  if v_row.status <> 'running' then
    raise exception 'command_log_already_final' using errcode = '22023';
  end if;

  v_completed := coalesce(p_completed_at, now());
  if v_completed < v_row.started_at then
    v_completed := v_row.started_at;
  end if;

  update public.mps_development_command_logs set
    status = p_status,
    completed_at = v_completed,
    duration_seconds = greatest(0, floor(extract(epoch from (v_completed - started_at)))::int),
    input_tokens = p_input_tokens,
    cached_input_tokens = p_cached_input_tokens,
    output_tokens = p_output_tokens,
    credits_used = p_credits_used,
    result_summary = nullif(btrim(p_result_summary), ''),
    failure_reason = nullif(btrim(p_failure_reason), '')
  where id = p_id
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'status', v_row.status,
    'durationSeconds', v_row.duration_seconds,
    'completedAt', v_row.completed_at
  );
end;
$$;

comment on function public.mps_dev_command_log_complete(uuid, text, text, bigint, bigint, bigint, numeric, text, text, timestamptz) is
  'Service-role ingest: closes a running command log exactly once with its completion time, status, token usage and credits. A final row is immutable.';

revoke all on function public.mps_dev_command_log_start(text, text, text, text) from public, anon, authenticated;
revoke all on function public.mps_dev_command_log_complete(uuid, text, text, bigint, bigint, bigint, numeric, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.mps_dev_command_log_start(text, text, text, text) to service_role;
grant execute on function public.mps_dev_command_log_complete(uuid, text, text, bigint, bigint, bigint, numeric, text, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Reads (approved MPS actor only): the RPC re-resolves the MPS role server-side;
-- the client never sends a role. Business dates filter by Asia/Hong_Kong.
-- ---------------------------------------------------------------------------

alter table public.mps_development_command_logs
  add column if not exists cost_usd numeric(18, 6)
    check (cost_usd is null or cost_usd >= 0);
alter table public.mps_development_command_logs
  add column if not exists external_id text;

comment on column public.mps_development_command_logs.cost_usd is
  'Provider-metered cost in USD as reported by the source tool (opencode `cost`). Kept separate from credits_used; imports leave credits_used null.';
comment on column public.mps_development_command_logs.external_id is
  'Source identifier (e.g. opencode message id) used only to make an import idempotent per developer.';

-- Partial unique index: external_id is optional, nulls are never deduped.
create unique index if not exists mps_development_command_logs_external_idx
  on public.mps_development_command_logs (developer_auth_user_id, external_id)
  where external_id is not null;

-- ---------------------------------------------------------------------------
-- Batch import (service role only). Each record is validated on its own so one
-- bad row cannot discard a whole history; the developer is resolved from MPS
-- staff per record and a re-run of the same external_id is skipped.
-- ---------------------------------------------------------------------------

create or replace function public.mps_dev_command_log_import(p_records jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record jsonb;
  v_index integer := 0;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_rejected integer := 0;
  v_rejections jsonb := '[]'::jsonb;
  v_row_count integer := 0;
  v_email text;
  v_user uuid;
  v_name text;
  v_instruction text;
  v_status text;
  v_started timestamptz;
  v_completed timestamptz;
  v_duration integer;
begin
  if p_records is null or jsonb_typeof(p_records) <> 'array' then
    raise exception 'invalid_records' using errcode = '22023';
  end if;
  if jsonb_array_length(p_records) > 500 then
    raise exception 'too_many_records' using errcode = '22023';
  end if;

  for v_record in select value from jsonb_array_elements(p_records) loop
    v_index := v_index + 1;
    begin
      v_email := lower(nullif(btrim(v_record->>'developerEmail'), ''));
      v_instruction := nullif(btrim(v_record->>'instructionText'), '');
      v_status := coalesce(nullif(btrim(v_record->>'status'), ''), 'completed');
      if v_email is null or v_instruction is null then
        raise exception 'record_required_fields' using errcode = '22023';
      end if;
      if v_status not in ('running', 'completed', 'failed', 'cancelled') then
        raise exception 'record_invalid_status' using errcode = '22023';
      end if;
      if char_length(v_instruction) > 20000 then
        raise exception 'record_instruction_too_long' using errcode = '22023';
      end if;

      v_user := null;
      v_name := null;
      select au.id, coalesce(nullif(btrim(s.full_name), ''), nullif(btrim(s.display_name), ''), v_email)
        into v_user, v_name
        from auth.users au
        join public.users u on u.auth_user_id = au.id
        join public.staffs s on s.id = u.staff_id
       where lower(au.email) = v_email
         and lower(btrim(u.email)) = lower(au.email)
         and au.email_confirmed_at is not null
         and coalesce(au.banned_until <= now(), true)
         and s.termination_date is null
         and lower(btrim(s.status)) = 'active'
       limit 1;
      if v_user is null then
        raise exception 'unknown_developer' using errcode = 'P0002';
      end if;

      v_started := nullif(btrim(v_record->>'startedAt'), '')::timestamptz;
      v_completed := nullif(btrim(v_record->>'completedAt'), '')::timestamptz;
      if v_started is null or v_completed < v_started or (v_status = 'running' and v_completed is not null) then
        raise exception 'record_invalid_timestamps' using errcode = '22023';
      end if;
      if nullif(btrim(v_record->>'externalId'), '') is null then
        raise exception 'record_external_id_required' using errcode = '22023';
      end if;
      v_duration := case when v_completed is null then null
        else greatest(0, floor(extract(epoch from (v_completed - v_started)))::int) end;

      insert into public.mps_development_command_logs (
        developer_auth_user_id, developer_name, developer_email,
        instruction_text, task_reference, model, status,
        started_at, completed_at, duration_seconds,
        input_tokens, cached_input_tokens, output_tokens,
        credits_used, cost_usd, result_summary, failure_reason,
        external_id, created_at
      ) values (
        v_user, v_name, v_email,
        v_instruction,
        nullif(btrim(v_record->>'taskReference'), ''),
        nullif(btrim(v_record->>'model'), ''),
        v_status,
        v_started, v_completed, v_duration,
        nullif(btrim(v_record->>'inputTokens'), '')::bigint,
        nullif(btrim(v_record->>'cachedInputTokens'), '')::bigint,
        nullif(btrim(v_record->>'outputTokens'), '')::bigint,
        nullif(btrim(v_record->>'creditsUsed'), '')::numeric,
        nullif(btrim(v_record->>'costUsd'), '')::numeric,
        nullif(btrim(v_record->>'resultSummary'), ''),
        nullif(btrim(v_record->>'failureReason'), ''),
        nullif(btrim(v_record->>'externalId'), ''),
        now()
      )
      on conflict (developer_auth_user_id, external_id) where external_id is not null do nothing;

      get diagnostics v_row_count = row_count;
      if v_row_count > 0 then
        v_inserted := v_inserted + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
    exception when others then
      v_rejected := v_rejected + 1;
      if jsonb_array_length(v_rejections) < 50 then
        v_rejections := v_rejections || jsonb_build_object('index', v_index, 'error', sqlerrm);
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'inserted', v_inserted,
    'skipped', v_skipped,
    'rejected', v_rejected,
    'rejections', v_rejections
  );
end;
$$;

comment on function public.mps_dev_command_log_import(jsonb) is
  'Service-role backfill of historical commands: explicit started/completed times, per-record MPS developer resolution, and ON CONFLICT (developer, external_id) idempotency. Max 500 records per call. Credits are not invented; source cost is stored in cost_usd.';

revoke all on function public.mps_dev_command_log_import(jsonb) from public, anon, authenticated;
grant execute on function public.mps_dev_command_log_import(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Reads: recreate to expose cost_usd (same signatures/grants as 202609290005).
-- ---------------------------------------------------------------------------

create or replace function public.mps_dev_command_logs_list(
  p_from date default null,
  p_to date default null,
  p_developer uuid default null,
  p_status text default null,
  p_model text default null,
  p_search text default null,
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
  v_total bigint;
  v_rows jsonb;
begin
  v_role := private.mps_development_actor_role();
  if v_role is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select count(*) into v_total
    from public.mps_development_command_logs l
   where (p_from is null or (l.started_at at time zone 'Asia/Hong_Kong')::date >= p_from)
     and (p_to is null or (l.started_at at time zone 'Asia/Hong_Kong')::date <= p_to)
     and (p_developer is null or l.developer_auth_user_id = p_developer)
     and (p_status is null or l.status = p_status)
     and (p_model is null or l.model = p_model)
     and (p_search is null or btrim(p_search) = ''
       or l.instruction_text ilike '%' || p_search || '%'
       or coalesce(l.result_summary, '') ilike '%' || p_search || '%'
       or coalesce(l.task_reference, '') ilike '%' || p_search || '%');

  select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc, x.id desc), '[]'::jsonb)
    into v_rows
    from (
      select
        l.id,
        l.developer_auth_user_id,
        l.developer_name,
        l.developer_email,
        l.instruction_text,
        l.task_reference,
        l.model,
        l.status,
        l.started_at,
        l.completed_at,
        l.duration_seconds,
        l.input_tokens,
        l.cached_input_tokens,
        l.output_tokens,
        l.credits_used,
        l.cost_usd,
        l.result_summary,
        l.failure_reason,
        l.external_id,
        l.created_at,
        (l.started_at at time zone 'Asia/Hong_Kong')::date as business_date
      from public.mps_development_command_logs l
     where (p_from is null or (l.started_at at time zone 'Asia/Hong_Kong')::date >= p_from)
       and (p_to is null or (l.started_at at time zone 'Asia/Hong_Kong')::date <= p_to)
       and (p_developer is null or l.developer_auth_user_id = p_developer)
       and (p_status is null or l.status = p_status)
       and (p_model is null or l.model = p_model)
       and (p_search is null or btrim(p_search) = ''
         or l.instruction_text ilike '%' || p_search || '%'
         or coalesce(l.result_summary, '') ilike '%' || p_search || '%'
         or coalesce(l.task_reference, '') ilike '%' || p_search || '%')
     order by l.started_at desc, l.id desc
     limit greatest(1, least(coalesce(p_limit, 15), 2000))
     offset greatest(0, coalesce(p_offset, 0))
    ) x;

  return jsonb_build_object('rows', v_rows, 'total', v_total);
end;
$$;

create or replace function public.mps_dev_command_logs_analytics(
  p_from date default null,
  p_to date default null,
  p_developer uuid default null,
  p_status text default null,
  p_model text default null,
  p_search text default null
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
  v_top jsonb;
  v_filters jsonb;
  v_daily jsonb;
  v_devs jsonb;
begin
  v_role := private.mps_development_actor_role();
  if v_role is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'todayCommandCount', count(*) filter (where hk_date = v_today),
    'todayCompletedCount', count(*) filter (where hk_date = v_today and status = 'completed'),
    'todayRunningCount', count(*) filter (where hk_date = v_today and status = 'running'),
    'todayFailedCount', count(*) filter (where hk_date = v_today and status = 'failed'),
    'todayCredits', coalesce(sum(credits_used) filter (where hk_date = v_today), 0),
    'todayCostUsd', coalesce(sum(cost_usd) filter (where hk_date = v_today), 0),
    'todayDurationSeconds', coalesce(sum(duration_seconds) filter (where hk_date = v_today and status = 'completed'), 0),
    'monthDurationSeconds', coalesce(sum(duration_seconds) filter (where hk_date >= v_month_start and hk_date < v_month_start + interval '1 month' and status = 'completed'), 0),
    'monthCostUsd', coalesce(sum(cost_usd) filter (where hk_date >= v_month_start), 0),
    'appDurationSeconds', coalesce(sum(duration_seconds) filter (where status = 'completed'), 0),
    'appCostUsd', coalesce(sum(cost_usd), 0),
    'appCommandCount', count(*),
    'appCompletedCount', count(*) filter (where status = 'completed')
  ) into v_top
  from (
    select l.*, (l.started_at at time zone 'Asia/Hong_Kong')::date as hk_date
    from public.mps_development_command_logs l
  ) raw;

  select jsonb_build_object(
    'developers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'email', d.email)
        order by d.name)
      from (
        select distinct on (developer_auth_user_id)
          developer_auth_user_id as id, developer_name as name, developer_email as email
        from public.mps_development_command_logs
        where developer_auth_user_id is not null
        order by developer_auth_user_id, started_at desc, id desc
      ) d
    ), '[]'::jsonb),
    'models', coalesce((
      select jsonb_agg(m.model order by m.model)
      from (select distinct model from public.mps_development_command_logs where model is not null) m
    ), '[]'::jsonb)
  ) into v_filters;

  select coalesce(jsonb_agg(jsonb_build_object(
      'businessDate', d.business_date,
      'developerId', d.developer_auth_user_id,
      'developerName', d.developer_name,
      'developerEmail', d.developer_email,
      'totalCommands', d.total_commands,
      'completedCount', d.completed_count,
      'failedCount', d.failed_count,
      'cancelledCount', d.cancelled_count,
      'runningCount', d.running_count,
      'completionRate', d.completion_rate,
      'totalCredits', d.total_credits,
      'totalCostUsd', d.total_cost,
      'totalDurationSeconds', d.total_duration_seconds,
      'avgCompletionSeconds', d.avg_completion_seconds,
      'completionsPerHour', d.completions_per_hour,
      'avgCreditPerCommand', d.avg_credit_per_command
    ) order by d.business_date desc, d.developer_name), '[]'::jsonb)
    into v_daily
    from (
      select
        (l.started_at at time zone 'Asia/Hong_Kong')::date as business_date,
        l.developer_auth_user_id,
        l.developer_name,
        l.developer_email,
        count(*)::int as total_commands,
        count(*) filter (where l.status = 'completed')::int as completed_count,
        count(*) filter (where l.status = 'failed')::int as failed_count,
        count(*) filter (where l.status = 'cancelled')::int as cancelled_count,
        count(*) filter (where l.status = 'running')::int as running_count,
        case when count(*) > 0
          then round((count(*) filter (where l.status = 'completed'))::numeric / count(*), 4)
          else 0 end as completion_rate,
        coalesce(sum(l.credits_used), 0) as total_credits,
        coalesce(sum(l.cost_usd), 0) as total_cost,
        coalesce(sum(l.duration_seconds), 0)::bigint as total_duration_seconds,
        case when count(*) filter (where l.status = 'completed') > 0
          then round(coalesce(sum(l.duration_seconds), 0)::numeric
            / (count(*) filter (where l.status = 'completed')))::bigint
          else null end as avg_completion_seconds,
        case when coalesce(sum(l.duration_seconds), 0) > 0
          then round((count(*) filter (where l.status = 'completed'))::numeric * 3600
            / sum(l.duration_seconds), 2)
          else 0 end as completions_per_hour,
        case when count(*) > 0
          then round(coalesce(sum(l.credits_used), 0) / count(*), 4)
          else 0 end as avg_credit_per_command
      from public.mps_development_command_logs l
      where (p_from is null or (l.started_at at time zone 'Asia/Hong_Kong')::date >= p_from)
        and (p_to is null or (l.started_at at time zone 'Asia/Hong_Kong')::date <= p_to)
        and (p_developer is null or l.developer_auth_user_id = p_developer)
        and (p_status is null or l.status = p_status)
        and (p_model is null or l.model = p_model)
        and (p_search is null or btrim(p_search) = ''
          or l.instruction_text ilike '%' || p_search || '%'
          or coalesce(l.result_summary, '') ilike '%' || p_search || '%'
          or coalesce(l.task_reference, '') ilike '%' || p_search || '%')
      group by 1, 2, 3, 4
    ) d;

  select coalesce(jsonb_agg(jsonb_build_object(
      'developerId', n.developer_auth_user_id,
      'developerName', n.developer_name,
      'developerEmail', n.developer_email,
      'totalCommands', n.total_commands,
      'completedCount', n.completed,
      'failedCount', n.failed,
      'completionRate', round(n.completion_rate, 4),
      'avgCompletionSeconds', n.avg_completion_seconds,
      'dailyAvgSeconds', round(n.daily_avg_seconds),
      'totalCredits', n.total_credits,
      'totalCostUsd', n.total_cost,
      'avgCreditPerCommand', round(n.avg_credit_per_command, 4),
      'completionsPerHour', round(n.completions_per_hour, 2),
      'activeDays', n.active_days,
      'score', n.score,
      'rank', n.rank
    ) order by n.rank), '[]'::jsonb)
    into v_devs
    from (
      select f.*, rank() over (order by f.score desc, f.completed desc) as rank
      from (
        select s.*,
          round(greatest(0, least(100,
            0.30 * s.s_cr + 0.25 * s.s_cph + 0.20 * s.s_act
            + 0.15 * s.s_acpc + 0.10 * s.s_fr)), 1) as score
        from (
          select m.*, b.*,
            case when b.cr_hi = b.cr_lo then 100
              else ((m.completion_rate - b.cr_lo) / (b.cr_hi - b.cr_lo)) * 100 end as s_cr,
            case when b.cph_hi = b.cph_lo then 100
              else ((m.completions_per_hour - b.cph_lo) / (b.cph_hi - b.cph_lo)) * 100 end as s_cph,
            case when m.avg_completion_seconds is null then 0
              when b.act_hi = b.act_lo then 100
              else (1 - ((m.avg_completion_seconds - b.act_lo) / (b.act_hi - b.act_lo))) * 100 end as s_act,
            case when b.acpc_hi = b.acpc_lo then 100
              else (1 - ((m.avg_credit_per_command - b.acpc_lo) / (b.acpc_hi - b.acpc_lo))) * 100 end as s_acpc,
            case when b.fr_hi = b.fr_lo then 100
              else (1 - ((m.fail_rate - b.fr_lo) / (b.fr_hi - b.fr_lo))) * 100 end as s_fr
          from (
            select
              developer_auth_user_id, developer_name, developer_email,
              count(*)::numeric as total_commands,
              count(*) filter (where status = 'completed')::numeric as completed,
              count(*) filter (where status = 'failed')::numeric as failed,
              coalesce(sum(duration_seconds), 0)::numeric as total_duration,
              coalesce(sum(credits_used), 0)::numeric as total_credits,
              coalesce(sum(cost_usd), 0)::numeric as total_cost,
              count(distinct hk_date)::numeric as active_days,
              case when count(*) > 0
                then (count(*) filter (where status = 'completed'))::numeric / count(*)
                else 0 end as completion_rate,
              case when count(*) filter (where status = 'completed') > 0
                then coalesce(sum(duration_seconds), 0)::numeric
                  / (count(*) filter (where status = 'completed'))
                else null end as avg_completion_seconds,
              case when coalesce(sum(duration_seconds), 0) > 0
                then (count(*) filter (where status = 'completed'))::numeric * 3600
                  / sum(duration_seconds)
                else 0 end as completions_per_hour,
              case when count(*) > 0
                then coalesce(sum(credits_used), 0)::numeric / count(*)
                else 0 end as avg_credit_per_command,
              case when count(distinct hk_date) > 0
                then coalesce(sum(duration_seconds), 0)::numeric / count(distinct hk_date)
                else 0 end as daily_avg_seconds,
              case when count(*) > 0
                then (count(*) filter (where status = 'failed'))::numeric / count(*)
                else 0 end as fail_rate
            from (
              select l.*, (l.started_at at time zone 'Asia/Hong_Kong')::date as hk_date
              from public.mps_development_command_logs l
              where (p_from is null or (l.started_at at time zone 'Asia/Hong_Kong')::date >= p_from)
                and (p_to is null or (l.started_at at time zone 'Asia/Hong_Kong')::date <= p_to)
                and (p_developer is null or l.developer_auth_user_id = p_developer)
                and (p_status is null or l.status = p_status)
                and (p_model is null or l.model = p_model)
                and (p_search is null or btrim(p_search) = ''
                  or l.instruction_text ilike '%' || p_search || '%'
                  or coalesce(l.result_summary, '') ilike '%' || p_search || '%'
                  or coalesce(l.task_reference, '') ilike '%' || p_search || '%')
            ) f
            group by 1, 2, 3
          ) m
          cross join (
            select
              min(completion_rate) as cr_lo, max(completion_rate) as cr_hi,
              min(completions_per_hour) as cph_lo, max(completions_per_hour) as cph_hi,
              min(avg_completion_seconds) as act_lo, max(avg_completion_seconds) as act_hi,
              min(avg_credit_per_command) as acpc_lo, max(avg_credit_per_command) as acpc_hi,
              min(fail_rate) as fr_lo, max(fail_rate) as fr_hi
            from (
              select
                case when count(*) > 0
                  then (count(*) filter (where status = 'completed'))::numeric / count(*)
                  else 0 end as completion_rate,
                case when coalesce(sum(duration_seconds), 0) > 0
                  then (count(*) filter (where status = 'completed'))::numeric * 3600 / sum(duration_seconds)
                  else 0 end as completions_per_hour,
                case when count(*) filter (where status = 'completed') > 0
                  then coalesce(sum(duration_seconds), 0)::numeric
                    / (count(*) filter (where status = 'completed'))
                  else null end as avg_completion_seconds,
                case when count(*) > 0
                  then coalesce(sum(credits_used), 0)::numeric / count(*)
                  else 0 end as avg_credit_per_command,
                case when count(*) > 0
                  then (count(*) filter (where status = 'failed'))::numeric / count(*)
                  else 0 end as fail_rate
              from (
                select l.*, (l.started_at at time zone 'Asia/Hong_Kong')::date as hk_date
                from public.mps_development_command_logs l
                where (p_from is null or (l.started_at at time zone 'Asia/Hong_Kong')::date >= p_from)
                  and (p_to is null or (l.started_at at time zone 'Asia/Hong_Kong')::date <= p_to)
                  and (p_developer is null or l.developer_auth_user_id = p_developer)
                  and (p_status is null or l.status = p_status)
                  and (p_model is null or l.model = p_model)
                  and (p_search is null or btrim(p_search) = ''
                    or l.instruction_text ilike '%' || p_search || '%'
                    or coalesce(l.result_summary, '') ilike '%' || p_search || '%'
                    or coalesce(l.task_reference, '') ilike '%' || p_search || '%')
              ) f2
              group by developer_auth_user_id
            ) per_dev
          ) b
        ) s
      ) f
    ) n;

  return jsonb_build_object(
    'top', v_top,
    'filterOptions', v_filters,
    'dailyStats', v_daily,
    'developers', v_devs
  );
end;
$$;

revoke all on function public.mps_dev_command_logs_list(date, date, uuid, text, text, text, integer, integer) from public, anon;
revoke all on function public.mps_dev_command_logs_analytics(date, date, uuid, text, text, text) from public, anon;
grant execute on function public.mps_dev_command_logs_list(date, date, uuid, text, text, text, integer, integer) to authenticated;
grant execute on function public.mps_dev_command_logs_analytics(date, date, uuid, text, text, text) to authenticated;

create table if not exists public.mps_development_command_log_deletions (
  external_id text primary key,
  developer_auth_user_id uuid,
  deleted_at timestamptz not null default now(),
  deleted_by uuid
);

-- Upgrades the very first shape of this table (composite PK with a NOT NULL
-- developer): a Production backfill carries developer_auth_user_id = null for
-- every row, so keying on the developer would make those deletions
-- untombstonable. external_id alone identifies the source record, and both
-- sides of the re-import guard compare it, so the guard also fires when the
-- developer could not be resolved.
alter table public.mps_development_command_log_deletions
  drop constraint if exists mps_development_command_log_deletions_pkey;
alter table public.mps_development_command_log_deletions
  alter column developer_auth_user_id drop not null;
alter table public.mps_development_command_log_deletions
  add primary key (external_id);

comment on table public.mps_development_command_log_deletions is
  'MPS-owned tombstone: external ids of 每日指令記錄 rows that were deleted by hand. A deleted command is never re-imported — the BEFORE INSERT guard on mps_development_command_logs skips a matching record. Keyed by external_id alone (the developer column is informational and may be null, as in the Production backfill). RLS enabled with no policies and no anon/authenticated/service_role grants; rows are written only by the SECURITY DEFINER triggers.';

alter table public.mps_development_command_log_deletions enable row level security;
revoke all on public.mps_development_command_log_deletions
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- DELETE → tombstone. Fires for every delete path (dashboard, table editor,
-- service role), so the record of "this was removed on purpose" survives the
-- row itself.
-- ---------------------------------------------------------------------------

create or replace function public.mps_development_command_logs_tombstone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted_by uuid;
begin
  if old.external_id is null then
    return old;
  end if;
  -- auth.uid() is unavailable for service-role deletes; never fail a delete
  -- just because the actor could not be resolved. A null developer (the
  -- Production backfill stores none) must still be tombstoned.
  begin
    v_deleted_by := auth.uid();
  exception when others then
    v_deleted_by := null;
  end;
  insert into public.mps_development_command_log_deletions
    (external_id, developer_auth_user_id, deleted_at, deleted_by)
  values (old.external_id, old.developer_auth_user_id, now(), v_deleted_by)
  on conflict (external_id) do nothing;
  return old;
end;
$$;

drop trigger if exists mps_development_command_logs_tombstone
  on public.mps_development_command_logs;
create trigger mps_development_command_logs_tombstone
  before delete on public.mps_development_command_logs
  for each row
  execute function public.mps_development_command_logs_tombstone();

-- ---------------------------------------------------------------------------
-- INSERT guard: a tombstoned external id is silently not inserted, so the
-- import RPC reports it as skipped (row_count = 0) exactly like an existing
-- row. Covers every write path, not only the importer.
-- ---------------------------------------------------------------------------

create or replace function public.mps_development_command_log_reinsert_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.external_id is not null
     and exists (
       select 1
         from public.mps_development_command_log_deletions d
        where d.external_id = new.external_id
     ) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists mps_development_command_log_reinsert_guard
  on public.mps_development_command_logs;
create trigger mps_development_command_log_reinsert_guard
  before insert on public.mps_development_command_logs
  for each row
  execute function public.mps_development_command_log_reinsert_guard();

create or replace function public.mps_dev_command_log_delete(
  p_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_row public.mps_development_command_logs;
begin
  if p_id is null then
    raise exception 'command_log_id_required' using errcode = '22023';
  end if;

  -- Identity is resolved from the authenticated UID; the client never sends an
  -- email or role. Only the named operator account (an approved, active MPS
  -- staff) may delete command-log rows.
  select lower(au.email) into v_email
    from auth.users au
    join public.users u on u.auth_user_id = au.id
    join public.staffs s on s.id = u.staff_id
   where au.id = auth.uid()
     and lower(btrim(u.email)) = lower(au.email)
         and au.email_confirmed_at is not null
         and coalesce(au.banned_until <= now(), true)
         and s.termination_date is null
     and lower(btrim(s.status)) = 'active'
   limit 1;

  if v_email is distinct from 'cfb.system@chifung.net'
     or private.mps_development_actor_role() is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;

  delete from public.mps_development_command_logs
   where id = p_id
   returning * into v_row;

  if v_row.id is null then
    raise exception 'command_log_not_found' using errcode = 'P0002';
  end if;

  -- The tombstone trigger has already recorded external_id before this returns.
  return jsonb_build_object('id', v_row.id, 'deleted', true, 'externalId', v_row.external_id);
end;
$$;

comment on function public.mps_dev_command_log_delete(uuid) is
  'Controlled delete for 每日指令記錄: only the operator account cfb.system@chifung.net may delete a row. Identity is re-resolved from auth.uid() server-side; the client never sends an email or role. The deletion feeds the existing tombstone so the importer never restores the removed record.';

revoke all on function public.mps_dev_command_log_delete(uuid) from public, anon;
grant execute on function public.mps_dev_command_log_delete(uuid) to authenticated;

commit;
