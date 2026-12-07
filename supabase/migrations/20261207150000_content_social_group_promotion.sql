-- ============================================================
-- 社媒自動化營運 · 品牌組：目標主站、推廣連結、每日生成數量
--
-- 背景（2026-12-07）：
--   每個品牌組需要有自己的主站、可選的推廣連結，以及每日生成上限。
--   推廣連結的落地頁分析結果（anchor／angle／placement）存在 promotion_plan，
--   之後每組生成文章與社媒文案時一併帶入。
--
-- 只做加法：不改既有欄位、不刪資料。
-- ============================================================

ALTER TABLE public.content_social_groups
  ADD COLUMN IF NOT EXISTS target_site_id text
    REFERENCES public.content_sites(website_profile_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promotion_url text,
  ADD COLUMN IF NOT EXISTS promotion_plan jsonb,
  ADD COLUMN IF NOT EXISTS promotion_analyzed_at timestamptz,
  ADD COLUMN IF NOT EXISTS promotion_analysis_error text,
  ADD COLUMN IF NOT EXISTS daily_generation_limit integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.content_social_groups.target_site_id IS
  '這組產稿要發佈的主站（content_sites.website_profile_id）。留空時沿用舊的 domain／Framer 主站比對。';
COMMENT ON COLUMN public.content_social_groups.promotion_url IS
  '選填。每篇文章與社媒文案要帶入的推廣連結；只接受 http(s)。';
COMMENT ON COLUMN public.content_social_groups.promotion_plan IS
  '推廣連結落地頁分析結果：summary／offer／audience／anchor_text／angle／key_points／suggested_placement／avoid。';
COMMENT ON COLUMN public.content_social_groups.promotion_analyzed_at IS
  '最近一次成功分析落地頁的時間。';
COMMENT ON COLUMN public.content_social_groups.promotion_analysis_error IS
  '最近一次分析失敗的原因；成功後清空。';
COMMENT ON COLUMN public.content_social_groups.daily_generation_limit IS
  '每日最多生成幾篇（0 = 不限）；手動控制每個組的產量。';

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_daily_limit_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_daily_limit_check
  CHECK (daily_generation_limit >= 0 AND daily_generation_limit <= 100);

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_promotion_url_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_promotion_url_check
  CHECK (promotion_url IS NULL OR promotion_url ~* '^https?://');

CREATE INDEX IF NOT EXISTS content_social_groups_target_site_idx
  ON public.content_social_groups (target_site_id)
  WHERE target_site_id IS NOT NULL;

-- 舊資料過渡：若一個組只有一個未歸檔的 Framer 主站帳號，把它補成 target_site_id。
-- 有多個不同主站的組不猜，留給營運人員在卡片上選。
UPDATE public.content_social_groups AS g
SET target_site_id = picked.site_id
FROM (
  SELECT
    gm.group_id,
    min(a.site_id) AS site_id
  FROM public.content_social_group_members AS gm
  JOIN public.content_social_accounts AS a ON a.id = gm.account_id
  WHERE a.platform = 'framer'
    AND a.archived = false
    AND a.site_id IS NOT NULL
  GROUP BY gm.group_id
  HAVING count(DISTINCT a.site_id) = 1
) AS picked
WHERE g.id = picked.group_id
  AND g.target_site_id IS NULL;
