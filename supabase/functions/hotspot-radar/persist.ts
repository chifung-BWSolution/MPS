import {
  HOTSPOT_CHUNK_SIZE,
  HOTSPOT_MEDIAN_SAMPLE_CAP,
  HOTSPOT_MEDIAN_WINDOW_DAYS,
  buildItemPayload,
  computeItemComputed,
  computeMedian,
  estimateCostUsd,
  inTopicHeatWindow,
  itemEngagement,
  rankableHotspotDraft,
  type HotspotItemDraft,
  type HotspotKind,
  type HotspotPlatform,
} from '../../../src/lib/hotspotRadar.ts';
import {
  contentFingerprint,
  findRepostOrigin,
  isBackfilledPost,
} from '../../../src/lib/hotspotEditorial.ts';
import { serviceClient } from '../_shared/contentAuth.ts';
import { translateCaptions } from './translate.ts';

/**
 * 熱點雷達 · 寫入
 *
 * 幾個容易出錯的點，刻意集中在這裡：
 *   1. `items_new` 用「寫入前查差集」算，不用 PostgREST upsert 的回傳猜（它不區分 insert/update）
 *   2. upsert payload 不含 first_seen_at / captured_at，也不碰 favorites／人工判讀
 *   3. 同源轉載在主列合併，來源關係寫進 hotspot_item_sources
 *   4. 每次寫入留一筆觀測快照，兩次可比觀測才算日內增速
 */

type Db = ReturnType<typeof serviceClient>;

export interface HotspotUpsertResult {
  inserted: number;
  upserted: number;
  costUsd: number;
  /** 本批寫入的內容 id（判讀關卡用） */
  itemIds: string[];
}

export interface MonthRunRow {
  started_at: string;
  cost_usd: number;
  items_new: number;
}

function dedupeDrafts(drafts: readonly HotspotItemDraft[]): HotspotItemDraft[] {
  const seen = new Set<string>();
  const unique: HotspotItemDraft[] = [];
  for (const draft of drafts) {
    if (!draft.external_id) continue;
    if (seen.has(draft.external_id)) continue;
    seen.add(draft.external_id);
    unique.push(draft);
  }
  return unique;
}

interface ExistingItem extends RepostCandidateRow {
  caption: string | null;
  caption_translated: string | null;
  thumbnail_url: string | null;
  media_type: HotspotItemDraft['media_type'];
}

async function loadExistingItems(
  db: Db,
  platform: HotspotPlatform,
  externalIds: readonly string[],
): Promise<ExistingItem[]> {
  const found: ExistingItem[] = [];
  for (let start = 0; start < externalIds.length; start += HOTSPOT_CHUNK_SIZE) {
    const chunk = externalIds.slice(start, start + HOTSPOT_CHUNK_SIZE);
    const { data, error } = await db
      .from('hotspot_items')
      .select(
        'id,platform,external_id,posted_at,first_posted_at,first_seen_at,origin_item_id,repost_count,content_fingerprint,caption,caption_translated,thumbnail_url,media_type',
      )
      .eq('platform', platform)
      .in('external_id', chunk as string[]);
    if (error) throw error;
    found.push(...((data ?? []) as ExistingItem[]));
  }
  return found;
}

interface HeatSampleRow {
  external_id: string;
  platform: HotspotPlatform;
  source_kind: HotspotKind;
  likes: number | string | null;
  comments: number | string | null;
  plays: number | string | null;
  posted_at: string | null;
  raw: Record<string, unknown> | null;
}

async function loadHeatSamples(
  db: Db,
  targetId: string,
  platform: HotspotPlatform,
  kind: HotspotKind,
): Promise<HeatSampleRow[]> {
  const cutoff = new Date(
    Date.now() - HOTSPOT_MEDIAN_WINDOW_DAYS * 86_400_000,
  ).toISOString();

  const { data, error } = await db
    .from('hotspot_items')
    .select('external_id,platform,source_kind,likes,comments,plays,posted_at,raw')
    .eq('target_id', targetId)
    .eq('platform', platform)
    .eq('source_kind', kind)
    .not('posted_at', 'is', null)
    .gte('posted_at', cutoff)
    .order('posted_at', { ascending: false })
    .limit(HOTSPOT_MEDIAN_SAMPLE_CAP);

  if (error) throw error;
  return (data ?? []) as HeatSampleRow[];
}

