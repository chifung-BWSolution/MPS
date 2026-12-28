-- Hourly Google Ads spend for comparing cost and inquiries by time of day.
-- Hours follow the Google Ads account time zone, Asia/Hong_Kong.

CREATE TABLE IF NOT EXISTS public.google_ads_hourly_spend (
  metric_date date NOT NULL,
  metric_hour smallint NOT NULL CHECK (metric_hour BETWEEN 0 AND 23),
  cost_micros bigint NOT NULL DEFAULT 0,
  impressions bigint NOT NULL DEFAULT 0,
  clicks bigint NOT NULL DEFAULT 0,
  last_synced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (metric_date, metric_hour)
);

ALTER TABLE public.google_ads_hourly_spend ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read google ads hourly spend" ON public.google_ads_hourly_spend;
CREATE POLICY "Authenticated read google ads hourly spend"
  ON public.google_ads_hourly_spend
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.google_ads_hourly_spend FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.google_ads_hourly_spend TO authenticated;
GRANT ALL ON TABLE public.google_ads_hourly_spend TO service_role;

CREATE OR REPLACE FUNCTION public.inquiry_google_ads_hour_compare(p_from date, p_to date)
RETURNS TABLE (
  metric_hour integer,
  google_spend numeric,
  form_submits bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH range AS (
    SELECT least(p_from, p_to) AS d0, greatest(p_from, p_to) AS d1
  ),
  hours AS (
    SELECT generate_series(0, 23) AS metric_hour
  ),
  spend AS (
    SELECT s.metric_hour, sum(s.cost_micros)::numeric / 1000000 AS google_spend
    FROM public.google_ads_hourly_spend s
    CROSS JOIN range
    WHERE s.metric_date BETWEEN range.d0 AND range.d1
    GROUP BY s.metric_hour
  ),
  email_hours AS (
    SELECT extract(hour FROM j.created_at AT TIME ZONE 'Asia/Hong_Kong')::integer AS metric_hour,
           count(*)::bigint AS submits
    FROM public.asana_mail_jobs j
    CROSS JOIN range
    WHERE j.received_on BETWEEN range.d0 AND range.d1
      AND coalesce(j.origin, 'emailmeform') = 'emailmeform'
      AND j.status <> 'ignored'
      AND coalesce(j.error, '') !~ '回覆信|不是 EmailMeForm|系統通知|這是 FC 查詢|這是 WP 查詢'
    GROUP BY 1
  ),
  own_hours AS (
    SELECT extract(hour FROM s.created_at AT TIME ZONE 'Asia/Hong_Kong')::integer AS metric_hour,
           count(*)::bigint AS submits
    FROM public.inquiry_form_submissions s
    CROSS JOIN range
    WHERE (s.created_at AT TIME ZONE 'Asia/Hong_Kong')::date BETWEEN range.d0 AND range.d1
    GROUP BY 1
  )
  SELECT
    hours.metric_hour,
    coalesce(spend.google_spend, 0),
    coalesce(email_hours.submits, 0) + coalesce(own_hours.submits, 0)
  FROM hours
  LEFT JOIN spend ON spend.metric_hour = hours.metric_hour
  LEFT JOIN email_hours ON email_hours.metric_hour = hours.metric_hour
  LEFT JOIN own_hours ON own_hours.metric_hour = hours.metric_hour
  ORDER BY hours.metric_hour;
$$;

REVOKE ALL ON FUNCTION public.inquiry_google_ads_hour_compare(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inquiry_google_ads_hour_compare(date, date) TO authenticated, service_role;
