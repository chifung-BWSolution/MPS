-- ============================================================
-- 網站內容自動化 · 站點手動發佈後台網址（2026-12-07）
--
-- 「手動發佈」按鈕會開啟這個網址；留空時由前端按 adapter／平台推斷。
-- 只做加法。
-- ============================================================

ALTER TABLE public.content_sites
  ADD COLUMN IF NOT EXISTS manual_publish_url text;

COMMENT ON COLUMN public.content_sites.manual_publish_url IS
  '手動發佈時要開啟的平台後台網址；留空按 adapter／平台推斷。';
