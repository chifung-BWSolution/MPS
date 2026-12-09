-- 快速報價插件 v2：分享連結、簽署存證、發票取號、專案關聯。
-- 部署與回滾需另行批准。回滾語句在檔尾註解。

-- ------------------------------------------------------------
-- 共用
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.quote_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 已發出的報價只能改狀態與關聯欄位，不能改 payload；已發出的單也不能硬刪。
CREATE OR REPLACE FUNCTION public.quote_lock_issued_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'issued quote cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD.status IS DISTINCT FROM 'draft'
     AND NEW.payload IS DISTINCT FROM OLD.payload THEN
    RAISE EXCEPTION 'issued quote payload is read-only';
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 報價表加欄
-- ------------------------------------------------------------
ALTER TABLE public.event_quotes
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS supersedes_id uuid,
  ADD COLUMN IF NOT EXISTS project_id text,
  ADD COLUMN IF NOT EXISTS invoice_no text,
  ADD COLUMN IF NOT EXISTS receipt_no text,
  ADD COLUMN IF NOT EXISTS invoice_trigger text NOT NULL DEFAULT 'on_completed',
  ADD COLUMN IF NOT EXISTS declined_reason text,
  ADD COLUMN IF NOT EXISTS quote_no text;

ALTER TABLE public.web_quotes
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS supersedes_id uuid,
  ADD COLUMN IF NOT EXISTS project_id text,
  ADD COLUMN IF NOT EXISTS invoice_no text,
  ADD COLUMN IF NOT EXISTS receipt_no text,
  ADD COLUMN IF NOT EXISTS invoice_trigger text NOT NULL DEFAULT 'on_completed',
  ADD COLUMN IF NOT EXISTS declined_reason text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_quotes_status_check'
  ) THEN
    ALTER TABLE public.event_quotes
      ADD CONSTRAINT event_quotes_status_check
      CHECK (status IN (
        'draft', 'sent', 'declined', 'revision',
        'customer_signed', 'completed', 'voided', 'superseded'
      ));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'web_quotes_status_check'
  ) THEN
    ALTER TABLE public.web_quotes
      ADD CONSTRAINT web_quotes_status_check
      CHECK (status IN (
        'draft', 'sent', 'declined', 'revision',
        'customer_signed', 'completed', 'voided', 'superseded'
      ));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_quotes_supersedes_id_fkey'
  ) THEN
    ALTER TABLE public.event_quotes
      ADD CONSTRAINT event_quotes_supersedes_id_fkey
      FOREIGN KEY (supersedes_id) REFERENCES public.event_quotes (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'web_quotes_supersedes_id_fkey'
  ) THEN
    ALTER TABLE public.web_quotes
      ADD CONSTRAINT web_quotes_supersedes_id_fkey
      FOREIGN KEY (supersedes_id) REFERENCES public.web_quotes (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'event_quotes_project_id_fkey'
  ) THEN
    ALTER TABLE public.event_quotes
      ADD CONSTRAINT event_quotes_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'web_quotes_project_id_fkey'
  ) THEN
    ALTER TABLE public.web_quotes
      ADD CONSTRAINT web_quotes_project_id_fkey
      FOREIGN KEY (project_id) REFERENCES public.quotation_client_project (id) ON DELETE SET NULL;
  END IF;
END $$;

-- 同一報價編號可以有多個版本；編號＋版本才唯一。
ALTER TABLE public.web_quotes DROP CONSTRAINT IF EXISTS web_quotes_no_key;
CREATE UNIQUE INDEX IF NOT EXISTS web_quotes_no_version_key ON public.web_quotes (no, version);

CREATE INDEX IF NOT EXISTS event_quotes_project_id_idx ON public.event_quotes (project_id);
CREATE INDEX IF NOT EXISTS web_quotes_project_id_idx ON public.web_quotes (project_id);
CREATE INDEX IF NOT EXISTS event_quotes_quote_no_idx ON public.event_quotes (quote_no);

COMMENT ON COLUMN public.event_quotes.status IS
  'draft/sent/declined/revision/customer_signed/completed/voided/superseded';
COMMENT ON COLUMN public.web_quotes.status IS
  'draft/sent/declined/revision/customer_signed/completed/voided/superseded';

DROP TRIGGER IF EXISTS event_quotes_lock_issued ON public.event_quotes;
CREATE TRIGGER event_quotes_lock_issued
BEFORE UPDATE OR DELETE ON public.event_quotes
FOR EACH ROW EXECUTE FUNCTION public.quote_lock_issued_row();

