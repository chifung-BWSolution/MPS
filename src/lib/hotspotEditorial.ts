/**
 * 熱點雷達 v2 · 編輯台純函式（計劃書 §三、§四）
 *
 * 這一層決定「一則內容能不能出卡」，以及出卡時要附哪些可核對的材料。
 * 全部是無 I/O 的純函式：前端（Vite）與 Edge Function（Deno）共用。
 *
 * 紀律與 `hotspotRadar.ts` 相同：
 *   - 不可用 `@/` alias（Deno 不認）
 *   - 不可用 React／supabase／瀏覽器 API
 *
 * 設計原則（第一性原理）：
 *   1. 判讀模型只負責「讀懂貼文、提出擬題與骨架」；
 *   2. 是否可開稿由這裡的規則逐項核對（證據、數字、時間、結構），
 *      模型說可開稿但核對不過，一律降回「待補」並寫明缺哪一項；
 *   3. 人工更正（reviewed_verdict）永遠優先，規則重跑不得覆蓋。
 */

import {
  roundTo,
  safeExternalUrl,
  toFiniteNumber,
  toNullableNumber,
} from './hotspotRadar.ts';
import type {
  HotspotBoardRow,
  HotspotGateEvidence,
  HotspotGateOutlineSection,
  HotspotGatePoint,
  HotspotGateResult,
  HotspotItemRow,
  HotspotPlatform,
  HotspotPlatformCoverage,
  HotspotVerdict,
} from '../types/hotspotRadar.ts';

// ============================================================
// 常數
// ============================================================

/** 規則版本。改動任何判讀規則都要遞增，舊卡才會被重新判讀。 */
export const HOTSPOT_GATE_VERSION = 'v2.1.0';

/** 「今日」＝判讀或發布在 24 小時內 */
export const HOTSPOT_TODAY_HOURS = 24;

/** 貼文比發現時間早超過這個天數＝補收（按原始發布時間展示） */
export const HOTSPOT_BACKFILL_DAYS = 7;

/** 文案至少要有這麼多「實質字元」才可能出卡（排除純表情、單詞玩笑） */
export const HOTSPOT_MIN_CAPTION_CHARS = 12;

/** 同源轉載的文案相似度門檻（字元 bigram Jaccard） */
export const HOTSPOT_REPOST_SIMILARITY = 0.82;

/** 兩次觀測至少相隔這麼久才算「可比觀測」 */
export const HOTSPOT_OBSERVATION_MIN_GAP_MS = 15 * 60_000;

/** 觀測間隔上限（超過就不算日內增速） */
export const HOTSPOT_OBSERVATION_MAX_GAP_MS = 36 * 60 * 60_000;

/** 擬題長度 */
export const HOTSPOT_TITLE_MIN_CHARS = 6;
export const HOTSPOT_TITLE_MAX_CHARS = 60;

/** 可開稿卡至少要有的文章骨架段數 */
export const HOTSPOT_OUTLINE_MIN_SECTIONS = 3;

/** 每批判讀幾則（控制 LLM 呼叫成本） */
export const HOTSPOT_GATE_BATCH_SIZE = 3;

/** 每次掃描最多判讀幾則（其餘留給下一次或手動） */
export const HOTSPOT_GATE_MAX_PER_SCAN = 12;

/** 卡片素材文字長度上限 */
export const HOTSPOT_MATERIAL_MAX_CHARS = 4_000;

export const HOTSPOT_VERDICT_LABEL: Record<HotspotVerdict, string> = {
  publishable: '可開稿',
  needs_evidence: '待補',
  excluded: '排除',
};

export const HOTSPOT_VERDICT_HINT: Record<HotspotVerdict, string> = {
  publishable: '證據、數字與骨架都對得回原帖，可以直接動筆。',
  needs_evidence: '貼文有選題價值，但還缺一項可核對的材料（見待查事項）。',
  excluded: '題材不相關、沒有具體內容，或原帖對不上。',
};

export const HOTSPOT_VERDICT_ORDER: readonly HotspotVerdict[] = [
  'publishable',
  'needs_evidence',
  'excluded',
];

// ============================================================
// 榜單：六項配置
// ============================================================

/**
 * 每個榜單的六項配置（計劃書 §四）：
 *   讀者問題、父子分類、搜尋詞與本地別名、種子來源、需要辨認的事實、正反樣本
 */
export interface HotspotBoardSeed {
  slug: string;
  name: string;
  parent_slug: string | null;
  domain: string;
  reader_question: string;
  search_terms: string[];
  seed_sources: string[];
  facts_to_verify: string[];
  positive_samples: string[];
  negative_samples: string[];
  sort_order: number;
}

/** 首批榜單。migration 的種子資料必須與這份完全一致（自測會比對）。 */
export const HOTSPOT_BOARD_SEEDS: readonly HotspotBoardSeed[] = [
  {
    slug: 'beauty',
    name: '美妝',
    parent_slug: null,
    domain: '美妝',
    reader_question: '香港讀者想買這件美妝產品時，哪個色號、價位與試色渠道最值得？',
    search_terms: ['粉底', '遮瑕', '唇膏', '眼影', '氣墊', '胭脂', '防曬', '護膚', '美妝'],
    seed_sources: ['sephorahk', 'hkwatsons', 'be_hk'],
    facts_to_verify: ['品牌', '產品名', '色號', '香港售價', '發售日', '試色渠道'],
    positive_samples: ['新品貼文列出色號、香港售價與試色渠道'],
    negative_samples: ['品牌玩笑', '純表情或抽獎', '只有 hashtag 沒有人名或產品'],
    sort_order: 10,
  },
  {
    slug: 'fashion',
    name: '時尚',
    parent_slug: null,
    domain: '時尚',
    reader_question: '這件單品在香港怎樣穿、哪裡買、值不值得這個價？',
    search_terms: ['穿搭', '手袋', '鞋', '外套', '牛仔褲', '聯乘', '時裝'],
    seed_sources: ['hypebeasthk', 'hokkfabrica'],
    facts_to_verify: ['品牌', '單品名', '材質', '香港售價', '發售日', '門市'],
    positive_samples: ['明確列出單品、價格與香港發售安排'],
    negative_samples: ['明星婚訊', '訂餐 App 推介', '純品牌口號'],
    sort_order: 20,
  },
  {
    slug: 'furniture',
    name: '家具',
    parent_slug: null,
    domain: '家具',
    reader_question: '香港住得細，這件家具解決哪個實際收納或動線問題？',
    search_terms: ['家具', '傢俬', '收納', '電視櫃', '床架', '書桌'],
    seed_sources: ['ikeahongkong', 'francfranc_hk'],
    facts_to_verify: ['系列名', '尺寸', '材質', '香港售價', '組裝方式'],
    positive_samples: ['列出尺寸與材質的產品貼文'],
    negative_samples: ['放盤廣告', '籠統裝修招徠'],
    sort_order: 30,
  },
  {
    slug: 'furniture-small-space',
    name: '小戶型家具',
    parent_slug: 'furniture',
    domain: '家具',
    reader_question: '三百呎單位可以放下哪種尺寸、哪種變形的家具？',
    search_terms: ['小戶型', '蝸居', '納米樓', '摺疊', '伸縮', '多功能家具'],
    seed_sources: ['ikeahongkong'],
    facts_to_verify: ['收合尺寸', '展開尺寸', '材質', '香港售價', '門市示範'],
    positive_samples: ['同時列出收合與展開尺寸'],
    negative_samples: ['只寫「適合小空間」而沒有尺寸'],
    sort_order: 31,
  },
  {
    slug: 'furniture-dining-table',
    name: '伸縮餐桌',
    parent_slug: 'furniture-small-space',
    domain: '家具',
    reader_question: '一張可以收合又展開的餐桌，香港細單位值得買哪一款？',
    search_terms: ['伸縮餐桌', '摺疊餐桌', '延伸餐桌', '餐桌', '飯桌'],
    seed_sources: ['ikeahongkong'],
    facts_to_verify: ['收合尺寸', '展開尺寸', '材質', '香港售價', '發售日', '門市展示'],
    positive_samples: ['餐桌由 80 cm 延伸至 140 cm，附展開示意'],
    negative_samples: ['二手放盤', '沒有尺寸的「北歐風餐桌」招徠'],
    sort_order: 32,
  },
];

