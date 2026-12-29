import { useState } from 'react';
import { Check, ExternalLink, FileSignature, Loader2, PencilLine, Star } from 'lucide-react';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { formatQuotationListMoney } from '@/lib/quotationListMoney';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { quoteEsignReturnTo } from '@/lib/quoteInbox';
import type { QuoteKind } from '@/lib/quoteEsign';
import {
  EMPTY_PITCHING_QUOTE_SUMMARY,
  quoteEsignHref,
  type PitchingQuoteDetail,
  type PitchingQuoteSummary,
} from '@/hooks/usePitchingQuoteSummary';

const KIND_LABEL: Record<QuoteKind, string> = {
  event: 'BWL 活動',
  web: 'BWT 開發',
  acceptance: 'BWT 驗收',
};

const ROW_ACTION_CLASS =
  'inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 py-1 text-[11.5px] font-medium text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 disabled:opacity-50';

/**
 * Pitching / Project 詳情頁的關聯報價清單（受控）。
 *
 * 每張報價一列，對齊下方「關聯驗收單」：可就地開編輯抽屜、開簽署抽屜，
 * 亦可切換「主要報價」——頂部 4 張財務卡片只同步主要報價。
 */
export function PitchingQuoteSummaryCard({
  data = EMPTY_PITCHING_QUOTE_SUMMARY,
  loading = false,
  error = null,
  onSetPrimary,
  onNew,
  onEditQuote,
  onOpenSign,
}: {
  data?: PitchingQuoteSummary;
  loading?: boolean;
  error?: string | null;
  onSetPrimary?: (kind: QuoteKind, quoteId: string) => Promise<boolean>;
  /** 標題列主操作 [+ 開報價單]：以目前模組開啟新建草稿抽屜。 */
  onNew?: () => void;
  /** 列內 [繼續編輯]（draft）／[開啟]（其他狀態）：在右側抽屜編輯或檢視版次。 */
  onEditQuote?: (quote: PitchingQuoteDetail) => void;
  /** 列內 [簽署台]：就地滑出簽署詳情抽屜。 */
  onOpenSign?: (quote: PitchingQuoteDetail) => void;
}) {
  const { moduleId } = useQuotationSection();
  const [switching, setSwitching] = useState<string | null>(null);
  const hasQuotes = data.count > 0;

  const setPrimary = async (kind: QuoteKind, quoteId: string) => {
    if (!onSetPrimary || switching) return;
    setSwitching(`${kind}:${quoteId}`);
    try {
      await onSetPrimary(kind, quoteId);
    } finally {
      setSwitching(null);
    }
  };

  return (
    <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-muted-foreground">關聯報價 Quotes</span>
          {hasQuotes ? (
            <span className="text-[12px] text-muted-foreground">
              {data.count} 張
              {data.activeCount !== data.count ? `（有效 ${data.activeCount}）` : ''}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onNew ? (
            <button
              type="button"
              onClick={onNew}
              title="在右側抽屜開一張新的報價單，客戶與提案項目自動帶入"
              className="inline-flex items-center gap-1 rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-[12px] font-semibold text-teal-800 transition-colors hover:bg-teal-100"
            >
              + 開報價單
            </button>
          ) : null}
          <a
            href={quoteEsignHref(data.latestKind, data.latestQuoteId, moduleId, quoteEsignReturnTo(moduleId))}
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-teal-700 hover:text-teal-800"
          >
            在報價簽署台打開
            <ExternalLink size={12} />
          </a>
        </div>
      </div>

      {loading && !hasQuotes ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">載入中…</p>
      ) : error ? (
        <p className="mt-3 text-[12.5px] text-rose-600">無法載入關聯報價：{error}</p>
      ) : !hasQuotes ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">
          尚未建立關聯報價。按右上角「+ 開報價單」即可在右側抽屜建立草稿。
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[rgba(13,26,45,0.06)]">
          {data.quotes.map((quote) => {
            const key = `${quote.kind}:${quote.id}`;
            const busy = switching === key;
            const isDraft = quote.status === 'draft';
            return (
              <li key={key} className="flex flex-wrap items-center gap-2 py-2.5">
                {quote.isPrimary ? (
                  <span className="inline-flex h-[20px] items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 text-[10.5px] font-medium text-amber-700">
                    <Star size={10} /> 主要
                  </span>
                ) : null}
                <span className="inline-flex h-[20px] shrink-0 items-center rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-slate-600">
                  {KIND_LABEL[quote.kind]}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">
                  {quote.quoteNo || '（未編號）'}
                  {quote.title ? <span className="text-muted-foreground"> · {quote.title}</span> : null}
                </span>
                <QuoteStatusBadge status={quote.status} />
                <span className="w-[92px] shrink-0 text-right text-[13px] font-medium tabular-nums">
                  {formatQuotationListMoney(quote.amount)}
                </span>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {onEditQuote ? (
                    <button
                      type="button"
                      onClick={() => onEditQuote(quote)}
                      title={isDraft ? '在右側抽屜繼續編輯草稿' : '在右側抽屜開啟／檢視此版次'}
                      className={ROW_ACTION_CLASS}
                    >
                      {isDraft ? <PencilLine size={11} /> : null}
                      {isDraft ? '繼續編輯' : '開啟'}
                    </button>
                  ) : null}
                  {onOpenSign ? (
                    <button
                      type="button"
                      onClick={() => onOpenSign(quote)}
                      title="不離頁開啟簽署詳情：發送、複製連結、補章、留言、建新版本"
                      className={ROW_ACTION_CLASS}
                    >
                      <FileSignature size={11} /> 簽署台
                    </button>
                  ) : null}
                  {quote.isPrimary || !onSetPrimary ? null : (
                    <button
                      type="button"
                      onClick={() => void setPrimary(quote.kind, quote.id)}
                      disabled={busy}
                      className={ROW_ACTION_CLASS}
                    >
                      {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                      設為主要
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasQuotes ? (
        <p className="mt-3 text-[11.5px] text-muted-foreground">
          已簽金額 HKD {data.signedAmount > 0 ? formatQuotationListMoney(data.signedAmount) : '—'}
          {' · '}
          頂部財務卡片只同步主要報價
        </p>
      ) : null}
    </div>
  );
}
