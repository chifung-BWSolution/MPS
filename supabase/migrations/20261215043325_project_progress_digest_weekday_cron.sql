-- MPS 項目進度：每個工作天 08:00 香港時間（00:00 UTC，星期一至五）。
-- 沿用既有 functions HTTP cron 的 service_role，不把 token 寫進這個檔案。
-- 前一個香港日沒有評為 1–3 分的項目時，函式不會寄出。

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  src_cmd text;
  new_cmd text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'project-progress-digest'
  ) THEN
    RETURN;
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname IN (
    'receivables-alert-daily',
    'annual-fees-reminder-weekly',
    'google-ads-incremental-daily'
  )
    AND command ILIKE '%net.http_post%'
    AND command ILIKE '%/functions/v1/%'
  ORDER BY CASE jobname
    WHEN 'receivables-alert-daily' THEN 1
    WHEN 'annual-fees-reminder-weekly' THEN 2
    ELSE 3
  END
  LIMIT 1;

  IF src_cmd IS NULL THEN
    RAISE NOTICE
      'project-progress-digest not created — no existing functions HTTP cron to clone auth from';
    RETURN;
  END IF;

  new_cmd := regexp_replace(
    src_cmd,
    'functions/v1/[^'']+',
    'functions/v1/project-progress-digest'
  );

  PERFORM cron.schedule(
    'project-progress-digest',
    '0 0 * * 1-5',
    new_cmd
  );
END
$$;
