/**
 * 報價工具共用附錄圖庫 · 資料層（scope 區分活動／開發）
 *
 * 圖片放在 public bucket `quote-gallery`（5MB／圖片），
 * html2canvas 才能以 CORS 讀取並生成 PDF。
 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { compressImage, readImageSize } from '@/lib/compressImage';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import type {
  QuoteGalleryImage,
  QuoteImageCategory,
  QuoteResourceScope,
} from '@/types/quoteResources';

const BUCKET = 'quote-gallery';
const IMAGE_COLUMNS =
  'id,scope,category_id,name,storage_path,width,height,size_bytes,created_at,updated_at';
const CATEGORY_COLUMNS = 'id,scope,name,sort_order,created_at,updated_at';
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function quoteGalleryPublicUrl(storagePath: string | null | undefined): string {
  if (!storagePath) return '';
  return supabase.storage.from(BUCKET).getPublicUrl(storagePath).data.publicUrl || '';
}

function extensionFor(file: File): string {
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'image/gif') return 'gif';
  return 'jpg';
}

function normalizeImage(row: QuoteGalleryImage): QuoteGalleryImage {
  return {
    id: String(row.id),
    scope: row.scope === 'web' ? 'web' : 'event',
    category_id: row.category_id ? String(row.category_id) : null,
    name: String(row.name || ''),
    storage_path: String(row.storage_path || ''),
    width: row.width === null || row.width === undefined ? null : Number(row.width),
    height: row.height === null || row.height === undefined ? null : Number(row.height),
    size_bytes:
      row.size_bytes === null || row.size_bytes === undefined ? null : Number(row.size_bytes),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function useQuoteGallery(scope: QuoteResourceScope = 'event') {
  const [images, setImages] = useState<QuoteGalleryImage[]>([]);
  const [categories, setCategories] = useState<QuoteImageCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [imageResult, categoryResult] = await Promise.all([
      supabase
        .from('quote_gallery_images')
        .select(IMAGE_COLUMNS)
        .eq('scope', scope)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('quote_image_categories')
        .select(CATEGORY_COLUMNS)
        .eq('scope', scope)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(200),
    ]);

    const queryError = imageResult.error || categoryResult.error;
    if (queryError) {
      const info = quoteToolErrorMessage(queryError);
      setMissingSchema(info.missingSchema);
      setError(info.missingSchema ? null : info.message);
      setImages([]);
      setCategories([]);
    } else {
      setMissingSchema(false);
      setImages(((imageResult.data || []) as QuoteGalleryImage[]).map(normalizeImage));
      setCategories(
        ((categoryResult.data || []) as QuoteImageCategory[]).map((row) => ({
          id: String(row.id),
          scope: row.scope === 'web' ? 'web' : 'event',
          name: String(row.name || ''),
          sort_order: Number(row.sort_order) || 0,
          created_at: row.created_at,
          updated_at: row.updated_at,
        })),
      );
    }
    setLoading(false);
  }, [scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const fail = useCallback((rawError: unknown): never => {
    const info = quoteToolErrorMessage(rawError);
    if (info.missingSchema) setMissingSchema(true);
    throw new Error(info.message);
  }, []);

  const uploadImages = useCallback(
    async (files: File[], categoryId: string | null): Promise<{ uploaded: number; failed: string[] }> => {
      const uploadedRows: QuoteGalleryImage[] = [];
      const failed: string[] = [];

      for (const original of files) {
        try {
          if (!original.type.startsWith('image/')) {
            failed.push(`${original.name}：不是圖片檔`);
            continue;
          }
          if (original.size > 20 * 1024 * 1024) {
            failed.push(`${original.name}：檔案超過 20MB`);
            continue;
          }

          const compressed = await compressImage(original);
          if (compressed.size > MAX_FILE_BYTES) {
            failed.push(`${original.name}：壓縮後仍超過 5MB`);
            continue;
          }
          const size = await readImageSize(compressed);
          const stamp = new Date().toISOString().slice(0, 10);
          const path = `${stamp}/${crypto.randomUUID()}.${extensionFor(compressed)}`;

          const { error: uploadError } = await supabase.storage
            .from(BUCKET)
            .upload(path, compressed, {
              contentType:
                compressed.type === 'image/jpg'
                  ? 'image/jpeg'
                  : compressed.type || 'image/jpeg',
              upsert: false,
            });
          if (uploadError) {
            failed.push(`${original.name}：${uploadError.message}`);
            continue;
          }

          const { data, error: insertError } = await supabase
            .from('quote_gallery_images')
            .insert({
              scope,
              category_id: categoryId || null,
              name: original.name.replace(/\.[^.]+$/, ''),
              storage_path: path,
              width: size.width || null,
              height: size.height || null,
              size_bytes: compressed.size,
            })
            .select(IMAGE_COLUMNS)
            .single();

          if (insertError || !data) {
            await supabase.storage.from(BUCKET).remove([path]);
            failed.push(`${original.name}：${insertError?.message || '寫入圖庫失敗'}`);
            continue;
          }
          uploadedRows.push(normalizeImage(data as QuoteGalleryImage));
        } catch (uploadError) {
          failed.push(
            `${original.name}：${uploadError instanceof Error ? uploadError.message : '上傳失敗'}`,
          );
        }
      }

      if (uploadedRows.length) {
        setImages((prev) => [...uploadedRows, ...prev]);
      }
      return { uploaded: uploadedRows.length, failed };
    },
    [scope],
  );

  const updateImage = useCallback(
    async (
      id: string,
      patch: { name?: string; category_id?: string | null },
    ): Promise<QuoteGalleryImage> => {
      const { data, error: updateError } = await supabase
        .from('quote_gallery_images')
        .update(patch)
        .eq('id', id)
        .select(IMAGE_COLUMNS)
        .single();
      if (updateError || !data) return fail(updateError || new Error('更新圖片失敗'));
      const saved = normalizeImage(data as QuoteGalleryImage);
      setImages((prev) => prev.map((image) => (image.id === saved.id ? saved : image)));
      return saved;
    },
    [fail],
  );

  const deleteImage = useCallback(
    async (image: QuoteGalleryImage): Promise<void> => {
      const { error: storageError } = await supabase.storage
        .from(BUCKET)
        .remove([image.storage_path]);
      if (storageError) fail(storageError);
      const { error: deleteError } = await supabase
        .from('quote_gallery_images')
        .delete()
        .eq('id', image.id);
      if (deleteError) fail(deleteError);
      setImages((prev) => prev.filter((row) => row.id !== image.id));
    },
    [fail],
  );

  const addCategory = useCallback(
    async (name: string): Promise<QuoteImageCategory> => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error('分類名稱不可空白');
      const { data, error: insertError } = await supabase
        .from('quote_image_categories')
        .insert({ scope, name: trimmed, sort_order: categories.length })
        .select(CATEGORY_COLUMNS)
        .single();
      if (insertError || !data) return fail(insertError || new Error('新增分類失敗'));
      const saved: QuoteImageCategory = {
        id: String(data.id),
        scope: data.scope === 'web' ? 'web' : 'event',
        name: String(data.name || ''),
        sort_order: Number(data.sort_order) || 0,
        created_at: data.created_at,
        updated_at: data.updated_at,
      };
      setCategories((prev) => [...prev, saved]);
      return saved;
    },
    [categories.length, fail, scope],
  );

  const deleteCategory = useCallback(
    async (category: QuoteImageCategory): Promise<void> => {
      if (images.some((image) => image.category_id === category.id)) {
        throw new Error('此分類下仍有圖片，請先移走或刪除圖片');
      }
      const { error: deleteError } = await supabase
        .from('quote_image_categories')
        .delete()
        .eq('id', category.id);
      if (deleteError) fail(deleteError);
      setCategories((prev) => prev.filter((row) => row.id !== category.id));
    },
    [fail, images],
  );

  return {
    images,
    categories,
    loading,
    missingSchema,
    error,
    reload: load,
    uploadImages,
    updateImage,
    deleteImage,
    addCategory,
    deleteCategory,
  };
}
