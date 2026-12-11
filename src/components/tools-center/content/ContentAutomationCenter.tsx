import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DatabaseZap, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { useContentHealth } from '@/hooks/useContentHealth';
import { useContentInbox } from '@/hooks/useContentInbox';
import { useContentSites } from '@/hooks/useContentSites';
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
import { buildSeoRadarHash } from '@/lib/seoRadarRoute.ts';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from './shell/ContentEmptyState';
import { ContentErrorBoundary } from './shell/ContentErrorBoundary';
import {
  AdminSettingsButton,
  SocialSubNav,
  type ContentOpsNavPage,
  type SocialTodoBreakdown,
} from './social/SocialSubNav';
import { SocialHealthBanner, type SocialHealthBannerItem } from './social/SocialHealthBanner';
import { SocialAutopilotSwitch } from './social/SocialAutopilotSwitch';
import { TodayWorkbench } from './social/TodayWorkbench';
import { TopicInbox } from './social/TopicInbox';
import { SocialAccountsView } from './social/accounts/SocialAccountsView';
import { RadarView } from './social/RadarView';
import { ContentStudioView } from './social/ContentStudioView';
import { CalendarView } from './social/CalendarView';
import { LibraryView } from './social/LibraryView';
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
  view: null,
  source: null,
  action: null,
  type: null,
  redirect: null,
};

