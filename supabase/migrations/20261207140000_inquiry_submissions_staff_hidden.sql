-- Form settings stays open to every signed-in colleague, but inquiry answers
-- do not. The 查詢統計 totals function still reads the table as its owner.

ALTER FUNCTION public.inquiry_website_period_stats(date, date) SECURITY DEFINER;

REVOKE SELECT ON TABLE public.inquiry_form_submissions FROM authenticated;

DROP POLICY IF EXISTS "Allow select on inquiry_form_submissions" ON public.inquiry_form_submissions;

DROP POLICY IF EXISTS "Authenticated read inquiry form files" ON storage.objects;
