import { useState } from 'react';
import { Check, ExternalLink, Loader2, Star } from 'lucide-react';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { formatQuotationListMoney } from '@/lib/quotationListMoney';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { quoteEsignReturnTo } from '@/lib/quoteInbox';
import type { QuoteKind } from '@/lib/quoteEsign';
import {
  EMPTY_PITCHING_QUOTE_SUMMARY,
  quoteEsignHref,
  type PitchingQuoteSummary,
} from '@/hooks/usePitchingQuoteSummary';

const KIND_LABEL: Record<QuoteKind, string> = {
  event: 'BWL 活動',
  web: 'BWT 開發',
  acceptance: 'BWT 驗收',
};

/**
 * Pitching 詳情頁的關聯報價清單（受控）。
 *
 * 每張報價一列，可切換「主要報價」——Pitching 頂部 4 張財務卡片只同步主要報價。
 * 資料由 PitchingDetail 統一查一次後傳入，避免同一頁重複請求。
 */
export function PitchingQuoteSummaryCard({
  data = EMPTY_PITCHING_QUOTE_SUMMARY,
  loading = false,
  error = null,
  onSetPrimary,
}: {
  data?: PitchingQuoteSummary;
  loading?: boolean;
  error?: string | null;
  onSetPrimary?: (kind: QuoteKind, quoteId: string) => Promise<boolean>;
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
    <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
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
        <a
          href={quoteEsignHref(data.latestKind, data.latestQuoteId, moduleId, quoteEsignReturnTo(moduleId))}
          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-teal-700 hover:text-teal-800"
        >
          在報價簽署台打開
          <ExternalLink size={12} />
        </a>
      </div>

      {loading && !hasQuotes ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">載入中…</p>
      ) : error ? (
        <p className="mt-3 text-[12.5px] text-rose-600">無法載入關聯報價：{error}</p>
      ) : !hasQuotes ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground">尚未建立關聯報價。</p>
      ) : (
        <ul className="mt-3 divide-y divide-[rgba(13,26,45,0.06)]">
          {data.quotes.map((quote) => {
            const key = `${quote.kind}:${quote.id}`;
            const busy = switching === key;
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
                {quote.isPrimary || !onSetPrimary ? (
                  <span className="w-[92px] shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={() => void setPrimary(quote.kind, quote.id)}
                    disabled={busy}
                    className="inline-flex w-[92px] shrink-0 items-center justify-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] px-2 py-1 text-[11.5px] font-medium text-[#0d1a2d] transition-colors hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
                    設為主要
                  </button>
                )}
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
