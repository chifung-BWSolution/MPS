import type { HotspotKind, HotspotPlatform } from '../../../src/lib/hotspotRadar.ts';
import { backoffUntil, classifyFailure, type FailureKind } from '../../../src/lib/hotspotEditorial.ts';
import { serviceClient } from '../_shared/contentAuth.ts';

/**
 * 熱點雷達 · 監測目標讀取與狀態回寫
 *
 * v2 加了三件事：
 *   1. 失敗目標退避（next_retry_at），成功就歸零
 *   2. 失敗原因分類（授權／限流／超時／找不到／未接入…），讓「覆蓋不足」說得出原因
 *   3. 目標可掛榜單（判讀時把該榜的六項配置一起送給模型）
 */

type Db = ReturnType<typeof serviceClient>;

export interface HotspotTargetRecord {
  id: string;
  kind: HotspotKind;
  platform: HotspotPlatform;
  value: string;
  value_normalized: string;
  label: string | null;
  brand_id: string | null;
  active: boolean;
  notes: string | null;
  last_fetched_at: string | null;
  last_error: string | null;
  last_error_kind: string | null;
  failure_count: number;
  next_retry_at: string | null;
  board_id: string | null;
}

const TARGET_COLUMNS =
  'id,kind,platform,value,value_normalized,label,brand_id,active,notes,last_fetched_at,last_error,last_error_kind,failure_count,next_retry_at,board_id';

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapTarget(row: Record<string, unknown>): HotspotTargetRecord {
  return {
    id: String(row.id),
    kind: (row.kind === 'hashtag' || row.kind === 'ad_keyword' ? row.kind : 'account') as HotspotKind,
    platform: (row.platform === 'facebook' || row.platform === 'threads' || row.platform === 'youtube'
      ? row.platform
      : 'instagram') as HotspotPlatform,
    value: String(row.value ?? ''),
    value_normalized: String(row.value_normalized ?? ''),
    label: row.label == null ? null : String(row.label),
    brand_id: row.brand_id == null ? null : String(row.brand_id),
    active: row.active !== false,
    notes: row.notes == null ? null : String(row.notes),
    last_fetched_at: row.last_fetched_at == null ? null : String(row.last_fetched_at),
    last_error: row.last_error == null ? null : String(row.last_error),
    last_error_kind: row.last_error_kind == null ? null : String(row.last_error_kind),
    failure_count: Math.max(0, Math.floor(asNumber(row.failure_count))),
    next_retry_at: row.next_retry_at == null ? null : String(row.next_retry_at),
    board_id: row.board_id == null ? null : String(row.board_id),
  };
}

/** cron／全站抓取候選：啟用中、已過退避時間，最久沒抓的先做 */
export async function listCandidateTargets(
  db: Db,
  limit: number,
  now: Date = new Date(),
): Promise<HotspotTargetRecord[]> {
  const { data, error } = await db
    .from('hotspot_targets')
    .select(TARGET_COLUMNS)
    .eq('active', true)
    .or(`next_retry_at.is.null,next_retry_at.lte.${now.toISOString()}`)
    .order('last_fetched_at', { ascending: true, nullsFirst: true })
    .limit(limit);

  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(mapTarget);
}

/** 指定 id 的目標（保留呼叫端給的順序，因為預算裁剪照該順序） */
export async function listTargetsByIds(
  db: Db,
  ids: readonly string[],
): Promise<HotspotTargetRecord[]> {
  if (ids.length === 0) return [];

  const { data, error } = await db
    .from('hotspot_targets')
    .select(TARGET_COLUMNS)
    .in('id', ids as string[]);

  if (error) throw error;

  const byId = new Map<string, HotspotTargetRecord>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const target = mapTarget(row);
    byId.set(target.id, target);
  }
  return ids
    .map((id) => byId.get(id))
    .filter((row): row is HotspotTargetRecord => Boolean(row));
}

export async function countActiveTargets(db: Db): Promise<number> {
  const { count, error } = await db
    .from('hotspot_targets')
    .select('id', { count: 'exact', head: true })
    .eq('active', true);

  if (error) throw error;
  return count ?? 0;
}

export interface ActiveTargetBrief {
  id: string;
  platform: HotspotPlatform;
  kind: HotspotKind;
  next_retry_at: string | null;
}

/**
 * 判斷「未覆蓋目標」用：本輪沒有嘗試到的啟用目標（限額用完、時間用完、退避中）。
 * 只看欄位，不抓內容。
 */
export async function listActiveTargetBriefs(db: Db): Promise<ActiveTargetBrief[]> {
  const { data, error } = await db
    .from('hotspot_targets')
    .select('id,platform,kind,next_retry_at')
    .eq('active', true)
    .limit(500);
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    platform: (row.platform === 'facebook' || row.platform === 'threads' || row.platform === 'youtube'
      ? row.platform
      : 'instagram') as HotspotPlatform,
    kind: (row.kind === 'hashtag' || row.kind === 'ad_keyword' ? row.kind : 'account') as HotspotKind,
    next_retry_at: row.next_retry_at == null ? null : String(row.next_retry_at),
  }));
}

export async function markTargetFetched(db: Db, targetId: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await db
    .from('hotspot_targets')
    .update({
      last_fetched_at: now,
      last_error: null,
      last_error_kind: null,
      failure_count: 0,
      next_retry_at: null,
      updated_at: now,
    })
    .eq('id', targetId);
  if (error) throw error;
}

/**
 * 記一次失敗並排下次重試時間。
 *
 * `failureCount` 是「上一次已連續失敗幾次」（呼叫端從目標列讀），
 * 這裡 +1 之後算退避：15 分鐘 → 30 → 60 → 120 → 240 → 360（上限 6 小時）。
 */
export async function markTargetFailed(
  db: Db,
  targetId: string,
  message: string,
  previousFailureCount = 0,
): Promise<{ failure_count: number; next_retry_at: string; kind: FailureKind }> {
  const failureCount = Math.max(0, Math.floor(previousFailureCount)) + 1;
  const kind = classifyFailure(message);
  const backoff = backoffUntil(failureCount);
  const { error } = await db
    .from('hotspot_targets')
    .update({
      last_error: String(message || '抓取失敗').slice(0, 500),
      last_error_kind: kind,
      failure_count: failureCount,
      next_retry_at: backoff.next_retry_at,
      updated_at: new Date().toISOString(),
    })
    .eq('id', targetId);
  if (error) throw error;
  return { failure_count: failureCount, next_retry_at: backoff.next_retry_at, kind };
}
