import { useRef, useState } from 'react';
import { ArrowLeft, Eye, Loader2, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AiOutputFeedbackBar } from '@/components/feedback/AiOutputFeedbackBar';
import { Button } from '@/components/ui/button';
import { invokeContentFunction } from '@/lib/contentApi';
import { exportWebQuoteDocx } from '@/lib/quoteDocx';
import { exportWebQuoteXlsx } from '@/lib/quoteXlsx';
import { printQuoteElement } from '@/lib/quotePrint';
import {
  defaultTerms,
  emptyWebQuoteForm,
  isUniqueViolation,
  suggestWebQuoteNo,
  todayISO,
  webQuoteTotal,
} from '@/lib/webQuoteTemplates';
import { exportWebQuoteImage, exportWebQuotePdf, waitForWebQuoteImages } from '@/lib/webQuotePdf';
import type { PriceItem, QuoteGalleryImage, QuoteImageCategory } from '@/types/quoteResources';
import type { WebQuote, WebQuoteForm as WebQuoteFormState, WebQuoteItem } from '@/types/webQuote';
import { A4PreviewModal } from './A4PreviewModal';
import { WebItemsEditor } from './WebItemsEditor';
import { WebQuoteForm } from './WebQuoteForm';
import { WebQuotePreview } from './WebQuotePreview';
import { WebTermsEditor } from './WebTermsEditor';
import { QuoteSection } from '../quote-shared/QuoteSection';
import { EventAppendixPicker } from '../quote-event/EventAppendixPicker';
import { QuoteDownloadButton, type QuoteDownloadFormat } from '../quote-shared/QuoteDownloadButton';

interface Props {
  quote: WebQuote | null;
  existingNos: string[];
  prices: PriceItem[];
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  onClose: () => void;
  onSave: (quote: WebQuote) => Promise<WebQuote>;
}

