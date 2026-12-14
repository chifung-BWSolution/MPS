/**
 * 社媒自動化營運 V2 · 統一內容審核工作室（設計書 §5.3）
 *
 * 合併舊 `StudioView`（社媒審核室）與 `ArticleStudioView`（官網審核室）為同一個雙欄工作流：
 *   · 左欄 60%：官網主文（唯一母本）— 標題 inline、封面 AI 重畫、所見即所得正文；
 *   · 右欄 40%：分組社媒分流 — 分組 Pill、鎖定主標籤＋分組自訂標籤、推廣連結狀態、
 *     is_stale 橘色提示、平台文案編輯／複製／單組重寫、跟隨主文或錯峰排期、＋派發分組；
 *   · 底部 sticky 決策條：駁回、儲存草稿、批准主文、一鍵全部通過並排期（已批准時改為改期）。
 *   · 技術細節（Meta／Slug／Canonical／JSON-LD／版本歷史）收進頂部「SEO 預檢」抽屜。
 *
 * 路由相容：
 *   - `page=review&type=article&id=<articleId>`（今日待辦 V2 入口）
 *   - `page=studio&type=article&id=<articleId>`（舊官網深鏈）
 *   - `page=studio&type=social&id=<postId>`（舊社媒深鏈，以 studio_detail 的 post_id 反查主文）
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  ChevronDown,
  ClipboardCopy,
  ExternalLink,
  FileText,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { RequiredMark } from '@/components/ui/required-mark';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';
import { useContentStudio } from '@/hooks/useContentStudio';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentApiError,
} from '@/lib/contentApi.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';
import { buildContentShellHash, type ContentShellRoute } from '@/lib/contentShell.ts';
import type { ContentArticle } from '@/lib/contentTypes.ts';
import { can } from '@/lib/contentPermissions.ts';
import {
  DEFAULT_BRAND_VOICE,
  DEFAULT_SEO_DEFAULTS,
  HONG_KONG_TIME_ZONE,
  addHours,
  countWords,
  formatZoneDateTime,
} from '@/lib/contentFormat.ts';
import { fromZoneInputValue, toZoneInputValue } from '@/lib/contentPlanner.ts';
import { buildQaInput, evaluateSeoQa } from '@/lib/contentSeoQa.ts';
import {
  mediaHasFailure,
  parseMediaManifest,
  type MediaSlot,
} from '@/lib/contentDomains.ts';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import { lockedTagClass, primaryTagLabel, tagChipClass } from '@/lib/contentTags.ts';
import {
  articleStatusText,
  distributionStatusText,
  type ReviewPackageInput,
  type StudioDetail,
  type StudioDistribution,
  type StudioTarget,
} from '@/lib/contentWorkbench.ts';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { VisualArticleEditor } from '../shared/VisualArticleEditor';
import { RegenerateContentDialog } from '../RegenerateContentDialog';
import { SeoQaPanel } from '../seo/SeoQaPanel';
import { advanceReviewQueue, clearReviewQueue, reviewQueuePosition } from './reviewQueue';

// ============================================================
// 共用小工具
// ============================================================

const EDITABLE_EXCLUDED = new Set(['published', 'publishing', 'cancelled', 'updating']);
const REVIEWABLE_STATUSES = new Set(['draft', 'pending_review', 'changes_requested', 'held']);
const RESCHEDULABLE_STATUSES = new Set(['approved', 'scheduled', 'publishing']);

function isVersionConflictError(error: unknown): boolean {
  return (
    isContentApiError(error) && (error.code === 'version_conflict' || error.status === 409)
  );
}

function externalUrl(value: string | null | undefined): string | null {
  const raw = (value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function distributionToneClass(status: string): string {
  if (status === 'pending_review') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (status === 'changes_requested') return 'bg-orange-50 text-orange-700 border-orange-200';
  if (status === 'approved' || status === 'scheduled') return 'bg-teal-50 text-teal-700 border-teal-200';
  if (status === 'published') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

function promotionView(distribution: StudioDistribution): {
  label: string;
  tone: string;
  detail: string;
} {
  const url = externalUrl(distribution.promotion_url);
  switch (distribution.promotion_status) {
    case 'ready':
      return {
        label: '已就緒（僅注入社媒文案）',
        tone: 'text-teal-700',
        detail: url ?? '推廣落地頁已分析完成，不會改動主站文章。',
      };
    case 'pending':
      return { label: '分析中', tone: 'text-amber-600', detail: url ?? '正在分析推廣落地頁。' };
    case 'failed':
      return {
        label: '分析失敗',
        tone: 'text-rose-600',
        detail: distribution.promotion_url
          ? '推廣連結分析失敗，社媒文案仍會使用原始連結。'
          : '推廣連結分析失敗。',
      };
    default:
      return {
        label: '未設定',
        tone: 'text-slate-500',
        detail: '這組沒有專屬推廣連結；可在「賬號分組」補上。',
      };
  }
}

/** 兩時間相差幾分鐘；任一缺少或格式錯誤回 null */
function minutesBetween(
  laterIso: string | null | undefined,
  earlierIso: string | null | undefined,
): number | null {
  if (!laterIso || !earlierIso) return null;
  const later = new Date(laterIso).getTime();
  const earlier = new Date(earlierIso).getTime();
  if (!Number.isFinite(later) || !Number.isFinite(earlier)) return null;
  return Math.round((later - earlier) / 60000);
}

function delayText(minutes: number | null): string {
  if (minutes == null) return '與主文排期相同或未排期';
  if (minutes === 0) return '與主文同時';
  const sign = minutes > 0 ? '延後' : '提前';
  const abs = Math.abs(minutes);
  if (abs % 60 === 0) return `${sign} ${abs / 60} 小時`;
  return `${sign} ${abs} 分鐘`;
}

interface DispatchGroupOption {
  id: string;
  name: string;
  tags: string[];
}

interface PlatformBucket {
  platform: string;
  targets: StudioTarget[];
}

// ============================================================
// 主元件：資料載入／錯誤邊界
// ============================================================

export interface ContentStudioViewProps {
  route: ContentShellRoute;
  navigate: ContentNavigate;
}

export function ContentStudioView({ route, navigate }: ContentStudioViewProps) {
  const articleId = route.type === 'article' ? route.id : null;
  const postId = route.type === 'article' ? null : route.id;
  const studio = useContentStudio(articleId, { postId });
  const { detail, loading, error, missingSchema, refresh } = studio;

  const goToday = useCallback(() => {
    const hash = buildContentShellHash({
      ...route,
      page: 'today',
      tab: 'review',
      id: null,
      type: null,
      action: null,
      focus: null,
      source: null,
      view: null,
      redirect: null,
    });
    window.location.hash = hash;
  }, [route]);

  const backAction = (
    <div className="flex flex-wrap justify-center gap-2">
      <Button size="sm" onClick={goToday}>
        返回今日待辦
      </Button>
      {typeof navigate === 'function' && (
        <Button size="sm" variant="outline" onClick={() => navigate('social', 'radar')}>
          內容熱點
        </Button>
      )}
    </div>
  );

  if (!articleId && !postId) {
    return (
      <ContentEmptyState
        title="請選擇要審核的內容"
        description="從「今日待辦」點一張主文內容包，或先到「內容熱點」產生內容。"
        action={backAction}
      />
    );
  }

  if (missingSchema) {
    return (
      <ContentEmptyState
        title="功能尚未啟用"
        description="內容自動化的資料表尚未建立；請先執行 content migration 後再重新載入。"
      />
    );
  }

  if (loading && !detail) {
    return (
      <div className="space-y-2">
        <div className="h-10 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(340px,1fr)]">
          <div className="h-[520px] animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          <div className="h-[520px] animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <ContentEmptyState
        tone={error ? 'error' : 'default'}
        title={error ? '讀取內容失敗' : '找不到這篇內容'}
        description={error ?? '這篇主文可能已被刪除或取消，請回今日待辦重新選擇。'}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {error && (
              <Button size="sm" variant="outline" onClick={() => void refresh()}>
                <RefreshCw size={13} /> 重新載入
              </Button>
            )}
            <Button size="sm" onClick={goToday}>
              返回今日待辦
            </Button>
          </div>
        }
      />
    );
  }

  const article = detail.article;
  if (article.deleted_at || article.status === 'cancelled') {
    return (
      <ContentEmptyState
        tone="warning"
        title="這篇主文已取消或刪除"
        description="已取消的內容不會進入發佈與分流流程，請回今日待辦處理其他內容包。"
        action={
          <Button size="sm" onClick={goToday}>
            返回今日待辦
          </Button>
        }
      />
    );
  }

  return (
    <StudioBody
      key={detail.article.id}
      detail={detail}
      route={route}
      studio={studio}
      onBack={goToday}
    />
  );
}

