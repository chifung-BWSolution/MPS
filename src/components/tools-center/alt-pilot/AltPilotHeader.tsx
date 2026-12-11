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
  /** 打開「找全站缺漏頁面」抽屜：不知道先改哪一頁時用。 */
  onOpenInventory: () => void;
  onOpenSettings: () => void;
  /** 平台連線中斷時顯示的黃色警示；正常時傳 null。 */
  offlineNotice?: string | null;
}

/**
 * 主工作區的固定頁頭：只有一個標題、一個主要動作（掃描）與一個輔助入口（找缺漏頁面）。
 * 技術性設定收進右上角齒輪，不與日常流程並排。
 */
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
  onOpenInventory,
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

        <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0D9488]/10 text-[#0D9488]">
              <ScanSearch size={17} />
            </span>
            <div className="min-w-0">
              <h1 className="text-[16px] font-semibold leading-tight tracking-tight text-[#0d1a2d]">
                ALT 編輯
              </h1>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                第 1 步：選擇站點、貼上網址，系統列出這一頁所有圖片的 ALT 現況
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 w-8 shrink-0 bg-white p-0"
            onClick={onOpenSettings}
            title="設定"
            aria-label="設定"
          >
            <Settings2 size={14} />
          </Button>
        </div>

        <div className="px-4 pb-3 pt-2.5">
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
            onOpenInventory={onOpenInventory}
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
