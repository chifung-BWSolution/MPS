-- Keep 7 days of pg_cron history and make scheduled_tasks_overview() read that slice.
-- cron.job_run_details only has a runid primary key. start_time can jitter by < 1s
-- versus runid, so the overview finds a runid cutoff and then range-scans the PK.
-- postgres can DELETE from this table; it cannot add a jobid/start_time index.

CREATE OR REPLACE FUNCTION public.purge_cron_job_run_details()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
SET statement_timeout = '60s'
AS $$
DECLARE
  v_deleted integer := 0;
  v_batch integer;
BEGIN
  LOOP
    DELETE FROM cron.job_run_details
    WHERE runid IN (
      SELECT d.runid
      FROM cron.job_run_details d
      WHERE d.start_time < now() - interval '7 days'
      ORDER BY d.runid
      LIMIT 5000
    );

    GET DIAGNOSTICS v_batch = ROW_COUNT;
    v_deleted := v_deleted + v_batch;
    EXIT WHEN v_batch = 0;
  END LOOP;

  RETURN v_deleted;
END
$$;

REVOKE ALL ON FUNCTION public.purge_cron_job_run_details() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_cron_job_run_details() FROM anon, authenticated;

COMMENT ON FUNCTION public.purge_cron_job_run_details() IS
  'Deletes pg_cron run history older than 7 days. Called by cron-history-purge-daily.';

CREATE OR REPLACE FUNCTION public.scheduled_tasks_overview()
RETURNS TABLE (
  jobid bigint,
  jobname text,
  schedule text,
  active boolean,
  last_start_time timestamptz,
  last_end_time timestamptz,
  last_status text,
  last_message text,
  run_count_24h bigint,
  fail_count_24h bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, cron
AS $$
DECLARE
  v_min bigint;
  v_max bigint;
  v_lo bigint;
  v_hi bigint;
  v_mid bigint;
  v_probe bigint;
  v_time timestamptz;
  v_cutoff bigint := 0;
  v_threshold timestamptz := now() - interval '7 days';
BEGIN
  IF NOT public.is_mps_settings_admin() THEN
    RETURN;
  END IF;

  SELECT min(d.runid), max(d.runid)
    INTO v_min, v_max
  FROM cron.job_run_details d;

  IF v_max IS NOT NULL THEN
    v_lo := v_min;
    v_hi := v_max;

    WHILE v_lo < v_hi LOOP
      v_mid := (v_lo + v_hi) / 2;

      SELECT d.runid, d.start_time
        INTO v_probe, v_time
      FROM cron.job_run_details d
      WHERE d.runid >= v_mid
      ORDER BY d.runid
      LIMIT 1;

      IF v_probe IS NULL OR v_time >= v_threshold THEN
        v_hi := v_mid;
      ELSE
        v_lo := v_probe + 1;
      END IF;
    END LOOP;

    -- start_time can trail runid by a fraction of a second; keep a small overlap.
    v_cutoff := greatest(v_lo - 100, v_min);
  END IF;

  RETURN QUERY
  WITH windowed AS MATERIALIZED (
    SELECT
      x.jobid,
      x.start_time,
      x.end_time,
      x.status,
      left(coalesce(x.return_message, ''), 500) AS return_message
    FROM cron.job_run_details x
    WHERE x.runid >= v_cutoff
      AND x.start_time >= v_threshold
  ),
  latest AS (
    SELECT DISTINCT ON (w.jobid)
      w.jobid,
      w.start_time,
      w.end_time,
      w.status,
      w.return_message
    FROM windowed w
    ORDER BY w.jobid, w.start_time DESC
  ),
  counts AS (
    SELECT
      w.jobid,
      count(*)::bigint AS run_count_24h,
      count(*) FILTER (WHERE w.status <> 'succeeded')::bigint AS fail_count_24h
    FROM windowed w
    WHERE w.start_time > now() - interval '24 hours'
    GROUP BY w.jobid
  )
  SELECT
    j.jobid,
    j.jobname,
    j.schedule,
    j.active,
    d.start_time,
    d.end_time,
    d.status,
    d.return_message,
    coalesce(c.run_count_24h, 0)::bigint,
    coalesce(c.fail_count_24h, 0)::bigint
  FROM cron.job j
  LEFT JOIN latest d ON d.jobid = j.jobid
  LEFT JOIN counts c ON c.jobid = j.jobid
  WHERE j.jobname NOT LIKE 'supabase_%'
  ORDER BY j.jobname;
END
$$;

REVOKE ALL ON FUNCTION public.scheduled_tasks_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scheduled_tasks_overview() TO authenticated;

COMMENT ON FUNCTION public.scheduled_tasks_overview() IS
  'Settings-admin overview of pg_cron jobs. Reads one 7-day runid slice. Does not return cron command text.';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cron-history-purge-daily'
  ) THEN
    PERFORM cron.unschedule('cron-history-purge-daily');
  END IF;

  PERFORM cron.schedule(
    'cron-history-purge-daily',
    '20 18 * * *',
    $cmd$SELECT public.purge_cron_job_run_details()$cmd$
  );
END
$$;

SELECT public.purge_cron_job_run_details();
