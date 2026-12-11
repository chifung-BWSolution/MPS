-- 現代主題系統設定：動作型 RPC
-- 只允許 settings 管理員呼叫；一般使用者無法直接操作 pg_cron。

CREATE OR REPLACE FUNCTION public.set_scheduled_task_active(
  p_jobid bigint,
  p_active boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
BEGIN
  IF NOT public.is_mps_settings_admin() THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  UPDATE cron.job
  SET active = p_active
  WHERE jobid = p_jobid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'scheduled task not found: %', p_jobid;
  END IF;

  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION public.set_scheduled_task_active(bigint, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_scheduled_task_active(bigint, boolean) TO authenticated;
