import { useMemo, useRef, useState } from 'react';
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
  X,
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
  acceptancePdfFileName,
  acceptanceTotals,
  mergeResyncedAcceptance,
  todayISODate,
  withRecalculatedTotal,
} from '@/lib/projectAcceptance';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import { fmt } from '@/lib/webQuoteTemplates';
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
}

const NEW_ITEM: ProjectAcceptanceItem = { title: '', bullets: '', price: 0, accepted: true };

function pdfFooter(form: ProjectAcceptanceForm): string {
  return `BW Solution Limited  |  Acceptance No. ${form.no || '—'}`;
}

/**
 * 驗收單編輯器：基本資訊、金額開關、重新同步、交付明細、條款與驗收聲明、PDF 匯出、
 * 存到項目文件，以及內嵌的線上簽署面板（與報價單共用 QuoteLifecyclePanel）。
 */
export function AcceptanceBuilder({ acceptance, onSave, onReplaced, onClose, onChanged }: Props) {
  const [form, setForm] = useState<ProjectAcceptanceForm>(() => ({ ...acceptance.payload, items: acceptance.payload.items.map((item) => ({ ...item })) }));
  const [sourceQuoteId, setSourceQuoteId] = useState<string | null>(acceptance.sourceQuoteId);
  const [meta, setMeta] = useState<{ status: string; version: number; quoteNo: string }>(() => ({
    status: acceptance.status,
    version: acceptance.version,
    quoteNo: acceptance.acceptanceNo,
  }));
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const [busy, setBusy] = useState<'' | 'save' | 'sync' | 'pdf' | 'doc' | 'send' | 'stamp'>('');
  const [showPreview, setShowPreview] = useState(false);
  const [confirmResync, setConfirmResync] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const docs = useQuotationDocs(acceptance.projectId);

  const status = normalizeQuoteStatus(meta.status);
  const locked = isPayloadLocked(status);
  const totals = useMemo(() => acceptanceTotals(form), [form]);
  const previewForm = useMemo<ProjectAcceptanceForm>(() => ({ ...form, total: totals.total }), [form, totals.total]);
  const displayTitle = form.title || '驗收單';

  const patchForm = (patch: Partial<ProjectAcceptanceForm>) => setForm((prev) => ({ ...prev, ...patch }));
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
        acceptancePdfFileName(form.client, displayTitle),
        pdfFooter(previewForm),
      );
      toast.success('PDF 已匯出');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '匯出 PDF 失敗');
    }
    setBusy('');
  };

  const saveToProjectDocs = async () => {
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
      const fileName = acceptancePdfFileName(form.client, displayTitle);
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

  const lockedNote = locked ? (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
      驗收單已發出，內容只讀；如需調整請由下方簽署面板建立新版本。
    </p>
  ) : null;

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2.5 shadow-sm">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={!!busy}>
          <ArrowLeft className="w-4 h-4 mr-1" />返回
        </Button>
        <span className="truncate text-[13px] font-semibold text-[#0d1a2d] max-w-[220px]">
          {form.no} · {form.client || '未填客戶'}
        </span>
        <QuoteStatusBadge status={status} />
        <span className="text-[11.5px] text-slate-500">v{meta.version}</span>
        <div className="flex-1" />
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
          title="決定預覽、PDF 與客戶線上簽署頁是否顯示金額與付款摘要"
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
          儲存
        </Button>
        <Button variant="outline" size="sm" onClick={() => setShowPreview(true)} disabled={!!busy}>
          <Eye className="w-3.5 h-3.5 mr-1" />A4 預覽 / 匯出 PDF
        </Button>
        <Button variant="outline" size="sm" onClick={() => void saveToProjectDocs()} disabled={!!busy}>
          {busy === 'doc' ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <FolderOpen className="w-3.5 h-3.5 mr-1" />}
          存到項目文件
        </Button>
      </div>

      {lockedNote}

      <div className="overflow-hidden rounded-xl border border-[rgba(13,26,45,0.08)] bg-white">
        <fieldset disabled={locked} className="min-w-0 space-y-0">
          <QuoteSection title="1 · 基本資訊">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>驗收單編號</span>
                <Input value={form.no} onChange={(event) => patchForm({ no: event.target.value })} placeholder="ACC-YYMM-001" />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>來源報價單號</span>
                <Input value={form.sourceQuoteNo} onChange={(event) => patchForm({ sourceQuoteNo: event.target.value })} placeholder="QUO2612-001" />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>客戶名稱</span>
                <Input value={form.client} onChange={(event) => patchForm({ client: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>聯絡人</span>
                <Input value={form.contact} onChange={(event) => patchForm({ contact: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>負責 PM</span>
                <Input value={form.pm} onChange={(event) => patchForm({ pm: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>驗收單標題</span>
                <Input value={form.title} onChange={(event) => patchForm({ title: event.target.value })} placeholder="例：官方網站開發項目" />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>交付／驗收日期</span>
                <Input type="date" value={form.deliveryDate} onChange={(event) => patchForm({ deliveryDate: event.target.value })} />
              </label>
              <label className="space-y-1 text-[12px] text-slate-600">
                <span>保養起算日</span>
                <Input type="date" value={form.warrantyStartDate} onChange={(event) => patchForm({ warrantyStartDate: event.target.value })} />
              </label>
            </div>
          </QuoteSection>

          <QuoteSection title="2 · 項目概述">
            <Textarea rows={3} value={form.brief} onChange={(event) => patchForm({ brief: event.target.value })} placeholder="項目背景、交付範圍摘要…" />
          </QuoteSection>

          <QuoteSection
            title="3 · 交付功能明細"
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
              {form.showAmount ? '對客將顯示金額欄與合約總額。' : '目前對客隱藏金額；金額仍保留在內部表單供日後開啟顯示。'}
            </p>
            <div className="space-y-3">
              {form.items.length === 0 && (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-[12.5px] text-slate-400">
                  尚未有交付項目。可按右上「新增項目」，或「重新從報價單同步」。
                </p>
              )}
              {form.items.map((item, index) => (
                <div key={index} className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-[#fafafa] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      className="min-w-[200px] flex-1 bg-white font-medium"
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
                    placeholder="交付細項，每行一項"
                    value={item.bullets}
                    onChange={(event) => updateItem(index, { bullets: event.target.value })}
                  />
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input
                      className="bg-white text-[12px]"
                      placeholder="技術規格（對客可見，選填）"
                      value={item.spec_note || ''}
                      onChange={(event) => updateItem(index, { spec_note: event.target.value })}
                    />
                    <Input
                      className="bg-white text-[12px]"
                      placeholder="單項驗收備註（選填）"
                      value={item.acceptance_note || ''}
                      onChange={(event) => updateItem(index, { acceptance_note: event.target.value })}
                    />
                  </div>
                  <label className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.accepted !== false}
                      onChange={(event) => updateItem(index, { accepted: event.target.checked })}
                    />
                    已交付並通過驗收
                  </label>
                </div>
              ))}
            </div>

            {form.showAmount && (
              <div className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-[12.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">項目小計</span>
                  <span className="font-medium">{fmt(totals.subtotal)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">折扣（對客顯示：合約總額摘要）</span>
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
                  <span>合約總額</span>
                  <span>{fmt(totals.total)}</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="space-y-1 text-[12px] text-slate-600">
                    <span>月費（HK$／月，選填）</span>
                    <Input
                      type="number"
                      className="h-8 text-right"
                      value={form.monthly === 0 ? '' : form.monthly}
                      onChange={(event) => patchForm({ monthly: Math.max(0, Number(event.target.value) || 0) })}
                    />
                  </label>
                  <label className="space-y-1 text-[12px] text-slate-600">
                    <span>尾款說明（僅顯示金額時出現）</span>
                    <Input value={form.payFinal} onChange={(event) => patchForm({ payFinal: event.target.value })} />
                  </label>
                </div>
              </div>
            )}
          </QuoteSection>

          <QuoteSection title="4 · 交付與保養條款／驗收聲明">
            <div className="space-y-3">
              <label className="block space-y-1 text-[12px] text-slate-600">
                <span>交付與保養條款</span>
                <Textarea rows={5} value={form.delivery} onChange={(event) => patchForm({ delivery: event.target.value })} />
              </label>
              <label className="block space-y-1 text-[12px] text-slate-600">
                <span>驗收確認聲明</span>
                <Textarea rows={4} value={form.acceptanceStatement} onChange={(event) => patchForm({ acceptanceStatement: event.target.value })} />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-600">
                <input type="checkbox" checked={form.stamp} onChange={(event) => patchForm({ stamp: event.target.checked })} />
                預覽時顯示公司章
              </label>
            </div>
          </QuoteSection>
        </fieldset>
      </div>

      <QuoteLifecyclePanel
        kind="acceptance"
        quoteId={acceptance.id}
        customerName={form.client}
        title={displayTitle}
        previewRef={previewRef}
        onOverlay={(next) => setOverlay((prev) => ({ ...prev, ...next }))}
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
          await persist();
        }}
      />

      {showPreview && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0d1a2d]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="驗收單 A4 預覽"
          onMouseDown={() => setShowPreview(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-[900px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#0d1a2d]">
                  A4 預覽 · {form.showAmount ? '顯示金額' : '隱藏金額'}
                </p>
                <p className="text-[11.5px] text-slate-500">所見即所得，PDF 以此版面輸出</p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => void exportPdf()} disabled={!!busy}>
                  {busy === 'pdf' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1 h-3.5 w-3.5" />}
                  匯出 PDF
                </Button>
                <button
                  type="button"
                  onClick={() => setShowPreview(false)}
                  aria-label="關閉預覽"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#0d1a2d]"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#ececea] p-6">
              <div className="quote-preview-clean mx-auto w-fit shadow-xl">
                <AcceptancePreview form={previewForm} overlay={overlay} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 只為 PDF 匯出、存到項目文件與補章回傳而存在的離屏 A4 預覽。 */}
      <div aria-hidden="true" className="pointer-events-none fixed left-[-12000px] top-0">
        <AcceptancePreview ref={previewRef} form={previewForm} overlay={overlay} />
      </div>

      <QuoteConfirmDialog
        open={confirmResync}
        title="重新從報價單同步？"
        description="將以主要報價單的內容覆蓋目前的客戶資料、項目概述、交付明細與條款；驗收單編號、日期、金額開關、印章與驗收聲明會保留。儲存前不會寫入資料庫。"
        confirmLabel="覆蓋並同步"
        tone="default"
        onConfirm={() => {
          setConfirmResync(false);
          void resyncNow();
        }}
        onClose={() => setConfirmResync(false)}
      />
    </div>
  );
}