// ============================================================
// 縮圖穩定化（Threads 簽名圖下載後改存穩定地址）
// ============================================================

const THUMB_BUCKET = 'hotspot-thumbs';
const THUMB_MAX_BYTES = 1_500_000;
const THUMB_TIMEOUT_MS = 5_000;

function thumbExtension(contentType: string): string {
  if (contentType.includes('png')) return 'png';
  if (contentType.includes('webp')) return 'webp';
  return 'jpg';
}

async function cacheThreadsThumbnail(
  db: Db,
  externalId: string,
  sourceUrl: string,
): Promise<string | null> {
  if (!sourceUrl.startsWith('https://') || sourceUrl.includes('/hotspot-thumbs/')) return null;
  const safeId = externalId.replace(/[^\w-]/g, '');
  if (!safeId) return null;

  let response: Response;
  try {
    response = await fetch(sourceUrl, {
      headers: { accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
      redirect: 'follow',
      signal: AbortSignal.timeout(THUMB_TIMEOUT_MS),
    });
  } catch {
    return null;
  }

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!response.ok || !contentType.startsWith('image/')) {
    await response.body?.cancel();
    return null;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > THUMB_MAX_BYTES) return null;

  const path = `threads/${safeId}.${thumbExtension(contentType)}`;
  const { error } = await db.storage.from(THUMB_BUCKET).upload(path, bytes, {
    contentType,
    upsert: true,
  });
  if (error) return null;
  const { data } = db.storage.from(THUMB_BUCKET).getPublicUrl(path);
  return data?.publicUrl || null;
}

async function stabilizeThreadsThumbnails(
  db: Db,
  drafts: readonly HotspotItemDraft[],
  deadline: number,
): Promise<HotspotItemDraft[]> {
  const next = drafts.slice();
  const jobs: number[] = [];
  next.forEach((draft, index) => {
    if (draft.platform === 'threads' && draft.thumbnail_url && !draft.thumbnail_url.includes('/hotspot-thumbs/')) {
      jobs.push(index);
    }
  });

  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, jobs.length) }, async () => {
    while (cursor < jobs.length && Date.now() < deadline) {
      const index = jobs[cursor];
      cursor += 1;
      const draft = next[index];
      const stable = await cacheThreadsThumbnail(db, draft.external_id, draft.thumbnail_url ?? '').catch(() => null);
      if (!stable) continue;
      next[index] = {
        ...draft,
        thumbnail_url: stable,
        raw: { ...draft.raw, thumbnail_cached: true },
      };
    }
  });
  await Promise.all(workers);
  return next;
}

// ============================================================
// 同源轉載
// ============================================================

interface RepostCandidateRow {
  id: string;
  platform: string;
  external_id: string;
  posted_at: string | null;
  first_posted_at: string | null;
  first_seen_at: string | null;
  origin_item_id: string | null;
  repost_count: number | string | null;
  content_fingerprint: string | null;
}

async function loadRepostCandidates(
  db: Db,
  fingerprints: readonly string[],
): Promise<RepostCandidateRow[]> {
  const unique = [...new Set(fingerprints.filter((value) => value.length >= 8))];
  if (unique.length === 0) return [];
  const cutoff = new Date(Date.now() - 120 * 86_400_000).toISOString();
  const rows: RepostCandidateRow[] = [];
  // 分批查：指紋是長字串，一次塞 60 個會讓 PostgREST 的 URL 過長（Kong 8KB 限制）
  for (let start = 0; start < unique.length; start += 10) {
    const chunk = unique.slice(start, start + 10);
    const { data, error } = await db
      .from('hotspot_items')
      .select(
        'id,platform,external_id,posted_at,first_posted_at,first_seen_at,origin_item_id,repost_count,content_fingerprint',
      )
      .in('content_fingerprint', chunk)
      .gte('last_seen_at', cutoff)
      .limit(300);
    if (error) throw error;
    rows.push(...((data ?? []) as RepostCandidateRow[]));
  }
  return rows;
}

