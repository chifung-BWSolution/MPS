-- 工具中心 → 活動策劃：BWL（活動報價）＋ BWT（開發報價）
--
-- 資料表刻意分成「列表用欄位」＋ `payload jsonb`（完整草稿）：
--   - 列表欄位可獨立排序／搜尋，不必解析 jsonb。
--   - 報價內容會持續改版，payload 保留完整結構；前端一律經 normalize 守衛後才使用。
-- RLS 比照 20260907043040_create_expenses.sql：authenticated 全開放四條 policy。
-- Storage：
--   quote-gallery（public，5MB，圖片）— html2canvas 跨域取圖要穩定可讀
--   quote-imports（private，20MB，PDF／圖片）— 只有登入者可上傳，Edge Function 以 service role 讀取

-- ------------------------------------------------------------
-- 共用：updated_at 自動維護（專用名稱，不覆蓋既有 function）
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

-- ------------------------------------------------------------
-- BWL 活動報價單
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  quote_date text NOT NULL DEFAULT '',
  pm text NOT NULL DEFAULT 'Ada Ou',
  title text NOT NULL DEFAULT '',
  event_date text NOT NULL DEFAULT '',
  event_venue text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'HKD'
    CHECK (currency IN ('HKD', 'CNY')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS event_quotes_updated_at_idx
  ON public.event_quotes (updated_at DESC);

COMMENT ON TABLE public.event_quotes IS
  'BWL 活動項目報價單。列表欄位供排序／搜尋，完整草稿存 payload。';
COMMENT ON COLUMN public.event_quotes.payload IS
  '完整 EventQuote 草稿（items / optional_items / discount / terms / appendix_image_ids 等）。';

DROP TRIGGER IF EXISTS event_quotes_touch_updated_at ON public.event_quotes;
CREATE TRIGGER event_quotes_touch_updated_at
BEFORE UPDATE ON public.event_quotes
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

ALTER TABLE public.event_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on event_quotes" ON public.event_quotes;
CREATE POLICY "Allow select on event_quotes"
  ON public.event_quotes FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on event_quotes" ON public.event_quotes;
CREATE POLICY "Allow insert on event_quotes"
  ON public.event_quotes FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on event_quotes" ON public.event_quotes;
CREATE POLICY "Allow update on event_quotes"
  ON public.event_quotes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on event_quotes" ON public.event_quotes;
CREATE POLICY "Allow delete on event_quotes"
  ON public.event_quotes FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_quotes TO authenticated;
GRANT ALL ON public.event_quotes TO service_role;

-- ------------------------------------------------------------
-- BWT 開發報價單
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.web_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no text NOT NULL,
  client text NOT NULL DEFAULT '',
  type text NOT NULL DEFAULT 'custom'
    CHECK (type IN ('framer', 'shopify', 'erp', 'pos', 'booking', 'custom')),
  total numeric(14, 2) NOT NULL DEFAULT 0,
  monthly numeric(14, 2) NOT NULL DEFAULT 0,
  quote_date text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT web_quotes_no_key UNIQUE (no)
);

CREATE INDEX IF NOT EXISTS web_quotes_updated_at_idx
  ON public.web_quotes (updated_at DESC);
CREATE INDEX IF NOT EXISTS web_quotes_client_idx
  ON public.web_quotes (lower(client));
CREATE INDEX IF NOT EXISTS web_quotes_no_idx
  ON public.web_quotes (no);

COMMENT ON TABLE public.web_quotes IS
  'BWT 網站及系統開發報價單。no 為 QUO+YYMM+序號，unique 約束兜底防止撞號。';
COMMENT ON COLUMN public.web_quotes.payload IS
  '完整草稿：{ form: WebQuoteForm, items: WebQuoteItem[] }。';

DROP TRIGGER IF EXISTS web_quotes_touch_updated_at ON public.web_quotes;
CREATE TRIGGER web_quotes_touch_updated_at
BEFORE UPDATE ON public.web_quotes
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

ALTER TABLE public.web_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on web_quotes" ON public.web_quotes;
CREATE POLICY "Allow select on web_quotes"
  ON public.web_quotes FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on web_quotes" ON public.web_quotes;
CREATE POLICY "Allow insert on web_quotes"
  ON public.web_quotes FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on web_quotes" ON public.web_quotes;
CREATE POLICY "Allow update on web_quotes"
  ON public.web_quotes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on web_quotes" ON public.web_quotes;
CREATE POLICY "Allow delete on web_quotes"
  ON public.web_quotes FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.web_quotes TO authenticated;
GRANT ALL ON public.web_quotes TO service_role;

