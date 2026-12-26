import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useProjectAcceptances } from '@/hooks/useProjectAcceptances';
import { useQuotationDocs } from '@/hooks/useQuotationDocs';
import {
  ACCEPTANCE_UPLOAD_ACCEPT,
  acceptanceUploadFileKind,
  prepareAcceptanceUploadFile,
  validateAcceptanceUploadFiles,
} from '@/lib/acceptanceUploadPdf';
import { ACCEPTANCE_DOC_TYPE_ID, formatFileSize } from '@/lib/quotationDocs';
import { QUOTE_STATUS_LABEL, type QuoteKind } from '@/lib/quoteEsign';
import { quotePublic } from '@/lib/quoteEsignApi';
import { todayISODate } from '@/lib/projectAcceptance';
import type { ProjectAcceptance } from '@/types/projectAcceptance';

export type AcceptanceUploadMode = 'independent' | 'bind';

interface Props {
  open: boolean;
  /** quotation_client_project.id（僅開發項目的 confirmed / closed 專案會渲染入口）。 */
  projectId: string;
  /** 預設模式；由 AcceptanceBuilder 進入時應傳 bind 並帶 lockedAcceptanceId。 */
  initialMode?: AcceptanceUploadMode;
  /** 鎖定綁定某筆既有系統驗收單（編輯器「上傳客戶簽回件」入口）。 */
  lockedAcceptanceId?: string | null;
  initialAcceptanceId?: string | null;
  onClose: () => void;
  onUploaded?: (result: { mode: AcceptanceUploadMode; docId: string; acceptanceId?: string | null }) => void;
}

const BINDABLE_STATUSES = new Set(['draft', 'sent', 'revision']);

function isBindable(acceptance: ProjectAcceptance): boolean {
  return BINDABLE_STATUSES.has(acceptance.status);
}

/**
 * 上傳驗收單對話框（雙模式）：
 * - 模式 A：獨立上傳已簽驗收單 → 歸檔項目文件（類型：驗收單）。
 * - 模式 B：上傳並綁定既有系統驗收單 → 同一檔案歸檔後呼叫 staff_attach_signed_upload 標記完成。
 * 多張實拍圖片在前端以 jsPDF 合成單一多頁 A4 PDF 後才上傳。
 */
