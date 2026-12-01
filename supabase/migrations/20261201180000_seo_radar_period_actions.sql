-- SEO 雷達：前後 14 天比較的動作，不預測點擊。
-- 既有列 action 留空，下次抓取才寫入。

ALTER TABLE public.seo_keyword_ideas
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS parent_keyword text,
  ADD COLUMN IF NOT EXISTS is_primary boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS score_reason text,
  ADD COLUMN IF NOT EXISTS target_url text,
  ADD COLUMN IF NOT EXISTS landing_checked boolean NOT NULL DEFAULT false;

ALTER TABLE public.seo_keyword_ideas
  DROP CONSTRAINT IF EXISTS seo_keyword_ideas_action_check;

ALTER TABLE public.seo_keyword_ideas
  ADD CONSTRAINT seo_keyword_ideas_action_check
  CHECK (action IS NULL OR action IN ('hold', 'recover', 'page1', 'discard'));
