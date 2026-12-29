import { useRef, useState } from 'react';
import { ArrowLeft, Eye, FileSignature, Loader2, Printer, Save } from 'lucide-react';
import { toast } from 'sonner';
import { AiOutputFeedbackBar } from '@/components/feedback/AiOutputFeedbackBar';
import { AppLink } from '@/components/AppLink';
import { Button } from '@/components/ui/button';
import { useApp } from '@/context/AppContext';
import { quoteEsignHostModule, quoteEsignQuery, quoteEsignReturnTo } from '@/lib/quoteInbox';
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
import { QuoteLifecyclePanel } from '../quote-shared/QuoteLifecyclePanel';
import { WebCostAnalysis } from './WebCostAnalysis';
import { fetchWebQuote } from '@/lib/quoteEsignApi';
import { isPayloadLocked, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { prefillWebQuoteForm, type PitchingQuotePrefill } from '@/lib/quotePrefillFromPitching';
import { requireQuoteProjectId } from '@/lib/quoteProjectGuard';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import { SplitDrawerPreview } from '@/components/quotation/SplitDrawerPreview';
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

interface Props {
  quote: WebQuote | null;
  /** 從 Pitching 開單時帶進來的預填值；只在新建時生效。 */
  prefill?: PitchingQuotePrefill | null;
  existingNos: string[];
  prices: PriceItem[];
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  /** 嵌在側滑抽屜時隱藏 A4 預覽與匯出，只留表單。 */
  compact?: boolean;
  onClose: () => void;
  onSave: (quote: WebQuote) => Promise<WebQuote>;
  onReplaced: (quote: WebQuote) => void;
  /** compact 抽屜：自動儲存後原地切換到簽署詳情抽屜，不離開項目頁。 */
  onSwitchToSign?: (quoteId: string) => void | Promise<void>;
}

function webEditorSnapshot(form: WebQuoteFormState, items: WebQuoteItem[]): string {
  return JSON.stringify({ form, items });
}

export function WebQuoteBuilder({
  quote,
  prefill,
  existingNos,
  prices,
  images,
  categories,
  compact = false,
  onClose,
  onSave,
  onReplaced,
  onSwitchToSign,
}: Props) {
  const { currentModule } = useApp();
  const esignHostModule = quoteEsignHostModule(currentModule);
  const esignReturnTo = quoteEsignReturnTo(currentModule);
  const [form, setFormState] = useState<WebQuoteFormState>(() => {
    const base = quote?.form || emptyWebQuoteForm(todayISO(), suggestWebQuoteNo(existingNos, todayISO()));
    return prefill ? prefillWebQuoteForm(base, prefill) : base;
  });
  const [items, setItems] = useState<WebQuoteItem[]>(() =>
    quote ? quote.items.map((item) => ({ ...item })) : [],
  );
  const [busy, setBusy] = useState<'' | 'save' | 'pdf' | 'ai' | 'sign'>('');
  const [showA4, setShowA4] = useState(false);
  const [aiSplit, setAiSplit] = useState<{ key: string; count: number } | null>(null);
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const [meta, setMeta] = useState(() => ({
    status: quote?.status || 'draft',
    version: quote?.version || 1,
    project_id: quote?.project_id || prefill?.pitchingId || null,
    invoice_no: quote?.invoice_no || null,
    receipt_no: quote?.receipt_no || null,
    invoice_trigger: quote?.invoice_trigger || 'on_completed',
    supersedes_id: quote?.supersedes_id || null,
    declined_reason: quote?.declined_reason || null,
  }));
  const previewRef = useRef<HTMLDivElement>(null);
  const [savedEditorSnapshot, setSavedEditorSnapshot] = useState(() => webEditorSnapshot(form, items));
  const formDirty = webEditorSnapshot(form, items) !== savedEditorSnapshot;
  const [relationDirty, setRelationDirty] = useState(false);
  const hasUnsavedChanges = !compact && (formDirty || relationDirty);
  const { leavePromptOpen, requestLeave, confirmLeave, stayOnPage } = useUnsavedChangesGuard(hasUnsavedChanges);
  const locked = isPayloadLocked(normalizeQuoteStatus(meta.status));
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
    status: meta.status,
    version: meta.version,
    project_id: meta.project_id?.trim() || null,
    invoice_no: meta.invoice_no,
    receipt_no: meta.receipt_no,
    invoice_trigger: meta.invoice_trigger,
    supersedes_id: meta.supersedes_id,
    declined_reason: meta.declined_reason,
  });

  const persist = async () => {
    if (!form.no.trim()) throw new Error('請填寫報價編號');
    const projectId = requireQuoteProjectId(meta.project_id);
    if (meta.project_id !== projectId) setMeta((prev) => ({ ...prev, project_id: projectId }));
    const write = async (nextForm: WebQuoteFormState) => {
      const saved = await onSave(buildPayload(nextForm, items));
      setFormState(saved.form);
      setItems(saved.items);
      setSavedEditorSnapshot(webEditorSnapshot(saved.form, saved.items));
      return saved;
    };
    try {
      return await write(form);
    } catch (saveError) {
      if (!quote && isUniqueViolation(saveError)) {
        const nextNo = suggestWebQuoteNo([...existingNos, form.no], form.date);
        return await write({ ...form, no: nextNo });
      }
      throw saveError instanceof Error ? saveError : new Error('儲存失敗');
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      await persist();
      toast.success('報價單已儲存');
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
      let id = quote?.id || '';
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

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button variant="ghost" onClick={() => requestLeave(onClose)} className="shrink-0">
            <ArrowLeft className="w-4 h-4 mr-1" />{compact ? '關閉' : '返回列表'}
          </Button>
          <span className="max-w-[260px] shrink-0 truncate text-sm font-semibold text-[#0d1a2d]" title={`${form.no} · ${form.client || '未填客戶'}`}>
            {form.no} · {form.client || '未填客戶'}
          </span>
          {!compact && quote?.id && (
            <AppLink
              module={esignHostModule}
              subModule="quote-esign"
              query={quoteEsignQuery({ kind: 'web', id: quote.id }, null, esignReturnTo)}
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
            <Button variant="outline" onClick={() => setShowA4(true)}>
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
          kind="web"
          quoteId={quote?.id}
          projectId={meta.project_id}
          webType={form.type}
          customerName={form.client}
          title={form.title}
          previewRef={previewRef}
          onOverlay={(next) => setOverlay((prev) => ({ ...prev, ...next }))}
          onDirtyChange={setRelationDirty}
          onStatus={(patch) => setMeta((prev) => ({
            ...prev,
            status: patch.status ?? prev.status,
            version: patch.version ?? prev.version,
            project_id: patch.projectId === undefined ? prev.project_id : patch.projectId,
            invoice_no: patch.invoiceNo === undefined ? prev.invoice_no : patch.invoiceNo,
            receipt_no: patch.receiptNo === undefined ? prev.receipt_no : patch.receiptNo,
          }))}
          onReplaced={async (id) => {
            const next = await fetchWebQuote(id);
            onReplaced(next);
          }}
          prepare={async () => { await persist(); }}
        />
      )}

      <div className={compact ? 'grid grid-cols-1 gap-4 items-start' : 'grid grid-cols-1 xl:grid-cols-[480px_1fr] gap-6 items-start'}>
        <aside className={`w-full min-w-0 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white overflow-hidden ${locked ? 'pointer-events-none opacity-80' : ''}`}>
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
          <QuoteSection title="4 · 成本與收益（內部）">
            <WebCostAnalysis items={items} form={form} setItems={setItems} />
          </QuoteSection>
          <QuoteSection title="5 · 過往案例（選填）">
            <EventAppendixPicker
              images={images}
              categories={categories}
              selected={form.appendix_image_ids}
              onChange={(appendix_image_ids) => setForm({ appendix_image_ids })}
            />
          </QuoteSection>
        </aside>

        {!compact && (
          <main className="min-w-0 w-full rounded-xl bg-[#ececea] p-6 overflow-auto">
            <div className="quote-preview-clean shadow-xl h-fit w-fit mx-auto">
              <WebQuotePreview
                ref={previewRef}
                form={{ ...form, doc_type: overlay.docType || form.doc_type, stamp: form.stamp || overlay.companyStamped === true }}
                items={items}
                appendixImages={appendixImages}
                overlay={overlay}
                categories={categories}
              />
            </div>
          </main>
        )}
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
        ariaLabel="開發報價"
        previewCode={form.no || null}
        previewRef={previewRef}
        preview={(
          <WebQuotePreview
            form={{
              ...form,
              doc_type: overlay.docType || form.doc_type,
              stamp: form.stamp || overlay.companyStamped === true,
            }}
            items={items}
            appendixImages={appendixImages}
            overlay={overlay}
            categories={categories}
          />
        )}
      >
        {content}
      </SplitDrawerPreview>
    );
  }
  return content;
}
