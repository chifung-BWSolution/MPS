/**
 * SEO 雷達 · 共用純函式（PRD §7）
 *
 * 這裡只放「無 I/O、可單元測試」的邏輯：正規化、GSC 聚合、選詞、
 * 建議詞種子、回應解析、評分、合併。前端（Vite）與 Edge Function（Deno）
 * 都直接 import 這個檔案，所以：
 *   - 不可用 `@/` alias（Deno 不認）
 *   - 不可用任何 Deno / 瀏覽器 API
 *
 * 口徑與 `src/lib/gscKeywords.ts` 一致：曝光即 search_volume 的替代值，
 * 曝光加權平均排名即 current_ranking。
 */

import type { RadarMarketCode } from '../types/seoRadar.ts';
import { canonicalizeDomainUrl } from './canonicalDomainUrl.ts';
import { describeKeywordReason, metricsFromTotals } from './seoRadarScope.ts';

// ============================================================
// 常數（要調整抓取規模只改這裡）
// ============================================================

/** GSC 回看天數，與 content-keywords 的 28 天窗口一致 */
export const RADAR_WINDOW_DAYS = 28;
/** 單次抓取最多保留幾個詞 */
export const RADAR_MAX_IDEAS = 100;
/** GSC 詞最多佔幾個名額（其餘留給建議詞） */
export const RADAR_GSC_BUDGET = 60;
/** 每次掃描最多用幾個種子去問 Google 建議 */
export const RADAR_MAX_SEEDS = 8;
/** GSC 完全沒有資料時（低信度模式）建議詞最多取幾個 */
export const RADAR_SUGGEST_LOW_CONFIDENCE_LIMIT = 40;
/** cron 每次最多掃幾個站點 */
export const RADAR_SITE_LIMIT = 10;
/** 使用者手動按「全站自動抓取」時，一次最多處理幾個站點（其餘留給每日 cron） */
export const RADAR_MANUAL_SITE_LIMIT = 60;
/** 手動全站抓取的時間預算（Edge Function 有牆鐘上限） */
export const RADAR_MANUAL_BUDGET_MS = 100_000;
export const RADAR_MIN_KEYWORD_LENGTH = 2;
export const RADAR_MAX_KEYWORD_LENGTH = 80;
/** 整段建議詞抓取的時間預算 */
export const RADAR_SCAN_BUDGET_MS = 90_000;
/** 單個建議詞請求的 timeout */
export const RADAR_SUGGEST_TIMEOUT_MS = 6_000;

// ============================================================
// 基本工具
// ============================================================

