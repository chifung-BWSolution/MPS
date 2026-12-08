-- BW uses its own public host too, and each department has the Resend domain
-- its form mail is sent from.

ALTER TABLE public.inquiry_public_hosts
  DROP CONSTRAINT IF EXISTS inquiry_public_hosts_department_check;

ALTER TABLE public.inquiry_public_hosts
  ADD CONSTRAINT inquiry_public_hosts_department_check
  CHECK (department IN ('BW', 'FC', 'WP'));

ALTER TABLE public.inquiry_public_hosts
  ADD COLUMN IF NOT EXISTS email_domain text NOT NULL DEFAULT '';

ALTER TABLE public.inquiry_public_hosts
  DROP CONSTRAINT IF EXISTS inquiry_public_hosts_email_domain_check;

ALTER TABLE public.inquiry_public_hosts
  ADD CONSTRAINT inquiry_public_hosts_email_domain_check CHECK (
    email_domain = ''
    OR email_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
  );

INSERT INTO public.inquiry_public_hosts (department, host, email_domain)
VALUES ('BW', '', '')
ON CONFLICT (department) DO NOTHING;
