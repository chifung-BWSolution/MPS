/**
 * 站點清單（M1-08、PRD §8.2.1）
 *
 * 版面：
 *   ContentPageHeader（標題＋「接入新站」）
 *   站點卡片牆（連線狀態、發佈方式、更新頻率、今日數字、主要動作與更多選單）
 *
 * 四態：loading 骨架／empty 引導接入／error 可重試／missingSchema「功能尚未啟用」。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  DatabaseZap,
  ExternalLink,
  FileText,
  Globe2,
  Loader2,
  Lock,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ServerCog,
  Settings2,
  Trash2,
  Wifi,
  XCircle,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/contentPermissions';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ContentPageHeader } from '../shell/ContentPageHeader';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { cadenceSummary } from '@/lib/contentPlanner';
import {
  isGeneratablePrimarySite,
  isStudentAcneSite,
  primarySiteIdentity,
} from '@/lib/contentPrimarySites';
import { PUBLISH_MODE_LABEL } from '@/lib/contentState';
import { domainFromUrl } from '@/lib/contentFormat';
import { contentErrorMessage } from '@/lib/contentApi';
import {
  CONTENT_NOT_ENABLED_MESSAGE,
  type ContentConnectionTestResult,
  type ContentListFocus,
  type ContentSiteStatus,
  type ContentSiteWithProfile,
} from '@/lib/contentTypes';
import type { ContentViewProps } from '@/lib/contentNavigation';
import {
  removeSite,
  runConnectionTest,
  siteDisplayName,
  useContentOverviewMetrics,
  useContentSites,
  setSiteStatus,
  type ContentSiteTodayCounts,
} from '@/hooks/useContentSites';

const EMPTY_COUNTS: ContentSiteTodayCounts = {
  generated: 0,
  pending: 0,
  published: 0,
  failed: 0,
};

type SiteMetricFocus = Exclude<ContentListFocus, 'missing'>;

const HEALTH_STATUS: Record<string, { dot: string; label: string; tone: string }> = {
  ok: { dot: 'bg-emerald-500', label: '連線正常', tone: 'text-emerald-700' },
  degraded: { dot: 'bg-amber-500', label: '連線可用（有提醒）', tone: 'text-amber-700' },
  down: { dot: 'bg-rose-500', label: '連線異常', tone: 'text-rose-700' },
  untested: { dot: 'bg-slate-300', label: '還沒測試過', tone: 'text-slate-500' },
};

function CountLink({
  label,
  value,
  valueClassName,
  onClick,
}: {
  label: string;
  value: number;
  valueClassName: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`查看${label}的文章，點文章即可編輯`}
      className="rounded px-0.5 text-left text-muted-foreground transition-colors hover:bg-white hover:text-[#0d1a2d] hover:underline"
    >
      {label} <strong className={cn('tabular-nums', valueClassName)}>{value}</strong>
    </button>
  );
}

function siteDomain(site: ContentSiteWithProfile): string {
  const raw = site.profile?.domain_url ?? '';
  return domainFromUrl(raw) || raw.replace(/^https?:\/\//i, '').replace(/\/$/, '') || '—';
}

/**
 * 判斷是否為 Beauty100。
 *
 * 不能只看 adapter：既有站點在切換成 beauty100 之前，adapter 可能仍是 manual；
 * 但名稱／網域已經是 Beauty100。這種站點也要走主站卡（沒有「移除接入」）。
 */
function isBeauty100Site(site: ContentSiteWithProfile): boolean {
  if (site.adapter === 'beauty100') return true;
  const haystack = `${siteDisplayName(site)} ${site.profile?.domain_url ?? ''} ${
    site.profile?.brand ?? ''
  }`.toLowerCase();
  return haystack.includes('beauty100');
}

