import type { ReactNode } from 'react';
import { AlertTriangle, ScanSearch, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WebsiteProfileFull } from '@/types/app';
import { PageAnalyzeForm } from './PageAnalyzeForm';
import type { AltProgressSummary } from './altStatus';

export interface AltPilotHeaderProps {
  sites: WebsiteProfileFull[];
  sitesLoading: boolean;
  siteId: string;
  onSiteIdChange: (siteId: string) => void;
  url: string;
  onUrlChange: (url: string) => void;
  onAnalyze: () => void;
  analyzing: boolean;
  disabled?: boolean;
  /** 已掃描這頁的圖片：總數、已生成、待處理。未掃描時為 null。 */
  summary: AltProgressSummary | null;
  hasMore?: boolean;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  viewSwitch?: ReactNode;
  onOpenSettings: () => void;
  /** 平台連線中斷時顯示的黃色警示；正常時傳 null。 */
  offlineNotice?: string | null;
}

export function AltPilotHeader({
  sites,
  sitesLoading,
  siteId,
  onSiteIdChange,
  url,
  onUrlChange,
  onAnalyze,
  analyzing,
  disabled = false,
  summary,
  hasMore = false,
  onLoadMore,
  loadingMore = false,
  viewSwitch,
  onOpenSettings,
  offlineNotice = null,
}: AltPilotHeaderProps) {
  return (
    <div className="sticky top-[48px] z-30 -mx-6 mb-4 px-6 pt-1">
      <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white/95 shadow-card backdrop-blur">
        {offlineNotice ? (
          <div className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] leading-relaxed text-amber-900">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <p className="min-w-0 flex-1">{offlineNotice}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 shrink-0 bg-white px-2 text-[11px]"
              onClick={onOpenSettings}
            >
              重新登入
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0D9488]/10 text-[#0D9488]">
              <ScanSearch size={16} />
            </span>
            <h1 className="text-[16px] font-semibold leading-none tracking-tight text-[#0d1a2d]">
              ALT 助手
            </h1>
            <span className="text-[11px] text-muted-foreground">第 1 步：選取網頁</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {viewSwitch}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 bg-white px-2.5 text-[12px]"
              onClick={onOpenSettings}
            >
              <Settings2 size={13} />
              進階設定
            </Button>
          </div>
        </div>

        <div className="px-4 pb-3 pt-2">
          <PageAnalyzeForm
            sites={sites}
            sitesLoading={sitesLoading}
            siteId={siteId}
            onSiteIdChange={onSiteIdChange}
            url={url}
            onUrlChange={onUrlChange}
            onAnalyze={onAnalyze}
            analyzing={analyzing}
            disabled={disabled}
          />

          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            {summary ? (
              <span>
                共找到 {summary.total} 張圖片 · 已生成 {summary.generated} 張 · 待處理{' '}
                {summary.pending} 張
              </span>
            ) : (
              <span>尚未掃描。貼上網址後按「掃描圖片」。</span>
            )}
            {hasMore && onLoadMore ? (
              <button
                type="button"
                onClick={onLoadMore}
                disabled={loadingMore}
                className="text-[11px] font-medium text-[#0f766e] underline-offset-2 hover:underline disabled:text-muted-foreground"
              >
                {loadingMore ? '載入中…' : '還有更多圖片，按此載入'}
              </button>
            ) : null}
          </p>
        </div>
      </div>
    </div>
  );
}
