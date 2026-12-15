-- 提交匯報：每項任務的項目進度程度與工作迫切性。
-- 既有列保持空白。新提交由畫面要求兩項都要選。
-- urgency_multiplier 由 work_urgency 產生，供之後的工作量負載報告使用：
-- 不相關、正常排期 = 1；少急 = 2；好急 = 2.5；特急 = 3。

ALTER TABLE public.day_report_entries
  ADD COLUMN IF NOT EXISTS progress_level smallint,
  ADD COLUMN IF NOT EXISTS work_urgency text;

ALTER TABLE public.day_report_entries
  ADD COLUMN IF NOT EXISTS urgency_multiplier numeric(3,1)
  GENERATED ALWAYS AS (
    (
      CASE work_urgency
        WHEN 'unrelated' THEN 1
        WHEN 'scheduled' THEN 1
        WHEN 'slight' THEN 2
        WHEN 'urgent' THEN 2.5
        WHEN 'critical' THEN 3
        ELSE NULL
      END
    )::numeric(3,1)
  ) STORED;

COMMENT ON COLUMN public.day_report_entries.progress_level IS
  '項目進度程度。1 有明顯阻滯、2 有問題,有機會解決、3 一般，按計劃進行、4 大致順利、5 非常順利。';

COMMENT ON COLUMN public.day_report_entries.work_urgency IS
  '工作迫切性。unrelated 不相關、scheduled 正常排期、slight 少急、urgent 好急、critical 特急。';

COMMENT ON COLUMN public.day_report_entries.urgency_multiplier IS
  '工作迫切性對應的工作量乘數。不相關與正常排期為 1，少急 2，好急 2.5，特急 3。報告以工時乘此值檢視負載。';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'day_report_entries_progress_level_check'
      AND conrelid = 'public.day_report_entries'::regclass
  ) THEN
    ALTER TABLE public.day_report_entries
      ADD CONSTRAINT day_report_entries_progress_level_check
      CHECK (progress_level IS NULL OR progress_level BETWEEN 1 AND 5);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'day_report_entries_work_urgency_check'
      AND conrelid = 'public.day_report_entries'::regclass
  ) THEN
    ALTER TABLE public.day_report_entries
      ADD CONSTRAINT day_report_entries_work_urgency_check
      CHECK (
        work_urgency IS NULL
        OR work_urgency IN ('unrelated', 'scheduled', 'slight', 'urgent', 'critical')
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'day_report_entries_progress_urgency_pair_check'
      AND conrelid = 'public.day_report_entries'::regclass
  ) THEN
    ALTER TABLE public.day_report_entries
      ADD CONSTRAINT day_report_entries_progress_urgency_pair_check
      CHECK ((progress_level IS NULL) = (work_urgency IS NULL));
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
    output, is_ai_assisted, ai_tools, ai_tools_v2, sort_order,
    progress_level, work_urgency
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
    COALESCE(rec.sort_order, 0),
    rec.progress_level,
    rec.work_urgency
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
    sort_order integer,
    progress_level smallint,
    work_urgency text
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.replace_day_report_entries(uuid, uuid, jsonb)
  TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
