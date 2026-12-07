-- ============================================================
-- ALT Pilot · 批准後平台導航（fill handoff）
-- 對應計劃：批准後開 Shopify Admin／Framer 專案並複製 ALT
--
-- 施工安全規則：
--   1. 只做加法：新增 nullable/default 欄位，不改既有欄位／型別／policy／RLS。
--   2. 不建 cron、不改任何既有表、不 drop 任何東西。
--   3. 未經使用者明確批准，不執行此 migration（不 db push）。
-- ============================================================

ALTER TABLE public.alt_runs
  ADD COLUMN IF NOT EXISTS platform_meta jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.alt_runs.platform_meta IS
  'ALT Pilot 導航用平台中繼資料：shopify_shop_domain、framer_project_id、canonical_url、evidence；不含 token、cookie 或登入態。';
