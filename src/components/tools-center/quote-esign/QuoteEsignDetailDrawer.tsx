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
import { useFirstRunHint } from '@/hooks/useFirstRunHint';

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
 * 版面：左側可展開的單據預覽 ＋ 右側固定頂部與可捲動單欄卡片流。
 * 清單（市場項目／開發項目）按「簽署台」時直接掛載此抽屜，不更換頁面；
 * 首次由驗收單清單進入時顯示一次提示，手動關閉後依用戶記住。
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
  showIntroHint = false,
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
  /** 由「簽署台」清單首次打開時顯示一次性提示。 */
  showIntroHint?: boolean;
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
  const introHint = useFirstRunHint('sign-drawer-intro', showIntroHint);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented || document.querySelector('[role="alertdialog"]')) return;
      // 預覽面板優先收起，再關抽屜。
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
  const hasPreview = Boolean(eventQuote || webQuote || acceptanceForm);

  return (
    <div
        role="dialog"
        aria-modal="true"
        aria-label="報價簽署詳情"
      className="fixed inset-0 inset-y-0 z-50 flex justify-end bg-[#0d1a2d]/30"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className={`relative inset-y-0 flex h-full flex-col bg-[#f8fafc] shadow-2xl transition-[width] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          showPreview ? 'w-[min(1212px,100vw)]' : 'w-full max-w-[460px]'
        }`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setShowPreview((open) => !open)}
          aria-label={showPreview ? '收起單據預覽' : '展開單據預覽'}
          aria-expanded={showPreview}
          title={showPreview ? '收起單據預覽' : '展開單據預覽'}
          className="group absolute inset-y-0 left-0 z-30 flex w-5 items-center justify-center bg-transparent text-[#26364a]"
        >
          <svg
            className={`block transition-transform duration-300 group-active:scale-90 ${showPreview ? 'rotate-180' : ''}`}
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
            aria-hidden={!showPreview}
            className={`relative h-full shrink-0 overflow-hidden bg-[#ececea] transition-[width,border-color] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              showPreview ? 'w-[752px] border-r border-[rgba(13,26,45,0.08)]' : 'w-0 border-r border-transparent'
            }`}
          >
            <div className={`flex h-full w-[752px] flex-col transition-[transform,opacity] duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              showPreview ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-6 opacity-0'
            }`}>
              <div className="flex h-[54px] shrink-0 items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.08)] bg-[#ececea] pl-5 pr-4">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0d1a2d]">
                  <Eye size={15} className="text-teal-700" />
                  單據預覽
                </span>
                <span className="rounded border border-[rgba(13,26,45,0.1)] bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-500">
                  {meta.quoteNo || quoteNo || '尚未編號'}
                </span>
              </div>
              <div className="scrollbar-hide min-h-0 flex-1 overflow-auto bg-[#ececea] py-5 pl-5 pr-4">
                {hasPreview ? (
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
                      <AcceptancePreview
                        form={acceptanceForm}
                        overlay={{ ...overlay, docType }}
                        checkboxMode={acceptanceCheckboxMode}
                      />
                    )}
                  </div>
                ) : (
                  <p className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 text-[12px] text-slate-500">
                    {context ? '此單據目前沒有可預覽的內容。' : '正在讀取單據內容…'}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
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
                    onClick={() => setShowPreview((open) => !open)}
                    disabled={!context}
                    aria-pressed={showPreview}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                      showPreview
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700'
                    }`}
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
            <div className={`scrollbar-hide min-h-0 flex-1 overflow-y-auto py-4 pl-5 pr-4 transition-colors duration-500 [transition-timing-function:cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              showPreview ? 'bg-[#ececea]' : 'bg-[#f8fafc]'
            }`}>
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
          </section>
        </div>

        {introHint.visible && (
          <div
            role="dialog"
            aria-label="簽署台抽屜提示"
            className={`absolute right-[calc(100%+18px)] top-1/2 z-[120] -translate-y-1/2 rounded-[11px] border border-[rgba(13,26,45,0.12)] bg-white p-3.5 text-left shadow-2xl ${
              showPreview ? 'w-[min(336px,calc(100vw-1238px))]' : 'w-[336px]'
            }`}
          >
            <span
              aria-hidden="true"
              className="absolute right-[-6px] top-1/2 mt-[-5.5px] h-[11px] w-[11px] rotate-45 border-r border-t border-[rgba(13,26,45,0.12)] bg-white"
            />
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[13.5px] font-bold leading-snug text-[#0d1a2d]">簽署台改在抽屜開啟</p>
                <p className="mt-0.5 text-[11.5px] text-slate-500">目前使用「抽屜模式」。</p>
              </div>
              <button
                type="button"
                onClick={introHint.dismiss}
                aria-label="關閉簽署台提示"
                className="rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#0d1a2d]"
              >
                <X size={14} />
              </button>
            </div>
            <p className="mt-2 text-[12px] leading-relaxed text-slate-700">
              在驗收單列表按「簽署台」，會在右側直接打開簽署詳情，不再跳到簽署台頁面，原本的基本資訊頁與列表位置保持不變。
            </p>
            <div className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-teal-800">
              <Eye size={14} className="mt-0.5 shrink-0" />
              <span>左側三角形可展開單據預覽。關閉抽屜後仍留在原列表；按「知道了」後，這個提示不會再對你顯示。</span>
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={introHint.dismiss}
                className="inline-flex h-7 items-center rounded-md bg-teal-700 px-2.5 text-[11.5px] font-semibold text-white transition-colors hover:bg-teal-800"
              >
                知道了
              </button>
            </div>
          </div>
        )}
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
        {acceptanceForm && (
          <AcceptancePreview ref={previewRef} form={acceptanceForm} overlay={{ ...overlay, docType }} checkboxMode={acceptanceCheckboxMode} />
        )}
      </div>
    </div>
  );
}
