import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, X } from 'lucide-react';
import { EventQuotePreview } from '../quote-event/EventQuotePreview';
import { WebQuotePreview } from '../quote-web/WebQuotePreview';
import { AcceptancePreview } from '../quote-acceptance/AcceptancePreview';
import { QuoteLifecyclePanel, type StaffContext } from '../quote-shared/QuoteLifecyclePanel';
import { QuoteStatusBadge } from '../quote-shared/QuoteStatusBadge';
import { normalizeQuoteStatus, type QuoteKind } from '@/lib/quoteEsign';
import {
  acceptanceFromPublic,
  eventQuoteFromPublic,
  galleryFromPublic,
  webQuoteFromPublic,
  type QuotePreviewOverlay,
} from '@/lib/quotePublicView';

interface QuoteMeta {
  status: string;
  version: number;
  quoteNo: string;
}

const DOC_TYPE_LABEL: Record<string, string> = {
  quotation: '報價單',
  invoice: '發票',
  receipt: '收據',
};

/**
 * 報價簽署台 · 詳情抽屜
 *
 * 版面：固定頂部（狀態與預覽入口）＋ 可捲動單欄卡片流（發送 → 摘要 → 關聯專案 → 留言 → 單據）
 * ＋ 底部弱化合規宣告。生命週期操作原樣複用 `QuoteLifecyclePanel`（variant="drawer"）；
 * 抽屜另外在畫面外渲染同一張 A4 預覽，只為「補章 → 產生最終 PDF」提供 `previewRef`。
 */