export function AcceptanceUploadDialog({
  open,
  projectId,
  initialMode = 'independent',
  lockedAcceptanceId = null,
  initialAcceptanceId = null,
  onClose,
  onUploaded,
}: Props) {
  const docs = useQuotationDocs(open ? projectId : undefined);
  const acceptancesState = useProjectAcceptances(open ? projectId : null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<AcceptanceUploadMode>('independent');
  const [targetId, setTargetId] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [documentDate, setDocumentDate] = useState(todayISODate());
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState<'' | 'prepare' | 'upload' | 'attach'>('');

  const bindable = useMemo(
    () => acceptancesState.acceptances.filter(isBindable),
    [acceptancesState.acceptances],
  );
  const locked = Boolean(lockedAcceptanceId);
  const onlyImages = files.length > 0 && files.every((file) => acceptanceUploadFileKind(file) === 'image');
  const singlePdf = files.length === 1 && acceptanceUploadFileKind(files[0]) === 'pdf';

  useEffect(() => {
    if (!open) return;
    setMode(locked ? 'bind' : initialMode);
    setTargetId(locked ? lockedAcceptanceId || '' : initialAcceptanceId || '');
    setFiles([]);
    setDocumentDate(todayISODate());
    setDragOver(false);
    setBusy('');
    if (inputRef.current) inputRef.current.value = '';
  }, [open, locked, lockedAcceptanceId, initialMode, initialAcceptanceId]);

  useEffect(() => {
    if (!open || mode !== 'bind') return;
    if (locked) {
      if (targetId !== lockedAcceptanceId) setTargetId(lockedAcceptanceId || '');
      return;
    }
    if (targetId && bindable.some((item) => item.id === targetId)) return;
    setTargetId(bindable[0]?.id || '');
  }, [open, mode, locked, lockedAcceptanceId, targetId, bindable]);

  useEffect(() => {
    if (!files.length) {
      setPreviews([]);
      return;
    }
    const urls = files.map((file) => (acceptanceUploadFileKind(file) === 'image' ? URL.createObjectURL(file) : ''));
    setPreviews(urls);
    return () => {
      urls.forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, [files]);

  if (!open) return null;

  const targetAcceptance = bindable.find((item) => item.id === targetId)
    || (locked ? acceptancesState.acceptances.find((item) => item.id === lockedAcceptanceId) : null)
    || null;
  const bindAllowed = locked || bindable.length > 0;

  const addFiles = (incoming: File[]) => {
    if (!incoming.length || busy) return;
    const incomingKinds = incoming.map((file) => acceptanceUploadFileKind(file));
    if (incoming.length === 1 && incomingKinds[0] === 'pdf') {
      const error = validateAcceptanceUploadFiles(incoming);
      if (error) {
        toast.error(error);
        return;
      }
      setFiles(incoming);
      return;
    }
    const next = [...files, ...incoming];
    const error = validateAcceptanceUploadFiles(next);
    if (error) {
      toast.error(error);
      return;
    }
    setFiles(next);
  };

  const removeFile = (index: number) => setFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
  const moveFile = (index: number, direction: -1 | 1) =>
    setFiles((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const switchMode = (next: AcceptanceUploadMode) => {
    if (locked || busy) return;
    if (next === 'bind' && !bindAllowed) {
      toast.error('此專案沒有可綁定的未完成驗收單，請使用獨立上傳');
      return;
    }
    setMode(next);
  };

  const submit = async () => {
    if (busy) return;
    const fileError = validateAcceptanceUploadFiles(files);
    if (fileError) {
      toast.error(fileError);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) {
      toast.error('請填寫驗收／簽署日期');
      return;
    }
    if (mode === 'bind') {
      if (!targetId || !targetAcceptance) {
        toast.error('請選擇要綁定的系統驗收單');
        return;
      }
      if (!isBindable(targetAcceptance)) {
        toast.error('只有草稿、已發送或待修改的驗收單可以綁定線下簽回件');
        return;
      }
    }
    let prepared: File;
    try {
      setBusy('prepare');
      prepared = await prepareAcceptanceUploadFile(files);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '檔案處理失敗');
      setBusy('');
      return;
    }
    setBusy('upload');
    const added = await docs.addDoc({
      docTypeId: ACCEPTANCE_DOC_TYPE_ID,
      fileName: prepared.name,
      fileUrl: '',
      storagePath: '',
      documentDate,
      expiryDate: null,
      file: prepared,
    });
    if (added.error || !added.data) {
      toast.error(added.error?.message || '上傳驗收單失敗');
      setBusy('');
      return;
    }
    const docId = added.data.id;
    if (mode === 'bind') {
      setBusy('attach');
      try {
        await quotePublic<{ status: string }>({
          action: 'staff_attach_signed_upload',
          kind: 'acceptance' as QuoteKind,
          quote_id: targetId,
          doc_id: docId,
          document_date: documentDate,
        });
      } catch (error) {
        // 綁定失敗時移除剛歸檔的檔案，讓用戶修正狀態後可重試，不留下重複文件。
        await docs.deleteDoc(docId).catch(() => undefined);
        toast.error(`已取消上傳：綁定驗收單失敗（${error instanceof Error ? error.message : '未知錯誤'}）`);
        setBusy('');
        return;
      }
    }
    toast.success(
      mode === 'bind'
        ? '已上傳線下簽回件並標記驗收單完成'
        : `已上傳驗收單${onlyImages && files.length > 1 ? `（${files.length} 張圖片已合併為多頁 PDF）` : ''}`,
    );
    onUploaded?.({ mode, docId, acceptanceId: mode === 'bind' ? targetId : null });
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#0d1a2d]/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="上傳驗收單"
      onMouseDown={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-[680px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-[16px] font-bold tracking-tight text-[#0d1a2d]">
              {locked ? '上傳客戶簽回件' : '上傳驗收單'}
            </h2>
            <p className="mt-0.5 text-[12px] text-slate-500">
              支援單一 PDF，或多張手機拍照 JPG／PNG／WebP（最多 10 張，自動合併為多頁 A4 PDF）。
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!busy) onClose();
            }}
            aria-label="關閉上傳驗收單"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#0d1a2d] disabled:opacity-40"
            disabled={!!busy}
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* 檔案 */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-[#0d1a2d]">驗收單檔案 <span className="text-rose-600">*</span></p>
              <span className="text-[11.5px] text-slate-500">單檔上限 50MB；圖片最多 10 張</span>
            </div>
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPTANCE_UPLOAD_ACCEPT}
              multiple
              className="hidden"
              onChange={(event) => {
                addFiles(Array.from(event.target.files || []));
                event.target.value = '';
              }}
            />
            <div
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragOver(false);
                addFiles(Array.from(event.dataTransfer.files || []));
              }}
              className={`rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
                dragOver ? 'border-teal-400 bg-teal-50/60' : 'border-slate-200 bg-[#fafafa]'
              }`}
            >
              <Upload className="mx-auto h-6 w-6 text-slate-400" />
              <p className="mt-2 text-[12.5px] text-slate-600">把已簽回的 PDF 或拍照圖片拖放到這裡</p>
              <button
                type="button"
                disabled={!!busy}
                onClick={() => inputRef.current?.click()}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-3 py-1.5 text-[12px] font-medium text-teal-700 hover:border-teal-300 hover:bg-teal-50 disabled:opacity-40"
              >
                <Upload size={13} /> 選擇檔案（可多選圖片）
              </button>
              <p className="mt-2 text-[11px] text-slate-400">PDF 請單獨上傳；再次選擇 PDF 會取代目前檔案</p>
            </div>

            {singlePdf && (
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <FileText className="h-5 w-5 shrink-0 text-rose-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-medium text-[#0d1a2d]">{files[0].name}</p>
                  <p className="text-[11px] text-slate-500">PDF · {formatFileSize(files[0].size)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => removeFile(0)}
                  disabled={!!busy}
                  aria-label="移除檔案"
                  className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <X size={15} />
                </button>
              </div>
            )}

            {onlyImages && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11.5px] text-slate-500">
                  <span>已選 {files.length} 張圖片 · 上傳前自動合併為 {files.length} 頁 A4 PDF</span>
                  <span>可調整順序</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {files.map((file, index) => (
                    <div key={`${file.name}-${file.lastModified}-${index}`} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <div className="relative flex h-24 items-center justify-center bg-slate-100">
                        {previews[index] ? (
                          <img src={previews[index]} alt={`第 ${index + 1} 頁預覽`} className="h-full w-full object-contain" />
                        ) : (
                          <ImageIcon className="h-6 w-6 text-slate-300" />
                        )}
                        <span className="absolute left-1.5 top-1.5 rounded bg-[#0d1a2d]/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          第 {index + 1} 頁
                        </span>
                      </div>
                      <div className="flex items-center gap-1 px-2 py-1.5">
                        <p className="min-w-0 flex-1 truncate text-[11px] text-slate-600" title={file.name}>{file.name}</p>
                        <button type="button" onClick={() => moveFile(index, -1)} disabled={index === 0 || !!busy} aria-label="上移" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-teal-700 disabled:opacity-30">
                          <ArrowUp size={13} />
                        </button>
                        <button type="button" onClick={() => moveFile(index, 1)} disabled={index === files.length - 1 || !!busy} aria-label="下移" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-teal-700 disabled:opacity-30">
                          <ArrowDown size={13} />
                        </button>
                        <button type="button" onClick={() => removeFile(index)} disabled={!!busy} aria-label="移除圖片" className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 日期 */}
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-[12px] text-slate-600">
              <span className="font-semibold text-[#0d1a2d]">驗收／簽署日期 <span className="text-rose-600">*</span></span>
              <Input type="date" value={documentDate} onChange={(event) => setDocumentDate(event.target.value)} disabled={!!busy} />
              <span className="block text-[11px] text-slate-400">客戶實際簽署或驗收日期；歸檔文件日期同步使用</span>
            </label>
          </section>

          {/* 上傳方式 */}
          <section className="space-y-2.5">
            <p className="text-[13px] font-semibold text-[#0d1a2d]">上傳方式 <span className="text-rose-600">*</span></p>
            {locked ? (
              <div className="rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2.5 text-[12px] text-teal-900">
                綁定既有系統驗收單：{targetAcceptance ? `${targetAcceptance.acceptanceNo} · ${targetAcceptance.title || '（未命名）'}` : '載入中…'}
                <span className="mt-0.5 block text-[11px] text-teal-700">完成後該驗收單會標記為「雙方已簽署」，線上連結同時失效。</span>
              </div>
            ) : (
              <div className="space-y-2">
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 ${mode === 'independent' ? 'border-teal-300 bg-teal-50/50' : 'border-slate-200 bg-white'}`}>
                  <input type="radio" name="acceptance-upload-mode" className="mt-0.5" checked={mode === 'independent'} onChange={() => switchMode('independent')} disabled={!!busy} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium text-[#0d1a2d]">模式 A：獨立上傳已簽驗收單</span>
                    <span className="block text-[11.5px] text-slate-500">歷史或線下製作的驗收單，只歸檔到項目文件，不變更任何系統驗收單。</span>
                  </span>
                </label>
                <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${mode === 'bind' ? 'border-teal-300 bg-teal-50/50' : 'border-slate-200 bg-white'} ${bindAllowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
                  <input type="radio" name="acceptance-upload-mode" className="mt-0.5" checked={mode === 'bind'} onChange={() => switchMode('bind')} disabled={!!busy || !bindAllowed} />
                  <span className="min-w-0">
                    <span className="block text-[12.5px] font-medium text-[#0d1a2d]">模式 B：綁定既有系統驗收單（回填線下簽回件）</span>
                    <span className="block text-[11.5px] text-slate-500">上傳客戶紙本打勾簽名蓋章的掃描檔／照片，將該驗收單標記完成並撤銷原線上連結。</span>
                  </span>
                </label>
                {mode === 'bind' && (
                  <div className="space-y-1.5 rounded-lg border border-slate-200 bg-[#fafafa] p-3">
                    <label className="block text-[12px] font-medium text-slate-600" htmlFor="acceptance-upload-target">
                      要綁定的系統驗收單
                    </label>
                    {acceptancesState.loading ? (
                      <p className="flex items-center gap-1.5 text-[12px] text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> 載入可綁定驗收單…</p>
                    ) : bindable.length === 0 ? (
                      <p className="text-[12px] text-amber-700">此專案目前沒有草稿、已發送或待修改的驗收單可綁定，請改用模式 A。</p>
                    ) : (
                      <select
                        id="acceptance-upload-target"
                        value={targetId}
                        onChange={(event) => setTargetId(event.target.value)}
                        disabled={!!busy}
                        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2.5 text-[12.5px] text-[#0d1a2d] focus:outline-none focus:ring-1 focus:ring-teal-500"
                      >
                        {bindable.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.acceptanceNo} · v{item.version} · {item.title || '（未命名）'} · {QUOTE_STATUS_LABEL[item.status]}
                          </option>
                        ))}
                      </select>
                    )}
                    {acceptancesState.error && <p className="text-[12px] text-rose-600">無法載入驗收單：{acceptancesState.error}</p>}
                    {targetAcceptance && (
                      <p className="text-[11.5px] text-slate-500">
                        所選：{targetAcceptance.acceptanceNo}（{QUOTE_STATUS_LABEL[targetAcceptance.status] || targetAcceptance.status}）· 交付日期 {targetAcceptance.deliveryDate || '—'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3.5">
          <p className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-slate-500">
            <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-teal-700" />
            <span className="truncate">
              {mode === 'bind' ? '歸檔為「驗收單」文件並標記完成' : '歸檔為項目文件（類型：驗收單）'}
            </span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={!!busy}>取消</Button>
            <Button type="button" size="sm" onClick={() => void submit()} disabled={!!busy || files.length === 0 || docs.loading}>
              {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />}
              {busy === 'prepare' ? '處理圖片中…' : busy === 'attach' ? '綁定驗收單中…' : mode === 'bind' ? '上傳並標記完成' : '上傳驗收單'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