function earliestIso(left: string | null | undefined, right: string | null | undefined): string | null {
  const times = [left, right]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter((value) => Number.isFinite(value));
  if (times.length === 0) return null;
  return new Date(Math.min(...times)).toISOString();
}

/** left 是否比 right 更早（無法比較時回 false，交由呼叫端的預設處理） */
function earlierThan(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  const a = left ? Date.parse(left) : Number.NaN;
  const b = right ? Date.parse(right) : Number.NaN;
  if (!Number.isFinite(a)) return false;
  if (!Number.isFinite(b)) return true;
  return a < b;
}

/**
 * 已記錄過的轉載來源。
 *
 * 合併的轉載不會有自己的 hotspot_items 列，所以重掃同一批時只能靠
 * hotspot_item_sources 判斷「這一則轉載之前已經計過」，避免轉載數每輪遞增。
 */
async function loadExistingSourceKeys(
  db: Db,
  drafts: readonly HotspotItemDraft[],
): Promise<Set<string>> {
  const externalIds = [...new Set(drafts.map((draft) => draft.external_id))];
  const found = new Set<string>();
  for (let start = 0; start < externalIds.length; start += HOTSPOT_CHUNK_SIZE) {
    const chunk = externalIds.slice(start, start + HOTSPOT_CHUNK_SIZE);
    const { data, error } = await db
      .from('hotspot_item_sources')
      .select('platform,external_id')
      .in('external_id', chunk);
    if (error) throw error;
    for (const row of (data ?? []) as { platform: string; external_id: string }[]) {
      found.add(`${row.platform}:${row.external_id}`);
    }
  }
  return found;
}

// ============================================================
// 寫入
// ============================================================

/**
 * 寫入一批抓回來的內容。
 *
 * 中位數的樣本＝「資料庫近 30 天既有列」∪「本批」：
 * 只用既有列的話，第一次抓新帳號時所有 relative_heat 都會是 NULL（基線不存在），
 * 使用者會以為功能壞了；把本批算進去，第一次就有合理基線。
 */
