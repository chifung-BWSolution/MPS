/**
 * 熱點雷達 v2 · 前端資料 hook
 *
 * 首頁的關鍵路徑是 `hotspot_feed` 第一頁（30 筆，排序在資料庫完成）。
 * 榜單、設定、抓取紀錄並行載入，不擋住卡片。
 *
 * 資料表或 view 未建立（42P01／PGRST205）時 `missingSchema = true`。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentApiError,
  isContentSchemaMissing,
} from '@/lib/contentApi';
import {
  boardSlugsForDomain,
  feedItemVisible,
  feedOrFilter,
  hotspotFeedOrder,
  HOTSPOT_PAGE_SIZE,
  sanitizeHotspotFilters,
  viewVerdict,
  type HotspotFeedCounts,
  type HotspotFilters,
  type HotspotViewTab,
} from '@/lib/hotspotFeed';
import { asHotspotPlatform, toFiniteNumber } from '@/lib/hotspotRadar';
import { observationVelocity, type VelocityResult } from '@/lib/hotspotEditorial';
import { shouldTranslateCaption } from '@/lib/hotspotTranslate';
import type {
  HotspotBoardInput,
  HotspotBoardRow,
  HotspotDailyStatus,
  HotspotFavoriteRow,
  HotspotFavoriteStatus,
  HotspotFeedItem,
  HotspotGateEvidence,
  HotspotGateOutlineSection,
  HotspotGatePoint,
  HotspotItemRow,
  HotspotKind,
  HotspotPlatformCoverage,
  HotspotRunRow,
  HotspotSettings,
  HotspotSettingsResponse,
  HotspotTargetInput,
  HotspotTargetResponse,
  HotspotTargetRow,
  HotspotUsage,
  HotspotVerdict,
} from '@/types/hotspotRadar';

export const ITEM_COLUMNS =
  'id,platform,source_kind,target_id,external_id,url,media_type,caption,caption_translated,thumbnail_url,author_handle,author_name,author_followers,posted_at,likes,comments,plays,engagement,account_median_engagement,relative_heat,sample_size,low_sample,ad_started_at,ad_active_days,ad_status,first_seen_at,last_seen_at,captured_at,raw,board_id,board_slug,verdict,reviewed_verdict,effective_verdict,verdict_reason,review_note,reviewed_by,reviewed_at,subject,reader_question,draft_title,verified_points,outline,open_questions,evidence,gate_version,gate_at,gate_caption_hash,content_fingerprint,origin_item_id,repost_count,first_posted_at,backfilled';
const FEED_COLUMNS =
  `${ITEM_COLUMNS},favorite_id,favorite_status,favorite_note,favorite_created_by,favorite_created_at,favorite_updated_at`;
export const TARGET_COLUMNS =
  'id,kind,platform,value,value_normalized,label,brand_id,active,notes,last_fetched_at,last_error,last_error_kind,failure_count,next_retry_at,board_id,created_by,created_at,updated_at';
export const RUN_COLUMNS =
  'id,trigger,status,targets_fetched,targets_attempted,targets_failed,uncovered_targets,items_new,items_upserted,api_calls,cost_usd,error_message,coverage,failure_summary,meta,started_at,finished_at';
export const BOARD_COLUMNS =
  'id,slug,name,parent_slug,domain,reader_question,search_terms,seed_sources,facts_to_verify,positive_samples,negative_samples,active,sort_order,created_at,updated_at';

const VIEW_TABS: readonly HotspotViewTab[] = [
  'today',
  'recent',
  'needs_evidence',
  'ungated',
  'excluded',
  'library',
];

interface FeedFilterBuilder {
  eq(column: string, value: string): FeedFilterBuilder;
  is(column: string, value: null): FeedFilterBuilder;
  not(column: string, operator: 'is', value: null): FeedFilterBuilder;
  in(column: string, values: string[]): FeedFilterBuilder;
  or(filters: string): FeedFilterBuilder;
  order(column: string, options: { ascending?: boolean; nullsFirst?: boolean }): FeedFilterBuilder;
  range(from: number, to: number): FeedFilterBuilder;
  then<TResult1 = { data: unknown[] | null; error: { code?: string; message?: string } | null; count: number | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown[] | null; error: { code?: string; message?: string } | null; count: number | null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2>;
}

/**
 * 選了領域就用榜單視圖（每個榜一列、以該榜的判讀為準）；
 * 「全部領域」用主視圖（一則內容一列，主榜判讀）。
 */
function feedView(filters: HotspotFilters) {
  if (filters.view === 'today') return filters.board === 'all' ? 'hotspot_daily_feed' : 'hotspot_daily_board_feed';
  return filters.board === 'all' ? 'hotspot_feed' : 'hotspot_board_feed';
}

