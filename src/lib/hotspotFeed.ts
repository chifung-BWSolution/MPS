/**
 * 熱點雷達 v2 · 列表查詢契約
 *
 * 首頁預設「今日可開稿」。列表第一頁由 Postgres view `hotspot_feed` 排序後只回 30 筆。
 *
 * 兩套排序並存：
 *   - 編輯台排序（預設）：可開稿 → 待補 → 排除，同層按原始發布時間新到舊
 *   - 熱榜排序（進階）：v1 的綜合／熱度／相對熱度／最新／廣告天數，只在
 *     使用者明確選了排序或平台時使用，避免預設視圖回到「按讚數排」的舊體驗
 *
 * 純函式：不碰 supabase、React、瀏覽器。
 */

import {
  HOTSPOT_AD_LONG_RUNNING_DAYS,
  HOTSPOT_RELATIVE_HEAT_MIN,
  HOTSPOT_SORT_KEYS,
  isHotItem,
  relativeHeatLayer,
  toFiniteNumber,
  toNullableNumber,
  type HotspotSortableItem,
} from './hotspotRadar.ts';
import {
  HOTSPOT_TODAY_HOURS,
  boardCategoryPath,
  effectiveVerdict,
  inEditorialToday,
  type EditorialSortable,
} from './hotspotEditorial.ts';
import type {
  HotspotKind,
  HotspotPlatform,
  HotspotSortKey,
  HotspotVerdict,
} from '../types/hotspotRadar.ts';

export const HOTSPOT_PAGE_SIZE = 30;

/**
 * 視圖分頁：
 *   today          今日可開稿（判讀或發布在 24 小時內）
 *   recent         近期可寫（7 日內可開稿）
 *   needs_evidence 待補（已判讀但缺材料）
 *   ungated        未判讀（尚未跑品質關卡）
 *   excluded       排除（用來核對錯殺）
 *   library        收藏
 */
export type HotspotViewTab =
  | 'today'
  | 'recent'
  | 'needs_evidence'
  | 'ungated'
  | 'excluded'
  | 'library';

export interface HotspotFilters {
  view: HotspotViewTab;
  /** 領域：'all' 或頂層榜單 slug（子榜單會一併包含） */
  board: string;
  platform: 'all' | HotspotPlatform;
  /** 熱榜時間窗（days=1 即 24 小時）；編輯台視圖以此為「近期」上限 */
  days: 1 | 7 | 30 | 90;
  media: 'all' | 'reel' | 'video' | 'image' | 'carousel' | 'ad';
  onlyHot: boolean;
  onlyUnfavorited: boolean;
  /** 只在熱榜模式生效；編輯台視圖固定按出卡順序 */
  sort: HotspotSortKey;
}

export type HotspotFeedCounts = Record<HotspotViewTab, number>;

export const DEFAULT_FILTERS: HotspotFilters = {
  view: 'today',
  board: 'all',
  platform: 'all',
  days: 1,
  media: 'all',
  onlyHot: false,
  onlyUnfavorited: false,
  sort: 'composite',
};

export const HOTSPOT_VIEW_TABS: readonly { id: HotspotViewTab; label: string }[] = [
  { id: 'today', label: '今日可開稿' },
  { id: 'recent', label: '近期可寫' },
  { id: 'needs_evidence', label: '待補' },
  { id: 'ungated', label: '待篩選' },
  { id: 'excluded', label: '排除' },
  { id: 'library', label: '收藏' },
];

const VIEWS: readonly HotspotViewTab[] = [
  'today',
  'recent',
  'needs_evidence',
  'ungated',
  'excluded',
  'library',
];
const PLATFORMS: readonly HotspotFilters['platform'][] = [
  'all',
  'instagram',
  'facebook',
  'threads',
  'youtube',
];
const DAY_CHOICES: readonly HotspotFilters['days'][] = [1, 7, 30, 90];
const MEDIAS: readonly HotspotFilters['media'][] = ['all', 'reel', 'video', 'image', 'carousel', 'ad'];

function normalizeBoardSlug(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text || text === 'all' || text === 'root') return 'all';
  return /^[a-z0-9-]{2,60}$/.test(text) ? text : 'all';
}

/**
 * 正規化篩選。
 * 非法值一律回到「今日可開稿」，不要讓一個壞掉的 localStorage 把首頁變成空白。
 */
