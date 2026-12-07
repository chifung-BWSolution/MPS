-- ALT Pilot Framer plugin: pairing sessions + fill tasks.
-- Additive only; does not modify existing ALT tables.

create table if not exists public.alt_plugin_sessions (
  id uuid primary key default gen_random_uuid(),
  pairing_code text not null unique,
  user_id uuid not null,
  site_target_id uuid not null references public.alt_site_targets(id) on delete cascade,
  project_id text not null,
  token_hash text,
  status text not null default 'pending'
    check (status in ('pending', 'paired', 'revoked')),
  expires_at timestamptz not null,
  paired_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists alt_plugin_sessions_target_seen_idx
  on public.alt_plugin_sessions (site_target_id, last_seen_at desc);

create index if not exists alt_plugin_sessions_code_idx
  on public.alt_plugin_sessions (pairing_code);

create table if not exists public.alt_plugin_tasks (
  id uuid primary key default gen_random_uuid(),
  site_target_id uuid not null references public.alt_site_targets(id) on delete cascade,
  run_id uuid not null references public.alt_runs(id) on delete cascade,
  suggestion_ids jsonb not null default '[]'::jsonb,
  payload jsonb not null default '[]'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'delivered', 'completed', 'cancelled', 'failed')),
  created_by uuid,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  completed_at timestamptz,
  result jsonb,
  error text
);

create index if not exists alt_plugin_tasks_target_status_idx
  on public.alt_plugin_tasks (site_target_id, status, created_at desc);

alter table public.alt_plugin_sessions enable row level security;
alter table public.alt_plugin_tasks enable row level security;

-- No anon/authenticated policies: only the Edge functions (service role) touch these.
