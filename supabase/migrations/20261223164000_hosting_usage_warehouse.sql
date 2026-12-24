-- Hosting usage warehouse for Vercel and Supabase projects.
-- Pages read these tables. Only the sync-hosting-usage Edge Function writes cost rows.
-- website/system records link to hosting projects through webandsystem_hosting_projects.

CREATE TABLE IF NOT EXISTS public.hosting_projects (
  id text PRIMARY KEY,
  provider text NOT NULL,
  external_id text NOT NULL,
  name text NOT NULL,
  region text NOT NULL DEFAULT '',
  cost_kind text NOT NULL,
  api_requests_7d numeric NOT NULL DEFAULT 0,
  detail text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hosting_projects_provider_known CHECK (provider IN ('vercel', 'supabase')),
  CONSTRAINT hosting_projects_cost_kind_known CHECK (cost_kind IN ('billed', 'estimated')),
  CONSTRAINT hosting_projects_provider_external_unique UNIQUE (provider, external_id)
);

CREATE INDEX IF NOT EXISTS hosting_projects_provider_active_idx
  ON public.hosting_projects (provider, is_active);
CREATE INDEX IF NOT EXISTS hosting_projects_name_idx
  ON public.hosting_projects (name);

COMMENT ON TABLE public.hosting_projects IS
  'Vercel or Supabase hosting projects that incur usage cost. Not webandsystem_list rows.';

CREATE TABLE IF NOT EXISTS public.hosting_project_daily_costs (
  hosting_project_id text NOT NULL REFERENCES public.hosting_projects(id) ON DELETE CASCADE,
  cost_date date NOT NULL,
  cost_usd numeric NOT NULL DEFAULT 0,
  cost_kind text NOT NULL,
  services jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hosting_project_id, cost_date),
  CONSTRAINT hosting_project_daily_costs_kind_known CHECK (cost_kind IN ('billed', 'estimated')),
  CONSTRAINT hosting_project_daily_costs_services_array CHECK (jsonb_typeof(services) = 'array')
);

CREATE INDEX IF NOT EXISTS hosting_project_daily_costs_date_idx
  ON public.hosting_project_daily_costs (cost_date);

COMMENT ON TABLE public.hosting_project_daily_costs IS
  'Daily USD hosting cost per hosting project. Vercel is billed; Supabase is currently estimated.';

CREATE TABLE IF NOT EXISTS public.webandsystem_hosting_projects (
  website_profile_id text NOT NULL REFERENCES public.webandsystem_list(id) ON DELETE CASCADE,
  hosting_project_id text NOT NULL REFERENCES public.hosting_projects(id) ON DELETE CASCADE,
  link_source text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (website_profile_id, hosting_project_id),
  CONSTRAINT webandsystem_hosting_projects_source_known CHECK (link_source IN ('manual', 'auto'))
);

CREATE INDEX IF NOT EXISTS webandsystem_hosting_projects_hosting_idx
  ON public.webandsystem_hosting_projects (hosting_project_id);

COMMENT ON TABLE public.webandsystem_hosting_projects IS
  'Many-to-many links between webandsystem_list records and hosting_projects.';

CREATE TABLE IF NOT EXISTS public.hosting_sync_runs (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'running',
  trigger_source text NOT NULL DEFAULT 'manual',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  projects_synced integer NOT NULL DEFAULT 0,
  rows_upserted integer NOT NULL DEFAULT 0,
  links_created integer NOT NULL DEFAULT 0,
  error_message text,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT hosting_sync_runs_status_known CHECK (status IN ('running', 'success', 'error')),
  CONSTRAINT hosting_sync_runs_trigger_known CHECK (trigger_source IN ('cron', 'manual', 'stale')),
  CONSTRAINT hosting_sync_runs_warnings_array CHECK (jsonb_typeof(warnings) = 'array'),
  CONSTRAINT hosting_sync_runs_meta_object CHECK (jsonb_typeof(meta) = 'object')
);

CREATE INDEX IF NOT EXISTS hosting_sync_runs_started_idx
  ON public.hosting_sync_runs (started_at DESC);

COMMENT ON TABLE public.hosting_sync_runs IS
  'Audit log for hosting usage sync from Vercel and Supabase APIs.';

ALTER TABLE public.hosting_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hosting_project_daily_costs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webandsystem_hosting_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hosting_sync_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hosting_projects FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.hosting_project_daily_costs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.webandsystem_hosting_projects FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.hosting_sync_runs FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.hosting_projects TO authenticated;
GRANT SELECT ON TABLE public.hosting_project_daily_costs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.webandsystem_hosting_projects TO authenticated;
GRANT SELECT ON TABLE public.hosting_sync_runs TO authenticated;

GRANT ALL ON TABLE public.hosting_projects TO service_role;
GRANT ALL ON TABLE public.hosting_project_daily_costs TO service_role;
GRANT ALL ON TABLE public.webandsystem_hosting_projects TO service_role;
GRANT ALL ON TABLE public.hosting_sync_runs TO service_role;

DROP POLICY IF EXISTS "Authenticated read hosting_projects" ON public.hosting_projects;
CREATE POLICY "Authenticated read hosting_projects"
  ON public.hosting_projects FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated read hosting_project_daily_costs" ON public.hosting_project_daily_costs;
CREATE POLICY "Authenticated read hosting_project_daily_costs"
  ON public.hosting_project_daily_costs FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated read webandsystem_hosting_projects" ON public.webandsystem_hosting_projects;
CREATE POLICY "Authenticated read webandsystem_hosting_projects"
  ON public.webandsystem_hosting_projects FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Authenticated insert webandsystem_hosting_projects" ON public.webandsystem_hosting_projects;
CREATE POLICY "Authenticated insert webandsystem_hosting_projects"
  ON public.webandsystem_hosting_projects FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Authenticated update webandsystem_hosting_projects" ON public.webandsystem_hosting_projects;
CREATE POLICY "Authenticated update webandsystem_hosting_projects"
  ON public.webandsystem_hosting_projects FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Authenticated delete webandsystem_hosting_projects" ON public.webandsystem_hosting_projects;
CREATE POLICY "Authenticated delete webandsystem_hosting_projects"
  ON public.webandsystem_hosting_projects FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated read hosting_sync_runs" ON public.hosting_sync_runs;
CREATE POLICY "Authenticated read hosting_sync_runs"
  ON public.hosting_sync_runs FOR SELECT TO authenticated USING (true);

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  src_cmd text;
  new_cmd text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'hosting-usage-daily'
  ) THEN
    RETURN;
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname IN (
    'google-ads-incremental-daily',
    'ga4-incremental-daily',
    'facebook-ads-incremental-daily',
    'asana-pitching-daily'
  )
    AND command ILIKE '%net.http_post%'
    AND command ILIKE '%/functions/v1/%'
  ORDER BY CASE jobname
    WHEN 'google-ads-incremental-daily' THEN 1
    WHEN 'ga4-incremental-daily' THEN 2
    WHEN 'asana-pitching-daily' THEN 3
    ELSE 4
  END
  LIMIT 1;

  IF src_cmd IS NULL THEN
    RAISE NOTICE
      'hosting-usage-daily not created — no existing functions HTTP cron to clone auth from';
    RETURN;
  END IF;

  new_cmd := regexp_replace(
    src_cmd,
    'functions/v1/[^'']+',
    'functions/v1/sync-hosting-usage'
  );

  -- 05:15 Asia/Hong_Kong is 21:15 UTC.
  PERFORM cron.schedule(
    'hosting-usage-daily',
    '15 21 * * *',
    new_cmd
  );
END
$$;
