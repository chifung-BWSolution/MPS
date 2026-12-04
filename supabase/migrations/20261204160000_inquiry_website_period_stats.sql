-- Website totals for a date range: Google spend, brand Meta spend, and form submits.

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
    SELECT nullif(regexp_replace(lower(split_part(
      substring(j.notes FROM 'Referrer URL:[[:space:]]*https?://([^/[:space:]]+)'),
      ':', 1
    )), '^www\.', ''), '') AS host
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND coalesce(j.origin, 'emailmeform') = 'emailmeform'
      AND j.status <> 'ignored'
      AND coalesce(j.error, '') !~ '回覆信|不是 EmailMeForm|系統通知|這是 FC 查詢|這是 WP 查詢'
  ),
  email_counts AS (
    SELECT coalesce(site_host.id, '') AS website_id, count(*)::bigint AS submits
    FROM email_rows
    LEFT JOIN site_host ON site_host.host = email_rows.host
    GROUP BY coalesce(site_host.id, '')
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

GRANT EXECUTE ON FUNCTION public.inquiry_website_period_stats(date, date) TO authenticated, service_role;
