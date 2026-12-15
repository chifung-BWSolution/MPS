import { useCallback, useEffect, useMemo, useState } from 'react';
import { DatabaseZap, AlertTriangle, ArrowLeft, CalendarDays, List, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useContentHealth } from '@/hooks/useContentHealth';
import { useContentInbox } from '@/hooks/useContentInbox';
import { useContentSites } from '@/hooks/useContentSites';
import { useContentWorkbench } from '@/hooks/useContentWorkbench';
import { useSocialDesk } from '@/hooks/useSocialDesk';
import { detectContentSchema } from '@/lib/contentApi.ts';
import {
  buildContentShellHash,
  legacyCallToShell,
  parseContentShell,
  shellToLegacy,
  type ContentShellRoute,
} from '@/lib/contentShell.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';
import { can } from '@/lib/contentPermissions.ts';
import { tabCounts } from '@/lib/contentWorkbench.ts';
import { buildSeoRadarHash } from '@/lib/seoRadarRoute.ts';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from './shell/ContentEmptyState';
import { ContentErrorBoundary } from './shell/ContentErrorBoundary';
import { SocialSubNav, type ContentOpsNavPage, type SocialTodoBreakdown } from './social/SocialSubNav';
import { SocialHealthBanner, type SocialHealthBannerItem } from './social/SocialHealthBanner';
import { SocialAutopilotSwitch } from './social/SocialAutopilotSwitch';
import { WorkbenchList } from './social/TodayWorkbench';
import { TopicInbox } from './social/TopicInbox';
import { SocialAccountsView } from './social/accounts/SocialAccountsView';
import { RadarView } from './social/RadarView';
import { ContentStudioView } from './social/ContentStudioView';
import { CalendarView } from './social/CalendarView';
import { LibraryView } from './social/LibraryView';
import { startReviewQueue } from './social/reviewQueue';
import { WORKBENCH_OVERDUE_EVENT, consumeWorkbenchOverdueIntent } from './social/SocialHealthBanner';
import { SiteListView } from './seo/SiteListView';
import { SiteWizard } from './seo/SiteWizard';
import { SiteDetailView } from './seo/SiteDetailView';
import { PlanBoardView } from './seo/PlanBoardView';
import { PublishLogView } from './seo/PublishLogView';
import { DigestView } from './seo/DigestView';
import { ContentSettingsView } from './seo/ContentSettingsView';
import { UsageView } from './seo/UsageView';

type SchemaState = 'checking' | 'ready' | 'missing';

const EMPTY_ROUTE: ContentShellRoute = {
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

/** 工作台的步驟頁籤（計畫書 §二：單排步驟制，不再有上下兩排） */
const STEP_TABS: {
  id: 'review' | 'publish' | 'published' | 'issues';
  step: string;
  label: string;
  icon?: typeof AlertTriangle;
}[] = [
  { id: 'review', step: '①', label: '待審核' },
  { id: 'publish', step: '②', label: '待發佈' },
  { id: 'published', step: '③', label: '已發佈' },
  { id: 'issues', step: '', label: '發佈失敗', icon: AlertTriangle },
];

type StepTab = (typeof STEP_TABS)[number]['id'];

const STEP_TAB_IDS = STEP_TABS.map((item) => item.id) as readonly string[];

function readShell(): ContentShellRoute {
  if (typeof window === 'undefined') {
    return parseContentShell('#tools-center/social-automation?page=calendar&tab=review&view=list');
  }
  return parseContentShell(window.location.hash);
}

function replaceHash(hash: string) {
  const next = `${window.location.pathname}${window.location.search}${hash}`;
  if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
    window.history.replaceState(null, '', next);
  }
}

/**
 * 子頁的輕量底線式頁籤（設計書 §四 模組 0-3）：
 * 不再用黑底分段條壓在主導航下面，避免四層堆疊。
 */
