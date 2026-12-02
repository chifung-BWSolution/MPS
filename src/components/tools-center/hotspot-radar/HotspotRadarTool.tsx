/**
 * 熱點雷達 v2 · 頁面（計劃書 §四、§五）
 *
 * 首頁預設「今日可開稿」：每個選題都有原帖、已核實要點、文章骨架與待查事項。
 * 抓取、判讀、覆蓋狀態分開呈現，不用一個「成功」蓋住「0 個目標成功」。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FlaskConical,
  Loader2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Sparkles,
  Target,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/contentPermissions';
import { sanitizeHotspotFilters } from '@/lib/hotspotFeed';
import { migrateLegacyHotspotFilters } from '@/lib/hotspotEditorial';
import { cn } from '@/lib/utils';
import { useHotspotRadar } from '@/hooks/useHotspotRadar';
import type { HotspotFavoriteStatus, HotspotFeedItem, HotspotRunRow, HotspotVerdict } from '@/types/hotspotRadar';
import { HotspotBoardDialog } from './HotspotBoardDialog';
import { HotspotCard } from './HotspotCard';
import { HotspotEmptyState } from './HotspotEmptyState';
import { HotspotSourceStatus } from './HotspotSourceStatus';
import {
  DEFAULT_FILTERS,
  HotspotFilterBar,
  type HotspotFilters,
} from './HotspotFilterBar';
import { HotspotTargetsPanel } from './HotspotTargetsPanel';

const FILTER_STORAGE_KEY = 'mps.hotspot-radar.filters.v3';
const LEGACY_FILTER_STORAGE_KEY = 'mps.hotspot-radar.filters.v2';

function formatRelative(iso: string | null): string {
  if (!iso) return '從未抓取';
  const startedAt = new Date(iso).getTime();
  if (!Number.isFinite(startedAt)) return '—';
  const diff = Date.now() - startedAt;
  if (diff < 60_000) return '剛剛';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小時前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function isStaleRunning(run: HotspotRunRow | null): boolean {
  if (!run || run.status !== 'running') return false;
  const startedAt = new Date(run.started_at).getTime();
  if (!Number.isFinite(startedAt)) return true;
  return Date.now() - startedAt > 10 * 60_000;
}

function parseStoredJson(key: string): unknown {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

/**
 * 讀篩選偏好。
 *
 * 舊版（v2）首頁預設是 YouTube 24 小時榜，帶著那個偏好進來會看到空白榜；
 * 新版一律回到「今日可開稿」，並保留一句說明＋原本的平台作為進階篩選。
 */
function readStoredFilters(): { filters: HotspotFilters; legacyNote: string } {
  const stored = parseStoredJson(FILTER_STORAGE_KEY) as Partial<HotspotFilters> | null;
  if (stored) return { filters: sanitizeHotspotFilters(stored), legacyNote: '' };

  const legacy = parseStoredJson(LEGACY_FILTER_STORAGE_KEY);
  const migrated = migrateLegacyHotspotFilters(legacy);
  if (legacy === null || typeof legacy !== 'object') {
    return { filters: { ...DEFAULT_FILTERS }, legacyNote: '' };
  }
  // 不論是否屬於「舊熱榜」偏好，都保留原本的平台篩選（它是有效的進階條件）；
  // 只把預設視圖換成今日可開稿。
  return {
    filters: {
      ...DEFAULT_FILTERS,
      ...(migrated.retainedPlatform !== 'all' ? { platform: migrated.retainedPlatform } : {}),
    },
    legacyNote: migrated.migrated ? migrated.note : '',
  };
}

function writeStoredFilters(filters: HotspotFilters): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filters));
  } catch {
    // 私密模式忽略
  }
}

