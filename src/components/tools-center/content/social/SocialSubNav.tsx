import { Images, LayoutDashboard, Settings2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ContentShellPage } from '@/lib/contentShell.ts';
import type { WorkbenchCounts } from '@/lib/contentWorkbench.ts';
import { useContentWorkbench } from '@/hooks/useContentWorkbench';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * 工作台改版（計畫書 §二）：頂部只留三個入口。
 *   `工作台`（預設首頁）· `素材庫`（含「熱點」分頁）· `⚙️ 設定`（按權限隱藏，僅主管）
 *
 * 官網站點／社媒賬號／賬號分組／自動營運開關全部收進「設定」，
 * 前線營運人員不會在工作台誤觸賬號綁定或暫停自動排程。
 */
export type ContentOpsNavPage = 'workspace' | 'library' | 'settings';

export interface SocialTodoBreakdown {
  /** 待審核（社媒批次＋網站文章） */
  review: number;
  /** 待我發佈 */
  publish: number;
  /** 異常（發佈失敗＋缺關鍵字） */
  issue: number;
}

export interface SocialSubNavProps {
  page: ContentShellPage;
  tab?: string | null;
  /** 總數；不給時由下面三個細項或 workbench counts 相加 */
  todoCount?: number;
  /** 拆解數字，用來決定徽章顏色與 Hover 明細（舊殼層用） */
  todoBreakdown?: SocialTodoBreakdown;
  /** V2 workbench 精確計數（優先於 todoBreakdown） */
  reviewCount?: number;
  publishCount?: number;
  issueCount?: number;
  /** 後端 counts 原物件（含 overdue48h）；有給時優先使用 */
  counts?: WorkbenchCounts;
  /** 逾期未審主文包數（tooltip 顯示） */
  overdueCount?: number;
  accountAlert: boolean;
  /** 「⚙️ 設定」是否可見（僅主管／管理員） */
  canManage: boolean;
  onNavigate: (page: ContentOpsNavPage) => void;
}

/** 徽章顏色：有異常→玫瑰紅；只有待審→琥珀；只有待發→Teal */
function badgeTone(breakdown: SocialTodoBreakdown): string {
  if (breakdown.issue > 0) return 'bg-rose-500';
  if (breakdown.review > 0) return 'bg-amber-500';
  if (breakdown.publish > 0) return 'bg-teal-600';
  return 'bg-slate-400';
}

interface ResolvedTodo {
  breakdown: SocialTodoBreakdown;
  total: number;
  overdue: number;
}

function resolveFromProps(props: SocialSubNavProps): ResolvedTodo | null {
  const hasExplicit =
    props.counts != null ||
    props.reviewCount != null ||
    props.publishCount != null ||
    props.issueCount != null;
  if (!hasExplicit) return null;
  const review = props.counts?.review ?? props.reviewCount ?? props.todoBreakdown?.review ?? 0;
  const publish = props.counts?.publish ?? props.publishCount ?? props.todoBreakdown?.publish ?? 0;
  const issue = props.counts?.issues ?? props.issueCount ?? props.todoBreakdown?.issue ?? 0;
  const breakdown = { review, publish, issue };
  return {
    breakdown,
    total: props.todoCount ?? review + publish + issue,
    overdue: props.overdueCount ?? props.counts?.overdue48h ?? 0,
  };
}

function navActive(item: ContentOpsNavPage, page: ContentShellPage): boolean {
  if (item === 'workspace') return page === 'calendar' || page === 'today';
  if (item === 'library') return page === 'library' || page === 'radar';
  return page === 'admin' || page === 'accounts' || page === 'groups';
}

