import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchSearchAnalytics, getGscAccessToken } from "../_shared/google-gsc.ts";
import { loadGscMetrics } from "./gsc-aggregate.ts";
import {
  RADAR_PAGE_PROBE_LIMIT,
  RADAR_RULE_VERSION,
  buildRadarPageRows,
  chooseRadarResource,
  describeKeywordReason,
  isUsableCoverage,
  judgeRadarCoverage,
  landingFieldsForKeyword,
  metricsFromTotals,
  nextProbeKeywords,
  siteTrendFromTotals,
  summarizePageHits,
  type CoverageRecord,
  type PageHit,
  type PageQueryStatus,
  type RadarKeywordEvidence,
  type RadarPageRow,
  type RadarPeriodWindow,
  type RadarRelatedTerm,
  type RadarSiteTrend,
} from "../../../src/lib/seoRadarScope.ts";
import {
  RADAR_SCAN_BUDGET_MS,
  attachSuggestChildren,
  classifyRadarRows,
  isSiteImpressionDrop,
  radarSuggestSeeds,
  type RadarIdeaDraft,
} from "../../../src/lib/seoRadar.ts";
import { fetchSuggestions } from "../_shared/google-suggest.ts";
import {
  detectMarket,
  isRadarMarketCode,
  marketForCode,
  type RadarMarket,
} from "../../../src/lib/seoRadarMarket.ts";

/**
 * 把一次掃描收成「可比較才發佈」的頁面結果。
 * 資料不足時只記下原因，不換掉該站目前的完整結果。
 */

export class RadarFlowError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "RadarFlowError";
    this.status = status;
    this.code = code;
  }
}

export interface RadarSiteRow {
  id: string;
  website_name: string | null;
  domain_url: string | null;
  brand: string | null;
  status: string | null;
  gsc_site_url: string | null;
}

export interface SiteScanOutcome {
  market: RadarMarket;
  gsc_terms: number;
  suggest_terms: number;
  ideas: RadarIdeaDraft[];
  warnings: string[];
  published: boolean;
}

type Db = SupabaseClient;

interface KeywordBundle {
  keywords: RadarKeywordEvidence[];
  children: RadarRelatedTerm[];
  suggestions: RadarRelatedTerm[];
}

function ensure(error: { code?: string; message?: string } | null, context: string): void {
  if (!error) return;
  const code = String(error.code ?? "");
  if (code === "42P01" || code === "PGRST205" || code === "PGRST204") {
    throw new RadarFlowError(500, "schema_missing", "SEO 雷達的資料表尚未建立，請先推送本次 migration");
  }
  throw new RadarFlowError(500, "db_error", `${context}：${error.message ?? "unknown"}`);
}

function asDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function asPages(value: unknown): PageHit[] {
  if (!Array.isArray(value)) return [];
  const pages: PageHit[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { url?: unknown; impressions?: unknown };
    const url = String(row.url ?? "").trim();
    if (!url) continue;
    pages.push({ url, impressions: Math.round(asNumber(row.impressions)) });
  }
  return pages;
}

function asMetrics(value: unknown): RadarKeywordEvidence["early"] {
  const row = (value && typeof value === "object" ? value : {}) as {
    impressions?: unknown;
    clicks?: unknown;
    ctr?: unknown;
    avgPosition?: unknown;
  };
  const impressions = Math.round(asNumber(row.impressions));
  const clicks = Math.round(asNumber(row.clicks));
  const position = row.avgPosition == null || row.avgPosition === ""
    ? null
    : asNumber(row.avgPosition);
  return metricsFromTotals(impressions, clicks, impressions > 0 ? position : null);
}

function asKeyword(value: unknown): RadarKeywordEvidence | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<RadarKeywordEvidence>;
  if (row.action !== "hold" && row.action !== "recover") return null;
  const keyword = String(row.keyword ?? "").trim();
  const normalized = String(row.normalized ?? "").trim();
  if (!keyword || !normalized) return null;
  const queryStatus: PageQueryStatus = row.queryStatus === "ok" ||
      row.queryStatus === "empty" ||
      row.queryStatus === "failed"
    ? row.queryStatus
    : "unchecked";
  const earlyPages = asPages(row.earlyPages);
  const latePages = asPages(row.latePages);
  return {
    keyword,
    normalized,
    action: row.action,
    isPrimary: row.isPrimary !== false,
    early: asMetrics(row.early),
    late: asMetrics(row.late),
    earlyObserved: row.earlyObserved === true,
    lateObserved: row.lateObserved === true,
    reason: String(row.reason ?? ""),
    queryStatus,
    earlyPages,
    latePages,
    earlyTied: row.earlyTied === true,
    lateTied: row.lateTied === true,
  };
}

