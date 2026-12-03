import { useState, type ChangeEvent } from 'react';
import { ArrowLeft, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/eventQuote';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';
import { EventCategoryManager } from './EventCategoryManager';
import { EventCollectionCard } from './EventCollectionCard';
import { EventImageCard } from './EventImageCard';

interface Props {
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  loading: boolean;
  missingSchema: boolean;
  error: string | null;
  uploadImages: (
    files: File[],
    categoryId: string | null,
  ) => Promise<{ uploaded: number; failed: string[] }>;
  updateImage: (
    id: string,
    patch: { name?: string; category_id?: string | null },
  ) => Promise<QuoteGalleryImage>;
  deleteImage: (image: QuoteGalleryImage) => Promise<void>;
  addCategory: (name: string) => Promise<QuoteImageCategory>;
  deleteCategory: (category: QuoteImageCategory) => Promise<void>;
}

export function EventGallery({
  images,
  categories,
  loading,
  missingSchema,
  error,
  uploadImages,
  updateImage,
  deleteImage,
  addCategory,
  deleteCategory,
}: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<QuoteGalleryImage | null>(null);

  if (missingSchema) return <QuoteMissingSchema />;

  const knownCategories = new Set(categories.map((category) => category.id));
  const collections = [...categories, { id: '', name: '未分類' } as QuoteImageCategory]
    .map((category) => ({
      ...category,
      list: images.filter((image) =>
        category.id ? image.category_id === category.id : !image.category_id || !knownCategories.has(image.category_id),
      ),
    }))
    .filter((category) => category.id || category.list.length);

  const open = openId === null ? null : collections.find((category) => category.id === openId);

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length || openId === null) return;
    setUploading(true);
    try {
      const result = await uploadImages(files, openId || null);
      if (result.uploaded > 0) toast.success(`已上傳 ${result.uploaded} 張圖片`);
      if (result.failed.length) toast.error(result.failed.slice(0, 3).join('；'));
    } catch (uploadError) {
      toast.error(uploadError instanceof Error ? uploadError.message : '上傳失敗');
    }
    setUploading(false);
  };

  const patchImage = async (
    image: QuoteGalleryImage,
    patch: { name?: string; category_id?: string | null },
  ) => {
    try {
      await updateImage(image.id, patch);
    } catch (patchError) {
      toast.error(patchError instanceof Error ? patchError.message : '更新圖片失敗');
    }
  };

  const removeImage = async () => {
    if (!deleting) return;
    try {
      await deleteImage(deleting);
      toast.success('已刪除圖片');
      setDeleting(null);
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : '刪除圖片失敗');
    }
  };

  return (
    <div className="space-y-6">
      <EventCategoryManager
        categories={categories}
        images={images}
        onAdd={addCategory}
        onDelete={deleteCategory}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        </div>
      ) : open ? (
        <div>
          <button
            type="button"
            onClick={() => setOpenId(null)}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-[#0d1a2d] mb-4"
          >
            <ArrowLeft className="w-4 h-4" />所有分類
          </button>
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-xl font-semibold text-[#0d1a2d]">
              {open.name}
              <span className="text-sm text-muted-foreground font-normal ml-2">{open.list.length} 張</span>
            </h2>
            {open.id && (
              <label className="inline-flex items-center gap-2 text-white text-sm px-4 py-2 rounded-md bg-[#0d1a2d] cursor-pointer hover:bg-[#1a2f4a] transition-colors">
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {uploading ? '壓縮上傳中…' : '上傳圖片'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={upload}
                  disabled={uploading}
                />
              </label>
            )}
          </div>
          {open.list.length === 0 ? (
            <p className="text-sm text-muted-foreground">此分類暫無圖片，按右上角上傳。</p>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-5">
              {open.list.map((image) => (
                <EventImageCard
                  key={image.id}
                  image={image}
                  categories={categories}
                  onPatch={(patch) => void patchImage(image, patch)}
                  onRemove={() => setDeleting(image)}
                />
              ))}
            </div>
          )}
        </div>
      ) : collections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] py-20 text-center text-sm text-muted-foreground">
          先新增分類，再選擇分類上傳圖片。
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-6">
          {collections.map((category) => (
            <EventCollectionCard
              key={category.id || 'uncategorized'}
              name={category.name}
              images={category.list}
              onOpen={() => setOpenId(category.id)}
            />
          ))}
        </div>
      )}

      <QuoteConfirmDialog
        open={!!deleting}
        title="刪除這張圖片？"
        description="圖片會同時從 Storage 移除，無法復原。"
        onConfirm={() => void removeImage()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
