-- 開發項目（Project）驗收單 v2.0 · 上傳線下簽回件綁定
--
-- 增量設計：
--   * project_acceptances 新增 signed_upload_doc_id（引用 quotation_docs.id，刪除文件時 SET NULL）
--     與 signed_method（online / offline_upload，預設 online）。
--   * 一般 authenticated 不可寫入簽回件綁定欄位；非 draft 仍鎖定所有內容與身份欄位。
--   * 只有 service_role（quote-public Edge Function 的 staff_attach_signed_upload）可在
--     推進為 completed 的同時寫入 signed_upload_doc_id 與 signed_method = 'offline_upload'。
--   * 不變更 quotation_client_project.status、不寫入 web_quotes、不改 Pitching 財務。
--
-- 部署前請先備份；回滾 SQL 見檔尾（需另行批准）。

ALTER TABLE public.project_acceptances
  ADD COLUMN IF NOT EXISTS signed_upload_doc_id uuid
    REFERENCES public.quotation_docs (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS signed_method text NOT NULL DEFAULT 'online'
    CHECK (signed_method IN ('online', 'offline_upload'));

COMMENT ON COLUMN public.project_acceptances.signed_upload_doc_id IS
  '線下簽回件檔案（quotation_docs.id）；由 staff_attach_signed_upload 以 service_role 綁定。';
COMMENT ON COLUMN public.project_acceptances.signed_method IS
  '簽署方式：online＝線上簽署；offline_upload＝上傳客戶線下簽回件。';

CREATE INDEX IF NOT EXISTS project_acceptances_signed_upload_doc_id_idx
  ON public.project_acceptances (signed_upload_doc_id);

-- 更新簽署單狀態守衛：
-- 1. 非 draft 仍禁止任何內容／身份欄位變動（含 source_quote_no 與 delivery_date）。
-- 2. signed_upload_doc_id / signed_method 只允許 service_role 在合法綁定流程中寫入。
CREATE OR REPLACE FUNCTION public.project_acceptances_guard_issued()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  is_service_role boolean :=
    coalesce(current_setting('role', true), '') = 'service_role'
    OR coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role';
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'issued acceptance cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE'
     AND (
       NEW.signed_upload_doc_id IS DISTINCT FROM OLD.signed_upload_doc_id
       OR NEW.signed_method IS DISTINCT FROM OLD.signed_method
     )
  THEN
    IF NOT is_service_role THEN
      RAISE EXCEPTION 'acceptance signed upload binding is service_role only';
    END IF;
    IF NEW.status IS DISTINCT FROM 'completed'
       OR NEW.signed_method IS DISTINCT FROM 'offline_upload'
       OR NEW.signed_upload_doc_id IS NULL
    THEN
      RAISE EXCEPTION 'invalid acceptance signed upload binding transition';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'draft' THEN
    IF NEW.payload IS DISTINCT FROM OLD.payload
       OR NEW.project_id IS DISTINCT FROM OLD.project_id
       OR NEW.acceptance_no IS DISTINCT FROM OLD.acceptance_no
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.source_quote_id IS DISTINCT FROM OLD.source_quote_id
       OR NEW.source_quote_no IS DISTINCT FROM OLD.source_quote_no
       OR NEW.client IS DISTINCT FROM OLD.client
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.delivery_date IS DISTINCT FROM OLD.delivery_date
       OR NEW.show_amount IS DISTINCT FROM OLD.show_amount
       OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'issued acceptance content is read-only';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS project_acceptances_lock_issued ON public.project_acceptances;
CREATE TRIGGER project_acceptances_lock_issued
BEFORE UPDATE OR DELETE ON public.project_acceptances
FOR EACH ROW EXECUTE FUNCTION public.project_acceptances_guard_issued();

-- authenticated 只能在 draft 狀態建立／修改一般內容，簽回件綁定欄位固定為預設值。
DROP POLICY IF EXISTS "Allow insert on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow insert on project_acceptances"
  ON public.project_acceptances FOR INSERT TO authenticated
  WITH CHECK (
    status = 'draft'
    AND version = 1
    AND supersedes_id IS NULL
    AND signed_method = 'online'
    AND signed_upload_doc_id IS NULL
  );

DROP POLICY IF EXISTS "Allow update on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow update on project_acceptances"
  ON public.project_acceptances FOR UPDATE TO authenticated
  USING (status = 'draft' AND signed_method = 'online' AND signed_upload_doc_id IS NULL)
  WITH CHECK (status = 'draft' AND signed_method = 'online' AND signed_upload_doc_id IS NULL);

DROP POLICY IF EXISTS "Allow delete on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow delete on project_acceptances"
  ON public.project_acceptances FOR DELETE TO authenticated
  USING (status = 'draft' AND signed_method = 'online' AND signed_upload_doc_id IS NULL);

-- ---------------------------------------------------------------------------
-- 回滾 SQL（完整；需另行批准後才可執行）：
--
-- BEGIN;
-- DROP INDEX IF EXISTS public.project_acceptances_signed_upload_doc_id_idx;
--
-- ALTER TABLE public.project_acceptances
--   DROP COLUMN IF EXISTS signed_upload_doc_id,
--   DROP COLUMN IF EXISTS signed_method;
--
-- CREATE OR REPLACE FUNCTION public.project_acceptances_guard_issued()
-- RETURNS trigger
-- LANGUAGE plpgsql
-- SET search_path = public
-- AS $$
-- BEGIN
--   IF TG_OP = 'DELETE' THEN
--     IF OLD.status IS DISTINCT FROM 'draft' THEN
--       RAISE EXCEPTION 'issued acceptance cannot be deleted';
--     END IF;
--     RETURN OLD;
--   END IF;
--   IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'draft' THEN
--     IF NEW.payload IS DISTINCT FROM OLD.payload
--        OR NEW.project_id IS DISTINCT FROM OLD.project_id
--        OR NEW.acceptance_no IS DISTINCT FROM OLD.acceptance_no
--        OR NEW.version IS DISTINCT FROM OLD.version
--        OR NEW.source_quote_id IS DISTINCT FROM OLD.source_quote_id
--        OR NEW.source_quote_no IS DISTINCT FROM OLD.source_quote_no
--        OR NEW.client IS DISTINCT FROM OLD.client
--        OR NEW.title IS DISTINCT FROM OLD.title
--        OR NEW.delivery_date IS DISTINCT FROM OLD.delivery_date
--        OR NEW.show_amount IS DISTINCT FROM OLD.show_amount
--        OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
--        OR NEW.created_at IS DISTINCT FROM OLD.created_at
--     THEN
--       RAISE EXCEPTION 'issued acceptance content is read-only';
--     END IF;
--   END IF;
--   RETURN NEW;
-- END;
-- $$;
--
-- DROP POLICY IF EXISTS "Allow insert on project_acceptances" ON public.project_acceptances;
-- CREATE POLICY "Allow insert on project_acceptances"
--   ON public.project_acceptances FOR INSERT TO authenticated
--   WITH CHECK (status = 'draft' AND version = 1 AND supersedes_id IS NULL);
--
-- DROP POLICY IF EXISTS "Allow update on project_acceptances" ON public.project_acceptances;
-- CREATE POLICY "Allow update on project_acceptances"
--   ON public.project_acceptances FOR UPDATE TO authenticated
--   USING (status = 'draft') WITH CHECK (status = 'draft');
--
-- DROP POLICY IF EXISTS "Allow delete on project_acceptances" ON public.project_acceptances;
-- CREATE POLICY "Allow delete on project_acceptances"
--   ON public.project_acceptances FOR DELETE TO authenticated
--   USING (status = 'draft');
-- COMMIT;
-- ---------------------------------------------------------------------------