function asTerms(value: unknown): RadarRelatedTerm[] {
  if (!Array.isArray(value)) return [];
  const terms: RadarRelatedTerm[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { keyword?: unknown; parentKeyword?: unknown };
    const keyword = String(row.keyword ?? "").trim();
    const parentKeyword = String(row.parentKeyword ?? "").trim();
    if (!keyword || !parentKeyword) continue;
    terms.push({ keyword, parentKeyword });
  }
  return terms;
}

function asBundle(value: unknown): KeywordBundle {
  const row = (value && typeof value === "object" ? value : {}) as {
    keywords?: unknown;
    children?: unknown;
    suggestions?: unknown;
  };
  return {
    keywords: Array.isArray(row.keywords)
      ? row.keywords.map(asKeyword).filter((item): item is RadarKeywordEvidence => item != null)
      : [],
    children: asTerms(row.children),
    suggestions: asTerms(row.suggestions),
  };
}

async function loadMappedUrls(db: Db, siteId: string): Promise<string[]> {
  const { data, error } = await db
    .from("gsc_sites")
    .select("site_url")
    .eq("website_profile_id", siteId);
  ensure(error, "讀取 GSC 資源失敗");
  const urls: string[] = [];
  for (const row of (data ?? []) as { site_url: string | null }[]) {
    const siteUrl = (row.site_url ?? "").trim();
    if (siteUrl) urls.push(siteUrl);
  }
  return urls;
}

async function loadLatestCoverage(
  db: Db,
  siteUrl: string,
  report: CoverageRecord["report"],
): Promise<CoverageRecord | null> {
  const { data, error } = await db
    .from("gsc_sync_coverage")
    .select(
      "site_url, report, requested_start, requested_end, observed_start, observed_end, data_state, write_state, truncated",
    )
    .eq("site_url", siteUrl)
    .eq("report", report)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  ensure(error, "讀取同步完整性失敗");
  if (!data) return null;
  const row = data as Record<string, unknown>;
  const requestedStart = asDate(row.requested_start);
  const requestedEnd = asDate(row.requested_end);
  if (!requestedStart || !requestedEnd) return null;
  if (row.data_state !== "final" && row.data_state !== "all") return null;
  if (row.write_state !== "complete" && row.write_state !== "partial") return null;
  const dataState = row.data_state;
  const writeState = row.write_state;
  return {
    siteUrl: String(row.site_url ?? siteUrl),
    report,
    requestedStart,
    requestedEnd,
    observedStart: asDate(row.observed_start),
    observedEnd: asDate(row.observed_end),
    dataState,
    writeState,
    truncated: row.truncated === true,
  };
}

async function loadSiteTotals(
  db: Db,
  siteUrl: string,
  window: RadarPeriodWindow,
): Promise<{ early: number; late: number } | null> {
  const { data, error } = await db
    .from("gsc_site_daily_metrics")
    .select("metric_date, impressions")
    .eq("site_url", siteUrl)
    .gte("metric_date", window.start)
    .lte("metric_date", window.end);
  ensure(error, "讀取站點逐日總表失敗");
  const rows = (data ?? []) as { metric_date: string | null; impressions: number | string | null }[];
  if (rows.length === 0) return null;
  let early = 0;
  let late = 0;
  for (const row of rows) {
    const metricDate = asDate(row.metric_date) ?? "";
    const impressions = asNumber(row.impressions);
    if (metricDate && metricDate < window.lateStart) early += impressions;
    else late += impressions;
  }
  return { early, late };
}

async function clearBuilding(db: Db, siteId: string): Promise<void> {
  const { error } = await db
    .from("seo_radar_scans")
    .delete()
    .eq("website_profile_id", siteId)
    .eq("status", "building");
  ensure(error, "清掉未完成的掃描失敗");
}