function NavShell({
  page,
  todo,
  accountAlert,
  canManage,
  onNavigate,
}: {
  page: ContentShellPage;
  todo: ResolvedTodo;
  accountAlert: boolean;
  canManage: boolean;
  onNavigate: (page: ContentOpsNavPage) => void;
}) {
  const tooltipText = `待審 ${todo.breakdown.review} · 待我發佈 ${todo.breakdown.publish} · 異常 ${todo.breakdown.issue}${
    todo.overdue > 0 ? ` · 逾期 48h ${todo.overdue}` : ''
  }`;

  const items: { page: ContentOpsNavPage; label: string; icon: typeof LayoutDashboard; show: boolean }[] = [
    { page: 'workspace', label: '工作台', icon: LayoutDashboard, show: true },
    { page: 'library', label: '素材庫', icon: Images, show: true },
    { page: 'settings', label: '設定', icon: Settings2, show: canManage },
  ];

  return (
    <nav
      aria-label="社媒自動化營運"
      className="flex min-w-0 flex-1 flex-nowrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card"
    >
      <TooltipProvider delayDuration={200}>
        {items
          .filter((item) => item.show)
          .map((item) => {
            const active = navActive(item.page, page);
            const Icon = item.icon;
            const badge =
              item.page === 'workspace' && todo.total > 0 ? (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums',
                    badgeTone(todo.breakdown),
                  )}
                >
                  {todo.total > 99 ? '99+' : todo.total}
                </span>
              ) : null;

            return (
              <Tooltip key={item.page}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.page)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors',
                      active
                        ? 'bg-[#0d1a2d] text-white'
                        : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
                    )}
                  >
                    <Icon
                      size={13}
                      strokeWidth={2}
                      className={active ? 'text-teal-300' : 'text-slate-400'}
                    />
                    {item.label}
                    {badge}
                    {item.page === 'workspace' && accountAlert && (
                      <span
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500"
                        aria-label="有賬號需要處理"
                      />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-[11px]">
                  {item.page === 'workspace'
                    ? tooltipText
                    : item.page === 'settings'
                      ? accountAlert
                        ? '有社媒授權或網站連線需要處理'
                        : '官網站點、社媒賬號、賬號分組與自動營運'
                      : '素材庫與內容熱點'}
                </TooltipContent>
              </Tooltip>
            );
          })}
      </TooltipProvider>
    </nav>
  );
}

/**
 * 沒有外部計數時才自己抓 workbench counts（獨立子元件，
 * 有傳計數的殼層不會多打一次 `workbench_list`）。
 */
function SelfFetchedNav(props: SocialSubNavProps) {
  const workbench = useContentWorkbench({ tab: 'all' });
  const counts = workbench.counts;
  const todo: ResolvedTodo = {
    breakdown: { review: counts.review, publish: counts.publish, issue: counts.issues },
    total: counts.review + counts.publish + counts.issues,
    overdue: counts.overdue48h,
  };
  return (
    <NavShell
      page={props.page}
      todo={todo}
      accountAlert={props.accountAlert}
      canManage={props.canManage}
      onNavigate={props.onNavigate}
    />
  );
}

/** 社媒自動化營運的三格菜單。審核室與管理設定不佔這一列。 */
export function SocialSubNav(props: SocialSubNavProps) {
  const resolved = resolveFromProps(props);
  if (resolved) {
    return (
      <NavShell
        page={props.page}
        todo={resolved}
        accountAlert={props.accountAlert}
        canManage={props.canManage}
        onNavigate={props.onNavigate}
      />
    );
  }
  // 舊殼層只傳 todoBreakdown / todoCount 時，沿用原本的拆解，避免重複請求。
  if (props.todoBreakdown) {
    const { review, publish, issue } = props.todoBreakdown;
    return (
      <NavShell
        page={props.page}
        todo={{
          breakdown: props.todoBreakdown,
          total: props.todoCount ?? review + publish + issue,
          overdue: props.overdueCount ?? 0,
        }}
        accountAlert={props.accountAlert}
        canManage={props.canManage}
        onNavigate={props.onNavigate}
      />
    );
  }
  return <SelfFetchedNav {...props} />;
}
