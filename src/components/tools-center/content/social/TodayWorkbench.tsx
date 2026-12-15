/**
 * 工作台列表（工作台改版 §二、§三、§5.2）
 *
 * 一張卡＝一個「主文內容包」，列表頁只留 4 項核心資訊：
 *   1. 封面圖 + 品牌名 + 超時紅標
 *   2. 放大版文章標題（16–18px 加粗）
 *   3. 4 個平台精簡 Icon（灰＝未審、綠＝已通過、紅＝失敗）
 *   4. 右側單一高對比主按鈕 `[開始審核]`
 *
 * 「來源熱點」長文案、分組標籤、未分組標籤、每平台文字狀態一律移除，
 * 需要時進審核詳情頁再看。
 *
 * 資料源仍是唯一的 `content-social:workbench_list`（`useContentWorkbench`）。
 * 頁籤與篩選列由 `ScheduleHub` 提供，這裡只負責列表本體。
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
  ImageIcon,
  Loader2,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { useContentWorkbench } from '@/hooks/useContentWorkbench';
import type { UseContentWorkbenchResult } from '@/hooks/useContentWorkbench';
import { contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';
import { formatZoneDateTime } from '@/lib/contentFormat.ts';
import { buildContentShellHash, parseContentShell, type ContentShellRoute } from '@/lib/contentShell.ts';
import {
  articleBucket,
  isPackageReviewable,
  type WorkbenchDistributionPlatform,
  type WorkbenchPackage,
} from '@/lib/contentWorkbench.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { QuickPasteHotspotDialog, type QuickPasteHotspotInput } from './QuickPasteHotspotDialog';
import { relativeFromNow } from './socialStatus';
import { WORKBENCH_OVERDUE_EVENT, consumeWorkbenchOverdueIntent } from './SocialHealthBanner';
import { startReviewQueue } from './reviewQueue';

/**
 * 殼層路由的 `page` 聯集尚未包含 V2 的 `review`（由 fe-studio 在殼層實作）。
 * 這裡保留字串原樣交給 buildContentShellHash，等殼層補上型別即可無痛相容。
 */
const REVIEW_SHELL_PAGE = 'review' as unknown as ContentShellRoute['page'];

/** 列表頁固定顯示的四個平台（其餘平台仍在詳情頁看得到，只是不佔列表版位）。 */
const LIST_PLATFORMS = ['instagram', 'threads', 'facebook', 'xiaohongshu'] as const;

const PLATFORM_BADGE: Record<string, string> = {
  instagram: 'IG',
  threads: 'TH',
  facebook: 'FB',
  xiaohongshu: '書',
  youtube: 'YT',
  framer: 'FM',
};

type PlatformState = 'pending' | 'approved' | 'failed';

interface PlatformSlot {
  platform: string;
  state: PlatformState;
}

function isWorkbenchTab(value: string | null | undefined): value is 'review' | 'publish' | 'published' | 'issues' | 'all' {
  return (
    value === 'review' ||
    value === 'publish' ||
    value === 'published' ||
    value === 'issues' ||
    value === 'all'
  );
}

/** 把一張主文底下的所有分流，收斂成 4 個平台的狀態燈。 */
function platformSlots(item: WorkbenchPackage): PlatformSlot[] {
  const byPlatform = new Map<string, WorkbenchDistributionPlatform[]>();
  for (const distribution of item.distributions) {
    for (const platform of distribution.platforms) {
      const list = byPlatform.get(platform.platform) ?? [];
      list.push(platform);
      byPlatform.set(platform.platform, list);
    }
  }
  const order = [
    ...LIST_PLATFORMS,
    ...[...byPlatform.keys()].filter(
      (platform) => !(LIST_PLATFORMS as readonly string[]).includes(platform),
    ),
  ];
  return order.map((platform) => {
    const rows = byPlatform.get(platform) ?? [];
    const failed = rows.some((row) => row.failed > 0) ||
      item.distributions.some(
        (distribution) =>
          distribution.status === 'failed' &&
          distribution.platforms.some((row) => row.platform === platform),
      );
    const allDone = rows.length > 0 && rows.every((row) => row.total > 0 && row.done >= row.total);
    const status = item.distributions
      .filter((distribution) => distribution.platforms.some((row) => row.platform === platform))
      .map((distribution) => distribution.status);
    const approved = status.length > 0 && status.every((value) =>
      value === 'approved' || value === 'scheduled' || value === 'published',
    );
    if (failed) return { platform, state: 'failed' as const };
    if (allDone || approved) return { platform, state: 'approved' as const };
    return { platform, state: 'pending' as const };
  });
}

