-- Company BV is no longer a fixed 40%. Each projects row stores its own share.
-- Existing rows keep 40. Staff ratios may use whatever is left, up to but not including 100.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS company_bv_ratio numeric(6, 2) NOT NULL DEFAULT 40;

ALTER TABLE public.projects
  DROP CONSTRAINT IF EXISTS projects_company_bv_ratio_check;

ALTER TABLE public.projects
  ADD CONSTRAINT projects_company_bv_ratio_check
  CHECK (company_bv_ratio > 0 AND company_bv_ratio < 100);

COMMENT ON COLUMN public.projects.company_bv_ratio IS
  'Branding Works share of this project''s BV. Default 40. Collaborators share 100 minus this value.';

ALTER TABLE public.quotation_bv
  DROP CONSTRAINT IF EXISTS quotation_bv_bv_ratio_check;

ALTER TABLE public.quotation_bv
  ADD CONSTRAINT quotation_bv_bv_ratio_check
  CHECK (bv_ratio > 0 AND bv_ratio < 100);

COMMENT ON TABLE public.quotation_bv IS
  'Staff collaborator BV ratio per projects hub row. Staff ratios plus projects.company_bv_ratio should add up to 100. Company share is not stored on this table.';

COMMENT ON COLUMN public.quotation_bv.bv_ratio IS
  'Staff contribution share. Must be greater than 0 and less than 100, and the project total must fit under 100 minus projects.company_bv_ratio.';

COMMENT ON FUNCTION public.quotation_bv_company_ratio() IS
  'Default company BV share (40) used when a project has not set projects.company_bv_ratio. Not a per-project lock.';

COMMENT ON FUNCTION public.quotation_bv_staff_pool() IS
  'Default collaborator pool (60) for new main-PM seeds. A project with a different company_bv_ratio uses 100 minus that value instead.';
