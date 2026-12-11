import { ExternalLink } from 'lucide-react';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { formatQuotationListMoney } from '@/lib/quotationListMoney';
import {
  quoteEsignHref,
  quoteSummaryFor,
  usePitchingQuoteSummary,
} from '@/hooks/usePitchingQuoteSummary';

/**
 * Pitching 詳情頁的關聯報價摘要。
 * 只讀：顯示張數、最新狀態與已簽金額，操作一律導去報價簽署台。
 */
export function PitchingQuoteSummaryCard({ projectId }: { projectId: string }) {
  const { summary, loading, error } = usePitchingQuoteSummary(projectId ? [projectId] : []);
  const data = quoteSummaryFor(summary, projectId);
  const hasQuotes = data.count > 0;

  return (
    <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-muted-foreground">關聯報價 Quotes</span>
          {hasQuotes ? <QuoteStatusBadge status={data.latestStatus} /> : null}
        </div>
        <a
          href={hasQuotes ? quoteEsignHref(data.latestKind, data.latestQuoteId) : '#tools-center/quote-esign'}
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
        <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-[13px]">
          <span>
            <span className="text-muted-foreground">報價張數 </span>
            <span className="font-medium tabular-nums">{data.count}</span>
            {data.activeCount !== data.count ? (
              <span className="text-[11.5px] text-muted-foreground">（有效 {data.activeCount}）</span>
            ) : null}
          </span>
          <span>
            <span className="text-muted-foreground">已簽金額 HKD </span>
            <span className="font-medium tabular-nums">
              {data.signedAmount > 0 ? formatQuotationListMoney(data.signedAmount) : '—'}
            </span>
          </span>
          {data.latestQuoteNo ? (
            <span>
              <span className="text-muted-foreground">最新編號 </span>
              <span className="font-medium">{data.latestQuoteNo}</span>
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
