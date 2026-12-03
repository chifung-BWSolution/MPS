import { useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Download, Eye, Loader2, Save, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { emptyQuote, normalizeEventQuote, withTermDefaults } from '@/lib/eventQuote';
import { exportQuotePdf, waitForPreviewImages } from '@/lib/eventQuotePdf';
import type {
  EventQuote,
  EventQuoteItem,
  PriceItem,
  QuoteGalleryImage,
  QuoteImageCategory,
} from '@/types/eventQuote';
import { EventAIPanel } from './EventAIPanel';
import { EventAppendixPicker } from './EventAppendixPicker';
import { EventBasicInfo } from './EventBasicInfo';
import { EventCostAnalysis } from './EventCostAnalysis';
import { EventItemsEditor } from './EventItemsEditor';
import { EventPricingSettings } from './EventPricingSettings';
import { EventQuotePreview } from './EventQuotePreview';
import { EventQuotePreviewDialog } from './EventQuotePreviewDialog';
import { EventTermsEditor } from './EventTermsEditor';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-5 px-5 border-b border-slate-100 last:border-0">
      <h3 className="text-[11px] font-semibold tracking-[0.2em] text-slate-400 mb-4">{title}</h3>
      {children}
    </section>
  );
}

interface Props {
  quote: EventQuote | null;
  prices: PriceItem[];
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  onClose: () => void;
  onSave: (quote: EventQuote) => Promise<EventQuote>;
}

export function EventQuoteEditor({ quote, prices, images, categories, onClose, onSave }: Props) {
  const [q, setQ] = useState<EventQuote>(() =>
    quote ? withTermDefaults(normalizeEventQuote(quote)) : emptyQuote(),
  );
  const [busy, setBusy] = useState<'' | 'save' | 'pdf'>('');
  const [aiOpen, setAiOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);

  const set = (patch: Partial<EventQuote>) => setQ((prev) => ({ ...prev, ...patch }));
  const paySum = Number(q.payment_1) + (q.installments === 2 ? Number(q.payment_2) : 0);
  const filename = `BWLQuote-${(q.title || 'quote').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`;

  const validate = (): boolean => {
    if (paySum !== 100) {
      toast.error('付款百分比總和必須為 100%');
      return false;
    }
    return true;
  };

  const save = async () => {
    if (!validate()) return;
    setBusy('save');
    try {
      const saved = await onSave(q);
      setQ(saved);
      toast.success('已儲存');
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : '儲存失敗');
    }
    setBusy('');
  };

  const download = async () => {
    if (!validate()) return;
    if (!previewRef.current) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    setBusy('pdf');
    try {
      await waitForPreviewImages(previewRef.current);
      await exportQuotePdf(previewRef.current, filename);
      toast.success('PDF 已匯出');
    } catch (pdfError) {
      toast.error(pdfError instanceof Error ? pdfError.message : 'PDF 匯出失敗');
    }
    setBusy('');
  };

  const importAi = (result: { overview: string; items: EventQuoteItem[] }) => {
    setQ((prev) => ({
      ...prev,
      overview: result.overview || prev.overview,
      items: [...prev.items, ...result.items],
    }));
    setAiOpen(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onClose}>
          <ArrowLeft className="w-4 h-4 mr-1" />返回列表
        </Button>
        <span className="text-sm font-semibold text-[#0d1a2d] truncate max-w-[240px]">
          {q.title || '未命名報價'}
        </span>
        <div className="flex-1" />
        <Button variant="outline" onClick={() => setAiOpen(true)}>
          <Sparkles className="w-4 h-4 mr-1" />AI 助手
        </Button>
        <Button variant="outline" onClick={() => setPreviewOpen(true)} disabled={!!busy}>
          <Eye className="w-4 h-4 mr-1" />預覽
        </Button>
        <Button variant="outline" onClick={() => void save()} disabled={!!busy}>
          {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}
          儲存
        </Button>
        <Button onClick={() => void download()} disabled={!!busy}>
          {busy === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 mr-1" />}
          PDF
        </Button>
      </div>

      <div className="flex flex-col xl:flex-row gap-6 items-start">
        <div className="w-full xl:w-[480px] shrink-0 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white overflow-hidden">
          <Section title="基本資料">
            <EventBasicInfo q={q} set={set} />
          </Section>
          <Section title="報價項目">
            <EventItemsEditor
              items={q.items}
              prices={prices}
              onChange={(items) => set({ items })}
            />
          </Section>
          <Section title="可選服務（有內容才顯示）">
            <EventItemsEditor
              items={q.optional_items || []}
              prices={prices}
              onChange={(optional_items) => set({ optional_items })}
            />
          </Section>
          <Section title="折扣與付款">
            <EventPricingSettings q={q} set={set} />
          </Section>
          <Section title="條款與收款">
            <EventTermsEditor q={q} set={set} />
          </Section>
          <Section title="過往案例">
            <EventAppendixPicker
              images={images}
              categories={categories}
              selected={q.appendix_image_ids}
              onChange={(appendix_image_ids) => set({ appendix_image_ids })}
            />
          </Section>
          <Section title="成本與收益（內部）">
            <EventCostAnalysis q={q} set={set} />
          </Section>
        </div>

        <div className="flex-1 min-w-0 w-full rounded-xl bg-[#ececea] p-6 overflow-auto">
          <div className="mx-auto w-fit">
            <EventQuotePreview ref={previewRef} q={q} images={images} categories={categories} />
          </div>
        </div>
      </div>

      <EventAIPanel open={aiOpen} onClose={() => setAiOpen(false)} prices={prices} onImport={importAi} />

      <EventQuotePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        previewRef={previewRef}
        quote={q}
        filename={filename}
      />
    </div>
  );
}
