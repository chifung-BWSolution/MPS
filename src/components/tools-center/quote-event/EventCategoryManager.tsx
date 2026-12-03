import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/eventQuote';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';

interface Props {
  categories: QuoteImageCategory[];
  images: QuoteGalleryImage[];
  onAdd: (name: string) => Promise<QuoteImageCategory>;
  onDelete: (category: QuoteImageCategory) => Promise<void>;
}

export function EventCategoryManager({ categories, images, onAdd, onDelete }: Props) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<QuoteImageCategory | null>(null);

  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onAdd(name);
      setName('');
      toast.success('已新增分類');
    } catch (addError) {
      toast.error(addError instanceof Error ? addError.message : '新增分類失敗');
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await onDelete(deleting);
      toast.success('已刪除分類');
      setDeleting(null);
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : '刪除分類失敗');
      setDeleting(null);
    }
  };

  return (
    <div className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-5">
      <p className="text-xs font-semibold tracking-[0.2em] text-slate-500 mb-3">圖片分類</p>
      <div className="flex flex-wrap gap-2 mb-4">
        {categories.length === 0 && (
          <span className="text-sm text-muted-foreground">尚未有分類，請先新增</span>
        )}
        {categories.map((category) => {
          const count = images.filter((image) => image.category_id === category.id).length;
          return (
            <span
              key={category.id}
              className="inline-flex items-center gap-1 bg-slate-100 rounded-full pl-3 pr-1.5 py-1 text-sm"
            >
              {category.name}
              <span className="text-[10px] text-slate-500">({count})</span>
              <button
                type="button"
                onClick={() => setDeleting(category)}
                className="text-slate-400 hover:text-destructive"
                title="刪除分類"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          );
        })}
      </div>
      <div className="flex gap-2 max-w-md">
        <Input
          placeholder="輸入分類名字，如 食物擺盤"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void add();
          }}
        />
        <Button variant="outline" onClick={() => void add()} disabled={!name.trim() || busy}>
          <Plus className="w-4 h-4 mr-1" />新增分類
        </Button>
      </div>

      <QuoteConfirmDialog
        open={!!deleting}
        title="刪除圖片分類？"
        description={
          deleting && images.some((image) => image.category_id === deleting.id)
            ? '此分類下仍有圖片，請先移走或刪除圖片。'
            : `刪除「${deleting?.name || ''}」後無法復原。`
        }
        onConfirm={() => void remove()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
