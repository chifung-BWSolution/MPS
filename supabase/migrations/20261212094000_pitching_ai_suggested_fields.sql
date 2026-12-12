-- Pitching AI 建議欄位標記（Phase 3）。
--
-- 與 user_edited_fields 配合形成三態：
--   ai_suggested_fields 有、user_edited_fields 沒有 → AI 建議（淡藍底）
--   user_edited_fields 有 → 已確認（白底）
--   兩者都沒有但值缺失 → 待確認（琥珀虛線）
--
-- 前置備份：backups/pitching-inline-edit-20261212-173311/

ALTER TABLE public.quotation_client_project
  ADD COLUMN IF NOT EXISTS ai_suggested_fields jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quotation_client_project_ai_suggested_fields_array'
      AND conrelid = 'public.quotation_client_project'::regclass
  ) THEN
    ALTER TABLE public.quotation_client_project
      ADD CONSTRAINT quotation_client_project_ai_suggested_fields_array
      CHECK (ai_suggested_fields IS NULL OR jsonb_typeof(ai_suggested_fields) = 'array');
  END IF;
END
$$;

COMMENT ON COLUMN public.quotation_client_project.ai_suggested_fields IS
  'AI 自動填入但尚未人工確認的欄位名陣列；人工確認後移出並記入 user_edited_fields。NULL = 無 AI 建議。';

-- Rollback（需另行批准）：
--   ALTER TABLE public.quotation_client_project
--     DROP CONSTRAINT IF EXISTS quotation_client_project_ai_suggested_fields_array,
--     DROP COLUMN IF EXISTS ai_suggested_fields;
