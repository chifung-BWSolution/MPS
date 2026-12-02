-- ============================================================
-- 熱點雷達：把「出卡判讀」拆成獨立排程
--
-- 原因：一次掃描要 90–110 秒（57 個目標、免費來源逐一抓），
-- 在同一個 Edge 請求內再跑判讀會超過 150 秒上限，run 永遠停在 running。
-- 現在掃描只負責抓取與覆蓋；判讀由 hotspot-radar-gate 在每次掃描後 10 分鐘執行，
-- 有自己完整的 150 秒預算（12 則／輪）。
--
-- 香港時間：09:10／14:10／19:10（UTC 1:10／6:10／11:10）
-- 只新增本功能的 job，不改其他 job、不改任何資料表。
-- ============================================================

DO $$
DECLARE
  v_cmd   text;
  v_jobid bigint;
BEGIN
  SELECT jobid INTO v_jobid FROM cron.job WHERE jobname = 'hotspot-radar-gate';

  IF v_jobid IS NULL THEN
    SELECT command INTO v_cmd FROM cron.job WHERE jobname = 'hotspot-radar-daily';

    IF v_cmd IS NULL THEN
      RAISE NOTICE 'hotspot-radar-gate not created — hotspot-radar-daily missing';
      RETURN;
    END IF;

    IF position('body := ''{}''::jsonb' in v_cmd) > 0 THEN
      v_cmd := replace(
        v_cmd,
        'body := ''{}''::jsonb',
        'body := ''{"action":"regate","limit":12}''::jsonb'
      );
    ELSE
      RAISE NOTICE 'hotspot-radar-gate not created — body pattern not found in daily command';
      RETURN;
    END IF;

    PERFORM cron.schedule('hotspot-radar-gate', '10 1,6,11 * * *', v_cmd);
    RAISE NOTICE 'hotspot-radar-gate scheduled at 09:10/14:10/19:10 Asia/Hong_Kong';
  ELSE
    PERFORM cron.alter_job(job_id := v_jobid, schedule := '10 1,6,11 * * *');
  END IF;
END
$$;

-- 開關與狀態：抓取 job 與判讀 job 一起切，避免關掉抓取後判讀仍在跑
CREATE OR REPLACE FUNCTION public.hotspot_radar_daily_status()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, cron
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object(
              'enabled',  bool_and(j.active),
              'schedule', string_agg(j.jobname || '=' || j.schedule, ' | ' ORDER BY j.jobname),
              'jobname',  'hotspot-radar-daily'
            )
       FROM cron.job j
      WHERE j.jobname IN ('hotspot-radar-daily', 'hotspot-radar-gate')),
    jsonb_build_object('enabled', false, 'schedule', NULL, 'jobname', NULL)
  );
$$;

CREATE OR REPLACE FUNCTION public.hotspot_radar_set_daily(p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
DECLARE
  v_jobid  bigint;
  v_active boolean;
  v_found  boolean := false;
BEGIN
  FOR v_jobid, v_active IN
    SELECT j.jobid, j.active
      FROM cron.job j
     WHERE j.jobname IN ('hotspot-radar-daily', 'hotspot-radar-gate')
  LOOP
    v_found := true;
    IF v_active IS DISTINCT FROM p_enabled THEN
      PERFORM cron.alter_job(job_id := v_jobid, active := p_enabled);
    END IF;
  END LOOP;

  IF NOT v_found THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'job_missing');
  END IF;

  RETURN public.hotspot_radar_daily_status();
END;
$$;

REVOKE ALL ON FUNCTION public.hotspot_radar_daily_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hotspot_radar_set_daily(boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hotspot_radar_daily_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.hotspot_radar_set_daily(boolean) TO service_role;
