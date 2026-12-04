-- Mark whether an Asana inquiry task came from an EmailMeForm email or an MPS form.

ALTER TABLE public.asana_mail_jobs
  ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'emailmeform';

ALTER TABLE public.asana_mail_jobs
  ADD COLUMN IF NOT EXISTS site_name text NOT NULL DEFAULT '';

ALTER TABLE public.asana_mail_jobs
  DROP CONSTRAINT IF EXISTS asana_mail_jobs_origin_check;

ALTER TABLE public.asana_mail_jobs
  ADD CONSTRAINT asana_mail_jobs_origin_check
  CHECK (origin IN ('emailmeform', 'form'));

COMMENT ON COLUMN public.asana_mail_jobs.origin IS 'emailmeform: opened by reading an EmailMeForm email. form: opened by an MPS inquiry form submission.';

UPDATE public.inquiry_forms
SET description = btrim(regexp_replace(
  description,
  '[[:space:]]*來源 EmailMeForm https://www\.emailmeform\.com/builder/[^[:space:]]*',
  '',
  'g'
))
WHERE description LIKE '%emailmeform.com/builder/%';

DELETE FROM public.inquiry_forms
WHERE name IN (
  'Food Channels 預約產品試食 / 訂購服務表格',
  'Food Channels 飲品物料 - 網上訂購快線'
);
