import { estimateCostUsd, type HotspotItemDraft } from '../../../src/lib/hotspotRadar.ts';
import { serviceClient } from '../_shared/contentAuth.ts';
type Db = ReturnType<typeof serviceClient>;

export interface MonthRunRow {
  started_at: string;
  cost_usd: number;
  items_new: number;
}

/** Full captions and images stay out of persistence until both gates have passed. */
export async function trackPosts(db: Db, targetId: string, drafts: readonly HotspotItemDraft[], unitPrice: number) {
  const rows = drafts.filter(d => d.external_id && d.raw?.provider !== 'mock').map(d => ({
    platform: d.platform, external_id: d.external_id, source_kind: d.source_kind,
    url: d.url, posted_at: d.posted_at, media_type: d.media_type, target_id: targetId,
    likes_source: d.raw?.engagement_available === true ? d.raw.likes_source : null,
    likes: d.likes, comments: d.comments,
  }));
  const { data, error } = await db.rpc('hotspot_track', { p_rows: rows });
  if (error) throw error;
  return { inserted: Number(data) || 0, costUsd: estimateCostUsd(drafts.length, unitPrice) };
}

export async function startRun(
  db: Db,
  trigger: 'manual' | 'cron',
  meta: Record<string, unknown>,
): Promise<string> {
  const { data, error } = await db
    .from('hotspot_runs')
    .insert({ trigger, status: 'running', meta })
    .select('id')
    .single();

  if (error) throw error;
  return String((data as { id: string }).id);
}

export interface RunFinishPatch {
  status: 'success' | 'partial' | 'error';
  targets_fetched?: number;
  targets_attempted?: number;
  targets_failed?: number;
  uncovered_targets?: number;
  items_new?: number;
  items_upserted?: number;
  api_calls?: number;
  cost_usd?: number;
  error_message?: string | null;
  coverage?: unknown;
  failure_summary?: Record<string, number>;
  meta?: Record<string, unknown>;
}

export async function finishRun(db: Db, runId: string, patch: RunFinishPatch): Promise<void> {
  const { error } = await db
    .from('hotspot_runs')
    .update({ ...patch, finished_at: new Date().toISOString() })
    .eq('id', runId);
  if (error) throw error;
}

/** 10 分鐘內有 running run → 視為抓取中（崩潰留下的舊 run 不會永久鎖住） */
export async function hasRunningRun(db: Db, sinceIso: string): Promise<boolean> {
  const { data, error } = await db
    .from('hotspot_runs')
    .select('id')
    .eq('status', 'running')
    .gte('started_at', sinceIso)
    .limit(1);
  if (error) throw error;
  return Boolean(data && data.length > 0);
}

// ============================================================
// 用量與保留清理
// ============================================================

export async function loadMonthRuns(db: Db, sinceIso: string): Promise<MonthRunRow[]> {
  const { data, error } = await db
    .from('hotspot_runs')
    .select('started_at,cost_usd,items_new')
    .gte('started_at', sinceIso)
    .order('started_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as MonthRunRow[];
}

/**
 * 刪掉 120 天以上、且**沒有收藏列**的內容。
 * 兩段式查詢（先找候選、再排除收藏）是因為 PostgREST 無法表達 NOT EXISTS；
 * 這樣也保證「只要有人收藏過就永遠不刪」。人工更正過的內容同樣保留。
 */
export async function pruneOldItems(db: Db, retentionDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();

  const { data, error } = await db
    .from('hotspot_items')
    .select('id')
    .lt('last_seen_at', cutoff)
    .is('reviewed_verdict', null)
    .limit(500);
  if (error) throw error;

  const candidateIds = ((data ?? []) as { id: string }[]).map((row) => String(row.id));
  if (candidateIds.length === 0) return 0;

  const { data: favoriteRows, error: favoriteError } = await db
    .from('hotspot_favorites')
    .select('item_id')
    .in('item_id', candidateIds);
  if (favoriteError) throw favoriteError;

  const favorited = new Set(
    ((favoriteRows ?? []) as { item_id: string }[]).map((row) => String(row.item_id)),
  );
  const deletable = candidateIds.filter((id) => !favorited.has(id));
  if (deletable.length === 0) return 0;

  const { error: deleteError } = await db.from('hotspot_items').delete().in('id', deletable);
  if (deleteError) throw deleteError;

  return deletable.length;
}
