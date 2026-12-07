import { useCallback, useEffect, useMemo, useState } from 'react';
import { DatabaseZap, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/AuthContext';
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
import { ContentEmptyState } from './shell/ContentEmptyState';
import { ContentErrorBoundary } from './shell/ContentErrorBoundary';
import { AdminSettingsButton, SocialSubNav, type ContentOpsNavPage } from './social/SocialSubNav';
import { SocialHealthBanner, type SocialHealthBannerItem } from './social/SocialHealthBanner';
import { SocialAutopilotSwitch } from './social/SocialAutopilotSwitch';
import { TodayWorkbench } from './social/TodayWorkbench';
import { SocialAccountsView } from './social/accounts/SocialAccountsView';
import { RadarView } from './social/RadarView';
import { StudioView } from './social/StudioView';
import { CalendarView } from './social/CalendarView';
import { LibraryView } from './social/LibraryView';
import { SiteListView } from './seo/SiteListView';
import { SiteWizard } from './seo/SiteWizard';
import { SiteDetailView } from './seo/SiteDetailView';
import { PlanBoardView } from './seo/PlanBoardView';
import { ArticleStudioView } from './seo/ArticleStudioView';
import { PublishLogView } from './seo/PublishLogView';
import { DigestView } from './seo/DigestView';
import { ContentSettingsView } from './seo/ContentSettingsView';
import { UsageView } from './seo/UsageView';

type SchemaState = 'checking' | 'ready' | 'missing';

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
 * 社媒自動化營運。
 * 官網與社媒收在同一套菜單：今日待辦、內容熱點、內容排期、素材庫、賬號管理、賬號分組。
 */
export function ContentAutomationCenter() {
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
    const target: ContentShellRoute = {
      page,
      id: null,
      focus: null,
      tab: page === 'today' ? 'review' : page === 'calendar' ? 'week' : page === 'accounts' ? 'sites' : null,
      view: null,
      source: null,
      action: null,
      type: null,
      redirect: null,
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
    openPage('today');
  }, [authLoading, canManage, openPage, route.page, schema]);

  const inbox = useContentInbox(schema === 'ready');
  const health = useContentHealth(schema === 'ready');
  const sites = useContentSites();
  const desk = useSocialDesk();

  const todoCount = useMemo(() => {
    const stats = desk.data?.stats;
    const failedPosts = (desk.data?.posts ?? []).filter((post) => post.status === 'failed').length;
    return (
      (stats?.pendingReview ?? 0) +
      inbox.counts.pendingReview +
      (stats?.readyToPublish ?? 0) +
      inbox.counts.manualPending +
      failedPosts +
      inbox.counts.failed +
      inbox.counts.missingKeywords
    );
  }, [desk.data, inbox.counts]);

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
      else if (alert.kind === 'review_overdue') onAction = () => openPage('today');
      else if (alert.kind === 'publish_failed_24h' || alert.kind === 'job_dead') {
        onAction = () => applyShell({
          page: 'today',
          id: null,
          focus: null,
          tab: 'issues',
          view: null,
          source: null,
          action: null,
          type: null,
          redirect: null,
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
        return <TodayWorkbench shell={route} navigate={navigate} desk={desk} />;
      case 'radar':
        return <RadarView route={legacy} navigate={navigate} />;
      case 'calendar':
        return <ScheduleHub route={route} legacy={legacy} navigate={navigate} onTab={(tab) => applyShell({ ...route, tab, id: tab === 'week' ? null : route.id, redirect: null }, 'push')} />;
      case 'library':
        return <LibraryView route={legacy} navigate={navigate} />;
      case 'accounts':
        return <AccountsHub route={route} legacy={legacy} navigate={navigate} onSocial={() => navigate('social', 'accounts', 'accounts')} onSites={() => navigate('seo', 'sites')} />;
      case 'groups':
        return <SocialAccountsView route={legacy} navigate={navigate} presentation="groups" />;
      case 'studio':
        return route.type === 'article'
          ? <ArticleStudioView route={legacy} navigate={navigate} />
          : <StudioView route={legacy} navigate={navigate} />;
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
    <div className="space-y-4">
      <div className="sticky top-[48px] z-30 -mx-6 space-y-3 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 py-3 backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SocialSubNav
            page={route.page}
            todoCount={schema === 'ready' ? todoCount : 0}
            accountAlert={schema === 'ready' && accountAlert}
            onNavigate={openPage}
          />
          {schema === 'ready' && (
            <div className="flex flex-wrap items-center gap-2">
              <SocialAutopilotSwitch />
              {canManage && (
                <AdminSettingsButton
                  active={route.page === 'admin'}
                  onClick={() => applyShell({
                    page: 'admin',
                    id: null,
                    focus: null,
                    tab: 'settings',
                    view: null,
                    source: null,
                    action: null,
                    type: null,
                    redirect: null,
                  }, 'push')}
                />
              )}
            </div>
          )}
        </div>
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
      </div>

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
  const tab = route.tab === 'plan' || route.tab === 'logs' ? route.tab : 'week';
  const items = [
    { id: 'week', label: '週日曆' },
    { id: 'plan', label: '站點排程表' },
    { id: 'logs', label: '發佈紀錄' },
  ];
  return (
    <div className="space-y-4">
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onTab(item.id)}
            className={
              tab === item.id
                ? 'rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[12.5px] font-semibold text-white'
                : 'rounded-md px-3 py-1.5 text-[12.5px] font-semibold text-slate-500 hover:bg-slate-50'
            }
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'plan' && <PlanBoardView route={legacy} navigate={navigate} />}
      {tab === 'logs' && <PublishLogView route={legacy} navigate={navigate} initialTab="logs" />}
      {tab === 'plan' && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant={route.focus === 'missing' ? 'default' : 'outline'}
            onClick={() => navigate('seo', 'plan', route.id, route.focus === 'missing' ? null : 'missing')}
          >
            {route.focus === 'missing' ? '看全部排程' : '只看缺關鍵字'}
          </Button>
        </div>
      )}
      {tab === 'week' && <CalendarView route={{ zone: 'social', page: 'calendar', id: null, focus: null }} navigate={navigate} />}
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
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
        <button
          type="button"
          onClick={onSites}
          className={!social ? 'rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[12.5px] font-semibold text-white' : 'rounded-md px-3 py-1.5 text-[12.5px] font-semibold text-slate-500'}
        >
          官網站點
        </button>
        <button
          type="button"
          onClick={onSocial}
          className={social ? 'rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[12.5px] font-semibold text-white' : 'rounded-md px-3 py-1.5 text-[12.5px] font-semibold text-slate-500'}
        >
          社媒賬號
        </button>
      </div>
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
    <div className="space-y-4">
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onTab(item.id)}
            className={
              tab === item.id
                ? 'rounded-md bg-[#0d1a2d] px-3 py-1.5 text-[12.5px] font-semibold text-white'
                : 'rounded-md px-3 py-1.5 text-[12.5px] font-semibold text-slate-500 hover:bg-slate-50'
            }
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'usage' && <UsageView route={legacy} navigate={navigate} />}
      {tab === 'digest' && <DigestView route={legacy} navigate={navigate} />}
      {tab === 'settings' && <ContentSettingsView route={legacy} navigate={navigate} />}
    </div>
  );
}
