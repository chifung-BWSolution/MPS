import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { EventQuotePreview } from '../quote-event/EventQuotePreview';
import { WebQuotePreview } from '../quote-web/WebQuotePreview';
import { QuoteLifecyclePanel, type StaffContext } from '../quote-shared/QuoteLifecyclePanel';
import { QuoteStatusBadge } from '../quote-shared/QuoteStatusBadge';
import { normalizeQuoteStatus, type QuoteKind } from '@/lib/quoteEsign';
import {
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

/**
 * 報價簽署台 · 詳情抽屜
 *
 * 生命週期操作原樣复用 `QuoteLifecyclePanel`；抽屜另外在畫面外渲染同一張 A4 預覽，
 * 只為「補章 → 產生最終 PDF」提供 `previewRef`（與原報價工具的做法一致）。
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
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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

  const statusValue = normalizeQuoteStatus(meta.status);
  const displayTitle = title || context?.dto.title || '報價單';
  const displayCustomer = customerName || context?.dto.customer_name || '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="報價簽署詳情"
      className="fixed inset-0 z-50 flex justify-end bg-[#0d1a2d]/30"
      onMouseDown={onClose}
    >
      <aside
        className="flex h-full w-full max-w-[560px] flex-col bg-[#f5f8fc] shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] bg-white px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500">
              {kind === 'event' ? 'BWL 活動報價' : 'BWT 開發報價'} · 簽署詳情
            </p>
            <h2 className="mt-0.5 truncate text-[17px] font-bold tracking-tight text-[#0d1a2d]">
              {displayTitle}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-500">
              <QuoteStatusBadge status={statusValue} />
              <span>v{meta.version}</span>
              <span className="font-mono">{meta.quoteNo || '尚未編號'}</span>
              <span className="truncate">{displayCustomer || '未填客戶'}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setShowPreview((value) => !value)}
              disabled={!context}
              aria-pressed={showPreview}
              className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1.5 text-[11.5px] font-medium text-slate-600 transition-colors hover:border-teal-300 hover:text-teal-700 disabled:opacity-40"
            >
              {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
              {showPreview ? '收起預覽' : '預覽'}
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
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {showPreview && (eventQuote || webQuote) && (
            <div className="space-y-1">
              <p className="px-1 text-[11px] text-slate-500">
                報價預覽（客戶簽名／公司章會即時反映；縮小顯示，PDF 仍以原尺寸輸出）
              </p>
              <div className="max-h-[70vh] overflow-auto rounded-xl border border-[rgba(13,26,45,0.08)] bg-[#ececea] p-3">
                <div style={{ width: 794, zoom: 0.64 }}>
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
                </div>
              </div>
            </div>
          )}
          {!context && (
            <p className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 text-[12px] text-slate-500">
              正在讀取簽署狀態與分享連結…
            </p>
          )}
          {context && normalizeQuoteStatus(context.quote.status) === 'sent' && !context.share && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] leading-relaxed text-amber-800">
              這張報價目前沒有有效連結（可能已撤銷）。請按「建立新版本」，在新版本重新產生連結再發送。
            </p>
          )}
          {context?.share && new Date(context.share.expires_at).getTime() < Date.now() && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] leading-relaxed text-amber-800">
              客戶連結已過期；先「延期 14 天」再複製連結，或建立新版本。
            </p>
          )}
          <QuoteLifecyclePanel
            kind={kind}
            quoteId={quoteId}
            customerName={displayCustomer}
            title={displayTitle}
            previewRef={previewRef}
            onContext={setContext}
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
          <p className="px-1 text-[11px] leading-relaxed text-slate-400">
            內容在發出後即鎖定；要改價或改項目，請建立新版本。作廢與補章權限沿用現有角色設定。
          </p>
        </div>
      </aside>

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
      </div>
    </div>
  );
}
