-- 成果類型 options for the day-report dialog.
-- Saved reports keep the label in day_report_entries.output->>'type'.
-- Renaming a row rewrites that label so older reports stay on the new name.
-- anon is included because the dev-bypass login has no Supabase session
-- (same reason as day_report_type).

CREATE TABLE IF NOT EXISTS public.day_report_output_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT day_report_output_type_label_key UNIQUE (label),
  CONSTRAINT day_report_output_type_label_check CHECK (
    char_length(label) BETWEEN 1 AND 40
    AND label = btrim(label)
    AND label !~ '[[:cntrl:]]'
  )
);

COMMENT ON TABLE public.day_report_output_type IS
  'Selectable 成果類型 labels for day-report output.';

COMMENT ON COLUMN public.day_report_output_type.label IS
  'Name stored in day_report_entries.output.type and shown in the dialog.';

INSERT INTO public.day_report_output_type (label, sort_order, is_active)
VALUES
  ('設計', 0, true),
  ('圖片', 1, true),
  ('文案', 2, true),
  ('影片', 3, true),
  ('簡報', 4, true),
  ('文件', 5, true),
  ('報價', 6, true),
  ('網頁', 7, true),
  ('其他', 8, true)
ON CONFLICT (label) DO NOTHING;

INSERT INTO public.day_report_output_type (label, sort_order, is_active)
SELECT existing.label, 100 + row_number() OVER (ORDER BY existing.label), true
FROM (
  SELECT DISTINCT btrim(output->>'type') AS label
  FROM public.day_report_entries
  WHERE btrim(COALESCE(output->>'type', '')) <> ''
    AND char_length(btrim(output->>'type')) BETWEEN 1 AND 40
    AND btrim(output->>'type') !~ '[[:cntrl:]]'
) existing
ON CONFLICT (label) DO NOTHING;

ALTER TABLE public.day_report_entries
  DROP CONSTRAINT IF EXISTS day_report_entries_output_check;

ALTER TABLE public.day_report_entries
  ADD CONSTRAINT day_report_entries_output_check
  CHECK (
    output IS NULL
    OR (
      jsonb_typeof(output) = 'object'
      AND (
        output->>'type' IS NULL
        OR (
          char_length(btrim(output->>'type')) BETWEEN 1 AND 40
          AND output->>'type' = btrim(output->>'type')
          AND output->>'type' !~ '[[:cntrl:]]'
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
      AND (
        (
          COALESCE(output->>'type', '') = ''
          AND (
            output->'quantity' IS NULL
            OR jsonb_typeof(output->'quantity') = 'null'
          )
          AND COALESCE(output->>'status', '') = ''
        )
        OR (
          COALESCE(output->>'type', '') <> ''
          AND jsonb_typeof(output->'quantity') = 'number'
          AND COALESCE(output->>'status', '') <> ''
        )
      )
    )
  );

COMMENT ON COLUMN public.day_report_entries.output IS
  '成果 JSON: type (day_report_output_type.label), quantity, and status are all set or all empty. files [{name,url,path,mime}] are optional.';

CREATE INDEX IF NOT EXISTS day_report_entries_output_type_idx
  ON public.day_report_entries ((output->>'type'))
  WHERE output->>'type' IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_day_report_output_type()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  output_type text;
BEGIN
  IF NEW.output IS NULL OR jsonb_typeof(NEW.output) <> 'object' THEN
    RETURN NEW;
  END IF;

  output_type := btrim(COALESCE(NEW.output->>'type', ''));
  IF output_type = '' THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.day_report_output_type
    WHERE label = output_type
  ) THEN
    RAISE EXCEPTION '成果類型不在設定清單中';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_day_report_output_type ON public.day_report_entries;
CREATE TRIGGER trg_enforce_day_report_output_type
  BEFORE INSERT OR UPDATE OF output ON public.day_report_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_day_report_output_type();

CREATE OR REPLACE FUNCTION public.prevent_delete_used_day_report_output_type()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.day_report_entries
    WHERE output->>'type' = OLD.label
  ) THEN
    RAISE EXCEPTION '仍有匯報使用此類型，無法刪除';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delete_used_day_report_output_type ON public.day_report_output_type;
CREATE TRIGGER trg_prevent_delete_used_day_report_output_type
  BEFORE DELETE ON public.day_report_output_type
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_used_day_report_output_type();

CREATE OR REPLACE FUNCTION public.rename_day_report_output_type(p_id uuid, p_label text)
RETURNS void
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  old_label text;
  new_label text;
BEGIN
  new_label := btrim(p_label);
  IF new_label IS NULL
     OR char_length(new_label) < 1
     OR char_length(new_label) > 40
     OR new_label ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION '請輸入 1 至 40 字的名稱';
  END IF;

  SELECT label INTO old_label
  FROM public.day_report_output_type
  WHERE id = p_id
  FOR UPDATE;

  IF old_label IS NULL THEN
    RAISE EXCEPTION '找不到此成果類型';
  END IF;

  IF old_label = new_label THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.day_report_output_type
    WHERE label = new_label
      AND id <> p_id
  ) THEN
    RAISE EXCEPTION '已有相同的成果類型';
  END IF;

  UPDATE public.day_report_output_type
  SET label = new_label,
      updated_at = now()
  WHERE id = p_id;

  UPDATE public.day_report_entries
  SET output = jsonb_set(output, '{type}', to_jsonb(new_label), false)
  WHERE output->>'type' = old_label;
END;
$$;

REVOKE ALL ON FUNCTION public.rename_day_report_output_type(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rename_day_report_output_type(uuid, text) TO anon, authenticated;

COMMENT ON FUNCTION public.rename_day_report_output_type(uuid, text) IS
  'Rename a 成果類型 and rewrite that label on existing day-report output.';

ALTER TABLE public.day_report_output_type ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on day_report_output_type" ON public.day_report_output_type;
CREATE POLICY "Allow select on day_report_output_type"
  ON public.day_report_output_type FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert on day_report_output_type" ON public.day_report_output_type;
CREATE POLICY "Allow insert on day_report_output_type"
  ON public.day_report_output_type FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on day_report_output_type" ON public.day_report_output_type;
CREATE POLICY "Allow update on day_report_output_type"
  ON public.day_report_output_type FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on day_report_output_type" ON public.day_report_output_type;
CREATE POLICY "Allow delete on day_report_output_type"
  ON public.day_report_output_type FOR DELETE
  TO anon, authenticated
  USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.day_report_output_type TO anon, authenticated;
GRANT ALL ON public.day_report_output_type TO service_role;

NOTIFY pgrst, 'reload schema';
