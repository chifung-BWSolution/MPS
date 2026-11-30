-- 自動產出：站點領域（只允許美妝／時尚）、文章方向、批次配圖清單、命中站文章關聯。
-- 只做加法。配圖槽預設 empty，不會在這次 migration 裡呼叫模型。

ALTER TABLE public.content_sites
  ADD COLUMN IF NOT EXISTS domains text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS editorial_profile jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'content_sites_domains_check'
  ) THEN
    ALTER TABLE public.content_sites
      ADD CONSTRAINT content_sites_domains_check
      CHECK (domains <@ ARRAY['beauty', 'fashion']::text[]);
  END IF;
END $$;

COMMENT ON COLUMN public.content_sites.domains IS
  '內容領域，只能是 beauty（美妝）或 fashion（時尚）。空陣列代表尚未選擇，之後可由模型補上。';
COMMENT ON COLUMN public.content_sites.editorial_profile IS
  '站內文章方向：最近文章摘要、偏好、領域來源（manual／llm）。';

ALTER TABLE public.content_social_posts
  ADD COLUMN IF NOT EXISTS domains text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS media_manifest jsonb NOT NULL DEFAULT '{
    "slots": [
      {"id":"cover","role":"cover","alt":"封面","status":"empty","asset_id":null,"error":null},
      {"id":"inline-1","role":"inline","alt":"文內配圖 1","status":"empty","asset_id":null,"error":null},
      {"id":"inline-2","role":"inline","alt":"文內配圖 2","status":"empty","asset_id":null,"error":null}
    ]
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS enrich_note text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'content_social_posts_domains_check'
  ) THEN
    ALTER TABLE public.content_social_posts
      ADD CONSTRAINT content_social_posts_domains_check
      CHECK (domains <@ ARRAY['beauty', 'fashion']::text[]);
  END IF;
END $$;

COMMENT ON COLUMN public.content_social_posts.media_manifest IS
  '社媒長文配圖槽。empty＝尚未手動生成；ok＝已寫入 content_assets；failed＝上次生成失敗。';
COMMENT ON COLUMN public.content_social_posts.enrich_note IS
  '自動為命中站寫文章時的跳過原因（額度、健康、模型）。不影響社媒稿本身。';

CREATE TABLE IF NOT EXISTS public.content_social_site_articles (
  post_id     uuid NOT NULL REFERENCES public.content_social_posts(id) ON DELETE CASCADE,
  site_id     text NOT NULL REFERENCES public.content_sites(website_profile_id) ON DELETE CASCADE,
  article_id  uuid NOT NULL REFERENCES public.content_articles(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, site_id)
);

CREATE INDEX IF NOT EXISTS content_social_site_articles_article_idx
  ON public.content_social_site_articles (article_id);

COMMENT ON TABLE public.content_social_site_articles IS
  '一篇社媒稿可對多個命中站各有一篇待審網站文章。不使用 content_social_posts.article_id（那個欄位只能掛一篇）。';

ALTER TABLE public.content_social_site_articles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'content_social_site_articles'
      AND policyname = 'content authenticated full access'
  ) THEN
    CREATE POLICY "content authenticated full access"
      ON public.content_social_site_articles
      FOR ALL TO authenticated
      USING (true) WITH CHECK (true);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_social_site_articles TO authenticated;
GRANT ALL ON public.content_social_site_articles TO service_role;

-- content_jobs.type：加入 enrich_social_post。generate_social 維持原樣，worker 仍不處理它。
DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.content_jobs'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%generate_social%'
  LOOP
    EXECUTE format('ALTER TABLE public.content_jobs DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.content_jobs
  ADD CONSTRAINT content_jobs_type_check
  CHECK (type IN (
    'plan_slots', 'generate_article', 'publish_article', 'verify_publish',
    'refresh_site_pages', 'site_health', 'send_digest', 'generate_social',
    'delete_article', 'enrich_social_post'
  ));
