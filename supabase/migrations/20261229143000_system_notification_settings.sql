-- Per-email send settings for #settings/system-notifications.
-- Frequency, recipients, and enable flags live here. FCC Asana digest keeps
-- its existing asana_mail_rules columns.

CREATE TABLE IF NOT EXISTS public.system_notification_settings (
  id text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  recipients text[] NOT NULL DEFAULT '{}',
  cc text[] NOT NULL DEFAULT '{}',
  bcc text[] NOT NULL DEFAULT '{}',
  send_time time,
  cadence text NOT NULL,
  weekday smallint NOT NULL DEFAULT 1,
  last_sent_on date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT system_notification_settings_cadence_check
    CHECK (cadence IN ('daily', 'weekdays', 'weekly', 'event')),
  CONSTRAINT system_notification_settings_weekday_check
    CHECK (weekday BETWEEN 1 AND 7),
  CONSTRAINT system_notification_settings_event_time_check
    CHECK (
      (cadence = 'event' AND send_time IS NULL)
      OR (cadence <> 'event' AND send_time IS NOT NULL)
    )
);

COMMENT ON TABLE public.system_notification_settings IS
  'Admin-managed send settings for documented system emails. Live senders read this table; missing rows fall back to code defaults.';

ALTER TABLE public.system_notification_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_notification_settings_select ON public.system_notification_settings;
CREATE POLICY system_notification_settings_select
  ON public.system_notification_settings
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS system_notification_settings_admin_write ON public.system_notification_settings;
CREATE POLICY system_notification_settings_admin_write
  ON public.system_notification_settings
  FOR ALL TO authenticated
  USING (public.is_mps_settings_admin())
  WITH CHECK (public.is_mps_settings_admin());

REVOKE ALL ON TABLE public.system_notification_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.system_notification_settings TO authenticated;
GRANT ALL ON TABLE public.system_notification_settings TO service_role;

INSERT INTO public.system_notification_settings
  (id, enabled, recipients, cc, bcc, send_time, cadence, weekday)
VALUES
  ('annual-fees-reminder', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], '06:00', 'weekly', 1),
  ('receivables-alert', true, ARRAY[
    'cfb.marketing@chifung.net',
    'brandingworks.ebiz@gmail.com',
    'franco.kaffa@gmail.com',
    'brandingworks.finance@gmail.com',
    'angel.kaffa@gmail.com'
  ], '{}', ARRAY['brandingworks.online@gmail.com'], '09:00', 'weekly', 1),
  ('project-progress-digest', true, ARRAY[
    'franco.kaffa@gmail.com',
    'angel.kaffa@gmail.com'
  ], '{}', ARRAY['brandingworks.online@gmail.com'], '08:00', 'weekdays', 1),
  ('kol-new-apply', true, ARRAY[
    'franco.kaffa@gmail.com',
    'angel.kaffa@gmail.com'
  ], '{}', ARRAY['brandingworks.online@gmail.com'], '08:00', 'weekdays', 1),
  ('day-report-question', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('asana-inquiry-unmatched', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('inquiry-form-submission', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('inquiry-form-autoresponder', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('ads-email-alert', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('readdy-framer-conversion', true, ARRAY['cfb.marketing@chifung.net'], '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('quote-customer-signed', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('quote-declined', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('quote-comment', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('quote-share-expiring', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], '09:00', 'daily', 1),
  ('quote-completed', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1),
  ('quote-voided', true, '{}', '{}', ARRAY['brandingworks.online@gmail.com'], NULL, 'event', 1)
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.reschedule_system_notification(job_name text, cron_expr text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, cron
AS $$
DECLARE
  src_cmd text;
BEGIN
  IF job_name IS NULL OR job_name NOT IN (
    'annual-fees-reminder-weekly',
    'receivables-alert-daily',
    'project-progress-digest',
    'kol-new-apply-digest',
    'quote-share-expiring'
  ) THEN
    RAISE EXCEPTION 'unknown notification cron';
  END IF;

  IF cron_expr IS NULL OR cron_expr !~ '^[0-9]+ [0-9]+ \* \* [0-9*,-]+$' THEN
    RAISE EXCEPTION 'invalid cron';
  END IF;

  SELECT command INTO src_cmd
  FROM cron.job
  WHERE jobname = job_name;

  IF src_cmd IS NULL THEN
    RAISE EXCEPTION '% cron missing', job_name;
  END IF;

  PERFORM cron.unschedule(job_name);
  PERFORM cron.schedule(job_name, cron_expr, src_cmd);
END;
$$;

REVOKE ALL ON FUNCTION public.reschedule_system_notification(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_system_notification(text, text) TO service_role;