function HubTabs<T extends string>({
  items,
  value,
  onChange,
  trailing,
}: {
  items: { id: T; label: string; badge?: number | null }[];
  value: T;
  onChange: (id: T) => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[rgba(13,26,45,0.08)]">
      <div className="flex flex-wrap items-center gap-0.5">
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[12.5px] font-semibold transition-colors',
                active
                  ? 'border-teal-600 text-[#0d1a2d]'
                  : 'border-transparent text-slate-500 hover:border-slate-200 hover:text-[#0d1a2d]',
              )}
            >
              {item.label}
              {item.badge != null && item.badge > 0 && (
                <span
                  className={cn(
                    'rounded px-1 py-[1px] text-[10px] font-bold tabular-nums',
                    active ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500',
                  )}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {trailing}
    </div>
  );
}

/**
 * 社媒自動化營運。
 * 工作台改版（計畫書 §二）：頂部只留「工作台 / 素材庫 / ⚙️設定」三個入口。
 */
export function ContentAutomationCenter() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { systemUser, loading: authLoading } = useAuth();
  const canManage = can({ role: systemUser?.role ?? null }, 'manage_settings');
  const [route, setRoute] = useState<ContentShellRoute>(readShell);
  const [schema, setSchema] = useState<SchemaState>('checking');
  const [schemaChecking, setSchemaChecking] = useState(false);

  const applyShell = useCallback((shell: ContentShellRoute, mode: 'push' | 'replace') => {
    if (shell.redirect === 'seo-radar') {
      const hash = buildSeoRadarHash('library', shell.id);
      window.location.replace(`${window.location.pathname}${window.location.search}${hash}`);
      return;
    }
    const hash = buildContentShellHash(shell);
    if (mode === 'replace') replaceHash(hash);
    else if (window.location.hash !== hash) window.location.hash = hash;
    setRoute(shell);
  }, []);

  const navigate = useCallback<ContentNavigate>((zone, page, id, focus) => {
    applyShell(legacyCallToShell(zone, page, id, focus), 'push');
  }, [applyShell]);

  const openPage = useCallback((page: ContentOpsNavPage) => {
    if (page === 'library') {
      applyShell({ ...EMPTY_ROUTE, page: 'library', tab: 'library', view: null }, 'push');
      return;
    }
    if (page === 'settings') {
      applyShell({ ...EMPTY_ROUTE, page: 'admin', tab: 'settings', view: null }, 'push');
      return;
    }
    applyShell({ ...EMPTY_ROUTE, page: 'calendar', tab: 'review', view: 'list' }, 'push');
  }, [applyShell]);

  const checkSchema = useCallback(async () => {
    setSchemaChecking(true);
    try {
      const ready = await detectContentSchema();
      setSchema(ready ? 'ready' : 'missing');
    } catch {
      setSchema('missing');
    } finally {
      setSchemaChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkSchema();
  }, [checkSchema]);

  useEffect(() => {
    const shell = readShell();
    applyShell(shell, 'replace');
  }, [applyShell]);

  useEffect(() => {
    const onHashChange = () => applyShell(readShell(), 'replace');
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [applyShell]);

  const isSettingsArea = route.page === 'admin' || route.page === 'accounts' || route.page === 'groups';

  /** 設定頁的返回：站點詳情／接入精靈先回站點清單，其餘回工作台。 */
  const leaveSettings = useCallback(() => {
    if (route.tab === 'sites' && (route.id || route.action === 'new')) {
      applyShell({ ...EMPTY_ROUTE, page: 'admin', tab: 'sites', view: null, id: null, action: null }, 'push');
      return;
    }
    openPage('workspace');
  }, [applyShell, openPage, route.action, route.id, route.tab]);

  const selectSettingsTab = useCallback(
    (tab: string) => {
      applyShell({ ...EMPTY_ROUTE, page: 'admin', tab, view: null, id: null, action: null }, 'push');
    },
    [applyShell],
  );

  useEffect(() => {
    if (authLoading || !isSettingsArea || canManage || schema !== 'ready') return;
    toast.error('設定只有主管可以打開');
    openPage('workspace');
  }, [authLoading, canManage, isSettingsArea, openPage, schema]);

  const inbox = useContentInbox(schema === 'ready');
  const health = useContentHealth(schema === 'ready');
  const sites = useContentSites();
  const desk = useSocialDesk();

  const todoBreakdown = useMemo<SocialTodoBreakdown>(() => {
    const stats = desk.data?.stats;
    const failedPosts = (desk.data?.posts ?? []).filter((post) => post.status === 'failed').length;
    return {
      review: (stats?.pendingReview ?? 0) + inbox.counts.pendingReview,
      publish: (stats?.readyToPublish ?? 0) + inbox.counts.manualPending,
      issue: failedPosts + inbox.counts.failed + inbox.counts.missingKeywords,
    };
  }, [desk.data, inbox.counts]);

  const todoCount = todoBreakdown.review + todoBreakdown.publish + todoBreakdown.issue;

  const accountAlert = useMemo(() => {
    const siteDown = sites.sites.some((site) => site.health === 'down' || site.health === 'degraded');
    const socialDown = health.alerts.some((alert) =>
      alert.kind === 'credential_invalid' || alert.kind === 'source_failing',
    );
    return siteDown || socialDown;
  }, [health.alerts, sites.sites]);

  const bannerItems = useMemo<SocialHealthBannerItem[]>(() => {
    const siteItems: SocialHealthBannerItem[] = sites.sites
      .filter((site) => site.health === 'down' || site.health === 'degraded')
      .map((site) => ({
        kind: `site-${site.website_profile_id}`,
        severity: site.health === 'down' ? 'critical' : 'warning',
        title: `${site.profile?.website_name || '官網'}連線異常`,
        detail: site.health === 'down' ? '連線中斷，新文章發不出去。' : '連線需要再檢查一次。',
        count: 1,
        actionLabel: '立即處理',
        onAction: () => navigate('seo', 'site', site.website_profile_id),
      }));
    const healthItems: SocialHealthBannerItem[] = health.alerts.map((alert) => {
      let onAction: (() => void) | undefined;
      if (alert.kind === 'credential_invalid') onAction = () => openPage('settings');
      else if (alert.kind === 'review_overdue') onAction = () => openPage('workspace');
      else if (alert.kind === 'publish_failed_24h' || alert.kind === 'job_dead') {
        onAction = () => applyShell({ ...EMPTY_ROUTE, page: 'calendar', tab: 'issues' }, 'push');
      } else if (alert.kind === 'source_failing' || alert.kind === 'source_empty') {
        onAction = () => applyShell({ ...EMPTY_ROUTE, page: 'library', tab: 'hotspot', view: null }, 'push');
      }
      return {
        ...alert,
        actionLabel: onAction ? '立即處理' : undefined,
        onAction,
      };
    });
    return [...siteItems, ...healthItems];
  }, [applyShell, health.alerts, navigate, openPage, sites.sites]);

  if (route.redirect === 'seo-radar') return null;

  const legacy = shellToLegacy(route);

  const renderBody = () => {
    if (schema === 'missing') {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description="內容自動化的資料表還沒建立。請先執行 migration，再重新載入；在那之前這個入口不會影響其他模組。"
          action={
            <Button size="sm" variant="outline" onClick={() => void checkSchema()}>
              <RefreshCw size={13} className={schemaChecking ? 'animate-spin' : undefined} />
              重新檢查
            </Button>
          }
        />
      );
    }

    if (schema === 'checking') {
      return (
        <div className="space-y-2">
          <div className="h-24 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          <div className="h-56 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        </div>
      );
    }

    switch (route.page) {
      case 'today':
      case 'calendar':
        return (
          <ScheduleHub
            route={route}
            legacy={legacy}
            navigate={navigate}
            applyShell={applyShell}
          />
        );
      case 'library':
      case 'radar':
        return <LibraryHub route={route} legacy={legacy} navigate={navigate} applyShell={applyShell} />;
      case 'accounts':
      case 'groups':
      case 'admin':
        return canManage ? (
          <SettingsHub route={route} legacy={legacy} navigate={navigate} />
        ) : (
          <ContentEmptyState
            title="設定只有主管可以打開"
            description="你的帳號可以正常審核與發佈內容；賬號、站點與自動營運的設定請聯絡主管。"
          />
        );
      case 'review':
      case 'studio':
        // 舊 `type=social|article` 深鏈一律收斂到統一審核工作室：
        // id 可能是 article_id（type=article）或舊 post_id（type=social），由工作室自行反查。
        return <ContentStudioView route={route} navigate={navigate} />;
      default:
        return <ScheduleHub route={route} legacy={legacy} navigate={navigate} applyShell={applyShell} />;
    }
  };

  return (
    <div className="space-y-3">
      {/* 單行工具列：工作台／素材庫／設定三個入口；進入設定後換成設定選單＋返回 */}
      <div className={isModern ? 'm-toolbar' : 'sticky top-[48px] z-30 -mx-6 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 py-2 backdrop-blur-sm'}>
        <div className="flex h-[36px] items-center gap-2">
          {schema === 'ready' && isSettingsArea && canManage ? (
            <SettingsTopNav
              tab={route.tab ?? 'settings'}
              onSelect={selectSettingsTab}
              onBack={leaveSettings}
              backLabel={
                route.tab === 'sites' && (route.id || route.action === 'new')
                  ? '返回官網站點清單'
                  : '返回工作台'
              }
            />
          ) : (
            <div className="min-w-0 flex-1 overflow-x-auto">
              <SocialSubNav
                page={route.page}
                tab={route.tab}
                todoCount={schema === 'ready' ? todoCount : 0}
                todoBreakdown={schema === 'ready' ? todoBreakdown : undefined}
                accountAlert={schema === 'ready' && accountAlert}
                canManage={canManage}
                onNavigate={openPage}
              />
            </div>
          )}
        </div>
      </div>

      {/* 提醒條：全站最多一行，只在工作台出現 */}
      {schema === 'ready' && route.page === 'calendar' && (
        <SocialHealthBanner alerts={bannerItems} loading={health.loading} />
      )}

      <ContentErrorBoundary resetKey={`${route.page}/${route.tab ?? ''}/${route.id ?? ''}/${route.type ?? ''}`}>
        {renderBody()}
      </ContentErrorBoundary>
    </div>
  );
}