function SiteCardSkeleton() {
  return (
    <div className="space-y-3 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
      <div className="flex items-center gap-2">
        <div className="h-4 w-9 animate-pulse rounded bg-slate-100" />
        <div className="h-4 w-16 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="h-4 w-40 animate-pulse rounded bg-slate-100" />
      <div className="h-3 w-28 animate-pulse rounded bg-slate-100" />
      <div className="h-3 w-full animate-pulse rounded bg-slate-100" />
      <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
      <div className="flex gap-2 pt-1">
        <div className="h-7 w-16 animate-pulse rounded bg-slate-100" />
        <div className="h-7 w-16 animate-pulse rounded bg-slate-100" />
        <div className="h-7 w-16 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
  );
}

interface SiteCardProps {
  site: ContentSiteWithProfile;
  counts: ContentSiteTodayCounts;
  canManageSites: boolean;
  busy: boolean;
  testing: boolean;
  /** 主站（已設定主站固定標籤／Beauty100 等同級站）不提供「移除接入」。 */
  primary?: boolean;
  /** V2：已綁定的社媒分組數 */
  boundGroupCount: number;
  onOpenSettings: () => void;
  onArticles: () => void;
  onPlan: () => void;
  onTest: () => void;
  onToggleStatus: () => void;
  onRemove?: () => void;
  onMetric: (focus: SiteMetricFocus) => void;
}