export function sanitizeHotspotFilters(
  input: Partial<HotspotFilters> | null | undefined,
): HotspotFilters {
  const view = VIEWS.includes(input?.view as HotspotViewTab)
    ? (input?.view as HotspotViewTab)
    : DEFAULT_FILTERS.view;
  const board = normalizeBoardSlug(input?.board);
  const platform = PLATFORMS.includes(input?.platform as HotspotFilters['platform'])
    ? (input?.platform as HotspotFilters['platform'])
    : 'all';
  const days = DAY_CHOICES.includes(input?.days as HotspotFilters['days'])
    ? (input?.days as HotspotFilters['days'])
    : DEFAULT_FILTERS.days;
  const media = MEDIAS.includes(input?.media as HotspotFilters['media'])
    ? (input?.media as HotspotFilters['media'])
    : 'all';
  const sort = HOTSPOT_SORT_KEYS.includes(input?.sort as HotspotSortKey)
    ? (input?.sort as HotspotSortKey)
    : DEFAULT_FILTERS.sort;
  const onlyHot = platform === 'instagram' ? false : input?.onlyHot === true;
  let resolvedSort = sort;
  if (platform === 'instagram' && (resolvedSort === 'engagement' || resolvedSort === 'relative' || resolvedSort === 'composite')) {
    resolvedSort = 'newest';
  }
  if (platform === 'facebook' && resolvedSort === 'composite') resolvedSort = 'ad_days';
  return {
    view,
    board,
    platform,
    days,
    media,
    onlyHot,
    onlyUnfavorited: input?.onlyUnfavorited === true,
    sort: resolvedSort,
  };
}

/** 這個視圖是否用熱榜排序（只有明確選了非綜合排序，或選了特定平台才用） */
export function isRankView(filters: HotspotFilters): boolean {
  if (filters.sort !== 'composite') return true;
  return filters.platform !== 'all';
}

export interface HotspotFeedOrder {
  column:
    | 'heat_layer'
    | 'ad_rank'
    | 'rank_metric'
    | 'relative_heat'
    | 'relative_tie'
    | 'engagement'
    | 'posted_at'
    | 'first_posted_at'
    | 'gate_at'
    | 'first_seen_at'
    | 'favorite_updated_at'
    | 'ad_active_days'
    | 'velocity'
    | 'verdict_layer'
    | 'id';
  ascending: boolean;
  /** false = NULLS LAST。可為 NULL 的降序欄位一定要設，否則 Postgres 預設 NULLS FIRST。 */
  nullsFirst?: false;
}

/**
 * 與 view 的 ORDER BY 同一組欄位。
 * 編輯台視圖：出卡結論分層 → 原始發布時間新到舊。
 */
export function hotspotFeedOrder(filters: HotspotFilters): readonly HotspotFeedOrder[] {
  const id: HotspotFeedOrder = { column: 'id', ascending: true };
  const posted: HotspotFeedOrder = { column: 'posted_at', ascending: false, nullsFirst: false };
  const firstPosted: HotspotFeedOrder = {
    column: 'first_posted_at',
    ascending: false,
    nullsFirst: false,
  };
  const engagement: HotspotFeedOrder = { column: 'engagement', ascending: false };

  if (filters.view === 'library') {
    return [
      { column: 'favorite_updated_at', ascending: false, nullsFirst: false },
      id,
    ];
  }

  if (filters.view === 'ungated') {
    return [{ column: 'first_seen_at', ascending: false, nullsFirst: false }, id];
  }

  if (!isRankView(filters)) {
    return [firstPosted, posted, id];
  }

  const sort = filters.sort;
  if (filters.days === 1 && (sort === 'composite' || sort === 'engagement')) {
    return [
      { column: 'velocity', ascending: false, nullsFirst: false },
      engagement,
      id,
    ];
  }
  if (filters.days === 7 && (sort === 'composite' || sort === 'engagement')) {
    return [engagement, posted, id];
  }
  switch (sort) {
    case 'engagement':
      return [engagement, posted, id];
    case 'relative':
      return [
        { column: 'relative_heat', ascending: false, nullsFirst: false },
        { column: 'relative_tie', ascending: false },
        id,
      ];
    case 'newest':
      return [posted, engagement, id];
    case 'ad_days':
      return [
        { column: 'ad_active_days', ascending: false, nullsFirst: false },
        engagement,
        id,
      ];
    default:
      return [
        { column: 'heat_layer', ascending: true },
        { column: 'ad_rank', ascending: true },
        { column: 'rank_metric', ascending: false },
        posted,
        id,
      ];
  }
}

