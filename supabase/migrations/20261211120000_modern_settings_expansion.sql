-- ============================================================
-- 現代主題系統設定擴充
--   1. 定時任務總覽 RPC（讀 pg_cron 的 job / job_run_details）
--   2. 通知規則（規則主檔＋發送紀錄）
--   3. 頁面權限矩陣（角色層）
--   4. 使用者偏好（全域設定的通知偏好）
--
-- 只新增資料表與函式；前端只在「現代」主題顯示相關頁面。
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- 權限判斷：與 src/lib/permissions.ts 的 SETTINGS_ROLES 對齊
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_mps_settings_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.auth_user_id = auth.uid()
      AND lower(replace(coalesce(u.role_tag, ''), '-', '_')) IN (
        'management',
        'super_admin',
        'administrator',
        'admin',
        'company_admin',
        'system_dev'
      )
  );
$$;

REVOKE ALL ON FUNCTION public.is_mps_settings_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_mps_settings_admin() TO authenticated;

-- ------------------------------------------------------------
-- 1. 定時任務總覽
--    只回傳任務名稱／排程／最近狀態，不回傳 cron command（含 service token）。
--    cron.job_run_details 只有 runid 主鍵，不能由本角色加 jobid 索引。
--    若對每支任務各掃全表兩次，authenticated 的 8 秒 statement_timeout 會取消查詢。
--    改為沿 runid 往回走到超過 60 日的那一列，再只聚合這一段。
-- ------------------------------------------------------------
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
        -- 最新一列已超出視窗：紀錄很少，改讀整段以免漏掉最後狀態。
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

-- ------------------------------------------------------------
-- 2. 通知規則
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  event_key text NOT NULL,
  scope_companies text[] NOT NULL DEFAULT '{}',
  scope_brands text[] NOT NULL DEFAULT '{}',
  recipient_roles text[] NOT NULL DEFAULT '{}',
  extra_emails text[] NOT NULL DEFAULT '{}',
  trigger_type text NOT NULL DEFAULT 'scheduled'
    CHECK (trigger_type IN ('immediate', 'scheduled')),
  schedule_time time NOT NULL DEFAULT '09:00',
  timezone text NOT NULL DEFAULT 'Asia/Hong_Kong',
  channels text[] NOT NULL DEFAULT ARRAY['email'],
  is_enabled boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_rules_event_idx
  ON public.notification_rules (event_key);

CREATE TABLE IF NOT EXISTS public.notification_rule_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid REFERENCES public.notification_rules(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  recipients text[] NOT NULL DEFAULT '{}',
  channel text NOT NULL DEFAULT 'email',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  error text,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS notification_rule_sends_rule_idx
  ON public.notification_rule_sends (rule_id, created_at DESC);

ALTER TABLE public.notification_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_rule_sends ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notification_rules_admin_all ON public.notification_rules;
CREATE POLICY notification_rules_admin_all ON public.notification_rules
  FOR ALL TO authenticated
  USING (public.is_mps_settings_admin())
  WITH CHECK (public.is_mps_settings_admin());

DROP POLICY IF EXISTS notification_rule_sends_admin_all ON public.notification_rule_sends;
CREATE POLICY notification_rule_sends_admin_all ON public.notification_rule_sends
  FOR ALL TO authenticated
  USING (public.is_mps_settings_admin())
  WITH CHECK (public.is_mps_settings_admin());

-- ------------------------------------------------------------
-- 3. 頁面權限矩陣（角色層）
--    path 格式：'module' 或 'module/submodule'；沒有設定的路徑＝沿用預設。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.page_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL,
  path text NOT NULL,
  allowed boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role, path)
);

CREATE INDEX IF NOT EXISTS page_permissions_role_idx
  ON public.page_permissions (role);

ALTER TABLE public.page_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS page_permissions_admin_all ON public.page_permissions;
CREATE POLICY page_permissions_admin_all ON public.page_permissions
  FOR ALL TO authenticated
  USING (public.is_mps_settings_admin())
  WITH CHECK (public.is_mps_settings_admin());

-- ------------------------------------------------------------
-- 4. 使用者偏好（右上角全域設定）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email_notifications boolean NOT NULL DEFAULT true,
  inapp_notifications boolean NOT NULL DEFAULT true,
  daily_digest boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_preferences_self ON public.user_preferences;
CREATE POLICY user_preferences_self ON public.user_preferences
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
