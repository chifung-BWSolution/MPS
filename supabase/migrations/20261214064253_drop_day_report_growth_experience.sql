-- Drop unused 成長經驗 notes. The submit form no longer collects this column.

ALTER TABLE public.day_report_entries
  DROP COLUMN IF EXISTS growth_experience;

CREATE OR REPLACE FUNCTION public.replace_day_report_entries(
  p_report_id uuid,
  p_staff_id uuid,
  p_entries jsonb
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_report_id IS NULL OR p_staff_id IS NULL THEN
    RAISE EXCEPTION 'replace_day_report_entries: report_id and staff_id are required';
  END IF;

  DELETE FROM public.day_report_entries
  WHERE day_report_id = p_report_id;

  IF p_entries IS NULL
     OR jsonb_typeof(p_entries) <> 'array'
     OR jsonb_array_length(p_entries) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.day_report_entries (
    day_report_id, staff_id, category, related_id, related_name, title, hours,
    output, is_ai_assisted, ai_tools, ai_tools_v2, sort_order
  )
  SELECT
    p_report_id,
    p_staff_id,
    rec.category,
    rec.related_id,
    rec.related_name,
    COALESCE(rec.title, ''),
    COALESCE(rec.hours, 0),
    rec.output,
    COALESCE(rec.is_ai_assisted, false),
    rec.ai_tools,
    rec.ai_tools_v2,
    COALESCE(rec.sort_order, 0)
  FROM jsonb_to_recordset(p_entries) AS rec(
    category text,
    related_id text,
    related_name text,
    title text,
    hours numeric,
    output jsonb,
    is_ai_assisted boolean,
    ai_tools jsonb,
    ai_tools_v2 jsonb,
    sort_order integer
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.replace_day_report_entries(uuid, uuid, jsonb)
  TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