async function insertInsufficient(
  db: Db,
  siteId: string,
  runId: string,
  siteUrl: string | null,
  code: string,
  reason: string,
  window: RadarPeriodWindow | null,
  dataThrough: string | null,
): Promise<void> {
  await clearBuilding(db, siteId);
  const { error } = await db.from("seo_radar_scans").insert({
    website_profile_id: siteId,
    run_id: runId,
    gsc_site_url: siteUrl,
    rule_version: RADAR_RULE_VERSION,
    status: "insufficient",
    is_current: false,
    period_start: window?.start ?? null,
    early_end: window?.earlyEnd ?? null,
    late_start: window?.lateStart ?? null,
    period_end: window?.end ?? null,
    data_through: dataThrough,
    site_trend: "unverified",
    block_code: code,
    block_reason: reason,
    warnings: [code],
    page_count: 0,
    review_count: 0,
  });
  ensure(error, "寫入不足掃描失敗");
}

function pagePayload(scanId: string, siteId: string, row: RadarPageRow): Record<string, unknown> {
  return {
    scan_id: scanId,
    website_profile_id: siteId,
    page_key: row.pageKey,
    kind: row.kind,
    url: row.url,
    alternate_url: row.alternateUrl,
    urls: row.urls,
    review_reason: row.reviewReason,
    representative_keyword: row.representativeKeyword,
    reason: row.reason,
    bucket: row.bucket,
    sort_value: row.sortValue,
    sort_index: row.sortIndex,
    early_impressions: row.early.impressions,
    early_clicks: row.early.clicks,
    early_position: row.early.avgPosition,
    late_impressions: row.late.impressions,
    late_clicks: row.late.clicks,
    late_position: row.late.avgPosition,
    early_observed: row.earlyObserved,
    late_observed: row.lateObserved,
    fingerprint: row.fingerprint,
    evidence: row.evidence,
  };
}

async function writePages(db: Db, scanId: string, siteId: string, rows: readonly RadarPageRow[]): Promise<void> {
  if (rows.length > 0) {
    const payload = rows.map((row) => pagePayload(scanId, siteId, row));
    for (let index = 0; index < payload.length; index += 80) {
      const chunk = payload.slice(index, index + 80);
      const { error } = await db
        .from("seo_radar_pages")
        .upsert(chunk, { onConflict: "scan_id,page_key" });
      ensure(error, "寫入頁面結果失敗");
    }
  }

  const { data, error } = await db
    .from("seo_radar_pages")
    .select("page_key")
    .eq("scan_id", scanId);
  ensure(error, "讀取頁面結果失敗");
  const keep = new Set(rows.map((row) => row.pageKey));
  const remove = ((data ?? []) as { page_key: string }[])
    .map((row) => row.page_key)
    .filter((key) => !keep.has(key));
  if (remove.length === 0) return;
  const { error: deleteError } = await db
    .from("seo_radar_pages")
    .delete()
    .eq("scan_id", scanId)
    .in("page_key", remove);
  ensure(deleteError, "清掉過期頁面失敗");
}

async function readCache(
  db: Db,
  siteUrl: string,
  query: string,
  window: RadarPeriodWindow,
): Promise<{ status: "ok" | "empty"; earlyPages: PageHit[]; latePages: PageHit[] } | null> {
  const { data, error } = await db
    .from("seo_radar_page_cache")
    .select("status, early_pages, late_pages")
    .eq("site_url", siteUrl)
    .eq("query", query)
    .eq("early_start", window.start)
    .eq("early_end", window.earlyEnd)
    .eq("late_start", window.lateStart)
    .eq("late_end", window.end)
    .maybeSingle();
  ensure(error, "讀取查頁快取失敗");
  if (!data) return null;
  const row = data as { status?: string; early_pages?: unknown; late_pages?: unknown };
  if (row.status !== "ok" && row.status !== "empty") return null;
  return {
    status: row.status,
    earlyPages: asPages(row.early_pages),
    latePages: asPages(row.late_pages),
  };
}

