-- 社媒組可掛上已接入的主站（Framer），並每天清理超過 30 天的社媒生圖。
-- 清理本身在 content-social?action=purge_social_assets，這裡只放欄位與排程。

ALTER TABLE public.content_social_accounts
  DROP CONSTRAINT IF EXISTS content_social_accounts_platform_check;

ALTER TABLE public.content_social_accounts
  ADD CONSTRAINT content_social_accounts_platform_check
  CHECK (platform IN (
    'instagram', 'threads', 'facebook', 'xiaohongshu', 'youtube', 'framer', 'other'
  ));

ALTER TABLE public.content_social_accounts
  ADD COLUMN IF NOT EXISTS site_id text
    REFERENCES public.content_sites(website_profile_id) ON DELETE SET NULL;

COMMENT ON COLUMN public.content_social_accounts.site_id IS
  'Framer 主站。指向網站內容自動化已接入的 content_sites.website_profile_id。其他平台留空。';

CREATE UNIQUE INDEX IF NOT EXISTS content_social_accounts_framer_site_uidx
  ON public.content_social_accounts (site_id)
  WHERE platform = 'framer' AND site_id IS NOT NULL;

-- 香港時間 03:10 = UTC 19:10。只複製既有 tick 的呼叫方式，不把清理塞進每 2 分鐘的產稿。
DO $$
DECLARE
  src_cmd text;
  new_cmd text;
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'content-social-asset-ttl') THEN
    RETURN;
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname = 'content-social-tick';

  IF src_cmd IS NULL THEN
    RAISE NOTICE 'content-social-asset-ttl 未建立：找不到 content-social-tick 可複製 auth';
    RETURN;
  END IF;

  new_cmd := replace(
    src_cmd,
    'action=auto_tick',
    'action=purge_social_assets'
  );

  IF new_cmd = src_cmd THEN
    RAISE NOTICE 'content-social-asset-ttl 未建立：content-social-tick 命令裡沒有 action=auto_tick';
    RETURN;
  END IF;

  PERFORM cron.schedule('content-social-asset-ttl', '10 19 * * *', new_cmd);
  RAISE NOTICE 'content-social-asset-ttl 已建立（每天 UTC 19:10 / 香港 03:10）';
END
$$;
