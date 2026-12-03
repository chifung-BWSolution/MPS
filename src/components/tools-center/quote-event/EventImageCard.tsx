import { useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { quoteGalleryPublicUrl } from '@/hooks/useQuoteGallery';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/eventQuote';

interface Props {
  image: QuoteGalleryImage;
  categories: QuoteImageCategory[];
  onPatch: (patch: { name?: string; category_id?: string | null }) => void;
  onRemove: () => void;
}

export function EventImageCard({ image, categories, onPatch, onRemove }: Props) {
  const [name, setName] = useState(image.name);

  useEffect(() => {
    setName(image.name);
  }, [image.name]);

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === image.name) {
      setName(image.name);
      return;
    }
    onPatch({ name: trimmed });
  };

  return (
    <div className="bg-white rounded-2xl border border-[rgba(13,26,45,0.08)] overflow-hidden">
      <img
        src={quoteGalleryPublicUrl(image.storage_path)}
        alt={image.name}
        loading="lazy"
        className="w-full aspect-[4/3] object-cover bg-slate-50"
      />
      <div className="flex items-center gap-1 p-2">
        <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
        <Input
          value={name}
          title="點擊編輯圖片名字"
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="h-8 border-0 shadow-none focus-visible:ring-1"
        />
        <button
          type="button"
          onClick={onRemove}
          className="p-1.5 text-slate-400 hover:text-destructive"
          title="刪除圖片"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      <select
        className="w-full border-t border-slate-100 px-3 py-1.5 text-xs text-slate-600 bg-white"
        value={image.category_id || ''}
        onChange={(e) => onPatch({ category_id: e.target.value || null })}
      >
        <option value="">未分類</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>{category.name}</option>
        ))}
      </select>
    </div>
  );
}