export function toFiniteNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function roundTo(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 小寫、NFKC、壓縮空白；空字串代表不可用 */
export function normalizeKeywordPhrase(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** 顯示用的乾淨詞：保留原大小寫，只做 NFKC 與空白壓縮 */
export function toDisplayKeyword(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ');
}

/** 長度 2–80 且至少含一個字母或數字（擋掉純標點與空詞） */
export function isUsableKeywordPhrase(raw: unknown): boolean {
  const display = toDisplayKeyword(raw);
  if (display.length < RADAR_MIN_KEYWORD_LENGTH) return false;
  if (display.length > RADAR_MAX_KEYWORD_LENGTH) return false;
  return /[\p{L}\p{N}]/u.test(display);
}

/** 近 N 天的起始日（YYYY-MM-DD，UTC），可注入 now 以便測試 */
export function radarWindowStart(days = RADAR_WINDOW_DAYS, now: Date = new Date()): string {
  const safeDays = Math.max(1, Math.floor(days));
  return new Date(now.getTime() - (safeDays - 1) * 86_400_000).toISOString().slice(0, 10);
}

/** 把前端／外部傳來的 limit 收斂到 10–300，預設 100 */
export function clampLimit(value: unknown, fallback = RADAR_MAX_IDEAS): number {
  const parsed = Math.floor(toFiniteNumber(value));
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.max(parsed, 10), 300);
}

// ============================================================
// GSC 聚合
// ============================================================

export type RadarIdeaSource = 'gsc' | 'suggest';

export interface GscMetricRow {
  query: string;
  impressions?: number | string | null;
  clicks?: number | string | null;
  position?: number | string | null;
  metric_date?: string | null;
}

export interface RadarGscAggregate {
  display: string;
  normalized: string;
  impressions: number;
  clicks: number;
  ctr: number | null;
  avg_position: number | null;
  last_date: string;
}

/** 候選詞（尚未寫庫） */
export type RadarAction = 'hold' | 'recover' | 'page1' | 'discard';

export interface RadarIdeaDraft {
  keyword: string;
  normalized_keyword: string;
  source: RadarIdeaSource;
  impressions: number;
  clicks: number;
  ctr: number | null;
  avg_position: number | null;
  seed_keyword: string | null;
  score: number;
  /** 前後 14 天比較後的動作。舊的曝光排序路徑可以不填。 */
  action?: RadarAction | null;
  parent_keyword?: string | null;
  is_primary?: boolean;
  score_reason?: string | null;
  target_url?: string | null;
  /** 已向 GSC 查過 query×page。沒查過時不能把「沒有 URL」當成新頁。 */
  landing_checked?: boolean;
  /** 前期／本期的原始合計。分類門檻用未四捨五入的排名，理由用顯示精度。 */
  early_impressions?: number;
  early_clicks?: number;
  early_position?: number | null;
  late_impressions?: number;
  late_clicks?: number;
  late_position?: number | null;
  early_observed?: boolean;
  late_observed?: boolean;
  page_query_status?: 'unchecked' | 'failed' | 'empty' | 'ok';
  page_kind?: 'page' | 'review';
}

interface AggregateAccumulator {
  display: string;
  normalized: string;
  impressions: number;
  clicks: number;
  positionWeighted: number;
  last_date: string;
}

/**
 * 把逐日 metric 列合併成每個查詢詞一列。
 * - 曝光／點擊加總
 * - 平均排名以曝光加權（曝光 0 的列不影響排名）
 * - 顯示詞取「最近日期」那一列的寫法
 */
export function aggregateGscRows(rows: readonly GscMetricRow[]): RadarGscAggregate[] {
  const byKey = new Map<string, AggregateAccumulator>();

  for (const row of rows) {
    const display = toDisplayKeyword(row.query);
    if (!isUsableKeywordPhrase(display)) continue;
    const normalized = normalizeKeywordPhrase(display);
    if (!normalized) continue;

    const impressions = toFiniteNumber(row.impressions);
    const clicks = toFiniteNumber(row.clicks);
    const position = toFiniteNumber(row.position);
    const metricDate = String(row.metric_date ?? '');

    const previous = byKey.get(normalized);
    if (!previous) {
      byKey.set(normalized, {
        display,
        normalized,
        impressions,
        clicks,
        positionWeighted: position * impressions,
        last_date: metricDate,
      });
      continue;
    }

    previous.impressions += impressions;
    previous.clicks += clicks;
    previous.positionWeighted += position * impressions;
    if (metricDate >= previous.last_date) {
      previous.display = display;
      previous.last_date = metricDate;
    }
  }

  return [...byKey.values()].map((item) => ({
    display: item.display,
    normalized: item.normalized,
    impressions: item.impressions,
    clicks: item.clicks,
    ctr: item.impressions > 0 ? roundTo(item.clicks / item.impressions, 4) : null,
    avg_position:
      item.impressions > 0 ? roundTo(item.positionWeighted / item.impressions, 1) : null,
    last_date: item.last_date,
  }));
}

/**
 * 排序啟發值（不是搜尋量！）
 * 曝光為主、點擊加權、排名進前 10／20 給加成。
 */
export function scoreGscIdea(input: {
  impressions: number;
  clicks: number;
  avg_position?: number | null;
}): number {
  const position = input.avg_position;
  const bonus =
    position != null && position > 0 ? (position <= 10 ? 25 : position <= 20 ? 10 : 0) : 0;
  return roundTo(Math.max(0, input.impressions) + Math.max(0, input.clicks) * 5 + bonus);
}

/** 種子分級 → 分數權重：GSC 一手最高，品牌縮寫最低 */
const SEED_TIER_WEIGHT: Record<RadarSeedSource, number> = {
  gsc: 1,
  domain: 0.85,
  site: 0.7,
  brand: 0.5,
};

/**
 * 建議詞沒有曝光數據，用「產生它的種子在 GSC 的曝光」給基準分，
 * 再依種子分級打折（對照 AIHOT 的分級門檻：來源越弱越難入選）。
 */
export function scoreSuggestIdea(
  seedImpressions: number,
  source: RadarSeedSource = 'gsc',
): number {
  const weight = SEED_TIER_WEIGHT[source] ?? 1;
  return roundTo((Math.max(0, seedImpressions) * 0.35 + 5) * weight);
}

/** 取曝光前 N（同曝光比點擊，再比排名），轉成候選詞 */
export function selectGscIdeas(
  rows: readonly GscMetricRow[],
  budget = RADAR_GSC_BUDGET,
): RadarIdeaDraft[] {
  const safeBudget = Math.max(0, Math.floor(budget));
  if (safeBudget === 0) return [];

  return aggregateGscRows(rows)
    .filter((row) => row.impressions >= 1)
    .sort(
      (a, b) =>
        b.impressions - a.impressions ||
        b.clicks - a.clicks ||
        (a.avg_position ?? Number.POSITIVE_INFINITY) - (b.avg_position ?? Number.POSITIVE_INFINITY),
    )
    .slice(0, safeBudget)
    .map((row) => ({
      keyword: row.display,
      normalized_keyword: row.normalized,
      source: 'gsc' as const,
      impressions: row.impressions,
      clicks: row.clicks,
      ctr: row.ctr,
      avg_position: row.avg_position,
      seed_keyword: null,
      score: scoreGscIdea({
        impressions: row.impressions,
        clicks: row.clicks,
        avg_position: row.avg_position,
      }),
    }));
}

// ============================================================
// 搜尋建議
// ============================================================

export class SuggestFormatError extends Error {
  constructor(message = 'Google 搜尋建議回應格式無法解析') {
    super(message);
    this.name = 'SuggestFormatError';
  }
}

export interface SuggestSeedInput {
  gscTop?: readonly string[];
  websiteName?: string | null;
  brand?: string | null;
  /** 站點域名，用來推出域名種子（food-channels.com → food channels） */
  domainUrl?: string | null;
  maxSeeds?: number;
}

/** 種子來源分級：GSC 詞是一手需求證據，品牌縮寫最弱 */
export type RadarSeedSource = 'gsc' | 'domain' | 'site' | 'brand';

export interface RadarSeed {
  phrase: string;
  source: RadarSeedSource;
}

/** 常見 TLD／ccTLD；用來把域名主體剝出來當種子 */
const DOMAIN_TLDS = new Set([
  'com', 'net', 'org', 'info', 'biz', 'edu', 'gov', 'app', 'dev', 'ai', 'news',
  'shop', 'site', 'online', 'store', 'io', 'co',
  'hk', 'tw', 'sg', 'my', 'us', 'uk', 'au', 'ca', 'nz', 'jp', 'kr', 'cn', 'mo',
  'ph', 'id', 'th', 'vn', 'in', 'de', 'fr', 'es', 'it', 'nl', 'ch', 'se', 'no',
  'dk', 'fi', 'ru', 'br', 'mx', 'za', 'ae', 'il', 'tr', 'pl', 'pt', 'gr', 'ie',
  'be', 'at', 'cz', 'hu', 'ro',
]);

/** `food-channels.com` → `food channels`；沒有可用主體時回空字串 */
export function domainSeedPhrase(domainUrl: string | null | undefined): string {
  const host = canonicalizeDomainUrl(domainUrl);
  if (!host) return '';
  const parts = host.split('.').filter(Boolean);
  while (parts.length > 1 && DOMAIN_TLDS.has(parts[parts.length - 1])) parts.pop();
  return parts.join('-').replace(/[-_]+/g, ' ').trim();
}

/**
 * 站名／品牌常帶「｜公司」「- 香港」之類的尾巴，取第一段當種子。
 * 只切常見分隔符，避免把複合詞切壞。
 */
export function cleanSeedPhrase(raw: string | null | undefined): string {
  const first = toDisplayKeyword(raw).split(/[|｜:：–—-]/)[0] ?? '';
  return first.trim();
}

/**
 * 種子順序（對照 AIHOT 的信源分級：越一手越優先）：
 *   GSC 前 5 → 域名 → 站名 → 品牌 → 其餘 GSC 詞，去重後最多 8 個。
 */
export function buildSuggestSeeds(input: SuggestSeedInput): RadarSeed[] {
  const maxSeeds = Math.max(1, Math.floor(input.maxSeeds ?? RADAR_MAX_SEEDS));
  const gscTop = (input.gscTop ?? []).map((item) => toDisplayKeyword(item));
  const seeds: RadarSeed[] = [];
  const seen = new Set<string>();

  const push = (raw: string | null | undefined, source: RadarSeedSource): void => {
    if (seeds.length >= maxSeeds) return;
    const phrase = cleanSeedPhrase(raw);
    if (!isUsableKeywordPhrase(phrase)) return;
    const key = normalizeKeywordPhrase(phrase);
    if (!key || seen.has(key)) return;
    seen.add(key);
    seeds.push({ phrase, source });
  };

  gscTop.slice(0, 5).forEach((item) => push(item, 'gsc'));
  push(domainSeedPhrase(input.domainUrl), 'domain');
  push(input.websiteName, 'site');
  push(input.brand, 'brand');
  gscTop.slice(5).forEach((item) => push(item, 'gsc'));

  return seeds;
}

/** 純 2–4 個英文字母的縮寫（FCC／BWA…）——這類種子最容易產生噪音 */
export function isAcronymSeed(phrase: string): boolean {
  return /^[a-z]{2,4}$/.test(normalizeKeywordPhrase(phrase));
}

/** 去掉空白與標點後再比：`fcc hk` 與 `fcchk` 視為同一個詞 */
export function dedupeKey(keyword: string): string {
  return normalizeKeywordPhrase(keyword).replace(
    /[\s\-_·・,，。.!！?？'"“”‘’()（）[\]【】/\\]+/g,
    '',
  );
}

function sharesCjkBigram(keyword: string, seed: string): boolean {
  const k = dedupeKey(keyword);
  const s = dedupeKey(seed);
  if (!s) return false;
  for (let i = 0; i + 2 <= s.length; i += 1) {
    if (k.includes(s.slice(i, i + 2))) return true;
  }
  return false;
}

function sharesLatinToken(keyword: string, seed: string): boolean {
  const k = normalizeKeywordPhrase(keyword);
  const tokens = normalizeKeywordPhrase(seed)
    .split(/[\s\-_]+/)
    .filter((token) => token.length >= 2);
  return tokens.some((token) => k.includes(token));
}

/**
 * 預篩（對照 AIHOT 的 prefilter：只攔明顯無關的）。
 *
 * 分級門檻：
 *   - 縮寫種子（FCC／BWA）：建議詞必須完整包含縮寫 → 擋掉「復仇者聯盟」這類雜訊
 *   - 中文種子：至少共享一個 2 字窗口 → 保留「生暗瘡成因」這種換序詞
 *   - 英文種子：至少共享一個 2 字以上的詞 → 擋掉 attitude / aptitude 這種拼寫相近
 *   - 與種子完全相同：丟（沒有新資訊）
 */
export function passesSeedGate(keyword: string, seed: string): boolean {
  const k = normalizeKeywordPhrase(keyword);
  const s = normalizeKeywordPhrase(seed);
  if (!k || !s || k === s) return false;
  if (isAcronymSeed(s)) return k.includes(s);
  if (/[\u3400-\u9fff]/.test(s) && sharesCjkBigram(keyword, seed)) return true;
  return sharesLatinToken(keyword, seed);
}

/**
 * 解析 Google suggest 回應。
 * `client=firefox` 回 `["query",["a","b"]]`；舊格式 `["query",[["a",0]]]` 也吃。
 * 空建議清單是合法回應（回空陣列），不是錯誤。
 */
export function parseSuggestPayload(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length < 2) throw new SuggestFormatError();
  const list = raw[1];
  if (!Array.isArray(list)) throw new SuggestFormatError();

  const terms: string[] = [];
  for (const item of list) {
    let text: unknown = item;
    if (Array.isArray(item)) {
      text = item[0];
    } else if (item && typeof item === 'object') {
      const shape = item as { phrase?: unknown; suggestion?: unknown };
      text = shape.phrase ?? shape.suggestion ?? '';
    }
    const phrase = toDisplayKeyword(text);
    if (isUsableKeywordPhrase(phrase)) terms.push(phrase);
  }
  return terms;
}

export interface SuggestTermPair {
  seed: string;
  keyword: string;
}

export interface BuildSuggestIdeasInput {
  suggestions: readonly SuggestTermPair[];
  /** 種子清單（含來源分級）；不給時一律當 site 級 */
  seeds?: readonly RadarSeed[];
  /** 正規化後的種子詞 → 該種子的 GSC 曝光 */
  seedImpressions?: ReadonlyMap<string, number> | Record<string, number>;
}

function lookupSeedImpressions(
  source: BuildSuggestIdeasInput['seedImpressions'],
  seedKey: string,
): number {
  if (!source) return 0;
  if (typeof (source as ReadonlyMap<string, number>).get === 'function') {
    return toFiniteNumber((source as ReadonlyMap<string, number>).get(seedKey));
  }
  return toFiniteNumber((source as Record<string, number>)[seedKey]);
}

export function buildSuggestIdeas(input: BuildSuggestIdeasInput): RadarIdeaDraft[] {
  const tierBySeed = new Map<string, RadarSeedSource>();
  for (const seed of input.seeds ?? []) {
    tierBySeed.set(normalizeKeywordPhrase(seed.phrase), seed.source);
  }

  const ideas: RadarIdeaDraft[] = [];
  const seen = new Set<string>();

  for (const pair of input.suggestions) {
    const display = toDisplayKeyword(pair.keyword);
    if (!isUsableKeywordPhrase(display)) continue;

    // 預篩：與產生它的種子沒有實質交集就直接丟，不入庫
    if (pair.seed && !passesSeedGate(display, pair.seed)) continue;

    // 判重：去掉空白與標點後再比，避免同一詞以不同寫法重複入庫
    const key = dedupeKey(display);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const normalized = normalizeKeywordPhrase(display);
    const seedKey = normalizeKeywordPhrase(pair.seed);
    const seedImpressions = lookupSeedImpressions(input.seedImpressions, seedKey);
    const tier = tierBySeed.get(seedKey) ?? 'site';

    ideas.push({
      keyword: display,
      normalized_keyword: normalized,
      source: 'suggest',
      impressions: 0,
      clicks: 0,
      ctr: null,
      avg_position: null,
      seed_keyword: pair.seed ? toDisplayKeyword(pair.seed) : null,
      score: scoreSuggestIdea(seedImpressions, tier),
    });
  }

  return ideas;
}

// ============================================================
// 合併
// ============================================================

export interface MergeScanResultsInput {
  gscIdeas: readonly RadarIdeaDraft[];
  suggestIdeas: readonly RadarIdeaDraft[];
  limit?: number;
}

/** GSC 詞優先、建議詞補位、同詞去重、總數受 limit 限制 */
export function mergeScanResults(input: MergeScanResultsInput): RadarIdeaDraft[] {
  const limit = clampLimit(input.limit, RADAR_MAX_IDEAS);
  const seen = new Set<string>();
  const merged: RadarIdeaDraft[] = [];

  for (const idea of [...input.gscIdeas, ...input.suggestIdeas]) {
    if (merged.length >= limit) break;
    const normalized = idea.normalized_keyword || normalizeKeywordPhrase(idea.keyword);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    merged.push({ ...idea, normalized_keyword: normalized });
  }

  return merged;
}

/** 依 market_code 產生寫庫要用的 market／language 值（呼叫端已判定過） */
export function marketColumns(market: { code: RadarMarketCode; hl: string }): {
  market_code: RadarMarketCode;
  language_code: string;
} {
  return { market_code: market.code, language_code: market.hl };
}

// ============================================================
// 前後 14 天比較（不預測點擊）
// ============================================================

/** 28 天窗口切成兩個 14 天的分界日（含當日算後期） */
export function radarSplitDate(now: Date = new Date()): string {
  const startMs = Date.parse(`${radarWindowStart(RADAR_WINDOW_DAYS, now)}T00:00:00Z`);
  return new Date(startMs + 14 * 86_400_000).toISOString().slice(0, 10);
}

/** 後 14 天曝光少於前 14 天的六成，視為全站波動，不逐詞標 recover */
export function isSiteImpressionDrop(earlyImpressions: number, lateImpressions: number): boolean {
  if (earlyImpressions <= 0) return false;
  return lateImpressions < earlyImpressions * 0.6;
}

/** 繁簡與空白折成同一個比較鍵。不取代 normalizeKeywordPhrase。 */
export function foldKeyword(raw: string): string {
  return normalizeKeywordPhrase(raw)
    .replace(/语/g, '語')
    .replace(/价/g, '價')
    .replace(/[\s\-_·・,，。.!！?？'"“”‘’()（）[\]【】/\\]+/g, '');
}

function latinTokens(raw: string): string[] {
  return normalizeKeywordPhrase(raw)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);
}

function cjkCount(folded: string): number {
  return folded.match(/[\u3400-\u9fff]/g)?.length ?? 0;
}

/** 中文父詞至少 4 字，而且被子詞整段包含 */
export function isChineseParent(parent: string, child: string): boolean {
  const parentFold = foldKeyword(parent);
  const childFold = foldKeyword(child);
  if (cjkCount(parentFold) < 4) return false;
  return childFold.length > parentFold.length && childFold.includes(parentFold);
}

/**
 * 英文父詞至少兩個完整 token，按順序出現在子詞裡。
 * `sauvignon blan` 不是 `sauvignon blanc` 的父詞。
 */
export function isEnglishParent(parent: string, child: string): boolean {
  const parentTokens = latinTokens(parent);
  const childTokens = latinTokens(child);
  if (parentTokens.length < 2 || parentTokens.length >= childTokens.length) return false;
  let index = 0;
  for (const token of childTokens) {
    if (token === parentTokens[index]) index += 1;
    if (index === parentTokens.length) return true;
  }
  return false;
}

export function isRadarParent(parent: string, child: string): boolean {
  if (foldKeyword(parent) === foldKeyword(child)) return false;
  return isChineseParent(parent, child) || isEnglishParent(parent, child);
}

const NAVIGATIONAL = /登入|登錄|login|官網|官方網站|客服電話/i;

/** 實測裡跑出印度城市的建議詞。不擋香港地名。 */
const FOREIGN_CITY = /\b(delhi|chennai|noida|gurgaon|gurugram)\b/i;

export function isForeignSuggest(keyword: string): boolean {
  return FOREIGN_CITY.test(keyword);
}

interface HalfTotals {
  impressions: number;
  clicks: number;
  positionWeighted: number;
}

interface ClassifiedQuery {
  keyword: string;
  fold: string;
  earlyImpressions: number;
  earlyClicks: number;
  earlyPosition: number | null;
  lateImpressions: number;
  lateClicks: number;
  latePosition: number | null;
}

function emptyHalf(): HalfTotals {
  return { impressions: 0, clicks: 0, positionWeighted: 0 };
}

function halfPosition(half: HalfTotals): number | null {
  if (half.impressions <= 0) return null;
  return half.positionWeighted / half.impressions;
}

function inStrikingBand(position: number | null): boolean {
  return position != null && position >= 8 && position <= 20;
}

/** 全站前後期曝光，用來判斷是不是站點級下跌 */
export function periodImpressionTotals(
  rows: readonly GscMetricRow[],
  splitDate: string,
): { early: number; late: number } {
  let early = 0;
  let late = 0;
  for (const row of rows) {
    const impressions = toFiniteNumber(row.impressions);
    const metricDate = String(row.metric_date ?? '');
    if (metricDate && metricDate < splitDate) early += impressions;
    else late += impressions;
  }
  return { early, late };
}

function classifyAction(query: ClassifiedQuery, siteDrop: boolean): RadarAction | null {
  if (NAVIGATIONAL.test(query.keyword)) return null;
  const early = query.earlyPosition;
  const late = query.latePosition;
  const bothReady = query.earlyImpressions >= 30 && query.lateImpressions >= 30;
  if (
    bothReady &&
    early != null &&
    late != null &&
    early <= 10 &&
    late <= 10
  ) {
    return 'page1';
  }
  if (bothReady && inStrikingBand(early) && inStrikingBand(late)) return 'hold';
  const total = query.earlyImpressions + query.lateImpressions;
  if (
    inStrikingBand(early) &&
    late != null &&
    early != null &&
    late >= early + 8 &&
    total >= 200 &&
    !siteDrop
  ) {
    return 'recover';
  }
  return null;
}

function relatedTopThree(query: ClassifiedQuery, peers: readonly ClassifiedQuery[]): string | null {
  for (const peer of peers) {
    const position = peer.latePosition ?? peer.earlyPosition;
    if (position == null || position > 3 || peer.fold === query.fold) continue;
    if (query.fold.length >= 4 && peer.fold.includes(query.fold)) return peer.keyword;
    const headTokens = latinTokens(query.keyword).filter((token) => token.length >= 4);
    const peerTokens = latinTokens(peer.keyword);
    if (headTokens.length > 0 && headTokens.every((token) => peerTokens.includes(token))) {
      return peer.keyword;
    }
  }
  return null;
}

/**
 * 把 28 天逐日列分成前後 14 天，只留下 hold / recover / page1。
 * score 是兩期曝光合計，不是預測點擊。
 */
export function classifyRadarRows(
  rows: readonly GscMetricRow[],
  options?: { now?: Date; siteDrop?: boolean; splitDate?: string },
): { ideas: RadarIdeaDraft[]; siteDrop: boolean; splitDate: string } {
  const splitDate = options?.splitDate ?? radarSplitDate(options?.now ?? new Date());
  const totals = periodImpressionTotals(rows, splitDate);
  const siteDrop = options?.siteDrop ?? isSiteImpressionDrop(totals.early, totals.late);
  const buckets = new Map<
    string,
    ClassifiedQuery & { early: HalfTotals; late: HalfTotals; lastDate: string }
  >();

  for (const row of rows) {
    const display = toDisplayKeyword(row.query);
    if (!isUsableKeywordPhrase(display)) continue;
    const fold = foldKeyword(display);
    if (!fold) continue;
    const impressions = toFiniteNumber(row.impressions);
    const clicks = toFiniteNumber(row.clicks);
    const position = toFiniteNumber(row.position);
    const metricDate = String(row.metric_date ?? '');
    const current = buckets.get(fold) ?? {
      keyword: display,
      fold,
      earlyImpressions: 0,
      earlyClicks: 0,
      earlyPosition: null,
      lateImpressions: 0,
      lateClicks: 0,
      latePosition: null,
      early: emptyHalf(),
      late: emptyHalf(),
      lastDate: '',
    };
    const half = metricDate && metricDate < splitDate ? current.early : current.late;
    half.impressions += impressions;
    half.clicks += clicks;
    half.positionWeighted += position * impressions;
    if (metricDate >= current.lastDate) {
      current.keyword = display;
      current.lastDate = metricDate;
    }
    buckets.set(fold, current);
  }

  const queries: ClassifiedQuery[] = [...buckets.values()].map((bucket) => ({
    keyword: bucket.keyword,
    fold: bucket.fold,
    earlyImpressions: bucket.early.impressions,
    earlyClicks: bucket.early.clicks,
    earlyPosition: halfPosition(bucket.early),
    lateImpressions: bucket.late.impressions,
    lateClicks: bucket.late.clicks,
    latePosition: halfPosition(bucket.late),
  }));

  const drafts: RadarIdeaDraft[] = [];
  for (const query of queries) {
    const action = classifyAction(query, siteDrop);
    if (!action) continue;
    const impressions = query.earlyImpressions + query.lateImpressions;
    const clicks = query.earlyClicks + query.lateClicks;
    const position = query.latePosition ?? query.earlyPosition;
    const earlyObserved = query.earlyImpressions > 0;
    const lateObserved = query.lateImpressions > 0;
    const earlyMetrics = metricsFromTotals(
      query.earlyImpressions,
      query.earlyClicks,
      query.earlyPosition,
    );
    const lateMetrics = metricsFromTotals(
      query.lateImpressions,
      query.lateClicks,
      query.latePosition,
    );
    const related = relatedTopThree(query, queries);
    const reason = [
      action === 'hold' || action === 'recover' || action === 'page1'
        ? describeKeywordReason(action, earlyMetrics, lateMetrics, earlyObserved, lateObserved)
        : '',
      related ? `同站已有排名更前的相近內容：${related}` : '',
    ].filter(Boolean).join('。');
    drafts.push({
      keyword: query.keyword,
      normalized_keyword: normalizeKeywordPhrase(query.keyword),
      source: 'gsc',
      impressions,
      clicks,
      ctr: impressions > 0 ? roundTo(clicks / impressions, 4) : null,
      avg_position: position == null ? null : roundTo(position, 1),
      seed_keyword: null,
      score: roundTo(impressions, 2),
      action,
      parent_keyword: null,
      is_primary: true,
      score_reason: reason,
      target_url: null,
      landing_checked: false,
      early_impressions: query.earlyImpressions,
      early_clicks: query.earlyClicks,
      early_position: query.earlyPosition,
      late_impressions: query.lateImpressions,
      late_clicks: query.lateClicks,
      late_position: query.latePosition,
      early_observed: earlyObserved,
      late_observed: lateObserved,
    });
  }

  for (const idea of drafts) {
    let parent: RadarIdeaDraft | null = null;
    let parentLength = 0;
    for (const other of drafts) {
      if (other === idea || !isRadarParent(other.keyword, idea.keyword)) continue;
      const length = foldKeyword(other.keyword).length;
      if (length > parentLength) {
        parent = other;
        parentLength = length;
      }
    }
    if (parent) {
      idea.parent_keyword = parent.keyword;
      idea.is_primary = false;
    }
  }

  const rank: Record<RadarAction, number> = { hold: 0, recover: 1, page1: 2, discard: 3 };
  drafts.sort((a, b) => {
    const actionDelta = rank[a.action ?? 'discard'] - rank[b.action ?? 'discard'];
    if (actionDelta !== 0) return actionDelta;
    if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
    return b.score - a.score;
  });

  return { ideas: drafts, siteDrop, splitDate };
}

/** hold / recover 的主詞才拿去問搜尋建議，最多 8 個 */
export function radarSuggestSeeds(
  ideas: readonly RadarIdeaDraft[],
  maxSeeds = RADAR_MAX_SEEDS,
): string[] {
  const seeds: string[] = [];
  const seen = new Set<string>();
  for (const idea of ideas) {
    if (seeds.length >= maxSeeds) break;
    if (!idea.is_primary) continue;
    if (idea.action !== 'hold' && idea.action !== 'recover') continue;
    const phrase = toDisplayKeyword(idea.keyword);
    const key = foldKeyword(phrase);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    seeds.push(phrase);
  }
  return seeds;
}

/** 建議詞只掛在主詞下。分數是 0，不跟曝光競爭。 */
export function attachSuggestChildren(
  suggestions: readonly SuggestTermPair[],
  parents: readonly RadarIdeaDraft[],
): RadarIdeaDraft[] {
  const parentByFold = new Map<string, RadarIdeaDraft>();
  for (const parent of parents) {
    if (parent.is_primary && (parent.action === 'hold' || parent.action === 'recover')) {
      parentByFold.set(foldKeyword(parent.keyword), parent);
    }
  }
  const children: RadarIdeaDraft[] = [];
  const seen = new Set<string>();
  for (const pair of suggestions) {
    const display = toDisplayKeyword(pair.keyword);
    if (!isUsableKeywordPhrase(display) || isForeignSuggest(display)) continue;
    const parent = parentByFold.get(foldKeyword(pair.seed));
    if (!parent || !passesSeedGate(display, pair.seed)) continue;
    const key = foldKeyword(display);
    if (!key || seen.has(key) || key === foldKeyword(parent.keyword)) continue;
    seen.add(key);
    children.push({
      keyword: display,
      normalized_keyword: normalizeKeywordPhrase(display),
      source: 'suggest',
      impressions: 0,
      clicks: 0,
      ctr: null,
      avg_position: null,
      seed_keyword: parent.keyword,
      score: 0,
      action: parent.action,
      parent_keyword: parent.keyword,
      is_primary: false,
      score_reason: `由「${parent.keyword}」延伸的相關搜尋詞`,
      target_url: null,
      landing_checked: false,
    });
  }
  return children;
}

/**
 * 雷達不再把候選排進自動寫稿。
 * 查完沒有頁面、查詢失敗、尚未查詢、待核對，都不能憑空結果入隊；
 * 已確認的既有頁只供檢視，同樣不排新稿。
 */
export function canEnqueueRadarIdea(idea: {
  action?: RadarAction | null;
  is_primary?: boolean | null;
  target_url?: string | null;
  landing_checked?: boolean | null;
  source?: RadarIdeaSource | null;
  page_query_status?: 'unchecked' | 'failed' | 'empty' | 'ok' | null;
  page_kind?: 'page' | 'review' | null;
}): boolean {
  if (idea.source === 'suggest') return false;
  if (idea.is_primary === false) return false;
  if (idea.action !== 'hold') return false;
  if (idea.page_kind === 'review') return false;
  if (
    idea.page_query_status === 'empty' ||
    idea.page_query_status === 'failed' ||
    idea.page_query_status === 'unchecked'
  ) {
    return false;
  }
  if (!idea.landing_checked) return false;
  if (!idea.target_url) return false;
  return false;
}
