-- The live form settings page still loads inquiry_form_submissions and treats
-- a read error as a failed page. Put select back until that page stops asking.
-- The replacement page does not read answers. Lock the table again in the
-- same release that ships it.

GRANT SELECT ON TABLE public.inquiry_form_submissions TO authenticated;

DROP POLICY IF EXISTS "Allow select on inquiry_form_submissions" ON public.inquiry_form_submissions;
CREATE POLICY "Allow select on inquiry_form_submissions"
  ON public.inquiry_form_submissions FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Authenticated read inquiry form files" ON storage.objects;
CREATE POLICY "Authenticated read inquiry form files"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'inquiry-form-files');
