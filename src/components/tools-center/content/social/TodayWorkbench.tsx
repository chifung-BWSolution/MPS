/**
 * 今日待辦 V2（設計書 §5.1、§5.2）
 *
 * 一張卡 = 一個「主文內容包」：官網主文是主角，底下各分組的社媒分流是緊湊矩陣列。
 * 唯一資料源 = `content-social:workbench_list`（`useContentWorkbench`）：
 *   - 首次載入顯示 4 張與真實卡片等高（約 112px）的結構化骨架，資料到齊後 150ms 淡入；
 *   - 20 秒靜默輪詢只更新內容，不重開骨架、頁籤數字不閃跳（數字一律用後端 counts）。
 *
 * props：`{ shell, navigate, desk? }`。`desk` 只為相容舊殼層保留，本頁不再使用。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  DatabaseZap,
  ExternalLink,
  FileText,
  ImageIcon,
  Layers,
  Loader2,
  Lock,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { SocialDeskHook } from '@/hooks/useSocialDesk';
import { useContentSites } from '@/hooks/useContentSites';
import { useContentTags } from '@/hooks/useContentTags';
import { useContentWorkbench } from '@/hooks/useContentWorkbench';
import { contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';
import { formatZoneDateTime } from '@/lib/contentFormat.ts';
import { buildContentShellHash, parseContentShell, type ContentShellRoute } from '@/lib/contentShell.ts';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import {
  TAG_COLOR_CLASS,
  lockedTagClass,
  tagChipClass,
  type ContentTag,
  type ContentTagColorToken,
} from '@/lib/contentTags.ts';
import {
  ORIGIN_BADGE_CLASS,
  WORKBENCH_ORIGIN_LABEL,
  articleBucket,
  distributionNeedsAttention,
  distributionStatusText,
  isPackageReviewable,
  packageDistributionSummary,
  tabCounts,
  type WorkbenchDistribution,
  type WorkbenchDistributionPlatform,
  type WorkbenchPackage,
  type WorkbenchTab,
} from '@/lib/contentWorkbench.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { QuickPasteHotspotDialog, type QuickPasteHotspotInput } from './QuickPasteHotspotDialog';
import { relativeFromNow } from './socialStatus';
import {
  WORKBENCH_OVERDUE_EVENT,
  consumeWorkbenchOverdueIntent,
} from './SocialHealthBanner';

/**
 * 殼層路由的 `page` 聯集尚未包含 V2 的 `review`（由 fe-studio 在殼層實作）。
 * 這裡保留字串原樣交給 buildContentShellHash，等殼層補上型別即可無痛相容。
 */
const REVIEW_SHELL_PAGE = 'review' as unknown as ContentShellRoute['page'];

const TAB_ITEMS: { id: WorkbenchTab; label: string }[] = [
  { id: 'review', label: '待審核' },
  { id: 'publish', label: '待我發佈' },
  { id: 'issues', label: '異常' },
  { id: 'all', label: '全部內容' },
];

type OriginFilter = 'all' | 'hotspot' | 'seo_keyword' | 'manual';

const ORIGIN_FILTERS: { id: OriginFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'hotspot', label: '熱點' },
  { id: 'seo_keyword', label: 'SEO' },
  { id: 'manual', label: '手動' },
];

function isWorkbenchTab(value: string | null | undefined): value is WorkbenchTab {
  return value === 'review' || value === 'publish' || value === 'issues' || value === 'all';
}

function asOriginFilter(value: string | undefined): OriginFilter {
  return value === 'hotspot' || value === 'seo_keyword' || value === 'manual' ? value : 'all';
}

function siteDotClass(color: string | null | undefined): string {
  const token = (color ?? '') as ContentTagColorToken;
  return TAG_COLOR_CLASS[token]?.dot ?? 'bg-teal-500';
}

function openShellRoute(route: ContentShellRoute) {
  const hash = buildContentShellHash(route);
  if (window.location.hash !== hash) window.location.hash = hash;
}

