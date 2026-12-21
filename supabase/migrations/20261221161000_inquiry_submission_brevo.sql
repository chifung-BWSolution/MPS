-- BW form submissions record which Brevo list they were added to.

ALTER TABLE public.inquiry_form_submissions
  ADD COLUMN IF NOT EXISTS brevo_list_code text,
  ADD COLUMN IF NOT EXISTS brevo_error text;

COMMENT ON COLUMN public.inquiry_form_submissions.brevo_list_code IS
  'Brevo list chosen for a BW submission: BWL, BWA, BWT, or BWF.';
COMMENT ON COLUMN public.inquiry_form_submissions.brevo_error IS
  'Set when a BW submission could not be added to Brevo.';
