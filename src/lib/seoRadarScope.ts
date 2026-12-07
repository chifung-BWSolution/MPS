/**
 * SEO 雷達 v2 · 資料範圍、兩期指標、頁面歸組（純函式）
 *
 * 前端與 Edge Function 都直接 import。不可用 `@/` alias，也不可用 I/O。
 * 分類門檻仍在 `seoRadar.ts`；這裡只負責「同一組輸入如何解釋、如何歸到頁」。
 */

export const RADAR_RULE_VERSION = 'seo-radar-pages-2026-12-02';
export const RADAR_PAGE_PROBE_LIMIT = 12;
/** 與 gsc-aggregate 的 40 頁 × 1000 列一致 */
export const RADAR_DETAIL_ROW_CAP = 40_000;
export const RADAR_UNOBSERVED_LABEL = '本期未觀測到';

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface RadarPeriodWindow {
  /** 含當日，前期第一天 */
  start: string;
  /** 含當日，前期最後一天 */
  earlyEnd: string;
  /** 含當日，本期第一天。早於這一天的列屬於前期。 */
  lateStart: string;
  /** 含當日，資料截止日 */
  end: string;
}

export interface PeriodMetrics {
  impressions: number;
  clicks: number;
  /** 總點擊 / 總曝光。曝光為 0 時是 null，畫面顯示「—」。 */
  ctr: number | null;
  /** 曝光加權平均排名，顯示到 1 位小數。曝光為 0 時是 null。 */
  avgPosition: number | null;
}

export type PageQueryStatus = 'unchecked' | 'failed' | 'empty' | 'ok';
export type ReviewReason = 'replaced' | 'tie' | 'one_period' | 'empty' | 'failed' | 'unchecked';
export type RadarPageBucket = 'recover_clicks' | 'hold_impressions' | 'review';
export type RadarSiteTrend = 'ok' | 'drop' | 'unverified';

export interface CoverageRecord {
  siteUrl: string;
  report: 'query' | 'site' | 'page';
  requestedStart: string;
  requestedEnd: string;
  observedStart: string | null;
  observedEnd: string | null;
  dataState: 'final' | 'all';
  writeState: 'complete' | 'partial';
  truncated: boolean;
}

export interface RadarResourceChoice {
  status: 'ready' | 'unbound' | 'choose';
  siteUrl: string | null;
  options: string[];
}

export type CoverageCode =
  | 'ok'
  | 'no_resource'
  | 'choose_resource'
  | 'no_final_sync'
  | 'missing_period'
  | 'provisional'
  | 'partial_write'
  | 'truncated';

export interface CoverageVerdict {
  comparable: boolean;
  code: CoverageCode;
  reason: string;
  window: RadarPeriodWindow | null;
  dataThrough: string | null;
  siteUrl: string | null;
}

export interface PageHit {
  url: string;
  impressions: number;
}

export interface RadarKeywordEvidence {
  keyword: string;
  normalized: string;
  action: 'hold' | 'recover';
  isPrimary: boolean;
  early: PeriodMetrics;
  late: PeriodMetrics;
  earlyObserved: boolean;
  lateObserved: boolean;
  reason: string;
  queryStatus: PageQueryStatus;
  earlyPages: PageHit[];
  latePages: PageHit[];
  earlyTied: boolean;
  lateTied: boolean;
}

export interface RadarRelatedTerm {
  keyword: string;
  parentKeyword: string;
}

export interface RadarPageEvidence {
  keywords: RadarKeywordEvidence[];
  children: RadarRelatedTerm[];
  suggestions: RadarRelatedTerm[];
}

export interface RadarPageRow {
  pageKey: string;
  kind: 'page' | 'review';
  url: string | null;
  alternateUrl: string | null;
  urls: string[];
  reviewReason: ReviewReason | null;
  representativeKeyword: string;
  reason: string;
  bucket: RadarPageBucket;
  sortValue: number;
  sortIndex: number;
  early: PeriodMetrics;
  late: PeriodMetrics;
  earlyObserved: boolean;
  lateObserved: boolean;
  fingerprint: string;
  evidence: RadarPageEvidence;
}

export interface ReviewedKeywordSnapshot {
  normalized: string;
  latePosition: number | null;
  lateClicks: number;
}