/** 平台膠囊：`IG 2/2`、`Threads 待審`、失敗紅 */
function PlatformPill({
  platform,
  distribution,
}: {
  platform: WorkbenchDistributionPlatform;
  distribution: WorkbenchDistribution;
}) {
  const label = socialPlatformLabel(platform.platform);
  const failed = platform.failed > 0;
  const allDone = platform.total > 0 && platform.done >= platform.total;
  let suffix: string;
  if (failed) suffix = '失敗';
  else if (allDone) suffix = platform.total > 1 ? `${platform.done}/${platform.total}` : '已發';
  else if (distribution.status === 'changes_requested') suffix = '需改';
  else if (distribution.status === 'pending_review') suffix = '待審';
  else if (distribution.status === 'scheduled' || distribution.status === 'approved')
    suffix = '待發';
  else if (platform.total > 1) suffix = `${platform.done}/${platform.total}`;
  else suffix = '待發';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border px-1.5 py-[1px] text-[10.5px] font-medium',
        failed
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : allDone
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : 'border-[rgba(13,26,45,0.08)] bg-slate-50 text-slate-600',
      )}
    >
      {allDone && <Check size={9} strokeWidth={3} />}
      {label}
      <span className={cn('font-semibold tabular-nums', failed && 'text-rose-700')}>{suffix}</span>
    </span>
  );
}

/** 分組矩陣列：組名 + 鎖定主標籤 + 自訂標籤 + 平台膠囊 + 狀態 */
function DistributionRow({
  distribution,
  tags,
}: {
  distribution: WorkbenchDistribution;
  tags: ContentTag[];
}) {
  const stale = distribution.is_stale;
  const needsAttention = distributionNeedsAttention(distribution);
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2 py-1',
        stale
          ? 'border-orange-200 bg-orange-50/40'
          : 'border-[rgba(13,26,45,0.06)] bg-slate-50/50',
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-1 text-[11.5px] font-bold text-[#0d1a2d]">
        <ChevronRight size={11} className="shrink-0 text-slate-400" />
        <span className="truncate">{distribution.group_name || '未命名分組'}</span>
      </span>

      {distribution.locked_tag && (
        <span
          className={cn(
            'inline-flex items-center gap-0.5 rounded border px-1.5 py-[1px] text-[10.5px] font-bold',
            lockedTagClass(distribution.locked_tag, tags),
          )}
          title={`主站固定標籤（鎖定，不可在分組內刪除）：${distribution.locked_tag}`}
        >
          <Lock size={9} strokeWidth={3} />
          {distribution.locked_tag}
        </span>
      )}

      {distribution.group_tags.slice(0, 5).map((tag) => (
        <span
          key={`${distribution.post_id}-${tag}`}
          className={cn(
            'rounded border px-1.5 py-[1px] text-[10.5px] font-medium',
            tagChipClass(tag, tags),
          )}
        >
          #{tag}
        </span>
      ))}

      <span className="flex flex-wrap items-center gap-1">
        {distribution.platforms.map((platform) => (
          <PlatformPill
            key={`${distribution.post_id}-${platform.platform}`}
            platform={platform}
            distribution={distribution}
          />
        ))}
      </span>

      {stale && (
        <span className="rounded border border-orange-200 bg-orange-50 px-1.5 py-[1px] text-[10px] font-bold text-orange-700">
          主文已更新
        </span>
      )}

      <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[10.5px]">
        {distribution.rejection_reason && (
          <span
            className="max-w-[220px] truncate text-rose-600"
            title={distribution.rejection_reason}
          >
            退回：{distribution.rejection_reason}
          </span>
        )}
        <span
          className={cn(
            'rounded px-1.5 py-[1px] font-bold',
            needsAttention ? 'bg-amber-50 text-amber-700' : 'bg-white text-slate-500',
          )}
        >
          {distributionStatusText(distribution.status)}
        </span>
      </span>
    </div>
  );
}

/** 96×72 圓角封面；無圖時柔和品牌色佔位＋載入 spinner */
function CoverThumb({
  url,
  generating,
}: {
  url: string | null;
  generating: boolean;
}) {
  return (
    <div className="h-[72px] w-[96px] shrink-0 overflow-hidden rounded-md border border-[rgba(13,26,45,0.08)] bg-gradient-to-br from-teal-50 to-teal-100/70">
      {url ? (
        <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          {generating ? (
            <Loader2 size={16} className="animate-spin text-teal-500" />
          ) : (
            <ImageIcon size={18} className="text-teal-500/70" />
          )}
        </div>
      )}
    </div>
  );
}

