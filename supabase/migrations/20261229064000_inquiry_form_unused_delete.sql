-- Colleagues can copy a form in the app. They can delete a whole form only
-- when it has never received a submission. Replies stay protected.

ALTER TABLE public.inquiry_form_submissions
  DROP CONSTRAINT IF EXISTS inquiry_form_submissions_form_id_fkey,
  DROP CONSTRAINT IF EXISTS inquiry_form_submissions_link_id_fkey;

ALTER TABLE public.inquiry_form_submissions
  ADD CONSTRAINT inquiry_form_submissions_form_id_fkey
    FOREIGN KEY (form_id) REFERENCES public.inquiry_forms (id) ON DELETE RESTRICT,
  ADD CONSTRAINT inquiry_form_submissions_link_id_fkey
    FOREIGN KEY (link_id) REFERENCES public.inquiry_form_links (id) ON DELETE RESTRICT;

REVOKE DELETE ON TABLE public.inquiry_forms FROM PUBLIC, anon, authenticated;
DROP POLICY IF EXISTS "Allow delete on inquiry_forms" ON public.inquiry_forms;

CREATE OR REPLACE FUNCTION public.inquiry_form_ids_with_submissions()
RETURNS TABLE (form_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION '需要登入';
  END IF;

  RETURN QUERY
  SELECT DISTINCT s.form_id
  FROM public.inquiry_form_submissions AS s;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_unused_inquiry_form(p_form_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION '需要登入';
  END IF;

  IF p_form_id IS NULL THEN
    RAISE EXCEPTION '找不到這張表格';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.inquiry_forms AS f
    WHERE f.id = p_form_id
  ) THEN
    RAISE EXCEPTION '找不到這張表格';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.inquiry_form_submissions AS s
    WHERE s.form_id = p_form_id
  ) THEN
    RAISE EXCEPTION '這張表格已有回覆，不可以刪除';
  END IF;

  DELETE FROM public.inquiry_forms AS f
  WHERE f.id = p_form_id;
END;
$$;

REVOKE ALL ON FUNCTION public.inquiry_form_ids_with_submissions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_unused_inquiry_form(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inquiry_form_ids_with_submissions() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_unused_inquiry_form(uuid) TO authenticated, service_role;