const COVERAGE_REASON: Record<CoverageCode, string> = {
  ok: '',
  no_resource: '此站點尚未綁定 Google Search Console 資源。',
  choose_resource: '此站點有多個 Search Console 資源，請先選擇主資源。重疊資源不會合併計算。',
  no_final_sync: '還沒有這個資源的最終同步資料，暫時不能比較前後兩期。',
  missing_period: '已同步的日期沒有蓋過完整的 28 日，暫時不能比較前後兩期。',
  provisional: '最近的同步含有尚未定稿的資料，暫時不能比較前後兩期。',
  partial_write: '同步只寫入了部分明細，暫時不能比較前後兩期。',
  truncated: '搜尋詞明細超過讀取上限，結果不完整，暫時不能比較前後兩期。',
};

export const REVIEW_REASON_LABEL: Record<ReviewReason, string> = {
  replaced: '兩期曝光最高的頁面不同',
  tie: '同一期有並列的最高曝光頁',
  one_period: '只有一期有頁面紀錄',
  empty: '查完沒有頁面，請人工核對',
  failed: '落地頁查詢失敗',
  unchecked: '尚未查詢落地頁',
};

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function shiftIsoDate(iso: string, days: number): string | null {
  if (!ISO_DATE.test(iso)) return null;
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** 含截止日在內的 28 個日曆日，前後各 14 天。 */
export function radarPeriodsFromEnd(dataThrough: string, windowDays = 28): RadarPeriodWindow | null {
  const days = Math.max(2, Math.floor(windowDays));
  if (days % 2 !== 0) return null;
  const end = dataThrough;
  const start = shiftIsoDate(end, -(days - 1));
  if (!start) return null;
  const half = days / 2;
  const lateStart = shiftIsoDate(start, half);
  const earlyEnd = shiftIsoDate(start, half - 1);
  if (!lateStart || !earlyEnd) return null;
  return { start, earlyEnd, lateStart, end };
}

export function formatRadarCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value));
}

export function formatRadarPosition(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return value.toFixed(1);
}

/** 由點擊與曝光重算，避免用事先四捨五入的 CTR 對不上總數。 */
export function formatRadarCtr(clicks: number, impressions: number): string {
  if (!Number.isFinite(impressions) || impressions <= 0) return '—';
  if (!Number.isFinite(clicks)) return '—';
  return `${((clicks / impressions) * 100).toFixed(1)}%`;
}

export function metricsFromTotals(
  impressions: number,
  clicks: number,
  avgPosition: number | null,
): PeriodMetrics {
  const safeImpressions = Number.isFinite(impressions) ? impressions : 0;
  const safeClicks = Number.isFinite(clicks) ? clicks : 0;
  if (safeImpressions <= 0) {
    return {
      impressions: 0,
      clicks: Math.round(safeClicks),
      ctr: null,
      avgPosition: null,
    };
  }
  return {
    impressions: Math.round(safeImpressions),
    clicks: Math.round(safeClicks),
    ctr: roundTo(safeClicks / safeImpressions, 4),
    avgPosition: avgPosition == null || !Number.isFinite(avgPosition) ? null : roundTo(avgPosition, 1),
  };
}

