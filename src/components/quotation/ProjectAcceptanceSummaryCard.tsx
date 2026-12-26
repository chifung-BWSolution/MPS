import { useMemo, useState } from 'react';
import {
  Camera,
  Download,
  Eye,
  FileCheck2,
  FileSignature,
  FileText,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { QuoteConfirmDialog } from '@/components/tools-center/quote-shared/QuoteConfirmDialog';
import { AcceptanceParseDialog } from '@/components/tools-center/quote-acceptance/AcceptanceParseDialog';
import { AcceptanceUploadDialog } from '@/components/tools-center/quote-acceptance/AcceptanceUploadDialog';
import { useProjectAcceptances } from '@/hooks/useProjectAcceptances';
import { useQuotationDocs } from '@/hooks/useQuotationDocs';
import { canOpenAcceptanceEntry } from '@/lib/projectAcceptance';
import { ACCEPTANCE_DOC_TYPE_ID, formatDocDate, formatFileSize, type QuotationDoc } from '@/lib/quotationDocs';
import type { ProjectAcceptance } from '@/types/projectAcceptance';

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-');
  return year && month && day ? `${year}/${month}/${day}` : value;
}

/**
 * 專案基本資訊頁的「關聯驗收單」卡片（位於「關聯報價」下方）。
 * 合併顯示：系統驗收單（project_acceptances）＋ 獨立上傳的驗收單檔案（quotation_docs 中未被 signed_upload_doc_id 引用）。
 * 「上傳文件解析」建立新草稿；「上傳驗收照片」只處理紙本照片；兩者互不取代。
 */
