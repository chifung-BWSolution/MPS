-- scheduled_tasks_overview was timing out for settings admins.
-- cron.job_run_details is owned by supabase_admin and only indexed on runid,
-- so this role cannot add (jobid, start_time). The old body scanned that table
-- twice per job. authenticated statement_timeout is 8s, which cancelled it.
--
-- Databases that already applied 20261211120000 keep the slow body until this
-- replacement runs. The source migration is updated to the same body so a
-- later replay does not put the nested scans back.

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
  v_max bigint;
  v_cutoff bigint := 0;
  v_time timestamptz;
  v_guard integer := 0;
BEGIN
  IF NOT public.is_mps_settings_admin() THEN
    RETURN;
  END IF;

  SELECT max(runid) INTO v_max FROM cron.job_run_details;

  IF v_max IS NOT NULL THEN
    v_cutoff := v_max;
    LOOP
      v_guard := v_guard + 1;
      EXIT WHEN v_guard > 400;

      SELECT d.start_time
        INTO v_time
      FROM cron.job_run_details d
      WHERE d.runid <= v_cutoff
      ORDER BY d.runid DESC
      LIMIT 1;

      IF v_time IS NULL OR v_time < now() - interval '60 days' THEN
        -- Newest row is already outside the window: history is small, read it all.
        IF v_guard = 1 THEN
          v_cutoff := 0;
        END IF;
        EXIT;
      END IF;

      EXIT WHEN v_cutoff <= 1;
      v_cutoff := greatest(v_cutoff - 25000, 1);
    END LOOP;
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
  'Settings-admin overview of pg_cron jobs. Reads one 60-day runid slice. Does not return cron command text.';
