-- 開發項目（Project）驗收單：獨立資料表 project_acceptances + 共用簽署附件支援 acceptance。
--
-- 設計邊界：
--   * 不寫入 web_quotes，不混入報價列表，不參與 Pitching 財務彙總。
--   * 簽署附件（quote_shares / quote_versions / quote_signatures / quote_comments / quote_events）
--     沿用 (quote_kind, quote_id) 多態設計，只把 CHECK 擴充為 event / web / acceptance。
--   * quotation_doc_types 新增「驗收單」固定 UUID，與 src/lib/quotationDocs.ts 的
--     ACCEPTANCE_DOC_TYPE_ID 對齊。
--
-- 部署前請先備份；回滾語句在檔尾（需另行批准）。

-- ------------------------------------------------------------
-- 1. 驗收單主表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  acceptance_no text NOT NULL,
  project_id text NOT NULL REFERENCES public.quotation_client_project (id) ON DELETE RESTRICT,
  source_quote_id uuid REFERENCES public.web_quotes (id) ON DELETE SET NULL,
  source_quote_no text,
  client text,
  title text,
  delivery_date date,
  show_amount boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN (
      'draft', 'sent', 'declined', 'revision',
      'customer_signed', 'completed', 'voided', 'superseded'
    )),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  supersedes_id uuid REFERENCES public.project_acceptances (id) ON DELETE SET NULL,
  declined_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.project_acceptances IS
  '開發項目驗收單（Project Acceptance Form）。獨立於 web_quotes，簽署附件以 quote_kind = acceptance 關聯。';
COMMENT ON COLUMN public.project_acceptances.acceptance_no IS
  '驗收單編號，預設格式 ACC-YYMM-001；與 version 組合唯一。';
COMMENT ON COLUMN public.project_acceptances.project_id IS
  '強制關聯 quotation_client_project.id（僅 system-dev 的 confirmed / closed 專案使用）。';
COMMENT ON COLUMN public.project_acceptances.source_quote_id IS
  '同步來源 web_quotes.id；來源刪除時 SET NULL，來源編號仍保留在 source_quote_no 與 payload。';
COMMENT ON COLUMN public.project_acceptances.payload IS
  '完整驗收單表單（ProjectAcceptanceForm）：基本資料、交付明細、條款、驗收聲明與 showAmount。';
COMMENT ON COLUMN public.project_acceptances.show_amount IS
  '金額顯示開關；false 時客戶公開 DTO 完全不回傳單價與總額欄位。';
COMMENT ON COLUMN public.project_acceptances.status IS
  'draft/sent/declined/revision/customer_signed/completed/voided/superseded，與報價狀態機一致。';

CREATE UNIQUE INDEX IF NOT EXISTS project_acceptances_no_version_key
  ON public.project_acceptances (acceptance_no, version);
CREATE INDEX IF NOT EXISTS project_acceptances_project_id_idx
  ON public.project_acceptances (project_id);
CREATE INDEX IF NOT EXISTS project_acceptances_source_quote_id_idx
  ON public.project_acceptances (source_quote_id);
CREATE INDEX IF NOT EXISTS project_acceptances_project_updated_idx
  ON public.project_acceptances (project_id, updated_at DESC);

-- 已發出的驗收單不可改 payload、不可硬刪（與報價單同一條 trigger 函數）。
DROP TRIGGER IF EXISTS project_acceptances_lock_issued ON public.project_acceptances;
CREATE TRIGGER project_acceptances_lock_issued
BEFORE UPDATE OR DELETE ON public.project_acceptances
FOR EACH ROW EXECUTE FUNCTION public.quote_lock_issued_row();

DROP TRIGGER IF EXISTS project_acceptances_touch_updated_at ON public.project_acceptances;
CREATE TRIGGER project_acceptances_touch_updated_at
BEFORE UPDATE ON public.project_acceptances
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

-- RLS：登入者可讀寫（與 quote_shares 同一套政策）；匿名沒有權限。
ALTER TABLE public.project_acceptances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow select on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow select on project_acceptances"
  ON public.project_acceptances FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow insert on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow insert on project_acceptances"
  ON public.project_acceptances FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "Allow update on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow update on project_acceptances"
  ON public.project_acceptances FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Allow delete on project_acceptances" ON public.project_acceptances;
CREATE POLICY "Allow delete on project_acceptances"
  ON public.project_acceptances FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_acceptances TO authenticated;
GRANT ALL ON public.project_acceptances TO service_role;

-- ------------------------------------------------------------
-- 2. 簽署附件 quote_kind 約束擴充：event / web / acceptance
-- ------------------------------------------------------------
DO $$
DECLARE
  tbl text;
  con record;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'quote_shares', 'quote_versions', 'quote_signatures', 'quote_comments', 'quote_events'
  ]
  LOOP
    FOR con IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = format('public.%I', tbl)::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) LIKE '%quote_kind%'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', tbl, con.conname);
    END LOOP;
    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (quote_kind IN (''event'', ''web'', ''acceptance''))',
      tbl,
      tbl || '_quote_kind_check'
    );
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 3. 項目文件類型：驗收單（固定 UUID）
-- ------------------------------------------------------------
INSERT INTO public.quotation_doc_types (id, display, is_active)
VALUES ('b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d', '驗收單', true)
ON CONFLICT (display) DO UPDATE SET id = EXCLUDED.id, is_active = true;

-- ------------------------------------------------------------
-- 回滾（需另行批准；會失去所有驗收單與其簽署紀錄）：
--   DELETE FROM public.quotation_doc_types WHERE display = '驗收單';
--   DO $$ DECLARE tbl text; BEGIN
--     FOREACH tbl IN ARRAY ARRAY['quote_shares','quote_versions','quote_signatures','quote_comments','quote_events'] LOOP
--       EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', tbl, tbl || '_quote_kind_check');
--       EXECUTE format('ALTER TABLE public.%I ADD CHECK (quote_kind IN (''event'', ''web''))', tbl);
--     END LOOP;
--   END $$;
--   DROP TABLE IF EXISTS public.project_acceptances;
-- ------------------------------------------------------------