function looseKey(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function uniqueStrings(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = (value ?? '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

export function chooseRadarResource(input: {
  explicitUrl?: string | null;
  mappedUrls?: readonly string[];
}): RadarResourceChoice {
  const explicit = (input.explicitUrl ?? '').trim();
  const options = uniqueStrings(input.mappedUrls ?? []).sort((a, b) => a.localeCompare(b));
  if (explicit) return { status: 'ready', siteUrl: explicit, options };
  if (options.length === 1) return { status: 'ready', siteUrl: options[0], options };
  if (options.length === 0) return { status: 'unbound', siteUrl: null, options };
  return { status: 'choose', siteUrl: null, options };
}

export function rangeCoversWindow(
  requestedStart: string,
  requestedEnd: string,
  window: RadarPeriodWindow,
): boolean {
  return requestedStart <= window.start && requestedEnd >= window.end;
}

export function isUsableCoverage(
  record: CoverageRecord | null,
  window: RadarPeriodWindow,
): boolean {
  if (!record) return false;
  if (record.dataState !== 'final') return false;
  if (record.writeState !== 'complete') return false;
  if (record.truncated) return false;
  if (!record.observedEnd) return false;
  return rangeCoversWindow(record.requestedStart, record.requestedEnd, window);
}

function verdict(
  code: CoverageCode,
  extra?: Partial<Pick<CoverageVerdict, 'window' | 'dataThrough' | 'siteUrl'>>,
): CoverageVerdict {
  return {
    comparable: code === 'ok',
    code,
    reason: COVERAGE_REASON[code],
    window: extra?.window ?? null,
    dataThrough: extra?.dataThrough ?? null,
    siteUrl: extra?.siteUrl ?? null,
  };
}

/**
 * 判斷這次能不能拿兩期來比。
 * 低流量詞某天沒有列，不在這裡判斷：只要同步範圍已查完，缺的是「該詞那天沒曝光」，不是缺期。
 */
export function judgeRadarCoverage(input: {
  choice: RadarResourceChoice;
  query: CoverageRecord | null;
  detailTruncated?: boolean;
}): CoverageVerdict {
  if (input.choice.status === 'unbound') return verdict('no_resource');
  if (input.choice.status === 'choose') {
    return verdict('choose_resource', { siteUrl: null });
  }
  const siteUrl = input.choice.siteUrl;
  const query = input.query;
  if (!query) return verdict('no_final_sync', { siteUrl });
  if (query.dataState !== 'final') return verdict('provisional', { siteUrl });
  if (query.writeState !== 'complete') return verdict('partial_write', { siteUrl });
  if (query.truncated) return verdict('truncated', { siteUrl });
  // 定稿且已寫完、但一個詞列都沒有：截止日用這次請求的結束日。
  // 這是「這段期間沒有曝光」，不是沒有同步。
  const dataThrough = query.observedEnd ?? query.requestedEnd;
  if (!dataThrough) return verdict('no_final_sync', { siteUrl });
  const window = radarPeriodsFromEnd(dataThrough);
  if (!window) return verdict('no_final_sync', { siteUrl, dataThrough });
  if (!rangeCoversWindow(query.requestedStart, query.requestedEnd, window)) {
    return verdict('missing_period', { siteUrl, dataThrough, window });
  }
  if (input.detailTruncated) return verdict('truncated', { siteUrl, dataThrough, window });
  return verdict('ok', { siteUrl, dataThrough, window });
}

export function siteTrendFromTotals(
  coverageReady: boolean,
  totals: { early: number; late: number } | null,
  isDrop: (early: number, late: number) => boolean,
): RadarSiteTrend {
  if (!coverageReady || !totals) return 'unverified';
  return isDrop(totals.early, totals.late) ? 'drop' : 'ok';
}

function impressionClause(
  early: PeriodMetrics,
  late: PeriodMetrics,
  earlyObserved: boolean,
  lateObserved: boolean,
): string {
  if (!earlyObserved && !lateObserved) return RADAR_UNOBSERVED_LABEL;
  if (!lateObserved) {
    return `曝光前期 ${formatRadarCount(early.impressions)}；${RADAR_UNOBSERVED_LABEL}`;
  }
  if (!earlyObserved) return `前期未觀測到；曝光本期 ${formatRadarCount(late.impressions)}`;
  if (late.impressions > early.impressions) {
    return `曝光由 ${formatRadarCount(early.impressions)} 增至 ${formatRadarCount(late.impressions)}`;
  }
  if (late.impressions < early.impressions) {
    return `曝光由 ${formatRadarCount(early.impressions)} 降至 ${formatRadarCount(late.impressions)}`;
  }
  return `曝光維持 ${formatRadarCount(early.impressions)}`;
}

function rankClause(
  early: PeriodMetrics,
  late: PeriodMetrics,
  earlyObserved: boolean,
  lateObserved: boolean,
): string {
  if (!lateObserved || late.avgPosition == null) {
    if (earlyObserved && early.avgPosition != null) {
      return `平均排名前期 ${formatRadarPosition(early.avgPosition)}；${RADAR_UNOBSERVED_LABEL}`;
    }
    return RADAR_UNOBSERVED_LABEL;
  }
  if (!earlyObserved || early.avgPosition == null) {
    return `前期未觀測到；本期平均排名 ${formatRadarPosition(late.avgPosition)}`;
  }
  const from = formatRadarPosition(early.avgPosition);
  const to = formatRadarPosition(late.avgPosition);
  if (late.avgPosition > early.avgPosition) return `平均排名由 ${from} 降至 ${to}`;
  if (late.avgPosition < early.avgPosition) return `平均排名由 ${from} 升至 ${to}`;
  return `平均排名維持 ${from}`;
}

/** 理由只引用觸發這條規則的數字。排名數字變大是「降至」。 */
export function describeKeywordReason(
  action: 'hold' | 'recover' | 'page1',
  early: PeriodMetrics,
  late: PeriodMetrics,
  earlyObserved: boolean,
  lateObserved: boolean,
): string {
  if (action === 'page1' && earlyObserved && lateObserved && early.avgPosition != null && late.avgPosition != null) {
    return `兩期平均排名均在前十（前期 ${formatRadarPosition(early.avgPosition)}、本期 ${formatRadarPosition(late.avgPosition)}）`;
  }
  if (action === 'hold' && earlyObserved && lateObserved && early.avgPosition != null && late.avgPosition != null) {
    return `兩期平均排名均在 8–20（前期 ${formatRadarPosition(early.avgPosition)}、本期 ${formatRadarPosition(late.avgPosition)}）；${impressionClause(early, late, earlyObserved, lateObserved)}`;
  }
  if (!lateObserved || !earlyObserved) {
    return [rankClause(early, late, earlyObserved, lateObserved), impressionClause(early, late, earlyObserved, lateObserved)]
      .filter((part, index, all) => part && all.indexOf(part) === index)
      .join('；');
  }
  return `${rankClause(early, late, earlyObserved, lateObserved)}；${impressionClause(early, late, earlyObserved, lateObserved)}`;
}

export function formatRadarPeriod(window: RadarPeriodWindow): string {
  return `前期 ${window.start} 至 ${window.earlyEnd}；本期 ${window.lateStart} 至 ${window.end}`;
}

export function summarizePageHits(rows: readonly { url: string; impressions: number }[]): {
  pages: PageHit[];
  tied: boolean;
} {
  const byUrl = new Map<string, number>();
  for (const row of rows) {
    const url = row.url.trim();
    if (!url) continue;
    const impressions = Number.isFinite(row.impressions) ? row.impressions : 0;
    byUrl.set(url, (byUrl.get(url) ?? 0) + Math.max(0, impressions));
  }
  const sorted = [...byUrl.entries()]
    .map(([url, impressions]) => ({ url, impressions: Math.round(impressions) }))
    .sort((a, b) => b.impressions - a.impressions || a.url.localeCompare(b.url));
  const top = sorted[0]?.impressions ?? 0;
  const tied = top > 0 && sorted.filter((row) => row.impressions === top).length > 1;
  return { pages: sorted.slice(0, 2), tied };
}

export function assignKeywordPages(keyword: RadarKeywordEvidence):
  | { kind: 'page'; url: string }
  | { kind: 'review'; reason: ReviewReason; urls: string[] } {
  if (keyword.queryStatus === 'unchecked') return { kind: 'review', reason: 'unchecked', urls: [] };
  if (keyword.queryStatus === 'failed') return { kind: 'review', reason: 'failed', urls: [] };
  if (keyword.queryStatus === 'empty') return { kind: 'review', reason: 'empty', urls: [] };

  const earlyTop = keyword.earlyPages[0] ?? null;
  const lateTop = keyword.latePages[0] ?? null;
  if (!earlyTop && !lateTop) return { kind: 'review', reason: 'empty', urls: [] };
  if (!earlyTop || !lateTop) {
    return {
      kind: 'review',
      reason: 'one_period',
      urls: uniqueStrings([earlyTop?.url, lateTop?.url]),
    };
  }
  const urls = uniqueStrings([
    earlyTop.url,
    lateTop.url,
    keyword.earlyPages[1]?.url,
    keyword.latePages[1]?.url,
  ]);
  if (keyword.earlyTied || keyword.lateTied) return { kind: 'review', reason: 'tie', urls };
  if (earlyTop.url !== lateTop.url) {
    return { kind: 'review', reason: 'replaced', urls: uniqueStrings([earlyTop.url, lateTop.url]) };
  }
  return { kind: 'page', url: earlyTop.url };
}

export function landingFieldsForKeyword(keyword: RadarKeywordEvidence): {
  target_url: string | null;
  landing_checked: boolean;
  page_kind: 'page' | 'review';
  page_query_status: PageQueryStatus;
} {
  const assignment = assignKeywordPages(keyword);
  const checked = keyword.queryStatus === 'ok' || keyword.queryStatus === 'empty';
  return {
    target_url: assignment.kind === 'page' ? assignment.url : null,
    landing_checked: checked,
    page_kind: assignment.kind,
    page_query_status: keyword.queryStatus,
  };
}

function clickLoss(keyword: RadarKeywordEvidence): number {
  if (keyword.action !== 'recover' || !keyword.earlyObserved || !keyword.lateObserved) return 0;
  return Math.max(0, keyword.early.clicks - keyword.late.clicks);
}

function termsFor(
  keywords: readonly RadarKeywordEvidence[],
  terms: readonly RadarRelatedTerm[],
): RadarRelatedTerm[] {
  const parents = new Set(keywords.map((keyword) => looseKey(keyword.keyword)));
  return terms
    .filter((term) => parents.has(looseKey(term.parentKeyword)))
    .sort((a, b) => a.keyword.localeCompare(b.keyword) || a.parentKeyword.localeCompare(b.parentKeyword));
}

export function pageFingerprint(input: {
  pageKey: string;
  periodStart: string;
  periodEnd: string;
  keywords: readonly RadarKeywordEvidence[];
}): string {
  const keywords = [...input.keywords].sort((a, b) => a.normalized.localeCompare(b.normalized));
  return JSON.stringify({
    v: RADAR_RULE_VERSION,
    page: input.pageKey,
    start: input.periodStart,
    end: input.periodEnd,
    keywords: keywords.map((keyword) => ({
      n: keyword.normalized,
      a: keyword.action,
      ei: keyword.early.impressions,
      ec: keyword.early.clicks,
      ep: keyword.early.avgPosition,
      li: keyword.late.impressions,
      lc: keyword.late.clicks,
      lp: keyword.late.avgPosition,
      eo: keyword.earlyObserved,
      lo: keyword.lateObserved,
      qs: keyword.queryStatus,
      eu: keyword.earlyPages.map((page) => [page.url, page.impressions]),
      lu: keyword.latePages.map((page) => [page.url, page.impressions]),
      et: keyword.earlyTied,
      lt: keyword.lateTied,
    })),
  });
}

function representativeOf(bucket: RadarPageBucket, keywords: readonly RadarKeywordEvidence[]): RadarKeywordEvidence {
  const sorted = [...keywords].sort((a, b) => {
    if (bucket === 'recover_clicks') {
      const loss = clickLoss(b) - clickLoss(a);
      if (loss !== 0) return loss;
    }
    const impressions = (b.lateObserved ? b.late.impressions : 0) - (a.lateObserved ? a.late.impressions : 0);
    if (impressions !== 0) return impressions;
    return a.keyword.localeCompare(b.keyword);
  });
  return sorted[0];
}

export function buildRadarPageRows(input: {
  keywords: readonly RadarKeywordEvidence[];
  children?: readonly RadarRelatedTerm[];
  suggestions?: readonly RadarRelatedTerm[];
  periodStart: string;
  periodEnd: string;
}): RadarPageRow[] {
  const groups = new Map<string, {
    pageKey: string;
    kind: 'page' | 'review';
    url: string | null;
    alternateUrl: string | null;
    urls: string[];
    reviewReason: ReviewReason | null;
    keywords: RadarKeywordEvidence[];
  }>();

  for (const keyword of input.keywords) {
    if (!keyword.isPrimary) continue;
    if (keyword.action !== 'hold' && keyword.action !== 'recover') continue;
    const assignment = assignKeywordPages(keyword);
    if (assignment.kind === 'page') {
      const pageKey = `page:${assignment.url}`;
      const current = groups.get(pageKey) ?? {
        pageKey,
        kind: 'page' as const,
        url: assignment.url,
        alternateUrl: null,
        urls: [assignment.url],
        reviewReason: null,
        keywords: [],
      };
      current.keywords.push(keyword);
      groups.set(pageKey, current);
      continue;
    }
    const pageKey = `review:${keyword.normalized}`;
    const urls = assignment.urls;
    groups.set(pageKey, {
      pageKey,
      kind: 'review',
      url: urls[0] ?? null,
      alternateUrl: urls[1] ?? null,
      urls,
      reviewReason: assignment.reason,
      keywords: [keyword],
    });
  }

  const rows: RadarPageRow[] = [];
  for (const group of groups.values()) {
    const loss = group.keywords.reduce((sum, keyword) => sum + clickLoss(keyword), 0);
    const bucket: RadarPageBucket = group.kind === 'review'
      ? 'review'
      : loss > 0
        ? 'recover_clicks'
        : 'hold_impressions';
    const sortValue = bucket === 'recover_clicks'
      ? loss
      : bucket === 'hold_impressions'
        ? group.keywords.reduce((sum, keyword) => sum + (keyword.lateObserved ? keyword.late.impressions : 0), 0)
        : 0;
    const representative = representativeOf(bucket, group.keywords);
    const prefix = group.reviewReason ? `${REVIEW_REASON_LABEL[group.reviewReason]}。` : '';
    const evidence: RadarPageEvidence = {
      keywords: [...group.keywords].sort((a, b) => a.keyword.localeCompare(b.keyword)),
      children: termsFor(group.keywords, input.children ?? []),
      suggestions: termsFor(group.keywords, input.suggestions ?? []),
    };
    rows.push({
      pageKey: group.pageKey,
      kind: group.kind,
      url: group.url,
      alternateUrl: group.alternateUrl,
      urls: group.urls,
      reviewReason: group.reviewReason,
      representativeKeyword: representative.keyword,
      reason: `${prefix}${representative.reason}`,
      bucket,
      sortValue,
      sortIndex: 0,
      early: representative.early,
      late: representative.late,
      earlyObserved: representative.earlyObserved,
      lateObserved: representative.lateObserved,
      fingerprint: pageFingerprint({
        pageKey: group.pageKey,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        keywords: group.keywords,
      }),
      evidence,
    });
  }

  const bucketRank: Record<RadarPageBucket, number> = {
    recover_clicks: 0,
    hold_impressions: 1,
    review: 2,
  };
  rows.sort((a, b) => {
    const bucketDelta = bucketRank[a.bucket] - bucketRank[b.bucket];
    if (bucketDelta !== 0) return bucketDelta;
    if (a.sortValue !== b.sortValue) return b.sortValue - a.sortValue;
    return a.pageKey.localeCompare(b.pageKey);
  });
  rows.forEach((row, index) => {
    row.sortIndex = index;
  });
  return rows;
}

export function shouldShowAfterReview(
  page: {
    fingerprint: string;
    evidence: { keywords: readonly RadarKeywordEvidence[] } | null;
  },
  review: { fingerprint: string; keywords: readonly ReviewedKeywordSnapshot[] } | null,
): boolean {
  if (!review) return true;
  if (review.fingerprint === page.fingerprint) return false;
  const keywords = (page.evidence?.keywords ?? []).filter((keyword) => keyword.isPrimary);
  if (keywords.length === 0) return true;
  const previous = new Map(review.keywords.map((keyword) => [keyword.normalized, keyword]));
  for (const keyword of keywords) {
    const prior = previous.get(keyword.normalized);
    if (!prior) return true;
    const worse = keyword.late.avgPosition != null
      && prior.latePosition != null
      && keyword.late.avgPosition > prior.latePosition;
    const fewerClicks = keyword.lateObserved && keyword.late.clicks < prior.lateClicks;
    if (worse && fewerClicks) return true;
  }
  return false;
}

/** 先查會排到清單前面的詞：有點擊損失的下滑詞，其次是近期曝光高的詞。 */
export function prioritizeProbeKeywords<T extends RadarKeywordEvidence>(keywords: readonly T[]): T[] {
  return [...keywords].sort((a, b) => {
    const lossA = a.action === 'recover' && a.earlyObserved && a.lateObserved
      ? Math.max(0, a.early.clicks - a.late.clicks)
      : 0;
    const lossB = b.action === 'recover' && b.earlyObserved && b.lateObserved
      ? Math.max(0, b.early.clicks - b.late.clicks)
      : 0;
    if (lossA !== lossB) return lossB - lossA;
    const impressionsA = a.lateObserved ? a.late.impressions : 0;
    const impressionsB = b.lateObserved ? b.late.impressions : 0;
    if (impressionsA !== impressionsB) return impressionsB - impressionsA;
    return a.keyword.localeCompare(b.keyword) || a.normalized.localeCompare(b.normalized);
  });
}

export function nextProbeKeywords(
  keywords: readonly RadarKeywordEvidence[],
  limit = RADAR_PAGE_PROBE_LIMIT,
  statuses: readonly PageQueryStatus[] = ['unchecked'],
): RadarKeywordEvidence[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  const wanted = new Set(statuses);
  return prioritizeProbeKeywords(keywords)
    .filter((keyword) => keyword.isPrimary && wanted.has(keyword.queryStatus))
    .slice(0, safeLimit);
}

export function selectProbeKeywords<T extends {
  keyword: string;
  action?: string | null;
  isPrimary?: boolean;
  is_primary?: boolean | null;
  source?: string | null;
}>(ideas: readonly T[], limit = RADAR_PAGE_PROBE_LIMIT): T[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  const selected: T[] = [];
  for (const idea of ideas) {
    if (selected.length >= safeLimit) break;
    if (idea.source === 'suggest') continue;
    if (idea.isPrimary === false || idea.is_primary === false) continue;
    if (idea.action !== 'hold' && idea.action !== 'recover') continue;
    selected.push(idea);
  }
  return selected;
}