const BOARD_TEXT_LIMITS = {
  name: 40,
  domain: 40,
  reader_question: 200,
  term: 40,
  seed: 200,
  fact: 80,
  sample: 200,
} as const;

function cleanText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clampText(value: unknown, max: number): string {
  return cleanText(value).slice(0, max);
}

/** 字串陣列正規化：去重、去空、截長、最多 12 項 */
export function normalizeTextList(value: unknown, maxLength: number, maxItems = 12): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of value) {
    const text = clampText(item, maxLength);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(text);
    if (list.length >= maxItems) break;
  }
  return list;
}

export interface BoardConfigValidation {
  ok: boolean;
  /** 缺少的配置項（中文標籤，可直接顯示給編輯） */
  missing: string[];
  /** 正規化後的六項配置 */
  value: Omit<HotspotBoardSeed, 'slug' | 'sort_order'> & { sort_order: number };
}

/**
 * 驗證並正規化六項配置。
 * `slug` 由建立者提供（不可改），`sort_order` 非必填。
 */
export function validateBoardConfig(input: {
  name?: unknown;
  parent_slug?: unknown;
  domain?: unknown;
  reader_question?: unknown;
  search_terms?: unknown;
  seed_sources?: unknown;
  facts_to_verify?: unknown;
  positive_samples?: unknown;
  negative_samples?: unknown;
  sort_order?: unknown;
}): BoardConfigValidation {
  const name = clampText(input.name, BOARD_TEXT_LIMITS.name);
  const domain = clampText(input.domain, BOARD_TEXT_LIMITS.domain) || name;
  const parentSlugRaw = clampText(input.parent_slug, 60);
  const parent_slug = parentSlugRaw && parentSlugRaw !== 'root' ? parentSlugRaw : null;
  const reader_question = clampText(input.reader_question, BOARD_TEXT_LIMITS.reader_question);
  const search_terms = normalizeTextList(input.search_terms, BOARD_TEXT_LIMITS.term);
  const seed_sources = normalizeTextList(input.seed_sources, BOARD_TEXT_LIMITS.seed, 20);
  const facts_to_verify = normalizeTextList(input.facts_to_verify, BOARD_TEXT_LIMITS.fact);
  const positive_samples = normalizeTextList(input.positive_samples, BOARD_TEXT_LIMITS.sample);
  const negative_samples = normalizeTextList(input.negative_samples, BOARD_TEXT_LIMITS.sample);
  const sortOrder = Math.floor(toFiniteNumber(input.sort_order));

  const missing: string[] = [];
  if (!reader_question) missing.push('讀者問題');
  if (!name) missing.push('父子分類（榜單名稱）');
  if (search_terms.length === 0) missing.push('搜尋詞與本地別名');
  if (seed_sources.length === 0) missing.push('種子來源');
  if (facts_to_verify.length === 0) missing.push('需要辨認的事實');
  if (positive_samples.length === 0) missing.push('正樣本');
  if (negative_samples.length === 0) missing.push('反樣本');

  return {
    ok: missing.length === 0,
    missing,
    value: {
      name,
      parent_slug,
      domain,
      reader_question,
      search_terms,
      seed_sources,
      facts_to_verify,
      positive_samples,
      negative_samples,
      sort_order: sortOrder > 0 ? sortOrder : 999,
    },
  };
}

/** 榜單的父子分類路徑（家具 → 小戶型家具 → 伸縮餐桌） */
export function boardCategoryPath(
  boards: readonly Pick<HotspotBoardRow, 'slug' | 'name' | 'parent_slug'>[],
  slug: string | null | undefined,
): string[] {
  if (!slug) return [];
  const bySlug = new Map(boards.map((board) => [board.slug, board]));
  const path: string[] = [];
  const seen = new Set<string>();
  let cursor = bySlug.get(slug);
  while (cursor && !seen.has(cursor.slug)) {
    seen.add(cursor.slug);
    path.unshift(cursor.name);
    cursor = cursor.parent_slug ? bySlug.get(cursor.parent_slug) : undefined;
  }
  return path;
}

/** 依 `sort_order` 排好的榜單（UI 選單順序） */
export function sortBoards<T extends { sort_order?: number; name?: string }>(boards: readonly T[]): T[] {
  return [...boards].sort(
    (a, b) =>
      toFiniteNumber(a.sort_order || 999) - toFiniteNumber(b.sort_order || 999) ||
      String(a.name ?? '').localeCompare(String(b.name ?? '')),
  );
}

// ============================================================
// 文案實質性與數字核對
// ============================================================

const EMOJI_PATTERN = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;
const URL_PATTERN = /https?:\/\/[^\s]+/gi;
const MENTION_PATTERN = /[@＠][\w.]+/g;
const HASHTAG_PATTERN = /[#＃][^\s#＃]+/g;
const PUNCT_PATTERN = /[\p{P}\p{S}]/gu;

/** 去掉網址、@、#、emoji、標點與空白，只留可核對的字 */
export function compactCaption(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(URL_PATTERN, ' ')
    .replace(MENTION_PATTERN, ' ')
    .replace(HASHTAG_PATTERN, ' ')
    .replace(EMOJI_PATTERN, ' ')
    .toLowerCase()
    .replace(/\s+/g, '');
}

/**
 * 貼文本身是否有可核對的具體內容。
 *
 * 純表情、單詞玩笑、「新款上市」這類沒有資訊量的文案不足以出卡；
 * 但有明確數字（價格、尺寸、日期）的短文案仍算實質。
 */
export function captionSubstance(value: unknown): {
  substantial: boolean;
  chars: number;
  quantities: number;
} {
  const text = String(value ?? '');
  const compact = compactCaption(text);
  const chars = Array.from(compact).length;
  const quantities = extractQuantities(text).length;
  return {
    substantial: chars >= HOTSPOT_MIN_CAPTION_CHARS || (chars >= 4 && quantities > 0),
    chars,
    quantities,
  };
}

export interface ExtractedQuantity {
  /** 顯示用原文（例：HK$1,280、80 cm、3 月 14 日） */
  raw: string;
  /** 比對用的數值鍵（例：1280、80、03-14） */
  key: string;
  unit: string;
}

const CURRENCY_UNITS = ['hkd', 'hk$', '$', '元', '蚊', '港幣'];
const QUANTITY_UNITS = [
  'cm', 'mm', 'm', '吋', '寸', '呎', 'kg', 'g', 'ml', 'l', 'oz',
  '折', '%', '天', '日', '小時', '分鐘', '件', '色', '號', '款', '人', '年', '個月', '星期',
];

function toHalfWidthDigits(text: string): string {
  return text.replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0));
}

/**
 * 數字本體：只把「逗號後面剛好三位」當千位分隔，避免把句子裡的逗號
 * （NFKC 會把「，」轉成「,」）吃進數字，例如 `$1,280，3 月` 變成 12803。
 */
const NUMBER_BODY = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;

function normalizeNumberToken(token: string): string {
  const value = Number(token.replace(/,/g, ''));
  if (!Number.isFinite(value)) return token;
  // 12.0 → 12；12.50 → 12.5
  return String(roundTo(value, 4));
}

