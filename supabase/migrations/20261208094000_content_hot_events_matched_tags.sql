-- ============================================================
-- 社媒自動化營運 V2 · 熱點自動分類標籤
--
-- 背景（設計書 §4.1-6、§3 模組 8）：
--   熱點入庫／評分時由 LLM 從「啟用中主站固定標籤池」打標，
--   自動產稿依 matched_tags 命中主站，取代硬編碼 Beauty100／學生暗瘡。
-- ============================================================

ALTER TABLE public.content_hot_events
  ADD COLUMN IF NOT EXISTS matched_tags text[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.content_hot_events.matched_tags IS
  'LLM 依系統主站固定標籤池標記的內容分類（例如 {美妝}）。';

CREATE INDEX IF NOT EXISTS content_hot_events_matched_tags_idx
  ON public.content_hot_events USING gin (matched_tags);

-- 過渡回填：只有單一主站固定標籤的環境，既有熱點補上該標籤，
-- 讓自動產稿不必等下一次 LLM 分類。
DO $$
DECLARE
  only_tag text;
BEGIN
  SELECT min(primary_tag) INTO only_tag
  FROM public.content_sites
  WHERE status = 'active' AND primary_tag IS NOT NULL;

  IF only_tag IS NOT NULL AND (
    SELECT count(DISTINCT primary_tag)
    FROM public.content_sites
    WHERE status = 'active' AND primary_tag IS NOT NULL
  ) = 1 THEN
    UPDATE public.content_hot_events
    SET matched_tags = ARRAY[only_tag]
    WHERE matched_tags = '{}'::text[];
  END IF;
END $$;