function PackageCard({
  item,
  tags,
  deriving,
  onDerive,
  onReview,
  onOpenStudio,
}: {
  item: WorkbenchPackage;
  tags: ContentTag[];
  deriving: boolean;
  onDerive: (item: WorkbenchPackage) => void;
  onReview: (articleId: string) => void;
  onOpenStudio: (articleId: string) => void;
}) {
  const bucket = articleBucket(item.status);
  const reviewable = isPackageReviewable(item);
  const originLabel = WORKBENCH_ORIGIN_LABEL[item.origin] ?? item.origin;
  const siteName = item.site?.name || '未命名站點';
  const distributionSummary = packageDistributionSummary(item);

  const sourceLine = (() => {
    if (item.origin === 'hotspot') {
      return `來源熱點：${item.event?.title || '—'} · ${item.site?.channel_label || '手動發佈'}`;
    }
    if (item.origin === 'seo_keyword') {
      return `SEO 關鍵字：${item.keyword?.text || '—'} · ${item.site?.channel_label || '手動發佈'}`;
    }
    return `手動主文 · ${item.site?.channel_label || '手動發佈'}`;
  })();

  const cta = (() => {
    if (bucket === 'review' && reviewable) {
      return (
        <Button size="sm" className="gap-1" onClick={() => onReview(item.article_id)}>
          進入審核 <ArrowRight size={13} />
        </Button>
      );
    }
    if (bucket === 'publish') {
      return (
        <Button size="sm" className="gap-1" onClick={() => onOpenStudio(item.article_id)}>
          開啟發佈助手 <ArrowRight size={13} />
        </Button>
      );
    }
    if (bucket === 'issue') {
      return (
        <Button
          size="sm"
          variant="outline"
          className="gap-1 border-rose-200 text-rose-700 hover:bg-rose-50"
          onClick={() => onOpenStudio(item.article_id)}
        >
          去處理 <ArrowRight size={13} />
        </Button>
      );
    }
    return (
      <Button
        size="sm"
        variant="outline"
        className="gap-1"
        onClick={() => onOpenStudio(item.article_id)}
      >
        查看內容 <ArrowRight size={13} />
      </Button>
    );
  })();

  return (
    <article
      data-testid="workbench-package-card"
      className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card transition-shadow hover:shadow-card-hover"
    >
      <div className="flex items-start gap-3">
        <CoverThumb url={item.cover_url} generating={item.cover_generating} />

        <div className="min-w-0 flex-1">
          {/* 標頭列：站點 · 主站標籤 · 來源 · 狀態 · 相對時間 · 逾期 */}
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#0d1a2d]">
              <span className={cn('h-1.5 w-1.5 rounded-full', siteDotClass(item.site?.primary_tag_color))} />
              {siteName}
            </span>
            {item.site?.primary_tag && (
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 rounded border px-1.5 py-[1px] text-[10.5px] font-bold',
                  lockedTagClass(item.site.primary_tag, tags),
                )}
                title="主站固定標籤（所屬分組自動繼承並鎖定）"
              >
                <Lock size={9} strokeWidth={3} />
                {item.site.primary_tag}
              </span>
            )}
            <span className="text-[11px] text-slate-300">·</span>
            <span
              className={cn(
                'rounded px-1.5 py-[1px] text-[10.5px] font-bold',
                ORIGIN_BADGE_CLASS[item.origin] ?? 'bg-slate-50 text-slate-600',
              )}
            >
              {originLabel}
            </span>
            <ContentStatusPill machine="article" status={item.status} className="py-[1px] text-[10.5px]" />
            <span className="text-[11px] text-slate-400">
              {relativeFromNow(item.updated_at || item.created_at)}
            </span>
            {item.is_overdue_48h && (
              <span className="inline-flex items-center gap-0.5 rounded border border-rose-200 bg-rose-50 px-1.5 py-[1px] text-[10px] font-bold text-rose-700">
                <Clock size={9} strokeWidth={3} />
                逾期 48h
              </span>
            )}
            {bucket === 'publish' && item.scheduled_publish_at && (
              <span className="inline-flex items-center gap-0.5 text-[10.5px] text-teal-700">
                <Clock size={9} />
                預計 {formatZoneDateTime(item.scheduled_publish_at)}
              </span>
            )}
          </div>

          {/* 標題 2 行 */}
          <h3 className="mt-1 line-clamp-2 text-[14.5px] font-bold leading-snug text-[#0d1a2d]">
            {item.title || '未命名主文'}
          </h3>

          {/* 來源行 */}
          <p className="mt-0.5 flex min-w-0 items-center gap-1 truncate text-[12px] text-muted-foreground">
            <span className="truncate">{sourceLine}</span>
            {item.origin === 'hotspot' && item.event?.url && (
              <a
                href={item.event.url}
                target="_blank"
                rel="noreferrer noopener"
                onClick={(event) => event.stopPropagation()}
                className="shrink-0 text-slate-400 hover:text-teal-700"
                title="打開熱點原文"
                aria-label="打開熱點原文"
              >
                <ExternalLink size={11} />
              </a>
            )}
          </p>

          {/* 退回理由 */}
          {item.rejection_reason?.trim() && (
            <p className="mt-1.5 rounded border border-orange-200 bg-orange-50/80 px-2 py-1 text-[11.5px] leading-relaxed text-orange-800">
              <span className="font-semibold">主管退回意見：</span>
              {item.rejection_reason}
            </p>
          )}

          {/* 分組矩陣（0..N） */}
          <div className="mt-1.5 space-y-1">
            {item.distributions.length > 0 ? (
              item.distributions.map((distribution) => (
                <DistributionRow
                  key={distribution.post_id}
                  distribution={distribution}
                  tags={tags}
                />
              ))
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-[rgba(13,26,45,0.14)] bg-slate-50/40 px-2 py-1.5">
                <span className="text-[11.5px] text-slate-500">尚未派發社媒分組</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 gap-1 px-2 text-[11px] font-semibold"
                  disabled={deriving}
                  onClick={() => onDerive(item)}
                >
                  {deriving ? (
                    <Loader2 size={11} className="animate-spin" />
                  ) : (
                    <Plus size={11} />
                  )}
                  依分組標籤生成社媒導流
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
          {cta}
          {distributionSummary && (
            <span className="text-[10.5px] font-medium text-slate-400">{distributionSummary}</span>
          )}
          {item.live_url && (
            <a
              href={item.live_url}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-teal-700 hover:underline"
            >
              查看官網 <ExternalLink size={10} />
            </a>
          )}
        </div>
      </div>
    </article>
  );
}