export function WebQuoteBuilder({
  quote,
  existingNos,
  prices,
  images,
  categories,
  onClose,
  onSave,
}: Props) {
  const [form, setFormState] = useState<WebQuoteFormState>(() =>
    quote?.form ||
    emptyWebQuoteForm(todayISO(), suggestWebQuoteNo(existingNos, todayISO())),
  );
  const [items, setItems] = useState<WebQuoteItem[]>(() =>
    quote ? quote.items.map((item) => ({ ...item })) : [],
  );
  const [busy, setBusy] = useState<'' | 'save' | 'pdf' | 'ai'>('');
  const [showA4, setShowA4] = useState(false);
  const [aiSplit, setAiSplit] = useState<{ key: string; count: number } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const appendixImages = images.filter((image) =>
    form.appendix_image_ids.includes(image.id),
  );

  const setForm = (patch: Partial<WebQuoteFormState>) =>
    setFormState((prev) => ({ ...prev, ...patch }));

  const buildPayload = (
    nextForm: WebQuoteFormState,
    nextItems: WebQuoteItem[],
  ): WebQuote => ({
    id: quote?.id,
    no: nextForm.no,
    client: nextForm.client,
    type: nextForm.type,
    total: webQuoteTotal(nextForm, nextItems),
    monthly: Number(nextForm.monthly) || 0,
    quote_date: nextForm.date,
    form: nextForm,
    items: nextItems,
  });

  const save = async () => {
    if (!form.no.trim()) {
      toast.error('請填寫報價編號');
      return;
    }
    setBusy('save');
    try {
      const saved = await onSave(buildPayload(form, items));
      setFormState(saved.form);
      setItems(saved.items);
      toast.success('報價單已儲存');
    } catch (saveError) {
      if (!quote && isUniqueViolation(saveError)) {
        const nextNo = suggestWebQuoteNo([...existingNos, form.no], form.date);
        const retryForm = { ...form, no: nextNo };
        try {
          const saved = await onSave(buildPayload(retryForm, items));
          setFormState(saved.form);
          setItems(saved.items);
          toast.success(`報價編號已自動改為 ${nextNo} 並儲存`);
        } catch (retryError) {
          toast.error(retryError instanceof Error ? retryError.message : '儲存失敗');
        }
      } else {
        toast.error(saveError instanceof Error ? saveError.message : '儲存失敗');
      }
    }
    setBusy('');
  };

  const split = async () => {
    const total = Number(form.total);
    if (!Number.isFinite(total) || total < 1_000) {
      toast.error('請先填開發總價（至少 HK$1,000）');
      return;
    }
    setBusy('ai');
    try {
      const response = await invokeContentFunction<{ items?: Array<{ title?: string; bullets?: string | string[]; price?: number }> }>(
        'quote-studio',
        {
          action: 'web_split_total',
          type: form.type,
          total,
          brief: form.brief,
        },
      );
      const next = (response?.items || [])
        .map((item) => ({
          title: String(item.title || '').trim(),
          bullets: Array.isArray(item.bullets)
            ? item.bullets.filter(Boolean).join('\n')
            : String(item.bullets || ''),
          price: Number(item.price) || 0,
        }))
        .filter((item) => item.title);
      if (!next.length) throw new Error('AI 無結果，請再試一次');
      setItems(next);
      setAiSplit({ key: crypto.randomUUID(), count: next.length });
      toast.success(`已拆分 ${next.length} 個項目`);
    } catch (splitError) {
      toast.error(splitError instanceof Error ? splitError.message : 'AI 拆分失敗');
    }
    setBusy('');
  };

  const download = async (format: QuoteDownloadFormat) => {
    const root = previewRef.current;
    if (!root) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    setBusy('pdf');
    try {
      const safeClient = (form.client || 'client').replace(/[\\/:*?"<>|]+/g, '-');
      const safeNo = form.no.replace(/[\\/:*?"<>|]+/g, '-');
      const docPrefix =
        form.doc_type === 'invoice'
          ? 'BWTInvoice'
          : form.doc_type === 'receipt'
            ? 'BWTReceipt'
            : 'BWTQuotation';
      const docNoLabel =
        form.doc_type === 'invoice'
          ? 'Invoice No.'
          : form.doc_type === 'receipt'
            ? 'Receipt No.'
            : 'Quotation No.';
      const filenameBase = `${docPrefix}-${safeClient}-${safeNo}`;
      if (format === 'pdf') {
        await waitForWebQuoteImages(root);
        await exportWebQuotePdf(
          root,
          `${filenameBase}.pdf`,
          `BW Solution Limited  |  ${docNoLabel} ${form.no}`,
        );
        toast.success('PDF 已匯出');
      } else if (format === 'docx') {
        await exportWebQuoteDocx(form, items, appendixImages, categories, filenameBase);
        toast.success('DOCX 已匯出');
      } else if (format === 'xlsx') {
        await exportWebQuoteXlsx(form, items, filenameBase);
        toast.success('XLSX 已匯出');
      } else {
        await exportWebQuoteImage(root, `${filenameBase}.${format}`, format);
        toast.success(`${format.toUpperCase()} 已匯出`);
      }
    } catch (pdfError) {
      toast.error(pdfError instanceof Error ? pdfError.message : '匯出失敗');
    }
    setBusy('');
  };

  const printQuote = () => {
    if (!previewRef.current) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    try {
      printQuoteElement(previewRef.current);
    } catch (printError) {
      toast.error(printError instanceof Error ? printError.message : '打印失敗');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={onClose}>
          <ArrowLeft className="w-4 h-4 mr-1" />返回列表
        </Button>
        <span className="text-sm font-semibold text-[#0d1a2d] truncate max-w-[260px]">
          {form.no} · {form.client || '未填客戶'}
        </span>
        <div className="flex-1" />
        <Button variant="outline" onClick={() => setShowA4(true)}>
          <Eye className="w-4 h-4 mr-1" />預覽
        </Button>
        <Button variant="outline" onClick={() => void save()} disabled={!!busy}>
          {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4 mr-1" />}
          儲存
        </Button>
        <QuoteDownloadButton
          disabled={!!busy}
          loading={busy === 'pdf'}
          onDownload={(format) => void download(format)}
        />
        <Button onClick={printQuote} disabled={!!busy}>
          <Printer className="w-4 h-4 mr-1" />打印
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[480px_1fr] gap-6 items-start">
        <aside className="w-full min-w-0 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white overflow-hidden">
          <QuoteSection title="1 · 客戶與報價資料">
            <WebQuoteForm form={form} set={setForm} />
          </QuoteSection>
          <QuoteSection title="2 · 開發明細">
            <WebItemsEditor
              items={items}
              setItems={setItems}
              total={Number(form.total)}
              form={form}
              setForm={setForm}
              prices={prices}
              onSplit={() => void split()}
              splitting={busy === 'ai'}
              splitDisabled={!!busy}
            />
            {aiSplit ? (
              <AiOutputFeedbackBar
                generationKey={aiSplit.key}
                subModuleId="quote-web"
                contextMeta={{ quote_scope: 'web', generated_items_count: aiSplit.count }}
              />
            ) : null}
          </QuoteSection>
          <QuoteSection
            title="3 · 條款文字"
            action={
              <button
                type="button"
                onClick={() => setForm(defaultTerms(form.type))}
                className="text-xs text-muted-foreground hover:text-[#0d1a2d] underline"
              >
                還原預設
              </button>
            }
          >
            <WebTermsEditor form={form} set={setForm} />
          </QuoteSection>
          <QuoteSection title="4 · 過往案例（選填）">
            <EventAppendixPicker
              images={images}
              categories={categories}
              selected={form.appendix_image_ids}
              onChange={(appendix_image_ids) => setForm({ appendix_image_ids })}
            />
          </QuoteSection>
        </aside>

        <main className="min-w-0 w-full rounded-xl bg-[#ececea] p-6 overflow-auto">
          <div className="shadow-xl h-fit w-fit mx-auto">
            <WebQuotePreview
              ref={previewRef}
              form={form}
              items={items}
              appendixImages={appendixImages}
              categories={categories}
            />
          </div>
        </main>
      </div>

      {showA4 && (
        <A4PreviewModal
          form={form}
          items={items}
          appendixImages={appendixImages}
          categories={categories}
          onClose={() => setShowA4(false)}
        />
      )}
    </div>
  );
}