/** 把 Edge Function 的 warning code 轉成看得懂的一句話 */
function describeWarning(code: string): string {
  if (code === 'no_targets') return '還沒有啟用中的監測目標，請先按「監測目標」新增。';
  if (code === 'auto_daily_off') return '每日自動抓取已關閉，這次是刻意跳過的。';
  if (code === 'time_budget_exhausted') return '這次時間用完，剩下的目標會留到下一輪。';
  if (code === 'gate_deferred:time') return '這次時間不夠跑判讀，內容會留在「未判讀」。';
  if (code === 'gate_failed') return '判讀關卡出錯，內容會留在「未判讀」；可稍後按「立即判讀」。';
  if (code === 'gate_unavailable') return '判讀模型暫時不可用，內容會留在「未判讀」。';
  if (code.startsWith('budget_trimmed:')) {
    const count = code.split(':')[1] ?? '';
    return `本月剩餘預算只夠抓 ${count} 個目標，其餘留到下次（或調高月上限）。`;
  }
  if (code === 'target_failed' || code.startsWith('target_failed:')) {
    return '有目標這次抓取失敗，已記在該目標並排下次重試。';
  }
  if (code.startsWith('unsupported_source:')) {
    const kind = code.split(':')[1] ?? '';
    const label = kind === 'hashtag' ? '話題' : kind === 'ad_keyword' ? '廣告' : kind;
    return `${label} 來源尚未接入，這個目標會算「覆蓋不足」，不會當成沒有內容。`;
  }
  return code;
}

function runStatusLabel(run: HotspotRunRow | null): string {
  if (!run) return '尚未抓取';
  if (run.status === 'running') return '執行中';
  if (run.status === 'error') return '全數失敗';
  if (run.status === 'partial') return '部分成功';
  return '全數成功';
}