/** 與真實卡片等高的結構化骨架（縮圖框、元資料條、標題條、分組矩陣條） */
function WorkbenchSkeleton() {
  return (
    <div className="space-y-2" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          className="flex min-h-[112px] gap-3 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card"
        >
          <div className="h-[72px] w-[96px] shrink-0 animate-pulse rounded-md bg-slate-100" />
          <div className="min-w-0 flex-1 space-y-2 py-0.5">
            <div className="flex items-center gap-1.5">
              <div className="h-3 w-4 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-16 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-10 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-12 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-slate-100" />
            <div className="h-7 w-full animate-pulse rounded-md bg-slate-50" />
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <div className="h-7 w-20 animate-pulse rounded-md bg-slate-100" />
            <div className="h-3 w-12 animate-pulse rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TabBar({
  active,
  counts,
  onSelect,
  extra,
}: {
  active: WorkbenchTab;
  counts: ReturnType<typeof tabCounts>;
  onSelect: (tab: WorkbenchTab) => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
      {TAB_ITEMS.map((tab) => {
        const selected = active === tab.id;
        const badge =
          tab.id === 'review'
            ? counts.review
            : tab.id === 'publish'
              ? counts.publish
              : tab.id === 'issues'
                ? counts.issues
                : null;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onSelect(tab.id)}
            aria-current={selected ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors',
              selected ? 'bg-[#0d1a2d] text-white' : 'text-slate-600 hover:bg-slate-50',
            )}
          >
            {tab.label}
            {badge != null && (
              <span
                className={cn(
                  'rounded px-1 py-[1px] text-[10px] font-bold tabular-nums',
                  selected ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600',
                )}
              >
                {badge > 99 ? '99+' : badge}
              </span>
            )}
          </button>
        );
      })}
      {extra}
    </div>
  );
}