function SiteCard({
  site,
  counts,
  canManageSites,
  busy,
  testing,
  primary,
  boundGroupCount,
  onOpenSettings,
  onArticles,
  onPlan,
  onTest,
  onToggleStatus,
  onRemove,
  onMetric,
}: SiteCardProps) {
  const name = siteDisplayName(site);
  const paused = site.status === 'paused';
  const archived = site.status === 'archived';
  const health = HEALTH_STATUS[site.health] ?? HEALTH_STATUS.untested;
  const domainText = siteDomain(site);
  const rawDomain = site.profile?.domain_url?.trim() ?? '';
  const liveHref = rawDomain
    ? /^https?:\/\//i.test(rawDomain)
      ? rawDomain
      : `https://${rawDomain}`
    : null;
  const publishLabel = PUBLISH_MODE_LABEL[site.publish_mode] ?? '手動複製發佈';
  const primaryTag = (site.primary_tag ?? '').trim();

  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card transition-shadow hover:shadow-card-hover',
        archived && 'opacity-75',
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border border-[rgba(13,26,45,0.08)] bg-slate-50 px-2 py-0.5 text-[11px] font-semibold',
            health.tone,
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', health.dot)} />
          {health.label}
        </span>
        {primaryTag ? (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-700"
            title="主站固定標籤：所有綁定此站的社媒分組都會鎖定繼承"
          >
            <Lock size={9} /> {primaryTag}
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800"
            title="到站點設定選擇主站固定標籤，才會參與自動生成"
          >
            未設定主站標籤
          </span>
        )}
        {paused && <ContentStatusPill label="已暫停" tone="amber-outline" />}
        {archived && <ContentStatusPill label="已歸檔" tone="muted" />}
      </div>

      <div className="min-w-0">
        <button
          type="button"
          onClick={onOpenSettings}
          className="block max-w-full truncate text-left text-[15px] font-bold leading-snug text-[#0d1a2d] transition-colors hover:text-teal-700"
          title={`開啟 ${name} 的站點設定`}
        >
          {name}
        </button>
        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-muted-foreground">
          <Globe2 size={11} className="shrink-0" />
          <span className="truncate">{domainText}</span>
          <span className="text-slate-300">·</span>
          <span className="rounded bg-teal-50 px-1.5 py-0.5 font-semibold text-teal-700">
            {publishLabel}
          </span>
          <span className="text-slate-300">·</span>
          <span
            className={cn(
              'rounded px-1.5 py-0.5 font-semibold',
              boundGroupCount > 0 ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500',
            )}
          >
            {boundGroupCount > 0
              ? `已綁定 ${boundGroupCount} 個社媒分組`
              : '尚未綁定社媒分組'}
          </span>
        </p>
      </div>

      <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/70 px-2.5 py-1.5">
        <p className="flex items-center gap-1.5 text-[11.5px] text-slate-600">
          <CalendarDays size={11} className="shrink-0 text-teal-600" />
          <span className="truncate" title={cadenceSummary(site.cadence)}>
            更新頻率：{cadenceSummary(site.cadence)}
          </span>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]">
          <span className="text-[10.5px] font-semibold text-slate-400">今日</span>
          <CountLink
            label="待審"
            value={counts.pending}
            valueClassName="text-amber-700"
            onClick={() => onMetric('pending')}
          />
          <span className="text-slate-300">·</span>
          <CountLink
            label="已發"
            value={counts.published}
            valueClassName="text-teal-700"
            onClick={() => onMetric('published')}
          />
          <span className="text-slate-300">·</span>
          <CountLink
            label="失敗"
            value={counts.failed}
            valueClassName={counts.failed > 0 ? 'text-rose-600' : 'text-slate-400'}
            onClick={() => onMetric('failed')}
          />
        </div>
      </div>

      <div className="mt-auto flex items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1 px-2.5 text-[11.5px]"
          onClick={onOpenSettings}
        >
          <Settings2 size={11} />
          站點設定
        </Button>
        <Button
          size="sm"
          className="h-7 gap-1 bg-teal-600 px-2.5 text-[11.5px] hover:bg-teal-700"
          onClick={onArticles}
        >
          <FileText size={11} />
          查看文章
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 shrink-0 px-0 text-slate-500 hover:text-[#0d1a2d]"
              title="更多動作"
              aria-label="更多動作"
            >
              <MoreHorizontal size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem className="gap-2 text-[12px]" onSelect={onPlan}>
              <CalendarDays size={13} className="text-slate-500" />
              看排程
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 text-[12px]"
              onSelect={onTest}
              disabled={testing || archived}
            >
              {testing ? (
                <Loader2 size={13} className="animate-spin text-slate-500" />
              ) : (
                <Wifi size={13} className="text-slate-500" />
              )}
              測試連線
            </DropdownMenuItem>
            <DropdownMenuItem
              className="gap-2 text-[12px]"
              onSelect={onToggleStatus}
              disabled={busy || !canManageSites || archived}
            >
              {paused ? (
                <Play size={13} className="text-slate-500" />
              ) : (
                <Pause size={13} className="text-slate-500" />
              )}
              {paused ? '啟用站點' : '暫停站點'}
            </DropdownMenuItem>
            {liveHref && (
              <DropdownMenuItem
                className="gap-2 text-[12px]"
                onSelect={() => window.open(liveHref, '_blank', 'noopener,noreferrer')}
              >
                <ExternalLink size={13} className="text-slate-500" />
                前往官網
              </DropdownMenuItem>
            )}
            {onRemove && !primary && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="gap-2 text-[12px] text-rose-600 focus:bg-rose-50 focus:text-rose-700"
                  onSelect={onRemove}
                  disabled={busy || !canManageSites}
                >
                  <Trash2 size={13} />
                  移除接入
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  );
}

