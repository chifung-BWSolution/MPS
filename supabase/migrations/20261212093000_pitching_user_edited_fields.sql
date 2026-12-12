-- Pitching 人工鎖定標記（Phase 3）。
--
-- 記錄哪些欄位經 PM 手動編輯過；AI Smart Fill 再次套用時預設跳過這些欄位。
-- 存欄位名的字串陣列，NULL 代表從未被人工修改。
--
-- 前置備份：backups/pitching-inline-edit-20261212-173311/

ALTER TABLE public.quotation_client_project
  ADD COLUMN IF NOT EXISTS user_edited_fields jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quotation_client_project_user_edited_fields_array'
      AND conrelid = 'public.quotation_client_project'::regclass
  ) THEN
    ALTER TABLE public.quotation_client_project
      ADD CONSTRAINT quotation_client_project_user_edited_fields_array
      CHECK (user_edited_fields IS NULL OR jsonb_typeof(user_edited_fields) = 'array');
  END IF;
END
$$;

COMMENT ON COLUMN public.quotation_client_project.user_edited_fields IS
  '人工編輯過的欄位名陣列（例：["handover_date","display_name"]）；AI 自動填表預設跳過這些欄位。NULL = 無人工編輯。';

-- Rollback（需另行批准；回滾會丟失人工鎖定記錄）：
--   ALTER TABLE public.quotation_client_project
--     DROP CONSTRAINT IF EXISTS quotation_client_project_user_edited_fields_array,
--     DROP COLUMN IF EXISTS user_edited_fields;
