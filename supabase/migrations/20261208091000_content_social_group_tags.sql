-- ============================================================
-- 社媒自動化營運 V2 · 分組標籤、分流上限與錯峰時間
--
-- 背景（設計書 §4.1-3、§5.5）：
--   分組綁定主站後自動繼承主站固定標籤（不可刪改），另可自訂內容切角
--   標籤（group_tags）；每日承接主文數與相對主文的錯峰延遲也住在分組層。
--
-- 只做加法：保留 daily_generation_limit 作為舊資料與過渡期相容欄位。
-- ============================================================

ALTER TABLE public.content_social_groups
  ADD COLUMN IF NOT EXISTS group_tags text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS group_angle_note text,
  ADD COLUMN IF NOT EXISTS daily_distribution_limit integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS default_delay_minutes integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.content_social_groups.group_tags IS
  '分組自訂標籤（只存主站固定標籤以外的新增切角）；不可包含主站固定標籤。';
COMMENT ON COLUMN public.content_social_groups.group_angle_note IS
  '選填：分組受眾人設與口吻補充，供 Stage 2 改寫使用。';
COMMENT ON COLUMN public.content_social_groups.daily_distribution_limit IS
  '每日最多承接幾篇主文改寫分流（0 = 跟隨所屬主站全部主文）。';
COMMENT ON COLUMN public.content_social_groups.default_delay_minutes IS
  '分組相對主文發佈時間的預設錯峰延遲（分鐘，0 = 同步）。';

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_group_angle_note_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_group_angle_note_check
  CHECK (group_angle_note IS NULL OR length(group_angle_note) <= 500);

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_daily_distribution_limit_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_daily_distribution_limit_check
  CHECK (daily_distribution_limit >= 0 AND daily_distribution_limit <= 100);

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_default_delay_minutes_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_default_delay_minutes_check
  CHECK (default_delay_minutes >= 0 AND default_delay_minutes <= 1440);

ALTER TABLE public.content_social_groups
  DROP CONSTRAINT IF EXISTS content_social_groups_group_tags_len_check;
ALTER TABLE public.content_social_groups
  ADD CONSTRAINT content_social_groups_group_tags_len_check
  CHECK (coalesce(array_length(group_tags, 1), 0) <= 8);

-- 過渡回填：舊的「每日生成上限」語義在新架構等於每日承接上限。
-- 舊資料都是 2（每組每日 2 篇），保留這個營運預期，之後可在 UI 改為 0（跟隨主站）。
UPDATE public.content_social_groups
SET daily_distribution_limit = LEAST(daily_generation_limit, 100)
WHERE daily_distribution_limit = 0
  AND daily_generation_limit > 0;

-- 已綁定主站的既有分組，補上主站固定標籤以外的說明文字（description 已是自由文字）。
UPDATE public.content_social_groups
SET group_angle_note = NULL
WHERE group_angle_note IS NULL;

CREATE INDEX IF NOT EXISTS content_social_groups_target_site_active_idx
  ON public.content_social_groups (target_site_id, archived);
