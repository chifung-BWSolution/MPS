/**
 * 營運告警條（設計書 §5.2）：
 *   - 只在有事時出現，沒有問題時完全不渲染；
 *   - 預設單行輕量（不 sticky、不佔版位），顯示逾期主文包摘要＋最多一條其他告警；
 *   - `[僅看逾期]` 直接要求今日待辦套用 `overdue_only` 篩選；
 *   - 可展開完整清單，每條都有「是什麼、幾個、怎麼處理」。
 *
 * 資料來源：外層可傳 `alerts`（沿用 `content-sources:health` 既有資料）；
 * 沒傳時自行用 `useContentHealth()` 抓，殼層不必修改。
 */

import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, Clock3, Info, OctagonAlert, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { buildContentShellHash, type ContentShellRoute } from '@/lib/contentShell.ts';
import { useContentHealth } from '@/hooks/useContentHealth';
import type { SocialAlertItem } from '@/hooks/useSocialWorkspace.ts';

export const WORKBENCH_OVERDUE_EVENT = 'mps:workbench-overdue';
const OVERDUE_STORAGE_KEY = 'mps.workbench.overdue';

/** 要求今日待辦只顯示逾期內容包；跨頁時用 hash 回到今日待辦，靠事件／storage 傳遞意圖。 */
export function requestWorkbenchOverdueOnly(): void {
  try {
    window.sessionStorage.setItem(OVERDUE_STORAGE_KEY, '1');
  } catch {
    // 隱私模式下 sessionStorage 可能不可用，忽略即可。
  }
  window.dispatchEvent(new CustomEvent(WORKBENCH_OVERDUE_EVENT));
  const route: ContentShellRoute = {
    page: 'today',
    id: null,
    focus: null,
    tab: 'review',
    view: null,
    source: null,
    action: null,
    type: null,
    redirect: null,
  };
  const hash = buildContentShellHash(route);
  if (window.location.hash !== hash) window.location.hash = hash;
}

/** 取出並清除「僅看逾期」的一次性標記（TodayWorkbench 進場時呼叫）。 */
export function consumeWorkbenchOverdueIntent(): boolean {
  try {
    const flagged = window.sessionStorage.getItem(OVERDUE_STORAGE_KEY) === '1';
    if (flagged) window.sessionStorage.removeItem(OVERDUE_STORAGE_KEY);
    return flagged;
  } catch {
    return false;
  }
}

const SEVERITY_STYLE = {
  critical: 'border-rose-200 bg-rose-50/70 text-rose-800',
  warning: 'border-amber-200 bg-amber-50/70 text-amber-900',
  info: 'border-slate-200 bg-slate-50 text-slate-700',
} as const;

const SEVERITY_ICON = {
  critical: OctagonAlert,
  warning: AlertTriangle,
  info: Info,
} as const;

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
  /** 逾期未審主文包數量；不給時由 alerts 的 review_overdue 推算 */
  overdueCount?: number;
  /** 自訂「僅看逾期」行為；不給時走預設（今日待辦 overdue_only） */
  onShowOverdue?: () => void;
  /** 自訂「前往處理」行為；不給時優先用最嚴重告警的 onAction */
  onGoToIssues?: () => void;
  className?: string;
}

function readOverdueCount(alerts: readonly SocialHealthBannerItem[]): number {
  const overdue = alerts.find((alert) => alert.kind === 'review_overdue');
  return overdue?.count ?? 0;
}

interface BannerContentProps {
  alerts: SocialHealthBannerItem[];
  overdue: number;
  loading: boolean;
  onRefresh?: () => void;
  onShowOverdue?: () => void;
  onGoToIssues?: () => void;
  className?: string;
}

