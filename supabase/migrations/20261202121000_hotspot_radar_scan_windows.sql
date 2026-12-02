-- ============================================================
-- 熱點雷達：掃描時段收斂為計劃書建議的 09:00／14:00／19:00（香港時間）
--
-- 原因（計劃書 §二）：
--   - 免費來源的容量算例以「每日 6 次 Browserless 連線」為基準；
--     原本兩條 job 每日最多 9 輪 × 4 次 = 36 次，遠超免費容量。
--   - 每日三輪（早上基本掃描、下午與晚上補抓）已覆蓋新帖與失敗重試。
--
-- pg_cron 維持 UTC（不改 cron.timezone，避免牽動其他排程）：
--   1:00 UTC = 09:00 HKT、6:00 UTC = 14:00 HKT、11:00 UTC = 19:00 HKT
--
-- 只改本功能的兩條 job：
--   - hotspot-radar-daily    → 0 1,6,11 * * *
--   - hotspot-radar-daytime  → 移除（已由上面三個時段取代，保留會重複掃描）
-- 不碰其他 job、不改任何資料表。
-- ============================================================

DO $$
DECLARE
  v_jobid bigint;
BEGIN
  SELECT jobid INTO v_jobid
    FROM cron.job
   WHERE jobname = 'hotspot-radar-daily';

  IF v_jobid IS NULL THEN
    RAISE NOTICE 'hotspot-radar-daily not found — scan windows unchanged';
    RETURN;
  END IF;

  PERFORM cron.alter_job(
    job_id := v_jobid,
    schedule := '0 1,6,11 * * *'
  );

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'hotspot-radar-daytime') THEN
    PERFORM cron.unschedule('hotspot-radar-daytime');
    RAISE NOTICE 'hotspot-radar-daytime removed — 09:00/14:00/19:00 HKT handled by hotspot-radar-daily';
  END IF;

  RAISE NOTICE 'hotspot radar scan windows set to 09:00/14:00/19:00 Asia/Hong_Kong';
END
$$;

-- 開關與狀態改為只看單一 job（daytime 已移除）
CREATE OR REPLACE FUNCTION public.hotspot_radar_daily_status()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, cron
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object(
              'enabled',  j.active,
              'schedule', j.schedule,
              'jobname',  j.jobname
            )
       FROM cron.job j
      WHERE j.jobname = 'hotspot-radar-daily'
      LIMIT 1),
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
BEGIN
  SELECT j.jobid, j.active
    INTO v_jobid, v_active
    FROM cron.job j
   WHERE j.jobname = 'hotspot-radar-daily'
   LIMIT 1;

  IF v_jobid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'job_missing');
  END IF;

  IF v_active IS DISTINCT FROM p_enabled THEN
    PERFORM cron.alter_job(job_id := v_jobid, active := p_enabled);
  END IF;

  RETURN public.hotspot_radar_daily_status();
END;
$$;

REVOKE ALL ON FUNCTION public.hotspot_radar_daily_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hotspot_radar_set_daily(boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.hotspot_radar_daily_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.hotspot_radar_set_daily(boolean) TO service_role;
