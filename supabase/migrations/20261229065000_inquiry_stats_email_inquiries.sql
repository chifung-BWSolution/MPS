-- Add BW direct email inquiries to 查詢統計.
-- 表格提交 becomes EmailMeForm + own forms + email inquiries.

ALTER TABLE public.inquiry_referrer_website_map
  DROP CONSTRAINT IF EXISTS inquiry_referrer_website_map_source_key_check;

ALTER TABLE public.inquiry_referrer_website_map
  ADD CONSTRAINT inquiry_referrer_website_map_source_key_check
  CHECK (source_key ~ '^(none|email:none|emf:[A-Za-z0-9]{4,80}|host:[a-z0-9][a-z0-9.-]{1,250})$');

CREATE OR REPLACE FUNCTION public.inquiry_email_inquiry_in_stats(p_status text, p_error text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    coalesce(p_status, '') <> 'ignored'
    AND coalesce(p_error, '') !~ '不是查詢|回覆信|廣告或系統信|內部郵件|早過開始時間|同一查詢已開過';
$$;

CREATE OR REPLACE FUNCTION public.inquiry_email_inquiry_source(p_notes text, p_subject text)
RETURNS TABLE (host text, source_key text)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  WITH referrer AS (
    SELECT src.host, src.source_key
    FROM public.inquiry_referrer_source(concat_ws(E'\n', p_subject, p_notes)) src
  ),
  first_host AS (
    SELECT nullif(regexp_replace(lower(split_part(match[1], ':', 1)), '^www\.', ''), '') AS host
    FROM regexp_matches(concat_ws(E'\n', coalesce(p_subject, ''), coalesce(p_notes, '')), 'https?://([^/[:space:]]+)', 'gi') AS match
    WHERE nullif(regexp_replace(lower(split_part(match[1], ':', 1)), '^www\.', ''), '')
      !~ '(^|\.)(gmail|google|googlemail|emailmeform|asana|facebook|instagram|bwteam-marketing)\.'
    LIMIT 1
  )
  SELECT
    coalesce(referrer.host, first_host.host) AS host,
    CASE
      WHEN referrer.source_key IS NOT NULL AND referrer.source_key <> 'none' THEN referrer.source_key
      WHEN first_host.host IS NOT NULL THEN 'host:' || first_host.host
      ELSE 'email:none'
    END AS source_key
  FROM referrer
  LEFT JOIN first_host ON true;
$$;

REVOKE ALL ON FUNCTION public.inquiry_email_inquiry_in_stats(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inquiry_email_inquiry_source(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inquiry_email_inquiry_in_stats(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.inquiry_email_inquiry_source(text, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.inquiry_website_period_stats(date, date);

CREATE FUNCTION public.inquiry_website_period_stats(p_from date, p_to date)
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
  own_form_submits bigint,
  email_inquiry_submits bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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
  meta_lines AS (
    SELECT
      c.brand_list_id,
      coalesce(br.brand_code, '') AS brand_code,
      coalesce(nullif(btrim(acc.currency_code), ''), 'HKD') AS currency,
      c.campaign_name,
      sum(m.spend_micros)::numeric / 1000000 AS spend
    FROM public.facebook_ads_campaign_daily_metrics m
    JOIN public.facebook_ads_campaigns c
      ON c.ad_account_id = m.ad_account_id
     AND c.campaign_id = m.campaign_id
    LEFT JOIN public.facebook_ads_accounts acc
      ON acc.ad_account_id = m.ad_account_id
    LEFT JOIN public.brand_list br
      ON br.id = c.brand_list_id
    CROSS JOIN range
    WHERE m.metric_date BETWEEN range.d0 AND range.d1
      AND c.brand_list_id IS NOT NULL
    GROUP BY c.brand_list_id, coalesce(br.brand_code, ''), coalesce(nullif(btrim(acc.currency_code), ''), 'HKD'), c.campaign_name
  ),
  meta_tagged AS (
    SELECT
      brand_list_id,
      currency,
      spend,
      CASE
        WHEN brand_code ~* '^FC' AND campaign_name ~* '(^|[^[:alpha:]])fcb([^[:alpha:]]|$)' THEN 'lunchbox'
        WHEN brand_code ~* '^FC' AND campaign_name ~* '(^|[^[:alpha:]])fck([^[:alpha:]]|$)' THEN 'kitchen'
        WHEN brand_code ~* '^FC' AND campaign_name ~* '(^|[^[:alpha:]])fcp([^[:alpha:]]|$)|partyfood|party food' THEN 'party'
        WHEN brand_code ~* '^FC' AND campaign_name ~* '(^|[^[:alpha:]])fcc([^[:alpha:]]|$)' THEN 'catering'
        WHEN brand_code ~* '^FC' AND campaign_name ~* 'bento|lunchbox|lunch box' THEN 'lunchbox'
        ELSE NULL
      END AS bucket,
      brand_code
    FROM meta_lines
  ),
  site_pick AS (
    SELECT DISTINCT ON (bucket)
      id AS website_id,
      bucket
    FROM (
      SELECT
        id,
        website_name,
        CASE
          WHEN host ~ '(^|\.)hklunchbox\.com$' OR website_name ~* '^HK Lunch Box( |$)' THEN 'lunchbox'
          WHEN host ~ '(^|\.)foodchannels-kitchen\.com$' OR website_name ~* '^Food Channels Kitchen( |$)' THEN 'kitchen'
          WHEN host ~ '(^|\.)hkpartyfood\.com$' OR website_name ~* '^HK Party Food( |$)' THEN 'party'
          WHEN host ~ '(^|\.)foodchannels-catering\.com$' OR website_name ~* '^Food Channels Catering( |$)' THEN 'catering'
          ELSE NULL
        END AS bucket,
        CASE
          WHEN host ~ '(^|\.)(hklunchbox|foodchannels-kitchen|hkpartyfood|foodchannels-catering)\.com$' THEN 0
          ELSE 1
        END AS rank
      FROM sites
    ) tagged
    WHERE bucket IS NOT NULL
    ORDER BY bucket, rank, website_name, id
  ),
  meta_direct AS (
    SELECT p.website_id, t.currency, sum(t.spend) AS spend
    FROM meta_tagged t
    JOIN site_pick p ON p.bucket = t.bucket
    WHERE t.bucket IS NOT NULL
    GROUP BY p.website_id, t.currency
  ),
  meta_brand AS (
    SELECT brand_list_id, currency, sum(spend) AS spend
    FROM meta_tagged
    WHERE bucket IS NULL
      AND brand_code !~* '^FC'
    GROUP BY brand_list_id, currency
  ),
  meta_raw AS (
    SELECT website_id, currency, sum(spend) AS spend
    FROM (
      SELECT website_id, currency, spend FROM meta_direct
      UNION ALL
      SELECT s.id, b.currency, b.spend
      FROM sites s
      JOIN meta_brand b ON b.brand_list_id = s.brand_list_id
    ) combined
    GROUP BY website_id, currency
  ),
  meta AS (
    SELECT
      website_id,
      CASE WHEN count(*) = 1 THEN sum(spend) ELSE NULL END AS spend,
      CASE WHEN count(*) = 1 THEN max(currency) ELSE '多幣' END AS currency
    FROM meta_raw
    GROUP BY website_id
  ),
  email_rows AS (
    SELECT src.host, src.source_key
    FROM public.inquiry_emailmeform_entries e
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_emailmeform_entry_source(e.form_id, e.referrer_url) src
    WHERE e.submitted_on BETWEEN range.d0 AND range.d1
    UNION ALL
    SELECT src.host, src.source_key
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_referrer_source(j.notes) src
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND coalesce(j.origin, 'emailmeform') = 'emailmeform'
      AND j.status <> 'ignored'
      AND coalesce(j.error, '') !~ '回覆信|不是 EmailMeForm|系統通知|這是 FC 查詢|這是 WP 查詢'
      AND public.inquiry_emailmeform_mail_in_stats(j.rule_code, j.received_on)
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
  email_inquiry_rows AS (
    SELECT src.host, src.source_key
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_email_inquiry_source(j.notes, j.subject) src
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND j.origin = 'email'
      AND public.inquiry_email_inquiry_in_stats(j.status, j.error)
  ),
  email_inquiry_counts AS (
    SELECT
      coalesce(site_host.id, map.website_id, '') AS website_id,
      count(*)::bigint AS submits
    FROM email_inquiry_rows
    LEFT JOIN site_host
      ON site_host.host = email_inquiry_rows.host
    LEFT JOIN public.inquiry_referrer_website_map map
      ON map.source_key = email_inquiry_rows.source_key
     AND site_host.id IS NULL
    GROUP BY coalesce(site_host.id, map.website_id, '')
  ),
  ids AS (
    SELECT website_id FROM google WHERE spend > 0 OR currency = '多幣'
    UNION
    SELECT website_id FROM meta WHERE spend > 0 OR currency = '多幣'
    UNION
    SELECT website_id FROM email_counts WHERE submits > 0
    UNION
    SELECT website_id FROM own_counts WHERE submits > 0
    UNION
    SELECT website_id FROM email_inquiry_counts WHERE submits > 0
  )
  SELECT
    ids.website_id,
    CASE WHEN ids.website_id = '' THEN '未能對上網站' ELSE coalesce(s.website_name, ids.website_id) END,
    CASE WHEN ids.website_id = '' THEN '' ELSE coalesce(s.domain_url, '') END,
    g.spend,
    g.currency,
    m.spend,
    m.currency,
    coalesce(e.submits, 0) + coalesce(o.submits, 0) + coalesce(i.submits, 0),
    coalesce(e.submits, 0),
    coalesce(o.submits, 0),
    coalesce(i.submits, 0)
  FROM ids
  LEFT JOIN sites s ON s.id = ids.website_id
  LEFT JOIN google g ON g.website_id = ids.website_id
  LEFT JOIN meta m ON m.website_id = ids.website_id
  LEFT JOIN email_counts e ON e.website_id = ids.website_id
  LEFT JOIN own_counts o ON o.website_id = ids.website_id
  LEFT JOIN email_inquiry_counts i ON i.website_id = ids.website_id;
$$;

DROP FUNCTION IF EXISTS public.inquiry_unmatched_referrers(date, date);

CREATE FUNCTION public.inquiry_unmatched_referrers(p_from date, p_to date)
RETURNS TABLE (
  source_key text,
  sample_label text,
  submits bigint,
  website_id text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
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
      e.form_name AS sample_label,
      e.submitted_on AS received_on
    FROM public.inquiry_emailmeform_entries e
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_emailmeform_entry_source(e.form_id, e.referrer_url) src
    WHERE e.submitted_on BETWEEN range.d0 AND range.d1
    UNION ALL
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
      AND public.inquiry_emailmeform_mail_in_stats(j.rule_code, j.received_on)
    UNION ALL
    SELECT
      src.host,
      src.source_key,
      coalesce(nullif(btrim(j.subject), ''), '電郵查詢') AS sample_label,
      j.received_on
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    CROSS JOIN LATERAL public.inquiry_email_inquiry_source(j.notes, j.subject) src
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND j.origin = 'email'
      AND public.inquiry_email_inquiry_in_stats(j.status, j.error)
  )
  SELECT
    email_rows.source_key,
    coalesce((array_agg(email_rows.sample_label ORDER BY email_rows.received_on DESC NULLS LAST) FILTER (WHERE email_rows.sample_label <> ''))[1], ''),
    count(*)::bigint,
    max(map.website_id)
  FROM email_rows
  LEFT JOIN site_host
    ON site_host.host = email_rows.host
   AND coalesce(email_rows.host, '') !~ '(^|\.)emailmeform\.com$'
  LEFT JOIN public.inquiry_referrer_website_map map
    ON map.source_key = email_rows.source_key
  WHERE site_host.id IS NULL
  GROUP BY email_rows.source_key;
$$;

REVOKE ALL ON FUNCTION public.inquiry_website_period_stats(date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.inquiry_unmatched_referrers(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inquiry_website_period_stats(date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.inquiry_unmatched_referrers(date, date) TO authenticated, service_role;
