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
BEGIN
  IF NOT public.is_mps_settings_admin() THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    j.jobid,
    j.jobname,
    j.schedule,
    j.active,
    d.start_time,
    d.end_time,
    d.status,
    left(coalesce(d.return_message, ''), 500),
    coalesce(r.run_count_24h, 0),
    coalesce(r.fail_count_24h, 0)
  FROM cron.job j
  LEFT JOIN LATERAL (
    SELECT x.start_time, x.end_time, x.status, x.return_message
    FROM cron.job_run_details x
    WHERE x.jobid = j.jobid
    ORDER BY x.start_time DESC
    LIMIT 1
  ) d ON true
  LEFT JOIN LATERAL (
    SELECT
      count(*) AS run_count_24h,
      count(*) FILTER (WHERE y.status <> 'succeeded') AS fail_count_24h
    FROM cron.job_run_details y
    WHERE y.jobid = j.jobid
      AND y.start_time > now() - interval '24 hours'
  ) r ON true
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