export function QuoteEsignDetailDrawer({
  kind,
  quoteId,
  title,
  customerName,
  status,
  version,
  quoteNo,
  onClose,
  onReplaced,
  onChanged,
  onCommentsRead,
}: {
  kind: QuoteKind;
  quoteId: string;
  title: string;
  customerName: string;
  status: string;
  version: number;
  quoteNo: string;
  onClose: () => void;
  onReplaced: (id: string) => void;
  /** 抽屜內有實際生命週期或留言變更時通知外層。 */
  onChanged: () => void;
  /** 客戶留言已標為已讀，只更新該列未讀徽章。 */
  onCommentsRead: () => void;
}) {
  const previewRef = useRef<HTMLDivElement>(null);
  const [context, setContext] = useState<StaffContext | null>(null);
  const [overlay, setOverlay] = useState<QuotePreviewOverlay>({});
  const [showPreview, setShowPreview] = useState(false);
  const [meta, setMeta] = useState<QuoteMeta>({
    status: normalizeQuoteStatus(status),
    version,
    quoteNo,
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 預覽彈窗層級高於抽屜：先關預覽，再關抽屜。
      if (showPreview) {
        setShowPreview(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, showPreview]);

  const gallery = useMemo(
    () => (context ? galleryFromPublic(context.dto) : { images: [], categories: [] }),
    [context],
  );

  const docType = overlay.docType || context?.dto.doc_type || 'quotation';

  const eventQuote = useMemo(() => {
    if (!context || kind !== 'event') return null;
    try {
      return eventQuoteFromPublic({ ...context.dto, doc_type: docType });
    } catch {
      return null;
    }
  }, [context, docType, kind]);

  const webQuote = useMemo(() => {
    if (!context || kind !== 'web') return null;
    try {
      return webQuoteFromPublic(context.dto);
    } catch {
      return null;
    }
  }, [context, kind]);

  const acceptanceForm = useMemo(() => {
    if (!context || kind !== 'acceptance') return null;
    try {
      return acceptanceFromPublic(context.dto);
    } catch {
      return null;
    }
  }, [context, kind]);

  const statusValue = normalizeQuoteStatus(meta.status);
  const acceptanceCheckboxMode =
    statusValue === 'customer_signed' || statusValue === 'completed' ? 'checked' : 'blank';
  const displayTitle = title || context?.dto.title || (kind === 'acceptance' ? '驗收單' : '報價單');
  const displayCustomer = customerName || context?.dto.customer_name || '';
  const kindKicker = kind === 'event' ? 'BWL 活動報價' : kind === 'acceptance' ? 'BWT 驗收' : 'BWT 開發報價';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="報價簽署詳情"
      className="fixed inset-0 z-50 flex justify-end bg-[#0d1a2d]/30"
      onMouseDown={onClose}
    >
      <aside
        className="m-drawer flex h-full w-full max-w-[460px] flex-col bg-[#f8fafc] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* 固定頂部：識別資訊 + 主要入口 */}
        <header className="shrink-0 border-b border-[rgba(13,26,45,0.08)] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(13,26,45,0.04)]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-slate-500">
                {kindKicker} · 簽署詳情
              </p>
              <h2 className="mt-0.5 line-clamp-2 text-[17px] font-bold leading-snug tracking-tight text-[#0d1a2d]">
                {displayTitle}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setShowPreview(true)}
                disabled={!context}
                className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1.5 text-[11.5px] font-medium text-slate-600 transition-colors hover:border-teal-300 hover:text-teal-700 disabled:opacity-40"
              >
                <Eye size={13} />
                預覽
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="關閉詳情"
                className="shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d]"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-slate-500">
            <QuoteStatusBadge status={statusValue} />
            <span className="text-slate-300">·</span>
            <span>v{meta.version}</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono">{meta.quoteNo || '尚未編號'}</span>
            <span className="text-slate-300">·</span>
            <span className="min-w-0 truncate">{displayCustomer || '未填客戶'}</span>
          </div>
        </header>

        {/* 可捲動單欄卡片流 */}
        <div className="flex-1 overflow-y-auto p-4">
          {!context && (
            <p className="mb-3 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 text-[12px] text-slate-500">
              正在讀取簽署狀態與分享連結…
            </p>
          )}
          <QuoteLifecyclePanel
            kind={kind}
            quoteId={quoteId}
            customerName={displayCustomer}
            title={displayTitle}
            previewRef={previewRef}
            variant="drawer"
            onOpenPreview={() => setShowPreview(true)}
            onContext={setContext}
            onChanged={onChanged}
            onCommentsRead={onCommentsRead}
            onOverlay={(next) => setOverlay((prev) => ({ ...prev, ...next }))}
            onStatus={(patch) =>
              setMeta((prev) => ({
                status: patch.status === undefined ? prev.status : patch.status,
                version: patch.version ?? prev.version,
                quoteNo: patch.quoteNo === undefined ? prev.quoteNo : patch.quoteNo || '',
              }))
            }
            onReplaced={async (id) => {
              onReplaced(id);
            }}
          />
        </div>
      </aside>

      {/* 完整報價單預覽：獨立視窗，避免窄抽屜壓縮 A4 表格與公章 */}
      {showPreview && (eventQuote || webQuote || acceptanceForm) && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0d1a2d]/45 p-4"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={() => setShowPreview(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="完整報價單預覽"
            className="flex max-h-[92vh] w-full max-w-[820px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] px-5 py-3">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-500">
                  {kind === 'acceptance' ? '驗收單' : DOC_TYPE_LABEL[docType] || '報價單'}預覽 · 簽名與公司章即時反映；PDF 仍以原尺寸輸出
                </p>
                <h3 className="mt-0.5 truncate text-[15px] font-semibold tracking-tight text-[#0d1a2d]">
                  {displayTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                aria-label="關閉預覽"
                className="shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-[#ececea] p-6">
              <div className="quote-preview-clean" style={{ width: 794, zoom: 0.9 }}>
                {eventQuote && (
                  <EventQuotePreview
                    q={eventQuote}
                    images={gallery.images}
                    categories={gallery.categories}
                    docType={docType}
                    overlay={{ ...overlay, docType }}
                  />
                )}
                {webQuote && (
                  <WebQuotePreview
                    form={{
                      ...webQuote.form,
                      doc_type: docType,
                      stamp: overlay.companyStamped || false,
                    }}
                    items={webQuote.items}
                    appendixImages={gallery.images}
                    categories={gallery.categories}
                    overlay={{ ...overlay, docType }}
                  />
                )}
                {acceptanceForm && (
                  <AcceptancePreview form={acceptanceForm} overlay={{ ...overlay, docType }} checkboxMode={acceptanceCheckboxMode} />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 只為補章 PDF 而存在的離屏 A4 預覽；不進無障礙樹、不可互動。 */}
      <div aria-hidden="true" className="pointer-events-none fixed left-[-12000px] top-0">
        {eventQuote && (
          <EventQuotePreview
            ref={previewRef}
            q={eventQuote}
            images={gallery.images}
            categories={gallery.categories}
            docType={docType}
            overlay={{ ...overlay, docType }}
          />
        )}
        {webQuote && (
          <WebQuotePreview
            ref={previewRef}
            form={{
              ...webQuote.form,
              doc_type: docType,
              stamp: overlay.companyStamped || false,
            }}
            items={webQuote.items}
            appendixImages={gallery.images}
            categories={gallery.categories}
            overlay={{ ...overlay, docType }}
          />
        )}
        {acceptanceForm && (
          <AcceptancePreview ref={previewRef} form={acceptanceForm} overlay={{ ...overlay, docType }} checkboxMode={acceptanceCheckboxMode} />
        )}
      </div>
    </div>
  );
}