export async function upsertItems(
  db: Db,
  target: {
    id: string;
    kind: HotspotKind;
    platform: HotspotPlatform;
    /** 目標預設榜單：只在新列上套用，不覆寫判讀已歸的榜 */
    board_id?: string | null;
  },
  drafts: readonly HotspotItemDraft[],
  unitPricePer1000: number,
  options: { deadlineMs?: number } = {},
): Promise<HotspotUpsertResult> {
  const deduped = dedupeDrafts(drafts);
  if (deduped.length === 0) return { inserted: 0, upserted: 0, costUsd: 0, itemIds: [] };

  const existing = new Map<string, ExistingItem>();
  const byPlatform = new Map<string, string[]>();
  for (const draft of deduped) {
    const ids = byPlatform.get(draft.platform) ?? [];
    ids.push(draft.external_id);
    byPlatform.set(draft.platform, ids);
  }
  for (const [platform, ids] of byPlatform) {
    const found = await loadExistingItems(db, platform as HotspotPlatform, ids);
    for (const item of found) existing.set(`${platform}:${item.external_id}`, item);
  }
  const unique = deduped.map((draft) => {
    const previous = existing.get(`${draft.platform}:${draft.external_id}`);
    if (!previous) return draft;
    const caption = draft.caption || previous.caption;
    return {
      ...draft,
      caption,
      caption_translated: draft.caption_translated ??
        (caption === previous.caption ? previous.caption_translated : null),
      thumbnail_url: previous.thumbnail_url?.includes('/hotspot-thumbs/')
        ? previous.thumbnail_url
        : draft.thumbnail_url ?? previous.thumbnail_url,
      media_type: draft.raw?.provider === 'ig_rss' && draft.media_type === 'image' &&
          previous.media_type !== 'unknown'
        ? previous.media_type
        : draft.media_type,
    };
  });

  const now = Date.now();
  const inHeatSample = (postedAt: string | null, kind: HotspotKind): boolean => {
    if (kind === 'hashtag') return inTopicHeatWindow(postedAt, now);
    if (!postedAt) return false;
    const time = Date.parse(postedAt);
    return Number.isFinite(time) && now - time <= HOTSPOT_MEDIAN_WINDOW_DAYS * 86_400_000 && time - now <= 3_600_000;
  };
  const computedByKey = new Map<string, ReturnType<typeof computeItemComputed>>();
  const heatGroups = new Map<string, HotspotItemDraft[]>();
  for (const draft of unique) {
    const list = heatGroups.get(draft.platform) ?? [];
    list.push(draft);
    heatGroups.set(draft.platform, list);
  }

  for (const [platform, groupDrafts] of heatGroups) {
    let rows: HeatSampleRow[] = [];
    if (groupDrafts.some(rankableHotspotDraft)) {
      try {
        rows = await loadHeatSamples(db, target.id, platform as HotspotPlatform, target.kind);
      } catch (error) {
        console.warn("[hotspot-radar] 讀取中位數樣本失敗:", error instanceof Error ? error.message : String(error));
      }
    }
    const valuesById = new Map<string, number>();
    for (const row of rows) {
      const sampleDraft: HotspotItemDraft = {
        platform: row.platform,
        source_kind: row.source_kind,
        external_id: row.external_id,
        url: 'https://example.com/',
        media_type: 'unknown',
        caption: null,
        thumbnail_url: null,
        author_handle: null,
        author_name: null,
        author_followers: null,
        posted_at: row.posted_at,
        likes: Math.max(0, Math.floor(Number(row.likes) || 0)),
        comments: Math.max(0, Math.floor(Number(row.comments) || 0)),
        plays: row.plays == null ? null : Math.max(0, Math.floor(Number(row.plays) || 0)),
        ad_started_at: null,
        ad_active_days: null,
        ad_status: null,
        raw: row.raw ?? {},
      };
      if (!rankableHotspotDraft(sampleDraft) || !inHeatSample(sampleDraft.posted_at, sampleDraft.source_kind)) continue;
      valuesById.set(row.external_id, itemEngagement(sampleDraft));
    }
    for (const draft of groupDrafts) {
      if (!rankableHotspotDraft(draft) || !inHeatSample(draft.posted_at, draft.source_kind)) continue;
      valuesById.set(draft.external_id, itemEngagement(draft));
    }
    const values = [...valuesById.values()].slice(0, HOTSPOT_MEDIAN_SAMPLE_CAP);
    const median = values.length > 0 ? computeMedian(values) : null;
    const sample = values.length;
    for (const draft of groupDrafts) {
      const eligible = rankableHotspotDraft(draft) && inHeatSample(draft.posted_at, draft.source_kind);
      computedByKey.set(
        `${draft.platform}:${draft.external_id}`,
        computeItemComputed(draft, eligible ? median : null, eligible ? sample : 0),
      );
    }
  }

  // 縮圖與翻譯都是「加分項」：時間預算不足時直接跳過，不可以讓它們拖垮寫入。
  const deadline = options.deadlineMs ?? Number.POSITIVE_INFINITY;
  const cached =
    Date.now() < deadline - 15_000
      ? await stabilizeThreadsThumbnails(db, unique, Math.min(Date.now() + 1_000, deadline - 15_000))
      : unique;
  // 譯文另存：caption 保持原文，判讀與核對一律對原文
  // 掃描優先寫入原帖。頁面載入時，現有 translate_captions 流程會補上譯文。
  const translated = options.deadlineMs === undefined ? await translateCaptions(cached) : cached;

  const fingerprints = translated.map((draft) => contentFingerprint(draft.caption));
  let repostCandidates: RepostCandidateRow[] = [];
  try {
    repostCandidates = await loadRepostCandidates(db, fingerprints);
  } catch (error) {
    // 轉載合併是加分項；查不到就當這一輪沒有同源資料，不要讓目標失敗
    console.warn("[hotspot-radar] 讀取轉載候選失敗:", error instanceof Error ? error.message : String(error));
  }
  const capturedAt = new Date();
  const repostBumps = new Map<string, number>();
  const repostKeys = new Set<string>();
  /** 同源轉載要併進哪一則（id 已存在，或本批稍後才知道 id 的那一則） */
  const mergedTo = new Map<
    string,
    { originId?: string; originKey?: string; fingerprint: string; draft: HotspotItemDraft }
  >();

  // 同一批內同文案：以「發布時間最早」那一則為代表，避免先生後到影響誰是原始。
  const keyByIndex = translated.map((draft) => `${draft.platform}:${draft.external_id}`);
  const draftByKey = new Map(translated.map((draft, index) => [keyByIndex[index], draft]));
  const representativeByFingerprint = new Map<string, string>();
  for (let index = 0; index < translated.length; index += 1) {
    const fingerprint = fingerprints[index];
    if (!fingerprint) continue;
    const key = keyByIndex[index];
    const current = representativeByFingerprint.get(fingerprint);
    if (!current) {
      representativeByFingerprint.set(fingerprint, key);
      continue;
    }
    const currentDraft = draftByKey.get(current);
    if (currentDraft && earlierThan(translated[index].posted_at, currentDraft.posted_at)) {
      representativeByFingerprint.set(fingerprint, key);
    }
  }
  /** 本批代表本身已併進資料庫既有原始列時，記下解析後的 id 給同批其他轉載用 */
  const resolvedOriginByFingerprint = new Map<string, string>();

  const payloads = translated.flatMap((draft, index) => {
    const fingerprint = fingerprints[index];
    const key = keyByIndex[index];
    const ownRow = existing.get(key);
    const otherRows = repostCandidates.filter(
      (row) => !(row.platform === draft.platform && row.external_id === draft.external_id),
    );
    const existingOrigin = findRepostOrigin(otherRows, fingerprint);

    // 既有列：照常更新；若它其實是較晚發布的轉載，標上原始列（view 會隱藏它）
    if (ownRow) {
      const ownCount = Math.max(1, Math.floor(Number(ownRow.repost_count) || 1));
      const otherIsEarlier = Boolean(
        existingOrigin &&
          earlierThan(
            existingOrigin.first_posted_at ?? existingOrigin.posted_at,
            ownRow.first_posted_at ?? ownRow.posted_at,
          ),
      );
      const originId = otherIsEarlier && existingOrigin
        ? (existingOrigin.origin_item_id ?? existingOrigin.id)
        : (ownRow.origin_item_id ?? null);
      const otherCount = Math.max(1, Math.floor(Number(existingOrigin?.repost_count) || 1));
      // 重掃既有列不可累加轉載數；只有「第一次發現這列其實是轉載」才 +1
      const alreadyMerged = Boolean(ownRow.origin_item_id);
      const repostCount =
        otherIsEarlier && existingOrigin
          ? alreadyMerged
            ? Math.max(ownCount, otherCount)
            : otherCount + 1
          : Math.max(ownCount, originId ? otherCount : 0);
      if (originId) {
        repostBumps.set(originId, Math.max(repostBumps.get(originId) ?? 1, repostCount));
      }
      const firstPostedAt = otherIsEarlier && existingOrigin
        ? earliestIso(existingOrigin.first_posted_at ?? existingOrigin.posted_at, draft.posted_at)
        : earliestIso(ownRow.first_posted_at ?? ownRow.posted_at, draft.posted_at);
      return [buildItemPayload(
        draft,
        computedByKey.get(key) ?? computeItemComputed(draft, null, 0),
        target.id,
        capturedAt,
        {
          content_fingerprint: fingerprint || null,
          first_posted_at: firstPostedAt,
          origin_item_id: originId,
          repost_count: repostCount,
          backfilled: isBackfilledPost(firstPostedAt, ownRow.first_seen_at),
        },
      )];
    }

    // 新內容：對得上資料庫既有原始列 → 合併，不另立一列
    if (existingOrigin) {
      const originId = existingOrigin.origin_item_id ?? existingOrigin.id;
      mergedTo.set(key, { originId, fingerprint, draft });
      if (fingerprint) resolvedOriginByFingerprint.set(fingerprint, originId);
      return [];
    }

    // 本批較早的同文案已存在 → 併進它（若它已併進資料庫，改用解析後的原始 id）
    const representative = fingerprint ? representativeByFingerprint.get(fingerprint) : undefined;
    if (representative && representative !== key) {
      const resolved = fingerprint ? resolvedOriginByFingerprint.get(fingerprint) : undefined;
      mergedTo.set(
        key,
        resolved
          ? { originId: resolved, fingerprint, draft }
          : { originKey: representative, fingerprint, draft },
      );
      return [];
    }

    return [buildItemPayload(
      draft,
      computedByKey.get(key) ?? computeItemComputed(draft, null, 0),
      target.id,
      capturedAt,
      {
        content_fingerprint: fingerprint || null,
        first_posted_at: draft.posted_at,
        origin_item_id: null,
        repost_count: 1,
        backfilled: isBackfilledPost(draft.posted_at, capturedAt.toISOString()),
      },
    )];
  });

  const { data: savedRows, error } = await db
    .from('hotspot_items')
    .upsert(payloads, { onConflict: 'platform,external_id' })
    .select('id,platform,external_id');
  if (error) throw error;

  const idByKey = new Map<string, string>();
  for (const row of (savedRows ?? []) as { id: string; platform: string; external_id: string }[]) {
    idByKey.set(`${row.platform}:${row.external_id}`, String(row.id));
  }

  /**
   * 目標預設榜單只套用在新列：已判讀的內容有自己的歸榜，
   * 不能用「目標改了榜」把它們洗掉。
   */
  if (target.board_id) {
    const insertedIds = translated
      .filter((draft) => {
        const key = `${draft.platform}:${draft.external_id}`;
        return !existing.has(key) && !mergedTo.has(key);
      })
      .map((draft) => idByKey.get(`${draft.platform}:${draft.external_id}`))
      .filter((id): id is string => Boolean(id));
    if (insertedIds.length > 0) {
      const { error: boardError } = await db
        .from('hotspot_items')
        .update({ board_id: target.board_id })
        .in('id', insertedIds)
        .is('board_id', null);
      if (boardError) throw boardError;
    }
  }

  // 合併列：解析原始列的 id，累加轉載數，來源關係掛在原始列上
  let existingSourceKeys = new Set<string>();
  try {
    existingSourceKeys = await loadExistingSourceKeys(db, translated);
  } catch (error) {
    console.warn("[hotspot-radar] 讀取既有轉載來源失敗:", error instanceof Error ? error.message : String(error));
  }
  for (const [key, merge] of mergedTo) {
    const originId =
      merge.originId ??
      idByKey.get(merge.originKey ?? '') ??
      resolvedOriginByFingerprint.get(merge.fingerprint);
    if (!originId || originId === idByKey.get(key)) continue;
    merge.originId = originId;
    if (existingSourceKeys.has(key)) continue;
    repostKeys.add(key);
    const current = repostBumps.get(originId) ?? 1;
    repostBumps.set(originId, current + 1);
  }

  const itemIds = [...idByKey.values()];
  // 來源關係、觀測、轉載計數都是輔助資料：任何一步失敗都不應讓「內容已寫入」的目標變成失敗
  const auxiliaryJobs: [string, Promise<unknown>][] = [
    ["來源關係", upsertItemSources(db, translated, idByKey, target.id, capturedAt, repostKeys, mergedTo)],
    ["觀測快照", insertObservations(db, translated, idByKey, capturedAt)],
    ["轉載計數", bumpRepostCounts(db, repostBumps)],
  ];
  await Promise.all(auxiliaryJobs.map(async ([label, job]) => {
    try {
      await job;
    } catch (error) {
      console.warn(`[hotspot-radar] 寫入${label}失敗:`, error instanceof Error ? error.message : String(error));
    }
  }));

  // 合併掉的轉載沒有新增列，`items_new` 不可把它們算成新卡
  const insertedFinal = translated.filter((draft) => {
    const key = `${draft.platform}:${draft.external_id}`;
    return !existing.has(key) && !mergedTo.has(key);
  }).length;

  return {
    inserted: insertedFinal,
    upserted: payloads.length,
    costUsd: estimateCostUsd(unique.length, unitPricePer1000),
    itemIds,
  };
}

