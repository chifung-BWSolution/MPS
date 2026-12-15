-- 報價單強制關聯客戶項目（quotation_client_project）
--
-- 背景：event_quotes / web_quotes 的 project_id 允許 NULL，且外鍵是 ON DELETE SET NULL，
-- 造成未關聯報價單（孤兒單）可被建立，刪除專案也會把報價單靜默變成孤兒。
--
-- 策略：
--   1. 既有歷史 NULL 報價單保留，方便在介面上逐一「補綁項目」。
--      以 CHECK ... NOT VALID 立刻阻擋所有新 INSERT 與 UPDATE，但不驗證舊資料。
--   2. 外鍵改為 ON DELETE RESTRICT：專案底下還有報價單時不可刪除專案。
--
-- 回滾：
--   ALTER TABLE public.event_quotes DROP CONSTRAINT IF EXISTS event_quotes_project_id_required;
--   ALTER TABLE public.web_quotes DROP CONSTRAINT IF EXISTS web_quotes_project_id_required;
--   ALTER TABLE public.event_quotes DROP CONSTRAINT IF EXISTS event_quotes_project_id_fkey;
--   ALTER TABLE public.event_quotes ADD CONSTRAINT event_quotes_project_id_fkey
--     FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE SET NULL;
--   ALTER TABLE public.web_quotes DROP CONSTRAINT IF EXISTS web_quotes_project_id_fkey;
--   ALTER TABLE public.web_quotes ADD CONSTRAINT web_quotes_project_id_fkey
--     FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'event_quotes_project_id_required'
      AND conrelid = 'public.event_quotes'::regclass
  ) THEN
    ALTER TABLE public.event_quotes
      ADD CONSTRAINT event_quotes_project_id_required
      CHECK (project_id IS NOT NULL AND btrim(project_id) <> '') NOT VALID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'web_quotes_project_id_required'
      AND conrelid = 'public.web_quotes'::regclass
  ) THEN
    ALTER TABLE public.web_quotes
      ADD CONSTRAINT web_quotes_project_id_required
      CHECK (project_id IS NOT NULL AND btrim(project_id) <> '') NOT VALID;
  END IF;
END $$;

ALTER TABLE public.event_quotes DROP CONSTRAINT IF EXISTS event_quotes_project_id_fkey;
ALTER TABLE public.event_quotes
  ADD CONSTRAINT event_quotes_project_id_fkey
  FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE RESTRICT;

ALTER TABLE public.web_quotes DROP CONSTRAINT IF EXISTS web_quotes_project_id_fkey;
ALTER TABLE public.web_quotes
  ADD CONSTRAINT web_quotes_project_id_fkey
  FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE RESTRICT;

COMMENT ON CONSTRAINT event_quotes_project_id_required ON public.event_quotes IS
  '新寫入／修改的活動報價單必須關聯客戶項目；歷史 NULL 報價單請於介面補綁後再 VALIDATE CONSTRAINT。';
COMMENT ON CONSTRAINT web_quotes_project_id_required ON public.web_quotes IS
  '新寫入／修改的開發報價單必須關聯客戶項目；歷史 NULL 報價單請於介面補綁後再 VALIDATE CONSTRAINT。';