function applyFeedFilters(
  query: FeedFilterBuilder,
  filters: HotspotFilters,
  now: number,
  boards: readonly HotspotBoardRow[],
): FeedFilterBuilder {  let next = query;
  if (filters.view === 'library') {
    next = next.not('favorite_id', 'is', null);
  } else if (filters.view === 'ungated') {
    next = next.is('gate_version', null);
  } else if (filters.view === 'needs_evidence') {
    // 未判讀項目的 verdict 預設是 needs_evidence；「待補」只算真正跑過判讀的
    next = next.not('gate_version', 'is', null).eq('effective_verdict', 'needs_evidence');
  } else {
    const verdict = viewVerdict(filters.view);
    if (verdict) next = next.eq('effective_verdict', verdict);
  }

  if (filters.view !== 'library' && filters.onlyUnfavorited) {
    next = next.is('favorite_id', null);
  }
  if (filters.platform !== 'all') next = next.eq('platform', filters.platform);
  if (filters.media !== 'all') next = next.eq('media_type', filters.media);

  if (filters.board !== 'all') {
    const slugs = boardSlugsForDomain(boards, filters.board);
    // 榜單未載入時不要用空清單過濾（PostgREST 的 in.() 空值會變成永遠false）
    if (slugs.length > 0) next = next.in('board_slug', slugs);
  }

  const window = feedOrFilter(filters, now);
  if (window) next = next.or(window);
  return next;
}

function orderedFeed(
  filters: HotspotFilters,
  now: number,
  boards: readonly HotspotBoardRow[],
): FeedFilterBuilder {
  let query = applyFeedFilters(
    supabase.from(feedView(filters)).select(filters.view === 'today' ? FEED_COLUMNS + ',rising_evidence' : FEED_COLUMNS) as unknown as FeedFilterBuilder,
    filters,
    now,
    boards,
  );
  for (const order of hotspotFeedOrder(filters)) {
    query = query.order(order.column, {
      ascending: order.ascending,
      ...(order.nullsFirst === false ? { nullsFirst: false } : {}),
    });
  }
  return query;
}

