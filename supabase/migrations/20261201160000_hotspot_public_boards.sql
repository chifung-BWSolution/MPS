-- 熱點雷達：公開榜
--
-- YouTube 是免登入的觀看數榜，平台檢查要放行 youtube。
-- 24 小時熱榜用 velocity（互動或觀看 ÷ 發布後小時數，至少按 1 小時）。
-- Threads 封面改存 hotspot-thumbs，瀏覽器不再依賴會過期的 CDN 簽名。

DO $$
DECLARE
  cons record;
BEGIN
  FOR cons IN
    SELECT con.conname, rel.relname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname IN ('hotspot_targets', 'hotspot_items')
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%platform%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', cons.relname, cons.conname);
  END LOOP;
END $$;

ALTER TABLE public.hotspot_targets
  ADD CONSTRAINT hotspot_targets_platform_check
  CHECK (platform IN ('instagram', 'facebook', 'threads', 'youtube'));

ALTER TABLE public.hotspot_items
  ADD CONSTRAINT hotspot_items_platform_check
  CHECK (platform IN ('instagram', 'facebook', 'threads', 'youtube'));

CREATE OR REPLACE VIEW public.hotspot_feed
WITH (security_invoker = true) AS
SELECT
  i.id,
  i.platform,
  i.source_kind,
  i.target_id,
  i.external_id,
  i.url,
  i.media_type,
  i.caption,
  i.thumbnail_url,
  i.author_handle,
  i.author_name,
  i.author_followers,
  i.posted_at,
  i.likes,
  i.comments,
  i.plays,
  i.engagement,
  i.account_median_engagement,
  i.relative_heat,
  i.sample_size,
  i.low_sample,
  i.ad_started_at,
  i.ad_active_days,
  i.ad_status,
  i.first_seen_at,
  i.last_seen_at,
  i.captured_at,
  i.raw,
  f.id AS favorite_id,
  f.status AS favorite_status,
  f.note AS favorite_note,
  f.created_by AS favorite_created_by,
  f.created_at AS favorite_created_at,
  f.updated_at AS favorite_updated_at,
  CASE
    WHEN i.relative_heat >= 3 THEN 0
    WHEN i.relative_heat >= 2 THEN 1
    WHEN i.relative_heat >= 1.5 THEN 2
    ELSE 3
  END::smallint AS heat_layer,
  CASE WHEN i.source_kind = 'ad_keyword' THEN 1 ELSE 0 END::smallint AS ad_rank,
  CASE
    WHEN i.source_kind = 'ad_keyword' THEN COALESCE(i.ad_active_days, 0)
    ELSE i.engagement
  END AS rank_metric,
  CASE
    WHEN i.relative_heat IS NULL THEN 0
    ELSE i.engagement
  END AS relative_tie,
  CASE
    WHEN i.posted_at IS NULL THEN NULL
    ELSE i.engagement / GREATEST(EXTRACT(EPOCH FROM (now() - i.posted_at)) / 3600.0, 1)
  END AS velocity
FROM public.hotspot_items i
LEFT JOIN public.hotspot_favorites f ON f.item_id = i.id;

COMMENT ON VIEW public.hotspot_feed IS
  '熱點雷達列表。24 小時榜用 velocity；security_invoker 沿用底表 RLS。';

REVOKE ALL ON public.hotspot_feed FROM PUBLIC, anon;
GRANT SELECT ON public.hotspot_feed TO authenticated, service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'hotspot-thumbs',
  'hotspot-thumbs',
  true,
  1572864,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'Public read hotspot thumbs'
  ) THEN
    CREATE POLICY "Public read hotspot thumbs"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'hotspot-thumbs');
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