/** 同源轉載：主列的來源關係（誰先發、還有哪些帳號轉載） */
async function upsertItemSources(
  db: Db,
  drafts: readonly HotspotItemDraft[],
  idByKey: Map<string, string>,
  targetId: string,
  capturedAt: Date,
  repostKeys: ReadonlySet<string>,
  mergedTo: ReadonlyMap<string, { originId?: string; originKey?: string; draft: HotspotItemDraft }>,
): Promise<void> {
  const rows = drafts.flatMap((draft) => {
    const key = `${draft.platform}:${draft.external_id}`;
    const merge = mergedTo.get(key);
    const itemId = merge
      ? (merge.originId ?? idByKey.get(merge.originKey ?? ''))
      : idByKey.get(key);
    if (!itemId) return [];
    return [{
      item_id: itemId,
      platform: draft.platform,
      external_id: draft.external_id,
      url: draft.url,
      author_handle: draft.author_handle,
      target_id: targetId,
      is_origin: !repostKeys.has(key),
      first_seen_at: capturedAt.toISOString(),
    }];
  });
  if (rows.length === 0) return;
  const { error } = await db
    .from('hotspot_item_sources')
    .upsert(rows, { onConflict: 'platform,external_id', ignoreDuplicates: true });
  if (error) throw error;
}