async function fetchFeedPage(
  filters: HotspotFilters,
  boards: readonly HotspotBoardRow[],
  offset: number,
  now: number,
): Promise<{ items: HotspotFeedItem[]; rawCount: number }> {
  const { data, error } = await orderedFeed(filters, now, boards).range(offset, offset + HOTSPOT_PAGE_SIZE - 1);
  if (error) throw error;
  const rows = (data ?? []) as Record<string, unknown>[];
  // 榜單視圖是「每個榜一列」：父領域會同時含子榜單，同一則內容可能出現兩次。
  // 列表每個 item id 只留第一張（排序已由 SQL 決定），分頁仍按原始列數前進。
  const seen = new Set<string>();
  const items: HotspotFeedItem[] = [];
  for (const row of rows) {
    const item = mapFeedRow(row);
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return { items, rawCount: rows.length };
}

async function fetchFeedCounts(
  filters: HotspotFilters,
  boards: readonly HotspotBoardRow[],
  now: number,
): Promise<HotspotFeedCounts> {
  const entries = await Promise.all(
    VIEW_TABS.map(async (view) => {
      const query = applyFeedFilters(
        supabase.from(feedView({ ...filters, view })).select('id', { count: 'exact', head: true }) as unknown as FeedFilterBuilder,
        { ...filters, view },
        now,
        boards,
      );
      const { count, error } = await query;
      if (error) throw error;
      return [view, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries) as HotspotFeedCounts;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function arrayOfObjects<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function arrayOfStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function asVerdict(value: unknown): HotspotVerdict | null {
  return value === 'publishable' || value === 'needs_evidence' || value === 'excluded'
    ? value
    : null;
}

function mapItem(row: Record<string, unknown>): HotspotItemRow {
  const verdict = asVerdict(row.verdict) ?? 'needs_evidence';
  const reviewed = asVerdict(row.reviewed_verdict);
  return {
    id: String(row.id),
    platform: asHotspotPlatform(row.platform),
    source_kind: (row.source_kind === 'hashtag' || row.source_kind === 'ad_keyword'
      ? row.source_kind
      : 'account') as HotspotKind,
    target_id: row.target_id == null ? null : String(row.target_id),
    external_id: String(row.external_id ?? ''),
    url: String(row.url ?? ''),
    media_type: (row.media_type ?? 'unknown') as HotspotItemRow['media_type'],
    caption: row.caption == null ? null : String(row.caption),
    caption_translated: row.caption_translated == null ? null : String(row.caption_translated),
    thumbnail_url: row.thumbnail_url == null ? null : String(row.thumbnail_url),
    author_handle: row.author_handle == null ? null : String(row.author_handle),
    author_name: row.author_name == null ? null : String(row.author_name),
    author_followers: toNullableNumber(row.author_followers),
    posted_at: row.posted_at == null ? null : String(row.posted_at),
    likes: toFiniteNumber(row.likes),
    comments: toFiniteNumber(row.comments),
    plays: toNullableNumber(row.plays),
    engagement: toFiniteNumber(row.engagement),
    account_median_engagement: toNullableNumber(row.account_median_engagement),
    relative_heat: toNullableNumber(row.relative_heat),
    sample_size: toFiniteNumber(row.sample_size),
    low_sample: row.low_sample === true,
    ad_started_at: row.ad_started_at == null ? null : String(row.ad_started_at),
    ad_active_days: toNullableNumber(row.ad_active_days),
    ad_status: row.ad_status == null ? null : String(row.ad_status),
    first_seen_at: String(row.first_seen_at ?? ''),
    last_seen_at: String(row.last_seen_at ?? ''),
    captured_at: String(row.captured_at ?? ''),
    raw: (row.raw as Record<string, unknown> | null) ?? null,
    board_id: row.board_id == null ? null : String(row.board_id),
    board_slug: row.board_slug == null ? null : String(row.board_slug),
    verdict,
    verdict_reason: row.verdict_reason == null ? null : String(row.verdict_reason),
    reviewed_verdict: reviewed,
    review_note: row.review_note == null ? null : String(row.review_note),
    reviewed_by: row.reviewed_by == null ? null : String(row.reviewed_by),
    reviewed_at: row.reviewed_at == null ? null : String(row.reviewed_at),
    effective_verdict: asVerdict(row.effective_verdict) ?? reviewed ?? verdict,
    subject: row.subject == null ? null : String(row.subject),
    reader_question: row.reader_question == null ? null : String(row.reader_question),
    draft_title: row.draft_title == null ? null : String(row.draft_title),
    verified_points: arrayOfObjects<HotspotGatePoint>(row.verified_points),
    outline: arrayOfObjects<HotspotGateOutlineSection>(row.outline),
    open_questions: arrayOfStrings(row.open_questions),
    evidence: arrayOfObjects<HotspotGateEvidence>(row.evidence),
    gate_version: row.gate_version == null ? null : String(row.gate_version),
    gate_at: row.gate_at == null ? null : String(row.gate_at),
    gate_caption_hash: row.gate_caption_hash == null ? null : String(row.gate_caption_hash),
    content_fingerprint: row.content_fingerprint == null ? null : String(row.content_fingerprint),
    origin_item_id: row.origin_item_id == null ? null : String(row.origin_item_id),
    repost_count: Math.max(1, toFiniteNumber(row.repost_count) || 1),
    first_posted_at: row.first_posted_at == null ? null : String(row.first_posted_at),
    backfilled: row.backfilled === true,
  };
}

function mapFavorite(row: Record<string, unknown>): HotspotFavoriteRow {
  const status = row.status === 'used' || row.status === 'dropped' ? row.status : 'saved';
  return {
    id: String(row.id),
    item_id: String(row.item_id),
    status: status as HotspotFavoriteStatus,
    note: row.note == null ? null : String(row.note),
    created_by: row.created_by == null ? null : String(row.created_by),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mapFeedRow(row: Record<string, unknown>): HotspotFeedItem {
  const item = { ...mapItem(row), rising_evidence: row.rising_evidence as HotspotFeedItem['rising_evidence'] };
  if (row.favorite_id == null) return { ...item, favorite: null };
  return {
    ...item,
    favorite: mapFavorite({
      id: row.favorite_id,
      item_id: item.id,
      status: row.favorite_status,
      note: row.favorite_note,
      created_by: row.favorite_created_by,
      created_at: row.favorite_created_at,
      updated_at: row.favorite_updated_at,
    }),
  };
}

function mapTarget(row: Record<string, unknown>): HotspotTargetRow {
  return {
    id: String(row.id),
    kind: (row.kind === 'hashtag' || row.kind === 'ad_keyword' ? row.kind : 'account') as HotspotKind,
    platform: asHotspotPlatform(row.platform),
    value: String(row.value ?? ''),
    value_normalized: String(row.value_normalized ?? ''),
    label: row.label == null ? null : String(row.label),
    brand_id: row.brand_id == null ? null : String(row.brand_id),
    active: row.active !== false,
    notes: row.notes == null ? null : String(row.notes),
    last_fetched_at: row.last_fetched_at == null ? null : String(row.last_fetched_at),
    last_error: row.last_error == null ? null : String(row.last_error),
    last_error_kind: row.last_error_kind == null ? null : String(row.last_error_kind),
    failure_count: toFiniteNumber(row.failure_count),
    next_retry_at: row.next_retry_at == null ? null : String(row.next_retry_at),
    board_id: row.board_id == null ? null : String(row.board_id),
    created_by: row.created_by == null ? null : String(row.created_by),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mapBoard(row: Record<string, unknown>): HotspotBoardRow {
  return {
    id: String(row.id),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    parent_slug: row.parent_slug == null ? null : String(row.parent_slug),
    domain: String(row.domain ?? ''),
    reader_question: String(row.reader_question ?? ''),
    search_terms: arrayOfStrings(row.search_terms),
    seed_sources: arrayOfStrings(row.seed_sources),
    facts_to_verify: arrayOfStrings(row.facts_to_verify),
    positive_samples: arrayOfStrings(row.positive_samples),
    negative_samples: arrayOfStrings(row.negative_samples),
    active: row.active !== false,
    sort_order: toFiniteNumber(row.sort_order) || 999,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

function mapCoverage(value: unknown): HotspotPlatformCoverage[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const record = row as Record<string, unknown>;
    const platform = asHotspotPlatform(record.platform);
    const state =
      record.state === 'full' || record.state === 'partial' || record.state === 'insufficient'
        ? record.state
        : 'partial';
    return [{
      platform,
      attempted: toFiniteNumber(record.attempted),
      succeeded: toFiniteNumber(record.succeeded),
      failed: toFiniteNumber(record.failed),
      uncovered: toFiniteNumber(record.uncovered),
      state,
      reasons: arrayOfStrings(record.reasons),
    }];
  });
}

function mapRun(row: Record<string, unknown>): HotspotRunRow {
  const status =
    row.status === 'success' || row.status === 'partial' || row.status === 'error'
      ? row.status
      : ('running' as const);
  return {
    id: String(row.id),
    trigger: row.trigger === 'cron' ? 'cron' : 'manual',
    status,
    targets_fetched: toFiniteNumber(row.targets_fetched),
    items_new: toFiniteNumber(row.items_new),
    items_upserted: toFiniteNumber(row.items_upserted),
    api_calls: toFiniteNumber(row.api_calls),
    cost_usd: toFiniteNumber(row.cost_usd),
    error_message: row.error_message == null ? null : String(row.error_message),
    meta: (row.meta as Record<string, unknown> | null) ?? null,
    started_at: String(row.started_at ?? ''),
    finished_at: row.finished_at == null ? null : String(row.finished_at),
    targets_attempted: toFiniteNumber(row.targets_attempted),
    targets_failed: toFiniteNumber(row.targets_failed),
    uncovered_targets: toFiniteNumber(row.uncovered_targets),
    coverage: mapCoverage(row.coverage),
    failure_summary:
      row.failure_summary && typeof row.failure_summary === 'object'
        ? (row.failure_summary as Record<string, number>)
        : null,
  };
}

function mapDaily(value: unknown): HotspotDailyStatus | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  return {
    enabled: row.enabled === true,
    schedule: row.schedule == null ? null : String(row.schedule),
    jobname: row.jobname == null ? null : String(row.jobname),
  };
}

export interface GateSummary {
  configured: boolean;
  attempted: number;
  gated: number;
  publishable: number;
  pending: number;
  reason: string | null;
}

export interface HotspotActions {
  scan: (targetIds?: string[]) => Promise<boolean>;
  scanAll: () => Promise<{ items_new: number; targets_fetched: number } | null>;
  favorite: (itemId: string, status: HotspotFavoriteStatus, note?: string | null) => Promise<void>;
  unfavorite: (itemId: string) => Promise<void>;
  review: (itemId: string, verdict: HotspotVerdict | null, note?: string | null) => Promise<void>;
  regate: (itemIds?: string[], limit?: number) => Promise<GateSummary>;
  saveSettings: (patch: Partial<Pick<HotspotSettings, 'auto_daily' | 'monthly_budget_usd' | 'items_per_target'>>) => Promise<void>;
  setDaily: (enabled: boolean) => Promise<void>;
  createTarget: (input: HotspotTargetInput & { board_slug?: string | null }) => Promise<void>;
  updateTarget: (id: string, patch: Partial<HotspotTargetInput> & { board_slug?: string | null }) => Promise<void>;
  deleteTarget: (id: string) => Promise<void>;
  testTarget: (kind: HotspotKind, value: string) => Promise<{ valid: boolean; preview_count: number; cost_usd: number }>;
  saveBoard: (input: HotspotBoardInput & { slug: string }) => Promise<void>;
}

export function useHotspotRadar(filters: HotspotFilters): {
  items: HotspotFeedItem[];
  counts: HotspotFeedCounts | null;
  boards: HotspotBoardRow[];
  boardsLoaded: boolean;
  targets: HotspotTargetRow[];
  runs: HotspotRunRow[];
  settings: HotspotSettings | null;
  usage: HotspotUsage | null;
  daily: HotspotDailyStatus | null;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  targetsLoaded: boolean;
  runsLoaded: boolean;
  dailyLoaded: boolean;
  error: string | null;
  missingSchema: boolean;
  scanning: boolean;
  scanningAll: boolean;
  gating: boolean;
  saving: boolean;
  warnings: string[];
  lastGate: GateSummary | null;
  /** 兩次可比觀測算出的日內增速（沒有就不顯示） */
  velocities: Record<string, VelocityResult>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  actions: HotspotActions;
} {
  const [rawItems, setRawItems] = useState<HotspotFeedItem[]>([]);
  const [counts, setCounts] = useState<HotspotFeedCounts | null>(null);
  const [boards, setBoards] = useState<HotspotBoardRow[]>([]);
  const [boardsLoaded, setBoardsLoaded] = useState(false);
  const [targets, setTargets] = useState<HotspotTargetRow[]>([]);
  const [runs, setRuns] = useState<HotspotRunRow[]>([]);
  const [settings, setSettings] = useState<HotspotSettings | null>(null);
  const [usage, setUsage] = useState<HotspotUsage | null>(null);
  const [daily, setDailyStatus] = useState<HotspotDailyStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [targetsLoaded, setTargetsLoaded] = useState(false);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [dailyLoaded, setDailyLoaded] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [chromeError, setChromeError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanningAll, setScanningAll] = useState(false);
  const [gating, setGating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [lastGate, setLastGate] = useState<GateSummary | null>(null);
  const [velocities, setVelocities] = useState<Record<string, VelocityResult>>({});

  const safeFilters = useMemo(() => sanitizeHotspotFilters(filters), [filters]);
  const mountedRef = useRef(true);
  const filtersRef = useRef(safeFilters);
  filtersRef.current = safeFilters;
  const boardsRef = useRef<HotspotBoardRow[]>([]);
  boardsRef.current = boards;
  /** 第一頁序號。篩選一變就遞增，在途的翻頁與計數全部作廢。 */
  const feedSeqRef = useRef(0);
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const loadTokenRef = useRef(0);
  /** 同一輪列表（含下拉）共用一個時間窗，避免頁面和計數在邊界上各算一次 now。 */
  const windowRef = useRef(Date.now());
  const targetsSeqRef = useRef(0);
  const runsSeqRef = useRef(0);
  const settingsSeqRef = useRef(0);
  const boardsSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyPage = useCallback(
    (rows: HotspotFeedItem[], offset: number, append: boolean, rawCount = rows.length) => {
      offsetRef.current = offset + rawCount;
      const more = rawCount === HOTSPOT_PAGE_SIZE;
      hasMoreRef.current = more;
      setHasMore(more);
      setRawItems((current) => {
        if (!append) return rows;
        const seen = new Set(current.map((item) => item.id));
        const fresh = rows.filter((item) => !seen.has(item.id));
        return fresh.length === 0 ? current : [...current, ...fresh];
      });
    },
    [],
  );

  /**
   * 日內增速：只顯示「兩次可比觀測」算出來的值。
   * 一次查詢取回當前頁所有內容的觀測，不在卡片上逐張查。
   */
  const loadVelocities = useCallback(async (itemIds: readonly string[], seq: number) => {
    if (itemIds.length === 0) {
      setVelocities({});
      return;
    }
    const { data, error } = await supabase
      .from('hotspot_observations')
      .select('item_id,observed_at,engagement')
      .in('item_id', itemIds as string[])
      .gte('observed_at', new Date(Date.now() - 3 * 86_400_000).toISOString())
      .order('observed_at', { ascending: false })
      .limit(400);
    if (!mountedRef.current || seq !== feedSeqRef.current) return;
    if (error) {
      // 增速是加分項：查不到就不顯示，不要讓整頁出錯
      return;
    }
    const grouped = new Map<string, { observed_at: string; engagement: number }[]>();
    for (const row of (data ?? []) as { item_id: string; observed_at: string; engagement: number }[]) {
      const list = grouped.get(String(row.item_id)) ?? [];
      list.push({ observed_at: String(row.observed_at), engagement: toFiniteNumber(row.engagement) });
      grouped.set(String(row.item_id), list);
    }
    const next: Record<string, VelocityResult> = {};
    for (const [id, observations] of grouped) {
      const velocity = observationVelocity(observations);
      if (velocity) next[id] = velocity;
    }
    setVelocities(next);
  }, []);

  const loadCounts = useCallback((seq: number, active: HotspotFilters, now: number) => {
    void fetchFeedCounts(active, boardsRef.current, now)
      .then((next) => {
        if (!mountedRef.current || seq !== feedSeqRef.current) return;
        setCounts(next);
      })
      .catch((thrown: unknown) => {
        if (!mountedRef.current || seq !== feedSeqRef.current) return;
        if (isContentSchemaMissing(thrown)) return;
        setChromeError(contentErrorMessage(thrown));
      });
  }, []);

  const loadFirstPage = useCallback(async (keepVisible: boolean) => {
    const seq = feedSeqRef.current + 1;
    feedSeqRef.current = seq;
    loadTokenRef.current += 1;
    loadingMoreRef.current = false;
    const previousOffset = offsetRef.current;
    const previousHasMore = hasMoreRef.current;
    offsetRef.current = 0;
    hasMoreRef.current = false;
    setHasMore(false);
    setLoadingMore(false);
    setFeedError(null);
    if (!keepVisible) {
      setRawItems([]);
      setCounts(null);
    }
    setLoading(true);

    const active = filtersRef.current;
    const now = Date.now();
    windowRef.current = now;
    loadCounts(seq, active, now);
    try {
      const page = await fetchFeedPage(active, boardsRef.current, 0, now);
      if (!mountedRef.current || seq !== feedSeqRef.current) return;
      setMissingSchema(false);
      applyPage(page.items, 0, false, page.rawCount);
      void loadVelocities(
        page.items.map((row) => row.id),
        seq,
      );
    } catch (thrown) {
      if (!mountedRef.current || seq !== feedSeqRef.current) return;
      if (isContentSchemaMissing(thrown)) {
        setMissingSchema(true);
        setFeedError(null);
      } else {
        if (keepVisible) {
          offsetRef.current = previousOffset;
          hasMoreRef.current = previousHasMore;
          setHasMore(previousHasMore);
        }
        setFeedError(contentErrorMessage(thrown));
      }
    } finally {
      if (mountedRef.current && seq === feedSeqRef.current) setLoading(false);
    }
  }, [applyPage, loadCounts, loadVelocities]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current) return;
    const seq = feedSeqRef.current;
    const token = loadTokenRef.current + 1;
    loadTokenRef.current = token;
    const offset = offsetRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchFeedPage(filtersRef.current, boardsRef.current, offset, windowRef.current);
      if (!mountedRef.current || seq !== feedSeqRef.current || token !== loadTokenRef.current) return;
      applyPage(page.items, offset, true, page.rawCount);
      void loadVelocities(
        page.items.map((row) => row.id),
        seq,
      );
    } catch (thrown) {
      if (!mountedRef.current || seq !== feedSeqRef.current || token !== loadTokenRef.current) return;
      if (!isContentSchemaMissing(thrown)) setFeedError(contentErrorMessage(thrown));
    } finally {
      if (token === loadTokenRef.current) {
        loadingMoreRef.current = false;
        if (mountedRef.current) setLoadingMore(false);
      }
    }
  }, [applyPage, loadVelocities]);

  const reloadBoards = useCallback(async () => {
    const seq = boardsSeqRef.current + 1;
    boardsSeqRef.current = seq;
    const { data, error } = await supabase
      .from('hotspot_boards')
      .select(BOARD_COLUMNS)
      .order('sort_order', { ascending: true });
    if (!mountedRef.current || seq !== boardsSeqRef.current) return;
    if (error) {
      if (!isContentSchemaMissing(error)) setChromeError(contentErrorMessage(error));
      setBoardsLoaded(true);
      return;
    }
    setBoards(((data ?? []) as Record<string, unknown>[]).map(mapBoard));
    setBoardsLoaded(true);
  }, []);

  const reloadTargets = useCallback(async () => {
    const seq = targetsSeqRef.current + 1;
    targetsSeqRef.current = seq;
    const { data, error } = await supabase
      .from('hotspot_targets')
      .select(TARGET_COLUMNS)
      .order('created_at', { ascending: true });
    if (!mountedRef.current || seq !== targetsSeqRef.current) return;
    if (error) {
      if (!isContentSchemaMissing(error)) setChromeError(contentErrorMessage(error));
      setTargetsLoaded(true);
      return;
    }
    setTargets(((data ?? []) as Record<string, unknown>[]).map(mapTarget));
    setTargetsLoaded(true);
  }, []);

  const reloadRuns = useCallback(async () => {
    const seq = runsSeqRef.current + 1;
    runsSeqRef.current = seq;
    const { data, error } = await supabase
      .from('hotspot_runs')
      .select(RUN_COLUMNS)
      .order('started_at', { ascending: false })
      .limit(30);
    if (!mountedRef.current || seq !== runsSeqRef.current) return;
    if (error) {
      if (!isContentSchemaMissing(error)) setChromeError(contentErrorMessage(error));
      setRunsLoaded(true);
      return;
    }
    setRuns(((data ?? []) as Record<string, unknown>[]).map(mapRun));
    setRunsLoaded(true);
  }, []);

  const reloadSettings = useCallback(async () => {
    const seq = settingsSeqRef.current + 1;
    settingsSeqRef.current = seq;
    try {
      const payload = await invokeContentFunction<HotspotSettingsResponse>('hotspot-radar', {
        action: 'settings',
      });
      if (!mountedRef.current || seq !== settingsSeqRef.current) return;
      setSettings(payload.settings);
      setUsage(payload.usage);
      setDailyStatus(payload.daily ?? null);
      setDailyLoaded(true);
    } catch (thrown) {
      if (!mountedRef.current || seq !== settingsSeqRef.current) return;
      if (isContentSchemaMissing(thrown)) return;
      setChromeError(contentErrorMessage(thrown));
    }
  }, []);

  const loadChrome = useCallback(async () => {
    setChromeError(null);
    await Promise.all([reloadBoards(), reloadTargets(), reloadRuns(), reloadSettings()]);
  }, [reloadBoards, reloadRuns, reloadSettings, reloadTargets]);

  useEffect(() => {
    void loadFirstPage(false);
  }, [safeFilters, loadFirstPage]);

  useEffect(() => {
    void loadChrome();
  }, [loadChrome]);

  // 榜單載入後，若使用者停在某個領域（父榜單），要用「連同子榜單」重查一次，
  // 否則冷啟動時只會查到父榜單自己的內容。
  useEffect(() => {
    if (!boardsLoaded) return;
    if (filtersRef.current.board === 'all') return;
    void loadFirstPage(true);
  }, [boardsLoaded, loadFirstPage]);

  const refresh = useCallback(async () => {
    await Promise.all([loadFirstPage(true), loadChrome()]);
  }, [loadChrome, loadFirstPage]);

  const handleActionError = useCallback((thrown: unknown) => {
    setFeedError(contentErrorMessage(thrown));
  }, []);

  const patchFavorite = useCallback((itemId: string, favorite: HotspotFavoriteRow | null) => {
    const active = filtersRef.current;
    setRawItems((current) =>
      current.flatMap((item) => {
        if (item.id !== itemId) return [item];
        const next = { ...item, favorite };
        return feedItemVisible(next, active, windowRef.current) ? [next] : [];
      }),
    );
    loadCounts(feedSeqRef.current, active, windowRef.current);
  }, [loadCounts]);

  /**
   * 更正判斷後的本地更新。
   * 榜單視圖下 `verdict` 是「這一榜的規則結論」，不可用主列的 effective_verdict 蓋掉，
   * 所以只用 reviewed_verdict 重算：有更正用更正，否則沿用卡片目前的這一榜結論。
   */
  const patchReview = useCallback(
    (
      itemId: string,
      reviewed: HotspotVerdict | null,
      note: string | null,
      reviewedAt: string | null,
    ) => {
      const active = filtersRef.current;
      setRawItems((current) =>
        current.flatMap((item) => {
          if (item.id !== itemId) return [item];
          const next: HotspotFeedItem = {
            ...item,
            reviewed_verdict: reviewed,
            review_note: note,
            reviewed_at: reviewedAt,
            effective_verdict: reviewed ?? item.verdict ?? 'needs_evidence',
          };
          return feedItemVisible(next, active, windowRef.current) ? [next] : [];
        }),
      );
      loadCounts(feedSeqRef.current, active, windowRef.current);
    },
    [loadCounts],
  );

  const scan = useCallback(
    async (targetIds?: string[]): Promise<boolean> => {
      setScanning(true);
      setFeedError(null);
      setWarnings([]);
      try {
        const response = await invokeContentFunction<{
          items_new: number;
          items_upserted: number;
          targets_fetched: number;
          targets_attempted: number;
          targets_failed: number;
          uncovered_targets: number;
          warnings: string[];
          outcome?: { status: string; summary: string } | null;
          gate?: GateSummary | null;
        }>('hotspot-radar', {
          action: 'scan',
          ...(targetIds && targetIds.length > 0 ? { target_ids: targetIds } : {}),
        });
        if (mountedRef.current) {
          setWarnings(response.warnings ?? []);
          if (response.gate) setLastGate(response.gate);
        }
        await Promise.all([loadFirstPage(true), reloadRuns()]);
        return true;
      } catch (thrown) {
        handleActionError(thrown);
        return false;
      } finally {
        if (mountedRef.current) setScanning(false);
      }
    },
    [handleActionError, loadFirstPage, reloadRuns],
  );

  const scanAll = useCallback(async () => {
    setScanningAll(true);
    setFeedError(null);
    setWarnings([]);
    try {
      const response = await invokeContentFunction<{
        items_new: number;
        targets_fetched: number;
        warnings: string[];
        outcome?: { status: string; summary: string } | null;
        gate?: GateSummary | null;
      }>('hotspot-radar', { action: 'scan_all' });
      if (mountedRef.current) {
        setWarnings(response.warnings ?? []);
        if (response.gate) setLastGate(response.gate);
      }
      await Promise.all([loadFirstPage(true), reloadRuns(), reloadTargets()]);
      return response;
    } catch (thrown) {
      handleActionError(thrown);
      return null;
    } finally {
      if (mountedRef.current) setScanningAll(false);
    }
  }, [handleActionError, loadFirstPage, reloadRuns, reloadTargets]);

  const regate = useCallback(
    async (itemIds?: string[], limit?: number): Promise<GateSummary> => {
      setGating(true);
      setFeedError(null);
      try {
        const response = await invokeContentFunction<GateSummary>('hotspot-radar', {
          action: 'regate',
          ...(itemIds && itemIds.length > 0 ? { item_ids: itemIds } : {}),
          ...(limit ? { limit } : {}),
        });
        if (mountedRef.current) setLastGate(response);
        await Promise.all([loadFirstPage(true), reloadRuns()]);
        return response;
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setGating(false);
      }
    },
    [handleActionError, loadFirstPage, reloadRuns],
  );

  const favorite = useCallback(
    async (itemId: string, status: HotspotFavoriteStatus, note?: string | null) => {
      setSaving(true);
      try {
        const response = await invokeContentFunction<{ favorite: Record<string, unknown> }>('hotspot-radar', {
          action: 'favorite',
          item_id: itemId,
          status,
          ...(note === undefined ? {} : { note }),
        });
        if (mountedRef.current) patchFavorite(itemId, mapFavorite(response.favorite));
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, patchFavorite],
  );

  const unfavorite = useCallback(
    async (itemId: string) => {
      setSaving(true);
      try {
        await invokeContentFunction('hotspot-radar', { action: 'unfavorite', item_id: itemId });
        if (mountedRef.current) patchFavorite(itemId, null);
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, patchFavorite],
  );

  const review = useCallback(
    async (itemId: string, verdict: HotspotVerdict | null, note?: string | null) => {
      setSaving(true);
      try {
        const response = await invokeContentFunction<{
          item: { id: string; verdict: string; reviewed_verdict: string | null; review_note: string | null; reviewed_at: string | null; effective_verdict: string };
        }>('hotspot-radar', {
          action: 'review',
          item_id: itemId,
          verdict,
          ...(note === undefined ? {} : { note }),
        });
        if (!mountedRef.current) return;
        const row = response.item;
        patchReview(
          itemId,
          asVerdict(row.reviewed_verdict),
          row.review_note,
          row.reviewed_at,
        );
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, patchReview],
  );

  const saveSettings = useCallback(
    async (
      patch: Partial<
        Pick<HotspotSettings, 'auto_daily' | 'monthly_budget_usd' | 'items_per_target'>
      >,
    ) => {
      setSaving(true);
      try {
        const payload = await invokeContentFunction<HotspotSettingsResponse>('hotspot-radar', {
          action: 'update_settings',
          ...patch,
        });
        if (mountedRef.current) {
          setSettings(payload.settings);
          setUsage(payload.usage);
          setDailyStatus(payload.daily ?? null);
          setDailyLoaded(true);
        }
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError],
  );

  const setDaily = useCallback(
    async (enabled: boolean) => {
      setSaving(true);
      try {
        const payload = await invokeContentFunction<HotspotSettingsResponse>('hotspot-radar', {
          action: 'update_settings',
          auto_daily: enabled,
        });
        if (mountedRef.current) {
          setSettings(payload.settings);
          setUsage(payload.usage);
          setDailyStatus(payload.daily ?? null);
          setDailyLoaded(true);
        }
        try {
          const toggled = await invokeContentFunction<{ daily: unknown }>('hotspot-radar', {
            action: 'set_daily',
            enabled,
          });
          const nextDaily = mapDaily(toggled.daily);
          if (mountedRef.current && nextDaily) setDailyStatus(nextDaily);
        } catch (thrown) {
          if (!isContentApiError(thrown) || thrown.code !== 'job_missing') throw thrown;
        }
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError],
  );

  const createTarget = useCallback(
    async (input: HotspotTargetInput & { board_slug?: string | null }) => {
      setSaving(true);
      try {
        await invokeContentFunction<HotspotTargetResponse>('hotspot-radar', {
          action: 'create_target',
          ...input,
        });
        await reloadTargets();
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, reloadTargets],
  );

  const updateTarget = useCallback(
    async (id: string, patch: Partial<HotspotTargetInput> & { board_slug?: string | null }) => {
      setSaving(true);
      try {
        await invokeContentFunction<HotspotTargetResponse>('hotspot-radar', {
          action: 'update_target',
          id,
          ...patch,
        });
        await reloadTargets();
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, reloadTargets],
  );

  const deleteTarget = useCallback(
    async (id: string) => {
      setSaving(true);
      try {
        await invokeContentFunction('hotspot-radar', { action: 'delete_target', id });
        await reloadTargets();
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, reloadTargets],
  );

  const testTarget = useCallback(
    async (kind: HotspotKind, value: string) => {
      return invokeContentFunction<{
        valid: boolean;
        preview_count: number;
        cost_usd: number;
      }>('hotspot-radar', { action: 'test_target', kind, value });
    },
    [],
  );

  const saveBoard = useCallback(
    async (input: HotspotBoardInput & { slug: string }) => {
      setSaving(true);
      try {
        await invokeContentFunction<{ board: Record<string, unknown> }>('hotspot-radar', {
          action: 'update_board',
          ...input,
        });
        await reloadBoards();
        await loadFirstPage(true);
      } catch (thrown) {
        handleActionError(thrown);
        throw thrown;
      } finally {
        if (mountedRef.current) setSaving(false);
      }
    },
    [handleActionError, loadFirstPage, reloadBoards],
  );

  const actions = useMemo<HotspotActions>(
    () => ({
      scan,
      scanAll,
      favorite,
      unfavorite,
      review,
      regate,
      saveSettings,
      setDaily,
      createTarget,
      updateTarget,
      deleteTarget,
      testTarget,
      saveBoard,
    }),
    [
      createTarget,
      deleteTarget,
      favorite,
      regate,
      review,
      saveBoard,
      saveSettings,
      scan,
      scanAll,
      setDaily,
      testTarget,
      unfavorite,
      updateTarget,
    ],
  );

  const translatingRef = useRef(new Set<string>());
  useEffect(() => {
    const pending = rawItems.filter(
      (item) =>
        item.caption &&
        !item.caption_translated &&
        shouldTranslateCaption(item.caption) &&
        !translatingRef.current.has(item.id),
    ).slice(0, 30);
    if (pending.length === 0) return;
    for (const item of pending) translatingRef.current.add(item.id);
    let cancelled = false;
    void invokeContentFunction<{ items: { id: string; caption_translated: string }[] }>('hotspot-radar', {
      action: 'translate_captions',
      items: pending.map((item) => ({ id: item.id, caption: item.caption })),
    }).then((response) => {
      if (cancelled || !mountedRef.current) return;
      const captions = new Map((response.items ?? []).map((row) => [row.id, row.caption_translated]));
      if (captions.size === 0) return;
      setRawItems((current) => current.map((item) => {
        const caption = captions.get(item.id);
        return caption ? { ...item, caption_translated: caption } : item;
      }));
    }).catch(() => {
      for (const item of pending) translatingRef.current.delete(item.id);
    });
    return () => {
      cancelled = true;
    };
  }, [rawItems]);

  return {
    items: rawItems,
    counts,
    boards,
    boardsLoaded,
    targets,
    runs,
    settings,
    usage,
    daily,
    loading,
    loadingMore,
    hasMore,
    targetsLoaded,
    runsLoaded,
    dailyLoaded,
    error: feedError ?? chromeError,
    missingSchema,
    scanning,
    scanningAll,
    gating,
    saving,
    warnings,
    lastGate,
    velocities,
    refresh,
    loadMore,
    actions,
  };
}
