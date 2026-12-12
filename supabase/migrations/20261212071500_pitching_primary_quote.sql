-- Pitching 主要報價指標（Primary Quote）。
--
-- 同一 Pitching 可關聯多份報價（event_quotes / web_quotes），報價分散在兩張表，
-- 所以這裡用「指標」而不是外鍵：kind + id 兩欄一起有值，或一起為 NULL。
-- NULL 代表未指定，前端回落到最新建立／更新的一筆。
--
-- 前置備份：backups/pitching-quote-primary-20261212-151500/

ALTER TABLE public.quotation_client_project
  ADD COLUMN IF NOT EXISTS primary_quote_kind text,
  ADD COLUMN IF NOT EXISTS primary_quote_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quotation_client_project_primary_quote_kind_check'
      AND conrelid = 'public.quotation_client_project'::regclass
  ) THEN
    ALTER TABLE public.quotation_client_project
      ADD CONSTRAINT quotation_client_project_primary_quote_kind_check
      CHECK (primary_quote_kind IS NULL OR primary_quote_kind IN ('event', 'web'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'quotation_client_project_primary_quote_pair_check'
      AND conrelid = 'public.quotation_client_project'::regclass
  ) THEN
    ALTER TABLE public.quotation_client_project
      ADD CONSTRAINT quotation_client_project_primary_quote_pair_check
      CHECK (
        (primary_quote_kind IS NULL AND primary_quote_id IS NULL)
        OR (primary_quote_kind IS NOT NULL AND primary_quote_id IS NOT NULL)
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS quotation_client_project_primary_quote_idx
  ON public.quotation_client_project (primary_quote_kind, primary_quote_id)
  WHERE primary_quote_id IS NOT NULL;

COMMENT ON COLUMN public.quotation_client_project.primary_quote_kind IS
  '主要報價所在表：event（event_quotes）或 web（web_quotes）；與 primary_quote_id 一起為 NULL 或一起有值。';
COMMENT ON COLUMN public.quotation_client_project.primary_quote_id IS
  '主要報價 id（依 primary_quote_kind 指向 event_quotes.id 或 web_quotes.id）。Pitching 頂部財務卡片只同步這一筆。';

-- Rollback（需另行批准；回滾會丟失主要報價的指定）：
--   DROP INDEX IF EXISTS public.quotation_client_project_primary_quote_idx;
--   ALTER TABLE public.quotation_client_project
--     DROP CONSTRAINT IF EXISTS quotation_client_project_primary_quote_pair_check,
--     DROP CONSTRAINT IF EXISTS quotation_client_project_primary_quote_kind_check,
--     DROP COLUMN IF EXISTS primary_quote_id,
--     DROP COLUMN IF EXISTS primary_quote_kind;