export function SiteListView({ navigate }: ContentViewProps) {
  const { sites, loading, error, missingSchema, refresh } = useContentSites();
  const metrics = useContentOverviewMetrics();
  const { systemUser } = useAuth();
  const canManageSites = can({ role: systemUser?.role ?? null }, 'manage_sites');
  const [busySiteId, setBusySiteId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ContentSiteWithProfile | null>(null);
  const [removing, setRemoving] = useState(false);
  const [beauty100TestOpen, setBeauty100TestOpen] = useState(false);
  const [beauty100Testing, setBeauty100Testing] = useState(false);
  const [beauty100TestResult, setBeauty100TestResult] =
    useState<ContentConnectionTestResult | null>(null);
  const [beauty100TestFailure, setBeauty100TestFailure] = useState<string | null>(null);
  const [peerTestingId, setPeerTestingId] = useState<string | null>(null);
  /** V2：content_social_groups 依 target_site_id 統計（未歸檔） */
  const [groupCounts, setGroupCounts] = useState<Record<string, number>>({});

  const beauty100Site = useMemo(
    () =>
      sites.find((site) => site.adapter === 'beauty100') ??
      sites.find((site) => isBeauty100Site(site)) ??
      null,
    [sites],
  );
  /** 主站＝已設定主站固定標籤（status 非 archived）的站點；不再用 domains 判斷。 */
  const primarySites = useMemo(() => sites.filter((site) => isGeneratablePrimarySite(site)), [sites]);
  const otherSites = useMemo(
    () => sites.filter((site) => !isGeneratablePrimarySite(site)),
    [sites],
  );

  const loadGroupCounts = useCallback(async () => {
    try {
      const { data, error: countsError } = await supabase
        .from('content_social_groups')
        .select('target_site_id')
        .eq('archived', false)
        .not('target_site_id', 'is', null);
      if (countsError) return;
      const next: Record<string, number> = {};
      for (const row of (data ?? []) as Array<Record<string, unknown>>) {
        const siteId = typeof row.target_site_id === 'string' ? row.target_site_id : '';
        if (!siteId) continue;
        next[siteId] = (next[siteId] ?? 0) + 1;
      }
      setGroupCounts(next);
    } catch {
      // 社媒分組統計失敗不影響站點清單（卡片顯示 0 組）
    }
  }, []);

  useEffect(() => {
    void loadGroupCounts();
  }, [loadGroupCounts]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), metrics.refresh(), loadGroupCounts()]);
  }, [loadGroupCounts, metrics, refresh]);

  const handleToggleStatus = useCallback(
    async (site: ContentSiteWithProfile) => {
      if (!canManageSites) {
        toast.error('沒有變更站點狀態的權限', {
          description: '只有管理層（management／system_dev）可以暫停或啟用站點。',
        });
        return;
      }
      const next: ContentSiteStatus = site.status === 'active' ? 'paused' : 'active';
      const name = siteDisplayName(site);
      setBusySiteId(site.website_profile_id);
      try {
        await setSiteStatus(site.website_profile_id, next);
        if (next === 'paused') {
          toast.success(`已暫停「${name}」`, {
            description: '排程與自動生成會停止；既有文章與排程格保留。',
          });
        } else {
          toast.success(`已啟用「${name}」`, { description: '站點恢復排程與自動生成。' });
        }
        await refresh();
      } catch (thrown) {
        toast.error('站點狀態更新失敗', { description: contentErrorMessage(thrown) });
      } finally {
        setBusySiteId(null);
      }
    },
    [canManageSites, refresh],
  );

  const handleConfirmRemove = useCallback(async () => {
    if (!removeTarget) return;
    if (!canManageSites) {
      toast.error('沒有移除接入的權限', {
        description: '只有管理層（management／system_dev）可以移除接入。',
      });
      return;
    }
    const name = siteDisplayName(removeTarget);
    setRemoving(true);
    try {
      const result = await removeSite(removeTarget.website_profile_id);
      toast.success(`已移除「${name}」的接入`, {
        description: `已刪除 ${result.deleted.sections} 個欄目、${result.deleted.slots} 個排程、${result.deleted.articles} 篇文章；可重新接入。`,
      });
      setRemoveTarget(null);
      await refreshAll();
    } catch (thrown) {
      toast.error('移除接入失敗', { description: contentErrorMessage(thrown) });
    } finally {
      setRemoving(false);
    }
  }, [canManageSites, refreshAll, removeTarget]);

  const handleTestBeauty100 = useCallback(
    async (site: ContentSiteWithProfile) => {
      if (!canManageSites) {
        toast.error('沒有測試連線的權限', {
          description: '測試 Beauty100 連線需要管理層（management／system_dev）權限。',
        });
        return;
      }
      setBeauty100TestOpen(true);
      setBeauty100Testing(true);
      setBeauty100TestResult(null);
      setBeauty100TestFailure(null);
      try {
        const result = await runConnectionTest(site.website_profile_id);
        setBeauty100TestResult(result);
        if (result.health === 'ok') {
          toast.success('Beauty100 連線測試通過', {
            description: '登入、文章、分類與封面圖片都正常。',
          });
        } else if (result.health === 'degraded') {
          toast.message('Beauty100 可用但有提醒', {
            description: '部分非必要檢查（例如網站地圖）未通過，請看逐項結果。',
          });
        } else {
          toast.error('Beauty100 連線測試未通過', {
            description: '請看逐項結果，並確認憑證或圖片資料夾設定。',
          });
        }
        // 測試本身已成功；refresh 失敗不應把結果誤報成「測試失敗」。
        try {
          await refreshAll();
        } catch (refreshError) {
          console.warn('Beauty100 test refresh failed', refreshError);
        }
      } catch (thrown) {
        const message = contentErrorMessage(thrown);
        setBeauty100TestFailure(message);
        toast.error('Beauty100 測試失敗', { description: message });
      } finally {
        setBeauty100Testing(false);
      }
    },
    [canManageSites, refreshAll],
  );

  const handleTestPeer = useCallback(
    async (site: ContentSiteWithProfile) => {
      if (!canManageSites) {
        toast.error('沒有測試連線的權限');
        return;
      }
      setPeerTestingId(site.website_profile_id);
      try {
        const result = await runConnectionTest(site.website_profile_id);
        if (result.health === 'ok') {
          toast.success(`${siteDisplayName(site)} 連線測試通過`);
        } else {
          toast.error(`${siteDisplayName(site)} 連線測試未通過`);
        }
        await refresh();
      } catch (thrown) {
        toast.error('連線測試失敗', {
          description: thrown instanceof Error ? thrown.message : '請稍後再試',
        });
      } finally {
        setPeerTestingId(null);
      }
    },
    [canManageSites, refresh],
  );

  const header = (
    <ContentPageHeader
      title="官網站點"
      subtitle="每個網站一張卡：連線好不好、多久更新一次、今天有幾篇要處理。"
      actions={
        <Button
          size="sm"
          className="gap-1"
          onClick={() => navigate('seo', 'site')}
          disabled={!canManageSites}
          title={canManageSites ? '從站點主檔選一個網站接入' : '只有管理層可以接入新站點'}
        >
          <Plus size={13} />
          接入新站
        </Button>
      }
    />
  );

  const renderBody = () => {
    if (missingSchema) {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description={CONTENT_NOT_ENABLED_MESSAGE}
          action={
            <Button size="sm" variant="outline" onClick={() => void refreshAll()}>
              <RefreshCw size={13} />
              重新檢查
            </Button>
          }
        />
      );
    }

    if (error) {
      return (
        <ContentEmptyState
          icon={AlertTriangle}
          tone="error"
          title="站點載入失敗"
          description={error}
          action={
            <Button size="sm" onClick={() => void refreshAll()}>
              <RefreshCw size={13} />
              重試
            </Button>
          }
        />
      );
    }

    if (loading && sites.length === 0) {
      return (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SiteCardSkeleton />
          <SiteCardSkeleton />
          <SiteCardSkeleton />
        </div>
      );
    }

    if (sites.length === 0) {
      return (
        <ContentEmptyState
          icon={ServerCog}
          title="還沒有接入任何站點"
          description="內容自動化以站點為單位運作：先從站點主檔挑一個網站接入，設定欄目、語言語氣與發佈節奏，之後排程與生成才會開始。"
          action={
            <>
              <Button
                size="sm"
                className="gap-1"
                onClick={() => navigate('seo', 'site')}
                disabled={!canManageSites}
              >
                <Plus size={13} />
                接入第一個站點
              </Button>
              {!canManageSites && (
                <span className="text-[12px] text-muted-foreground">
                  只有管理層可以接入站點，請洽管理員。
                </span>
              )}
            </>
          }
        />
      );
    }

    return (
      <div className="space-y-4">
        {primarySites.length > 0 ? (
          <div className="space-y-2">
            <h2 className="flex flex-wrap items-center gap-1.5 text-[13px] font-bold text-[#0d1a2d]">
              主站
              <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-teal-700">
                {primarySites.length} 個已設定主站固定標籤
              </span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {primarySites.map((site) => (
                <SiteCard
                  primary
                  key={site.website_profile_id}
                  site={site}
                  counts={metrics.perSite[site.website_profile_id] ?? EMPTY_COUNTS}
                  canManageSites={canManageSites}
                  busy={busySiteId === site.website_profile_id}
                  testing={
                    (beauty100Testing && beauty100Site?.website_profile_id === site.website_profile_id) ||
                    peerTestingId === site.website_profile_id
                  }
                  boundGroupCount={groupCounts[site.website_profile_id] ?? 0}
                  onOpenSettings={() => navigate('seo', 'site', site.website_profile_id)}
                  onArticles={() => navigate('seo', 'articles', site.website_profile_id)}
                  onPlan={() => navigate('seo', 'plan', site.website_profile_id)}
                  onMetric={(focus) => navigate('seo', 'articles', site.website_profile_id, focus)}
                  onTest={() =>
                    site.adapter === 'beauty100'
                      ? void handleTestBeauty100(site)
                      : void handleTestPeer(site)
                  }
                  onToggleStatus={() => void handleToggleStatus(site)}
                />
              ))}
            </div>
          </div>
        ) : (
          <section className="rounded-lg border border-dashed border-[rgba(13,26,45,0.12)] bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-[#0d1a2d]">還沒有主站</h3>
                <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-slate-600">
                  主站＝已設定「主站固定標籤」的站點。到站點設定選一個主站固定標籤後，這裡會出現主站卡，
                  其下綁定的社媒分組都會自動鎖定繼承這個標籤。
                </p>
              </div>
              <Button
                size="sm"
                className="shrink-0 gap-1"
                onClick={() => navigate('seo', 'site')}
                disabled={!canManageSites}
                title={canManageSites ? '從站點主檔接入並設定主站固定標籤' : '只有管理層可以接入站點'}
              >
                <Plus size={13} />
                接入站點並設定主標籤
              </Button>
            </div>
          </section>
        )}

        {otherSites.length > 0 && (
          <div className="space-y-2">
            <h2 className="text-[13px] font-bold text-[#0d1a2d]">其他站點</h2>
            <p className="text-[11.5px] text-muted-foreground">
              尚未設定主站固定標籤的站點：仍可管理與發佈，但不會參與熱點自動生成與分組分流。
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {otherSites.map((site) => {
                const protectedPrimary =
                  isBeauty100Site(site) || isStudentAcneSite(primarySiteIdentity(site));
                return (
                  <SiteCard
                    key={site.website_profile_id}
                    site={site}
                    primary={protectedPrimary}
                    counts={metrics.perSite[site.website_profile_id] ?? EMPTY_COUNTS}
                    canManageSites={canManageSites}
                    busy={busySiteId === site.website_profile_id}
                    testing={peerTestingId === site.website_profile_id}
                    boundGroupCount={groupCounts[site.website_profile_id] ?? 0}
                    onOpenSettings={() => navigate('seo', 'site', site.website_profile_id)}
                    onArticles={() => navigate('seo', 'articles', site.website_profile_id)}
                    onPlan={() => navigate('seo', 'plan', site.website_profile_id)}
                    onMetric={(focus) => navigate('seo', 'articles', site.website_profile_id, focus)}
                    onTest={() =>
                      site.adapter === 'beauty100'
                        ? void handleTestBeauty100(site)
                        : void handleTestPeer(site)
                    }
                    onToggleStatus={() => void handleToggleStatus(site)}
                    onRemove={protectedPrimary ? undefined : () => setRemoveTarget(site)}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {header}
      {renderBody()}

      <Dialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => {
          if (!open && !removing) setRemoveTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px]">
              移除「{removeTarget ? siteDisplayName(removeTarget) : ''}」的接入？
            </DialogTitle>
            <DialogDescription className="space-y-2 text-[12.5px] leading-relaxed">
              <span className="block">
                移除後，這個站點會回到「未接入」，你可以重新走一次接入精靈。
              </span>
              <span className="block">
                以下內容會一併刪除，且無法復原：欄目、排程格、文章與版本紀錄、憑證、健康檢查紀錄。
              </span>
              <span className="block">
                不會影響：官網清單（網站+系統）、GSC 與廣告資料、其他模組；素材庫圖片仍會保留。
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRemoveTarget(null)}
              disabled={removing}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              size="sm"
              className="gap-1.5"
              onClick={() => void handleConfirmRemove()}
              disabled={!canManageSites || removing}
            >
              {removing && <Loader2 size={13} className="animate-spin" />}
              確認移除接入
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={beauty100TestOpen}
        onOpenChange={(open) => {
          if (!open && !beauty100Testing) setBeauty100TestOpen(false);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15px]">
              <Wifi size={15} className="text-teal-600" />
              Beauty100 連線測試
            </DialogTitle>
            <DialogDescription className="text-[12.5px] leading-relaxed">
              會實際登入 Beauty100、讀取網站文章、上傳並刪除一個檢查檔、確認封面圖片可讀；
              <b>不會發佈文章</b>。
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-[120px] space-y-2">
            {beauty100Testing ? (
              <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-4 text-[12px] text-slate-600">
                <Loader2 size={14} className="animate-spin text-teal-600" />
                正在登入、讀取文章與確認封面圖片...
              </div>
            ) : beauty100TestFailure ? (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-3 text-[12px] leading-relaxed text-rose-700">
                <p className="font-semibold">測試失敗</p>
                <p className="mt-1">{beauty100TestFailure}</p>
              </div>
            ) : beauty100TestResult ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <ContentStatusPill status={beauty100TestResult.health} machine="health" />
                  <span className="text-[11.5px] text-muted-foreground">
                    {beauty100TestResult.checks.filter((check) => check.ok).length}／
                    {beauty100TestResult.checks.length} 項通過
                  </span>
                </div>
                <ul className="space-y-1.5">
                  {beauty100TestResult.checks.map((check) => (
                    <li
                      key={check.kind}
                      className={cn(
                        'flex items-start gap-2 rounded-md border px-2.5 py-2 text-[12px] leading-relaxed',
                        check.ok
                          ? 'border-emerald-100 bg-emerald-50/50'
                          : 'border-rose-200 bg-rose-50/50',
                      )}
                    >
                      {check.ok ? (
                        <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
                      ) : (
                        <XCircle size={13} className="mt-0.5 shrink-0 text-rose-600" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-700">{check.label}</p>
                        <p className="break-words text-[11.5px] text-slate-500">{check.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-[12px] text-muted-foreground">尚未測試。</p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setBeauty100TestOpen(false)}
              disabled={beauty100Testing}
            >
              關閉
            </Button>
            <Button
              size="sm"
              className="gap-1.5 bg-teal-600 hover:bg-teal-700"
              onClick={() => {
                if (beauty100Site) void handleTestBeauty100(beauty100Site);
              }}
              disabled={
                beauty100Testing ||
                !beauty100Site ||
                beauty100Site.adapter !== 'beauty100' ||
                beauty100Site.publish_mode !== 'direct'
              }
            >
              {beauty100Testing ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              重測
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