/**
 * 抽出所有「數字＋單位」與日期。
 * 只抽可以逐項核對的格式，寧可漏抽，不要抽到型號裡的隨機數字。
 */
export function extractQuantities(value: unknown): ExtractedQuantity[] {
  const text = toHalfWidthDigits(String(value ?? '')).normalize('NFKC');
  const found: ExtractedQuantity[] = [];
  const seen = new Set<string>();

  const push = (raw: string, key: string, unit: string) => {
    if (!key) return;
    const dedupe = `${unit}:${key}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    found.push({ raw: raw.trim(), key, unit });
  };

  // 價格：HK$1,280 / $199 / 1,280 元 / 199蚊
  const pricePattern = new RegExp(
    `(?:hk\\$|hkd|\\$|港幣)\\s*(${NUMBER_BODY})|(${NUMBER_BODY})\\s*(?:元|蚊|港幣|hkd)`,
    'gi',
  );
  for (const match of text.matchAll(pricePattern)) {
    const token = match[1] ?? match[2] ?? '';
    push(match[0], normalizeNumberToken(token), 'currency');
  }

  // 數字＋單位
  const unitAlt = QUANTITY_UNITS.map((unit) => unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const unitPattern = new RegExp(`(${NUMBER_BODY})\\s*(${unitAlt})(?![\\p{L}\\p{N}])`, 'giu');
  for (const match of text.matchAll(unitPattern)) {
    const unit = String(match[2]).toLowerCase();
    if (CURRENCY_UNITS.includes(unit)) continue;
    push(match[0], normalizeNumberToken(match[1]), unit);
  }

  // 日期：3 月 14 日 / 3/14 / 2027 年
  const monthDay = /(\d{1,2})\s*月\s*(\d{1,2})\s*日/g;
  for (const match of text.matchAll(monthDay)) {
    const key = `${String(match[1]).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
    push(match[0], key, 'date');
  }
  const slashDate = /(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/g;
  for (const match of text.matchAll(slashDate)) {
    const key = `${String(match[1]).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
    push(match[0], key, 'date');
  }
  const year = /(?<!\d)(20\d{2})\s*年/g;
  for (const match of text.matchAll(year)) {
    push(match[0], match[1], 'year');
  }

  // 單位後的百分數（例：-20%）已由上面的 % 捕捉；純百分比數字併入
  const percent = /(\d+(?:\.\d+)?)\s*%/g;
  for (const match of text.matchAll(percent)) {
    push(match[0], normalizeNumberToken(match[1]), '%');
  }

  return found;
}

/** 這個量值是否能在原帖文字裡找到（含單位對齊） */
export function quantityAppears(value: unknown, quantity: ExtractedQuantity): boolean {
  const text = toHalfWidthDigits(String(value ?? '')).normalize('NFKC');
  const compact = text.replace(/\s+/g, '').toLowerCase();
  const numbers = compact.match(new RegExp(NUMBER_BODY, 'g')) ?? [];
  const normalized = numbers.map(normalizeNumberToken);
  if (quantity.unit === 'date') {
    const [month, day] = quantity.key.split('-');
    const monthDay = new RegExp(`${Number(month)}\\s*月\\s*${Number(day)}\\s*日`);
    const slash = new RegExp(`(?<!\\d)0?${Number(month)}/0?${Number(day)}(?!\\d)`);
    return monthDay.test(text) || slash.test(text);
  }
  if (quantity.unit === 'year') {
    return new RegExp(`${quantity.key}\\s*年`).test(text);
  }
  return normalized.includes(quantity.key);
}

// ============================================================
// 判讀結果正規化
// ============================================================

export interface GateInputItem {
  id: string;
  platform: HotspotPlatform;
  url: string;
  caption: string | null;
  posted_at: string | null;
  first_seen_at?: string | null;
  media_type?: string | null;
  author_handle?: string | null;
  board_slug?: string | null;
}

export interface GateContext {
  boards?: readonly Pick<HotspotBoardRow, 'slug' | 'name' | 'parent_slug'>[];
  now?: Date;
}

function asVerdict(value: unknown): HotspotVerdict | null {
  return value === 'publishable' || value === 'needs_evidence' || value === 'excluded'
    ? value
    : null;
}

function mapEvidence(value: unknown): HotspotGateEvidence[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: HotspotGateEvidence[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const url = safeExternalUrl(record.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const kindRaw = cleanText(record.kind);
    const kind: HotspotGateEvidence['kind'] =
      kindRaw === 'original' || kindRaw === 'image' || kindRaw === 'brand' || kindRaw === 'article'
        ? kindRaw
        : 'unknown';
    list.push({ label: clampText(record.label, 60) || '證據', url, kind });
    if (list.length >= 6) break;
  }
  return list;
}

function mapPoints(value: unknown): HotspotGatePoint[] {
  if (!Array.isArray(value)) return [];
  const list: HotspotGatePoint[] = [];
  for (const row of value) {
    // 允許純字串或 { point, evidence }
    const point =
      typeof row === 'string'
        ? clampText(row, 160)
        : clampText((row as Record<string, unknown> | null)?.point, 160);
    if (!point) continue;
    const evidence =
      typeof row === 'string'
        ? ''
        : clampText((row as Record<string, unknown>).evidence, 160);
    list.push({ point, evidence });
    if (list.length >= 8) break;
  }
  return list;
}

function mapOutline(value: unknown): HotspotGateOutlineSection[] {
  if (!Array.isArray(value)) return [];
  const list: HotspotGateOutlineSection[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const heading = clampText(record.heading, 60);
    if (!heading) continue;
    list.push({ heading, points: normalizeTextList(record.points, 120, 6) });
    if (list.length >= 8) break;
  }
  return list;
}

const MEDIA_EVIDENCE_HINT = /圖片|照片|影片|畫面|截圖|鏡頭|片段/;

/** 沒有任何資訊時的最低限度結果：不假裝可開稿 */
export function fallbackGateResult(
  item: GateInputItem,
  reason: string,
  now: Date = new Date(),
): HotspotGateResult {
  const evidence: HotspotGateEvidence[] = [];
  const url = safeExternalUrl(item.url);
  if (url) evidence.push({ label: '原帖', url, kind: 'original' });
  return {
    verdict: 'needs_evidence',
    reason: clampText(reason, 200) || '尚未完成判讀',
    subject: '',
    reader_question: '',
    draft_title: '',
    verified_points: [],
    outline: [],
    open_questions: ['尚未完成判讀'],
    evidence,
    board_slug: null,
    gate_version: HOTSPOT_GATE_VERSION,
    gated_at: now.toISOString(),
  };
}

/**
 * 把模型輸出正規化成可稽核的判讀結果。
 *
 * 規則（缺一項就降為待補，並在 reason 寫明缺什麼）：
 *   - 原帖網址必須在證據內（不能只有摘要或第三方轉載）
 *   - 貼文要有實質內容（純表情／單詞玩笑直接排除）
 *   - 具體對象與讀者問題不可空
 *   - 擬題 6–60 字
 *   - 至少 1 條「能對回原文」的已核實要點
 *   - 文章骨架至少 3 段
 *   - 擬題與要點裡的數字要能在原文找到
 *   - 沒有發布時間不可判為可開稿（列待補）
 */
export function normalizeGateResult(
  item: GateInputItem,
  raw: unknown,
  context: GateContext = {},
): HotspotGateResult {
  const now = context.now ?? new Date();
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const fallback = fallbackGateResult(item, '判讀模型沒有回傳這一則的結果', now);
  if (!raw || typeof raw !== 'object') return fallback;

  const caption = String(item.caption ?? '');
  const substance = captionSubstance(caption);

  let verdict = asVerdict(record.verdict) ?? 'needs_evidence';
  const modelReason = clampText(record.reason, 240);
  const subject = clampText(record.subject, 80);
  const readerQuestion = clampText(record.reader_question, 200);
  const draftTitle = clampText(record.draft_title, HOTSPOT_TITLE_MAX_CHARS);
  const outline = mapOutline(record.outline);
  const openQuestions = normalizeTextList(record.open_questions, 160, 8);

  const evidence = mapEvidence(record.evidence);
  const selfUrl = safeExternalUrl(item.url);
  if (selfUrl && !evidence.some((row) => row.url === selfUrl)) {
    evidence.unshift({ label: '原帖', url: selfUrl, kind: 'original' });
  }

  // 要點：能對回原文的才留；對不回的搬到待查事項
  const points = mapPoints(record.verified_points);
  const verifiedPoints: HotspotGatePoint[] = [];
  const unverified: string[] = [];
  for (const point of points) {
    if (!point.evidence) {
      unverified.push(`${point.point}（未附原文位置）`);
      continue;
    }
    if (MEDIA_EVIDENCE_HINT.test(point.evidence)) {
      verifiedPoints.push(point);
      openQuestions.push(`需人工覆核圖片／影片證據：${point.evidence}`);
      continue;
    }
    const compactEvidence = compactCaption(point.evidence);
    const compactSource = compactCaption(caption);
    if (compactEvidence.length >= 4 && compactSource.includes(compactEvidence)) {
      verifiedPoints.push(point);
    } else {
      unverified.push(`${point.point}（原文找不到「${point.evidence.slice(0, 20)}」）`);
    }
  }
  if (unverified.length > 0) {
    openQuestions.push(...unverified.map((text) => `要點未能對回原文：${text}`));
  }

  // 數字核對：擬題與要點的數字都要在原文出現
  const numericGaps: string[] = [];
  const textsToCheck = [draftTitle, ...verifiedPoints.map((point) => point.point)];
  for (const text of textsToCheck) {
    for (const quantity of extractQuantities(text)) {
      if (quantityAppears(caption, quantity)) continue;
      numericGaps.push(quantity.raw);
    }
  }
  const uniqueNumericGaps = [...new Set(numericGaps)];
  if (uniqueNumericGaps.length > 0) {
    openQuestions.push(`原文找不到這些數字：${uniqueNumericGaps.join('、')}`);
  }

  // 榜單歸屬：只認已設定的 slug
  const boardSlugs = new Set((context.boards ?? []).map((board) => board.slug));
  const modelBoard = cleanText(record.board_slug);
  const boardSlug = modelBoard && boardSlugs.has(modelBoard)
    ? modelBoard
    : item.board_slug && boardSlugs.has(item.board_slug)
      ? item.board_slug
      : null;

  const missing: string[] = [];
  let resolved = verdict;

  if (!substance.substantial) {
    resolved = 'excluded';
    missing.push(
      `貼文只有 ${substance.chars} 個可核對字（少於 ${HOTSPOT_MIN_CAPTION_CHARS} 字且沒有具體數字），沒有可寫的具體資訊`,
    );
  } else if (verdict === 'publishable') {
    if (!item.posted_at) missing.push('原帖沒有發布時間');
    if (!subject) missing.push('未能指出具體對象');
    if (!readerQuestion) missing.push('未能指出讀者的問題');
    if (Array.from(draftTitle).length < HOTSPOT_TITLE_MIN_CHARS) missing.push('擬題太短或空白');
    if (verifiedPoints.length === 0) missing.push('沒有可對回原文的已核實要點');
    if (outline.length < HOTSPOT_OUTLINE_MIN_SECTIONS) missing.push('文章骨架少於 3 段');
    if (uniqueNumericGaps.length > 0) missing.push('部分數字對不回原文');
    if (!selfUrl) missing.push('原帖網址不合法');
    if (missing.length > 0) resolved = 'needs_evidence';
  }

  if (resolved === 'excluded' && missing.length === 0 && !modelReason) {
    missing.push('判為排除但沒有寫原因');
  }

  // 待補卡也要說清楚缺哪一項（PRD §4）
  if (resolved === 'needs_evidence' && missing.length === 0) {
    missing.push(
      modelReason ||
        '核心事實尚未逐項對回原帖，先補齊證據再開稿',
    );
  }

  const reason =
    missing.length > 0
      ? clampText(missing.join('；'), 240)
      : modelReason || '原帖有具體對象、可核對要點與可寫角度';

  return {
    verdict: resolved,
    reason,
    subject,
    reader_question: readerQuestion,
    draft_title: draftTitle,
    verified_points: verifiedPoints,
    outline,
    open_questions: [...new Set(openQuestions)].slice(0, 8),
    evidence,
    board_slug: boardSlug,
    gate_version: HOTSPOT_GATE_VERSION,
    gated_at: now.toISOString(),
  };
}

/**
 * 把模型輸出整理成列陣列。
 * 容忍三種常見形狀：純陣列、`{ items: [...] }`、以 id 為 key 的物件。
 */
export function coerceGateRows(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw.filter((row) => row && typeof row === 'object');
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as Record<string, unknown>;
  for (const key of ['items', 'results', 'data']) {
    if (Array.isArray(record[key])) {
      return (record[key] as unknown[]).filter((row) => row && typeof row === 'object');
    }
  }
  const rows: unknown[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    if (!/^[\w-]{4,}$/.test(key)) continue;
    rows.push({ ...(value as Record<string, unknown>), id: key });
  }
  return rows;
}

/**
 * 同一則內容在一個榜單的判讀結果。
 * 主列（hotspot_items）保存主榜的結果；其餘榜單存在 hotspot_item_boards，
 * 由 `hotspot_board_feed` 以「每個榜一列」提供給前端。
 */
export interface BoardGateResult {
  board_slug: string;
  result: HotspotGateResult;
}

export interface BoardGateOutcome {
  /** 主榜結果（寫回 hotspot_items） */
  primary: HotspotGateResult;
  /** 每個榜單各自的结果（寫入 hotspot_item_boards） */
  perBoard: BoardGateResult[];
}

function verdictRankForPrimary(verdict: HotspotVerdict): number {
  if (verdict === 'publishable') return 0;
  if (verdict === 'needs_evidence') return 1;
  return 2;
}

/**
 * 解析「一則內容 × 多個榜單」的判讀。
 *
 * 模型可以在 `board_judgments` 為同一貼文給多個榜各自獨立判斷；
 * 每項沿用同一份證據（原帖與圖片），但結論／理由／擬題／要點／骨架分開。
 * 沒有 `board_judgments` 時退回單一結果（兼容舊輸出）。
 */
export function normalizeBoardGateResults(
  item: GateInputItem,
  raw: unknown,
  context: GateContext = {},
): BoardGateOutcome {
  const now = context.now ?? new Date();
  const base = normalizeGateResult(item, raw, context);
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const entries = Array.isArray(record.board_judgments) ? record.board_judgments : [];
  const boardSlugs = new Set((context.boards ?? []).map((board) => board.slug));

  const perBoard: BoardGateResult[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const slug = cleanText(row.board_slug);
    if (!slug || !boardSlugs.has(slug) || seen.has(slug)) continue;
    seen.add(slug);
    // 榜單自己的欄位覆蓋模型原本的單一結果，其餘（證據、id）沿用
    const merged = { ...record, ...row, board_slug: slug };
    perBoard.push({ board_slug: slug, result: normalizeGateResult(item, merged, { ...context, now }) });
  }

  // 兼容：模型只給單一結果但已歸榜 → 當作該榜的判讀
  if (perBoard.length === 0 && base.board_slug && boardSlugs.has(base.board_slug)) {
    perBoard.push({ board_slug: base.board_slug, result: base });
  }

  const primaryEntry = [...perBoard].sort(
    (left, right) =>
      verdictRankForPrimary(left.result.verdict) - verdictRankForPrimary(right.result.verdict) ||
      right.result.verified_points.length - left.result.verified_points.length ||
      left.board_slug.localeCompare(right.board_slug),
  )[0];

  return {
    primary: primaryEntry?.result ?? base,
    perBoard,
  };
}

/** 批量版本：缺少模型結果的內容一律回「待補」，不會漏寫 */
export function normalizeBoardGateBatch(
  items: readonly GateInputItem[],
  raw: unknown,
  context: GateContext = {},
): Map<string, BoardGateOutcome> {
  const rows = coerceGateRows(raw);
  const byId = new Map<string, unknown>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const id = cleanText((row as Record<string, unknown>).id);
    if (!id || byId.has(id)) continue;
    byId.set(id, row);
  }
  const now = context.now ?? new Date();
  const outcomes = new Map<string, BoardGateOutcome>();
  for (const item of items) {
    const row = byId.get(item.id);
    outcomes.set(
      item.id,
      row === undefined
        ? {
          primary: fallbackGateResult(item, '判讀模型沒有回傳這一則', now),
          perBoard: [],
        }
        : normalizeBoardGateResults(item, row, { ...context, now }),
    );
  }
  return outcomes;
}

/**
 * 解析一批判讀結果。
 * 模型回傳的 id 可能重複或缺漏：缺的用 fallback（待補），多的丟棄。
 */
export function normalizeGateBatch(
  items: readonly GateInputItem[],
  raw: unknown,
  context: GateContext = {},
): Map<string, HotspotGateResult> {
  const outcomes = normalizeBoardGateBatch(items, raw, context);
  const results = new Map<string, HotspotGateResult>();
  for (const [id, outcome] of outcomes) results.set(id, outcome.primary);
  return results;
}

// ============================================================
// 同源轉載
// ============================================================

/**
 * 內容指紋：去掉網址、@、#、emoji、標點、空白後的小寫文案。
 * 太短的文案回空字串（無法可靠判斷是否同一則發布）。
 */
export function contentFingerprint(caption: string | null | undefined): string {
  const compact = compactCaption(caption);
  if (Array.from(compact).length < 8) return '';
  // 只取前 160 字：足夠判斷同源，又不會讓 PostgREST 的 in() 查詢超長
  return Array.from(compact).slice(0, 160).join('');
}

/**
 * 文案版本雜湊（djb2）。
 * 用來判斷「這則內容的原文有沒有變過」：沒變就不用重新判讀。
 */
export function captionHash(caption: string | null | undefined): string {
  const text = compactCaption(caption);
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  }
  return `${hash.toString(16)}-${text.length}`;
}

/** 字元 bigram Jaccard 相似度（0–1） */export function textSimilarity(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const grams = (text: string): Set<string> => {
    const chars = Array.from(text);
    const set = new Set<string>();
    for (let index = 0; index < chars.length - 1; index += 1) {
      set.add(`${chars[index]}${chars[index + 1]}`);
    }
    if (chars.length === 1) set.add(chars[0]);
    return set;
  };
  const a = grams(left);
  const b = grams(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const gram of a) if (b.has(gram)) intersection += 1;
  return roundTo(intersection / (a.size + b.size - intersection), 4);
}

/** 兩則內容是否同源轉載（同一發布被多個帳號貼出） */
export function isSameRepost(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  if (Array.from(left).length < 20 || Array.from(right).length < 20) return false;
  return textSimilarity(left, right) >= HOTSPOT_REPOST_SIMILARITY;
}

/** 在既有列中找同源的那一則（回傳最早發布者） */
export function findRepostOrigin<
  T extends { id: string; content_fingerprint?: string | null; posted_at?: string | null },
>(candidates: readonly T[], fingerprint: string): T | null {
  if (!fingerprint) return null;
  const matches = candidates.filter(
    (row) => row.content_fingerprint && isSameRepost(row.content_fingerprint, fingerprint),
  );
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => {
    const aTime = a.posted_at ? Date.parse(a.posted_at) : Number.POSITIVE_INFINITY;
    const bTime = b.posted_at ? Date.parse(b.posted_at) : Number.POSITIVE_INFINITY;
    return aTime - bTime || String(a.id).localeCompare(String(b.id));
  })[0];
}

/**
 * 補收判定：貼文發布時間比我們發現它的時間早超過 `HOTSPOT_BACKFILL_DAYS`。
 * 舊帖今天才被發現 → 列補收，按原始發布時間展示（PRD §三）。
 */
export function isBackfilledPost(
  postedAt: string | null | undefined,
  firstSeenAt: string | null | undefined,
  days = HOTSPOT_BACKFILL_DAYS,
): boolean {
  if (!postedAt || !firstSeenAt) return false;
  const posted = Date.parse(postedAt);
  const seen = Date.parse(firstSeenAt);
  if (!Number.isFinite(posted) || !Number.isFinite(seen)) return false;
  return seen - posted > days * 86_400_000;
}

// ============================================================
// 互動可用性與日內增速
// ============================================================

export interface EngagementDisplay {
  /** 這個來源有沒有可用的互動數 */
  available: boolean;
  /** 顯示文字（未提供時就是「未提供」，不顯示 0） */
  label: string;
  metric: 'views' | 'likes' | 'none';
}

/**
 * 互動數呈現。來源沒提供就說「未提供」，不要把 0 當成真的 0 讚。
 * 廣告只看投放天數，不顯示讚／留言（廣告庫本來就沒有）。
 */
export function engagementDisplay(item: {
  source_kind?: string | null;
  platform?: HotspotPlatform | null;
  likes?: unknown;
  comments?: unknown;
  plays?: unknown;
  raw?: Record<string, unknown> | null;
}): EngagementDisplay {
  const raw = item.raw ?? {};
  if (item.raw?.engagement_metric === 'views') {
    const views = toNullableNumber(item.plays) ?? toNullableNumber(item.likes);
    return views === null
      ? { available: false, label: '未提供', metric: 'none' }
      : { available: true, label: `${formatCount(views)} 次觀看`, metric: 'views' };
  }
  if (raw.engagement_available === false) {
    return { available: false, label: '未提供', metric: 'none' };
  }
  if (item.source_kind === 'ad_keyword') {
    return { available: false, label: '未提供', metric: 'none' };
  }
  const likes = toFiniteNumber(item.likes);
  const commentsAvailable = raw.comments_available !== false;
  const comments = commentsAvailable ? toFiniteNumber(item.comments) : null;
  const label =
    comments === null
      ? `${formatCount(likes)} 讚`
      : `${formatCount(likes)} 讚 · ${formatCount(comments)} 留言`;
  return { available: true, label, metric: 'likes' };
}

function formatCount(value: number): string {
  const rounded = Math.max(0, Math.round(value));
  if (rounded >= 10_000) {
    const wan = rounded / 10_000;
    return `${roundTo(wan, 1)} 萬`;
  }
  return rounded.toLocaleString('en-US');
}

export interface ObservationLike {
  observed_at: string;
  engagement: number;
  likes?: number;
  comments?: number;
  plays?: number | null;
}

export interface VelocityResult {
  /** 每小時新增互動或觀看 */
  per_hour: number;
  delta: number;
  hours: number;
  from: string;
  to: string;
}

/**
 * 日內增速：只有兩次「可比觀測」才算。
 *
 * 可比＝同一則內容、間隔 ≥15 分鐘且 ≤36 小時、兩次都有互動數。
 * 少於兩次或有觀測回退（互動變少，通常是平台修正）一律回 null，不推算。
 */
export function observationVelocity(
  observations: readonly ObservationLike[],
): VelocityResult | null {
  const usable = observations
    .map((row) => ({
      time: Date.parse(row.observed_at),
      engagement: toFiniteNumber(row.engagement),
      observed_at: row.observed_at,
    }))
    .filter((row) => Number.isFinite(row.time))
    .sort((a, b) => a.time - b.time);

  if (usable.length < 2) return null;

  for (let index = usable.length - 1; index > 0; index -= 1) {
    const to = usable[index];
    const from = usable[index - 1];
    const gap = to.time - from.time;
    if (gap < HOTSPOT_OBSERVATION_MIN_GAP_MS) continue;
    if (gap > HOTSPOT_OBSERVATION_MAX_GAP_MS) continue;
    const delta = to.engagement - from.engagement;
    if (delta <= 0) return null;
    return {
      per_hour: roundTo(delta / (gap / 3_600_000), 1),
      delta,
      hours: roundTo(gap / 3_600_000, 2),
      from: from.observed_at,
      to: to.observed_at,
    };
  }
  return null;
}

// ============================================================
// 來源覆蓋與任務結果
// ============================================================

export type FailureKind =
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'not_found'
  | 'unsupported'
  | 'empty'
  | 'conflict'
  | 'unknown';

export const FAILURE_KIND_LABEL: Record<FailureKind, string> = {
  auth: '授權失敗',
  rate_limit: '額度或限流',
  timeout: '超時',
  not_found: '找不到來源',
  unsupported: '來源尚未接入',
  empty: '回應沒有內容',
  conflict: '同時有其他抓取',
  unknown: '其他錯誤',
};

/** 把錯誤訊息／錯誤碼歸類成可統計的失敗原因 */
export function classifyFailure(error: unknown): FailureKind {
  const text =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? `${error.name} ${error.message}`
        : String((error as { code?: string; message?: string } | null)?.code ?? (error as { message?: string } | null)?.message ?? '');
  const lower = text.toLowerCase();
  if (/unsupported_source|尚未接入|not supported|不支援|未接入|不進入熱榜/.test(lower)) return 'unsupported';
  if (/not_configured|尚未設定|未設定|缺少\s*\S*token/.test(lower)) return 'unsupported';
  if (/401|403|invalid token|unauthoriz|forbidden|auth|permission/.test(lower)) return 'auth';
  if (/429|rate.?limit|quota|額度|限流/.test(lower)) return 'rate_limit';
  if (/timeout|timed out|abort|超時/.test(lower)) return 'timeout';
  if (/404|not found|找不到|不存在/.test(lower)) return 'not_found';
  if (/409|conflict|同時/.test(lower)) return 'conflict';
  if (/empty|沒有抓到|no items|0 筆/.test(lower)) return 'empty';
  return 'unknown';
}

export interface TargetAttempt {
  targetId: string;
  platform: HotspotPlatform;
  ok: boolean;
  failureKind?: FailureKind;
}

/**
 * 每個平台的覆蓋狀態。
 *
 * 判定（計劃書 §二）：平台有失敗或未輪到目標＝partial；
 * 一個目標都沒成功＝insufficient（頁面必須寫「覆蓋不足」，不可說「本輪無新題」）。
 */
export function summarizeCoverage(input: {
  attempts: readonly TargetAttempt[];
  uncovered?: Partial<Record<HotspotPlatform, number>>;
  platforms?: readonly HotspotPlatform[];
}): HotspotPlatformCoverage[] {
  const attempted = new Map<HotspotPlatform, TargetAttempt[]>();
  for (const attempt of input.attempts) {
    const list = attempted.get(attempt.platform) ?? [];
    list.push(attempt);
    attempted.set(attempt.platform, list);
  }
  const platforms = input.platforms ?? [...attempted.keys()];
  const seen = new Set<HotspotPlatform>();
  const rows: HotspotPlatformCoverage[] = [];

  const add = (platform: HotspotPlatform) => {
    if (seen.has(platform)) return;
    seen.add(platform);
    if (!attempted.has(platform) && !(input.uncovered?.[platform] ?? 0)) return;
    const list = attempted.get(platform) ?? [];
    const succeeded = list.filter((row) => row.ok).length;
    const failed = list.length - succeeded;
    const uncovered = Math.max(0, Math.floor(toFiniteNumber(input.uncovered?.[platform] ?? 0)));
    const reasons: string[] = [];
    const failureCounts = new Map<FailureKind, number>();
    for (const row of list) {
      if (row.ok) continue;
      const kind = row.failureKind ?? 'unknown';
      failureCounts.set(kind, (failureCounts.get(kind) ?? 0) + 1);
    }
    for (const [kind, count] of failureCounts) {
      reasons.push(`${FAILURE_KIND_LABEL[kind]} ${count} 個`);
    }
    if (uncovered > 0) reasons.push(`未輪到 ${uncovered} 個`);
    const state: HotspotPlatformCoverage['state'] =
      succeeded === 0
        ? 'insufficient'
        : failed > 0 || uncovered > 0
          ? 'partial'
          : 'full';
    rows.push({ platform, attempted: list.length, succeeded, failed, uncovered, state, reasons });
  };

  for (const platform of platforms) add(platform);
  if (input.uncovered) {
    for (const platform of Object.keys(input.uncovered) as HotspotPlatform[]) add(platform);
  }
  return rows;
}

export interface RunOutcome {
  status: 'success' | 'partial' | 'error';
  /** 看得懂的一句話 */
  summary: string;
  /** 完成掃描但沒有合格新題（與「未查完整」不同） */
  completeWithoutTopics: boolean;
  timeBudgetExhausted: boolean;
}

/**
 * 任務結果分類。這是「09:00 全數失敗卻顯示成功」的回歸修正：
 *   - 有嘗試但 0 成功 → error（即使 HTTP 200）
 *   - 有失敗或未覆蓋 → partial
 *   - 只有全數成功才是 success
 */
export function classifyRunOutcome(input: {
  attempted: number;
  succeeded: number;
  failed: number;
  uncovered: number;
  failureKinds?: readonly FailureKind[];
  timeBudgetExhausted?: boolean;
  publishableNew?: number;
}): RunOutcome {
  const attempted = Math.max(0, Math.floor(toFiniteNumber(input.attempted)));
  const succeeded = Math.max(0, Math.floor(toFiniteNumber(input.succeeded)));
  const failed = Math.max(0, Math.floor(toFiniteNumber(input.failed)));
  const uncovered = Math.max(0, Math.floor(toFiniteNumber(input.uncovered)));
  const timeBudgetExhausted = input.timeBudgetExhausted === true;
  const kinds = [...new Set(input.failureKinds ?? [])];
  const failureText =
    kinds.length > 0 ? kinds.map((kind) => FAILURE_KIND_LABEL[kind]).join('、') : '';

  if (attempted === 0) {
    return {
      status: 'success',
      summary: '本輪沒有需要抓取的目標',
      completeWithoutTopics: false,
      timeBudgetExhausted,
    };
  }

  if (succeeded === 0) {
    return {
      status: 'error',
      summary: `全數失敗：嘗試 ${attempted} 個目標${failureText ? `（${failureText}）` : ''}`,
      completeWithoutTopics: false,
      timeBudgetExhausted,
    };
  }

  const partial = failed > 0 || uncovered > 0 || timeBudgetExhausted;
  // 只有真的跑過判讀（有 publishableNew）才可以說「本輪沒有合格新題」；
  // 掃描與判讀已拆成兩支排程，掃描本身不知道有沒有新題。
  const hasGate = typeof input.publishableNew === 'number';
  const completeWithoutTopics = !partial && hasGate && input.publishableNew === 0;
  const pieces = [`成功 ${succeeded}/${attempted}`];
  if (failed > 0) pieces.push(`失敗 ${failed}${failureText ? `（${failureText}）` : ''}`);
  if (uncovered > 0) pieces.push(`未輪到 ${uncovered}`);
  if (timeBudgetExhausted) pieces.push('時間用完，餘下留到下一輪');
  if (completeWithoutTopics) pieces.push('掃描完成但本輪沒有合格新題');

  return {
    status: partial ? 'partial' : 'success',
    summary: pieces.join('，'),
    completeWithoutTopics,
    timeBudgetExhausted,
  };
}

/**
 * 失敗退避：連續失敗 n 次 → 等 min(6h, 15min × 2^n) 再試。
 * 成功一次就歸零。
 */
export function backoffUntil(
  failureCount: number,
  now: Date = new Date(),
): { next_retry_at: string; delay_ms: number } {
  const count = Math.max(0, Math.floor(toFiniteNumber(failureCount)));
  if (count <= 0) return { next_retry_at: now.toISOString(), delay_ms: 0 };
  const delay = Math.min(6 * 3_600_000, 15 * 60_000 * 2 ** Math.min(count - 1, 5));
  return { next_retry_at: new Date(now.getTime() + delay).toISOString(), delay_ms: delay };
}

// ============================================================
// 免費容量與預留
// ============================================================

export interface ProviderQuotaPlan {
  id: 'apify' | 'browserless' | 'serpapi';
  label: string;
  /** 供應商重置週期內可用額度（與 unit 同單位） */
  quota: number;
  unit: 'usd' | 'units' | 'searches';
  /** 每天基本掃描要保留的量（同單位） */
  daily_base: number;
  /** 每月重置日（1–28） */
  reset_day: number;
}

/** 計劃書 §二 的免費容量（Apify US$5／Browserless 1,000 units／SerpApi 250 次） */
export const HOTSPOT_PROVIDER_QUOTAS: readonly ProviderQuotaPlan[] = [
  { id: 'apify', label: 'Apify', quota: 5, unit: 'usd', daily_base: 0.13, reset_day: 1 },
  { id: 'browserless', label: 'Browserless', quota: 1_000, unit: 'units', daily_base: 6, reset_day: 1 },
  { id: 'serpapi', label: 'SerpApi', quota: 250, unit: 'searches', daily_base: 3, reset_day: 1 },
];

export function quotaUnitLabel(unit: ProviderQuotaPlan['unit']): string {
  if (unit === 'usd') return 'US$';
  if (unit === 'units') return 'units';
  return '次';
}

/** 到下一個重置日還有幾天（無條件進位；重置日當天視為新週期，算到下個月） */
export function quotaDaysRemaining(now: Date, resetDay: number): number {
  const day = Math.min(28, Math.max(1, Math.floor(toFiniteNumber(resetDay) || 1)));
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  const next =
    today >= day ? new Date(year, month + 1, day) : new Date(year, month, day);
  return Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 86_400_000));
}

export interface QuotaReservation {
  id: ProviderQuotaPlan['id'];
  label: string;
  unit: ProviderQuotaPlan['unit'];
  quota: number;
  used: number;
  /** 為餘下日數每天基本掃描預留的量 */
  reserved: number;
  /** 扣掉預留後，可以給翻頁／重抓／手動掃描的量 */
  available: number;
  /** 剩餘比例（0–100） */
  percent_left: number;
  blocked: boolean;
  message: string;
}

/**
 * 額度按餘下日數預留（計劃書 §二）：
 *   每次執行前先扣住「直到重置日每天完成基本掃描的成本」，剩下的才分配給翻頁、重抓、手動掃描。
 * 預留不足時 blocked＝true，該輪不可再加大用量。
 */
export function planQuotaReservation(
  plan: ProviderQuotaPlan,
  used: unknown,
  now: Date = new Date(),
): QuotaReservation {
  const quota = Math.max(0, toFiniteNumber(plan.quota));
  const usedValue = Math.max(0, toFiniteNumber(used));
  const days = quotaDaysRemaining(now, plan.reset_day);
  const reserved = roundTo(Math.max(0, plan.daily_base) * Math.max(0, days), 4);
  const available = roundTo(Math.max(0, quota - usedValue - reserved), 4);
  const left = Math.max(0, quota - usedValue);
  return {
    id: plan.id,
    label: plan.label,
    unit: plan.unit,
    quota,
    used: usedValue,
    reserved,
    available,
    percent_left: quota > 0 ? roundTo((left / quota) * 100, 1) : 0,
    blocked: available <= 0,
    message:
      available > 0
        ? `可用 ${quotaUnitLabel(plan.unit)}${available}（已預留 ${quotaUnitLabel(plan.unit)}${reserved} 給餘下 ${days} 天）`
        : `額度只夠基本掃描（已預留 ${quotaUnitLabel(plan.unit)}${reserved}），暫停加大用量`,
  };
}

// ============================================================
// 編輯台排序與素材卡
// ============================================================

/** 人工更正優先；沒有更正時用規則結論 */
export function effectiveVerdict(item: {
  verdict?: HotspotVerdict | null;
  reviewed_verdict?: HotspotVerdict | null;
}): HotspotVerdict {
  if (item.reviewed_verdict) return item.reviewed_verdict;
  if (item.verdict) return item.verdict;
  return 'needs_evidence';
}

function verdictRank(verdict: HotspotVerdict): number {
  return verdict === 'publishable' ? 0 : verdict === 'needs_evidence' ? 1 : 2;
}

export interface EditorialSortable {
  id?: string | null;
  verdict?: HotspotVerdict | null;
  reviewed_verdict?: HotspotVerdict | null;
  posted_at?: string | null;
  first_posted_at?: string | null;
  gate_at?: string | null;
  first_seen_at?: string | null;
  draft_title?: string | null;
}

/** 今日可開稿排序：可開稿 → 待補 → 排除；同層按原始發布時間新到舊 */
export function compareEditorial(a: EditorialSortable, b: EditorialSortable): number {
  const rank = verdictRank(effectiveVerdict(a)) - verdictRank(effectiveVerdict(b));
  if (rank !== 0) return rank;
  const aTime = Date.parse(a.first_posted_at || a.posted_at || '') || 0;
  const bTime = Date.parse(b.first_posted_at || b.posted_at || '') || 0;
  if (aTime !== bTime) return bTime - aTime;
  return String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

export function sortByEditorialRank<T extends EditorialSortable>(items: readonly T[]): T[] {
  return [...items].sort(compareEditorial);
}

/** 「今日」＝判讀或原始發布在 24 小時內 */
export function inEditorialToday(
  item: { gate_at?: string | null; first_posted_at?: string | null; posted_at?: string | null },
  now: Date = new Date(),
): boolean {
  const cutoff = now.getTime() - HOTSPOT_TODAY_HOURS * 3_600_000;
  const times = [item.gate_at, item.first_posted_at || item.posted_at]
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter((value) => Number.isFinite(value));
  return times.some((time) => time >= cutoff);
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '未提供';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '未提供';
  const shifted = new Date(time + 8 * 3_600_000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}（香港時間）`;
}

/**
 * 「複製素材卡」的文字。
 *
 * 只放已核實材料；待查事項另列，讓編輯一眼看到還缺什麼。
 * 這是純字串組裝，不呼叫 LLM，貼到任何地方都不會多出未核對的內容。
 */
export function buildMaterialCard(item: {
  id?: string | null;
  platform?: HotspotPlatform | null;
  author_handle?: string | null;
  url?: string | null;
  caption?: string | null;
  posted_at?: string | null;
  first_posted_at?: string | null;
  first_seen_at?: string | null;
  gate_at?: string | null;
  verdict?: HotspotVerdict | null;
  reviewed_verdict?: HotspotVerdict | null;
  verdict_reason?: string | null;
  subject?: string | null;
  reader_question?: string | null;
  draft_title?: string | null;
  verified_points?: readonly HotspotGatePoint[] | null;
  outline?: readonly HotspotGateOutlineSection[] | null;
  open_questions?: readonly string[] | null;
  evidence?: readonly HotspotGateEvidence[] | null;
  repost_count?: number | null;
  backfilled?: boolean | null;
  board_slug?: string | null;
}): string {
  const verdict = effectiveVerdict(item);
  const lines: string[] = [];
  lines.push(`【${HOTSPOT_VERDICT_LABEL[verdict]}】${item.draft_title || '（未擬題）'}`);
  if (item.subject) lines.push(`具體對象：${item.subject}`);
  if (item.reader_question) lines.push(`讀者問題：${item.reader_question}`);
  lines.push(`來源：${item.platform ?? '未知'}${item.author_handle ? ` @${item.author_handle}` : ''}`);
  if (item.url) lines.push(`原帖：${item.url}`);
  lines.push(`發布時間：${formatDateTime(item.first_posted_at || item.posted_at)}`);
  lines.push(`發現時間：${formatDateTime(item.first_seen_at)}`);
  if (item.gate_at) lines.push(`判讀時間：${formatDateTime(item.gate_at)}`);
  if ((item.repost_count ?? 0) > 1) {
    lines.push(`同源轉載：${item.repost_count} 個來源（按原始發布時間展示）`);
  }
  if (item.backfilled) lines.push('補收：舊帖，按原始發布時間展示');
  if (item.verdict_reason) lines.push(`判讀理由：${item.verdict_reason}`);

  const points = item.verified_points ?? [];
  lines.push('', '已核實要點：');
  if (points.length === 0) {
    lines.push('- （尚無）');
  } else {
    for (const point of points) {
      lines.push(`- ${point.point}${point.evidence ? `（原文：${point.evidence}）` : ''}`);
    }
  }

  const outline = item.outline ?? [];
  lines.push('', '文章骨架：');
  if (outline.length === 0) {
    lines.push('1. （尚無）');
  } else {
    outline.forEach((section, index) => {
      const detail = section.points.length > 0 ? `：${section.points.join('；')}` : '';
      lines.push(`${index + 1}. ${section.heading}${detail}`);
    });
  }

  const evidence = item.evidence ?? [];
  lines.push('', '證據：');
  if (evidence.length === 0) {
    lines.push('- （尚無）');
  } else {
    for (const row of evidence) lines.push(`- ${row.label}：${row.url}`);
  }

  const questions = item.open_questions ?? [];
  lines.push('', '待查事項：');
  if (questions.length === 0) {
    lines.push('- （無）');
  } else {
    for (const question of questions) lines.push(`- ${question}`);
  }

  if (item.caption) {
    lines.push('', '原文：', item.caption.trim());
  }

  return lines.join('\n').slice(0, HOTSPOT_MATERIAL_MAX_CHARS);
}

/** 給判讀模型看的貼文材料（只放原文與可核對的事實，不放我們的推測） */
export interface GatePromptItem {
  id: string;
  platform: HotspotPlatform;
  author: string;
  posted_at: string | null;
  url: string;
  media_type: string;
  /** 原文（核對一律對這一份） */
  caption: string;
  /** 譯文（僅輔助理解，不可當證據） */
  caption_translated: string;
  /** 來源有沒有互動數（沒有的話不可用「互動很高」當理由） */
  engagement: string;
  /** 同源轉載：貼文是否為轉載 */
  repost: string;
}

export function toGatePromptItem(item: HotspotItemRow, promptId?: string): GatePromptItem {
  // 判讀只需要原文的具體事實，不需要整篇長文；太長的 prompt 會讓模型回應逾時。
  const captionLimit = 900;
  return {
    id: promptId || item.id,
    platform: item.platform,
    author: item.author_handle ? `@${item.author_handle}` : item.author_name || '未知',
    posted_at: item.posted_at,
    url: item.url,
    media_type: item.media_type,
    caption: (item.caption ?? '').slice(0, captionLimit),
    caption_translated: (item.caption_translated ?? '').slice(0, captionLimit),
    engagement: engagementDisplay(item).label,
    repost: (item.repost_count ?? 1) > 1 ? `同源轉載 ${item.repost_count} 個來源` : '原發',
  };
}

/**
 * 判讀用的結構化要求。放在純函式層，前後端與測試共用同一份契約，
 * 避免 prompt 與解析規則各自漂移。
 *
 * 刻意要求「物件包一層 items」而不是裸陣列：專案的 LLM 封裝
 * （askTextLlmJson）只接受物件，裸陣列會被丟棄。
 */
export const HOTSPOT_GATE_OUTPUT_CONTRACT = `只輸出 JSON 物件（不要 Markdown），items 是陣列，每個元素對應一則貼文：
{
  "items": [
    {
      "id": "貼文 id（原樣抄回，例如 item-1）",
      "verdict": "publishable | needs_evidence | excluded（沒有分榜判斷時的主結論）",
      "reason": "一句話說明判斷（必填）",
      "subject": "貼文裡的具體對象（品牌＋產品／款式／事件）",
      "reader_question": "香港讀者看完會問的具體問題",
      "draft_title": "擬題，6-60 字，必須含具體對象與讀者利益",
      "verified_points": [{"point": "已核實要點", "evidence": "原文中支持這點的句子或圖片位置"}],
      "outline": [{"heading": "段落標題", "points": ["這段要寫什麼"]}],
      "open_questions": ["還缺什麼材料"],
      "evidence": [{"label": "原帖", "url": "https://…", "kind": "original|image|brand|article"}],
      "board_slug": "主榜 slug 或 null",
      "board_judgments": [
        {
          "board_slug": "這個榜的 slug",
          "verdict": "publishable | needs_evidence | excluded",
          "reason": "這個榜的入選或排除理由",
          "subject": "從這個榜的角度看的具體對象",
          "reader_question": "這個榜的讀者問題",
          "draft_title": "這個榜的擬題",
          "verified_points": [{"point": "已核實要點", "evidence": "原文引文"}],
          "outline": [{"heading": "段落標題", "points": ["這段要寫什麼"]}],
          "open_questions": ["這個榜還缺什麼"]
        }
      ]
    }
  ]
}`;

// ============================================================
// 與列表契約的銜接
// ============================================================

/**
 * 舊版（v1）篩選偏好 → v2 首頁。
 *
 * 舊首頁預設是 YouTube 24 小時榜；新版首頁預設「今日可開稿」。
 * 帶著舊偏好的使用者會看到空白的 YouTube 榜，因此這裡只保留
 * 「平台」作為進階篩選的提示，其餘一律回到今日可開稿。
 */
export function migrateLegacyHotspotFilters(input: unknown): {
  migrated: boolean;
  retainedPlatform: HotspotPlatform | 'all';
  note: string;
} {
  const record =
    input && typeof input === 'object' ? (input as Record<string, unknown>) : null;
  if (!record) return { migrated: false, retainedPlatform: 'all', note: '' };

  const platform = record.platform;
  const legacyPlatform: HotspotPlatform | 'all' =
    platform === 'youtube' || platform === 'threads' || platform === 'instagram' || platform === 'facebook'
      ? platform
      : 'all';
  const wasRanksView =
    record.source === 'hashtag' || record.days === 1 || legacyPlatform === 'youtube';

  if (!wasRanksView) {
    return { migrated: false, retainedPlatform: legacyPlatform, note: '' };
  }
  return {
    migrated: true,
    retainedPlatform: legacyPlatform,
    note:
      legacyPlatform === 'youtube'
        ? '舊版的 YouTube 24 小時榜已改為「今日可開稿」首頁；YouTube 熱榜仍在平台篩選內。'
        : '舊版熱榜篩選已改為「今日可開稿」首頁；原本的平台篩選仍保留在進階篩選內。',
  };
}
