-- Pitching → 報價單資料帶入：Pitching 側新增活動基本資料與提案項目明細。
--
-- 客戶公司名／聯絡人／電話／電郵不在此表重複存：quotation_client_list 已由 client_id
-- 提供這些欄位，報價單預填時按 client_id join 取得。
--
-- 前置備份：backups/pitching-quotation-fields-20261212-100730/

ALTER TABLE public.quotation_client_project
  ADD COLUMN IF NOT EXISTS event_time text,
  ADD COLUMN IF NOT EXISTS event_venue text,
  ADD COLUMN IF NOT EXISTS estimated_pax integer,
  ADD COLUMN IF NOT EXISTS quote_items jsonb;

-- 預計人數不可為負；NULL 代表未填。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'quotation_client_project_estimated_pax_nonnegative'
      AND conrelid = 'public.quotation_client_project'::regclass
  ) THEN
    ALTER TABLE public.quotation_client_project
      ADD CONSTRAINT quotation_client_project_estimated_pax_nonnegative
      CHECK (estimated_pax IS NULL OR estimated_pax >= 0);
  END IF;
END
$$;

COMMENT ON COLUMN public.quotation_client_project.event_time IS
  '活動時間，自由文字（例：18:00 - 22:30）。開報價單時帶入報價單 event_time。';
COMMENT ON COLUMN public.quotation_client_project.event_venue IS
  '活動地點／場地。開報價單時帶入報價單 event_venue。';
COMMENT ON COLUMN public.quotation_client_project.estimated_pax IS
  '預計參與人數，整數；NULL 表示未填。開報價單時帶入報價單 attendees。';
COMMENT ON COLUMN public.quotation_client_project.quote_items IS
  '提案項目明細 jsonb 陣列：[{name, description, quantity, unit, unit_price, source}]，source 為 manual | ai_assistant。開報價單時折算成報價單 items（price = quantity × unit_price）。';

-- Rollback（需另行批准；回滾會丟失這四欄的資料）：
--   ALTER TABLE public.quotation_client_project
--     DROP CONSTRAINT IF EXISTS quotation_client_project_estimated_pax_nonnegative;
--   ALTER TABLE public.quotation_client_project
--     DROP COLUMN IF EXISTS quote_items,
--     DROP COLUMN IF EXISTS estimated_pax,
--     DROP COLUMN IF EXISTS event_venue,
--     DROP COLUMN IF EXISTS event_time;
