-- Colleagues set the public path prefix. The system appends a 4-character code.

ALTER TABLE public.inquiry_form_links
  ADD COLUMN IF NOT EXISTS slug_prefix text,
  ADD COLUMN IF NOT EXISTS slug_code text,
  ADD COLUMN IF NOT EXISTS slug text;

CREATE OR REPLACE FUNCTION public.inquiry_form_links_set_slug()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.slug := NEW.slug_prefix || NEW.slug_code;
  NEW.url := '/inquiry/' || NEW.slug;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inquiry_form_links_set_slug ON public.inquiry_form_links;
CREATE TRIGGER inquiry_form_links_set_slug
  BEFORE INSERT OR UPDATE OF slug_prefix, slug_code
  ON public.inquiry_form_links
  FOR EACH ROW
  EXECUTE FUNCTION public.inquiry_form_links_set_slug();

UPDATE public.inquiry_form_links
SET slug_prefix = 'link-',
    slug_code = substr(md5(id::text), 1, 4)
WHERE slug_code IS NULL;

UPDATE public.inquiry_form_links
SET slug_prefix = 'wine-b2b_event-',
    slug_code = 'm8k2'
WHERE id = '00000000-0000-4000-8000-00000000f045';

ALTER TABLE public.inquiry_form_links
  ALTER COLUMN slug_prefix SET NOT NULL,
  ALTER COLUMN slug_code SET NOT NULL,
  ALTER COLUMN slug SET NOT NULL;

ALTER TABLE public.inquiry_form_links
  DROP CONSTRAINT IF EXISTS inquiry_form_links_slug_prefix_format,
  DROP CONSTRAINT IF EXISTS inquiry_form_links_slug_code_format;

ALTER TABLE public.inquiry_form_links
  ADD CONSTRAINT inquiry_form_links_slug_prefix_format
    CHECK (slug_prefix ~ '^[a-z0-9][a-z0-9_-]{0,60}$'),
  ADD CONSTRAINT inquiry_form_links_slug_code_format
    CHECK (slug_code ~ '^[a-z0-9]{4}$');

CREATE UNIQUE INDEX IF NOT EXISTS inquiry_form_links_slug_key
  ON public.inquiry_form_links (slug);

DROP FUNCTION IF EXISTS public.get_inquiry_link_public(uuid);

CREATE FUNCTION public.get_inquiry_link_public(p_link_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  link public.inquiry_form_links%ROWTYPE;
  form public.inquiry_forms%ROWTYPE;
  site_name text;
  fields jsonb;
  entry_count bigint;
  availability text := 'available';
  link_key text := btrim(p_link_id);
BEGIN
  IF link_key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO link FROM public.inquiry_form_links WHERE id = link_key::uuid;
  ELSE
    SELECT * INTO link FROM public.inquiry_form_links WHERE slug = lower(link_key);
  END IF;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO form FROM public.inquiry_forms WHERE id = link.form_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*) INTO entry_count
  FROM public.inquiry_form_submissions
  WHERE form_id = form.id;

  IF NOT form.published THEN
    availability := 'not_published';
  ELSIF form.opens_at IS NOT NULL AND now() < form.opens_at THEN
    availability := 'not_open';
  ELSIF form.closes_at IS NOT NULL AND now() >= form.closes_at THEN
    availability := 'closed';
  ELSIF form.max_entries IS NOT NULL AND entry_count >= form.max_entries THEN
    availability := 'full';
  END IF;

  SELECT website_name INTO site_name
  FROM public.webandsystem_list
  WHERE id = link.website_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', f.id,
    'label', f.label,
    'fieldType', f.field_type,
    'required', f.required,
    'placeholder', f.placeholder,
    'options', to_jsonb(f.options),
    'fileMaxCount', f.file_max_count,
    'fileMaxSizeMb', f.file_max_size_mb,
    'fileAccept', to_jsonb(f.file_accept)
  ) ORDER BY f.sort_order, f.created_at), '[]'::jsonb)
  INTO fields
  FROM public.inquiry_form_fields f
  WHERE f.form_id = form.id;

  RETURN jsonb_build_object(
    'linkId', link.id,
    'formName', form.name,
    'description', form.description,
    'websiteName', COALESCE(site_name, ''),
    'languageCode', form.language_code,
    'submitButtonText', form.submit_button_text,
    'labelAlignment', form.label_alignment,
    'submitAlignment', form.submit_alignment,
    'confirmationType', form.confirmation_type,
    'confirmationMessage', form.confirmation_message,
    'redirectUrl', form.redirect_url,
    'availability', availability,
    'fields', fields
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_inquiry_link_public(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_inquiry_link_public(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
