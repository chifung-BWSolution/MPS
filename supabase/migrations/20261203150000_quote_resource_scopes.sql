-- 報價工具共用資源分域：價目表與圖庫分開給「活動報價」和「開發報價」使用。
-- 只新增欄位／索引／trigger，不刪改任何既有資料；舊資料自動歸入 event。

ALTER TABLE public.quote_price_items
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'event'
    CHECK (scope IN ('event', 'web'));

ALTER TABLE public.quote_image_categories
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'event'
    CHECK (scope IN ('event', 'web'));

ALTER TABLE public.quote_gallery_images
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'event'
    CHECK (scope IN ('event', 'web'));

CREATE INDEX IF NOT EXISTS quote_price_items_scope_idx
  ON public.quote_price_items (scope, category, sort_order, created_at);

CREATE INDEX IF NOT EXISTS quote_image_categories_scope_idx
  ON public.quote_image_categories (scope, sort_order, created_at);

CREATE INDEX IF NOT EXISTS quote_gallery_images_scope_idx
  ON public.quote_gallery_images (scope, created_at DESC);

COMMENT ON COLUMN public.quote_price_items.scope IS
  'event = 活動項目清單生成；web = 開發項目清單生成。';
COMMENT ON COLUMN public.quote_image_categories.scope IS
  'event = 活動報價附錄；web = 開發報價附錄。';
COMMENT ON COLUMN public.quote_gallery_images.scope IS
  '與所屬分類的 scope 一致；未分類圖片沿用建立時的 scope。';

-- 圖片搬分類時，scope 自動跟隨分類，避免兩個工具的圖庫互相污染。
CREATE OR REPLACE FUNCTION public.quote_gallery_image_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  category_scope text;
BEGIN
  IF NEW.category_id IS NOT NULL THEN
    SELECT scope INTO category_scope
    FROM public.quote_image_categories
    WHERE id = NEW.category_id;

    IF category_scope IS NULL THEN
      RAISE EXCEPTION 'quote_gallery_images.category_id must reference an existing quote_image_categories row';
    END IF;

    NEW.scope := category_scope;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS quote_gallery_images_sync_scope ON public.quote_gallery_images;
CREATE TRIGGER quote_gallery_images_sync_scope
BEFORE INSERT OR UPDATE OF category_id ON public.quote_gallery_images
FOR EACH ROW EXECUTE FUNCTION public.quote_gallery_image_scope();
