import { useRef, useState } from 'react';
import { ArrowLeft, Eye, FileSignature, Loader2, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AppLink } from '@/components/AppLink';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { quoteEsignHostModule, quoteEsignQuery, quoteEsignReturnTo } from '@/lib/quoteInbox';
import { emptyQuote, normalizeEventQuote, withTermDefaults } from '@/lib/eventQuote';
import { exportQuoteImage, exportQuotePdf, waitForPreviewImages } from '@/lib/eventQuotePdf';
import { exportEventQuoteDocx } from '@/lib/quoteDocx';
import { exportEventQuoteXlsx } from '@/lib/quoteXlsx';
import { printQuoteElement } from '@/lib/quotePrint';
import type {
  EventQuote,
  PriceItem,
  QuoteGalleryImage,
  QuoteImageCategory,
} from '@/types/eventQuote';
import { EventAppendixPicker } from './EventAppendixPicker';
import { EventBasicInfo } from './EventBasicInfo';
import { EventCostAnalysis } from './EventCostAnalysis';
import { EventItemsEditor } from './EventItemsEditor';
import { EventPricingSettings } from './EventPricingSettings';
import { EventQuotePreview } from './EventQuotePreview';
import { EventQuotePreviewDialog } from './EventQuotePreviewDialog';
import { EventTermsEditor } from './EventTermsEditor';
import { QuoteSection } from '../quote-shared/QuoteSection';
import { QuoteDownloadButton, type QuoteDownloadFormat } from '../quote-shared/QuoteDownloadButton';
import { QuoteLifecyclePanel } from '../quote-shared/QuoteLifecyclePanel';
import { fetchEventQuote } from '@/lib/quoteEsignApi';
import { isPayloadLocked, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { prefillEventQuote, type PitchingQuotePrefill } from '@/lib/quotePrefillFromPitching';
import { requireQuoteProjectId } from '@/lib/quoteProjectGuard';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import { SplitDrawerPreview } from '@/components/quotation/SplitDrawerPreview';
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

interface Props {
  quote: EventQuote | null;
  /** 從 Pitching 開單時帶進來的預填值；只在新建時生效。 */
  prefill?: PitchingQuotePrefill | null;
  prices: PriceItem[];
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  /** 嵌在側滑抽屜時隱藏 A4 預覽與匯出，只留表單。 */
  compact?: boolean;
  onClose: () => void;
  onSave: (quote: EventQuote) => Promise<EventQuote>;
  onReplaced: (quote: EventQuote) => void;
  /** compact 抽屜：自動儲存後原地切換到簽署詳情抽屜，不離開項目頁。 */
  onSwitchToSign?: (quoteId: string) => void | Promise<void>;
}

const EVENT_SERVER_SNAPSHOT_KEYS = [
  'id',
  'status',
  'version',
  'supersedes_id',
  'project_id',
  'invoice_no',
  'receipt_no',
  'invoice_trigger',
  'declined_reason',
  'quote_no',
  'created_at',
  'updated_at',
] as const;

function eventQuoteSnapshot(q: EventQuote): string {
  const editable: Record<string, unknown> = { ...q };
  for (const key of EVENT_SERVER_SNAPSHOT_KEYS) delete editable[key];
  return JSON.stringify(editable);
}

export function EventQuoteEditor({ quote, prefill, prices, images, categories, compact = false, onClose, onSave, onReplaced, onSwitchToSign }: Props) {
  const { currentModule } = useApp();
  const esignHostModule = quoteEsignHostModule(currentModule);
  const esignReturnTo = quoteEsignReturnTo(currentModule);
  const [q, setQ] = useState<EventQuote>(() => {
    if (quote) return withTermDefaults(normalizeEventQuote(quote));
    const base = emptyQuote();
    return prefill ? prefillEventQuote(base, prefill) : base;
  });
  const [busy, setBusy] = useState<'' | 'save' | 'pdf' | 'sign'>('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const previewRef = useRef<HTMLDivElement>(null);
  const [savedSnapshot, setSavedSnapshot] = useState(() => eventQuoteSnapshot(q));
  const formDirty = eventQuoteSnapshot(q) !== savedSnapshot;
  const [relationDirty, setRelationDirty] = useState(false);
  const hasUnsavedChanges = !compact && (formDirty || relationDirty);
  const { leavePromptOpen, requestLeave, confirmLeave, stayOnPage } = useUnsavedChangesGuard(hasUnsavedChanges);
  const locked = isPayloadLocked(normalizeQuoteStatus(q.status));

  const set = (patch: Partial<EventQuote>) => setQ((prev) => ({ ...prev, ...patch }));
  const paySum = Number(q.payment_1) + (q.installments === 2 ? Number(q.payment_2) : 0);
  const docPrefix =
    q.doc_type === 'invoice'
      ? 'BWLInvoice'
      : q.doc_type === 'receipt'
        ? 'BWLReceipt'
        : 'BWLQuotation';
  const filenameBase = `${docPrefix}-${(q.title || 'quote').replace(/[\\/:*?"<>|]+/g, '-')}`;

  const validate = (): boolean => {
    if (paySum !== 100) {
      toast.error('付款百分比總和必須為 100%');
      return false;
    }
    return true;
  };

  const persist = async () => {
    if (paySum !== 100) throw new Error('付款百分比總和必須為 100%');
    const projectId = requireQuoteProjectId(q.project_id);
    const saved = await onSave({ ...q, project_id: projectId });
    setQ(saved);
    setSavedSnapshot(eventQuoteSnapshot(saved));
    return saved;
  };

  const save = async () => {
    setBusy('save');
    try {
      await persist();
      toast.success('已儲存');
    } catch (saveError) {
      toast.error(saveError instanceof Error ? saveError.message : '儲存失敗');
    }
    setBusy('');
  };

  /** 先保存草稿，再把同一個抽屜換成簽署詳情（由 PitchingDetail 接管切換）。 */
  const switchToSign = async () => {
    if (!onSwitchToSign) return;
    setBusy('sign');
    try {
      let id = q.id || '';
      if (!locked || !id) {
        const saved = await persist();
        id = saved?.id || id;
      }
      if (!id) throw new Error('缺少報價單 ID，無法切換簽署');
      await onSwitchToSign(id);
    } catch (switchError) {
      toast.error(switchError instanceof Error ? switchError.message : '切換簽署失敗');
    }
    setBusy('');
  };

  const download = async (format: QuoteDownloadFormat) => {
    if (!validate()) return;
    const root = previewRef.current;
    if (!root) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    setBusy('pdf');
    try {
      if (format === 'pdf') {
        await waitForPreviewImages(root);
        await exportQuotePdf(root, `${filenameBase}.pdf`);
        toast.success('PDF 已匯出');
      } else if (format === 'docx') {
        await exportEventQuoteDocx(q, q.doc_type, images, categories, filenameBase);
        toast.success('DOCX 已匯出');
      } else if (format === 'xlsx') {
        await exportEventQuoteXlsx(q, q.doc_type, filenameBase);
        toast.success('XLSX 已匯出');
      } else {
        await exportQuoteImage(root, `${filenameBase}.${format}`, format);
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

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button variant="ghost" onClick={() => requestLeave(onClose)} className="shrink-0">
            <ArrowLeft className="w-4 h-4 mr-1" />{compact ? '關閉' : '返回列表'}
          </Button>
          <span className="max-w-[240px] shrink-0 truncate text-sm font-semibold text-[#0d1a2d]" title={q.title || '未命名報價'}>
            {q.title || '未命名報價'}
          </span>
          {!compact && q.id && (
            <AppLink
              module={esignHostModule}
              subModule="quote-esign"
              query={quoteEsignQuery({ kind: 'event', id: q.id }, null, esignReturnTo)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[12px] font-medium text-emerald-700 no-underline hover:underline"
            >
              <FileSignature className="w-3.5 h-3.5" />
              在簽署台打開
            </AppLink>
          )}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {compact && onSwitchToSign && (
            <Button
              variant="outline"
              onClick={() => void switchToSign()}
              disabled={!!busy}
              title="儲存草稿後，原地切換到簽署詳情抽屜"
              className="border-[rgba(13,26,45,0.12)] bg-white text-[13px] font-medium text-black shadow-none hover:border-slate-300 hover:bg-slate-50 hover:text-black"
            >
              {busy === 'sign' ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              發送與簽署 →
            </Button>
          )}
          {!compact && (
            <Button variant="outline" onClick={() => setPreviewOpen(true)} disabled={!!busy}>
              <Eye className="w-4 h-4 mr-1" />預覽
            </Button>
          )}
          <Button variant="outline" onClick={() => void save()} disabled={!!busy || locked}>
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
      </div>

      {!compact && (
        <QuoteLifecyclePanel
          kind="event"
          quoteId={q.id}
          projectId={q.project_id ?? null}
          customerName={q.customer_name}
          title={q.title}
          previewRef={previewRef}
          onOverlay={(next) => setOverlay((prev) => ({ ...prev, ...next }))}
          onDirtyChange={setRelationDirty}
          onStatus={(patch) => setQ((prev) => ({
            ...prev,
            status: patch.status === undefined ? prev.status : patch.status,
            version: patch.version ?? prev.version,
            quote_no: patch.quoteNo === undefined ? prev.quote_no : patch.quoteNo,
            project_id: patch.projectId === undefined ? prev.project_id : patch.projectId,
            invoice_no: patch.invoiceNo === undefined ? prev.invoice_no : patch.invoiceNo,
            receipt_no: patch.receiptNo === undefined ? prev.receipt_no : patch.receiptNo,
          }))}
          onReplaced={async (id) => {
            const next = await fetchEventQuote(id);
            onReplaced(next);
          }}
          prepare={async () => { await persist(); }}
        />
      )}

      <div className={compact ? 'flex flex-col gap-4 items-start' : 'flex flex-col xl:flex-row gap-6 items-start'}>
        <div className={`w-full ${compact ? '' : 'xl:w-[480px]'} shrink-0 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white overflow-hidden ${locked ? 'pointer-events-none opacity-80' : ''}`}>
          <QuoteSection title="基本資料">
            <EventBasicInfo
              q={q}
              set={set}
              docType={q.doc_type}
              onDocTypeChange={(docType) => set({ doc_type: docType })}
            />
          </QuoteSection>
          <QuoteSection title="報價項目">
            <EventItemsEditor
              items={q.items}
              prices={prices}
              onChange={(items) => set({ items })}
            />
          </QuoteSection>
          <QuoteSection title="可選服務（有內容才顯示）">
            <EventItemsEditor
              items={q.optional_items || []}
              prices={prices}
              onChange={(optional_items) => set({ optional_items })}
            />
          </QuoteSection>
          <QuoteSection title="折扣與付款">
            <EventPricingSettings q={q} set={set} />
          </QuoteSection>
          <QuoteSection title="條款與收款">
            <EventTermsEditor q={q} set={set} />
          </QuoteSection>
          <QuoteSection title="過往案例">
            <EventAppendixPicker
              images={images}
              categories={categories}
              selected={q.appendix_image_ids}
              onChange={(appendix_image_ids) => set({ appendix_image_ids })}
            />
          </QuoteSection>
          <QuoteSection title="成本與收益（內部）">
            <EventCostAnalysis q={q} set={set} />
          </QuoteSection>
        </div>

        {!compact && (
          <div className="flex-1 min-w-0 w-full rounded-xl bg-[#ececea] p-6 overflow-auto">
            <div className="quote-preview-clean mx-auto w-fit">
              <EventQuotePreview
                ref={previewRef}
                q={q}
                docType={overlay.docType || q.doc_type}
                images={images}
                categories={categories}
                overlay={overlay}
              />
            </div>
          </div>
        )}
      </div>

      <EventQuotePreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        previewRef={previewRef}
        quote={q}
        filename={`${filenameBase}.pdf`}
      />
      <UnsavedChangesDialog
        open={leavePromptOpen}
        onStay={stayOnPage}
        onDiscard={confirmLeave}
      />
    </div>
  );

  if (compact) {
    return (
      <SplitDrawerPreview
        onClose={onClose}
        ariaLabel="活動報價"
        previewCode={q.quote_no || null}
        previewRef={previewRef}
        preview={(
          <EventQuotePreview
            q={q}
            docType={overlay.docType || q.doc_type}
            images={images}
            categories={categories}
            overlay={overlay}
          />
        )}
      >
        {content}
      </SplitDrawerPreview>
    );
  }
  return content;
}
