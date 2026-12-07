-- ============================================================
-- 社媒自動化營運 V2 · content_articles 升級為唯一主文與配圖真相源
--
-- 背景（設計書 §4.1-4、§2.3 不變量 2/4）：
--   1. content_articles 新增 origin（hotspot／seo_keyword／manual）、event_id、
--      primary_tag_snapshot、media_manifest、generation_meta。
--   2. 同一熱點 × 同一主站只允許 1 篇有效主文：
--      UNIQUE (event_id, site_id) WHERE event_id IS NOT NULL AND status <> 'cancelled'。
--   3. 舊資料的社媒稿 → 官網文章關聯（content_social_site_articles）回填 event_id。
--
-- 去重策略（Phase 0 收斂，不硬刪）：
--   同 (event_id, site_id) 重複時保留「已進入發佈流程優先 → 正文較長 → 較新」的一篇，
--   其餘標記 status = 'cancelled' 並留下 reason 稽核軌跡；
--   重複文章的社媒分流與橋接關聯全部改指向保留的主文。
-- ============================================================

ALTER TABLE public.content_articles
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'seo_keyword',
  ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES public.content_hot_events(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_tag_snapshot text,
  ADD COLUMN IF NOT EXISTS media_manifest jsonb NOT NULL DEFAULT '{"slots":[{"id":"cover","alt":"封面","role":"cover","error":null,"status":"empty","asset_id":null},{"id":"inline-1","alt":"文內配圖 1","role":"inline","error":null,"status":"empty","asset_id":null},{"id":"inline-2","alt":"文內配圖 2","role":"inline","error":null,"status":"empty","asset_id":null}]}'::jsonb,
  ADD COLUMN IF NOT EXISTS generation_meta jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.content_articles.origin IS
  '主文來源：hotspot（熱點自動／手動）、seo_keyword（SEO 排程）、manual（手動撰寫）。';
COMMENT ON COLUMN public.content_articles.event_id IS
  '熱點主文對應的 content_hot_events.id；SEO／手動文章為 NULL。';
COMMENT ON COLUMN public.content_articles.primary_tag_snapshot IS
  '產文當下的主站固定標籤快照，方便歷史檢索。';
COMMENT ON COLUMN public.content_articles.media_manifest IS
  '主文封面與內文 AI 配圖槽位（單一真相源）；分組分流共用此配圖。';
COMMENT ON COLUMN public.content_articles.generation_meta IS
  '生成脈絡：模型、耗時、來源摘要、站點適配判斷等。';

ALTER TABLE public.content_articles
  DROP CONSTRAINT IF EXISTS content_articles_origin_check;
ALTER TABLE public.content_articles
  ADD CONSTRAINT content_articles_origin_check
  CHECK (origin IN ('hotspot', 'seo_keyword', 'manual'));

CREATE INDEX IF NOT EXISTS content_articles_event_idx
  ON public.content_articles (event_id)
  WHERE event_id IS NOT NULL;

-- ------------------------------------------------------------
-- 1) 回填：舊社媒稿 → 主文的 event_id / origin / 配圖 / 標籤快照
-- ------------------------------------------------------------
WITH linked AS (
  SELECT DISTINCT ON (b.article_id)
    b.article_id,
    p.event_id,
    p.media_manifest
  FROM public.content_social_site_articles AS b
  JOIN public.content_social_posts AS p ON p.id = b.post_id
  WHERE p.event_id IS NOT NULL
  ORDER BY b.article_id, p.created_at ASC
)
UPDATE public.content_articles AS a
SET
  event_id = linked.event_id,
  origin = 'hotspot',
  media_manifest = CASE
    WHEN linked.media_manifest IS NULL THEN a.media_manifest
    WHEN jsonb_typeof(linked.media_manifest) = 'object' THEN linked.media_manifest
    ELSE a.media_manifest
  END,
  generation_meta = coalesce(a.generation_meta, '{}'::jsonb)
    || jsonb_build_object('migrated_from', 'content_social_site_articles')
FROM linked
WHERE a.id = linked.article_id
  AND a.deleted_at IS NULL;

UPDATE public.content_articles AS a
SET primary_tag_snapshot = s.primary_tag
FROM public.content_sites AS s
WHERE s.website_profile_id = a.site_id
  AND a.primary_tag_snapshot IS NULL;

-- ------------------------------------------------------------
-- 2) Phase 0：同熱點 × 同主站重複主文收斂（Dry-run 報告見 scripts/content-v2-selftest）
-- ------------------------------------------------------------
DO $$
DECLARE
  dup record;
  keep_id uuid;
  lose record;
  moved_posts int := 0;
  moved_links int := 0;
  cancelled int := 0;
BEGIN
  FOR dup IN
    SELECT event_id, site_id
    FROM public.content_articles
    WHERE event_id IS NOT NULL
      AND deleted_at IS NULL
      AND status <> 'cancelled'
    GROUP BY event_id, site_id
    HAVING count(*) > 1
  LOOP
    SELECT a.id INTO keep_id
    FROM public.content_articles AS a
    WHERE a.event_id = dup.event_id
      AND a.site_id = dup.site_id
      AND a.deleted_at IS NULL
      AND a.status <> 'cancelled'
    ORDER BY
      CASE
        WHEN a.status IN ('published', 'manual_done', 'draft_published', 'publishing', 'scheduled', 'approved')
          THEN 0
        ELSE 1
      END,
      coalesce(length(a.body_md), 0) DESC,
      a.created_at DESC
    LIMIT 1;

    FOR lose IN
      SELECT a.id, a.status
      FROM public.content_articles AS a
      WHERE a.event_id = dup.event_id
        AND a.site_id = dup.site_id
        AND a.deleted_at IS NULL
        AND a.status <> 'cancelled'
        AND a.id <> keep_id
    LOOP
      UPDATE public.content_social_site_articles
      SET article_id = keep_id
      WHERE article_id = lose.id;
      GET DIAGNOSTICS moved_links = ROW_COUNT;

      UPDATE public.content_social_posts
      SET article_id = keep_id
      WHERE article_id = lose.id;
      GET DIAGNOSTICS moved_posts = ROW_COUNT;

      UPDATE public.content_articles
      SET
        status = 'cancelled',
        reason = coalesce(nullif(btrim(reason), ''),
          'V2 主文去重：同一熱點同一主站保留單一母本，本篇為重複稿（已轉為 cancelled 保留稽核）'),
        generation_meta = coalesce(generation_meta, '{}'::jsonb)
          || jsonb_build_object('deduped_into', keep_id)
      WHERE id = lose.id;

      cancelled := cancelled + 1;
    END LOOP;
  END LOOP;

  RAISE NOTICE 'V2 主文去重完成：取消 % 篇重複主文（搬移 post % 筆、橋接 % 筆）',
    cancelled, moved_posts, moved_links;
END $$;

-- 建立唯一索引前先驗證 0 重複（避免 migration 半套）。
DO $$
DECLARE
  dup_count int;
BEGIN
  SELECT count(*) INTO dup_count
  FROM (
    SELECT event_id, site_id
    FROM public.content_articles
    WHERE event_id IS NOT NULL
      AND deleted_at IS NULL
      AND status <> 'cancelled'
    GROUP BY event_id, site_id
    HAVING count(*) > 1
  ) AS dup;
  IF dup_count > 0 THEN
    RAISE EXCEPTION '仍有 % 組同熱點同主站重複主文，中止建立唯一索引', dup_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS content_articles_event_site_uidx
  ON public.content_articles (event_id, site_id)
  WHERE event_id IS NOT NULL AND status <> 'cancelled';
