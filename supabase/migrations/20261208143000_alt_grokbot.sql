-- ALT Pilot × GrokBot: external Google "People Also Search For" 14-day keyword cache,
-- local Chrome "Login" bridge task queue, and worker heartbeat table.
-- Additive only; does not drop or alter existing ALT Pilot columns.

create table if not exists public.alt_keyword_research_cache (
  normalized_seed text not null,
  lang text not null default 'zh-HK',
  region text not null default 'HK',
  seed_query text not null,
  related_keywords jsonb not null default '[]'::jsonb,
  source text not null default 'grokbot_google_related',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  primary key (normalized_seed, lang, region)
);

create index if not exists alt_keyword_research_cache_expires_idx
  on public.alt_keyword_research_cache (expires_at);

create table if not exists public.alt_grokbot_tasks (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('generate_alt', 'fill_alt')),
  run_id uuid references public.alt_runs(id) on delete cascade,
  site_id text,
  site_target_id uuid references public.alt_site_targets(id) on delete set null,
  platform text not null default 'unknown',
  page_url text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  idempotency_key text not null default '',
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  progress jsonb not null default '{"done":0,"total":0}'::jsonb,
  error text,
  worker_id text,
  created_by text,
  claimed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists alt_grokbot_tasks_queue_idx
  on public.alt_grokbot_tasks (status, kind, created_at asc);

create index if not exists alt_grokbot_tasks_run_idx
  on public.alt_grokbot_tasks (run_id, created_at desc);

create index if not exists alt_grokbot_tasks_idempotency_idx
  on public.alt_grokbot_tasks (idempotency_key)
  where idempotency_key <> '';

create table if not exists public.alt_grokbot_workers (
  worker_id text primary key,
  profile_name text not null default 'Login',
  capabilities jsonb not null default '[]'::jsonb,
  status text not null default 'online'
    check (status in ('online', 'busy', 'offline')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists alt_grokbot_workers_seen_idx
  on public.alt_grokbot_workers (last_seen_at desc);

alter table public.alt_keyword_research_cache enable row level security;
alter table public.alt_grokbot_tasks enable row level security;
alter table public.alt_grokbot_workers enable row level security;

drop policy if exists alt_grokbot_tasks_authenticated_read on public.alt_grokbot_tasks;
create policy alt_grokbot_tasks_authenticated_read
  on public.alt_grokbot_tasks
  for select
  to authenticated
  using (true);

drop policy if exists alt_grokbot_workers_authenticated_read on public.alt_grokbot_workers;
create policy alt_grokbot_workers_authenticated_read
  on public.alt_grokbot_workers
  for select
  to authenticated
  using (true);

-- New public tables inherit broad default grants. Keep writes on the service role.
-- Authenticated users may only read the task queue and worker heartbeat.
revoke all on table public.alt_keyword_research_cache from anon, authenticated;
revoke all on table public.alt_grokbot_tasks from anon, authenticated;
revoke all on table public.alt_grokbot_workers from anon, authenticated;
grant select, insert, update, delete on table public.alt_keyword_research_cache to service_role;
grant select, insert, update, delete on table public.alt_grokbot_tasks to service_role;
grant select, insert, update, delete on table public.alt_grokbot_workers to service_role;
grant select on table public.alt_grokbot_tasks to authenticated;
grant select on table public.alt_grokbot_workers to authenticated;
