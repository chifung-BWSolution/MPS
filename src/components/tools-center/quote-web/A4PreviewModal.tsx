import { useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { WebQuotePreview } from './WebQuotePreview';
import { PAGE, paginate, type PaginationLayout } from '@/lib/webQuotePdfLayout';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/quoteResources';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

const Win = ({
  top,
  height,
  offset,
  form,
  items,
  appendixImages,
  categories,
}: {
  top: number;
  height: number;
  offset: number;
  form: WebQuoteForm;
  items: WebQuoteItem[];
  appendixImages: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
}) => (
  <div className="quote-preview-clean absolute left-0 overflow-hidden" style={{ top, height, width: PAGE.W }}>
    <div style={{ transform: `translateY(-${offset}px)` }}>
      <WebQuotePreview
        form={form}
        items={items}
        appendixImages={appendixImages}
        categories={categories}
      />
    </div>
  </div>
);

const Line = ({ top }: { top: number }) => (
  <div className="absolute bg-stone-300" style={{ top, left: 56, right: 56, height: 1 }} />
);

interface Props {
  form: WebQuoteForm;
  items: WebQuoteItem[];
  appendixImages?: QuoteGalleryImage[];
  categories?: QuoteImageCategory[];
  onClose: () => void;
}

/** A4 所見即所得預覽：重用 paginate() 的分頁結果，逐頁裁切同一份 DOM */
export function A4PreviewModal({
  form,
  items,
  appendixImages = [],
  categories = [],
  onClose,
}: Props) {
  const probe = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<PaginationLayout | null>(null);

  useLayoutEffect(() => {
    if (!probe.current) return;
    try {
      setLayout(paginate(probe.current));
    } catch {
      setLayout(null);
    }
  }, [form, items, appendixImages]);

  const pageCount = layout ? layout.breaks.length - 1 : 0;
  const footerY = PAGE.H - PAGE.BOTTOM + 22;

  return (
    <div className="fixed inset-0 z-[100] bg-stone-900/80 overflow-auto" role="dialog" aria-modal="true" aria-label="A4 預覽">
      <div className="sticky top-0 flex justify-between items-center px-6 py-3 bg-stone-900 text-white text-sm z-10">
        <span>A4 預覽 · 共 {pageCount} 頁</span>
        <button type="button" onClick={onClose} className="flex items-center gap-1 hover:opacity-70">
          <X className="w-4 h-4" /> 關閉
        </button>
      </div>
      <div className="quote-preview-clean absolute -left-[9999px] top-0" ref={probe}>
        <WebQuotePreview
          form={form}
          items={items}
          appendixImages={appendixImages}
          categories={categories}
        />
      </div>
      <div className="flex flex-col items-center gap-8 py-8">
        {layout &&
          Array.from({ length: pageCount }, (_, index) => (
            <div
              key={index}
              className="relative bg-white shadow-2xl"
              style={{ width: PAGE.W, height: PAGE.H }}
            >
              <Win top={PAGE.TOP} height={layout.hH} offset={layout.hTop} form={form} items={items} appendixImages={appendixImages} categories={categories} />
              <Line top={PAGE.TOP + layout.hH + PAGE.GAP / 2} />
              <Win
                top={layout.bodyTop}
                height={layout.breaks[index + 1] - layout.breaks[index]}
                offset={layout.bTop + layout.breaks[index]}
                form={form}
                items={items}
                appendixImages={appendixImages}
                categories={categories}
              />
              <Line top={footerY} />
              <div
                className="absolute flex justify-between text-[10px] text-stone-500"
                style={{ top: footerY + 8, left: 56, right: 56 }}
              >
                <span>BW Solution Limited&nbsp;&nbsp;|&nbsp;&nbsp;Quotation No. {form.no}</span>
                <span>Page {index + 1} / {pageCount}</span>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
