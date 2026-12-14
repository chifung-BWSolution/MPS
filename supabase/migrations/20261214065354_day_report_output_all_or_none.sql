-- 成果類型, 成果數量, and 成果狀態 must be stored together or all left empty.
-- 成果證明 files stay optional on their own.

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
  '成果 JSON: type, quantity, and status are all set or all empty. files [{name,url,path,mime}] are optional.';

NOTIFY pgrst, 'reload schema';
