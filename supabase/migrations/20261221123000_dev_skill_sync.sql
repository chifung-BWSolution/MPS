-- Weekly GitHub skill refresh for rows already imported at #system-dev/dev-rules.
-- Monday 06:00 Asia/Hong_Kong is Sunday 22:00 UTC (cron 0 22 * * 0).
-- A 5-minute tick continues unfinished jobs so translation stays inside the Edge Function time limit.
-- Auth is cloned from an existing functions HTTP cron so the service_role bearer is never written here.

ALTER TABLE public.dev_skills
  ADD COLUMN IF NOT EXISTS last_github_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_github_sync_error text;

COMMENT ON COLUMN public.dev_skills.last_github_checked_at IS
  'Last time the weekly GitHub skill sync checked this imported skill.';
COMMENT ON COLUMN public.dev_skills.last_github_sync_error IS
  'Last weekly GitHub skill sync error. Null when the latest check succeeded.';

CREATE TABLE IF NOT EXISTS public.dev_skill_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id uuid NOT NULL REFERENCES public.dev_skills(id) ON DELETE CASCADE,
  week_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  github_sha text NOT NULL DEFAULT '',
  original_files jsonb NOT NULL DEFAULT '{}'::jsonb,
  translated_files jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dev_skill_sync_jobs_week_key_format CHECK (week_key ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT dev_skill_sync_jobs_status_known CHECK (
    status IN ('pending', 'checking', 'translating', 'done', 'skipped', 'failed')
  ),
  CONSTRAINT dev_skill_sync_jobs_sha_length CHECK (char_length(github_sha) <= 64),
  CONSTRAINT dev_skill_sync_jobs_original_files_object CHECK (jsonb_typeof(original_files) = 'object'),
  CONSTRAINT dev_skill_sync_jobs_translated_files_object CHECK (jsonb_typeof(translated_files) = 'object'),
  CONSTRAINT dev_skill_sync_jobs_attempts_nonnegative CHECK (attempts >= 0),
  CONSTRAINT dev_skill_sync_jobs_skill_week_unique UNIQUE (skill_id, week_key)
);

CREATE INDEX IF NOT EXISTS dev_skill_sync_jobs_week_status_idx
  ON public.dev_skill_sync_jobs (week_key, status, created_at);

COMMENT ON TABLE public.dev_skill_sync_jobs IS
  'Queue for the Monday GitHub skill refresh. Staging JSON holds in-progress translations and is not written to dev_skills until a skill is complete.';

CREATE OR REPLACE FUNCTION public.dev_skill_sync_jobs_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.dev_skill_sync_jobs_touch_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dev_skill_sync_jobs_touch_updated_at() TO service_role;

DROP TRIGGER IF EXISTS dev_skill_sync_jobs_touch_updated_at ON public.dev_skill_sync_jobs;
CREATE TRIGGER dev_skill_sync_jobs_touch_updated_at
BEFORE UPDATE ON public.dev_skill_sync_jobs
FOR EACH ROW
EXECUTE FUNCTION public.dev_skill_sync_jobs_touch_updated_at();

ALTER TABLE public.dev_skill_sync_jobs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dev_skill_sync_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.dev_skill_sync_jobs TO authenticated;
GRANT ALL ON TABLE public.dev_skill_sync_jobs TO service_role;

DROP POLICY IF EXISTS "Allow select on dev_skill_sync_jobs" ON public.dev_skill_sync_jobs;
CREATE POLICY "Allow select on dev_skill_sync_jobs"
  ON public.dev_skill_sync_jobs FOR SELECT TO authenticated USING (true);

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  src_cmd text;
  weekly_cmd text;
  tick_cmd text;
BEGIN
  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname IN (
    'annual-fees-reminder-weekly',
    'kol-new-apply-digest',
    'project-progress-digest',
    'receivables-alert-daily',
    'google-ads-incremental-daily'
  )
    AND command ILIKE '%net.http_post%'
    AND command ILIKE '%/functions/v1/%'
  ORDER BY CASE jobname
    WHEN 'annual-fees-reminder-weekly' THEN 1
    WHEN 'kol-new-apply-digest' THEN 2
    WHEN 'project-progress-digest' THEN 3
    WHEN 'receivables-alert-daily' THEN 4
    ELSE 5
  END
  LIMIT 1;

  IF src_cmd IS NULL THEN
    SELECT command INTO src_cmd
    FROM cron.job
    WHERE command ILIKE '%net.http_post%'
      AND command ILIKE '%/functions/v1/%'
    ORDER BY jobname
    LIMIT 1;
  END IF;

  IF src_cmd IS NULL THEN
    RAISE NOTICE
      'dev-skill-sync cron not created — no existing functions HTTP cron to clone auth from';
    RETURN;
  END IF;

  weekly_cmd := regexp_replace(
    src_cmd,
    'functions/v1/[^'']+',
    'functions/v1/dev-skill-sync'
  );
  tick_cmd := weekly_cmd;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'dev-skill-sync-weekly'
  ) THEN
    PERFORM cron.schedule(
      'dev-skill-sync-weekly',
      '0 22 * * 0',
      weekly_cmd
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'dev-skill-sync-tick'
  ) THEN
    PERFORM cron.schedule(
      'dev-skill-sync-tick',
      '*/5 * * * *',
      tick_cmd
    );
  END IF;
END
$$;