DROP TRIGGER IF EXISTS web_quotes_lock_issued ON public.web_quotes;
CREATE TRIGGER web_quotes_lock_issued
BEFORE UPDATE OR DELETE ON public.web_quotes
FOR EACH ROW EXECUTE FUNCTION public.quote_lock_issued_row();

CREATE OR REPLACE FUNCTION public.next_bwl_quote_no()
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  ym text := to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYMM');
  prefix text := 'BWL-' || ym || '-';
  seq integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bwl-quote-no-' || ym));
  SELECT COALESCE(MAX(substring(quote_no FROM '[0-9]+$')::integer), 0) + 1
    INTO seq
  FROM public.event_quotes
  WHERE quote_no LIKE prefix || '%';
  RETURN prefix || lpad(seq::text, 3, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.event_quotes_assign_no()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.quote_no IS NULL OR btrim(NEW.quote_no) = '' THEN
    NEW.quote_no := public.next_bwl_quote_no();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS event_quotes_assign_no ON public.event_quotes;
CREATE TRIGGER event_quotes_assign_no
BEFORE INSERT ON public.event_quotes
FOR EACH ROW EXECUTE FUNCTION public.event_quotes_assign_no();

-- ------------------------------------------------------------
-- 新表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_kind text NOT NULL CHECK (quote_kind IN ('event', 'web')),
  quote_id uuid NOT NULL,
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(16), 'hex'),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  view_count integer NOT NULL DEFAULT 0,
  customer_email text,
  expiry_reminded_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quote_shares_quote_idx
  ON public.quote_shares (quote_kind, quote_id);

CREATE TABLE IF NOT EXISTS public.quote_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_kind text NOT NULL CHECK (quote_kind IN ('event', 'web')),
  quote_id uuid NOT NULL,
  version integer NOT NULL,
  payload_snapshot jsonb NOT NULL,
  pdf_path text,
  pdf_sha256 text,
  status_at_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quote_versions_quote_idx
  ON public.quote_versions (quote_kind, quote_id, version, created_at DESC);

CREATE TABLE IF NOT EXISTS public.quote_signatures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_kind text NOT NULL CHECK (quote_kind IN ('event', 'web')),
  quote_id uuid NOT NULL,
  version integer NOT NULL,
  side text NOT NULL CHECK (side IN ('customer', 'company')),
  signer_name text NOT NULL DEFAULT '',
  signer_title text NOT NULL DEFAULT '',
  method text NOT NULL CHECK (method IN ('draw', 'upload', 'stamp')),
  image_path text NOT NULL DEFAULT '',
  signed_at timestamptz NOT NULL DEFAULT now(),
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS quote_signatures_customer_once
  ON public.quote_signatures (quote_kind, quote_id, version)
  WHERE side = 'customer';

CREATE TABLE IF NOT EXISTS public.quote_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_kind text NOT NULL CHECK (quote_kind IN ('event', 'web')),
  quote_id uuid NOT NULL,
  author_side text NOT NULL CHECK (author_side IN ('customer', 'staff')),
  author_name text NOT NULL DEFAULT '',
  body text NOT NULL,
  item_ref text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quote_comments_quote_idx
  ON public.quote_comments (quote_kind, quote_id, created_at);

