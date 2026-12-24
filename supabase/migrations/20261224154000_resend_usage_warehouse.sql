-- Resend domains share the hosting usage warehouse.
-- Daily send counts live on hosting_project_daily_costs; no extra Resend tables.

ALTER TABLE public.hosting_projects
  DROP CONSTRAINT IF EXISTS hosting_projects_provider_known;

ALTER TABLE public.hosting_projects
  ADD CONSTRAINT hosting_projects_provider_known
  CHECK (provider IN ('vercel', 'supabase', 'resend'));

COMMENT ON TABLE public.hosting_projects IS
  'Vercel or Supabase hosting projects, or Resend sending domains, that incur usage cost. Not webandsystem_list rows.';

ALTER TABLE public.hosting_project_daily_costs
  ADD COLUMN IF NOT EXISTS transactional_sent numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS marketing_sent numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS received_count numeric NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.hosting_project_daily_costs.transactional_sent IS
  'Resend transactional emails sent that day. Zero for Vercel and Supabase.';
COMMENT ON COLUMN public.hosting_project_daily_costs.marketing_sent IS
  'Resend marketing / broadcast emails sent that day. Zero for Vercel and Supabase.';
COMMENT ON COLUMN public.hosting_project_daily_costs.received_count IS
  'Resend emails received that day. Zero for Vercel and Supabase.';

COMMENT ON TABLE public.hosting_project_daily_costs IS
  'Daily USD hosting cost per hosting project. Vercel is billed; Supabase and Resend are estimated. Resend rows also store daily send counts.';

COMMENT ON TABLE public.hosting_sync_runs IS
  'Audit log for hosting usage sync from Vercel, Supabase, and Resend APIs.';