export function TodayWorkbench({
  shell,
  navigate,
  desk: _desk,
}: {
  shell: ContentShellRoute;
  navigate: ContentNavigate;
  /** 舊殼層相容用；V2 的資料一律來自 useContentWorkbench。 */
  desk?: SocialDeskHook;
}) {
  const initialTab = isWorkbenchTab(shell.tab) ? shell.tab : 'review';
  const [initialOverdue] = useState(() => consumeWorkbenchOverdueIntent());
  const workbench = useContentWorkbench({ tab: initialTab, overdue_only: initialOverdue });

  const tagsHook = useContentTags();
  const sitesHook = useContentSites();

  const [searchInput, setSearchInput] = useState(workbench.params.search ?? '');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [derivingId, setDerivingId] = useState<string | null>(null);
  const [fadeIn, setFadeIn] = useState(false);
  const [pasteBusy, setPasteBusy] = useState(false);

  const { setParams, setTab, setPage, refresh } = workbench;

  // 資料首次到齊後 150ms 淡入（之後的輪詢不再重播）。
  useEffect(() => {
    if (workbench.loading) return;
    const frame = window.requestAnimationFrame(() => setFadeIn(true));
    return () => window.cancelAnimationFrame(frame);
  }, [workbench.loading]);

  // 舊殼層以 hash 切頁籤時同步（只在 shell.tab 真的變動時跟隨，
  // 避免使用者在頁內切頁籤後被舊的 shell.tab 拉回去）。
  const shellTabRef = useRef(shell.tab);
  useEffect(() => {
    if (shell.tab === shellTabRef.current) return;
    shellTabRef.current = shell.tab;
    if (isWorkbenchTab(shell.tab)) setTab(shell.tab);
  }, [shell.tab, setTab]);

  // 告警條「僅看逾期」：跨頁導航後用事件／一次性標記傳遞。
  useEffect(() => {
    const handler = () => {
      setParams({ tab: 'review', overdue_only: true, page: 1 });
    };
    window.addEventListener(WORKBENCH_OVERDUE_EVENT, handler);
    return () => window.removeEventListener(WORKBENCH_OVERDUE_EVENT, handler);
  }, [setParams]);

  // 搜尋輸入 300ms 去抖，避免每個字都打一次 API。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if ((workbench.params.search ?? '') !== searchInput) {
        setParams({ search: searchInput });
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, workbench.params.search, setParams]);

  useEffect(() => {
    setSearchInput(workbench.params.search ?? '');
  }, [workbench.params.search]);

  const counts = tabCounts(workbench.counts);
  const items = workbench.items;
  const showSkeleton = workbench.loading && items.length === 0;
  const showError = Boolean(workbench.error) && items.length === 0 && !workbench.loading;
  const showMissingSchema = workbench.missingSchema && items.length === 0;

  const siteOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const site of sitesHook.sites) {
      if (site.status === 'archived') continue;
      options.set(
        site.website_profile_id,
        site.profile?.website_name?.trim() ||
          site.primary_tag?.trim() ||
          site.website_profile_id,
      );
    }
    // 清單資料若有字典沒有的站點，也要能選到（避免選項缺漏）。
    for (const item of items) {
      if (item.site?.id && !options.has(item.site.id)) {
        options.set(item.site.id, item.site.name || item.site.id);
      }
    }
    return [...options.entries()].map(([id, label]) => ({ id, label }));
  }, [items, sitesHook.sites]);

  const primaryTagOptions = useMemo(() => {
    const options = new Set(tagsHook.primaryTagLabels);
    for (const item of items) {
      if (item.site?.primary_tag) options.add(item.site.primary_tag);
    }
    return [...options];
  }, [items, tagsHook.primaryTagLabels]);

  const openReview = useCallback(
    (articleId: string) => {
      const reviewRoute: ContentShellRoute = {
        ...shell,
        page: REVIEW_SHELL_PAGE,
        id: articleId,
        type: 'article',
        tab: null,
        view: null,
        source: null,
        action: null,
        focus: null,
        redirect: null,
      };
      const hash = buildContentShellHash(reviewRoute);
      // 殼層尚未把 `review` 加進路由聯集時，parse 會退回 today；
      // 這段時間先落到統一工作室（同一個 ContentStudioView 入口），避免按鈕沒反應。
      if (parseContentShell(hash).page !== REVIEW_SHELL_PAGE) {
        openShellRoute({ ...reviewRoute, page: 'studio' });
        return;
      }
      openShellRoute(reviewRoute);
    },
    [shell],
  );

  const openStudio = useCallback(
    (articleId: string) => {
      openShellRoute({
        ...shell,
        page: 'studio',
        id: articleId,
        type: 'article',
        tab: null,
        view: null,
        source: null,
        action: null,
        focus: null,
        redirect: null,
      });
    },
    [shell],
  );

  const handleDerive = useCallback(
    async (item: WorkbenchPackage) => {
      setDerivingId(item.article_id);
      try {
        const result = await workbench.derive(item.article_id);
        if (result.derived.length > 0) {
          toast.success(`已生成 ${result.derived.length} 個分組的社媒導流`, {
            description: result.derived.map((entry) => entry.group_name).join('、'),
          });
        } else {
          const reason = result.skipped[0]?.reason;
          toast.message('沒有可派發的分組', {
            description: reason
              ? `後端回報：${reason}。請先到「賬號分組」確認主站與賬號設定。`
              : '請先到「賬號分組」確認主站與賬號設定。',
          });
        }
        if (result.warnings.length > 0) {
          toast.warning(result.warnings[0]);
        }
      } catch (thrown) {
        toast.error(contentErrorMessage(thrown) || '生成社媒分組失敗');
      } finally {
        setDerivingId(null);
      }
    },
    [workbench],
  );

  const saveToLibrary = useCallback(
    async (input: QuickPasteHotspotInput) => {
      await invokeContentFunction('content-social', {
        action: 'import_events',
        events: [{ title: input.title, url: input.url || null, summary: input.summary || null }],
      });
      await refresh({ silent: true });
    },
    [refresh],
  );

  const createHotspot = useCallback(
    async (
      input: QuickPasteHotspotInput,
      siteIds: string[],
    ): Promise<{ postId: string | null }> => {
      if (siteIds.length === 0) throw new Error('請至少選一個主站');
      setPasteBusy(true);
      try {
        const payload = await invokeContentFunction<unknown>('content-social', {
          action: 'create_event',
          title: input.title,
          ...(input.url ? { url: input.url } : {}),
          ...(input.summary ? { summary: input.summary } : {}),
          site_ids: siteIds,
        });
        await refresh({ silent: true });
        const record =
          payload && typeof payload === 'object'
            ? (payload as Record<string, unknown>)
            : {};
        const articles = Array.isArray(record.articles) ? record.articles : [];
        const posts = Array.isArray(record.posts) ? record.posts : [];
        const firstArticle =
          articles[0] && typeof articles[0] === 'object'
            ? (articles[0] as Record<string, unknown>)
            : null;
        const firstPost =
          posts[0] && typeof posts[0] === 'object'
            ? (posts[0] as Record<string, unknown>)
            : null;
        const articleId =
          typeof firstArticle?.id === 'string'
            ? firstArticle.id
            : typeof firstPost?.article_id === 'string'
              ? firstPost.article_id
              : null;
        return { postId: articleId };
      } finally {
        setPasteBusy(false);
      }
    },
    [refresh],
  );

  const legacyPosts = workbench.params.tab === 'all' ? workbench.data?.legacy_posts ?? [] : [];

  const pageSize = workbench.data?.page_size ?? 20;
  const total = workbench.data?.total ?? 0;
  const currentPage = workbench.params.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const showPagination = total > pageSize;

  const emptyState = (() => {
    if (showMissingSchema) {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description="V2 內容工作台的資料表或函式還沒準備好。請聯絡管理員完成 migration 與部署後重新整理。"
        />
      );
    }
    if (showError) {
      return (
        <ContentEmptyState
          icon={AlertTriangle}
          tone="error"
          title="待辦暫時讀不到"
          description={workbench.error ?? '請稍後再試。'}
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              <RefreshCw size={12} /> 重新整理
            </Button>
          }
        />
      );
    }
    if (items.length > 0 || legacyPosts.length > 0) return null;
    if (workbench.params.overdue_only) {
      return (
        <ContentEmptyState
          icon={Check}
          title="目前沒有逾期 48 小時的內容包"
          description="所有待審內容都在時限內。"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => setParams({ overdue_only: false })}
            >
              顯示全部待辦
            </Button>
          }
        />
      );
    }
    if (workbench.params.search.trim()) {
      return (
        <ContentEmptyState
          icon={Search}
          title="沒有符合條件的內容"
          description="試試清除搜尋關鍵字，或把站點／主標籤／來源切回「全部」。"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchInput('');
                setParams({
                  search: '',
                  site_id: 'all',
                  primary_tag: 'all',
                  origin: 'all',
                });
              }}
            >
              清除篩選
            </Button>
          }
        />
      );
    }
    if (workbench.params.tab === 'review') {
      return (
        <ContentEmptyState
          icon={Check}
          title="目前沒有待審核內容"
          description="新的熱點主文產出後會出現在這裡。也可以先去內容熱點挑題材。"
          action={
            <Button size="sm" className="gap-1" onClick={() => navigate('social', 'radar')}>
              <Radar size={13} /> 去逛內容熱點
            </Button>
          }
        />
      );
    }
    if (workbench.params.tab === 'publish') {
      return (
        <ContentEmptyState
          icon={Clock}
          title="目前沒有待發佈內容"
          description="已批准的內容包排好時間後，會出現在這裡等你發佈。"
        />
      );
    }
    if (workbench.params.tab === 'issues') {
      return (
        <ContentEmptyState
          icon={Check}
          title="太好了，目前沒有任何發佈異常"
          description="最近沒有發佈失敗或驗證失敗的內容包。"
        />
      );
    }
    return (
      <ContentEmptyState
        icon={Sparkles}
        title="工作台還是空的"
        description="貼上一個熱點，系統就會產出官網主文與各分組的社媒導流。"
        action={
          <Button size="sm" className="gap-1" onClick={() => setPasteOpen(true)}>
            <Plus size={13} /> 貼上新熱點
          </Button>
        }
      />
    );
  })();

  return (
    <div className="space-y-3">
      {/* 頁籤 + 快篩工具列 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabBar
          active={workbench.params.tab ?? 'review'}
          counts={counts}
          onSelect={(tab) => setTab(tab)}
          extra={
            <>
              {workbench.refreshing && items.length > 0 && (
                <span className="ml-1 inline-flex items-center gap-1 px-1 text-[10.5px] text-slate-400">
                  <Loader2 size={11} className="animate-spin" /> 同步中
                </span>
              )}
              {workbench.lastUpdatedAt && !workbench.refreshing && (
                <span className="ml-1 hidden px-1 text-[10.5px] text-slate-400 sm:inline">
                  {relativeFromNow(new Date(workbench.lastUpdatedAt).toISOString())}已更新
                </span>
              )}
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <Select
            value={workbench.params.site_id ?? 'all'}
            onValueChange={(value) => setParams({ site_id: value })}
          >
            <SelectTrigger className="h-8 w-[132px] bg-white text-[12px]">
              <SelectValue placeholder="站點" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部站點</SelectItem>
              {siteOptions.map((site) => (
                <SelectItem key={site.id} value={site.id}>
                  {site.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={workbench.params.primary_tag ?? 'all'}
            onValueChange={(value) => setParams({ primary_tag: value })}
          >
            <SelectTrigger className="h-8 w-[120px] bg-white text-[12px]">
              <SelectValue placeholder="主標籤" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部標籤</SelectItem>
              {primaryTagOptions.map((label) => (
                <SelectItem key={label} value={label}>
                  🔒 {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-0.5 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-0.5">
            {ORIGIN_FILTERS.map((origin) => {
              const active = asOriginFilter(workbench.params.origin) === origin.id;
              return (
                <button
                  key={origin.id}
                  type="button"
                  onClick={() => setParams({ origin: origin.id })}
                  className={cn(
                    'rounded px-2 py-1 text-[11.5px] font-semibold transition-colors',
                    active ? 'bg-[#0d1a2d] text-white' : 'text-slate-500 hover:bg-slate-50',
                  )}
                >
                  {origin.label}
                </button>
              );
            })}
          </div>

          {workbench.params.overdue_only && (
            <button
              type="button"
              onClick={() => setParams({ overdue_only: false })}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 text-[11.5px] font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Clock size={11} /> 僅看逾期
              <X size={11} />
            </button>
          )}

          <Button size="sm" className="h-8 gap-1" onClick={() => setPasteOpen(true)}>
            <Plus size={13} /> 貼上熱點
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 w-8 p-0"
            title="立即重新整理"
            onClick={() => void refresh()}
            disabled={workbench.refreshing}
          >
            <RefreshCw size={13} className={workbench.refreshing ? 'animate-spin' : undefined} />
          </Button>
        </div>
      </div>

      {/* 全部內容：搜尋列 */}
      {workbench.params.tab === 'all' && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-2.5 py-2 shadow-card">
          <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜尋標題、來源熱點或站名"
              className="h-8 bg-white pl-7 pr-7 text-[12px]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="清除搜尋"
              >
                <X size={12} />
              </button>
            )}
          </div>
          <span className="text-[11px] text-slate-400">
            共 {total} 篇{workbench.params.overdue_only ? '（僅逾期）' : ''}
          </span>
        </div>
      )}

      {/* Zero-CLS：骨架 → 150ms 淡入 */}
      {showSkeleton ? (
        <WorkbenchSkeleton />
      ) : (
        <div
          className={cn(
            'space-y-2 transition-opacity duration-150 ease-out',
            fadeIn ? 'opacity-100' : 'opacity-0',
          )}
        >
          {workbench.error && items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11.5px] text-amber-900">
              <AlertTriangle size={12} className="shrink-0" />
              <span className="min-w-0 flex-1">
                同步失敗：{workbench.error}
                <span className="ml-1 opacity-80">（目前顯示上一次成功的資料）</span>
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                onClick={() => void refresh()}
                disabled={workbench.refreshing}
              >
                重試
              </Button>
            </div>
          )}
          {emptyState}
          {items.map((item) => (
            <PackageCard
              key={item.article_id}
              item={item}
              tags={tagsHook.tags}
              deriving={derivingId === item.article_id}
              onDerive={(target) => void handleDerive(target)}
              onReview={openReview}
              onOpenStudio={openStudio}
            />
          ))}

          {/* 0 組資料之外的舊版社媒稿（只在「全部內容」顯示） */}
          {workbench.params.tab === 'all' && legacyPosts.length > 0 && (
            <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
              <header className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-bold text-slate-500">
                <Layers size={12} />
                舊版社媒稿（{legacyPosts.length}）
                <span className="font-normal text-slate-400">沒有對應官網主文，僅供查閱</span>
              </header>
              <ul className="divide-y divide-[rgba(13,26,45,0.06)]">
                {legacyPosts.map((post) => (
                  <li
                    key={post.post_id}
                    className="flex flex-wrap items-center gap-2 py-1.5 text-[12px]"
                  >
                    <FileText size={12} className="shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1 truncate font-semibold text-[#0d1a2d]">
                      {post.title || '未命名舊稿'}
                    </span>
                    {post.group_name && (
                      <span className="text-[11px] text-slate-500">{post.group_name}</span>
                    )}
                    <span className="text-[11px] text-slate-400">
                      {post.published_count}/{post.account_count} 已發
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-1.5 text-[11px]"
                      onClick={() => navigate('social', 'studio', post.post_id)}
                    >
                      查看內容 <ArrowRight size={11} />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {/* 分頁（以主文為單位） */}
      {showPagination && !showSkeleton && (
        <div className="flex items-center justify-between gap-2 px-0.5 text-[11.5px] text-slate-500">
          <span>
            共 {total} 篇 · 第 {currentPage} / {totalPages} 頁
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-0.5 px-2 text-[11.5px]"
              disabled={currentPage <= 1}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft size={12} /> 上一頁
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-0.5 px-2 text-[11.5px]"
              disabled={!workbench.data?.has_more}
              onClick={() => setPage(currentPage + 1)}
            >
              下一頁 <ChevronRight size={12} />
            </Button>
          </div>
        </div>
      )}

      <QuickPasteHotspotDialog
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        busy={pasteBusy}
        onSaveToLibrary={saveToLibrary}
        onGenerateWithSites={createHotspot}
        onOpenStudio={(articleId) => openReview(articleId)}
        onOpenAccounts={() => navigate('social', 'accounts', 'accounts')}
      />
    </div>
  );
}
