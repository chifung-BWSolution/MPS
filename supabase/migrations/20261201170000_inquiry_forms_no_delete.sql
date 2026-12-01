-- Colleagues can stop a form. They cannot delete the form, its fields, links, or replies from the app.

DROP POLICY IF EXISTS "Allow delete on inquiry_forms" ON public.inquiry_forms;

REVOKE DELETE ON public.inquiry_forms FROM authenticated;
REVOKE DELETE ON public.inquiry_forms FROM anon;
