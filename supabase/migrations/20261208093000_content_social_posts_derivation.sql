-- ============================================================
-- 社媒自動化營運 V2 · content_social_posts 轉型為「分組社媒分流包」
--
-- 背景（設計書 §4.1-5、§2.3 不變量 4）：
--   · 分流包以 article_id 關聯唯一主文，不再重複存長文與配圖（舊 body_md /
--     media_manifest 僅保留給歷史資料唯讀）。
--   · 記錄 tags_snapshot（生成當下的主站固定標籤 + 分組自訂標籤）。
--   · 主文更新後可標記 is_stale，提示依最新主文重寫，不靜默覆蓋人工稿。
--   · 退回理由寫入 rejection_reason（舊版只能寫 log）。
--   · 1 篇主文 × 1 個分組 = 最多 1 份分流包。
-- ============================================================

ALTER TABLE public.content_social_posts
  ADD COLUMN IF NOT EXISTS tags_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_stale boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS derive_generation_meta jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.content_social_posts.tags_snapshot IS
  '生成當下的標籤快照：{"primary_tag":"美妝","group_tags":["成分實測"]}。';
COMMENT ON COLUMN public.content_social_posts.is_stale IS
  '主文或分組標籤更新後為 true，提示「依最新主文重寫」；重寫成功後歸零。';
COMMENT ON COLUMN public.content_social_posts.rejection_reason IS
  '審核退回理由（主管填寫，工作台與審核室直接顯示）。';
COMMENT ON COLUMN public.content_social_posts.derive_generation_meta IS
  'Stage 2 分流生成脈絡：模型、耗時、母文版本等。';

ALTER TABLE public.content_social_posts
  DROP CONSTRAINT IF EXISTS content_social_posts_rejection_reason_check;
ALTER TABLE public.content_social_posts
  ADD CONSTRAINT content_social_posts_rejection_reason_check
  CHECK (rejection_reason IS NULL OR length(rejection_reason) <= 1000);

-- ------------------------------------------------------------
-- 1) 回填 article_id：橋接表優先，其次沿用舊 checks.post_id 反查
-- ------------------------------------------------------------
WITH linked AS (
  SELECT DISTINCT ON (b.post_id)
    b.post_id,
    b.article_id
  FROM public.content_social_site_articles AS b
  JOIN public.content_articles AS a ON a.id = b.article_id
  WHERE a.deleted_at IS NULL
    AND a.status <> 'cancelled'
  ORDER BY b.post_id, a.created_at DESC
)
UPDATE public.content_social_posts AS p
SET article_id = linked.article_id
FROM linked
WHERE p.id = linked.post_id
  AND p.article_id IS NULL;

WITH by_checks AS (
  SELECT DISTINCT ON (a.checks->>'post_id')
    (a.checks->>'post_id')::uuid AS post_id,
    a.id AS article_id
  FROM public.content_articles AS a
  WHERE a.deleted_at IS NULL
    AND a.status <> 'cancelled'
    AND a.checks ? 'post_id'
    AND (a.checks->>'post_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ORDER BY a.checks->>'post_id', a.created_at DESC
)
UPDATE public.content_social_posts AS p
SET article_id = by_checks.article_id
FROM by_checks
WHERE p.id = by_checks.post_id
  AND p.article_id IS NULL
  AND p.group_id IS NOT NULL;

-- ------------------------------------------------------------
-- 2) 回填 tags_snapshot
-- ------------------------------------------------------------
UPDATE public.content_social_posts AS p
SET tags_snapshot = jsonb_build_object(
  'primary_tag', coalesce(
    (SELECT s.primary_tag FROM public.content_sites AS s WHERE s.website_profile_id = a.site_id),
    a.primary_tag_snapshot,
    ''
  ),
  'group_tags', coalesce(
    (SELECT to_jsonb(g.group_tags) FROM public.content_social_groups AS g WHERE g.id = p.group_id),
    '[]'::jsonb
  )
)
FROM public.content_articles AS a
WHERE a.id = p.article_id
  AND p.tags_snapshot = '{}'::jsonb;

-- ------------------------------------------------------------
-- 3) 驗證後建立唯一索引：1 主文 × 1 分組 = 1 份分流包
-- ------------------------------------------------------------
DO $$
DECLARE
  dup_count int;
BEGIN
  SELECT count(*) INTO dup_count
  FROM (
    SELECT article_id, group_id
    FROM public.content_social_posts
    WHERE article_id IS NOT NULL AND group_id IS NOT NULL
    GROUP BY article_id, group_id
    HAVING count(*) > 1
  ) AS dup;
  IF dup_count > 0 THEN
    RAISE EXCEPTION '有 % 組主文×分組重複分流包，中止建立唯一索引', dup_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS content_social_posts_article_group_uidx
  ON public.content_social_posts (article_id, group_id)
  WHERE article_id IS NOT NULL AND group_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS content_social_posts_article_idx
  ON public.content_social_posts (article_id)
  WHERE article_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS content_social_posts_stale_idx
  ON public.content_social_posts (article_id)
  WHERE is_stale = true;

-- ------------------------------------------------------------
-- 4) 任務類型：加入 V2 分流生成（舊 enrich_social_post 過渡期保留）
-- ------------------------------------------------------------
DO $$
DECLARE
  def text;
  allowed text[] := ARRAY[
    'plan_slots', 'generate_article', 'publish_article', 'verify_publish',
    'refresh_site_pages', 'site_health', 'send_digest', 'generate_social',
    'delete_article', 'enrich_social_post', 'derive_social_distributions'
  ];
  clause text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO def
  FROM pg_constraint AS c
  WHERE c.conrelid = 'public.content_jobs'::regclass
    AND c.conname = 'content_jobs_type_check'
  LIMIT 1;

  IF def IS NULL THEN
    RAISE NOTICE 'content_jobs_type_check 不存在，建立新的 type CHECK';
  ELSE
    ALTER TABLE public.content_jobs DROP CONSTRAINT content_jobs_type_check;
  END IF;

  SELECT string_agg(quote_literal(value), ', ' ORDER BY ord)
  INTO clause
  FROM unnest(allowed) WITH ORDINALITY AS t(value, ord);

  EXECUTE format(
    'ALTER TABLE public.content_jobs ADD CONSTRAINT content_jobs_type_check CHECK (type IN (%s))',
    clause
  );
END $$;
