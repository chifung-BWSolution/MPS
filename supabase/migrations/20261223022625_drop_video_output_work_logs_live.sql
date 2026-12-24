-- App hours live on video_output.production_progress. The Sept 17 drop never
-- reached production, so this leftover table is still sitting unused.
-- reattribute_staff_owned_rows still pointed at this table and at the
-- already-dropped pending report queue.

CREATE OR REPLACE FUNCTION public.reattribute_staff_owned_rows(src uuid, dst uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF src IS NULL OR dst IS NULL OR src = dst THEN
    RETURN;
  END IF;

  UPDATE public.day_reports d
  SET staff_id = dst
  WHERE d.staff_id = src
    AND NOT EXISTS (
      SELECT 1
      FROM public.day_reports x
      WHERE x.staff_id = dst
        AND x.report_date = d.report_date
    );

  UPDATE public.day_report_entries e
  SET staff_id = dst
  WHERE e.staff_id = src
    AND EXISTS (
      SELECT 1
      FROM public.day_reports d
      WHERE d.id = e.day_report_id
        AND d.staff_id = dst
    );

  UPDATE public.day_reports
  SET reviewer_id = dst
  WHERE reviewer_id = src;
END;
$$;

DROP TABLE IF EXISTS public.video_output_work_logs CASCADE;

NOTIFY pgrst, 'reload schema';