export function ProjectAcceptanceSummaryCard({
  projectId,
  moduleId,
  status,
  refreshKey,
  onOpen,
  onNew,
  onOpenSign,
}: {
  projectId: string;
  moduleId: string;
  status: string;
  refreshKey?: number;
  onOpen: (acceptance: ProjectAcceptance) => void;
  onNew?: () => void;
  onOpenSign?: (acceptance: ProjectAcceptance) => void;
}) {
  const state = useProjectAcceptances(projectId, refreshKey);
  const docs = useQuotationDocs(projectId);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [parseOpen, setParseOpen] = useState(false);
  const [deleting, setDeleting] = useState<QuotationDoc | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState<ProjectAcceptance | null>(null);
  const [deletingDraftBusy, setDeletingDraftBusy] = useState(false);

  const rows = state.acceptances;
  const uploadedDocs = useMemo(() => {
    const referenced = new Set(
      rows.map((item) => item.signedUploadDocId).filter((id): id is string => Boolean(id)),
    );
    return docs.rows.filter(
      (doc) => doc.docTypeId === ACCEPTANCE_DOC_TYPE_ID && !referenced.has(doc.id),
    );
  }, [docs.rows, rows]);
  const docById = useMemo(() => new Map(docs.rows.map((doc) => [doc.id, doc])), [docs.rows]);

  if (!canOpenAcceptanceEntry(moduleId, { status })) return null;

  const confirmDelete = async () => {
    if (!deleting || deletingBusy) return;
    setDeletingBusy(true);
    const { error } = await docs.deleteDoc(deleting.id);
    setDeletingBusy(false);
    if (error) {
      toast.error(error.message || '刪除已上傳檔案失敗');
      return;
    }
    toast.success('已刪除已上傳驗收單檔案');
    setDeleting(null);
  };

  const confirmDeleteDraft = async () => {
    if (!deletingDraft || deletingDraftBusy) return;
    const target = deletingDraft;
    setDeletingDraftBusy(true);
    try {
      await state.deleteAcceptance(target.id);
      toast.success(`已刪除草稿 ${target.acceptanceNo}`);
      setDeletingDraft(null);
      void docs.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '刪除草稿失敗');
    } finally {
      setDeletingDraftBusy(false);
    }
  };

  const totalCount = rows.length + uploadedDocs.length;

  return (
    <>
      <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 size={14} className="text-teal-700" />
            <span className="text-[13px] font-medium text-muted-foreground">關聯驗收單 Acceptance Forms</span>
            {totalCount > 0 ? <span className="text-[12px] text-muted-foreground">{totalCount} 張</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setParseOpen(true)}
              title="上傳客戶文件，解析欄位與交付項目後建立新草稿"
              className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1 text-[12px] font-medium text-indigo-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50"
            >
              <Sparkles size={12} /> 上傳文件解析
            </button>
            <button
              type="button"
              onClick={() => setPhotoOpen(true)}
              title="上傳客戶已簽回的紙本照片，合併成 PDF 後歸檔或綁定驗收單"
              className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1 text-[12px] font-medium text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-50"
            >
              <Camera size={12} /> 上傳驗收照片
            </button>
            <button
              type="button"
              onClick={() => {
                if (onNew) onNew();
                else if (rows[0]) onOpen(rows[0]);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 py-1 text-[12px] font-medium text-teal-700 transition-colors hover:border-teal-300 hover:bg-teal-50"
            >
              <Plus size={12} /> 開驗收單
            </button>
          </div>
        </div>

        {state.loading && rows.length === 0 ? (
          <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <Loader2 size={13} className="animate-spin" /> 載入中…
          </p>
        ) : state.missingSchema ? (
          <p className="mt-3 text-[12.5px] text-amber-700">
            驗收單資料表尚未建立，請先執行 migration 20261225100000_project_acceptances.sql。
          </p>
        ) : state.error ? (
          <p className="mt-3 text-[12.5px] text-rose-600">無法載入關聯驗收單：{state.error}</p>
        ) : rows.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-muted-foreground">
            尚未建立系統驗收單。按「上傳文件解析」可從客戶文件建立草稿，按「開驗收單」手動建立；已簽回的紙本照片按「上傳驗收照片」歸檔或綁定。
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-[rgba(13,26,45,0.06)]">
            {rows.map((item) => {
              const offline = item.signedMethod === 'offline_upload';
              const uploadedDoc = item.signedUploadDocId ? docById.get(item.signedUploadDocId) : undefined;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-2 py-2.5">
                  <span className="inline-flex h-[20px] shrink-0 items-center rounded border border-teal-200 bg-teal-50 px-1.5 text-[10.5px] font-semibold text-teal-700">
                    驗收單
                  </span>
                  {offline && (
                    <span className="inline-flex h-[20px] shrink-0 items-center rounded border border-sky-200 bg-sky-50 px-1.5 text-[10.5px] font-semibold text-sky-700">
                      線下簽回
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[12.5px] text-[#0d1a2d]">{item.acceptanceNo}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">v{item.version}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-foreground" title={item.title || ''}>
                    {item.title || '（未命名）'}
                  </span>
                  <QuoteStatusBadge status={item.status} />
                  <span className="w-[88px] shrink-0 text-right text-[12px] tabular-nums text-slate-600">
                    交付 {formatDate(item.deliveryDate)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpen(item)}
                    className="inline-flex shrink-0 items-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
                  >
                    {item.status === 'draft' ? '繼續編輯' : '開啟'}
                  </button>
                  {offline && uploadedDoc?.fileUrl ? (
                    <a
                      href={uploadedDoc.fileUrl}
                      target="_blank"
                      rel="noreferrer"
                      title={`檢視線下簽回檔案：${uploadedDoc.fileName}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-sky-700 no-underline transition-colors hover:border-sky-300 hover:bg-sky-50"
                    >
                      簽回檔 <Eye size={11} />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenSign?.(item)}
                      title="在右側抽屜查看簽署狀態與補章"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-emerald-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50"
                    >
                      簽署台 <FileSignature size={11} />
                    </button>
                  )}
                  {item.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => setDeletingDraft(item)}
                      title="刪除草稿"
                      aria-label={`刪除草稿 ${item.acceptanceNo}`}
                      className="inline-flex shrink-0 items-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white p-1.5 text-slate-500 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {(uploadedDocs.length > 0 || docs.loading) && (
          <div className="mt-3 border-t border-[rgba(13,26,45,0.06)] pt-3">
            <div className="flex items-center gap-2">
              <FileText size={13} className="text-sky-700" />
              <span className="text-[12px] font-medium text-muted-foreground">已上傳驗收單檔案</span>
              {uploadedDocs.length > 0 ? <span className="text-[11.5px] text-muted-foreground">{uploadedDocs.length} 份</span> : null}
              {docs.loading && docs.rows.length === 0 ? <Loader2 size={12} className="animate-spin text-slate-400" /> : null}
            </div>
            {docs.error && <p className="mt-1.5 text-[12px] text-rose-600">無法載入已上傳檔案：{docs.error}</p>}
            {uploadedDocs.length > 0 && (
              <ul className="mt-2 divide-y divide-[rgba(13,26,45,0.06)]">
                {uploadedDocs.map((doc) => (
                  <li key={doc.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="inline-flex h-[20px] shrink-0 items-center rounded border border-sky-200 bg-sky-50 px-1.5 text-[10.5px] font-semibold text-sky-700">
                      已上傳檔案
                    </span>
                    <FileText size={13} className="shrink-0 text-rose-500" />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-foreground" title={doc.fileName}>{doc.fileName}</span>
                    <span className="shrink-0 text-[11.5px] text-slate-500">
                      {formatDocDate(doc.documentDate)}
                      {doc.fileSize ? ` · ${formatFileSize(doc.fileSize)}` : ''}
                    </span>
                    {doc.fileUrl ? (
                      <>
                        <a
                          href={doc.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-teal-700 no-underline hover:border-teal-300 hover:bg-teal-50"
                        >
                          <Eye size={11} /> 預覽
                        </a>
                        <a
                          href={doc.fileUrl}
                          download={doc.fileName}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-[#0d1a2d] no-underline hover:border-teal-300 hover:bg-teal-50"
                        >
                          <Download size={11} /> 下載
                        </a>
                      </>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setDeleting(doc)}
                      title="刪除已上傳檔案"
                      aria-label={`刪除 ${doc.fileName}`}
                      className="inline-flex shrink-0 items-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white p-1.5 text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <AcceptanceParseDialog
        open={parseOpen}
        acceptanceNo={state.suggestNo()}
        onClose={() => setParseOpen(false)}
        onCreate={(form) => state.createAcceptance(form, projectId, null)}
        onCreated={(created) => {
          setParseOpen(false);
          void state.reload();
          onOpen(created);
        }}
      />

      <AcceptanceUploadDialog
        open={photoOpen}
        projectId={projectId}
        initialMode="independent"
        onClose={() => setPhotoOpen(false)}
        onUploaded={() => {
          void state.reload();
          void docs.refresh();
        }}
      />

      <QuoteConfirmDialog
        open={Boolean(deleting)}
        title="刪除已上傳驗收單檔案？"
        description={deleting ? `將從項目文件刪除「${deleting.fileName}」，此操作無法復原。` : ''}
        confirmLabel="刪除"
        tone="destructive"
        onConfirm={() => void confirmDelete()}
        onClose={() => {
          if (!deletingBusy) setDeleting(null);
        }}
      />

      <QuoteConfirmDialog
        open={Boolean(deletingDraft)}
        title={deletingDraft ? `刪除草稿 ${deletingDraft.acceptanceNo}？` : '刪除草稿？'}
        description="此驗收單的草稿內容與版本紀錄會被刪除，已歸檔到項目文件的檔案不受影響。刪除後無法復原。"
        confirmLabel={deletingDraftBusy ? '刪除中…' : '刪除草稿'}
        tone="destructive"
        onConfirm={() => void confirmDeleteDraft()}
        onClose={() => {
          if (!deletingDraftBusy) setDeletingDraft(null);
        }}
      />
    </>
  );
}