async function writeCache(
  db: Db,
  siteUrl: string,
  query: string,
  window: RadarPeriodWindow,
  status: "ok" | "empty",
  earlyPages: PageHit[],
  latePages: PageHit[],
): Promise<void> {
  const { error } = await db.from("seo_radar_page_cache").upsert({
    site_url: siteUrl,
    query,
    early_start: window.start,
    early_end: window.earlyEnd,
    late_start: window.lateStart,
    late_end: window.end,
    status,
    early_pages: earlyPages,
    late_pages: latePages,
    fetched_at: new Date().toISOString(),
  }, { onConflict: "site_url,query,early_start,early_end,late_start,late_end" });
  ensure(error, "寫入查頁快取失敗");
}

async function probeKeyword(
  db: Db,
  token: string,
  siteUrl: string,
  keyword: RadarKeywordEvidence,
  window: RadarPeriodWindow,
): Promise<void> {
  const cached = await readCache(db, siteUrl, keyword.keyword, window);
  if (cached) {
    keyword.queryStatus = cached.status;
    keyword.earlyPages = cached.earlyPages;
    keyword.latePages = cached.latePages;
    keyword.earlyTied = summarizePageHits(cached.earlyPages).tied;
    keyword.lateTied = summarizePageHits(cached.latePages).tied;
    return;
  }

  const filter = [{ dimension: "query", operator: "equals", expression: keyword.keyword }];
  try {
    const [earlyRows, lateRows] = await Promise.all([
      fetchSearchAnalytics(token, siteUrl, window.start, window.earlyEnd, ["page"], "final", filter),
      fetchSearchAnalytics(token, siteUrl, window.lateStart, window.end, ["page"], "final", filter),
    ]);
    const early = summarizePageHits(earlyRows.map((row) => ({
      url: String(row.keys[0] ?? ""),
      impressions: row.impressions,
    })));
    const late = summarizePageHits(lateRows.map((row) => ({
      url: String(row.keys[0] ?? ""),
      impressions: row.impressions,
    })));
    const status = early.pages.length === 0 && late.pages.length === 0 ? "empty" : "ok";
    keyword.queryStatus = status;
    keyword.earlyPages = early.pages;
    keyword.latePages = late.pages;
    keyword.earlyTied = early.tied;
    keyword.lateTied = late.tied;
    await writeCache(db, siteUrl, keyword.keyword, window, status, early.pages, late.pages);
  } catch (error) {
    console.error("[seo-radar] page probe:", error);
    keyword.queryStatus = "failed";
    keyword.earlyPages = [];
    keyword.latePages = [];
    keyword.earlyTied = false;
    keyword.lateTied = false;
  }
}

function applyLanding(ideas: RadarIdeaDraft[], keywords: readonly RadarKeywordEvidence[]): void {
  const byNormalized = new Map(keywords.map((keyword) => [keyword.normalized, keyword]));
  for (const idea of ideas) {
    if (idea.source !== "gsc" || idea.is_primary === false) continue;
    const keyword = byNormalized.get(idea.normalized_keyword);
    if (!keyword) continue;
    const fields = landingFieldsForKeyword(keyword);
    idea.target_url = fields.target_url;
    idea.landing_checked = fields.landing_checked;
    idea.page_query_status = fields.page_query_status;
    idea.page_kind = fields.page_kind;
  }
}

async function syncIdeaLanding(
  db: Db,
  siteId: string,
  runId: string | null,
  keywords: readonly RadarKeywordEvidence[],
): Promise<void> {
  for (const keyword of keywords) {
    const fields = landingFieldsForKeyword(keyword);
    let query = db
      .from("seo_keyword_ideas")
      .update({
        target_url: fields.target_url,
        landing_checked: fields.landing_checked,
      })
      .eq("website_profile_id", siteId)
      .eq("normalized_keyword", keyword.normalized);
    if (runId) query = query.eq("run_id", runId);
    const { error } = await query;
    ensure(error, "更新落地頁狀態失敗");
  }
}

