import { Folder } from 'lucide-react';
import { quoteGalleryPublicUrl } from '@/hooks/useQuoteGallery';
import type { QuoteGalleryImage } from '@/types/eventQuote';

interface Props {
  name: string;
  images: QuoteGalleryImage[];
  onOpen: () => void;
}

export function EventCollectionCard({ name, images, onOpen }: Props) {
  const covers = images.slice(0, 4);
  return (
    <button type="button" onClick={onOpen} className="text-left group">
      <div className="aspect-square rounded-2xl overflow-hidden bg-slate-100 border border-[rgba(13,26,45,0.08)] grid grid-cols-2 grid-rows-2 gap-0.5 transition-shadow group-hover:shadow-lg">
        {covers.length === 0 ? (
          <div className="col-span-2 row-span-2 flex items-center justify-center text-slate-300">
            <Folder className="w-10 h-10" />
          </div>
        ) : (
          covers.map((image, index) => (
            <img
              key={image.id}
              src={quoteGalleryPublicUrl(image.storage_path)}
              alt={image.name}
              loading="lazy"
              className={`w-full h-full object-cover ${
                covers.length === 1
                  ? 'col-span-2 row-span-2'
                  : covers.length === 2
                    ? 'row-span-2'
                    : covers.length === 3 && index === 0
                      ? 'row-span-2'
                      : ''
              }`}
            />
          ))
        )}
      </div>
      <p className="font-medium mt-3 text-[#0d1a2d]">{name}</p>
      <p className="text-xs text-muted-foreground">{images.length} 張圖片</p>
    </button>
  );
}
