import { useState } from 'react';
import { Check } from 'lucide-react';
import { quoteGalleryPublicUrl } from '@/hooks/useQuoteGallery';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/eventQuote';

interface Props {
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

export function EventAppendixPicker({ images, categories, selected = [], onChange }: Props) {
  const [categoryId, setCategoryId] = useState('');

  if (!images.length) {
    return <p className="text-xs text-muted-foreground">圖庫暫無圖片，可先到「圖庫」上傳。</p>;
  }

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id]);
  };
  const list = images.filter((image) => image.category_id === categoryId);

  return (
    <div className="space-y-3">
      <select
        className="w-full h-9 border border-input rounded-md px-3 text-sm bg-white"
        value={categoryId}
        onChange={(e) => setCategoryId(e.target.value)}
      >
        <option value="">選擇分類…</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}（{images.filter((image) => image.category_id === category.id).length}）
          </option>
        ))}
      </select>
      {selected.length > 0 && (
        <p className="text-xs text-muted-foreground">已選 {selected.length} 張</p>
      )}
      {categoryId &&
        (list.length === 0 ? (
          <p className="text-xs text-muted-foreground">此分類暫無圖片</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {list.map((image) => {
              const on = selected.includes(image.id);
              return (
                <button
                  type="button"
                  key={image.id}
                  onClick={() => toggle(image.id)}
                  className={`relative rounded-lg overflow-hidden border-2 transition ${
                    on ? 'border-[#0d1a2d]' : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                >
                  <img
                    src={quoteGalleryPublicUrl(image.storage_path)}
                    alt={image.name}
                    className="w-full aspect-square object-cover"
                    loading="lazy"
                  />
                  {on && (
                    <span className="absolute top-1 right-1 bg-[#0d1a2d] text-white rounded-full p-0.5">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                  <span className="block text-[10px] truncate px-1 py-0.5 bg-white">{image.name}</span>
                </button>
              );
            })}
          </div>
        ))}
    </div>
  );
}