function evidenceFromIdeas(ideas: readonly RadarIdeaDraft[]): KeywordBundle {
  const keywords: RadarKeywordEvidence[] = [];
  const children: RadarRelatedTerm[] = [];
  const suggestions: RadarRelatedTerm[] = [];
  for (const idea of ideas) {
    if (idea.source === "suggest" && idea.parent_keyword) {
      suggestions.push({ keyword: idea.keyword, parentKeyword: idea.parent_keyword });
      continue;
    }
    if (idea.is_primary === false && idea.parent_keyword) {
      children.push({ keyword: idea.keyword, parentKeyword: idea.parent_keyword });
      continue;
    }
    if (idea.action !== "hold" && idea.action !== "recover") continue;
    const early = metricsFromTotals(
      idea.early_impressions ?? 0,
      idea.early_clicks ?? 0,
      idea.early_position ?? null,
    );
    const late = metricsFromTotals(
      idea.late_impressions ?? 0,
      idea.late_clicks ?? 0,
      idea.late_position ?? null,
    );
    const earlyObserved = idea.early_observed === true;
    const lateObserved = idea.late_observed === true;
    keywords.push({
      keyword: idea.keyword,
      normalized: idea.normalized_keyword,
      action: idea.action,
      isPrimary: true,
      early,
      late,
      earlyObserved,
      lateObserved,
      reason: idea.score_reason
        ?? describeKeywordReason(idea.action, early, late, earlyObserved, lateObserved),
      queryStatus: "unchecked",
      earlyPages: [],
      latePages: [],
      earlyTied: false,
      lateTied: false,
    });
  }
  return { keywords, children, suggestions };
}

async function probeSelection(
  db: Db,
  siteUrl: string,
  window: RadarPeriodWindow,
  keywords: RadarKeywordEvidence[],
  warnings: string[],
): Promise<void> {
  if (keywords.length === 0) return;
  let token = "";
  try {
    token = await getGscAccessToken(db);
  } catch (error) {
    console.error("[seo-radar] landing token:", error);
    for (const keyword of keywords) keyword.queryStatus = "failed";
    warnings.push("landing_page_unavailable");
    return;
  }
  let failed = false;
  for (const keyword of keywords) {
    await probeKeyword(db, token, siteUrl, keyword, window);
    if (keyword.queryStatus === "failed") failed = true;
  }
  if (failed) warnings.push("landing_page_unavailable");
}

async function publishBundle(
  db: Db,
  site: RadarSiteRow,
  runId: string,
  siteUrl: string,
  window: RadarPeriodWindow,
  siteTrend: RadarSiteTrend,
  warnings: string[],
  bundle: KeywordBundle,
): Promise<void> {
  const rows = buildRadarPageRows({
    keywords: bundle.keywords,
    children: bundle.children,
    suggestions: bundle.suggestions,
    periodStart: window.start,
    periodEnd: window.end,
  });
  await clearBuilding(db, site.id);
  const { data, error } = await db
    .from("seo_radar_scans")
    .insert({
      website_profile_id: site.id,
      run_id: runId,
      gsc_site_url: siteUrl,
      rule_version: RADAR_RULE_VERSION,
      status: "building",
      is_current: false,
      period_start: window.start,
      early_end: window.earlyEnd,
      late_start: window.lateStart,
      period_end: window.end,
      data_through: window.end,
      site_trend: siteTrend,
      warnings,
      page_count: rows.filter((row) => row.kind === "page").length,
      review_count: rows.filter((row) => row.kind === "review").length,
      keyword_evidence: bundle,
    })
    .select("id")
    .single();
  ensure(error, "建立掃描摘要失敗");
  const scanId = String((data as { id: string }).id);
  await writePages(db, scanId, site.id, rows);
  const { error: publishError } = await db.rpc("seo_radar_publish_scan", { p_scan_id: scanId });
  ensure(publishError, "發佈掃描結果失敗");
}

