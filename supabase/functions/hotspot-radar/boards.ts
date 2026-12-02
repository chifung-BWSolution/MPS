import type { HotspotBoardRow } from '../../../src/types/hotspotRadar.ts';
import { validateBoardConfig } from '../../../src/lib/hotspotEditorial.ts';
import { serviceClient } from '../_shared/contentAuth.ts';

/**
 * 熱點雷達 v2 · 榜單讀寫
 *
 * 榜單是「這條榜要回答誰的甚麼問題」的設定，不是內容本身。
 * 六項配置缺一項就不讓儲存（見 validateBoardConfig）：寧可擋在設定頁，
 * 不要讓一條沒有讀者問題的榜單生出無法驗證的卡片。
 */

type Db = ReturnType<typeof serviceClient>;

const BOARD_COLUMNS =
  'id,slug,name,parent_slug,domain,reader_question,search_terms,seed_sources,facts_to_verify,positive_samples,negative_samples,active,sort_order,created_at,updated_at';

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function mapBoard(row: Record<string, unknown>): HotspotBoardRow {
  return {
    id: String(row.id),
    slug: String(row.slug ?? ''),
    name: String(row.name ?? ''),
    parent_slug: row.parent_slug == null ? null : String(row.parent_slug),
    domain: String(row.domain ?? ''),
    reader_question: String(row.reader_question ?? ''),
    search_terms: asStringArray(row.search_terms),
    seed_sources: asStringArray(row.seed_sources),
    facts_to_verify: asStringArray(row.facts_to_verify),
    positive_samples: asStringArray(row.positive_samples),
    negative_samples: asStringArray(row.negative_samples),
    active: row.active !== false,
    sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 999,
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
  };
}

export async function listBoards(db: Db, options: { activeOnly?: boolean } = {}): Promise<HotspotBoardRow[]> {
  let query = db.from('hotspot_boards').select(BOARD_COLUMNS);
  if (options.activeOnly) query = query.eq('active', true);
  const { data, error } = await query.order('sort_order', { ascending: true });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map(mapBoard);
}

export async function listBoardsByIds(db: Db, ids: readonly string[]): Promise<Map<string, HotspotBoardRow>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { data, error } = await db
    .from('hotspot_boards')
    .select(BOARD_COLUMNS)
    .in('id', unique);
  if (error) throw error;
  const map = new Map<string, HotspotBoardRow>();
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const board = mapBoard(row);
    map.set(board.id, board);
  }
  return map;
}

export interface BoardUpsertInput {
  slug?: unknown;
  name?: unknown;
  parent_slug?: unknown;
  domain?: unknown;
  reader_question?: unknown;
  search_terms?: unknown;
  seed_sources?: unknown;
  facts_to_verify?: unknown;
  positive_samples?: unknown;
  negative_samples?: unknown;
  active?: unknown;
  sort_order?: unknown;
}

function normalizeSlug(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * 新增／更新榜單。slug 是識別碼，建立後不可改（避免卡片失去歸屬）。
 * 回傳 `{ board }`；配置不齊時回傳 `{ missing }` 讓呼叫端回 400。
 */
export async function upsertBoard(
  db: Db,
  input: BoardUpsertInput,
): Promise<{ board: HotspotBoardRow | null; missing: string[] }> {
  const slug = normalizeSlug(input.slug);
  if (!slug) {
    return { board: null, missing: ['榜單代號（slug）'] };
  }

  const validation = validateBoardConfig(input);
  if (!validation.ok) return { board: null, missing: validation.missing };

  // 父分類必須存在，且不可指回自己（避免分類路徑無限迴圈）
  const parentSlug = validation.value.parent_slug;
  if (parentSlug) {
    if (parentSlug === slug) {
      return { board: null, missing: ['父子分類（不可指向自己）'] };
    }
    const { data: parent, error: parentError } = await db
      .from('hotspot_boards')
      .select('id')
      .eq('slug', parentSlug)
      .maybeSingle();
    if (parentError) throw parentError;
    if (!parent) return { board: null, missing: ['父子分類（父榜單不存在）'] };
  }

  const now = new Date().toISOString();
  const { data, error } = await db
    .from('hotspot_boards')
    .upsert(
      {
        slug,
        ...validation.value,
        active: input.active === undefined ? true : input.active === true,
        updated_at: now,
      },
      { onConflict: 'slug' },
    )
    .select(BOARD_COLUMNS)
    .single();

  if (error) throw error;
  return { board: mapBoard(data as Record<string, unknown>), missing: [] };
}

/** 由目標帶入的榜單（建立目標時可指定） */
export async function boardIdForSlug(db: Db, slug: string | null | undefined): Promise<string | null> {
  const value = String(slug ?? '').trim();
  if (!value) return null;
  const { data, error } = await db
    .from('hotspot_boards')
    .select('id')
    .eq('slug', value)
    .maybeSingle();
  if (error) throw error;
  return data ? String((data as { id: string }).id) : null;
}
