-- KOL 新申請：每個工作天 08:00 香港時間（00:00 UTC，星期一至五）。
-- 掃描 kol_apply.created_at 落在上一個工作天 08:00 至當日 08:00 的新列。
-- 星期一涵蓋上星期五 08:00 起，所以週末的新申請會在星期一寄出。
-- 沿用既有 functions HTTP cron 的 service_role，不把 token 寫進這個檔案。
-- 該時段沒有新申請時，函式不會寄出。

CREATE INDEX IF NOT EXISTS kol_apply_created_at_idx
  ON public.kol_apply (created_at);

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  src_cmd text;
  new_cmd text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'kol-new-apply-digest'
  ) THEN
    RETURN;
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname IN (
    'project-progress-digest',
    'receivables-alert-daily',
    'annual-fees-reminder-weekly',
    'google-ads-incremental-daily'
  )
    AND command ILIKE '%net.http_post%'
    AND command ILIKE '%/functions/v1/%'
  ORDER BY CASE jobname
    WHEN 'project-progress-digest' THEN 1
    WHEN 'receivables-alert-daily' THEN 2
    WHEN 'annual-fees-reminder-weekly' THEN 3
    ELSE 4
  END
  LIMIT 1;

  IF src_cmd IS NULL THEN
    RAISE NOTICE
      'kol-new-apply-digest not created — no existing functions HTTP cron to clone auth from';
    RETURN;
  END IF;

  new_cmd := regexp_replace(
    src_cmd,
    'functions/v1/[^'']+',
    'functions/v1/kol-new-apply-digest'
  );

  PERFORM cron.schedule(
    'kol-new-apply-digest',
    '0 0 * * 1-5',
    new_cmd
  );
END
$$;
