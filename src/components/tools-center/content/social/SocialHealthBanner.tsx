/**
 * 營運提醒條（工作台改版 §二、§5.2）：
 *
 *   - 全站最多一條，不疊加；沒有事時完全不渲染；
 *   - **不再顯示「有 N 篇超過 2 天未審核」**：逾期篩選改成工作台的 `只看超時文章` 勾選框，
 *     不佔用首屏橫幅；
 *   - 只留真正的營運異常（站點斷線、授權失效、發佈失敗），一句話 ＋ 一顆處理按鈕；
 *   - 自動營運暫停只以極細狀態燈顯示，不佔一條提示；
 *   - 技術字眼（RSS、cron、主文包、分流包）不得出現在這裡。
 *
 * 資料來源：外層可傳 `alerts`（沿用 `content-sources:health` 既有資料）；
 * 沒傳時自行用 `useContentHealth()` 抓，殼層不必修改。
 */

import { AlertTriangle, Info, OctagonAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { buildContentShellHash, type ContentShellRoute } from '@/lib/contentShell.ts';
import { useContentHealth } from '@/hooks/useContentHealth';
import type { SocialAlertItem } from '@/hooks/useSocialWorkspace.ts';

export const WORKBENCH_OVERDUE_EVENT = 'mps:workbench-overdue';
export const WORKBENCH_CONTINUOUS_EVENT = 'mps:workbench-continuous';
const OVERDUE_STORAGE_KEY = 'mps.workbench.overdue';

/** 要求工作台只顯示逾期文章；跨頁時用 hash 回到工作台，靠事件／storage 傳遞意圖。 */
export function requestWorkbenchOverdueOnly(): void {
  try {
    window.sessionStorage.setItem(OVERDUE_STORAGE_KEY, '1');
  } catch {
    // 隱私模式下 sessionStorage 可能不可用，忽略即可。
  }
  window.dispatchEvent(new CustomEvent(WORKBENCH_OVERDUE_EVENT));
  const route: ContentShellRoute = {
    page: 'calendar',
    id: null,
    focus: null,
    tab: 'review',
    view: 'list',
    source: null,
    action: null,
    type: null,
    redirect: null,
  };
  const hash = buildContentShellHash(route);
  if (window.location.hash !== hash) window.location.hash = hash;
}

/** 取出並清除「只看超時文章」的一次性標記（工作台進場時呼叫）。 */
export function consumeWorkbenchOverdueIntent(): boolean {
  try {
    const flagged = window.sessionStorage.getItem(OVERDUE_STORAGE_KEY) === '1';
    if (flagged) window.sessionStorage.removeItem(OVERDUE_STORAGE_KEY);
    return flagged;
  } catch {
    return false;
  }
}

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 } as const;

export interface SocialHealthBannerItem extends SocialAlertItem {
  actionLabel?: string;
  onAction?: () => void;
}

export interface SocialHealthBannerProps {
  /** 由殼層傳入的完整告警清單；不傳時自己抓 `content-sources:health` */
  alerts?: SocialHealthBannerItem[];
  loading?: boolean;
  onRefresh?: () => void;
  /** 自訂「去處理」行為；不給時優先用最嚴重告警的 onAction */
  onGoToIssues?: () => void;
  className?: string;
}

interface BannerContentProps {
  alerts: SocialHealthBannerItem[];
  onGoToIssues?: () => void;
  className?: string;
}

function BannerContent({ alerts, onGoToIssues, className }: BannerContentProps) {
  // 逾期改由工作台的勾選框處理，這裡只留真正的營運異常。
  if (alerts.length === 0) return null;

  const worst = [...alerts].sort(
    (left, right) => (SEVERITY_RANK[left.severity] ?? 2) - (SEVERITY_RANK[right.severity] ?? 2),
  )[0];
  const critical = worst?.severity === 'critical';
  const Icon = critical ? OctagonAlert : worst ? AlertTriangle : Info;
  const toneClass = critical
    ? 'border-rose-200 bg-rose-50/80 text-rose-800'
    : 'border-amber-200 bg-amber-50/70 text-amber-900';

  const message = `${alerts.length} 件營運問題` + (worst?.title ? `：${worst.title}` : '');

  return (
    <section aria-label="營運提醒" className={cn('min-w-0', className)}>
      <div
        className={cn(
          'flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-1 text-[12px]',
          toneClass,
        )}
      >
        <Icon size={13} className="shrink-0 self-center" />
        <span className="shrink-0 self-center font-bold leading-[1.6]">{message}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 self-center">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 border-[rgba(13,26,45,0.15)] bg-white px-2 text-[11px] font-semibold"
            onClick={onGoToIssues ?? (() => worst?.onAction?.())}
          >
            去處理
          </Button>
        </span>
      </div>
    </section>
  );
}

/** 沒有外部 alerts 時才自己抓 health（獨立子元件，殼層有傳就不會多打一次請求）。 */
function SelfFetchedBanner(props: SocialHealthBannerProps) {
  const health = useContentHealth(true);
  return (
    <BannerContent
      alerts={health.alerts}
      onGoToIssues={props.onGoToIssues}
      className={props.className}
    />
  );
}

export function SocialHealthBanner(props: SocialHealthBannerProps) {
  if (props.alerts == null) return <SelfFetchedBanner {...props} />;
  return (
    <BannerContent
      alerts={props.alerts}
      onGoToIssues={props.onGoToIssues}
      className={props.className}
    />
  );
}