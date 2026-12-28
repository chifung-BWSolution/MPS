-- BW, FC, and WP Asana inquiry jobs run hourly.
-- Direct inquiry emails to the BW mailbox can open tasks after this migration.
-- email_inquiry_not_before stops a backfill of older inbox mail.

ALTER TABLE public.bw_asana_mail_settings
  ADD COLUMN IF NOT EXISTS email_inquiry_not_before timestamptz;

UPDATE public.bw_asana_mail_settings
SET email_inquiry_not_before = coalesce(email_inquiry_not_before, now())
WHERE code = 'bw';

ALTER TABLE public.asana_mail_jobs
  DROP CONSTRAINT IF EXISTS asana_mail_jobs_origin_check;

ALTER TABLE public.asana_mail_jobs
  ADD CONSTRAINT asana_mail_jobs_origin_check
  CHECK (origin IN ('emailmeform', 'form', 'email'));

COMMENT ON COLUMN public.asana_mail_jobs.origin IS
  'emailmeform: opened by reading an EmailMeForm email. form: opened by an MPS inquiry form submission. email: opened from a direct inquiry email.';

DO $$
DECLARE
  job record;
BEGIN
  FOR job IN
    SELECT jobid, jobname
    FROM cron.job
    WHERE jobname IN ('bw-asana-mail', 'fcc-asana-mail', 'wp-asana-runs')
  LOOP
    PERFORM cron.alter_job(job_id := job.jobid, schedule := '0 * * * *');
    RAISE NOTICE '% rescheduled to hourly', job.jobname;
  END LOOP;
END
$$;
