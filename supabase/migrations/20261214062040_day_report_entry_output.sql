-- Replace unused outcome_type / outcome_url / outcome_images with one JSON output.
-- Shape: { "type": text|null, "quantity": int|null, "status": text|null, "files": [{name,url,path,mime}] }

ALTER TABLE public.day_report_entries
  ADD COLUMN IF NOT EXISTS output jsonb;

ALTER TABLE public.day_report_entries
  DROP COLUMN IF EXISTS outcome_type,
  DROP COLUMN IF EXISTS outcome_url,
  DROP COLUMN IF EXISTS outcome_images;

COMMENT ON COLUMN public.day_report_entries.output IS
  '成果 JSON: type (設計/圖片/文案/影片/簡報/文件/報價/網頁/其他), quantity (integer), status (未完成初稿/已完成初稿/最終稿), files [{name,url,path,mime}].';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'day_report_entries_output_check'
      AND conrelid = 'public.day_report_entries'::regclass
  ) THEN
    ALTER TABLE public.day_report_entries
      ADD CONSTRAINT day_report_entries_output_check
      CHECK (
        output IS NULL
        OR (
          jsonb_typeof(output) = 'object'
          AND (
            output->>'type' IS NULL
            OR output->>'type' IN (
              '設計', '圖片', '文案', '影片', '簡報', '文件', '報價', '網頁', '其他'
            )
          )
          AND (
            output->'quantity' IS NULL
            OR jsonb_typeof(output->'quantity') = 'null'
            OR (
              jsonb_typeof(output->'quantity') = 'number'
              AND (output->>'quantity') ~ '^[0-9]+$'
            )
          )
          AND (
            output->>'status' IS NULL
            OR output->>'status' IN ('未完成初稿', '已完成初稿', '最終稿')
          )
          AND (
            output->'files' IS NULL
            OR jsonb_typeof(output->'files') = 'null'
            OR jsonb_typeof(output->'files') = 'array'
          )
        )
      );
  END IF;
END $$;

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
    output, growth_experience,
    is_ai_assisted, ai_tools, ai_tools_v2, sort_order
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
    rec.growth_experience,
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
    growth_experience text,
    is_ai_assisted boolean,
    ai_tools jsonb,
    ai_tools_v2 jsonb,
    sort_order integer
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.replace_day_report_entries(uuid, uuid, jsonb)
  TO anon, authenticated, service_role;

-- Proof files: screenshots, PDF, and Word. Bucket stays public; policies already allow upload.
UPDATE storage.buckets
SET
  file_size_limit = 20971520,
  allowed_mime_types = ARRAY[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/avif',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
WHERE id = 'day-report-images';

NOTIFY pgrst, 'reload schema';
