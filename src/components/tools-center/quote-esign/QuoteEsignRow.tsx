import { Copy, FolderOpen, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { fmtC } from '@/lib/eventQuote';
import { QuoteStatusBadge } from '../quote-shared/QuoteStatusBadge';
import type { QuoteInboxRow } from '@/lib/quoteInbox';
import { quoteRelativeTime } from '@/lib/quoteInbox';
import { getSiteOrigin } from '@/lib/siteUrl';
import { buildQuotationProjectHref } from '@/lib/quotationProjectNavigation';

/** 簽署台單據列表的「所屬項目」回跳標籤資料。 */
export type QuoteEsignProjectInfo = {
  pitchingId: string;
  displayName: string;
  status: string;
};

/** 報價種類藥丸：列表列徽章與「全部報價」種類篩選共用同一套顏色與文字。 */
export const QUOTE_KIND_BADGE_META = {
  event: { label: 'BWL', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  web: { label: 'BWT', className: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  acceptance: { label: 'BWT 驗收', className: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' },
} as const;

export function quotePublicUrl(row: QuoteInboxRow): string {
  return row.share ? `${getSiteOrigin()}/quote/view/${row.share.token}` : '';
}

export function QuoteEsignRow({
  row,
  onOpen,
  actionLabel = '開啟',
  actionTone = 'default',
  now,
  project,
}: {
  row: QuoteInboxRow;
  onOpen: (row: QuoteInboxRow) => void;
  actionLabel?: string;
  /** `black`：待發送的「發送簽署鏈接」按鈕用純黑文字；其餘動作維持原本樣式。 */
  actionTone?: 'default' | 'black';
  now?: number;
  project?: QuoteEsignProjectInfo | null;
}) {
  const kind = QUOTE_KIND_BADGE_META[row.kind];
  const expired = row.share?.expiresAt
    ? new Date(row.share.expiresAt).getTime() < (now ?? Date.now())
    : false;
  // 已過期／已撤銷的連結不提供複製，避免把失效連結發給客戶；請先在詳情延期或建新版本。
  const url = row.share && !expired ? quotePublicUrl(row) : '';
  const copyLink = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('已複製客戶連結');
    } catch {
      toast.error('瀏覽器未允許複製，請手動選取連結');
    }
  };

  return (
    <div className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:gap-4 sm:px-5">
      <span
        className={`inline-flex h-5 shrink-0 items-center rounded border px-1.5 text-[10px] font-bold leading-none ${kind.className}`}
        title={row.kind === 'event' ? '活動報價（BWL）' : row.kind === 'acceptance' ? '項目驗收單（BWT 驗收）' : '開發報價（BWT）'}
      >
        {kind.label}
      </span>

      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpen(row)} className="block w-full text-left">
          <p className="truncate text-[14px] font-semibold text-[#0d1a2d]">
            {row.title || (row.kind === 'acceptance' ? '未命名驗收單' : '未命名報價')}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
            <QuoteStatusBadge status={row.status} />
            <span>v{row.version}</span>
            <span className="font-mono">{row.quoteNo || '尚未編號'}</span>
            <span className="truncate">{row.customerName || '未填客戶'}</span>
            <span>· {quoteRelativeTime(row.updatedAt, now)}</span>
            {row.unreadComments > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-px text-[10px] font-semibold leading-4 text-white">
                <MessageSquare size={9} />
                {row.unreadComments > 99 ? '99+' : row.unreadComments}
              </span>
            )}
          </p>
        </button>
        {row.projectId && project ? (
          <a
            href={buildQuotationProjectHref(row.projectId, project.status, {
              section: row.kind === 'event' ? 'quotation' : 'system-dev',
            })}
            title="返回所屬 Pitching / Project 詳情頁"
            className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-medium text-teal-800 no-underline transition-colors hover:border-teal-300 hover:bg-teal-100"
          >
            <FolderOpen size={10} className="shrink-0" />
            <span className="truncate">
              {project.pitchingId} · {project.displayName}
            </span>
          </a>
        ) : null}
      </div>

      <div className="hidden shrink-0 text-right sm:block">
        <p className="text-[13px] font-semibold tabular-nums text-[#0d1a2d]">
          {fmtC(row.currency, row.amount)}
        </p>
        {row.monthly > 0 && (
          <p className="text-[11px] text-muted-foreground">
            + {fmtC(row.currency, row.monthly)}／月
          </p>
        )}
      </div>

      {url && (
        <button
          type="button"
          onClick={() => void copyLink()}
          className="shrink-0 rounded-md p-2 text-slate-400 transition-colors hover:bg-white hover:text-teal-700"
          title="複製客戶連結"
          aria-label="複製客戶連結"
        >
          <Copy size={15} />
        </button>
      )}

      <button
        type="button"
        onClick={() => onOpen(row)}
        className={`inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 text-[12px] font-medium transition-colors ${
          actionTone === 'black'
            ? 'text-black hover:border-slate-300 hover:bg-slate-50 hover:text-black'
            : 'text-[#0d1a2d] hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700'
        }`}
      >
        {actionLabel}
      </button>
    </div>
  );
}