function readShell(): ContentShellRoute {
  if (typeof window === 'undefined') {
    return parseContentShell('#tools-center/social-automation?page=today&tab=review');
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
  trailing?: ReactNode;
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
 * 官網與社媒收在同一套菜單：今日待辦、內容熱點、內容排期、素材庫、賬號管理、賬號分組。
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
    if (page === 'sites' || page === 'social') {
      applyShell({ ...EMPTY_ROUTE, page: 'accounts', tab: page === 'social' ? 'social' : 'sites' }, 'push');
      return;
    }
    const target: ContentShellRoute = {
      ...EMPTY_ROUTE,
      page,
      tab: page === 'calendar' ? 'review' : null,
    };
    applyShell(target, 'push');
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

  useEffect(() => {
    if (authLoading || route.page !== 'admin' || canManage || schema !== 'ready') return;
    toast.error('管理設定只有管理層可以打開');
    openPage('calendar');
  }, [authLoading, canManage, openPage, route.page, schema]);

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
      if (alert.kind === 'credential_invalid') onAction = () => navigate('social', 'accounts', 'accounts');
      else if (alert.kind === 'review_overdue') onAction = () => openPage('calendar');
      else if (alert.kind === 'publish_failed_24h' || alert.kind === 'job_dead') {
        onAction = () => applyShell({
          ...EMPTY_ROUTE,
          page: 'calendar',
          tab: 'issues',
        }, 'push');
      } else if (alert.kind === 'source_failing' || alert.kind === 'source_empty') {
        onAction = () => openPage('radar');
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
        return (
          <ScheduleHub
            route={{ ...route, page: 'calendar', tab: route.tab || 'review' }}
            legacy={legacy}
            navigate={navigate}
            onTab={(tab) => applyShell({ ...route, page: 'calendar', tab, redirect: null }, 'push')}
          />
        );
      case 'radar':
        return <RadarView route={legacy} navigate={navigate} />;
      case 'calendar':
        return (
          <ScheduleHub
            route={route}
            legacy={legacy}
            navigate={navigate}
            onTab={(tab) => applyShell({ ...route, tab, id: tab === 'week' ? null : route.id, redirect: null }, 'push')}
          />
        );
      case 'library':
        return <LibraryView route={legacy} navigate={navigate} />;
      case 'accounts':
        return (
          <AccountsHub
            route={route}
            legacy={legacy}
            navigate={navigate}
            onSocial={() => navigate('social', 'accounts', 'accounts')}
            onSites={() => navigate('seo', 'sites')}
          />
        );
      case 'groups':
        return <SocialAccountsView route={legacy} navigate={navigate} presentation="groups" />;
      case 'review':
        return <ContentStudioView route={route} navigate={navigate} />;
      case 'studio':
        // 舊 `type=social|article` 深鏈一律收斂到統一審核工作室：
        // id 可能是 article_id（type=article）或舊 post_id（type=social），由工作室自行反查。
        return <ContentStudioView route={route} navigate={navigate} />;
      case 'admin':
        return canManage ? (
          <AdminHub
            tab={route.tab === 'usage' || route.tab === 'digest' ? route.tab : 'settings'}
            legacy={legacy}
            navigate={navigate}
            onTab={(tab) => applyShell({ ...route, tab, redirect: null }, 'push')}
          />
        ) : null;
      default:
        return <TodayWorkbench shell={{ ...route, page: 'today', tab: 'review' }} navigate={navigate} desk={desk} />;
    }
  };

  return (
    <div className="space-y-3">
      {/* 單行黏性工具列：固定高度，絕不因為告警變多而長高 */}
      <div className={isModern ? 'm-toolbar' : 'sticky top-[48px] z-30 -mx-6 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 py-2 backdrop-blur-sm'}>
        <div className="flex h-[36px] items-center gap-2">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <SocialSubNav
              page={route.page}
              tab={route.tab}
              todoCount={schema === 'ready' ? todoCount : 0}
              todoBreakdown={schema === 'ready' ? todoBreakdown : undefined}
              accountAlert={schema === 'ready' && accountAlert}
              onNavigate={openPage}
            />
          </div>
          {schema === 'ready' && (
            <div className="flex shrink-0 items-center gap-2">
              <SocialAutopilotSwitch />
              {canManage && (
                <AdminSettingsButton
                  active={route.page === 'admin'}
                  onClick={() => applyShell({ ...EMPTY_ROUTE, page: 'admin', tab: 'settings' }, 'push')}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* 告警膠囊：移出 sticky，隨頁面捲動，預設只有一行 */}
      {schema === 'ready' && (
        <SocialHealthBanner
          alerts={bannerItems}
          loading={health.loading}
          onRefresh={() => {
            void health.refresh();
            void sites.refresh();
          }}
        />
      )}

      <ContentErrorBoundary resetKey={`${route.page}/${route.tab ?? ''}/${route.id ?? ''}/${route.type ?? ''}`}>
        {renderBody()}
      </ContentErrorBoundary>
    </div>
  );
}

function ScheduleHub({
  route,
  legacy,
  navigate,
  onTab,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  onTab: (tab: string) => void;
}) {
  const known = new Set(['plan', 'logs', 'week', 'review', 'publish', 'issues', 'all', 'topics']);
  const tab = route.tab && known.has(route.tab) ? route.tab : 'review';
  const items = [
    { id: 'topics', label: '選題待確認' },
    { id: 'review', label: '待審核' },
    { id: 'week', label: '週曆排期' },
    { id: 'publish', label: '待我發佈' },
    { id: 'issues', label: '異常' },
    { id: 'logs', label: '發佈紀錄' },
    { id: 'plan', label: '站點排程表' },
  ];
  return (
    <div className="space-y-3">
      <HubTabs
        items={items}
        value={tab}
        onChange={(next) => onTab(next)}
      />
      {(tab === 'review' || tab === 'publish' || tab === 'issues' || tab === 'all') && (
        <TodayWorkbench
          shell={{ ...route, page: 'calendar', tab }}
          navigate={navigate}
        />
      )}
      {tab === 'topics' && <TopicInbox navigate={navigate} />}
      {tab === 'plan' && <PlanBoardView route={legacy} navigate={navigate} />}
      {tab === 'logs' && <PublishLogView route={legacy} navigate={navigate} initialTab="logs" />}
      {tab === 'week' && (
        <CalendarView
          route={{ zone: 'social', page: 'calendar', id: null, focus: null }}
          navigate={navigate}
        />
      )}
    </div>
  );
}

function AccountsHub({
  route,
  legacy,
  navigate,
  onSites,
  onSocial,
}: {
  route: ContentShellRoute;
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  onSites: () => void;
  onSocial: () => void;
}) {
  if (route.action === 'new') return <SiteWizard route={legacy} navigate={navigate} />;
  if (route.tab !== 'social' && route.id) return <SiteDetailView route={legacy} navigate={navigate} />;
  const social = route.tab === 'social';
  return (
    <div className="space-y-3">
      <HubTabs
        items={[
          { id: 'sites', label: '官網站點' },
          { id: 'social', label: '社媒賬號' },
        ]}
        value={social ? 'social' : 'sites'}
        onChange={(next) => (next === 'social' ? onSocial() : onSites())}
      />
      {social
        ? <SocialAccountsView route={legacy} navigate={navigate} presentation="accounts" />
        : <SiteListView route={legacy} navigate={navigate} />}
    </div>
  );
}

function AdminHub({
  tab,
  legacy,
  navigate,
  onTab,
}: {
  tab: 'settings' | 'usage' | 'digest';
  legacy: ReturnType<typeof shellToLegacy>;
  navigate: ContentNavigate;
  onTab: (tab: 'settings' | 'usage' | 'digest') => void;
}) {
  const items: { id: 'settings' | 'usage' | 'digest'; label: string }[] = [
    { id: 'settings', label: 'AI 模型與安全上限' },
    { id: 'usage', label: 'AI 用量與費用' },
    { id: 'digest', label: '每日 Email 日報' },
  ];
  return (
    <div className="space-y-3">
      <HubTabs items={items} value={tab} onChange={(next) => onTab(next)} />
      {tab === 'usage' && <UsageView route={legacy} navigate={navigate} />}
      {tab === 'digest' && <DigestView route={legacy} navigate={navigate} />}
      {tab === 'settings' && <ContentSettingsView route={legacy} navigate={navigate} />}
    </div>
  );
}
