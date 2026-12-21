-- GitHub Agent Skills imported at #system-dev/dev-rules.
-- Each row is one skill folder (SKILL.md plus sibling text files), stored in Traditional Chinese.

CREATE TABLE public.dev_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  skill_name text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  source_name text NOT NULL,
  source_url text NOT NULL,
  github_owner text NOT NULL,
  github_repo text NOT NULL,
  github_path text NOT NULL,
  github_ref text NOT NULL DEFAULT 'main',
  github_sha text NOT NULL DEFAULT '',
  files jsonb NOT NULL DEFAULT '{}'::jsonb,
  original_files jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_required boolean NOT NULL DEFAULT false,
  sort_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dev_skills_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,80}$'),
  CONSTRAINT dev_skills_name_format CHECK (skill_name ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  CONSTRAINT dev_skills_title_length CHECK (char_length(btrim(title)) > 0 AND char_length(title) <= 200),
  CONSTRAINT dev_skills_description_length CHECK (char_length(btrim(description)) > 0 AND char_length(description) <= 4000),
  CONSTRAINT dev_skills_source_name_length CHECK (char_length(btrim(source_name)) > 0 AND char_length(source_name) <= 200),
  CONSTRAINT dev_skills_source_url_https CHECK (source_url ~ '^https://' AND char_length(source_url) <= 2000),
  CONSTRAINT dev_skills_owner_format CHECK (github_owner ~ '^[A-Za-z0-9_.-]+$' AND char_length(github_owner) <= 100),
  CONSTRAINT dev_skills_repo_format CHECK (github_repo ~ '^[A-Za-z0-9_.-]+$' AND char_length(github_repo) <= 100),
  CONSTRAINT dev_skills_path_length CHECK (char_length(github_path) <= 500),
  CONSTRAINT dev_skills_ref_length CHECK (char_length(btrim(github_ref)) > 0 AND char_length(github_ref) <= 200),
  CONSTRAINT dev_skills_sha_length CHECK (char_length(github_sha) <= 64),
  CONSTRAINT dev_skills_files_object CHECK (jsonb_typeof(files) = 'object'),
  CONSTRAINT dev_skills_original_files_object CHECK (jsonb_typeof(original_files) = 'object'),
  CONSTRAINT dev_skills_source_unique UNIQUE (github_owner, github_repo, github_path)
);

CREATE INDEX dev_skills_sort_idx ON public.dev_skills (sort_index, slug);

COMMENT ON TABLE public.dev_skills IS
  'GitHub Agent Skills shown at #system-dev/dev-rules. Files are Traditional Chinese install packs. Do not store logins or keys.';

CREATE OR REPLACE FUNCTION public.dev_skills_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.dev_skills_touch_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dev_skills_touch_updated_at() TO authenticated, service_role;

DROP TRIGGER IF EXISTS dev_skills_touch_updated_at ON public.dev_skills;
CREATE TRIGGER dev_skills_touch_updated_at
BEFORE UPDATE ON public.dev_skills
FOR EACH ROW
EXECUTE FUNCTION public.dev_skills_touch_updated_at();

ALTER TABLE public.dev_skills ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.dev_skills FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.dev_skills TO authenticated;
GRANT ALL ON TABLE public.dev_skills TO service_role;

DROP POLICY IF EXISTS "Allow select on dev_skills" ON public.dev_skills;
CREATE POLICY "Allow select on dev_skills"
  ON public.dev_skills FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on dev_skills" ON public.dev_skills;
CREATE POLICY "Allow insert on dev_skills"
  ON public.dev_skills FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on dev_skills" ON public.dev_skills;
CREATE POLICY "Allow update on dev_skills"
  ON public.dev_skills FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on dev_skills" ON public.dev_skills;
CREATE POLICY "Allow delete on dev_skills"
  ON public.dev_skills FOR DELETE TO authenticated USING (true);