function BannerContent({
  alerts,
  overdue,
  loading,
  onRefresh,
  onShowOverdue,
  onGoToIssues,
  className,
}: BannerContentProps) {
  const [expanded, setExpanded] = useState(false);

  const sorted = useMemo(
    () =>
      [...alerts].sort(
        (left, right) =>
          (SEVERITY_RANK[left.severity] ?? 2) - (SEVERITY_RANK[right.severity] ?? 2),
      ),
    [alerts],
  );

  if (alerts.length === 0 && overdue <= 0) return null;

  const worst = sorted[0];
  const restCount = Math.max(0, sorted.length - (worst ? 1 : 0));
  const showOverdue = overdue > 0;
  const tone =
    worst?.severity === 'critical' ? 'critical' : showOverdue ? 'warning' : worst?.severity ?? 'info';
  const toneStyle = SEVERITY_STYLE[tone] ?? SEVERITY_STYLE.info;

  const defaultGoToIssues = () => {
    if (showOverdue) {
      requestWorkbenchOverdueOnly();
      return;
    }
    if (worst?.onAction) {
      worst.onAction();
      return;
    }
    const route: ContentShellRoute = {
      page: 'today',
      id: null,
      focus: null,
      tab: 'issues',
      view: null,
      source: null,
      action: null,
      type: null,
      redirect: null,
    };
    const hash = buildContentShellHash(route);
    if (window.location.hash !== hash) window.location.hash = hash;
  };

  return (
    <section aria-label="營運告警" className={cn('min-w-0', className)}>
      <div
        className={cn(
          'flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-1 text-[12px] leading-none',
          toneStyle,
        )}
      >
        {showOverdue ? (
          <Clock3 size={13} className="shrink-0 self-center" />
        ) : (
          (() => {
            const WorstIcon = SEVERITY_ICON[worst?.severity ?? 'info'] ?? Info;
            return <WorstIcon size={13} className="shrink-0 self-center" />;
          })()
        )}
        <span className="shrink-0 self-center font-bold leading-[1.6]">
          {showOverdue ? (
            <>
              <span className="mr-1" aria-hidden="true">⚠</span>
              有 {overdue} 篇內容包待審超過 48 小時
            </>
          ) : (
            `${alerts.length} 件營運告警`
          )}
        </span>
        <span className="min-w-0 flex-1 self-center truncate leading-[1.6] opacity-90">
          {!showOverdue && worst ? (
            <>
              <span className="font-semibold">{worst.title}</span>
              {worst.count > 0 ? `（${worst.count}）` : ''}
              <span className="ml-1">{worst.detail}</span>
            </>
          ) : (
            <>
              {showOverdue && sorted.length > 0 && (
                <>
                  <span className="font-semibold">{worst.title}</span>
                  {worst.count > 0 ? `（${worst.count}）` : ''}
                  <span className="ml-1">{worst.detail}</span>
                </>
              )}
              {showOverdue && sorted.length === 0 && (
                <span>先處理最舊的內容包，避免審核佇列越積越多。</span>
              )}
            </>
          )}
          {restCount > 0 && (
            <span className="ml-1 font-semibold opacity-80"> · 另有 {restCount} 件</span>
          )}
        </span>

        <span className="ml-auto flex shrink-0 items-center gap-1.5 self-center">
          {showOverdue && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 border-[rgba(13,26,45,0.15)] bg-white px-2 text-[11px] font-semibold"
              onClick={onShowOverdue ?? requestWorkbenchOverdueOnly}
            >
              僅看逾期
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 border-[rgba(13,26,45,0.15)] bg-white px-2 text-[11px] font-semibold"
            onClick={onGoToIssues ?? defaultGoToIssues}
          >
            前往處理
          </Button>
          {alerts.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((current) => !current)}
              aria-expanded={expanded}
              className="inline-flex h-6 items-center gap-1 rounded border border-transparent px-1.5 text-[11px] font-semibold hover:border-[rgba(13,26,45,0.15)] hover:bg-white/60"
            >
              {expanded ? (
                <>
                  收起 <ChevronUp size={12} />
                </>
              ) : (
                <>
                  展開全部（{alerts.length}） <ChevronDown size={12} />
                </>
              )}
            </button>
          )}
        </span>
      </div>

      {expanded && alerts.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          <ul className="space-y-1.5">
            {sorted.map((alert) => {
              const Icon = SEVERITY_ICON[alert.severity] ?? Info;
              return (
                <li
                  key={alert.kind}
                  className={cn(
                    'flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2.5 py-1 text-[11.5px] leading-none',
                    SEVERITY_STYLE[alert.severity] ?? SEVERITY_STYLE.info,
                  )}
                >
                  <Icon size={13} className="shrink-0 self-center" />
                  <span className="min-w-0 flex-1 self-center leading-[1.6]">
                    <span className="font-semibold">
                      {alert.title}
                      {alert.count > 0 ? `（${alert.count}）` : ''}
                    </span>
                    <span className="ml-1 opacity-80">{alert.detail}</span>
                  </span>
                  {alert.onAction && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 shrink-0 self-center bg-white px-2 text-[11px]"
                      onClick={alert.onAction}
                    >
                      {alert.actionLabel || '立即處理'}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>

          {onRefresh && (
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="h-6 gap-1 px-1.5 text-[10.5px] text-muted-foreground"
                onClick={onRefresh}
                disabled={loading}
              >
                <RefreshCw size={11} className={loading ? 'animate-spin' : undefined} />
                重新檢查
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** 沒有外部 alerts 時才自己抓 health（獨立子元件，殼層有傳就不會多打一次請求）。 */
function SelfFetchedBanner(props: SocialHealthBannerProps) {
  const health = useContentHealth(true);
  return (
    <BannerContent
      alerts={health.alerts}
      overdue={props.overdueCount ?? readOverdueCount(health.alerts)}
      loading={health.loading}
      onRefresh={() => void health.refresh()}
      onShowOverdue={props.onShowOverdue}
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
      overdue={props.overdueCount ?? readOverdueCount(props.alerts)}
      loading={props.loading === true}
      onRefresh={props.onRefresh}
      onShowOverdue={props.onShowOverdue}
      onGoToIssues={props.onGoToIssues}
      className={props.className}
    />
  );
}