export async function scanSiteForRadar(
  db: Db,
  site: RadarSiteRow,
  marketOverride: unknown,
  limit: number,
  runId: string,
): Promise<SiteScanOutcome> {
  const market = isRadarMarketCode(marketOverride)
    ? marketForCode(marketOverride)
    : detectMarket(site.domain_url);
  const warnings: string[] = [];
  const mapped = await loadMappedUrls(db, site.id);
  const choice = chooseRadarResource({
    explicitUrl: site.gsc_site_url,
    mappedUrls: mapped,
  });
  const queryCoverage = choice.siteUrl
    ? await loadLatestCoverage(db, choice.siteUrl, "query")
    : null;
  const verdict = judgeRadarCoverage({ choice, query: queryCoverage, detailTruncated: false });
  if (!verdict.comparable || !verdict.window || !verdict.siteUrl) {
    await insertInsufficient(
      db,
      site.id,
      runId,
      verdict.siteUrl,
      verdict.code,
      verdict.reason,
      verdict.window,
      verdict.dataThrough,
    );
    warnings.push(verdict.code);
    return { market, gsc_terms: 0, suggest_terms: 0, ideas: [], warnings, published: false };
  }

  // 這次定稿查詢沒有任何詞列時，不用倉庫裡較早的列來補。
  // 那些列可能來自尚未定稿的放寬查詢，不能拿來比較。
  const loaded = queryCoverage?.observedEnd
    ? await loadGscMetrics(db, [verdict.siteUrl], verdict.window.start, verdict.window.end)
    : { rows: [], truncated: false };
  if (loaded.truncated) {
    const blocked = judgeRadarCoverage({ choice, query: queryCoverage, detailTruncated: true });
    await insertInsufficient(
      db,
      site.id,
      runId,
      verdict.siteUrl,
      blocked.code,
      blocked.reason,
      blocked.window ?? verdict.window,
      blocked.dataThrough ?? verdict.dataThrough,
    );
    warnings.push(blocked.code);
    return { market, gsc_terms: 0, suggest_terms: 0, ideas: [], warnings, published: false };
  }

  if (loaded.rows.length === 0) warnings.push("gsc_no_recent_data");

  const siteCoverage = await loadLatestCoverage(db, verdict.siteUrl, "site");
  const siteReady = isUsableCoverage(siteCoverage, verdict.window);
  const totals = siteReady ? await loadSiteTotals(db, verdict.siteUrl, verdict.window) : null;
  const siteTrend = siteTrendFromTotals(siteReady, totals, isSiteImpressionDrop);
  if (siteTrend === "drop") warnings.push("site_impression_drop");
  if (siteTrend === "unverified") warnings.push("site_trend_unverified");

  const classified = classifyRadarRows(loaded.rows, {
    splitDate: verdict.window.lateStart,
    siteDrop: siteTrend === "drop",
  });
  const gscIdeas = classified.ideas;
  if (gscIdeas.length === 0 && loaded.rows.length > 0) warnings.push("gsc_no_terms");

  const seeds = radarSuggestSeeds(gscIdeas);
  const suggest = seeds.length === 0
    ? { terms: [], errors: [] as string[] }
    : await fetchSuggestions(seeds, {
      hl: market.hl,
      gl: market.gl,
      deadline: Date.now() + RADAR_SCAN_BUDGET_MS,
    });
  if (suggest.errors.length > 0) warnings.push("suggest_unavailable");
  const suggestIdeas = attachSuggestChildren(suggest.terms, gscIdeas);
  const rankedIdeas = [...gscIdeas, ...suggestIdeas];
  const ideas = rankedIdeas.slice(0, limit);
  if (
    ideas.length === 0 &&
    !warnings.includes("gsc_no_recent_data") &&
    !warnings.includes("gsc_no_terms")
  ) {
    warnings.push("ideas_empty");
  }

  // 頁面清單用全部達標主詞。候選詞上限只限制寫進關鍵字清單的筆數，
  // 否則曝光高的「維持」詞會把點擊正在減少的詞擠出本期頁面。
  const bundle = evidenceFromIdeas(rankedIdeas);
  const probeTargets = nextProbeKeywords(bundle.keywords, RADAR_PAGE_PROBE_LIMIT);
  await probeSelection(db, verdict.siteUrl, verdict.window, probeTargets, warnings);
  applyLanding(ideas, bundle.keywords);

  await publishBundle(db, site, runId, verdict.siteUrl, verdict.window, siteTrend, warnings, bundle);
  return {
    market,
    gsc_terms: gscIdeas.length,
    suggest_terms: suggestIdeas.length,
    ideas,
    warnings,
    published: true,
  };
}

interface CurrentScan {
  id: string;
  run_id: string | null;
  gsc_site_url: string | null;
  period_start: string | null;
  early_end: string | null;
  late_start: string | null;
  period_end: string | null;
  keyword_evidence: unknown;
}

async function loadCurrentScan(db: Db, siteId: string): Promise<CurrentScan> {
  const { data, error } = await db
    .from("seo_radar_scans")
    .select("id, run_id, gsc_site_url, period_start, early_end, late_start, period_end, keyword_evidence")
    .eq("website_profile_id", siteId)
    .eq("is_current", true)
    .maybeSingle();
  ensure(error, "讀取目前掃描失敗");
  if (!data) throw new RadarFlowError(404, "no_current_scan", "還沒有可檢視的完整結果");
  return data as CurrentScan;
}