CREATE TABLE IF NOT EXISTS public.quote_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_kind text NOT NULL CHECK (quote_kind IN ('event', 'web')),
  quote_id uuid NOT NULL,
  event text NOT NULL,
  actor text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quote_events_quote_idx
  ON public.quote_events (quote_kind, quote_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.invoice_counters (
  kind text NOT NULL CHECK (kind IN ('invoice', 'receipt')),
  year_month text NOT NULL,
  next_no integer NOT NULL DEFAULT 1,
  PRIMARY KEY (kind, year_month)
);

CREATE OR REPLACE FUNCTION public.next_quote_doc_no(p_kind text)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  ym text := to_char(now() AT TIME ZONE 'Asia/Hong_Kong', 'YYYYMM');
  seq integer;
  prefix text;
BEGIN
  IF p_kind NOT IN ('invoice', 'receipt') THEN
    RAISE EXCEPTION 'invalid document kind';
  END IF;
  INSERT INTO public.invoice_counters AS c (kind, year_month, next_no)
  VALUES (p_kind, ym, 1)
  ON CONFLICT (kind, year_month)
  DO UPDATE SET next_no = c.next_no + 1
  RETURNING next_no INTO seq;
  prefix := CASE WHEN p_kind = 'invoice' THEN 'INV' ELSE 'REC' END;
  RETURN prefix || '-' || ym || '-' || lpad(seq::text, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_quote_doc_no(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_quote_doc_no(text) TO service_role;

-- updated_at
DROP TRIGGER IF EXISTS quote_shares_touch_updated_at ON public.quote_shares;
CREATE TRIGGER quote_shares_touch_updated_at
BEFORE UPDATE ON public.quote_shares
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

DROP TRIGGER IF EXISTS quote_comments_touch_updated_at ON public.quote_comments;
CREATE TRIGGER quote_comments_touch_updated_at
BEFORE UPDATE ON public.quote_comments
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

DROP TRIGGER IF EXISTS quote_signatures_touch_updated_at ON public.quote_signatures;
CREATE TRIGGER quote_signatures_touch_updated_at
BEFORE UPDATE ON public.quote_signatures
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

DROP TRIGGER IF EXISTS quote_events_touch_updated_at ON public.quote_events;
CREATE TRIGGER quote_events_touch_updated_at
BEFORE UPDATE ON public.quote_events
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

-- RLS：登入者可讀寫；quote_versions 只可新增與讀取。匿名沒有權限。
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['quote_shares', 'quote_comments', 'quote_signatures', 'quote_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow select on %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Allow select on %1$s" ON public.%1$I FOR SELECT TO authenticated USING (true)', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow insert on %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Allow insert on %1$s" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (true)', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow update on %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Allow update on %1$s" ON public.%1$I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow delete on %1$s" ON public.%1$I', tbl);
    EXECUTE format('CREATE POLICY "Allow delete on %1$s" ON public.%1$I FOR DELETE TO authenticated USING (true)', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', tbl);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', tbl);
  END LOOP;
END $$;

ALTER TABLE public.quote_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow select on quote_versions" ON public.quote_versions;
CREATE POLICY "Allow select on quote_versions"
  ON public.quote_versions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Allow insert on quote_versions" ON public.quote_versions;
CREATE POLICY "Allow insert on quote_versions"
  ON public.quote_versions FOR INSERT TO authenticated WITH CHECK (true);
GRANT SELECT, INSERT ON public.quote_versions TO authenticated;
GRANT ALL ON public.quote_versions TO service_role;

ALTER TABLE public.invoice_counters ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.invoice_counters TO service_role;

-- ------------------------------------------------------------
-- 私有簽名／留檔 bucket。不開直連 policy。
-- 圖片上傳在 Edge Function 限制 5MB；bucket 上限 20MB 以容納留檔 PDF。
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'quote-signatures',
  'quote-signatures',
  false,
  20971520,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 回滾（手動，需批准）：
-- DROP TRIGGER IF EXISTS event_quotes_assign_no ON public.event_quotes;
-- DROP TRIGGER IF EXISTS event_quotes_lock_issued ON public.event_quotes;
-- DROP TRIGGER IF EXISTS web_quotes_lock_issued ON public.web_quotes;
-- DROP TABLE IF EXISTS public.quote_events, public.quote_comments, public.quote_signatures, public.quote_versions, public.quote_shares, public.invoice_counters;
-- ALTER TABLE public.event_quotes DROP COLUMN IF EXISTS version, DROP COLUMN IF EXISTS supersedes_id, DROP COLUMN IF EXISTS project_id, DROP COLUMN IF EXISTS invoice_no, DROP COLUMN IF EXISTS receipt_no, DROP COLUMN IF EXISTS invoice_trigger, DROP COLUMN IF EXISTS declined_reason, DROP COLUMN IF EXISTS quote_no;
-- ALTER TABLE public.web_quotes DROP COLUMN IF EXISTS status, DROP COLUMN IF EXISTS version, DROP COLUMN IF EXISTS supersedes_id, DROP COLUMN IF EXISTS project_id, DROP COLUMN IF EXISTS invoice_no, DROP COLUMN IF EXISTS receipt_no, DROP COLUMN IF EXISTS invoice_trigger, DROP COLUMN IF EXISTS declined_reason;
-- DELETE FROM storage.buckets WHERE id = 'quote-signatures';
