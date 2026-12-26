import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useQuotationDocs } from '@/hooks/useQuotationDocs';
import { fetchAcceptanceSyncSource } from '@/hooks/useProjectAcceptances';
import { isPayloadLocked, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { ACCEPTANCE_DOC_TYPE_ID } from '@/lib/quotationDocs';
import {
  ACCEPTANCE_PLATFORM_BY_TYPE,
  acceptanceBillingStartDate,
  acceptanceFinalAmount,
  acceptanceFreeEndDate,
  acceptanceFreeValue,
  acceptancePdfFileName,
  acceptancePlatformForType,
  acceptanceTotals,
  acceptanceWarrantyEndDate,
  buildAcceptanceStatement,
  buildFinalPaymentText,
  composeAcceptanceClient,
  formatAcceptanceAmount,
  formatDateZh,
  mergeResyncedAcceptance,
  todayISODate,
  validateAcceptanceForIssue,
  withRecalculatedTotal,
} from '@/lib/projectAcceptance';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import type { StaffContext } from '../quote-shared/QuoteLifecyclePanel';
import { exportWebQuotePdf, waitForWebQuoteImages, webQuotePdfBlob } from '@/lib/webQuotePdf';
import type {
  ProjectAcceptance,
  ProjectAcceptanceForm,
  ProjectAcceptanceItem,
} from '@/types/projectAcceptance';
import { QuoteStatusBadge } from '../quote-shared/QuoteStatusBadge';
import { QuoteSection } from '../quote-shared/QuoteSection';
import { QuoteLifecyclePanel } from '../quote-shared/QuoteLifecyclePanel';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { AcceptancePreview } from './AcceptancePreview';
import { AcceptanceUploadDialog } from './AcceptanceUploadDialog';

interface Props {
  acceptance: ProjectAcceptance;
  onSave: (
    acceptance: ProjectAcceptance,
    form: ProjectAcceptanceForm,
    sourceQuoteId?: string | null,
  ) => Promise<ProjectAcceptance>;
  onReplaced: (id: string) => Promise<void>;
  onClose: () => void;
  /** 簽署狀態或內容變更後通知外層刷新關聯驗收單卡片。 */
  onChanged?: () => void;
  /** 上傳線下簽回件並標記完成後通知外層抽屜重新載入該筆驗收單。 */
  onUploaded?: () => void;
}

const NEW_ITEM: ProjectAcceptanceItem = { title: '', bullets: '', price: 0, accepted: false };

const PROJECT_TYPE_OPTIONS: Array<{ value: keyof typeof ACCEPTANCE_PLATFORM_BY_TYPE; label: string }> = [
  { value: 'custom', label: '通用開發（custom）' },
  { value: 'erp', label: 'ERP 系統（erp）' },
  { value: 'pos', label: 'POS 系統（pos）' },
  { value: 'framer', label: 'Framer 網站（framer）' },
  { value: 'shopify', label: 'Shopify 電商（shopify）' },
  { value: 'booking', label: '線上預約系統（booking）' },
];

function pdfFooter(form: ProjectAcceptanceForm): string {
  return `BW Solution Limited  |  Acceptance No. ${form.no || '—'}`;
}

function invalidClass(invalid: boolean): string {
  return invalid ? 'border-rose-400 ring-1 ring-rose-200' : '';
}

/**
 * 驗收單編輯器 v2.0：對齊正式《項目完工與交付確認單》所有欄位、
 * 日期與金額即時推算、兩層必填校驗，
 * 以及「上傳客戶簽回照片」綁定入口；左側可展開即時 A4 預覽。
 */
export function AcceptanceBuilder({ acceptance, onSave, onReplaced, onClose, onChanged, onUploaded }: Props) {
  const [form, setForm] = useState<ProjectAcceptanceForm>(() => ({
    ...acceptance.payload,
    items: acceptance.payload.items.map((item) => ({ ...item })),
  }));
  const [sourceQuoteId, setSourceQuoteId] = useState<string | null>(acceptance.sourceQuoteId);
  const [meta, setMeta] = useState<{ status: string; version: number; quoteNo: string }>(() => ({
    status: acceptance.status,
    version: acceptance.version,
    quoteNo: acceptance.acceptanceNo,
  }));
  const [signedMethod, setSignedMethod] = useState<'online' | 'offline_upload'>(acceptance.signedMethod);
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const [busy, setBusy] = useState<'' | 'save' | 'sync' | 'pdf' | 'doc' | 'send' | 'stamp'>('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmResync, setConfirmResync] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [lifecycleKey, setLifecycleKey] = useState(0);
  const [issueAttempted, setIssueAttempted] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const docs = useQuotationDocs(acceptance.projectId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented || uploadOpen || confirmResync || document.querySelector('[role="alertdialog"]')) return;
      if (previewOpen) {
        setPreviewOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen, onClose, uploadOpen, confirmResync]);

  const status = normalizeQuoteStatus(meta.status);
  const locked = isPayloadLocked(status);
  const totals = useMemo(() => acceptanceTotals(form), [form]);
  const previewForm = useMemo<ProjectAcceptanceForm>(() => ({ ...form, total: totals.total }), [form, totals.total]);
  const displayTitle = form.title || '驗收單';
  const validation = useMemo(() => validateAcceptanceForIssue(previewForm), [previewForm]);
  const issueErrors = validation.errors;
  const issueWarnings = validation.warnings;
  const hasError = (fragment: string) =>
    issueAttempted && issueErrors.some((message) => message.includes(fragment));

  const signedDeliveryZh = formatDateZh(form.deliveryDate) || '（未填交付日期）';
  const warrantyEndZh = formatDateZh(acceptanceWarrantyEndDate(previewForm));
  const freeEndZh = formatDateZh(acceptanceFreeEndDate(previewForm));
  const billingStartZh = formatDateZh(acceptanceBillingStartDate(previewForm));
  const finalAmount = acceptanceFinalAmount(previewForm);
  const freeValue = acceptanceFreeValue(previewForm);
  const autoStatement = buildAcceptanceStatement(previewForm);
  const autoFinalText = buildFinalPaymentText({
    ...previewForm,
    showAmount: true,
    showFinalPayment: true,
    payFinal: '',
  });
  const canUploadSigned = status === 'draft' || status === 'sent' || status === 'revision';
  const uploadedOffline = signedMethod === 'offline_upload';

  const patchForm = (patch: Partial<ProjectAcceptanceForm>) => setForm((prev) => ({ ...prev, ...patch }));
  const updateClient = (company: string, person: string) =>
    setForm((prev) => ({
      ...prev,
      clientCompany: company,
      contactPerson: person,
      client: composeAcceptanceClient(company, person),
    }));
  const updateItem = (index: number, patch: Partial<ProjectAcceptanceItem>) =>
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    }));
  const addItem = () => setForm((prev) => ({ ...prev, items: [...prev.items, { ...NEW_ITEM }] }));
  const removeItem = (index: number) =>
    setForm((prev) => ({ ...prev, items: prev.items.filter((_, itemIndex) => itemIndex !== index) }));
  const moveItem = (index: number, direction: -1 | 1) =>
    setForm((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.items.length) return prev;
      const next = [...prev.items];
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, items: next };
    });
  const ensureIssueValid = (): boolean => {
    setIssueAttempted(true);
    if (issueErrors.length > 0) {
      toast.error(`驗收單資料未完整：${issueErrors[0]}${issueErrors.length > 1 ? ` 等 ${issueErrors.length} 項` : ''}`);
      return false;
    }
    return true;
  };

  const persist = async (): Promise<ProjectAcceptance> => {
    const payload = withRecalculatedTotal(form);
    const saved = await onSave(acceptance, payload, sourceQuoteId);
    setForm(payload);
    setMeta((prev) => ({ ...prev, status: saved.status, version: saved.version, quoteNo: saved.acceptanceNo }));
    onChanged?.();
    return saved;
  };

  const save = async () => {
    if (locked) return;
    const draftCheck = validateAcceptanceForIssue(form, { stage: 'draft', projectId: acceptance.projectId });
    if (draftCheck.errors.length > 0) {
      toast.error(draftCheck.errors.join('；'));
      return;
    }
    setBusy('save');
    try {
      await persist();
      toast.success('驗收單已儲存');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '儲存驗收單失敗');
    }
    setBusy('');
  };

  const resyncNow = async () => {
    if (locked) return;
    setBusy('sync');
    try {
      const source = await fetchAcceptanceSyncSource(acceptance.projectId, form.no, {
        deliveryDate: form.deliveryDate,
        warrantyStartDate: form.warrantyStartDate,
      });
      setForm((prev) => mergeResyncedAcceptance(prev, source.form));
      setSourceQuoteId(source.sourceQuoteId);
      toast.success(
        source.origin === 'quote'
          ? `已重新同步報價單${source.form.sourceQuoteNo ? ` ${source.form.sourceQuoteNo}` : ''}`
          : '此專案尚未有線上報價單，已重新同步提案資料',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '同步失敗');
    }
    setBusy('');
  };

  const exportPdf = async () => {
    if (!ensureIssueValid()) return;
    const root = previewRef.current;
    if (!root) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    setBusy('pdf');
    try {
      await waitForWebQuoteImages(root);
      await exportWebQuotePdf(
        root,
        acceptancePdfFileName(form.clientCompany || form.client, displayTitle),
        pdfFooter(previewForm),
      );
      toast.success('PDF 已匯出');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '匯出 PDF 失敗');
    }
    setBusy('');
  };

  const saveToProjectDocs = async () => {
    if (!ensureIssueValid()) return;
    const root = previewRef.current;
    if (!root) {
      toast.error('預覽尚未準備好，請稍後再試');
      return;
    }
    setBusy('doc');
    try {
      if (docs.loading) {
        toast.info('項目文件清單載入中，請稍後再試');
        setBusy('');
        return;
      }
      if (docs.error) {
        toast.error(`項目文件清單載入失敗，請重新整理後再試：${docs.error}`);
        setBusy('');
        return;
      }
      await waitForWebQuoteImages(root);
      const blob = await webQuotePdfBlob(root, pdfFooter(previewForm));
      const fileName = acceptancePdfFileName(form.clientCompany || form.client, displayTitle);
      const file = new File([blob], fileName, { type: 'application/pdf' });
      const existing = docs.rows.find(
        (row) => row.docTypeId === ACCEPTANCE_DOC_TYPE_ID && row.fileName === fileName,
      );
      if (existing) {
        // 同一份手動存檔重按時原地更新 PDF，不累積同名重複文件。
        const { error } = await docs.updateDoc(existing.id, {
          file,
          documentDate: todayISODate(),
        });
        if (error) throw new Error(error.message);
        toast.success('已更新項目文件中的驗收單 PDF');
      } else {
        const { error } = await docs.addDoc({
          docTypeId: ACCEPTANCE_DOC_TYPE_ID,
          fileName,
          fileUrl: '',
          storagePath: '',
          documentDate: todayISODate(),
          file,
        });
        if (error) throw new Error(error.message);
        toast.success('已存到項目文件（類型：驗收單）');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '存到項目文件失敗');
    }
    setBusy('');
  };

  const handleStaffContext = (context: StaffContext) => {
    const publicItems = context.dto.acceptance?.items;
    if (!publicItems || publicItems.length === 0) return;
    setForm((prev) => {
      if (prev.items.length !== publicItems.length) return prev;
      const nextItems = prev.items.map((item, index) => ({
        ...item,
        accepted: publicItems[index]?.accepted === true,
      }));
      const changed = nextItems.some((item, index) => item.accepted !== prev.items[index].accepted);
      return changed ? { ...prev, items: nextItems } : prev;
    });
  };

  const lockedNote = uploadedOffline ? (
    <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] text-sky-800">
      此驗收單已透過線下上傳簽回件完成，內容唯讀；簽回檔案已歸檔至項目文件。
    </p>
  ) : locked ? (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
      {status === 'sent' || status === 'revision'
        ? '驗收單已發出，內容只讀；如需調整請由下方簽署面板建立新版本。'
        : '此驗收單目前為只讀狀態。'}
    </p>
  ) : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex justify-end bg-[#0d1a2d]/35"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="驗收單"
        className={`relative inset-y-0 flex h-full flex-col bg-[#f7f7f5] shadow-2xl transition-[width] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          previewOpen ? 'w-[min(1740px,100vw)]' : 'w-full max-w-[min(880px,92vw)]'
        }`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setPreviewOpen((open) => !open)}
          aria-label={previewOpen ? '收起單據預覽' : '展開單據預覽'}
          aria-expanded={previewOpen}
          title={previewOpen ? '收起單據預覽' : '展開單據預覽'}
          className="group absolute inset-y-0 left-0 z-30 flex w-5 items-center justify-center bg-transparent text-[#26364a]"
        >
          <svg
            className={`block transition-transform duration-300 group-active:scale-90 ${previewOpen ? 'rotate-180' : ''}`}
            width="9"
            height="11"
            viewBox="0 0 12 14"
            aria-hidden="true"
          >
            <path d="M10 1.5 2 7l8 5.5z" fill="currentColor" />
          </svg>
        </button>

        <div className="flex h-full min-h-0 w-full">
          <section
            aria-label="單據預覽面板"
            aria-hidden={!previewOpen}
            className={`relative h-full shrink-0 overflow-hidden bg-[#ececea] transition-[width,border-color] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              previewOpen ? 'w-[860px] border-r border-[rgba(13,26,45,0.08)]' : 'w-0 border-r border-transparent'
            }`}
          >
            <div className={`flex h-full w-[860px] flex-col transition-[transform,opacity] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              previewOpen ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-6 opacity-0'
            }`}>
              <div className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] bg-[#ececea] pl-5 pr-4">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0d1a2d]">
                  <Eye size={15} className="text-teal-700" />
                  單據預覽
                </span>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    即時同步
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[11.5px]"
                    onClick={() => void exportPdf()}
                    disabled={!!busy}
                    tabIndex={previewOpen ? 0 : -1}
                  >
                    {busy === 'pdf' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1 h-3.5 w-3.5" />}
                    匯出 PDF
                  </Button>
                </div>
              </div>
              <div className="scrollbar-hide min-h-0 flex-1 overflow-auto bg-[#ececea] py-5 pl-5 pr-4">
                <div className="quote-preview-clean mx-auto" style={{ width: 794 }}>
                  <AcceptancePreview
                    form={previewForm}
                    overlay={overlay}
                    checkboxMode={status === 'customer_signed' || status === 'completed' ? 'checked' : 'blank'}
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={`scrollbar-hide min-h-0 flex-1 overflow-y-auto py-4 pl-5 pr-4 transition-colors duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              previewOpen ? 'bg-[#ececea]' : 'bg-[#f7f7f5]'
            }`}>
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2.5 shadow-sm">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={!!busy}>
          <ArrowLeft className="w-4 h-4 mr-1" />返回
        </Button>
        <span className="truncate text-[13px] font-semibold text-[#0d1a2d] max-w-[220px]">
          {form.no} · {form.clientCompany || form.client || '未填客戶'}
        </span>
        <QuoteStatusBadge status={status} />
        <span className="text-[11.5px] text-slate-500">v{meta.version}</span>
        <div className="flex-1" />
        {canUploadSigned && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUploadOpen(true)}
            disabled={!!busy}
            title="上傳客戶已簽回的紙本照片，綁定此驗收單並標記完成"
            className="text-sky-700 hover:text-sky-800"
          >
            <Upload className="w-3.5 h-3.5 mr-1" />上傳客戶簽回照片
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={() => setConfirmResync(true)} disabled={!!busy || locked} title="重新讀取主要報價單並覆蓋內容欄位">
          {busy === 'sync' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5 mr-1" />}
          重新從報價單同步
        </Button>
        <button
          type="button"
          role="switch"
          aria-checked={form.showAmount}
          onClick={() => patchForm({ showAmount: !form.showAmount })}
          disabled={!!busy || locked}
          title="總開關：關閉時預覽、PDF 與客戶線上簽署頁統一隱藏月費金額、免費贈送價值與整段開發尾款"
          className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50 ${
            form.showAmount
              ? 'border-teal-300 bg-teal-600 text-white hover:bg-teal-700'
              : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700'
          }`}
        >
          <span className={`inline-block h-3.5 w-6 rounded-full p-0.5 transition-colors ${form.showAmount ? 'bg-white/30' : 'bg-slate-200'}`}>
            <span className={`block h-2.5 w-2.5 rounded-full bg-white shadow-sm transition-transform ${form.showAmount ? 'translate-x-2.5' : ''}`} />
          </span>
          顯示金額
        </button>
        <Button variant="outline" size="sm" onClick={() => void save()} disabled={!!busy || locked}>
          {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1" />}
          儲存草稿
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setPreviewOpen((open) => !open)}
          disabled={!!busy}
          aria-pressed={previewOpen}
          className={previewOpen ? 'border-teal-300 bg-teal-50 text-teal-700' : undefined}
        >
          <Eye className="w-3.5 h-3.5 mr-1" />A4 預覽 / 匯出 PDF
        </Button>
        <Button variant="outline" size="sm" onClick={() => void saveToProjectDocs()} disabled={!!busy}>
          {busy === 'doc' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5 mr-1" />}
          存到項目文件
        </Button>
      </div>

      {lockedNote}

      {issueAttempted && issueErrors.length > 0 && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-[12.5px] text-rose-800">
          <p className="font-semibold">正式匯出／發送前請先補齊以下必填項目：</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {issueErrors.map((message) => <li key={message}>{message}</li>)}
          </ul>
        </div>
      )}
      {issueWarnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-800">
          <p className="font-semibold">提醒（不阻擋匯出／發送，請核對）：</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {issueWarnings.map((message) => <li key={message}>{message}</li>)}
          </ul>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[rgba(13,26,45,0.08)] bg-white">
        <fieldset disabled={locked} className="min-w-0 space-y-0">
          <QuoteSection title="1 · 基本資料（對齊確認單兩欄表）">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>服務提供方 <span className="text-rose-600">*</span></span>
                <Input
                  className={invalidClass(hasError('服務提供方'))}
                  value={form.providerName}
                  onChange={(event) => patchForm({ providerName: event.target.value })}
                  placeholder="BW Solution Limited"
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>驗收單編號 <span className="text-rose-600">*</span></span>
                <Input value={form.no} onChange={(event) => patchForm({ no: event.target.value })} placeholder="ACC-YYMM-001" />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>客戶公司名稱（純公司名，不含聯絡人）<span className="text-rose-600">*</span></span>
                <Input
                  className={invalidClass(hasError('客戶公司名稱'))}
                  value={form.clientCompany}
                  onChange={(event) => updateClient(event.target.value, form.contactPerson)}
                  placeholder="例：富興行"
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>聯絡人（選填；基本資料表顯示為「公司 - 聯絡人」）</span>
                <Input
                  value={form.contactPerson}
                  onChange={(event) => updateClient(form.clientCompany, event.target.value)}
                  placeholder="例：Bobo Lui"
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>聯絡方式（電話／電郵）</span>
                <Input
                  value={form.contact}
                  onChange={(event) => patchForm({ contact: event.target.value })}
                  placeholder="例：6605 6805"
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>項目名稱 <span className="text-rose-600">*</span></span>
                <Input
                  className={invalidClass(issueAttempted && issueErrors.includes('請填寫項目名稱'))}
                  aria-invalid={(issueAttempted && issueErrors.includes('請填寫項目名稱')) || undefined}
                  value={form.title}
                  onChange={(event) => patchForm({ title: event.target.value })}
                  placeholder="例：進銷存系統開發（ERP 系統）"
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>合約單號（來源報價單編號）</span>
                <Input value={form.sourceQuoteNo} onChange={(event) => patchForm({ sourceQuoteNo: event.target.value })} placeholder="QUO2611" />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>系統類型（對應平台形式與預設保用月數）</span>
                <select
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-500"
                  value={form.projectType}
                  onChange={(event) => {
                    const nextType = event.target.value;
                    const profile = acceptancePlatformForType(nextType);
                    patchForm({
                      projectType: nextType,
                      platformDesc: profile.platformDesc,
                      warrantyMonths: profile.warrantyMonths,
                    });
                  }}
                >
                  {PROJECT_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[12px] text-slate-600 sm:col-span-2">
                <span>平台形式說明（引言括號；可手動覆寫）</span>
                <Input value={form.platformDesc} onChange={(event) => patchForm({ platformDesc: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>完整交付日期 <span className="text-rose-600">*</span></span>
                <Input
                  type="date"
                  className={invalidClass(hasError('完整交付日期'))}
                  value={form.deliveryDate}
                  onChange={(event) => {
                    const nextDate = event.target.value;
                    setForm((prev) => ({
                      ...prev,
                      deliveryDate: nextDate,
                      warrantyStartDate:
                        !prev.warrantyStartDate || prev.warrantyStartDate === prev.deliveryDate
                          ? nextDate
                          : prev.warrantyStartDate,
                    }));
                  }}
                />
                <span className="block text-[11px] text-slate-400">顯示為「{signedDeliveryZh}」；保用／免費月費／起收日期均由此外推</span>
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>保用起算日（預設跟隨交付日）</span>
                <Input type="date" value={form.warrantyStartDate} onChange={(event) => patchForm({ warrantyStartDate: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>保用月數（0 = 不顯示系統保用期段落）</span>
                <Input
                  type="number"
                  min={0}
                  className="text-right"
                  value={form.warrantyMonths === 0 ? '' : form.warrantyMonths}
                  placeholder="0"
                  onChange={(event) => patchForm({ warrantyMonths: Math.max(0, Math.floor(Number(event.target.value) || 0)) })}
                />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>負責 PM（內部追蹤用）</span>
                <Input value={form.pm} onChange={(event) => patchForm({ pm: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600 sm:col-span-2">
                <span>項目概述（內部參考，不佔紙本確認單版面）</span>
                <Textarea rows={2} value={form.brief} onChange={(event) => patchForm({ brief: event.target.value })} placeholder="項目背景、交付範圍摘要…" />
              </label>
            </div>
          </QuoteSection>

          <QuoteSection
            title="2 · 交付項目確認（逐項勾選清單）"
            action={
              <button
                type="button"
                onClick={addItem}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-teal-700 hover:text-teal-800"
              >
                <Plus className="w-3.5 h-3.5" />新增項目
              </button>
            }
          >
            <p className="mb-3 text-[11.5px] text-slate-500">
              每一條主項顯示為 <code className="rounded bg-slate-100 px-1">• [  ] 1. 項目名稱</code>，其細項以圓點縮排。線下匯出固定為空白方框；客戶在線上簽署頁逐項勾選確認。
            </p>
            <div className="space-y-3">
              {form.items.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-[12.5px] text-slate-400">
                  尚未有交付項目。按右上「新增項目」，或按「重新從報價單同步」帶入。
                </p>
              )}
              {form.items.map((item, index) => (
                <div key={index} className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-[#fafafa] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-5 shrink-0 text-center text-[11.5px] font-semibold text-slate-400">#{index + 1}</span>
                    <Input
                      className={`min-w-[200px] flex-1 bg-white font-medium ${invalidClass(issueAttempted && !item.title.trim() && (hasError('每個交付項目') || hasError('至少需要')))}`}
                      placeholder="交付項目名稱"
                      value={item.title}
                      onChange={(event) => updateItem(index, { title: event.target.value })}
                    />
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11.5px] text-slate-500">HK$</span>
                      <Input
                        type="number"
                        className="w-28 bg-white text-right"
                        value={item.price === 0 ? '' : item.price}
                        placeholder="0"
                        title="內部單項金額；對客顯示受「顯示金額」總開關控制"
                        onChange={(event) => updateItem(index, { price: Math.max(0, Number(event.target.value) || 0) })}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveItem(index, -1)}
                        disabled={index === 0}
                        title="上移"
                        className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-teal-700 disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveItem(index, 1)}
                        disabled={index === form.items.length - 1}
                        title="下移"
                        className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-teal-700 disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(index)}
                        title="刪除項目"
                        className="rounded p-1.5 text-slate-400 hover:bg-white hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <Textarea
                    className="mt-2 bg-white text-[12.5px]"
                    rows={3}
                    placeholder="交付細項，每行一項（以 ○ 縮排輸出）"
                    value={item.bullets}
                    onChange={(event) => updateItem(index, { bullets: event.target.value })}
                  />
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      className="bg-white text-[12px]"
                      placeholder="技術規格附註（對客可見，淺灰小字，選填）"
                      value={item.spec_note || ''}
                      onChange={(event) => updateItem(index, { spec_note: event.target.value })}
                    />
                    <Input
                      className="bg-white text-[12px]"
                      placeholder="驗收備註（對客可見，淺灰小字，選填）"
                      value={item.acceptance_note || ''}
                      onChange={(event) => updateItem(index, { acceptance_note: event.target.value })}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-[12.5px]">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">內部金額計算</p>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">項目小計</span>
                <span className="font-medium">HKD ${formatAcceptanceAmount(totals.subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">折扣</span>
                <span className="flex items-center gap-1.5">
                  <select
                    className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[12px]"
                    value={form.discountType}
                    onChange={(event) => patchForm({ discountType: event.target.value === 'amount' ? 'amount' : 'percent' })}
                  >
                    <option value="percent">%</option>
                    <option value="amount">HK$</option>
                  </select>
                  <Input
                    type="number"
                    className="h-8 w-24 text-right"
                    value={form.discountValue === 0 ? '' : form.discountValue}
                    onChange={(event) => patchForm({ discountValue: Math.max(0, Number(event.target.value) || 0) })}
                  />
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-2 font-semibold text-[#0d1a2d]">
                <span>合約總額（扣折扣後）{form.showAmount ? '' : ' · 目前對客隱藏金額'}</span>
                <span>HKD ${formatAcceptanceAmount(totals.total)}</span>
              </div>
            </div>
          </QuoteSection>

          <QuoteSection title="3 · 保用與月費條款（即時換算日期）">
            <div className="space-y-3">
              <div className="rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2.5 text-[12px] leading-relaxed text-slate-700">
                {form.warrantyMonths > 0 ? (
                  warrantyEndZh ? (
                    <p>
                      <span className="font-semibold text-[#0d1a2d]">系統保用期：</span>
                      自 {formatDateZh(form.warrantyStartDate || form.deliveryDate)} 起約 {form.warrantyMonths} 個月，至{' '}
                      <span className="font-semibold text-teal-700">{warrantyEndZh}</span> 止（自動推算，不儲存）。
                    </p>
                  ) : (
                    <p className="text-amber-700">請先填寫合法的完整交付日期，才能推算保用結束日。</p>
                  )
                ) : (
                  <p>保用月數為 0：預覽與 PDF 不顯示「系統保用期」段落，後續條號自動重編。</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>月費（HK$／月；0 = 不顯示月費方案）</span>
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={form.monthly === 0 ? '' : form.monthly}
                    placeholder="0"
                    onChange={(event) => patchForm({ monthly: Math.max(0, Number(event.target.value) || 0) })}
                  />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>免費贈送月數（0 = 無贈送期）</span>
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={form.freeMonths === 0 ? '' : form.freeMonths}
                    placeholder="0"
                    onChange={(event) => patchForm({ freeMonths: Math.max(0, Math.floor(Number(event.target.value) || 0)) })}
                  />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>合約期（年）{form.monthly > 0 ? <span className="text-rose-600"> *</span> : null}</span>
                  <Input
                    type="number"
                    min={1}
                    className={`text-right ${invalidClass(hasError('合約年期'))}`}
                    value={form.years === 0 ? '' : form.years}
                    placeholder="3"
                    onChange={(event) => patchForm({ years: Math.max(0, Math.floor(Number(event.target.value) || 0)) })}
                  />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>月費繳付方式</span>
                  <Input value={form.payMonthly} onChange={(event) => patchForm({ payMonthly: event.target.value })} placeholder="每年預繳" />
                </label>
              </div>

              <label className="block space-y-1 text-[12px] text-slate-600">
                <span>月費包含服務與技術支援說明（顯示於二.3；留空則隱藏）</span>
                <Textarea
                  rows={3}
                  value={form.monthlyDesc}
                  onChange={(event) => patchForm({ monthlyDesc: event.target.value })}
                  placeholder="例：雲端托管、數據每日備份、系統更新、4 小時內回應…"
                />
              </label>

              <div className="rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2.5 text-[12px] leading-relaxed text-slate-700">
                {form.monthly > 0 ? (
                  <div className="space-y-1">
                    <p>
                      <span className="font-semibold text-[#0d1a2d]">月費方案即時預覽：</span>
                      {form.freeMonths > 0 ? (
                        <>
                          首 {form.freeMonths} 個月免費贈送（{signedDeliveryZh} 至{' '}
                          <span className="font-semibold text-teal-700">{freeEndZh || '（需合法交付日期）'}</span> 止
                          {form.showAmount ? `，價值 HKD $${formatAcceptanceAmount(freeValue)}` : ''}）；定期月費自第{' '}
                          {form.freeMonths + 1} 個月起，即{' '}
                          <span className="font-semibold text-teal-700">{billingStartZh || '（需合法交付日期）'}</span> 起收取。
                        </>
                      ) : (
                        <>
                          無免費贈送期：定期月費自交付上線日（{signedDeliveryZh}）起收取。
                        </>
                      )}{' '}
                      按合約條款「{form.payMonthly || '每年預繳'}」，直至 {form.years} 年合約期滿。
                    </p>
                    <p className="text-[11.5px] text-slate-500">
                      {form.showAmount
                        ? `對客顯示：月費 HKD $${formatAcceptanceAmount(form.monthly)}/月；免費贈送價值 HKD $${formatAcceptanceAmount(freeValue)}。`
                        : '「顯示金額」已關閉：月費金額與免費贈送價值不會顯示於對客版面（月數、日期與服務說明照常顯示）。'}
                    </p>
                  </div>
                ) : (
                  <p>月費為 0：預覽不顯示月費服務方案與月費包含服務段落。</p>
                )}
              </div>
            </div>
          </QuoteSection>

          <QuoteSection title="4 · 開發尾款設定（受「顯示金額」總開關控制）">
            <div className="space-y-3">
              {!form.showAmount && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                  「顯示金額」已關閉：整段開發尾款支付說明、月費金額與免費贈送價值都不會出現在預覽、PDF 或客戶簽署頁；下列金額仍保留在內部表單。
                </p>
              )}
              <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700">
                <input
                  type="checkbox"
                  checked={form.showFinalPayment}
                  disabled={!form.showAmount}
                  onChange={(event) => patchForm({ showFinalPayment: event.target.checked })}
                />
                顯示「開發尾款支付說明」段落（需先開啟上方「顯示金額」）
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>尾款比例（1–100%）</span>
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    className="text-right"
                    value={form.finalPercent === 0 ? '' : form.finalPercent}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      patchForm({ finalPercent: Number.isFinite(next) ? Math.min(100, Math.max(1, next)) : 30 });
                    }}
                  />
                </label>
                <label className="space-y-1 text-[12px] text-slate-600">
                  <span>自訂尾款金額（HK$；空白或 0 = 按比例自動計算）</span>
                  <Input
                    type="number"
                    min={0}
                    className="text-right"
                    value={form.finalAmountOverride === 0 ? '' : form.finalAmountOverride}
                    placeholder={`自動：${formatAcceptanceAmount(Math.round((totals.total * form.finalPercent) / 100))}`}
                    onChange={(event) => patchForm({ finalAmountOverride: Math.max(0, Number(event.target.value) || 0) })}
                  />
                </label>
                <div className="rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2 text-[12px] leading-relaxed text-slate-700">
                  <p>
                    合約總額 <span className="font-semibold">HKD ${formatAcceptanceAmount(totals.total)}</span>
                    {' × '}
                    {form.finalPercent}% ={' '}
                    <span className="font-semibold text-teal-700">HKD ${formatAcceptanceAmount(finalAmount)}</span>
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-slate-500">
                    {form.finalAmountOverride > 0
                      ? `使用自訂尾款金額（自動比例計算為 HKD $${formatAcceptanceAmount(Math.round((totals.total * form.finalPercent) / 100))}）`
                      : '自動計算（四捨五入至整數）'}
                    {form.showAmount && form.showFinalPayment && finalAmount > 0 ? '' : ' · 目前不顯示尾款段落'}
                  </p>
                </div>
              </div>
              <label className="block space-y-1 text-[12px] text-slate-600">
                <span>自訂尾款說明文案（留空 = 自動使用下方模板即時組裝）</span>
                <Textarea
                  rows={3}
                  value={form.payFinal}
                  onChange={(event) => patchForm({ payFinal: event.target.value })}
                  placeholder={autoFinalText}
                />
              </label>
              <div className="rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                <span className="font-semibold text-[#0d1a2d]">目前預覽文案：</span>
                {form.showAmount && form.showFinalPayment && finalAmount > 0 ? (form.payFinal.trim() || autoFinalText) : '（不顯示尾款段落；下一節「客戶簽署確認」自動重編為前一章號）'}
              </div>
            </div>
          </QuoteSection>

          <QuoteSection title="5 · 客戶確認聲明與印章">
            <div className="space-y-3">
              <label className="block space-y-1 text-[12px] text-slate-600">
                <span>確認聲明（留空 = 依實際顯示的保用期／月費／尾款子句自動組裝，可手動覆寫）</span>
                <Textarea
                  rows={4}
                  value={form.acceptanceStatement}
                  onChange={(event) => patchForm({ acceptanceStatement: event.target.value })}
                  placeholder={autoStatement}
                />
              </label>
              <div className="rounded-lg border border-slate-200 bg-[#fafafa] px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
                <span className="font-semibold text-[#0d1a2d]">目前預覽聲明：</span>
                {form.acceptanceStatement.trim() || autoStatement}
              </div>
              <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                <input type="checkbox" checked={form.stamp} onChange={(event) => patchForm({ stamp: event.target.checked })} />
                預覽時顯示公司章（僅線上補章流程；預設紙本為客戶單方簽署）
              </label>
              <p className="text-[11.5px] leading-relaxed text-slate-500">
                簽署區抬頭固定使用純公司名「For and on behalf of {form.clientCompany || '（客戶公司名稱）'}」，不重複顯示聯絡人或電話。
              </p>
            </div>
          </QuoteSection>
        </fieldset>
      </div>

      <QuoteLifecyclePanel
        key={lifecycleKey}
        kind="acceptance"
        quoteId={acceptance.id}
        customerName={form.clientCompany || form.client}
        title={displayTitle}
        previewRef={previewRef}
        onOverlay={(next) => setOverlay((prev) => ({ ...prev, ...next }))}
        onContext={handleStaffContext}
        onStatus={(patch) => {
          setMeta((prev) => ({
            ...prev,
            status: patch.status ?? prev.status,
            version: patch.version ?? prev.version,
            quoteNo: patch.quoteNo ?? prev.quoteNo,
          }));
          onChanged?.();
        }}
        onReplaced={async (id) => {
          await onReplaced(id);
        }}
        prepare={async () => {
          if (!ensureIssueValid()) {
            throw new Error('驗收單資料未完整，請先修正上方標示的必填欄位');
          }
          await persist();
        }}
      />

      {/* 只為 PDF 匯出、存到項目文件與補章回傳而存在的離屏 A4 預覽。 */}
      <div aria-hidden="true" className="pointer-events-none fixed left-[-12000px] top-0">
        <AcceptancePreview
          ref={previewRef}
          form={previewForm}
          overlay={overlay}
          checkboxMode={status === 'customer_signed' || status === 'completed' ? 'checked' : 'blank'}
        />
      </div>

      {/* 上傳客戶簽回照片：鎖定綁定目前編輯中的驗收單 */}
      <AcceptanceUploadDialog
        open={uploadOpen}
        projectId={acceptance.projectId}
        initialMode="bind"
        lockedAcceptanceId={acceptance.id}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => {
          setMeta((prev) => ({ ...prev, status: 'completed' }));
          setSignedMethod('offline_upload');
          setLifecycleKey((key) => key + 1);
          setIssueAttempted(false);
          onUploaded?.();
          onChanged?.();
        }}
      />

      <QuoteConfirmDialog
        open={confirmResync}
        title="重新從報價單同步？"
        description="將以主要報價單的內容覆蓋目前的客戶資料、項目概述、交付明細與條款；驗收單編號、日期、金額開關、印章、手動尾款設定與驗收聲明會保留。儲存前不會寫入資料庫。"
        confirmLabel="覆蓋並同步"
        tone="default"
        onConfirm={() => {
          setConfirmResync(false);
          void resyncNow();
        }}
        onClose={() => setConfirmResync(false)}
      />
    </div>
            </div>
          </section>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