-- ------------------------------------------------------------
-- BWL 價目表
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_price_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT '',
  name text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  price numeric(14, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  cost numeric(14, 2) CHECK (cost IS NULL OR cost >= 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quote_price_items_category_idx
  ON public.quote_price_items (category, sort_order, created_at);

DROP TRIGGER IF EXISTS quote_price_items_touch_updated_at ON public.quote_price_items;
CREATE TRIGGER quote_price_items_touch_updated_at
BEFORE UPDATE ON public.quote_price_items
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

ALTER TABLE public.quote_price_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on quote_price_items" ON public.quote_price_items;
CREATE POLICY "Allow select on quote_price_items"
  ON public.quote_price_items FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on quote_price_items" ON public.quote_price_items;
CREATE POLICY "Allow insert on quote_price_items"
  ON public.quote_price_items FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on quote_price_items" ON public.quote_price_items;
CREATE POLICY "Allow update on quote_price_items"
  ON public.quote_price_items FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on quote_price_items" ON public.quote_price_items;
CREATE POLICY "Allow delete on quote_price_items"
  ON public.quote_price_items FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_price_items TO authenticated;
GRANT ALL ON public.quote_price_items TO service_role;

-- ------------------------------------------------------------
-- BWL 附錄圖庫
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_image_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS quote_image_categories_touch_updated_at ON public.quote_image_categories;
CREATE TRIGGER quote_image_categories_touch_updated_at
BEFORE UPDATE ON public.quote_image_categories
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

ALTER TABLE public.quote_image_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on quote_image_categories" ON public.quote_image_categories;
CREATE POLICY "Allow select on quote_image_categories"
  ON public.quote_image_categories FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on quote_image_categories" ON public.quote_image_categories;
CREATE POLICY "Allow insert on quote_image_categories"
  ON public.quote_image_categories FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on quote_image_categories" ON public.quote_image_categories;
CREATE POLICY "Allow update on quote_image_categories"
  ON public.quote_image_categories FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on quote_image_categories" ON public.quote_image_categories;
CREATE POLICY "Allow delete on quote_image_categories"
  ON public.quote_image_categories FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_image_categories TO authenticated;
GRANT ALL ON public.quote_image_categories TO service_role;

CREATE TABLE IF NOT EXISTS public.quote_gallery_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES public.quote_image_categories(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT '',
  storage_path text NOT NULL,
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  size_bytes bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quote_gallery_images_storage_path_key UNIQUE (storage_path)
);

CREATE INDEX IF NOT EXISTS quote_gallery_images_category_idx
  ON public.quote_gallery_images (category_id, created_at DESC);

DROP TRIGGER IF EXISTS quote_gallery_images_touch_updated_at ON public.quote_gallery_images;
CREATE TRIGGER quote_gallery_images_touch_updated_at
BEFORE UPDATE ON public.quote_gallery_images
FOR EACH ROW EXECUTE FUNCTION public.quote_touch_updated_at();

ALTER TABLE public.quote_gallery_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow select on quote_gallery_images" ON public.quote_gallery_images;
CREATE POLICY "Allow select on quote_gallery_images"
  ON public.quote_gallery_images FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow insert on quote_gallery_images" ON public.quote_gallery_images;
CREATE POLICY "Allow insert on quote_gallery_images"
  ON public.quote_gallery_images FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update on quote_gallery_images" ON public.quote_gallery_images;
CREATE POLICY "Allow update on quote_gallery_images"
  ON public.quote_gallery_images FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete on quote_gallery_images" ON public.quote_gallery_images;
CREATE POLICY "Allow delete on quote_gallery_images"
  ON public.quote_gallery_images FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_gallery_images TO authenticated;
GRANT ALL ON public.quote_gallery_images TO service_role;

-- ------------------------------------------------------------
-- Storage buckets
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'quote-gallery',
  'quote-gallery',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'quote-imports',
  'quote-imports',
  false,
  20971520,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- quote-gallery：公開讀取；寫入只限登入者
DROP POLICY IF EXISTS "Allow select on quote-gallery" ON storage.objects;
CREATE POLICY "Allow select on quote-gallery"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'quote-gallery');

DROP POLICY IF EXISTS "Allow insert on quote-gallery" ON storage.objects;
CREATE POLICY "Allow insert on quote-gallery"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'quote-gallery');

DROP POLICY IF EXISTS "Allow update on quote-gallery" ON storage.objects;
CREATE POLICY "Allow update on quote-gallery"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'quote-gallery')
  WITH CHECK (bucket_id = 'quote-gallery');

DROP POLICY IF EXISTS "Allow delete on quote-gallery" ON storage.objects;
CREATE POLICY "Allow delete on quote-gallery"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'quote-gallery');

-- quote-imports：私有，登入者可上傳／讀回自己的匯入作業；Edge Function 用 service role
DROP POLICY IF EXISTS "Allow select on quote-imports" ON storage.objects;
CREATE POLICY "Allow select on quote-imports"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'quote-imports');

DROP POLICY IF EXISTS "Allow insert on quote-imports" ON storage.objects;
CREATE POLICY "Allow insert on quote-imports"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'quote-imports');

DROP POLICY IF EXISTS "Allow update on quote-imports" ON storage.objects;
CREATE POLICY "Allow update on quote-imports"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'quote-imports')
  WITH CHECK (bucket_id = 'quote-imports');

DROP POLICY IF EXISTS "Allow delete on quote-imports" ON storage.objects;
CREATE POLICY "Allow delete on quote-imports"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'quote-imports');
