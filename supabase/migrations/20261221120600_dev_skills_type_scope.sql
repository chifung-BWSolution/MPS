-- Skills use the same 開發類型 and 範圍 as dev_rules.
-- Existing rows are placed under 系統開發 / 後端與資料 until a colleague edits them.

ALTER TABLE public.dev_skills
  ADD COLUMN IF NOT EXISTS type text,
  ADD COLUMN IF NOT EXISTS scope text;

UPDATE public.dev_skills
SET
  type = COALESCE(NULLIF(btrim(type), ''), 'system'),
  scope = COALESCE(NULLIF(btrim(scope), ''), 'backend')
WHERE type IS NULL
   OR scope IS NULL
   OR btrim(type) = ''
   OR btrim(scope) = '';

ALTER TABLE public.dev_skills
  ALTER COLUMN type SET DEFAULT 'system',
  ALTER COLUMN scope SET DEFAULT 'backend',
  ALTER COLUMN type SET NOT NULL,
  ALTER COLUMN scope SET NOT NULL;

ALTER TABLE public.dev_skills
  DROP CONSTRAINT IF EXISTS dev_skills_type_known,
  DROP CONSTRAINT IF EXISTS dev_skills_scope_known;

ALTER TABLE public.dev_skills
  ADD CONSTRAINT dev_skills_type_known CHECK (
    type IN ('system', 'website', 'shopify', 'client-project', 'ads-seo', 'tools', 'security', 'training')
  ),
  ADD CONSTRAINT dev_skills_scope_known CHECK (
    scope IN ('process', 'layout', 'frontend', 'backend', 'api', 'tools', 'seo', 'security', 'accounts', 'training')
  );

CREATE INDEX IF NOT EXISTS dev_skills_type_sort_idx ON public.dev_skills (type, sort_index);

COMMENT ON COLUMN public.dev_skills.type IS
  '開發類型, same ids as public.dev_rules.type.';
COMMENT ON COLUMN public.dev_skills.scope IS
  '範圍, same ids as public.dev_rules.scope.';