function windowFromScan(scan: CurrentScan): RadarPeriodWindow {
  const start = asDate(scan.period_start);
  const earlyEnd = asDate(scan.early_end);
  const lateStart = asDate(scan.late_start);
  const end = asDate(scan.period_end);
  if (!start || !earlyEnd || !lateStart || !end || !scan.gsc_site_url) {
    throw new RadarFlowError(409, "scan_incomplete", "目前結果缺少日期或資源，請重新掃描");
  }
  return { start, earlyEnd, lateStart, end };
}

export async function probeCurrentPages(db: Db, siteId: string): Promise<{ probed: number }> {
  const scan = await loadCurrentScan(db, siteId);
  const window = windowFromScan(scan);
  const bundle = asBundle(scan.keyword_evidence);
  const unchecked = nextProbeKeywords(bundle.keywords, RADAR_PAGE_PROBE_LIMIT, ["unchecked"]);
  const pending = unchecked.length > 0
    ? unchecked
    : nextProbeKeywords(bundle.keywords, RADAR_PAGE_PROBE_LIMIT, ["failed"]);
  if (pending.length === 0) return { probed: 0 };
  const warnings: string[] = [];
  await probeSelection(db, scan.gsc_site_url!, window, pending, warnings);
  const rows = buildRadarPageRows({
    ...bundle,
    periodStart: window.start,
    periodEnd: window.end,
  });
  await writePages(db, scan.id, siteId, rows);
  const { error } = await db
    .from("seo_radar_scans")
    .update({
      keyword_evidence: bundle,
      page_count: rows.filter((row) => row.kind === "page").length,
      review_count: rows.filter((row) => row.kind === "review").length,
    })
    .eq("id", scan.id);
  ensure(error, "更新掃描證據失敗");
  await syncIdeaLanding(db, siteId, scan.run_id, pending);
  return { probed: pending.length };
}

export async function reviewCurrentPage(
  db: Db,
  siteId: string,
  pageKey: string,
): Promise<{ page_key: string }> {
  const key = pageKey.trim();
  if (!key) throw new RadarFlowError(400, "invalid_request", "缺少 page_key");
  const scan = await loadCurrentScan(db, siteId);
  const { data, error } = await db
    .from("seo_radar_pages")
    .select("page_key, fingerprint, evidence")
    .eq("scan_id", scan.id)
    .eq("page_key", key)
    .maybeSingle();
  ensure(error, "讀取頁面失敗");
  if (!data) throw new RadarFlowError(404, "page_not_found", "這個頁面不在目前結果裡");
  const page = data as { page_key: string; fingerprint: string; evidence: unknown };
  const evidence = asBundle(page.evidence);
  const snapshot = {
    keywords: evidence.keywords.filter((keyword) => keyword.isPrimary).map((keyword) => ({
      normalized: keyword.normalized,
      latePosition: keyword.late.avgPosition,
      lateClicks: keyword.late.clicks,
    })),
  };
  const { error: reviewError } = await db.from("seo_radar_page_reviews").upsert({
    website_profile_id: siteId,
    page_key: key,
    fingerprint: page.fingerprint,
    snapshot,
    reviewed_at: new Date().toISOString(),
  }, { onConflict: "website_profile_id,page_key" });
  ensure(reviewError, "記錄已檢視失敗");
  return { page_key: key };
}

export async function setPrimaryResource(
  db: Db,
  siteId: string,
  siteUrl: string,
): Promise<{ gsc_site_url: string }> {
  const next = siteUrl.trim();
  if (!next) throw new RadarFlowError(400, "invalid_request", "缺少 gsc_site_url");
  const mapped = await loadMappedUrls(db, siteId);
  if (!mapped.includes(next)) {
    throw new RadarFlowError(400, "invalid_resource", "這個資源不在站點的 Search Console 對映裡");
  }
  const { error } = await db
    .from("webandsystem_list")
    .update({ gsc_site_url: next })
    .eq("id", siteId);
  ensure(error, "設定主資源失敗");
  return { gsc_site_url: next };
}
