-- Compulsory rules are always packed into chi-fung-required.mdc.
-- Security rules start as compulsory. Editors can change the flag later.

ALTER TABLE public.dev_rules
  ADD COLUMN IF NOT EXISTS is_required boolean NOT NULL DEFAULT false;

UPDATE public.dev_rules
SET is_required = true
WHERE type = 'security';

COMMENT ON COLUMN public.dev_rules.is_required IS
  'When true, the rule is always included in the Cursor rules export.';
