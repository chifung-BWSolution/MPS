-- SEO 雷達 v2：同步完整性、掃描摘要、頁面證據、已檢視、查頁快取。
-- 只新增。既有候選詞與採納紀錄保留。寫入只經 service_role。

-- ------------------------------------------------------------
-- 站點資源每次同步寫了什麼、有沒有寫完、有沒有截斷
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.gsc_sync_coverage (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id           text,
  site_url         text NOT NULL,
  report           text NOT NULL
                   CHECK (report IN ('query', 'site', 'page')),
  requested_start  date NOT NULL,
  requested_end    date NOT NULL,
  observed_start   date,
  observed_end     date,
  data_state       text NOT NULL
                   CHECK (data_state IN ('final', 'all')),
  write_state      text NOT NULL
                   CHECK (write_state IN ('complete', 'partial')),
  truncated        boolean NOT NULL DEFAULT false,
  row_count        integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS gsc_sync_coverage_latest_idx
  ON public.gsc_sync_coverage (site_url, report, created_at DESC);

ALTER TABLE public.gsc_sync_coverage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on gsc_sync_coverage" ON public.gsc_sync_coverage;
CREATE POLICY "Allow select on gsc_sync_coverage"
  ON public.gsc_sync_coverage FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON TABLE public.gsc_sync_coverage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.gsc_sync_coverage TO anon, authenticated;
GRANT ALL ON TABLE public.gsc_sync_coverage TO service_role;

-- ------------------------------------------------------------
-- 一次站點掃描。只有發佈成功的列可以成為目前結果。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_radar_scans (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_profile_id   text NOT NULL
                       REFERENCES public.webandsystem_list(id) ON DELETE CASCADE,
  run_id               uuid REFERENCES public.seo_radar_runs(id) ON DELETE SET NULL,
  gsc_site_url         text,
  rule_version         text NOT NULL,
  status               text NOT NULL
                       CHECK (status IN ('building', 'complete', 'insufficient')),
  is_current           boolean NOT NULL DEFAULT false,
  period_start         date,
  early_end            date,
  late_start           date,
  period_end           date,
  data_through         date,
  site_trend           text NOT NULL DEFAULT 'unverified'
                       CHECK (site_trend IN ('ok', 'drop', 'unverified')),
  block_code           text,
  block_reason         text,
  warnings             jsonb NOT NULL DEFAULT '[]'::jsonb,
  page_count           integer NOT NULL DEFAULT 0,
  review_count         integer NOT NULL DEFAULT 0,
  keyword_evidence     jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS seo_radar_scans_site_created_idx
  ON public.seo_radar_scans (website_profile_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS seo_radar_scans_one_current
  ON public.seo_radar_scans (website_profile_id)
  WHERE is_current;

ALTER TABLE public.seo_radar_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on seo_radar_scans" ON public.seo_radar_scans;
CREATE POLICY "Allow select on seo_radar_scans"
  ON public.seo_radar_scans FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON TABLE public.seo_radar_scans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.seo_radar_scans TO anon, authenticated;
GRANT ALL ON TABLE public.seo_radar_scans TO service_role;

-- ------------------------------------------------------------
-- 目前掃描的頁面列。同一掃描裡 page_key 不重複。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_radar_pages (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id                 uuid NOT NULL
                          REFERENCES public.seo_radar_scans(id) ON DELETE CASCADE,
  website_profile_id      text NOT NULL,
  page_key                text NOT NULL,
  kind                    text NOT NULL
                          CHECK (kind IN ('page', 'review')),
  url                     text,
  alternate_url           text,
  urls                    jsonb NOT NULL DEFAULT '[]'::jsonb,
  review_reason           text,
  representative_keyword  text NOT NULL,
  reason                  text NOT NULL,
  bucket                  text NOT NULL
                          CHECK (bucket IN ('recover_clicks', 'hold_impressions', 'review')),
  sort_value              numeric NOT NULL DEFAULT 0,
  sort_index              integer NOT NULL DEFAULT 0,
  early_impressions       integer NOT NULL DEFAULT 0,
  early_clicks            integer NOT NULL DEFAULT 0,
  early_position          numeric,
  late_impressions        integer NOT NULL DEFAULT 0,
  late_clicks             integer NOT NULL DEFAULT 0,
  late_position           numeric,
  early_observed          boolean NOT NULL DEFAULT false,
  late_observed           boolean NOT NULL DEFAULT false,
  fingerprint             text NOT NULL,
  evidence                jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (scan_id, page_key)
);

CREATE INDEX IF NOT EXISTS seo_radar_pages_scan_sort_idx
  ON public.seo_radar_pages (scan_id, sort_index);

ALTER TABLE public.seo_radar_pages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on seo_radar_pages" ON public.seo_radar_pages;
CREATE POLICY "Allow select on seo_radar_pages"
  ON public.seo_radar_pages FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON TABLE public.seo_radar_pages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.seo_radar_pages TO anon, authenticated;
GRANT ALL ON TABLE public.seo_radar_pages TO service_role;

-- ------------------------------------------------------------
-- 已檢視。同一頁只留最後一次，指紋相同就不再提醒。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_radar_page_reviews (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_profile_id   text NOT NULL
                       REFERENCES public.webandsystem_list(id) ON DELETE CASCADE,
  page_key             text NOT NULL,
  fingerprint          text NOT NULL,
  snapshot             jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewed_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (website_profile_id, page_key)
);

CREATE INDEX IF NOT EXISTS seo_radar_page_reviews_site_idx
  ON public.seo_radar_page_reviews (website_profile_id);

ALTER TABLE public.seo_radar_page_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on seo_radar_page_reviews" ON public.seo_radar_page_reviews;
CREATE POLICY "Allow select on seo_radar_page_reviews"
  ON public.seo_radar_page_reviews FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON TABLE public.seo_radar_page_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.seo_radar_page_reviews TO anon, authenticated;
GRANT ALL ON TABLE public.seo_radar_page_reviews TO service_role;

-- ------------------------------------------------------------
-- 查頁成功結果。鍵是資源 + 搜尋詞 + 兩期日期。失敗不寫入。
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.seo_radar_page_cache (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_url      text NOT NULL,
  query         text NOT NULL,
  early_start   date NOT NULL,
  early_end     date NOT NULL,
  late_start    date NOT NULL,
  late_end      date NOT NULL,
  status        text NOT NULL
                CHECK (status IN ('ok', 'empty')),
  early_pages   jsonb NOT NULL DEFAULT '[]'::jsonb,
  late_pages    jsonb NOT NULL DEFAULT '[]'::jsonb,
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (site_url, query, early_start, early_end, late_start, late_end)
);

ALTER TABLE public.seo_radar_page_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on seo_radar_page_cache" ON public.seo_radar_page_cache;
CREATE POLICY "Allow select on seo_radar_page_cache"
  ON public.seo_radar_page_cache FOR SELECT TO anon, authenticated USING (true);

REVOKE ALL ON TABLE public.seo_radar_page_cache FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.seo_radar_page_cache TO anon, authenticated;
GRANT ALL ON TABLE public.seo_radar_page_cache TO service_role;

-- 在同一個交易裡切換目前結果，避免舊列先被拿掉、新列卻沒標上。
CREATE OR REPLACE FUNCTION public.seo_radar_publish_scan(p_scan_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_site text;
BEGIN
  SELECT website_profile_id INTO v_site
  FROM public.seo_radar_scans
  WHERE id = p_scan_id AND status = 'building';

  IF v_site IS NULL THEN
    RAISE EXCEPTION 'scan not publishable';
  END IF;

  UPDATE public.seo_radar_scans
    SET is_current = false
    WHERE website_profile_id = v_site
      AND is_current
      AND id <> p_scan_id;

  UPDATE public.seo_radar_scans
    SET is_current = true,
        status = 'complete',
        published_at = now()
    WHERE id = p_scan_id
      AND status = 'building';
END;
$$;

REVOKE ALL ON FUNCTION public.seo_radar_publish_scan(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seo_radar_publish_scan(uuid) TO service_role;
