-- ALT Pilot · GrokBot fill task reliability
-- Adds task lifecycle metadata and a watchdog so a sleeping/offline worker
-- cannot leave tasks in `running` forever. Additive only.

alter table public.alt_grokbot_tasks
  add column if not exists dispatched_at timestamptz,
  add column if not exists attempts integer not null default 0,
  add column if not exists last_error text,
  add column if not exists deadline_at timestamptz;

create index if not exists alt_grokbot_tasks_watchdog_idx
  on public.alt_grokbot_tasks (status, coalesce(dispatched_at, created_at))
  where kind = 'fill_alt';

create or replace function public.alt_grokbot_watchdog()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer := 0;
  changed integer := 0;
begin
  -- pending: never dispatched within 10 minutes
  update public.alt_grokbot_tasks
     set status = 'failed',
         last_error = 'dispatch_timeout',
         completed_at = now(),
         updated_at = now()
   where kind = 'fill_alt'
     and status = 'pending'
     and created_at < now() - interval '10 minutes';
  get diagnostics changed = row_count;
  affected := affected + changed;

  -- running: dispatched but worker never claimed it before its deadline (default 30 min)
  update public.alt_grokbot_tasks
     set status = 'failed',
         last_error = 'worker_timeout',
         completed_at = now(),
         updated_at = now()
   where kind = 'fill_alt'
     and status = 'running'
     and claimed_at is null
     and coalesce(deadline_at, coalesce(dispatched_at, created_at) + interval '30 minutes') < now();
  get diagnostics changed = row_count;
  affected := affected + changed;

  -- running: claimed but no callback within 45 minutes
  update public.alt_grokbot_tasks
     set status = 'failed',
         last_error = 'worker_timeout',
         completed_at = now(),
         updated_at = now()
   where kind = 'fill_alt'
     and status = 'running'
     and claimed_at is not null
     and claimed_at < now() - interval '45 minutes';
  get diagnostics changed = row_count;
  affected := affected + changed;

  return affected;
end;
$$;

revoke all on function public.alt_grokbot_watchdog() from anon, authenticated;
grant execute on function public.alt_grokbot_watchdog() to service_role;

do $$
begin
  perform cron.unschedule('alt-grokbot-watchdog');
exception when others then
  null;
end;
$$;

select cron.schedule(
  'alt-grokbot-watchdog',
  '*/2 * * * *',
  'select public.alt_grokbot_watchdog();'
);