export function HotspotRadarTool() {
  const { systemUser } = useAuth();
  const canWrite = can({ role: systemUser?.role ?? null }, 'write');
  const canManage = can({ role: systemUser?.role ?? null }, 'manage_settings');
  const initial = useMemo(() => readStoredFilters(), []);
  const [filters, setFilters] = useState<HotspotFilters>(initial.filters);
  const [legacyNote, setLegacyNote] = useState(initial.legacyNote);

  const {
    items,
    counts,
    boards,
    boardsLoaded,
    targets,
    runs,
    daily,
    loading,
    loadingMore,
    hasMore,
    targetsLoaded,
    runsLoaded,
    dailyLoaded,
    error,
    missingSchema,
    scanningAll,
    gating,
    saving,
    warnings,
    velocities,
    refresh,
    loadMore,
    actions,
  } = useHotspotRadar(filters);

  const [targetsOpen, setTargetsOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [noteItem, setNoteItem] = useState<HotspotFeedItem | null>(null);
  const [noteText, setNoteText] = useState('');

  // 舊偏好遷移只做一次：立即寫回 v3，之後重新載入不再重複提示
  useEffect(() => {
    if (initial.legacyNote) writeStoredFilters(initial.filters);
  }, [initial]);

  const updateFilters = useCallback((patch: Partial<HotspotFilters>) => {
    setFilters((previous) => {
      const next = { ...previous, ...patch };
      writeStoredFilters(next);
      return next;
    });
  }, []);

  const activeTargetCount = useMemo(
    () => targets.filter((target) => target.active).length,
    [targets],
  );

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMore();
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore, items.length]);

  const lastRun = useMemo(
    () => runs.find((run) => run.meta?.kind !== 'test' && run.meta?.kind !== 'gate') ?? null,
    [runs],
  );
  const fetchRun = useMemo(
    () =>
      runs.find(
        (run) =>
          run.meta?.kind !== 'test' &&
          run.meta?.kind !== 'gate' &&
          run.meta?.skipped !== 'auto_daily_off',
      ) ?? null,
    [runs],
  );
  const gateOutage = useMemo(
    () =>
      runs.some((run) => {
        if (run.meta?.kind !== 'gate') return false;
        const gate = run.meta?.gate as { reason?: string } | undefined;
        return gate?.reason === 'llm_unavailable';
      }),
    [runs],
  );
  const demoMode = lastRun?.meta?.provider === 'mock';
  const otherError = error;
  const ungatedCount = counts?.ungated ?? 0;

  const warningGroups = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const code of warnings) {
      // 逐個目標的失敗合併成一行，避免一次掃描出現十幾行相同的警告
      const key = code.startsWith('target_failed:') ? 'target_failed' : code;
      grouped.set(key, (grouped.get(key) ?? 0) + 1);
    }
    return [...grouped.entries()];
  }, [warnings]);

  const handleScan = useCallback(async () => {
    if (!targetsLoaded) {
      toast.error('監測目標還在載入');
      return;
    }
    if (activeTargetCount === 0) {
      toast.error('請先新增至少一個啟用中的監測目標');
      setTargetsOpen(true);
      return;
    }
    const ok = await actions.scanAll();
    if (ok) toast.success('已更新內容');
  }, [actions, activeTargetCount, runs, targetsLoaded]);

  const handleRegate = useCallback(async () => {
    try {
      const summary = await actions.regate(undefined, 12);
      if (!summary.configured) {
        toast.error('判讀模型未設定，無法判讀；內容會留在「未判讀」');
        return;
      }
      if (summary.gated === 0) {
        toast.error(
          summary.reason === 'llm_unavailable'
            ? '判讀模型暫時不可用（供應商 503／逾時），內容留在「未判讀」；稍後會自動重試'
            : '這次沒有可判讀的內容',
        );
        return;
      }
      toast.success(`已判讀 ${summary.gated} 則，可開稿 ${summary.publishable} 則`);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '判讀失敗');
    }
  }, [actions]);

  const handleToggleDaily = useCallback(async () => {
    try {
      await actions.setDaily(!(daily?.enabled ?? false));
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '切換失敗');
    }
  }, [actions, daily?.enabled]);

  const handleFavorite = useCallback(
    async (itemId: string, status: HotspotFavoriteStatus) => {
      try {
        await actions.favorite(itemId, status);
      } catch {
        // 錯誤已寫進 hook 的 error
      }
    },
    [actions],
  );

  const handleUnfavorite = useCallback(
    async (itemId: string) => {
      try {
        await actions.unfavorite(itemId);
      } catch {
        // 同上
      }
    },
    [actions],
  );

  const handleReview = useCallback(
    async (itemId: string, verdict: HotspotVerdict | null) => {
      try {
        await actions.review(itemId, verdict);
        toast.success(verdict === null ? '已還原為規則判讀' : '已更新判斷');
      } catch (thrown) {
        toast.error(thrown instanceof Error ? thrown.message : '更新失敗');
      }
    },
    [actions],
  );

  const openNote = useCallback((item: HotspotFeedItem) => {
    setNoteItem(item);
    setNoteText(item.favorite?.note ?? '');
  }, []);

  const saveNote = useCallback(async () => {
    if (!noteItem) return;
    try {
      await actions.favorite(noteItem.id, noteItem.favorite?.status ?? 'saved', noteText.trim() || null);
      toast.success('已儲存備註');
      setNoteItem(null);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '儲存失敗');
    }
  }, [actions, noteItem, noteText]);

  // ------------------------------------------------------------
  // 阻擋態：資料表未建立
  // ------------------------------------------------------------
  if (missingSchema) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">熱點雷達</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            按領域整理有原帖、有事實、可直接動筆的選題。
          </p>
        </div>
        <HotspotEmptyState
          tone="warning"
          title="功能尚未啟用"
          description="熱點雷達的列表還沒準備好（資料表或 hotspot_feed 視圖尚未建立）。請先套用 migration 20261202120000_hotspot_editorial_v2.sql 再重新載入；在那之前這個入口不會影響工具中心的其他功能。"
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              <RefreshCw size={13} />
              重新檢查
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 頁首 */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-[32px] font-bold tracking-tight">
            熱點雷達
            {demoMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                <FlaskConical size={11} />
                示範
              </span>
            )}
          </h1>
          <p className="mt-1 max-w-[720px] text-[14px] leading-relaxed text-muted-foreground">
            按領域看今日可開稿的選題。每題都附原帖、已核實要點、文章骨架與待查事項；
            互動數「未提供」就照實寫，不用 0 假裝。
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-3 text-[12px]"
              onClick={() => setTargetsOpen(true)}
            >
              <Target size={13} />
              監測目標
              <span className="tabular-nums text-muted-foreground">{targets.length}</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-3 text-[12px]"
              onClick={() => setBoardOpen(true)}
              title="設定榜單的六項資料（讀者問題、分類、搜尋詞、種子來源、要辨認的事實、正反樣本）"
            >
              <BookOpen size={13} />
              榜單設定
              <span className="tabular-nums text-muted-foreground">
                {boardsLoaded ? boards.length : '–'}
              </span>
            </Button>

            <Button
              size="sm"
              variant={daily?.enabled ? 'default' : 'outline'}
              className={cn(
                'h-8 gap-1.5 px-3 text-[12px] font-medium',
                daily?.enabled && 'bg-teal-600 text-white hover:bg-teal-700',
              )}
              onClick={() => void handleToggleDaily()}
              disabled={!canManage || saving || !dailyLoaded}
              title={canManage ? '切換每日自動抓取' : '只有管理層可以切換每日自動抓取'}
            >
              {saving ? (
                <Loader2 size={13} className="animate-spin" />
              ) : daily?.enabled ? (
                <Pause size={13} />
              ) : (
                <Play size={13} />
              )}
              每日自動抓取
            </Button>

            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-3 text-[12px]"
              onClick={() => void handleRegate()}
              disabled={!canWrite || gating}
              title={canWrite ? '為尚未判讀的內容補跑品質關卡' : '需要文案／市場推廣／管理層等角色'}
            >
              {gating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              立即判讀
              {ungatedCount > 0 ? (
                <span className="tabular-nums text-amber-700">{ungatedCount}</span>
              ) : null}
            </Button>

            <Button
              size="sm"
              className="h-8 gap-1.5 bg-teal-600 px-3 text-[12px] text-white hover:bg-teal-700"
              onClick={() => void handleScan()}
              disabled={!canWrite || scanningAll}
              title={canWrite ? '立即為所有啟用中的目標更新內容並判讀' : '需要文案／市場推廣／管理層等角色'}
            >
              {scanningAll ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              {scanningAll ? '抓取中…' : '立即抓取'}
            </Button>
          </div>

          <div className="max-w-[360px] text-right text-[12px] text-muted-foreground">
            <div className="inline-flex items-center gap-1.5">
              <Radar size={13} className="text-teal-600" />
              {!runsLoaded
                ? '上次抓取載入中'
                : isStaleRunning(fetchRun)
                  ? '上次抓取未完成'
                  : `上次抓取 ${formatRelative(fetchRun?.started_at ?? null)}`}
            </div>
            {lastRun && (
              <div
                className={cn(
                  'mt-1 text-[11.5px]',
                  lastRun.status === 'error'
                    ? 'text-rose-600'
                    : lastRun.status === 'partial'
                      ? 'text-amber-700'
                      : 'text-muted-foreground',
                )}
              >
                {lastRun.meta?.skipped === 'auto_daily_off'
                  ? '本輪跳過（每日自動抓取已關閉）'
                  : `${runStatusLabel(lastRun)}${
                      typeof lastRun.meta?.outcome === 'string' && lastRun.meta.outcome
                        ? `：${lastRun.meta.outcome}`
                        : ''
                    }`}
              </div>
            )}
          </div>
        </div>
      </div>

      {legacyNote && (
        <div className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-sky-800">
          <ShieldNote />
          <div className="flex-1">{legacyNote}</div>
          <button type="button" className="shrink-0 underline" onClick={() => setLegacyNote('')}>
            知道了
          </button>
        </div>
      )}

      {demoMode && (
        <div className="flex items-start gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-[12px] leading-relaxed text-indigo-800">
          <FlaskConical size={15} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">示範模式：用內建樣本資料</div>
            <div>
              按「立即抓取」會即時產生卡片，方便先看效果；內容不是真實數據，也不花 API 費用。
              設定供應商金鑰並把 <code className="rounded bg-white/70 px-1">HOTSPOT_PROVIDER</code> 改為{' '}
              <code className="rounded bg-white/70 px-1">free</code> 或{' '}
              <code className="rounded bg-white/70 px-1">apify</code> 後，會自動切換為真實抓取。
            </div>
          </div>
        </div>
      )}

      {otherError && (
        <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div>{otherError}</div>
          <button type="button" className="ml-auto shrink-0 underline" onClick={() => void refresh()}>
            重試
          </button>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
          {warningGroups.map(([code, count]) => (
            <div key={code}>
              {describeWarning(code)}
              {count > 1 ? `（${count} 個目標）` : ''}
            </div>
          ))}
        </div>
      )}

      {showSources && (
        <HotspotSourceStatus
          runs={runs}
          ungatedCount={ungatedCount}
          loading={loading}
          gating={gating}
          onRefresh={() => void refresh()}
          onRegate={() => void handleRegate()}
        />
      )}

      <HotspotFilterBar
        filters={filters}
        counts={counts}
        boards={boards}
        onChange={updateFilters}
        onShowSources={() => setShowSources((value) => !value)}
      />

      {/* 內容 */}
      {(loading && items.length === 0) || (!loading && items.length === 0 && !targetsLoaded) ? (
        <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => (
            <div
              key={index}
              className="h-[240px] animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card"
            />
          ))}
        </div>
      ) : targets.length === 0 && items.length === 0 ? (
        <HotspotEmptyState
          title="先新增一個監測目標"
          description="例如一個對標帳號（Sephora HK）、一個話題（youtube:#護膚）或一個 Facebook 專頁。加好後按「立即抓取」，判讀會自動跑。"
          action={
            <Button
              size="sm"
              className="bg-teal-600 text-white hover:bg-teal-700"
              onClick={() => setTargetsOpen(true)}
            >
              <Target size={13} />
              新增監測目標
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <HotspotEmptyState
          title={
            filters.view === 'today'
              ? '今日暫時沒有可開稿選題'
              : filters.view === 'ungated'
                ? '沒有未判讀的內容'
                : filters.view === 'library'
                  ? '收藏庫是空的'
                  : '這個條件下沒有內容'
          }
          description={
            filters.view === 'today'
              ? gateOutage
                ? `判讀模型暫時不可用（供應商 503／逾時），${ungatedCount} 則內容留在「未判讀」。稍後會自動重試，也可按「立即判讀」。`
                : ungatedCount > 0
                  ? `有 ${ungatedCount} 則已抓回來但未判讀。按「立即判讀」補跑品質關卡。`
                  : '可能本輪掃描未查完整，或今日確實沒有合格選題。按「來源狀態」看每個平台的覆蓋。'
              : filters.view === 'ungated'
                ? '所有已抓回的內容都跑過判讀。有新的抓取結果時會再出現。'
                : filters.view === 'library'
                  ? '在卡片上按「收藏」就會出現在這裡。'
                  : '試試放寬領域、平台或時間窗。'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {filters.view === 'today' && ungatedCount > 0 && (
                <Button
                  size="sm"
                  className="bg-teal-600 text-white hover:bg-teal-700"
                  onClick={() => void handleRegate()}
                  disabled={!canWrite || gating}
                >
                  {gating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                  立即判讀
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setShowSources(true)}>
                看來源狀態
              </Button>
              <Button size="sm" variant="ghost" onClick={() => updateFilters({ ...DEFAULT_FILTERS })}>
                重設篩選
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
            <span>
              已載入 {items.length}
              {counts && filters.board === 'all' ? ` / ${counts[filters.view] ?? 0}` : ''} 則
              {filters.board !== 'all' ? '（同一則內容只顯示一次）' : ''}
              {counts && counts.today > 0 ? `（今日可開稿 ${counts.today}）` : ''}
            </span>
            <button type="button" className="underline" onClick={() => void refresh()} disabled={loading}>
              重新整理
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {items.map((item) => (
              <HotspotCard
                key={item.id}
                item={item}
                boards={boards}
                velocity={velocities[item.id] ?? null}
                canWrite={canWrite}
                busy={saving}
                onFavorite={(itemId, status) => void handleFavorite(itemId, status)}
                onUnfavorite={(itemId) => void handleUnfavorite(itemId)}
                onEditNote={openNote}
                onReview={(itemId, verdict) => void handleReview(itemId, verdict)}
              />
            ))}
          </div>
          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center py-3 text-[12px] text-muted-foreground">
              {loadingMore ? '載入更多…' : '繼續捲動以載入'}
            </div>
          )}
        </>
      )}

      <HotspotTargetsPanel
        open={targetsOpen}
        onClose={() => setTargetsOpen(false)}
        targets={targets}
        boards={boards}
        canManage={canManage}
        saving={saving}
        onCreate={actions.createTarget}
        onUpdate={actions.updateTarget}
        onDelete={actions.deleteTarget}
        onTest={actions.testTarget}
      />

      <HotspotBoardDialog
        open={boardOpen}
        onClose={() => setBoardOpen(false)}
        boards={boards}
        saving={saving}
        canManage={canManage}
        onSave={actions.saveBoard}
      />

      <Dialog open={Boolean(noteItem)} onOpenChange={(next) => (!next ? setNoteItem(null) : undefined)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>備註</DialogTitle>
            <DialogDescription>
              記下這則內容值得參考的地方（例：開頭 3 秒 hook、字幕節奏、可延伸的角度）。最多 500 字。
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            maxLength={500}
            placeholder="例：前 3 秒用對比畫面抓注意力，中段切成 3 個賣點"
            className="min-h-[96px] bg-white text-[13px]"
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNoteItem(null)} disabled={saving}>
              取消
            </Button>
            <Button
              className="bg-teal-600 text-white hover:bg-teal-700"
              onClick={() => void saveNote()}
              disabled={saving || !canWrite}
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : null}
              儲存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** 舊偏好提示用的小圖示（避免為了一個 icon 再引入元件） */
function ShieldNote() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}
