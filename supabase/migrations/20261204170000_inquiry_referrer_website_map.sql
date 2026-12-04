-- Manual website match for EmailMeForm mail whose referrer is not a site domain.
-- source_key is emf:{form id}, host:{domain}, or none.

CREATE TABLE IF NOT EXISTS public.inquiry_referrer_website_map (
  source_key text PRIMARY KEY,
  website_id text NOT NULL REFERENCES public.webandsystem_list (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inquiry_referrer_website_map_source_key_check
    CHECK (source_key ~ '^(none|emf:[A-Za-z0-9]{4,80}|host:[a-z0-9][a-z0-9.-]{1,250})$')
);

CREATE INDEX IF NOT EXISTS inquiry_referrer_website_map_website_id_idx
  ON public.inquiry_referrer_website_map (website_id);

COMMENT ON TABLE public.inquiry_referrer_website_map IS
  'Assigns an unmatched EmailMeForm referrer (form id, host, or no URL) to a website.';

ALTER TABLE public.inquiry_referrer_website_map ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on inquiry_referrer_website_map" ON public.inquiry_referrer_website_map;
DROP POLICY IF EXISTS "Allow insert on inquiry_referrer_website_map" ON public.inquiry_referrer_website_map;
DROP POLICY IF EXISTS "Allow update on inquiry_referrer_website_map" ON public.inquiry_referrer_website_map;
DROP POLICY IF EXISTS "Allow delete on inquiry_referrer_website_map" ON public.inquiry_referrer_website_map;

CREATE POLICY "Allow select on inquiry_referrer_website_map"
  ON public.inquiry_referrer_website_map FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert on inquiry_referrer_website_map"
  ON public.inquiry_referrer_website_map FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update on inquiry_referrer_website_map"
  ON public.inquiry_referrer_website_map FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow delete on inquiry_referrer_website_map"
  ON public.inquiry_referrer_website_map FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inquiry_referrer_website_map TO authenticated;
GRANT ALL ON public.inquiry_referrer_website_map TO service_role;

CREATE OR REPLACE FUNCTION public.inquiry_referrer_source(p_notes text)
RETURNS TABLE (host text, source_key text)
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT
    parsed.host,
    CASE
      WHEN parsed.form_id IS NOT NULL THEN 'emf:' || parsed.form_id
      WHEN parsed.host IS NOT NULL AND parsed.host !~ '(^|\.)emailmeform\.com$' THEN 'host:' || parsed.host
      ELSE 'none'
    END AS source_key
  FROM (
    SELECT
      nullif(substring(p_notes FROM 'emailmeform\.com/builder/form/([A-Za-z0-9]+)'), '') AS form_id,
      nullif(regexp_replace(lower(split_part(
        substring(p_notes FROM 'Referrer URL:[[:space:]]*https?://([^/[:space:]]+)'),
        ':', 1
      )), '^www\.', ''), '') AS host
  ) parsed;
$$;

GRANT EXECUTE ON FUNCTION public.inquiry_referrer_source(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.inquiry_website_period_stats(p_from date, p_to date)
RETURNS TABLE (
  website_id text,
  website_name text,
  domain_url text,
  google_spend numeric,
  google_currency text,
  meta_spend numeric,
  meta_currency text,
  form_submits bigint,
  emailmeform_submits bigint,
  own_form_submits bigint
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH range AS (
    SELECT least(p_from, p_to) AS d0, greatest(p_from, p_to) AS d1
  ),
  sites AS (
    SELECT
      w.id,
      w.website_name,
      coalesce(w.domain_url, '') AS domain_url,
      w.brand_list_id,
      nullif(regexp_replace(split_part(regexp_replace(regexp_replace(lower(btrim(coalesce(w.domain_url, ''))), '^https?://', ''), '^www\.', ''), '/', 1), ':\d+$', ''), '') AS host
    FROM public.webandsystem_list w
    WHERE w.status IS DISTINCT FROM 'archived'
  ),
  site_host AS (
    SELECT DISTINCT ON (host) id, host
    FROM sites
    WHERE host IS NOT NULL
    ORDER BY host, website_name, id
  ),
  google_raw AS (
    SELECT
      link.website_profile_id AS website_id,
      coalesce(nullif(btrim(acc.currency_code), ''), 'HKD') AS currency,
      sum(m.cost_micros)::numeric / 1000000 AS spend
    FROM public.google_ads_campaign_daily_metrics m
    JOIN public.google_ads_campaign_websites link
      ON link.customer_id = m.customer_id
     AND link.campaign_id = m.campaign_id
    LEFT JOIN public.google_ads_accounts acc
      ON acc.customer_id = m.customer_id
    CROSS JOIN range
    WHERE m.metric_date BETWEEN range.d0 AND range.d1
    GROUP BY link.website_profile_id, coalesce(nullif(btrim(acc.currency_code), ''), 'HKD')
  ),
  google AS (
    SELECT
      website_id,
      CASE WHEN count(*) = 1 THEN sum(spend) ELSE NULL END AS spend,
      CASE WHEN count(*) = 1 THEN max(currency) ELSE '多幣' END AS currency
    FROM google_raw
    GROUP BY website_id
  ),
  meta_brand AS (
    SELECT
      c.brand_list_id,
      coalesce(nullif(btrim(acc.currency_code), ''), 'HKD') AS currency,
      sum(m.spend_micros)::numeric / 1000000 AS spend
    FROM public.facebook_ads_campaign_daily_metrics m
    JOIN public.facebook_ads_campaigns c
      ON c.ad_account_id = m.ad_account_id
     AND c.campaign_id = m.campaign_id
    LEFT JOIN public.facebook_ads_accounts acc
      ON acc.ad_account_id = m.ad_account_id
    CROSS JOIN range
    WHERE m.metric_date BETWEEN range.d0 AND range.d1
      AND c.brand_list_id IS NOT NULL
    GROUP BY c.brand_list_id, coalesce(nullif(btrim(acc.currency_code), ''), 'HKD')
  ),
  meta AS (
    SELECT
      s.id AS website_id,
      CASE WHEN count(*) = 1 THEN sum(b.spend) ELSE NULL END AS spend,
      CASE WHEN count(*) = 1 THEN max(b.currency) ELSE '多幣' END AS currency
    FROM sites s
    JOIN meta_brand b ON b.brand_list_id = s.brand_list_id
    GROUP BY s.id
  ),
  email_rows AS (
    SELECT src.host, src.source_key
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_referrer_source(j.notes) src
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND coalesce(j.origin, 'emailmeform') = 'emailmeform'
      AND j.status <> 'ignored'
      AND coalesce(j.error, '') !~ '回覆信|不是 EmailMeForm|系統通知|這是 FC 查詢|這是 WP 查詢'
  ),
  email_counts AS (
    SELECT
      coalesce(site_host.id, map.website_id, '') AS website_id,
      count(*)::bigint AS submits
    FROM email_rows
    LEFT JOIN site_host
      ON site_host.host = email_rows.host
     AND email_rows.host !~ '(^|\.)emailmeform\.com$'
    LEFT JOIN public.inquiry_referrer_website_map map
      ON map.source_key = email_rows.source_key
     AND site_host.id IS NULL
    GROUP BY coalesce(site_host.id, map.website_id, '')
  ),
  own_counts AS (
    SELECT coalesce(l.website_id, '') AS website_id, count(*)::bigint AS submits
    FROM public.inquiry_form_submissions s
    JOIN public.inquiry_form_links l ON l.id = s.link_id
    CROSS JOIN range
    WHERE (s.created_at AT TIME ZONE 'Asia/Hong_Kong')::date BETWEEN range.d0 AND range.d1
    GROUP BY coalesce(l.website_id, '')
  ),
  ids AS (
    SELECT website_id FROM google WHERE spend > 0 OR currency = '多幣'
    UNION
    SELECT website_id FROM meta WHERE spend > 0 OR currency = '多幣'
    UNION
    SELECT website_id FROM email_counts WHERE submits > 0
    UNION
    SELECT website_id FROM own_counts WHERE submits > 0
  )
  SELECT
    ids.website_id,
    CASE WHEN ids.website_id = '' THEN '未能對上網站' ELSE coalesce(s.website_name, ids.website_id) END,
    CASE WHEN ids.website_id = '' THEN '' ELSE coalesce(s.domain_url, '') END,
    g.spend,
    g.currency,
    m.spend,
    m.currency,
    coalesce(e.submits, 0) + coalesce(o.submits, 0),
    coalesce(e.submits, 0),
    coalesce(o.submits, 0)
  FROM ids
  LEFT JOIN sites s ON s.id = ids.website_id
  LEFT JOIN google g ON g.website_id = ids.website_id
  LEFT JOIN meta m ON m.website_id = ids.website_id
  LEFT JOIN email_counts e ON e.website_id = ids.website_id
  LEFT JOIN own_counts o ON o.website_id = ids.website_id;
$$;

CREATE OR REPLACE FUNCTION public.inquiry_unmatched_referrers(p_from date, p_to date)
RETURNS TABLE (
  source_key text,
  sample_label text,
  submits bigint,
  website_id text
)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH range AS (
    SELECT least(p_from, p_to) AS d0, greatest(p_from, p_to) AS d1
  ),
  site_host AS (
    SELECT DISTINCT ON (host) id, host
    FROM (
      SELECT
        w.id,
        w.website_name,
        nullif(regexp_replace(split_part(regexp_replace(regexp_replace(lower(btrim(coalesce(w.domain_url, ''))), '^https?://', ''), '^www\.', ''), '/', 1), ':\d+$', ''), '') AS host
      FROM public.webandsystem_list w
      WHERE w.status IS DISTINCT FROM 'archived'
    ) sites
    WHERE host IS NOT NULL
    ORDER BY host, website_name, id
  ),
  email_rows AS (
    SELECT
      src.host,
      src.source_key,
      CASE
        WHEN position(':' IN coalesce(j.subject, '')) > 0 THEN btrim(split_part(j.subject, ':', 1))
        ELSE ''
      END AS sample_label,
      j.received_on
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_referrer_source(j.notes) src
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND coalesce(j.origin, 'emailmeform') = 'emailmeform'
      AND j.status <> 'ignored'
      AND coalesce(j.error, '') !~ '回覆信|不是 EmailMeForm|系統通知|這是 FC 查詢|這是 WP 查詢'
  )
  SELECT
    email_rows.source_key,
    coalesce((array_agg(email_rows.sample_label ORDER BY email_rows.received_on DESC NULLS LAST) FILTER (WHERE email_rows.sample_label <> ''))[1], ''),
    count(*)::bigint,
    max(map.website_id)
  FROM email_rows
  LEFT JOIN site_host
    ON site_host.host = email_rows.host
   AND email_rows.host !~ '(^|\.)emailmeform\.com$'
  LEFT JOIN public.inquiry_referrer_website_map map
    ON map.source_key = email_rows.source_key
  WHERE site_host.id IS NULL
  GROUP BY email_rows.source_key;
$$;

GRANT EXECUTE ON FUNCTION public.inquiry_unmatched_referrers(date, date) TO authenticated, service_role;