/**
 * PostgREST `or` 參數本體（呼叫端會再包一層括號）。
 * 時間窗一律保留時間欄位 IS NULL（沒有時間的內容不因時間窗消失）。
 */
export function feedOrFilter(
  filters: Pick<HotspotFilters, 'view' | 'days' | 'onlyHot'>,
  now = Date.now(),
): string | null {
  let window: string | null = null;
  if (filters.view === 'today') {
    const cutoff = new Date(now - HOTSPOT_TODAY_HOURS * 3_600_000).toISOString();
    window = `gate_at.gte."${cutoff}",first_posted_at.gte."${cutoff}",posted_at.gte."${cutoff}"`;
  } else if (filters.view === 'recent' || filters.view === 'library') {
    const cutoff = new Date(now - Math.max(7, filters.days) * 86_400_000).toISOString();
    window = `first_posted_at.is.null,first_posted_at.gte."${cutoff}"`;
  }

  if (!filters.onlyHot) return window;

  // 爆款條件與時間窗是兩個獨立條件，必須 AND（不能把 hot 塞進同一個 or）
  const hot =
    `and(source_kind.eq.ad_keyword,ad_active_days.gte.${HOTSPOT_AD_LONG_RUNNING_DAYS}),` +
    `and(source_kind.neq.ad_keyword,platform.neq.instagram,relative_heat.gte.${HOTSPOT_RELATIVE_HEAT_MIN})`;
  return window ? `and(or(${window}),or(${hot}))` : `or(${hot})`;
}

/** 視圖對應的 effective_verdict；null＝不按結論篩 */
export function viewVerdict(view: HotspotViewTab): HotspotVerdict | null {
  if (view === 'today' || view === 'recent') return 'publishable';
  if (view === 'needs_evidence') return 'needs_evidence';
  if (view === 'excluded') return 'excluded';
  return null;
}

export interface HotspotFeedVisibleItem {
  source_kind: HotspotKind;
  platform: HotspotPlatform;
  media_type: string;
  posted_at: string | null;
  first_posted_at?: string | null;
  gate_at?: string | null;
  gate_version?: string | null;
  verdict?: HotspotVerdict | null;
  reviewed_verdict?: HotspotVerdict | null;
  board_slug?: string | null;
  relative_heat?: number | null;
  ad_active_days?: number | null;
  favorite: unknown | null;
}

/**
 * 與 feedOrFilter / 欄位篩選同一套條件，給收藏或更正判斷後的本地列做增刪。
 * 不做 board 篩選（呼叫端已按 board 查詢；本地改動不涉及 board）。
 */
export function feedItemVisible(
  item: HotspotFeedVisibleItem,
  filters: HotspotFilters,
  now = Date.now(),
): boolean {
  if (filters.view === 'library') {
    if (!item.favorite) return false;
  } else if (filters.view === 'ungated') {
    if (item.gate_version) return false;
  } else if (filters.view === 'needs_evidence') {
    // 未判讀項目的預設 verdict 也是 needs_evidence；沒有 gate_version 就不算「待補」
    if (!item.gate_version) return false;
    if (effectiveVerdict(item) !== 'needs_evidence') return false;
  } else {
    const verdict = viewVerdict(filters.view);
    if (verdict && effectiveVerdict(item) !== verdict) return false;
  }

  if (filters.view !== 'library' && filters.onlyUnfavorited && item.favorite) return false;
  if (filters.platform !== 'all' && item.platform !== filters.platform) return false;
  if (filters.media !== 'all' && item.media_type !== filters.media) return false;
  if (filters.onlyHot && !isHotItem(item)) return false;

  if (filters.view === 'today') {
    return inEditorialToday(item, new Date(now));
  }

  if (filters.view === 'recent' || filters.view === 'library') {
    const cutoff = now - Math.max(7, filters.days) * 86_400_000;
    const posted = item.first_posted_at || item.posted_at;
    if (posted) {
      const time = Date.parse(posted);
      if (Number.isFinite(time) && time < cutoff) return false;
    }
  }
  return true;
}

function postedKey(value: string | null | undefined): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

/**
 * 升序比較用的排序鍵，對應 view 欄位：
 *   降序欄位取負值；NULL 在降序時用 +Infinity（排最後）。
 */
