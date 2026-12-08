-- WP and FC public form hostnames. The form builder stays in this app;
-- these hosts are only the address bar the guest sees.

CREATE TABLE IF NOT EXISTS public.inquiry_public_hosts (
  department text PRIMARY KEY,
  host text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inquiry_public_hosts_department_check CHECK (department IN ('WP', 'FC')),
  CONSTRAINT inquiry_public_hosts_host_check CHECK (
    host = ''
    OR host ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
  )
);

INSERT INTO public.inquiry_public_hosts (department, host)
VALUES ('WP', ''), ('FC', '')
ON CONFLICT (department) DO NOTHING;

ALTER TABLE public.inquiry_public_hosts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on inquiry_public_hosts" ON public.inquiry_public_hosts;
DROP POLICY IF EXISTS "Allow insert on inquiry_public_hosts" ON public.inquiry_public_hosts;
DROP POLICY IF EXISTS "Allow update on inquiry_public_hosts" ON public.inquiry_public_hosts;
CREATE POLICY "Allow select on inquiry_public_hosts"
  ON public.inquiry_public_hosts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert on inquiry_public_hosts"
  ON public.inquiry_public_hosts FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update on inquiry_public_hosts"
  ON public.inquiry_public_hosts FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.inquiry_public_hosts TO authenticated;
GRANT ALL ON public.inquiry_public_hosts TO service_role;
