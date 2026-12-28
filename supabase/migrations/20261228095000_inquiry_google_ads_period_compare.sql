-- Compare Google Ads spend with inquiry volume across fixed windows and buckets.
-- Inquiry counts reuse inquiry_website_period_stats so website matching stays the same.

CREATE OR REPLACE FUNCTION public.inquiry_google_ads_period_compare(p_to date DEFAULT NULL)
RETURNS TABLE (
  days integer,
  date_from date,
  date_to date,
  prev_from date,
  prev_to date,
  google_spend numeric,
  prev_google_spend numeric,
  form_submits bigint,
  prev_form_submits bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_to date := coalesce(p_to, (timezone('Asia/Hong_Kong', now()))::date);
  v_days integer;
  v_from date;
  v_prev_to date;
  v_prev_from date;
BEGIN
  FOREACH v_days IN ARRAY ARRAY[30, 60, 90, 180, 360]
  LOOP
    v_from := v_to - (v_days - 1);
    v_prev_to := v_from - 1;
    v_prev_from := v_prev_to - (v_days - 1);

    days := v_days;
    date_from := v_from;
    date_to := v_to;
    prev_from := v_prev_from;
    prev_to := v_prev_to;

    SELECT coalesce(sum(m.cost_micros), 0)::numeric / 1000000
      INTO google_spend
    FROM public.google_ads_campaign_daily_metrics m
    WHERE m.metric_date BETWEEN v_from AND v_to;

    SELECT coalesce(sum(m.cost_micros), 0)::numeric / 1000000
      INTO prev_google_spend
    FROM public.google_ads_campaign_daily_metrics m
    WHERE m.metric_date BETWEEN v_prev_from AND v_prev_to;

    SELECT coalesce(sum(s.form_submits), 0)
      INTO form_submits
    FROM public.inquiry_website_period_stats(v_from, v_to) s;

    SELECT coalesce(sum(s.form_submits), 0)
      INTO prev_form_submits
    FROM public.inquiry_website_period_stats(v_prev_from, v_prev_to) s;

    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.inquiry_google_ads_inquiry_buckets(p_from date, p_to date)
RETURNS TABLE (
  bucket_start date,
  bucket_end date,
  google_spend numeric,
  form_submits bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from date := least(p_from, p_to);
  v_to date := greatest(p_from, p_to);
  v_span integer := (v_to - v_from) + 1;
  v_start date;
  v_end date;
BEGIN
  IF v_span <= 60 THEN
    v_start := v_from;
    WHILE v_start <= v_to LOOP
      v_end := least(v_start + 6, v_to);
      bucket_start := v_start;
      bucket_end := v_end;

      SELECT coalesce(sum(m.cost_micros), 0)::numeric / 1000000
        INTO google_spend
      FROM public.google_ads_campaign_daily_metrics m
      WHERE m.metric_date BETWEEN v_start AND v_end;

      SELECT coalesce(sum(s.form_submits), 0)
        INTO form_submits
      FROM public.inquiry_website_period_stats(v_start, v_end) s;

      RETURN NEXT;
      v_start := v_end + 1;
    END LOOP;
  ELSE
    v_start := date_trunc('month', v_from)::date;
    WHILE v_start <= v_to LOOP
      bucket_start := greatest(v_start, v_from);
      bucket_end := least((v_start + interval '1 month - 1 day')::date, v_to);

      SELECT coalesce(sum(m.cost_micros), 0)::numeric / 1000000
        INTO google_spend
      FROM public.google_ads_campaign_daily_metrics m
      WHERE m.metric_date BETWEEN bucket_start AND bucket_end;

      SELECT coalesce(sum(s.form_submits), 0)
        INTO form_submits
      FROM public.inquiry_website_period_stats(bucket_start, bucket_end) s;

      RETURN NEXT;
      v_start := (v_start + interval '1 month')::date;
    END LOOP;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.inquiry_google_ads_period_compare(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.inquiry_google_ads_inquiry_buckets(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.inquiry_google_ads_period_compare(date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.inquiry_google_ads_inquiry_buckets(date, date) TO authenticated, service_role;