function velocityKey(engagement: number, postedAt: string | null | undefined, now = Date.now()): number {
  const posted = postedKey(postedAt);
  if (!Number.isFinite(posted)) return Number.NEGATIVE_INFINITY;
  const hours = Math.max(1, (now - posted) / 3_600_000);
  return engagement / hours;
}

export type HotspotFeedSortable = HotspotSortableItem &
  EditorialSortable & {
    first_seen_at?: string | null;
  };

function editorialTuple(
  item: HotspotFeedSortable & { first_posted_at?: string | null },
): ReadonlyArray<number | string> {
  const verdict = effectiveVerdict(item);
  const layer = verdict === 'publishable' ? 0 : verdict === 'needs_evidence' ? 1 : 2;
  const posted = postedKey(item.first_posted_at || item.posted_at);
  return [layer, -posted, String(item.id ?? '')];
}

export function feedSortTuple(
  item: HotspotFeedSortable,
  filters: HotspotFilters,
  now = Date.now(),
): ReadonlyArray<number | string> {
  if (filters.view === 'ungated') {
    return [-postedKey(item.first_seen_at), String(item.id ?? '')];
  }
  if (!isRankView(filters) && filters.view !== 'library') return editorialTuple(item);

  const sort = filters.sort;
  const posted = postedKey(item.posted_at);
  const firstPosted = postedKey(item.first_posted_at || item.posted_at);
  const engagement = toFiniteNumber(item.engagement);
  const id = String(item.id ?? '');

  if (filters.view === 'library') return [-firstPosted, id];

  if (filters.days === 1 && (sort === 'composite' || sort === 'engagement')) {
    return [-velocityKey(engagement, item.posted_at, now), -engagement, id];
  }
  if (filters.days === 7 && (sort === 'composite' || sort === 'engagement')) {
    return [-engagement, -posted, id];
  }

  switch (sort) {
    case 'engagement':
      return [-engagement, -posted, id];
    case 'relative': {
      const heat = toNullableNumber(item.relative_heat);
      const heatKey = heat === null ? Number.POSITIVE_INFINITY : -heat;
      const tie = heat === null ? 0 : engagement;
      return [heatKey, -tie, id];
    }
    case 'newest':
      return [-posted, -engagement, id];
    case 'ad_days': {
      const days = toNullableNumber(item.ad_active_days);
      const daysKey = days === null ? Number.POSITIVE_INFINITY : -days;
      return [daysKey, -engagement, id];
    }
    default: {
      const layer = relativeHeatLayer(item.relative_heat);
      const ad = item.source_kind === 'ad_keyword' ? 1 : 0;
      const metric = ad === 1 ? toFiniteNumber(item.ad_active_days) : engagement;
      return [layer, ad, -metric, -posted, id];
    }
  }
}

function compareFeedTuples(left: ReadonlyArray<number | string>, right: ReadonlyArray<number | string>): number {
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === b) continue;
    if (typeof a === 'string' || typeof b === 'string') {
      const diff = String(a).localeCompare(String(b));
      if (diff !== 0) return diff;
      continue;
    }
    return a < b ? -1 : 1;
  }
  return 0;
}

export function sortByFeedRank<T extends HotspotFeedSortable>(
  items: readonly T[],
  filters: HotspotFilters,
  now = Date.now(),
): T[] {
  return [...items].sort((a, b) =>
    compareFeedTuples(feedSortTuple(a, filters, now), feedSortTuple(b, filters, now)),
  );
}

/** 領域選單：頂層與子榜單都可直接選（子榜單顯示完整分類路徑） */
export function boardDomainOptions(
  boards: readonly { slug: string; name: string; parent_slug: string | null; active?: boolean }[],
): { slug: string; label: string }[] {
  const active = boards.filter((board) => board.active !== false);
  return [
    { slug: 'all', label: '全部領域' },
    ...active.map((board) => ({
      slug: board.slug,
      label: boardCategoryPath(active, board.slug).join(' › ') || board.name,
    })),
  ];
}

/** 某個領域連同子榜單的 slug 清單（用於 board 篩選） */
export function boardSlugsForDomain(
  boards: readonly { slug: string; parent_slug: string | null }[],
  domain: string,
): string[] {
  if (domain === 'all') return [];
  const result = new Set<string>([domain]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const board of boards) {
      if (board.parent_slug && result.has(board.parent_slug) && !result.has(board.slug)) {
        result.add(board.slug);
        changed = true;
      }
    }
  }
  return [...result];
}