/** 平台狀態 Icon：灰＝未審、綠＝已通過、紅＝失敗（計畫書 §5.2 文章卡片第 3 項） */
function PlatformIcon({ platform, state }: PlatformSlot) {
  const label = PLATFORM_BADGE[platform] ?? platform.slice(0, 2).toUpperCase();
  const full = {
    instagram: 'Instagram',
    threads: 'Threads',
    facebook: 'Facebook',
    xiaohongshu: '小紅書',
    youtube: 'YouTube',
    framer: 'Framer',
  }[platform] ?? platform;
  const stateText =
    state === 'approved' ? '已通過' : state === 'failed' ? '發佈失敗' : '待審核';
  return (
    <span
      title={`${full}：${stateText}`}
      aria-label={`${full}：${stateText}`}
      className={cn(
        'inline-flex h-6 min-w-[26px] items-center justify-center rounded-md border px-1 text-[10px] font-bold uppercase leading-none',
        state === 'failed'
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : state === 'approved'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
            : 'border-[rgba(13,26,45,0.08)] bg-slate-100 text-slate-400',
      )}
    >
      {label}
    </span>
  );
}

/** 96×72 圓角封面；無圖時柔和品牌色佔位＋載入 spinner */
function CoverThumb({ url, generating }: { url: string | null; generating: boolean }) {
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

/** 超時天數（未超時回 null） */
function overdueDays(item: WorkbenchPackage): number | null {
  if (!item.is_overdue_48h) return null;
  const created = new Date(item.created_at ?? item.updated_at).getTime();
  if (!Number.isFinite(created)) return 2;
  return Math.max(2, Math.floor((Date.now() - created) / 86_400_000));
}

function PackageCard({
  item,
  deriving,
  onDerive,
  onReview,
  onOpenStudio,
}: {
  item: WorkbenchPackage;
  deriving: boolean;
  onDerive: (item: WorkbenchPackage) => void;
  onReview: (articleId: string) => void;
  onOpenStudio: (articleId: string) => void;
}) {
  const bucket = articleBucket(item.status);
  const reviewable = isPackageReviewable(item);
  const brand = item.site?.name || '未命名站點';
  const days = overdueDays(item);
  const slots = platformSlots(item);

  const cta = (() => {
    if (bucket === 'review' && reviewable) {
      return (
        <Button size="sm" className="h-8 gap-1 px-3 text-[12.5px] font-semibold" onClick={() => onReview(item.article_id)}>
          開始審核 <ArrowRight size={13} />
        </Button>
      );
    }
    if (bucket === 'publish') {
      return (
        <Button size="sm" className="h-8 gap-1 px-3 text-[12.5px] font-semibold" onClick={() => onOpenStudio(item.article_id)}>
          開啟發佈助手 <ArrowRight size={13} />
        </Button>
      );
    }
    if (bucket === 'issue') {
      return (
        <Button
          size="sm"
          variant="outline"
          className="h-8 gap-1 border-rose-200 px-3 text-[12.5px] font-semibold text-rose-700 hover:bg-rose-50"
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
        className="h-8 gap-1 px-3 text-[12.5px] font-semibold"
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
          {/* 第 1 項：品牌 + 超時紅標 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#0d1a2d]">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
              {brand}
            </span>
            {days != null && (
              <span className="inline-flex items-center gap-0.5 rounded border border-rose-200 bg-rose-50 px-1.5 py-[1px] text-[10px] font-bold text-rose-700">
                <Clock size={9} strokeWidth={3} />
                已超時 {days} 天
              </span>
            )}
            {bucket === 'publish' && item.scheduled_publish_at && (
              <span className="inline-flex items-center gap-0.5 text-[10.5px] text-teal-700">
                <Clock size={9} />
                預計 {formatZoneDateTime(item.scheduled_publish_at)}
              </span>
            )}
          </div>

          {/* 第 2 項：放大版標題 */}
          <h3 className="mt-1 line-clamp-2 text-[17px] font-bold leading-snug text-[#0d1a2d]">
            {item.title || '未命名主文'}
          </h3>

          {/* 第 3 項：4 個平台精簡 Icon */}
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {slots.map((slot) => (
              <PlatformIcon key={slot.platform} platform={slot.platform} state={slot.state} />
            ))}
            {item.distributions.length === 0 && (
              <button
                type="button"
                disabled={deriving}
                onClick={() => onDerive(item)}
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-[rgba(13,26,45,0.18)] px-1.5 py-[2px] text-[10.5px] font-semibold text-slate-500 hover:border-teal-300 hover:text-teal-700"
              >
                {deriving ? <Loader2 size={10} className="animate-spin" /> : <Plus size={10} />}
                尚未派發分組 · 一鍵生成
              </button>
            )}
            <span className="text-[10.5px] text-slate-400">
              {relativeFromNow(item.updated_at || item.created_at)}
            </span>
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

          {/* 退回理由：需修改的內容要知道為什麼被退，保留一行不佔版位 */}
          {item.rejection_reason?.trim() && (
            <p className="mt-1.5 rounded border border-orange-200 bg-orange-50/80 px-2 py-1 text-[11.5px] leading-relaxed text-orange-800">
              <span className="font-semibold">主管退回意見：</span>
              {item.rejection_reason}
            </p>
          )}
        </div>

        {/* 第 4 項：右側單一主按鈕 */}
        <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">{cta}</div>
      </div>
    </article>
  );
}

/** 與真實卡片等高的結構化骨架（縮圖框、標頭列、標題列、平台列） */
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
              <div className="h-3 w-16 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-12 animate-pulse rounded bg-slate-100" />
            </div>
            <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-slate-100" />
            <div className="flex gap-1">
              {[0, 1, 2, 3].map((chip) => (
                <div key={chip} className="h-6 w-[26px] animate-pulse rounded-md bg-slate-100" />
              ))}
            </div>
          </div>
          <div className="h-8 w-20 shrink-0 animate-pulse rounded-md bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export interface WorkbenchListProps {
  shell: ContentShellRoute;
  navigate: ContentNavigate;
  /** 由 `ScheduleHub` 建立並共用（頁籤數字與列表用同一份 counts） */
  workbench: UseContentWorkbenchResult;
  /** 連續審核：把目前可見的待審文章排成佇列並跳第一篇 */
  onContinuousReview?: (ids: string[]) => void;
}

/**
 * 列表本體：只負責篩選列與卡片，頁籤在上層 `ScheduleHub`。
 */
export function WorkbenchList({ shell, navigate, workbench, onContinuousReview }: WorkbenchListProps) {
  const sitesHook = useContentSites();
  const [searchInput, setSearchInput] = useState(workbench.params.search ?? '');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [derivingId, setDerivingId] = useState<string | null>(null);
  const [fadeIn, setFadeIn] = useState(false);
  const [pasteBusy, setPasteBusy] = useState(false);

  const { setParams, setPage, refresh } = workbench;

  // 資料首次到齊後 150ms 淡入（之後的輪詢不再重播）。
  useEffect(() => {
    if (workbench.loading) return;
    const frame = window.requestAnimationFrame(() => setFadeIn(true));
    return () => window.cancelAnimationFrame(frame);
  }, [workbench.loading]);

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

  const startContinuous = useCallback(() => {
    const ids = items.map((item) => item.article_id);
    if (ids.length === 0) return;
    if (onContinuousReview) {
      onContinuousReview(ids);
      return;
    }
    const first = startReviewQueue(ids);
    if (first) openReview(first);
  }, [items, onContinuousReview, openReview]);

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
              ? `後端回報：${reason}。請先到「設定 › 賬號分組」確認主站與賬號設定。`
              : '請先到「設定 › 賬號分組」確認主站與賬號設定。',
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

  const pageSize = workbench.data?.page_size ?? 20;
  const total = workbench.data?.total ?? 0;
  const currentPage = workbench.params.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const showPagination = total > pageSize;
  const tab = workbench.params.tab ?? 'review';

  const emptyState = (() => {
    if (showMissingSchema) {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description="內容工作台的資料表或函式還沒準備好。請聯絡管理員完成 migration 與部署後重新整理。"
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
              重新整理
            </Button>
          }
        />
      );
    }
    if (items.length > 0) return null;
    if (workbench.params.overdue_only) {
      return (
        <ContentEmptyState
          icon={Check}
          title="目前沒有超過 2 天未審核的文章"
          description="所有待審內容都在時限內。"
          action={
            <Button size="sm" variant="outline" onClick={() => setParams({ overdue_only: false })}>
              顯示全部
            </Button>
          }
        />
      );
    }
    if ((workbench.params.search ?? '').trim()) {
      return (
        <ContentEmptyState
          icon={Search}
          title="沒有符合條件的內容"
          description="試試清除搜尋關鍵字，或把品牌切回「全部品牌」。"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchInput('');
                setParams({ search: '', site_id: 'all' });
              }}
            >
              清除篩選
            </Button>
          }
        />
      );
    }
    if (tab === 'review') {
      return (
        <ContentEmptyState
          icon={Check}
          title="目前沒有待審核內容"
          description="新的內容產出後會出現在這裡。也可以先去素材庫的熱點分頁挑題材。"
          action={
            <Button size="sm" className="gap-1" onClick={() => navigate('social', 'radar')}>
              去挑熱點
            </Button>
          }
        />
      );
    }
    if (tab === 'publish') {
      return (
        <ContentEmptyState
          icon={Clock}
          title="目前沒有待發佈內容"
          description="已批准的內容排好時間後，會出現在這裡等你發佈。"
        />
      );
    }
    if (tab === 'published') {
      return (
        <ContentEmptyState
          icon={Check}
          title="還沒有已發佈的內容"
          description="內容發佈成功後會留在這裡，方便回頭查。"
        />
      );
    }
    if (tab === 'issues') {
      return (
        <ContentEmptyState
          icon={Check}
          title="沒有發佈失敗的內容"
          description="最近沒有發佈失敗或驗證失敗的內容。"
        />
      );
    }
    return (
      <ContentEmptyState
        icon={Sparkles}
        title="工作台還是空的"
        description="加一篇內容或貼一個熱點，系統就會產出官網主文與各分組的社媒導流。"
        action={
          <Button size="sm" className="gap-1" onClick={() => setPasteOpen(true)}>
            <Plus size={13} /> 手動加稿
          </Button>
        }
      />
    );
  })();

  return (
    <div className="space-y-3">
      {/* 篩選列：品牌、只看超時、搜尋、手動加稿、連續審核（計畫書 §5.2） */}
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="inline-flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-2 text-[11.5px] font-semibold text-slate-600">
          <Checkbox
            checked={workbench.params.overdue_only === true}
            onCheckedChange={(checked) => setParams({ overdue_only: checked === true })}
            aria-label="只看超時文章"
          />
          只看超時文章
          {(workbench.counts.overdue48h ?? 0) > 0 && (
            <span className="rounded bg-slate-100 px-1 py-[1px] text-[10px] font-bold tabular-nums text-slate-500">
              {workbench.counts.overdue48h}
            </span>
          )}
        </label>

        <Select
          value={workbench.params.site_id ?? 'all'}
          onValueChange={(value) => setParams({ site_id: value })}
        >
          <SelectTrigger className="h-8 w-[150px] bg-white text-[12px]">
            <SelectValue placeholder="全部品牌" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部品牌</SelectItem>
            {siteOptions.map((site) => (
              <SelectItem key={site.id} value={site.id}>
                {site.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="搜尋標題"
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

        <Button size="sm" className="h-8 gap-1" onClick={() => setPasteOpen(true)}>
          <Plus size={13} /> 手動加稿
        </Button>

        {tab === 'review' && items.length > 0 && (
          <Button size="sm" className="h-8 gap-1" onClick={startContinuous}>
            <Play size={13} strokeWidth={2.4} /> 連續審核
          </Button>
        )}

        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-400">
          {workbench.refreshing && <Loader2 size={11} className="animate-spin" />}
          共 {total} 篇
          {workbench.lastUpdatedAt && !workbench.refreshing
            ? ` · ${relativeFromNow(new Date(workbench.lastUpdatedAt).toISOString())}已更新`
            : ''}
        </span>
      </div>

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
              deriving={derivingId === item.article_id}
              onDerive={(target) => void handleDerive(target)}
              onReview={openReview}
              onOpenStudio={openStudio}
            />
          ))}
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

/**
 * 獨立入口（殼層未提供共用 hook 時使用）：自己建一份 workbench。
 * 工作台主流程一律走 `WorkbenchList`，這裡只為相容舊呼叫端保留。
 */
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
  const shellTabRef = useRef(shell.tab);

  useEffect(() => {
    if (shell.tab === shellTabRef.current) return;
    shellTabRef.current = shell.tab;
    if (isWorkbenchTab(shell.tab)) workbench.setTab(shell.tab);
  }, [shell.tab, workbench]);

  useEffect(() => {
    const handler = () => {
      workbench.setParams({ tab: 'review', overdue_only: true, page: 1 });
    };
    window.addEventListener(WORKBENCH_OVERDUE_EVENT, handler);
    return () => window.removeEventListener(WORKBENCH_OVERDUE_EVENT, handler);
  }, [workbench]);

  return <WorkbenchList shell={shell} navigate={navigate} workbench={workbench} />;
}

function openShellRoute(route: ContentShellRoute) {
  const hash = buildContentShellHash(route);
  if (window.location.hash !== hash) window.location.hash = hash;
}