/** 每次抓取留一筆觀測（沒有互動數的來源不留，避免假 0 讓增速失真） */
async function insertObservations(
  db: Db,
  drafts: readonly HotspotItemDraft[],
  idByKey: Map<string, string>,
  capturedAt: Date,
): Promise<void> {
  const observedAt = capturedAt.toISOString();
  const rows = drafts.flatMap((draft) => {
    if (draft.source_kind === 'ad_keyword') return [];
    if (draft.raw?.engagement_available === false) return [];
    if (draft.raw?.engagement_metric === 'views' && draft.plays == null) return [];
    const itemId = idByKey.get(`${draft.platform}:${draft.external_id}`);
    if (!itemId) return [];
    return [{
      item_id: itemId,
      observed_at: observedAt,
      engagement: itemEngagement(draft),
      likes_source: draft.raw?.likes_source === 'apify' || draft.raw?.likes_source === 'threads_search'
        ? draft.raw.likes_source : null,
      likes: draft.likes,
      comments: draft.comments,
      plays: draft.plays,
      source: 'scan' as const,
    }];
  });
  if (rows.length === 0) return;
  const { error } = await db
    .from('hotspot_observations')
    .upsert(rows, { onConflict: 'item_id,observed_at', ignoreDuplicates: true });
  if (error) throw error;
}

/** 原始那一列也要顯示「同源轉載 N 個帳號」 */
async function bumpRepostCounts(db: Db, bumps: Map<string, number>): Promise<void> {
  for (const [id, count] of bumps) {
    const { error } = await db
      .from('hotspot_items')
      .update({ repost_count: count })
      .eq('id', id)
      .lt('repost_count', count);
    if (error) throw error;
  }
}

// ============================================================
// Run 紀錄
// ============================================================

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