/**
 * 工作台：一排步驟頁籤 ＋ 右側「列表／日曆」視圖。
 * counts 由這裡唯一一份 workbench hook 提供，頁籤數字與列表不會各自打一次 API。
 */
function ScheduleHub({
  route,
  legacy,
  navigate,
  applyShell,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  applyShell: (shell: ContentShellRoute, mode: 'push' | 'replace') => void;
}) {
  const tab: StepTab = STEP_TAB_IDS.includes(route.tab ?? '')
    ? (route.tab as StepTab)
    : 'review';
  const view = route.view ?? 'list';
  const [initialOverdue] = useState(() => consumeWorkbenchOverdueIntent());
  const workbench = useContentWorkbench({ tab, overdue_only: initialOverdue });
  const counts = tabCounts(workbench.counts);

  // 頁籤或路由切回來時，讓 hook 跟上（連續審核佇列優先序也以 review 為準）。
  useEffect(() => {
    workbench.setTab(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // 提醒條「只看超時文章」：跨頁後用事件傳遞意圖。
  useEffect(() => {
    const handler = () => {
      // 事件已經處理，把一次性標記清掉，避免下次進頁又被套用。
      consumeWorkbenchOverdueIntent();
      workbench.setParams({ tab: 'review', overdue_only: true, page: 1 });
    };
    window.addEventListener(WORKBENCH_OVERDUE_EVENT, handler);
    return () => window.removeEventListener(WORKBENCH_OVERDUE_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goTab = useCallback(
    (next: StepTab) => {
      applyShell({ ...route, page: 'calendar', tab: next, view: view === 'plan' ? 'list' : view, id: null }, 'push');
    },
    [applyShell, route, view],
  );

  const goView = useCallback(
    (next: 'list' | 'calendar') => {
      applyShell({ ...route, page: 'calendar', view: next, id: null }, 'push');
    },
    [applyShell, route],
  );

  const startContinuous = useCallback(
    (ids: string[]) => {
      const first = startReviewQueue(ids);
      if (!first) {
        toast.message('目前沒有可連續審核的文章');
        return;
      }
      applyShell(
        {
          ...route,
          page: 'review',
          type: 'article',
          id: first,
          tab: null,
          view: null,
          source: null,
          action: null,
          focus: null,
          redirect: null,
        },
        'push',
      );
    },
    [applyShell, route],
  );

  return (
    <div className="space-y-3">
      {/* 單排步驟頁籤 ＋ 右側視圖切換 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.08)]">
        <div className="flex flex-wrap items-center gap-0.5">
          {STEP_TABS.map((item) => {
            const active = item.id === tab && view !== 'plan' && view !== 'logs';
            const badge =
              item.id === 'review'
                ? counts.review
                : item.id === 'publish'
                  ? counts.publish
                  : item.id === 'issues'
                    ? counts.issues
                    : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[12.5px] font-semibold transition-colors',
                  active
                    ? 'border-teal-600 text-[#0d1a2d]'
                    : 'border-transparent text-slate-500 hover:border-slate-200 hover:text-[#0d1a2d]',
                  item.id === 'issues' && active && 'border-rose-500',
                )}
              >
                {item.icon ? (
                  <item.icon
                    size={12}
                    strokeWidth={2.2}
                    className={active ? 'text-rose-500' : 'text-rose-400'}
                  />
                ) : (
                  <span aria-hidden="true" className="text-[11px]">
                    {item.step}
                  </span>
                )}
                {item.label}
                {badge != null && badge > 0 && (
                  <span
                    className={cn(
                      'rounded px-1 py-[1px] text-[10px] font-bold tabular-nums',
                      item.id === 'issues'
                        ? 'bg-rose-50 text-rose-700'
                        : active
                          ? 'bg-teal-50 text-teal-700'
                          : 'bg-slate-100 text-slate-500',
                    )}
                  >
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 pb-1">
          <Tabs
            value={view === 'list' ? 'list' : 'calendar'}
            onValueChange={(next) => goView(next === 'list' ? 'list' : 'calendar')}
          >
            <TabsList className="h-8 gap-1 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-0.5 shadow-card">
              <TabsTrigger
                value="list"
                className="h-7 gap-1 rounded px-2.5 text-[11.5px] font-semibold text-slate-500 data-[state=active]:bg-[#0d1a2d] data-[state=active]:text-white data-[state=active]:shadow-none"
              >
                <List size={12} />
                列表
              </TabsTrigger>
              <TabsTrigger
                value="calendar"
                className="h-7 gap-1 rounded px-2.5 text-[11.5px] font-semibold text-slate-500 data-[state=active]:bg-[#0d1a2d] data-[state=active]:text-white data-[state=active]:shadow-none"
              >
                <CalendarDays size={12} />
                日曆
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {view === 'logs' ? (
        <PublishLogView route={legacy} navigate={navigate} initialTab="logs" />
      ) : view === 'list' ? (
        <WorkbenchList
          shell={route}
          navigate={navigate}
          workbench={workbench}
          onContinuousReview={startContinuous}
        />
      ) : (
        <CalendarShell route={route} legacy={legacy} navigate={navigate} applyShell={applyShell} />
      )}

      {tab === 'published' && view !== 'logs' && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-[11.5px]"
            onClick={() => applyShell({ ...route, view: 'logs', tab: 'published' }, 'push')}
          >
            查看發佈紀錄
          </Button>
        </div>
      )}
    </div>
  );
}

/** 日曆視圖容器：週日曆與站點排程表同一格，用容器內的小切換區分。 */
function CalendarShell({
  route,
  legacy,
  navigate,
  applyShell,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  applyShell: (shell: ContentShellRoute, mode: 'push' | 'replace') => void;
}) {
  const view = route.view === 'plan' ? 'plan' : 'calendar';
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Tabs
          value={view}
          onValueChange={(next) =>
            applyShell({ ...route, view: next === 'plan' ? 'plan' : 'calendar' }, 'push')
          }
        >
          <TabsList className="h-8 gap-1 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-0.5 shadow-card">
            <TabsTrigger
              value="calendar"
              className="h-7 rounded px-2.5 text-[11.5px] font-semibold text-slate-500 data-[state=active]:bg-[#0d1a2d] data-[state=active]:text-white data-[state=active]:shadow-none"
            >
              週日曆
            </TabsTrigger>
            <TabsTrigger
              value="plan"
              className="h-7 rounded px-2.5 text-[11.5px] font-semibold text-slate-500 data-[state=active]:bg-[#0d1a2d] data-[state=active]:text-white data-[state=active]:shadow-none"
            >
              站點排程表
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {view === 'plan' ? (
        <PlanBoardView route={legacy} navigate={navigate} />
      ) : (
        <CalendarView
          route={{ zone: 'social', page: 'calendar', id: null, focus: null }}
          navigate={navigate}
        />
      )}
    </div>
  );
}

/** 素材庫：兩個分頁（素材庫 / 內容熱點），熱點從頂部導航收進來。 */
function LibraryHub({
  route,
  legacy,
  navigate,
  applyShell,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  applyShell: (shell: ContentShellRoute, mode: 'push' | 'replace') => void;
}) {
  const tab = route.tab === 'hotspot' ? 'hotspot' : 'library';
  return (
    <div className="space-y-3">
      <HubTabs
        items={[
          { id: 'library', label: '素材庫' },
          { id: 'hotspot', label: '內容熱點' },
        ]}
        value={tab}
        onChange={(next) => applyShell({ ...route, page: 'library', tab: next, view: null, id: null }, 'push')}
      />
      {tab === 'hotspot' ? (
        <RadarView route={legacy} navigate={navigate} />
      ) : (
        <LibraryView route={legacy} navigate={navigate} />
      )}
      {tab === 'hotspot' && <TopicInbox navigate={navigate} />}
    </div>
  );
}

/**
 * ⚙️ 設定（僅主管可見）：把官網站點、社媒賬號、賬號分組、自動營運開關
 * 與原有的 AI／用量／日報收在同一組選單。
 *
 * 選單本身由頂部工具列渲染（進入設定時取代「工作台／素材庫／設定」並多一顆返回），
 * 這裡只負責內容。
 */
const SETTINGS_ITEMS: { id: string; label: string; group: string }[] = [
  { id: 'sites', label: '官網站點', group: '賬號與站點' },
  { id: 'social', label: '社媒賬號', group: '賬號與站點' },
  { id: 'groups', label: '賬號分組', group: '賬號與站點' },
  { id: 'autopilot', label: '自動營運開關', group: '自動化' },
  { id: 'settings', label: 'AI 模型與安全上限', group: '自動化' },
  { id: 'usage', label: 'AI 用量與費用', group: '用量與日報' },
  { id: 'digest', label: '每日 Email 日報', group: '用量與日報' },
];

/** 進入設定後取代主導航的橫向選單；最左邊是返回鍵。 */
function SettingsTopNav({
  tab,
  onSelect,
  onBack,
  backLabel,
}: {
  tab: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  backLabel: string;
}) {
  const groups = [...new Set(SETTINGS_ITEMS.map((item) => item.group))];
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <button
        type="button"
        onClick={onBack}
        title={backLabel}
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 text-[12px] font-semibold text-[#0d1a2d] hover:bg-slate-50"
      >
        <ArrowLeft size={13} />
        返回
      </button>

      <nav
        aria-label="設定選單"
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card"
      >
        {groups.map((group, index) => (
          <div key={group} className="flex shrink-0 items-center gap-1">
            {index > 0 && <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-slate-200" />}
            {SETTINGS_ITEMS.filter((item) => item.group === group).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex shrink-0 items-center rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors',
                    active
                      ? 'bg-[#0d1a2d] text-white'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </div>
  );
}

function SettingsHub({
  route,
  legacy,
  navigate,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
}) {
  const tab = route.tab ?? 'settings';

  if (tab === 'sites') {
    if (route.action === 'new') return <SiteWizard route={legacy} navigate={navigate} />;
    if (route.id) return <SiteDetailView route={legacy} navigate={navigate} />;
    return <SiteListView route={legacy} navigate={navigate} />;
  }
  if (tab === 'social') {
    return <SocialAccountsView route={legacy} navigate={navigate} presentation="accounts" />;
  }
  if (tab === 'groups') {
    return <SocialAccountsView route={legacy} navigate={navigate} presentation="groups" />;
  }
  if (tab === 'usage') return <UsageView route={legacy} navigate={navigate} />;
  if (tab === 'digest') return <DigestView route={legacy} navigate={navigate} />;
  if (tab === 'autopilot') {
    return (
      <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
        <h2 className="text-[14px] font-bold text-[#0d1a2d]">自動營運</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
          關掉之後系統不再抓取熱點，也不會自動產出新的內容；已經排好的內容仍會照時間發佈。
        </p>
        <div className="mt-3">
          <SocialAutopilotSwitch />
        </div>
      </section>
    );
  }
  return <ContentSettingsView route={legacy} navigate={navigate} />;
}