-- 開發項目驗收單 · 資料完整性加固
--
-- 背景：project_acceptances 的 RLS 原本沿用 quote_shares 的寬鬆政策（authenticated 可更新／刪除全部列），
-- 而共用 trigger quote_lock_issued_row 只鎖 payload 與硬刪除。已簽發驗收單的 project_id / status /
-- acceptance_no / version / show_amount 等關鍵欄位仍可被登入者直接改寫，繞過 Edge Function 狀態機。
--
-- 本 migration：
--   1. 新增 project_acceptances_guard_issued()：非 draft 禁止修改內容與身份欄位，只允許狀態流轉欄位
--      （status / declined_reason / updated_at）由 service_role（Edge Function）更新。
--   2. RLS 收緊：authenticated 只可 INSERT draft（version = 1、無 supersedes_id）、只可 UPDATE／DELETE draft。
--      Edge Function 使用 service_role，不受 RLS 限制，狀態流轉與新版本建立照常。
--
-- 回滾（需另行批准）：
--   DROP TRIGGER IF EXISTS project_acceptances_lock_issued ON public.project_acceptances;
--   CREATE TRIGGER project_acceptances_lock_issued BEFORE UPDATE OR DELETE ON public.project_acceptances
--     FOR EACH ROW EXECUTE FUNCTION public.quote_lock_issued_row();
--   DROP FUNCTION IF EXISTS public.project_acceptances_guard_issued();
--   -- 並把 RLS policy 還原為 20261225100000 的寬鬆版本。

CREATE OR REPLACE FUNCTION public.project_acceptances_guard_issued()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'issued acceptance cannot be deleted';
    END IF;
    RETURN OLD;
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

DROP POLICY IF EXISTS "Allow insert on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow insert on project_acceptances"
  ON public.project_acceptances FOR INSERT TO authenticated
  WITH CHECK (status = 'draft' AND version = 1 AND supersedes_id IS NULL);

DROP POLICY IF EXISTS "Allow update on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow update on project_acceptances"
  ON public.project_acceptances FOR UPDATE TO authenticated
  USING (status = 'draft')
  WITH CHECK (status = 'draft');

DROP POLICY IF EXISTS "Allow delete on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow delete on project_acceptances"
  ON public.project_acceptances FOR DELETE TO authenticated
  USING (status = 'draft');