// ============================================================
// 工作室主體
// ============================================================

interface StudioBodyProps {
  detail: StudioDetail;
  route: ContentShellRoute;
  studio: ReturnType<typeof useContentStudio>;
  onBack: () => void;
}

function StudioBody({ detail, route, studio, onBack }: StudioBodyProps) {
  const { systemUser } = useAuth();
  const permissionUser = { role: systemUser?.role ?? null };
  const article = detail.article;
  const site = detail.site;
  const distributions = detail.distributions;

  const canWrite = can(permissionUser, 'write');
  const canApprove = can(permissionUser, 'approve');
  const canEdit = canWrite && detail.can.write !== false;
  const canApproveAll = canApprove && detail.can.approve !== false;
  const editable = !EDITABLE_EXCLUDED.has(article.status);
  const reviewable = REVIEWABLE_STATUSES.has(article.status);
  const reschedulable = RESCHEDULABLE_STATUSES.has(article.status);

  // ---- 連續審核佇列（計畫書 §四）：進入本頁時判斷自己在不在佇列中 ----
  const [queueInfo] = useState(() => reviewQueuePosition(article.id));

  const goNextInQueue = useCallback(() => {
    const next = advanceReviewQueue(article.id);
    if (!next) {
      toast.success('連續審核完成', { description: '待審佇列已全部看完。' });
      onBack();
      return;
    }
    window.location.hash = buildContentShellHash({
      ...route,
      page: 'review' as ContentShellRoute['page'],
      type: 'article',
      id: next,
      tab: null,
      view: null,
      source: null,
      action: null,
      focus: null,
      redirect: null,
    });
  }, [article.id, onBack, route]);

  // ---- 主文編輯狀態（含 SEO 欄位） ----
  const [title, setTitle] = useState(article.title ?? '');
  const [bodyMd, setBodyMd] = useState(article.body_md ?? '');
  const [excerpt, setExcerpt] = useState(article.excerpt ?? '');
  const [metaTitle, setMetaTitle] = useState(article.meta_title ?? '');
  const [metaDescription, setMetaDescription] = useState(article.meta_description ?? '');
  const [slug, setSlug] = useState(article.slug ?? '');
  const [canonical, setCanonical] = useState(article.canonical ?? '');

  // ---- 右欄狀態 ----
  const [copyDrafts, setCopyDrafts] = useState<Record<string, string>>({});
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'follow' | 'delay' | 'custom'>('follow');
  const [customSchedule, setCustomSchedule] = useState('');

  // ---- 互動狀態 ----
  const [seoOpen, setSeoOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [generatingSlots, setGeneratingSlots] = useState<ReadonlySet<string>>(new Set());
  const [derivingKey, setDerivingKey] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectCode, setRejectCode] = useState('off_topic');
  const [why, setWhy] = useState<{ score: number; reason: string | null } | null>(null);
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState<'article' | 'all' | 'reschedule' | null>(null);
  const [scheduleValue, setScheduleValue] = useState('');
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [dispatchOptions, setDispatchOptions] = useState<DispatchGroupOption[]>([]);
  const [dispatchSelected, setDispatchSelected] = useState<string[]>([]);

  const loadedKeyRef = useRef<string | null>(null);
  const primarySiteTag = site.primary_tag || article.primary_tag_snapshot || '';

  // 文章版本變更（初次載入、存檔、重新載入）→ 以資料庫內容重設主文編輯器
  useEffect(() => {
    const key = `${article.id}:${article.version}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    setTitle(article.title ?? '');
    setBodyMd(article.body_md ?? '');
    setExcerpt(article.excerpt ?? '');
    setMetaTitle(article.meta_title ?? '');
    setMetaDescription(article.meta_description ?? '');
    setSlug(article.slug ?? '');
    setCanonical(article.canonical ?? '');
  }, [article]);

  // 分流包增減／伺服器端文案更新時同步草稿：
  // 未被使用者改過的文案跟著最新資料走；已手動編輯的草稿不會被覆蓋。
  const copyBaselineRef = useRef<Record<string, string>>({});
  useEffect(() => {
    setCopyDrafts((previous) => {
      const baseline = copyBaselineRef.current;
      let changed = false;
      const next: Record<string, string> = { ...previous };
      for (const distribution of distributions) {
        for (const target of distribution.targets) {
          const serverText = target.copy_text ?? '';
          const previousServerText = baseline[target.id];
          const draft = next[target.id];
          if (previousServerText === undefined) {
            if (draft === undefined) {
              next[target.id] = serverText;
              changed = true;
            }
          } else if (draft === previousServerText && draft !== serverText) {
            next[target.id] = serverText;
            changed = true;
          }
          baseline[target.id] = serverText;
        }
      }
      return changed ? next : previous;
    });
  }, [distributions]);

  // 選中的分組失效時：舊 `type=social&id=<postId>` 深鏈優先選中對應分組，否則回第一組
  useEffect(() => {
    setActiveGroupId((previous) => {
      if (previous && distributions.some((item) => item.group_id === previous)) return previous;
      if (route.type === 'social' && route.id) {
        const matched = distributions.find((item) => item.post_id === route.id);
        if (matched) return matched.group_id;
      }
      return distributions[0]?.group_id ?? null;
    });
  }, [distributions, route.id, route.type]);

  const activeDistribution: StudioDistribution | null =
    distributions.find((item) => item.group_id === activeGroupId) ?? distributions[0] ?? null;

  const platformBuckets = useMemo<PlatformBucket[]>(() => {
    if (!activeDistribution) return [];
    const order: string[] = [];
    const map = new Map<string, StudioTarget[]>();
    for (const target of activeDistribution.targets) {
      if (!map.has(target.platform)) {
        map.set(target.platform, []);
        order.push(target.platform);
      }
      map.get(target.platform)!.push(target);
    }
    return order.map((platform) => ({ platform, targets: map.get(platform) ?? [] }));
  }, [activeDistribution]);

  useEffect(() => {
    setActivePlatform((previous) =>
      platformBuckets.some((bucket) => bucket.platform === previous)
        ? previous
        : platformBuckets[0]?.platform ?? '',
    );
  }, [platformBuckets]);

  const activeBucket: PlatformBucket | null =
    platformBuckets.find((bucket) => bucket.platform === activePlatform) ?? platformBuckets[0] ?? null;

  // ---- 草稿差異 ----
  const mainPatch = useMemo<Record<string, unknown>>(() => {
    const patch: Record<string, unknown> = {};
    if (title !== (article.title ?? '')) patch.title = title;
    if (bodyMd !== (article.body_md ?? '')) patch.body_md = bodyMd;
    if (excerpt !== (article.excerpt ?? '')) patch.excerpt = excerpt;
    if (metaTitle !== (article.meta_title ?? '')) patch.meta_title = metaTitle;
    if (metaDescription !== (article.meta_description ?? '')) {
      patch.meta_description = metaDescription;
    }
    if (slug !== (article.slug ?? '')) patch.slug = slug;
    if (canonical !== (article.canonical ?? '')) patch.canonical = canonical;
    return patch;
  }, [
    article,
    bodyMd,
    canonical,
    excerpt,
    metaDescription,
    metaTitle,
    slug,
    title,
  ]);

  const changedCopyTargets = useMemo(() => {
    const changed: Array<{ target: StudioTarget; text: string }> = [];
    for (const distribution of distributions) {
      for (const target of distribution.targets) {
        const draft = copyDrafts[target.id];
        if (draft !== undefined && draft !== (target.copy_text ?? '')) {
          changed.push({ target, text: draft });
        }
      }
    }
    return changed;
  }, [copyDrafts, distributions]);

  const dirty = Object.keys(mainPatch).length > 0 || changedCopyTargets.length > 0;

  // 有未儲存變更時攔一次關閉／重新載入，避免整篇改稿白做
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // ---- 圖片 manifest ----
  const manifest = useMemo(() => parseMediaManifest(detail.media_manifest), [detail.media_manifest]);
  const coverSlot: MediaSlot | null = manifest.slots.find((slot) => slot.role === 'cover') ?? null;
  const coverUrl = detail.cover_url ?? coverSlot?.signed_url ?? null;
  const mediaFailed = mediaHasFailure(manifest);

  const assetUrls = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const slot of manifest.slots) {
      if (slot.asset_id) map[slot.asset_id] = slot.signed_url ?? null;
      if (slot.signed_url) map[slot.id] = slot.signed_url;
    }
    return map;
  }, [manifest]);

  // ---- SEO 預檢（以目前編輯內容即時計算；站點 SEO 預設沿用系統預設） ----
  const qaReport = useMemo(() => {
    const qaArticle: ContentArticle = {
      ...article,
      title,
      slug,
      excerpt,
      body_md: bodyMd,
      meta_title: metaTitle || null,
      meta_description: metaDescription || null,
      canonical: canonical || null,
    };
    return evaluateSeoQa(
      buildQaInput({
        article: qaArticle,
        seoDefaults: DEFAULT_SEO_DEFAULTS,
        brandVoice: DEFAULT_BRAND_VOICE,
      }),
    );
  }, [article, title, slug, excerpt, bodyMd, metaTitle, metaDescription, canonical]);

  const sourceUrl = externalUrl(detail.event?.url);
  const eventTitle = detail.event?.title ?? detail.keyword?.text ?? null;

  // ============================================================
  // 動作
  // ============================================================

  const saveAll = useCallback(
    async (options?: { silent?: boolean }): Promise<boolean> => {
      if (busy) return false;
      if (!dirty) {
        if (!options?.silent) toast.info('沒有需要儲存的變更。');
        return true;
      }
      if (!title.trim()) {
        toast.error('標題不可空白');
        return false;
      }
      if (!bodyMd.trim()) {
        toast.error('正文不可空白');
        return false;
      }
      setBusy('save');
      try {
        if (Object.keys(mainPatch).length > 0) {
          await studio.saveDraft(mainPatch, article.version);
        }
        for (const item of changedCopyTargets) {
          await studio.updateTargetCopy(item.target.id, item.text);
        }
        if (!options?.silent) toast.success('已儲存變更');
        return true;
      } catch (thrown) {
        if (isVersionConflictError(thrown)) {
          toast.error('版本衝突：這篇內容已被其他人更新', {
            description: '已重新載入最新版本，請確認後再儲存一次。',
          });
          await studio.refresh();
        } else {
          toast.error(contentErrorMessage(thrown));
        }
        return false;
      } finally {
        setBusy(null);
      }
    },
    [article.version, bodyMd, busy, changedCopyTargets, dirty, mainPatch, studio, title],
  );

  const handleGenerateMedia = useCallback(
    async (slotId: string) => {
      if (!canEdit) return;
      setGeneratingSlots((previous) => new Set(previous).add(slotId));
      try {
        await studio.generateMedia({ slot_id: slotId });
        toast.success('已送出重新生成圖片', {
          description: '生圖需要一點時間，完成後會自動換上新圖。',
        });
      } catch (thrown) {
        toast.error(contentErrorMessage(thrown));
      } finally {
        setGeneratingSlots((previous) => {
          const next = new Set(previous);
          next.delete(slotId);
          return next;
        });
      }
    },
    [canEdit, studio],
  );

  const queueMissingMedia = useCallback(async () => {
    if (!canEdit || busy) return;
    setBusy('media');
    try {
      await studio.generateMedia({ queue_missing: true });
      toast.success('已排隊生成缺少的圖片');
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    } finally {
      setBusy(null);
    }
  }, [busy, canEdit, studio]);

  const deriveGroups = useCallback(
    async (groupIds: string[] | undefined, key: string) => {
      if (derivingKey) return;
      setDerivingKey(key);
      try {
        const result = await studio.derive({
          article_id: article.id,
          ...(groupIds && groupIds.length > 0 ? { group_ids: groupIds } : {}),
        });
        if (result.derived.length > 0) {
          // 被重寫的分組改以最新伺服器文案為準，避免舊的本機草稿蓋掉新稿
          const affectedGroups = new Set(result.derived.map((item) => item.group_id));
          setCopyDrafts((previous) => {
            const next: Record<string, string> = { ...previous };
            for (const distribution of distributions) {
              if (!affectedGroups.has(distribution.group_id)) continue;
              for (const target of distribution.targets) delete next[target.id];
            }
            return next;
          });
          toast.success(`已重寫 ${result.derived.length} 個分組的社媒文案`, {
            description: result.derived.map((item) => item.group_name).join('、'),
          });
        } else if (result.skipped.length > 0) {
          toast.info('沒有分組被重寫', {
            description: result.skipped
              .map((item) => `${item.group_name}：${item.reason}`)
              .join('、'),
          });
        } else {
          toast.info('沒有符合條件的分組需要重寫');
        }
        if (result.warnings.length > 0) {
          toast.warning('部分分組未完成', { description: result.warnings.join('；') });
        }
      } catch (thrown) {
        toast.error(contentErrorMessage(thrown));
      } finally {
        setDerivingKey(null);
      }
    },
    [article.id, derivingKey, distributions, studio],
  );

  const savePlatformCopy = useCallback(async () => {
    if (!activeBucket) return;
    const representative = activeBucket.targets[0];
    const text = copyDrafts[representative.id] ?? representative.copy_text ?? '';
    if (!text.trim()) {
      toast.error('平台文案不可空白');
      return;
    }
    if (busy) return;
    setBusy(`copy:${activeBucket.platform}`);
    try {
      for (const target of activeBucket.targets) {
        if (target.copy_text === text) continue;
        await studio.updateTargetCopy(target.id, text);
      }
      toast.success(`已儲存 ${socialPlatformLabel(activeBucket.platform)} 文案`);
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    } finally {
      setBusy(null);
    }
  }, [activeBucket, busy, copyDrafts, studio]);

  const copyToClipboard = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已複製文案');
    } catch {
      toast.error('瀏覽器阻擋了剪貼簿，請手動選取複製', { id: `copy-${key}` });
    }
  }, []);

  const applyGroupSchedule = useCallback(
    async (iso: string) => {
      if (!activeDistribution || busy) return;
      setBusy(`schedule:${activeDistribution.post_id}`);
      try {
        await studio.reschedulePackage({
          post_id: activeDistribution.post_id,
          scheduled_at: iso,
        });
        toast.success('已更新這組的排期');
      } catch (thrown) {
        if (isVersionConflictError(thrown)) {
          toast.error('排期衝突，已重新載入最新資料');
          await studio.refresh();
        } else {
          toast.error(contentErrorMessage(thrown));
        }
      } finally {
        setBusy(null);
      }
    },
    [activeDistribution, busy, studio],
  );

  const mainScheduledAt = article.scheduled_publish_at;

  const scheduleFollowMain = useCallback(() => {
    setScheduleMode('follow');
    if (!mainScheduledAt) {
      toast.info('主文尚未排期，請先批准主文並設定時間。');
      return;
    }
    void applyGroupSchedule(mainScheduledAt);
  }, [applyGroupSchedule, mainScheduledAt]);

  const scheduleDelay = useCallback(
    (minutes: number) => {
      setScheduleMode('delay');
      if (!mainScheduledAt) {
        toast.info('主文尚未排期，請先批准主文並設定時間。');
        return;
      }
      const base = new Date(mainScheduledAt);
      if (!Number.isFinite(base.getTime())) {
        toast.error('主文排期時間格式不正確');
        return;
      }
      void applyGroupSchedule(new Date(base.getTime() + minutes * 60000).toISOString());
    },
    [applyGroupSchedule, mainScheduledAt],
  );

  const openScheduleDialog = useCallback(
    (mode: 'article' | 'all' | 'reschedule') => {
      const baseIso = article.scheduled_publish_at ?? addHours(new Date(), 1).toISOString();
      setScheduleValue(toZoneInputValue(baseIso, HONG_KONG_TIME_ZONE));
      setScheduleOpen(mode);
    },
    [article.scheduled_publish_at],
  );

  const submitSchedule = useCallback(async () => {
    if (!scheduleOpen || busy) return;
    const iso = fromZoneInputValue(scheduleValue, HONG_KONG_TIME_ZONE);
    if (!iso) {
      toast.error('請選擇有效的發佈時間');
      return;
    }
    if (dirty) {
      const saved = await saveAll({ silent: true });
      if (!saved) return;
    }
    setBusy('schedule');
    try {
      if (scheduleOpen === 'reschedule') {
        const result = await studio.reschedulePackage({
          article_id: article.id,
          scheduled_at: iso,
          sync_distributions: true,
        });
        toast.success('已更新主文排期', {
          description:
            result.synced_post_ids.length > 0
              ? `同步平移 ${result.synced_post_ids.length} 個未發佈分組。`
              : '目前沒有未發佈分組需要平移。',
        });
      } else {
        const input: ReviewPackageInput = {
          article_id: article.id,
          decision: 'approve',
          scheduled_at: iso,
          include_distributions: scheduleOpen === 'all',
        };
        const result = await studio.reviewPackage(input);
        const approvedCount = result.approved_post_ids.length;
        toast.success(scheduleOpen === 'all' ? '已全部通過並排期' : '已批准主文', {
          description:
            approvedCount > 0
              ? `主文已排定 ${formatZoneDateTime(iso, HONG_KONG_TIME_ZONE)}，同步批准 ${approvedCount} 個分組。`
              : `主文已排定 ${formatZoneDateTime(iso, HONG_KONG_TIME_ZONE)}。`,
        });
        if (result.warnings.length > 0) {
          toast.warning('部分分組未同步', { description: result.warnings.join('；') });
        }
      }
      setScheduleOpen(null);
    } catch (thrown) {
      if (isVersionConflictError(thrown)) {
        toast.error('版本衝突，已重新載入最新內容');
        await studio.refresh();
      } else {
        toast.error(contentErrorMessage(thrown));
      }
    } finally {
      setBusy(null);
    }
  }, [article.id, busy, dirty, saveAll, scheduleOpen, scheduleValue, studio]);

  const submitReject = useCallback(async () => {
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectError('請填寫退回原因，撰稿人下一輪會看到。');
      return;
    }
    if (busy) return;
    setBusy('reject');
    try {
      await studio.reviewPackage({
        article_id: article.id,
        decision: 'reject',
        reason,
        reject_code: rejectCode,
      });
      toast.success('已退回修改');
      setRejectOpen(false);
      setRejectReason('');
      setRejectError(null);
      if (queueInfo.active) goNextInQueue();
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    } finally {
      setBusy(null);
    }
  }, [article.id, busy, goNextInQueue, queueInfo.active, rejectCode, rejectReason, studio]);

  /** 連續審核：通過這篇直接用預設排期（沿用既有排期或現在 +1 小時），不彈時間對話框 */
  const approveAndNext = useCallback(async () => {
    if (busy) return;
    if (dirty) {
      const saved = await saveAll({ silent: true });
      if (!saved) return;
    }
    setBusy('approveNext');
    try {
      const result = await studio.reviewPackage({
        article_id: article.id,
        decision: 'approve',
        include_distributions: true,
      });
      toast.success('已通過，載入下一篇', {
        description:
          result.approved_post_ids.length > 0
            ? `同步通過 ${result.approved_post_ids.length} 個分組。`
            : '主文已批准。',
      });
      if (result.warnings.length > 0) {
        toast.warning('部分分組未同步', { description: result.warnings.join('；') });
      }
      goNextInQueue();
    } catch (thrown) {
      if (isVersionConflictError(thrown)) {
        toast.error('版本衝突，已重新載入最新內容');
        await studio.refresh();
      } else {
        toast.error(contentErrorMessage(thrown));
      }
    } finally {
      setBusy(null);
    }
  }, [article.id, busy, dirty, goNextInQueue, saveAll, studio]);

  useEffect(() => {
    let cancelled = false;
    void invokeContentFunction<{ matches: { score: number; reason: string | null }[] }>('content-social', {
      action: 'list_event_matches',
      article_id: article.id,
      limit: 5,
    }).then((result) => {
      if (cancelled) return;
      const first = result.matches?.[0];
      setWhy(first ? { score: Number(first.score) || 0, reason: first.reason } : null);
    }).catch(() => {
      if (!cancelled) setWhy(null);
    });
    return () => {
      cancelled = true;
    };
  }, [article.id]);

  const publishNow = async () => {
    if (busy) return;
    setBusy('schedule');
    try {
      await invokeContentFunction('content-publish', { action: 'publish_now', article_id: article.id });
      toast.success('已通過預檢，發佈任務已排入現在');
      await studio.refresh();
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    } finally {
      setBusy(null);
    }
  };

  const fillNextSlot = async () => {
    try {
      const result = await invokeContentFunction<{ scheduled_at: string }>('content-social', {
        action: 'next_slot',
        site_id: article.site_id,
      });
      if (result.scheduled_at) setScheduleValue(toZoneInputValue(result.scheduled_at, HONG_KONG_TIME_ZONE));
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
    }
  };

  const submitRegenerateArticle = useCallback(
    async (direction: string) => {
      if (busy) return;
      if (dirty) {
        const saved = await saveAll({ silent: true });
        if (!saved) return;
      }
      setBusy('regenerate');
      try {
        await invokeContentFunction('content-social', {
          action: 'regenerate_content',
          article_id: article.id,
          expected_version: article.version,
          ...(direction ? { direction } : {}),
        });
        await studio.refresh();
        setRegenerateOpen(false);
        toast.success('已重寫主文', {
          description:
            '主文已更新；若右欄分組顯示「主文已更新」，可再按「依本組標籤重寫」同步平台文案。',
        });
      } catch (thrown) {
        if (isVersionConflictError(thrown)) {
          toast.error('版本衝突，已重新載入最新內容');
          await studio.refresh();
        } else {
          toast.error(contentErrorMessage(thrown));
        }
      } finally {
        setBusy(null);
      }
    },
    [article.id, article.version, busy, dirty, saveAll, studio],
  );

  const openDispatchDialog = useCallback(async () => {
    setDispatchOpen(true);
    setDispatchSelected([]);
    setDispatchLoading(true);
    try {
      const assigned = new Set(distributions.map((item) => item.group_id));
      const { data, error: queryError } = await supabase
        .from('content_social_groups')
        .select('id, name, group_tags')
        .eq('target_site_id', article.site_id)
        .eq('archived', false)
        .order('name', { ascending: true });
      if (queryError) throw queryError;
      const rows = (data ?? []) as unknown as Array<{
        id: string;
        name: string;
        group_tags?: string[] | null;
      }>;
      setDispatchOptions(
        rows
          .filter((row) => !assigned.has(row.id))
          .map((row) => ({
            id: row.id,
            name: row.name,
            tags: Array.isArray(row.group_tags) ? row.group_tags : [],
          })),
      );
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown));
      setDispatchOptions([]);
    } finally {
      setDispatchLoading(false);
    }
  }, [article.site_id, distributions]);

  const submitDispatch = useCallback(async () => {
    if (dispatchSelected.length === 0) {
      toast.error('請至少勾選一個分組');
      return;
    }
    setDispatchOpen(false);
    await deriveGroups(dispatchSelected, 'dispatch');
  }, [deriveGroups, dispatchSelected]);

  // ============================================================
  // 渲染
  // ============================================================

  const scheduledLabel = article.scheduled_publish_at
    ? formatZoneDateTime(article.scheduled_publish_at, HONG_KONG_TIME_ZONE)
    : null;
  const groupBusy = activeDistribution
    ? derivingKey === activeDistribution.group_id
    : false;
  const activeGroupTargets = activeDistribution?.targets ?? [];
  const groupHasCopy = activeGroupTargets.some((target) => (target.copy_text ?? '').trim().length > 0);

  const coverBusy =
    busy === 'media' ||
    (coverSlot ? generatingSlots.has(coverSlot.id) : false);

  return (
    <div className="space-y-3 pb-24">
      {/* ---------- 頂部單行工具列 ---------- */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 transition-colors hover:text-teal-700"
          >
            <ArrowLeft size={13} /> 返回今日待辦
          </button>

          <span className="text-[12px] font-semibold text-[#0d1a2d]">{site.name || '未命名站點'}</span>

          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-[2px] text-[11px] font-semibold',
              lockedTagClass(primarySiteTag),
            )}
            title="主站固定標籤：所有分組自動繼承、不可修改"
          >
            <Lock size={10} /> {primaryTagLabel(primarySiteTag)}
          </span>

          <ContentStatusPill machine="article" status={article.status} />

          {scheduledLabel && (
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <CalendarClock size={11} /> {scheduledLabel}
            </span>
          )}

          {eventTitle && (
            <span className="max-w-[280px] truncate text-[11px] text-muted-foreground" title={eventTitle}>
              {detail.event ? '來源熱點' : 'SEO 關鍵字'}：{eventTitle}
            </span>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {sourceUrl ? (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 text-[11.5px] font-semibold text-slate-600 transition-colors hover:border-teal-300 hover:text-teal-700"
              >
                <ArrowUpRight size={12} /> 參考原文
              </a>
            ) : (
              <button
                type="button"
                disabled
                title="這篇沒有參考來源連結"
                className="inline-flex h-7 cursor-not-allowed items-center gap-1 rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50 px-2 text-[11.5px] font-semibold text-slate-400"
              >
                <ArrowUpRight size={12} /> 參考原文
              </button>
            )}

            <button
              type="button"
              onClick={() => setSeoOpen((current) => !current)}
              aria-expanded={seoOpen}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-semibold transition-colors',
                seoOpen
                  ? 'border-teal-300 bg-teal-50 text-teal-700'
                  : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700',
              )}
            >
              SEO 預檢 <span className="tabular-nums">{qaReport.softScore} 分</span>
              <ChevronDown size={12} className={cn('transition-transform', seoOpen && 'rotate-180')} />
            </button>

            {canEdit && editable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 border-teal-200 px-2 text-[11.5px] text-teal-700 hover:bg-teal-50"
                disabled={busy === 'regenerate'}
                onClick={() => setRegenerateOpen(true)}
                title="只重寫官網主文；右欄分組不會被直接覆蓋"
              >
                {busy === 'regenerate' ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Sparkles size={12} />
                )}
                AI 重寫主文
              </Button>
            )}
            {canEdit && editable && (
              <div className="flex flex-wrap gap-1">
                {[
                  ['更口語', '改成香港口語，短句，少書面語'],
                  ['縮短字數', '縮短約三成，保留事實與結論'],
                  ['加香港本地例子', '加入一個香港本地生活例子'],
                  ['改成清單體', '把重點改成條列清單'],
                ].map(([label, direction]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={busy === 'regenerate'}
                    onClick={() => void submitRegenerateArticle(direction)}
                    className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:border-teal-300"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-[11.5px]"
              onClick={() => void studio.refresh()}
              disabled={busy !== null}
              title="重新載入最新內容"
            >
              <RefreshCw size={12} className={studio.refreshing ? 'animate-spin' : undefined} />
              重新載入
            </Button>
          </div>
        </div>

        {article.reason && (
          <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11.5px] text-rose-700">
            退回原因：{article.reason}
          </p>
        )}

        {/* ---------- SEO 預檢抽屜 ---------- */}
        {seoOpen && (
          <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
            <div className="flex items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-3 py-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[#0d1a2d]">
                <FileText size={13} className="text-teal-600" /> SEO 預檢與版本歷史
              </span>
              <span
                className={cn(
                  'rounded px-2 py-0.5 text-[10.5px] font-bold',
                  qaReport.hardPassed
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700',
                )}
              >
                {qaReport.hardPassed
                  ? '必要檢查全數通過'
                  : `${qaReport.hard.filter((item) => !item.passed).length} 項必要檢查待修`}
              </span>
            </div>

            <div className="grid gap-3 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-600">
                  摘要（Excerpt）
                  <Textarea
                    value={excerpt}
                    onChange={(event) => setExcerpt(event.target.value)}
                    disabled={!canEdit || !editable}
                    placeholder="給搜尋結果與分享卡片用的一兩句話"
                    className="mt-1 min-h-[70px] bg-white text-[12px] leading-relaxed"
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Meta Title
                  <Input
                    value={metaTitle}
                    onChange={(event) => setMetaTitle(event.target.value)}
                    disabled={!canEdit || !editable}
                    placeholder="搜尋結果標題；留空時沿用主標題"
                    className="mt-1 h-8 bg-white text-[12px]"
                  />
                </label>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Meta Description
                  <Textarea
                    value={metaDescription}
                    onChange={(event) => setMetaDescription(event.target.value)}
                    disabled={!canEdit || !editable}
                    placeholder="搜尋結果摘要，建議 50–160 字"
                    className="mt-1 min-h-[60px] bg-white text-[12px] leading-relaxed"
                  />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Slug
                    <Input
                      value={slug}
                      onChange={(event) => setSlug(event.target.value)}
                      disabled={!canEdit || !editable}
                      placeholder="article-url-slug"
                      className="mt-1 h-8 bg-white font-mono text-[11.5px]"
                    />
                  </label>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    Canonical
                    <Input
                      value={canonical}
                      onChange={(event) => setCanonical(event.target.value)}
                      disabled={!canEdit || !editable}
                      placeholder="https://…"
                      className="mt-1 h-8 bg-white text-[11.5px]"
                    />
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <SeoQaPanel report={qaReport} embedded className="rounded-md border border-[rgba(13,26,45,0.06)]" />

                <div className="rounded-md border border-[rgba(13,26,45,0.06)] p-2">
                  <p className="mb-1 text-[11px] font-semibold text-slate-600">
                    JSON-LD{detail.article.json_ld ? '' : '（尚未產生）'}
                  </p>
                  <pre className="max-h-28 overflow-auto rounded bg-slate-50 p-2 font-mono text-[10.5px] leading-relaxed text-slate-600">
                    {detail.article.json_ld
                      ? JSON.stringify(detail.article.json_ld, null, 2)
                      : '—'}
                  </pre>
                </div>

                <div className="rounded-md border border-[rgba(13,26,45,0.06)] p-2">
                  <p className="mb-1 text-[11px] font-semibold text-slate-600">
                    版本歷史（最近 10 筆）
                  </p>
                  {detail.revisions.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">尚無版本紀錄。</p>
                  ) : (
                    <ul className="space-y-0.5">
                      {detail.revisions.map((revision) => (
                        <li
                          key={revision.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-slate-600"
                        >
                          <span className="font-semibold tabular-nums">v{revision.version}</span>
                          <span className="text-muted-foreground">
                            {formatZoneDateTime(revision.created_at, HONG_KONG_TIME_ZONE)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgba(13,26,45,0.06)] px-3 py-2">
              <span className="text-[11px] text-muted-foreground">
                目前主文版本 v{article.version} · {articleStatusText(article.status)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11.5px]"
                onClick={() => setSeoOpen(false)}
              >
                收起
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ---------- 雙欄 ---------- */}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(340px,2fr)]">
        {/* 左欄 60%：主文 */}
        <section className="min-w-0 space-y-2">
          <label className="mb-1 block text-[12px] font-semibold text-slate-600">
            文章標題
            <RequiredMark />
          </label>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            disabled={!canEdit || !editable}
            placeholder="在這裡直接改文章標題"
            className="h-auto border-0 border-b border-transparent bg-transparent px-0 py-1 text-[22px] font-bold leading-snug text-[#0d1a2d] shadow-none focus-visible:border-teal-300 focus-visible:ring-0"
          />

          {/* 封面 */}
          <div className="group relative overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-slate-100">
            <div className="aspect-video w-full">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={title || article.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-teal-700 to-slate-900 text-white/80">
                  {coverBusy ? (
                    <Loader2 size={20} className="animate-spin" />
                  ) : (
                    <ImagePlus size={22} strokeWidth={1.5} />
                  )}
                  <span className="px-6 text-center text-[12.5px] font-semibold leading-snug">
                    {coverBusy ? '正在生成封面…' : '還沒有封面圖'}
                  </span>
                </div>
              )}
            </div>
            {coverBusy && coverUrl && (
              <span className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
                <Loader2 size={22} className="animate-spin text-white" />
              </span>
            )}
            {canEdit && editable && (
              <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                <button
                  type="button"
                  disabled={coverBusy}
                  onClick={() => void handleGenerateMedia(coverSlot?.id ?? 'cover')}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0d1a2d]/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur transition-colors hover:bg-[#0d1a2d] disabled:opacity-60"
                >
                  {coverBusy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                  AI 重畫
                </button>
                <button
                  type="button"
                  disabled={busy === 'media'}
                  onClick={() => void queueMissingMedia()}
                  className="inline-flex items-center gap-1 rounded-md bg-[#0d1a2d]/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur transition-colors hover:bg-[#0d1a2d] disabled:opacity-60"
                >
                  <Layers size={11} /> 補齊缺圖
                </button>
              </div>
            )}
          </div>

          {mediaFailed && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-800">
              <AlertTriangle size={13} />
              <span className="font-semibold">這篇文章有圖片生成失敗。</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-rose-200 bg-white px-2 text-[11.5px] text-rose-700 hover:bg-rose-100"
                disabled={busy === 'media'}
                onClick={() => void queueMissingMedia()}
              >
                {busy === 'media' ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
                重新生成圖片
              </Button>
            </div>
          )}

          <label className="mb-1 block text-[12px] font-semibold text-slate-600">
            正文
            <RequiredMark />
          </label>
          <VisualArticleEditor
            value={bodyMd}
            onChange={(next) => setBodyMd(next)}
            readOnly={!canEdit || !editable}
            assetUrls={assetUrls}
            busySlots={generatingSlots}
            onImageRegenerate={editable ? (slotId) => void handleGenerateMedia(slotId) : undefined}
            minHeightClass="min-h-[480px]"
          />

          <p className="px-1 text-[11px] text-muted-foreground">
            主文是所有分組的唯一母本；改完後記得儲存，右欄 stale 的分組可用「依本組標籤重寫」同步。
          </p>
        </section>

        {/* 右欄 40%：分組分流 */}
        <section className="min-w-0 space-y-2.5">
          {/* 分組切換 */}
          <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-2.5 shadow-card">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[12.5px] font-bold text-[#0d1a2d]">分組社媒分流</h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 gap-1 px-1.5 text-[11px]"
                disabled={!canEdit || busy !== null}
                onClick={() => void openDispatchDialog()}
                title="把這篇主文派發到同站尚未派發的分組"
              >
                <Plus size={11} /> 派發分組
              </Button>
            </div>

            {distributions.length === 0 ? (
              <p className="mt-2 rounded-md border border-dashed border-slate-200 px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                這篇主文還沒有派發到任何社媒分組。
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => void openDispatchDialog()}
                  className="ml-1 font-semibold text-teal-700 hover:underline disabled:text-slate-400"
                >
                  ＋ 依分組標籤生成社媒導流
                </button>
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1">
                {distributions.map((distribution) => {
                  const active = activeDistribution?.group_id === distribution.group_id;
                  return (
                    <button
                      key={distribution.post_id}
                      type="button"
                      onClick={() => setActiveGroupId(distribution.group_id)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors',
                        active
                          ? 'border-[#0d1a2d] bg-[#0d1a2d] text-white'
                          : 'border-[rgba(13,26,45,0.08)] bg-slate-50/70 text-slate-600 hover:border-slate-300 hover:bg-white',
                      )}
                    >
                      <span
                        className={cn(
                          'h-1.5 w-1.5 rounded-full',
                          active
                            ? 'bg-teal-300'
                            : distribution.status === 'pending_review'
                              ? 'bg-amber-500'
                              : distribution.is_stale
                                ? 'bg-orange-500'
                                : 'bg-slate-300',
                        )}
                      />
                      {distribution.group_name}
                      <span className={cn('font-normal', active ? 'text-white/70' : 'text-slate-400')}>
                        （{distributionStatusText(distribution.status)}）
                      </span>
                      {distribution.is_stale && (
                        <span
                          className={cn(
                            'rounded px-1 text-[9.5px] font-bold',
                            active ? 'bg-orange-300/30 text-orange-100' : 'bg-orange-50 text-orange-700',
                          )}
                        >
                          待同步
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {activeDistribution && (
            <>
              {/* 本組標籤＋推廣連結＋stale */}
              <div className="space-y-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12.5px] font-bold text-[#0d1a2d]">{activeDistribution.group_name}</h3>
                  <span
                    className={cn(
                      'rounded border px-1.5 py-[1px] text-[10.5px] font-semibold',
                      distributionToneClass(activeDistribution.status),
                    )}
                  >
                    {distributionStatusText(activeDistribution.status)}
                  </span>
                </div>

                <div>
                  <p className="mb-1 text-[10.5px] font-semibold text-slate-500">本組標籤（AI 改寫依據）</p>
                  <div className="flex flex-wrap items-center gap-1">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-[2px] text-[11px] font-semibold',
                        lockedTagClass(activeDistribution.locked_tag || primarySiteTag),
                      )}
                      title="主站固定標籤：自動繼承、不可修改"
                    >
                      <Lock size={9} /> {primaryTagLabel(activeDistribution.locked_tag || primarySiteTag)}
                    </span>
                    {activeDistribution.group_tags.length === 0 ? (
                      <span className="text-[10.5px] text-muted-foreground">（尚未設定分組自訂標籤）</span>
                    ) : (
                      activeDistribution.group_tags.map((tag) => (
                        <span
                          key={tag}
                          className={cn(
                            'rounded-full border px-2 py-[2px] text-[11px] font-medium',
                            tagChipClass(tag),
                          )}
                        >
                          #{tag}
                        </span>
                      ))
                    )}
                  </div>
                  {activeDistribution.group_angle_note && (
                    <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                      {activeDistribution.group_angle_note}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-semibold text-slate-500">推廣連結：</span>
                  {(() => {
                    const promotion = promotionView(activeDistribution);
                    return (
                      <span className={cn('font-semibold', promotion.tone)} title={promotion.detail}>
                        {activeDistribution.promotion_status === 'ready' ? '✅ ' : ''}
                        {promotion.label}
                      </span>
                    );
                  })()}
                  {externalUrl(activeDistribution.promotion_url) && (
                    <a
                      href={externalUrl(activeDistribution.promotion_url) ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 text-teal-700 hover:underline"
                    >
                      查看 <ExternalLink size={10} />
                    </a>
                  )}
                </div>

                {activeDistribution.is_stale && (
                  <button
                    type="button"
                    disabled={!canEdit || derivingKey !== null}
                    onClick={() =>
                      void deriveGroups([activeDistribution.group_id], activeDistribution.group_id)
                    }
                    className="flex w-full items-center gap-2 rounded-md border border-orange-200 bg-orange-50 px-2.5 py-2 text-left text-[11.5px] font-semibold text-orange-800 transition-colors hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {groupBusy ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <AlertTriangle size={13} />
                    )}
                    <span>
                      主文已更新，點此依最新主文重寫
                      {!canEdit && '（你的角色沒有寫入權限）'}
                    </span>
                  </button>
                )}
              </div>

              {/* 平台文案 */}
              <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.06)] px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {platformBuckets.length === 0 ? (
                      <span className="text-[11.5px] text-muted-foreground">這組尚未綁定平台帳號。</span>
                    ) : (
                      platformBuckets.map((bucket) => {
                        const active = activeBucket?.platform === bucket.platform;
                        return (
                          <button
                            key={bucket.platform}
                            type="button"
                            onClick={() => setActivePlatform(bucket.platform)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-2 py-1 text-[11.5px] font-semibold transition-colors',
                              active
                                ? 'bg-[#0d1a2d] text-white'
                                : 'text-slate-500 hover:bg-slate-100 hover:text-[#0d1a2d]',
                            )}
                          >
                            {socialPlatformLabel(bucket.platform)}
                            <span className={cn('tabular-nums', active ? 'text-white/60' : 'text-slate-400')}>
                              {bucket.targets.length}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 gap-1 border-teal-200 px-1.5 text-[11px] text-teal-700 hover:bg-teal-50"
                    disabled={!canEdit || derivingKey !== null}
                    onClick={() => void deriveGroups([activeDistribution.group_id], activeDistribution.group_id)}
                    title="只依本組標籤重寫這一組的平台文案，不影響主文與其他分組"
                  >
                    {groupBusy ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />}
                    依本組標籤重寫
                  </Button>
                </div>

                {!groupHasCopy && (
                  <p className="border-b border-[rgba(13,26,45,0.06)] bg-amber-50/70 px-3 py-2 text-[11.5px] text-amber-800">
                    這組還沒有文案，按右上的「依本組標籤重寫」生成。
                  </p>
                )}

                {activeBucket && activeBucket.targets.length > 0 ? (
                  <div className="space-y-2 p-3">
                    <div className="flex flex-wrap gap-1">
                      {activeBucket.targets.map((target) => (
                        <span
                          key={target.id}
                          className="inline-flex items-center gap-1 rounded border border-[rgba(13,26,45,0.08)] bg-white px-1.5 py-[1px] text-[10.5px] text-slate-600"
                        >
                          @{target.handle || '—'}
                          {target.status === 'published' && <span className="text-teal-700">✓已發</span>}
                          {target.status === 'failed' && <span className="text-rose-600">✕失敗</span>}
                        </span>
                      ))}
                    </div>

                    {(() => {
                      const representative = activeBucket.targets[0];
                      const draft =
                        copyDrafts[representative.id] ?? representative.copy_text ?? '';
                      const copyBusy = busy === `copy:${activeBucket.platform}`;
                      const wordCount = countWords(draft);
                      return (
                        <>
                          <Textarea
                            value={draft}
                            onChange={(event) =>
                              setCopyDrafts((previous) => ({
                                ...previous,
                                [representative.id]: event.target.value,
                              }))
                            }
                            disabled={!canEdit}
                            placeholder="這個平台的導流文案…"
                            className="min-h-[150px] bg-white text-[12px] leading-relaxed"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[10.5px] text-muted-foreground">
                              {wordCount} 字
                              {activeBucket.platform === 'instagram' && draft.length > 2200
                                ? ' · 超過 IG 上限'
                                : ''}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 gap-1 px-2 text-[11.5px]"
                                disabled={copyBusy || !draft.trim()}
                                onClick={() => void savePlatformCopy()}
                              >
                                {copyBusy ? <Loader2 size={11} className="animate-spin" /> : <Save size={11} />}
                                儲存文案
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 gap-1 px-2 text-[11.5px]"
                                disabled={!draft.trim()}
                                onClick={() => void copyToClipboard(activeBucket.platform, draft)}
                              >
                                <ClipboardCopy size={11} /> 複製
                              </Button>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  <p className="px-3 py-4 text-center text-[11.5px] text-muted-foreground">
                    這組沒有可發佈的平台帳號；請到「賬號分組」補上帳號。
                  </p>
                )}
              </div>

              {/* 排期 */}
              <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="inline-flex items-center gap-1 text-[12px] font-bold text-[#0d1a2d]">
                    <CalendarClock size={12} className="text-teal-600" /> 本組排期
                    {busy === `schedule:${activeDistribution.post_id}` && (
                      <Loader2 size={11} className="animate-spin text-teal-600" />
                    )}
                  </h3>
                  <span className="text-[10.5px] text-muted-foreground">
                    {activeDistribution.scheduled_at
                      ? `目前：${formatZoneDateTime(activeDistribution.scheduled_at, HONG_KONG_TIME_ZONE)}`
                      : '尚未排期'}
                    {' · '}
                    {delayText(
                      minutesBetween(activeDistribution.scheduled_at, mainScheduledAt),
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canEdit || busy !== null}
                    onClick={() => scheduleFollowMain()}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors',
                      scheduleMode === 'follow'
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-[rgba(13,26,45,0.1)] bg-white text-slate-600 hover:border-teal-300',
                    )}
                  >
                    ◉ 跟隨主文
                    {mainScheduledAt && (
                      <span className="font-normal text-slate-500">
                        （{formatZoneDateTime(mainScheduledAt, HONG_KONG_TIME_ZONE)}）
                      </span>
                    )}
                  </button>
                  <span className="text-[10.5px] text-slate-400">|</span>
                  <button
                    type="button"
                    disabled={!canEdit || busy !== null}
                    onClick={() => scheduleDelay(30)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors',
                      scheduleMode === 'delay'
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-[rgba(13,26,45,0.1)] bg-white text-slate-600 hover:border-teal-300',
                    )}
                  >
                    ○ 錯峰 +30 分鐘
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || busy !== null}
                    onClick={() => scheduleDelay(120)}
                    className="inline-flex items-center gap-1 rounded-md border border-[rgba(13,26,45,0.1)] bg-white px-2 py-1 text-[11.5px] font-semibold text-slate-600 transition-colors hover:border-teal-300"
                  >
                    +2 小時
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit || busy !== null}
                    onClick={() => {
                      setScheduleMode('custom');
                      const base = activeDistribution.scheduled_at ?? mainScheduledAt;
                      setCustomSchedule(
                        base ? toZoneInputValue(base, HONG_KONG_TIME_ZONE) : '',
                      );
                    }}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors',
                      scheduleMode === 'custom'
                        ? 'border-teal-300 bg-teal-50 text-teal-700'
                        : 'border-[rgba(13,26,45,0.1)] bg-white text-slate-600 hover:border-teal-300',
                    )}
                  >
                    自訂
                  </button>
                </div>

                {scheduleMode === 'custom' && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Input
                      type="datetime-local"
                      value={customSchedule}
                      onChange={(event) => setCustomSchedule(event.target.value)}
                      className="h-8 w-[210px] bg-white text-[12px]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 px-2 text-[11.5px]"
                      disabled={!customSchedule || busy !== null}
                      onClick={() => {
                        const iso = fromZoneInputValue(customSchedule, HONG_KONG_TIME_ZONE);
                        if (!iso) {
                          toast.error('請選擇有效的時間');
                          return;
                        }
                        void applyGroupSchedule(iso);
                      }}
                    >
                      套用時間
                    </Button>
                    <span className="text-[10.5px] text-muted-foreground">
                      時間為香港時間；不可早於主文排期。
                    </span>
                  </div>
                )}
              </div>
            </>
          )}

          {distributions.length > 0 && distributions.some((item) => item.is_stale) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2">
              <span className="text-[11.5px] font-semibold text-orange-800">
                {distributions.filter((item) => item.is_stale).length} 個分組的主文已更新，需要同步。
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 border-orange-200 bg-white px-2 text-[11px] text-orange-700 hover:bg-orange-100"
                disabled={!canEdit || derivingKey !== null}
                onClick={() => void deriveGroups(undefined, 'all-stale')}
              >
                {derivingKey === 'all-stale' ? (
                  <Loader2 size={11} className="animate-spin" />
                ) : (
                  <Sparkles size={11} />
                )}
                依最新主文重寫全部
              </Button>
            </div>
          )}
        </section>
      </div>

      {/* ---------- 底部固定決策條 ---------- */}
      <div className="sticky bottom-0 z-30 mt-2 rounded-lg border border-[rgba(13,26,45,0.1)] bg-white/95 px-3 py-2.5 shadow-[0_-4px_16px_rgba(13,26,45,0.08)] backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">
            {dirty ? (
              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-600">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                有未儲存變更（送出批准前會先自動儲存）
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-400">
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300" /> 已同步
              </span>
            )}
            <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
              {site.name}
              {site.channel_label ? ` · ${site.channel_label}` : ''}
              {scheduledLabel ? ` · 主文排定 ${scheduledLabel}` : ' · 主文尚未排期'}
            </span>
            {!canEdit && <span className="text-[11px] text-rose-600">你的角色只能檢視</span>}
            {!canApproveAll && (
              <span className="text-[11px] text-muted-foreground">批准／駁回需總編輯或管理層權限</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {queueInfo.active && (
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                連續審核 {queueInfo.index}/{queueInfo.total}
                <button
                  type="button"
                  onClick={() => {
                    clearReviewQueue();
                    toast.message('已退出連續審核');
                    onBack();
                  }}
                  className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  aria-label="退出連續審核"
                  title="退出連續審核"
                >
                  <X size={12} />
                </button>
              </span>
            )}

            {queueInfo.active && canApproveAll && reviewable && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 px-2.5 text-[11.5px] text-rose-600 hover:text-rose-700"
                  disabled={busy !== null}
                  onClick={() => {
                    setRejectReason('');
                    setRejectError(null);
                    setRejectOpen(true);
                  }}
                >
                  <XCircle size={12} /> 退回並下一篇
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 px-3 text-[12px]"
                  disabled={busy !== null}
                  onClick={() => void approveAndNext()}
                  title="通過這篇並自動載入下一篇待審文章"
                >
                  {busy === 'approveNext' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Check size={13} />
                  )}
                  通過並下一篇
                </Button>
              </>
            )}

            {canApproveAll && reviewable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 px-2.5 text-[11.5px] text-rose-600 hover:text-rose-700"
                disabled={busy !== null}
                onClick={() => {
                  setRejectReason('');
                  setRejectError(null);
                  setRejectOpen(true);
                }}
              >
                <XCircle size={12} /> 駁回
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-2.5 text-[11.5px]"
              disabled={!canEdit || !dirty || busy !== null}
              onClick={() => void saveAll()}
              title={dirty ? '儲存主文與改過的分組文案（含版本檢查）' : '目前沒有未儲存變更'}
            >
              {busy === 'save' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Save size={12} />
              )}
              儲存草稿
            </Button>

            {canApproveAll && reviewable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 px-2.5 text-[11.5px]"
                disabled={busy !== null}
                onClick={() => openScheduleDialog('article')}
                title="只批准主文，不處理右欄分組"
              >
              <Check size={12} /> 批准主文
            </Button>
            )}

            {canApproveAll && reviewable && (
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 px-2.5 text-[11.5px]"
                disabled={busy !== null}
                onClick={() => void publishNow()}
              >
                立即發佈
              </Button>
            )}

            {canApproveAll && reschedulable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 px-2.5 text-[11.5px]"
                disabled={busy !== null}
                onClick={() => openScheduleDialog('reschedule')}
              >
                <CalendarClock size={12} /> 改期
              </Button>
            )}

            {canApproveAll && reviewable && (
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 bg-teal-600 px-3 text-[12px] hover:bg-teal-700"
                disabled={busy !== null}
                onClick={() => openScheduleDialog('all')}
                title="批准主文，並依各組預設錯峰時間同步排期所有待審分組"
              >
                {busy === 'schedule' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Send size={13} />
                )}
                一鍵全部通過並排期 ✓
              </Button>
            )}

            {article.status === 'published' && externalUrl(article.live_url) && (
              <a
                href={externalUrl(article.live_url) ?? '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-teal-700 hover:underline"
              >
                <ExternalLink size={12} /> 已發佈文章
              </a>
            )}
          </div>
        </div>
      </div>

      {/* ---------- 駁回 Dialog ---------- */}
      <Dialog
        open={rejectOpen}
        onOpenChange={(open) => {
          setRejectOpen(open);
          if (!open) setRejectError(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>駁回這篇內容</DialogTitle>
            <DialogDescription>
              寫下需要修改的地方，撰稿人與所有分組都會看到。主文與分組會一起退回「需修改」。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            {why && (
              <p className="rounded-md bg-teal-50 px-2 py-1 text-[11.5px] text-teal-900">
                為什麼選這篇：{Math.round(why.score)} 分。{why.reason || '已通過分組主題畫像'}
              </p>
            )}
            <div className="flex flex-wrap gap-1">
              {[
                ['off_topic', '離題'],
                ['fact_issue', '事實疑慮'],
                ['duplicate', '重複'],
                ['low_quality', '質素不佳'],
                ['other', '其他'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRejectCode(id)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    rejectCode === id ? 'border-[#0d1a2d] bg-[#0d1a2d] text-white' : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="block text-[12px] font-semibold text-slate-700">
              退回原因
              <RequiredMark />
            </label>
            <Textarea
              value={rejectReason}
              onChange={(event) => {
                setRejectReason(event.target.value);
                if (rejectError) setRejectError(null);
              }}
              placeholder="例如：第二段需要更具體的例子，推廣連結請放在文末。"
              className="min-h-[100px] bg-white text-[13px]"
              autoFocus
            />
            {rejectError && <p className="text-[11.5px] text-rose-600">{rejectError}</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectOpen(false)} disabled={busy === 'reject'}>
              取消
            </Button>
            <Button
              variant="outline"
              className="text-rose-600 hover:text-rose-700"
              onClick={() => void submitReject()}
              disabled={busy === 'reject'}
            >
              {busy === 'reject' ? <Loader2 size={13} className="animate-spin" /> : <XCircle size={13} />}
              確認駁回
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- 批准／一鍵通過／改期 Dialog ---------- */}
      <Dialog
        open={scheduleOpen !== null}
        onOpenChange={(open) => {
          if (!open) setScheduleOpen(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {scheduleOpen === 'reschedule'
                ? '改期主文'
                : scheduleOpen === 'all'
                  ? '一鍵全部通過並排期'
                  : '批准主文'}
            </DialogTitle>
            <DialogDescription>
              {scheduleOpen === 'all'
                ? '批准主文並依各組預設錯峰時間同步排期所有待審分組；任一組失敗只會列入警告，不會回滾主文。'
                : scheduleOpen === 'reschedule'
                  ? '只調整主文排期，未發佈的分組會保留原本錯峰差值一起平移。'
                  : '只批准主文；右欄分組維持原狀態。'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11.5px]"
                onClick={() =>
                  setScheduleValue(toZoneInputValue(addHours(new Date(), 1).toISOString(), HONG_KONG_TIME_ZONE))
                }
              >
                1 小時後
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11.5px]"
                onClick={() => void fillNextSlot()}
              >
                下一個空白時段
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11.5px]"
                onClick={() => {
                  const tomorrow = new Date();
                  tomorrow.setDate(tomorrow.getDate() + 1);
                  tomorrow.setHours(10, 0, 0, 0);
                  setScheduleValue(toZoneInputValue(tomorrow.toISOString(), HONG_KONG_TIME_ZONE));
                }}
              >
                明天 10:00
              </Button>
            </div>
            <Input
              type="datetime-local"
              value={scheduleValue}
              onChange={(event) => setScheduleValue(event.target.value)}
              className="h-10 bg-white text-[13px]"
            />
            <p className="text-[11px] text-muted-foreground">時間為香港時間。</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setScheduleOpen(null)} disabled={busy === 'schedule'}>
              取消
            </Button>
            <Button onClick={() => void submitSchedule()} disabled={busy === 'schedule'}>
              {busy === 'schedule' ? <Loader2 size={13} className="animate-spin" /> : null}
              {scheduleOpen === 'reschedule'
                ? '確認改期'
                : scheduleOpen === 'all'
                  ? '全部通過並排期'
                  : '確認批准'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- 派發分組 Dialog ---------- */}
      <Dialog open={dispatchOpen} onOpenChange={setDispatchOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>派發到社媒分組</DialogTitle>
            <DialogDescription>
              只列出同站尚未派發這篇主文的分組；勾選後會依各組標籤生成平台文案。
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[320px] space-y-1.5 overflow-y-auto">
            {dispatchLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[12px] text-muted-foreground">
                <Loader2 size={14} className="animate-spin" /> 讀取可派發分組…
              </div>
            ) : dispatchOptions.length === 0 ? (
              <p className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-[11.5px] text-muted-foreground">
                同站已經沒有其他可派發的分組。若剛新增分組，請重新整理後再試。
              </p>
            ) : (
              dispatchOptions.map((group) => {
                const checked = dispatchSelected.includes(group.id);
                return (
                  <label
                    key={group.id}
                    className={cn(
                      'flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 transition-colors',
                      checked
                        ? 'border-teal-300 bg-teal-50/60'
                        : 'border-[rgba(13,26,45,0.08)] bg-white hover:border-slate-300',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setDispatchSelected((previous) =>
                          event.target.checked
                            ? [...previous, group.id]
                            : previous.filter((id) => id !== group.id),
                        )
                      }
                      className="mt-0.5 h-3.5 w-3.5 accent-teal-600"
                    />
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold text-[#0d1a2d]">{group.name}</span>
                      {group.tags.length > 0 && (
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          {group.tags.map((tag) => (
                            <span
                              key={tag}
                              className={cn(
                                'rounded-full border px-1.5 py-[1px] text-[10px]',
                                tagChipClass(tag),
                              )}
                            >
                              #{tag}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDispatchOpen(false)}>
              取消
            </Button>
            <Button
              onClick={() => void submitDispatch()}
              disabled={dispatchLoading || dispatchSelected.length === 0 || derivingKey !== null}
            >
              {derivingKey === 'dispatch' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Sparkles size={13} />
              )}
              派發 {dispatchSelected.length > 0 ? `(${dispatchSelected.length})` : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- AI 重寫主文 Dialog ---------- */}
      <RegenerateContentDialog
        open={regenerateOpen}
        onOpenChange={setRegenerateOpen}
        busy={busy === 'regenerate'}
        includesSiteArticle
        platforms={[]}
        onConfirm={submitRegenerateArticle}
      />
    </div>
  );
}