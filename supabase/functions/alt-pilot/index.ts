/**
 * ALT 助手 · Edge Function（v2）
 *
 * Actions:
 *   discover        抓 sitemap，列出頁面
 *   diagnose_site   逐跳診斷：redirect 鏈、HTTP、DNS／TLS、bytes、renderer 需求
 *   analyze         抓頁 + 解析（可分頁窗口），寫 alt_runs / alt_suggestions
 *   generate        GrokBot 批次生成 ALT（引用頁面／局部證據與關鍵詞候選）
 *   regenerate      單張重生成
 *   verify          重新抓頁，比對已批准 ALT 是否已寫回
 *   delete_run      刪除一次分析（管理員）
 *   list_site_targets / save_site_target   站點連線與同步設定
 *   preflight_sync  只讀預檢（目標物件、before/after、衝突、不支援）
 *   sync_approved   明確確認後寫入 + 每頁一次 Publish
 *   retry_sync_item 逐項重試（重新驗 baseline）
 *   verify_sync     平台讀回 + 公開頁驗證（分開記錄）
 *   sync_job        讀取同步批次與項目
 *
 * 契約：{ ok: true, data } / { ok: false, code, error }
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { analyzePage, summarizeHtml } from "../../../src/lib/altPageParser.ts";
import {
  AltModelParseError,
} from "../../../src/lib/altPrompt.ts";
import { combineIssues } from "../../../src/lib/altQuality.ts";
import { hostMatches, hostOf, normalizeAssetUrl, normalizeHost, normalizePageUrl } from "../../../src/lib/altUrl.ts";
import { isSitemapUrl, parseSitemap } from "../../../src/lib/altSitemap.ts";
import { normalizeForCompare, normalizeWhitespace, truncateText } from "../../../src/lib/altText.ts";
import {
  ALT_ANALYZE_WINDOW_DEFAULT,
  ALT_ANALYZE_WINDOW_MAX,
  ALT_SYNC_MIGRATION_FILE,
  DEFAULT_ALT_SETTINGS,
  type AltAnalyzeResponse,
  type AltDiagnoseResult,
  type AltDiagnoseHop,
  type AltImageCandidate,
  type AltImageLocation,
  type AltKeywordCandidate,
  type AltPageContext,
  type AltPlatformMappingStatus,
  type AltPlatformMeta,
  type AltRisk,
  type AltRunRow,
  type AltSettingsRow,
  type AltSiteTargetRow,
  type AltSuggestionDraft,
  type AltSuggestionRow,
  type AltUsageSummary,
  type AltVerifyResult,
} from "../../../src/lib/altTypes.ts";
import {
  canManageAltPilot,
} from "../../../src/lib/altPermissions.ts";
import { resolveAccessRole } from "../../../src/lib/pagePermissionRoles.ts";
import { isAltQuotaExceeded } from "../../../src/lib/altQuota.ts";
import { buildBaselineHash, buildImageKey } from "../../../src/lib/altHash.ts";
import {
  buildKeywordCandidates,
  candidateIds,
  pickPrimaryKeyword,
  siteVocabulary,
} from "../../../src/lib/altKeywords.ts";
import {
  detectPlatformFromHtml,
  failureClassOf,
  failureSuggestions,
  looksLikeJsShell,
} from "../../../src/lib/altDiagnostics.ts";
import { extractPlatformMeta } from "../../../src/lib/altPlatformMeta.ts";
import { normalizePlatform, normalizeSiteTarget, resolveSiteAllowedHosts } from "../../../src/lib/altSiteTargets.ts";
import {
  AltFetchError,
  diagnoseSite,
  extractBearerToken,
  fetchPageHtml,
  fetchSitemapText,
  resolveHtmlByteLimit,
  sha256Hex,
} from "./guard.ts";
import { rendererConfigured, renderPage } from "./renderer.ts";
import { AltProviderError, type ProviderResult } from "./providers.ts";
import { runGrokbotSeoBatch } from "./grokbotSeo.ts";
import { executeGrokbotFill, getGrokbotStatus, getGrokbotTask, recordGrokbotTaskResult } from "./grokbotFill.ts";
import { importShopifyCredentials } from "./shopifyCredentialImport.ts";
import { buildLocalEvidence, normalizeLocalEvidenceList } from "../../../src/lib/altEvidence.ts";
import {
  AltSyncRequestError,
  altSyncSchemaReady,
  loadSiteTargetById,
  loadSiteTargets,
  resolveSiteTargetForRun,
  saveSiteTarget,
} from "./siteTargetStore.ts";
import {
  buildPreflight,
  executeSync,
  loadJobBundle,
  retrySyncItem,
  verifySync,
} from "./syncService.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_KEY") || "";
const ALLOW_ANON = (Deno.env.get("ALT_ALLOW_ANON") || "false").toLowerCase() === "true";
const ALT_SYNC_RETENTION_DAYS = (() => {
  const parsed = Number.parseInt(Deno.env.get("ALT_SYNC_RETENTION_DAYS") || "180", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 180;
})();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type DbClient = SupabaseClient;

class AltRequestError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "AltRequestError";
    this.code = code;
    this.status = status;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function errorResponse(code: string, message: string, status = 400): Response {
  return jsonResponse({ ok: false, code, error: message }, status);
}

function adminClient(): DbClient {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new AltRequestError(
      "config_missing",
      "Edge Function 缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY",
      500,
    );
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function isMissingTable(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const code = String(shape?.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /relation .* does not exist|could not find the table|schema cache/i.test(
    [shape?.message, shape?.details].filter(Boolean).join(" "),
  );
}

function isMissingColumn(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = String(shape?.code || "");
  // 42P10：ON CONFLICT 找不到對應的唯一索引（v2 的 (run_id, image_key) 尚未建立）。
  if (code === "42703" || code === "PGRST204" || code === "42P10") return true;
  return /column .* does not exist|could not find the ['"][^'"]+['"] column|no unique or exclusion constraint matching/i.test(
    [shape?.message, shape?.details, shape?.hint].filter(Boolean).join(" "),
  );
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/** Constant-time comparison for webhook callback tokens. */
function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

function asNumber(value: unknown, fallback = 0): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function asLocation(value: unknown): AltImageLocation {
  return value === "header" || value === "main" || value === "footer" ? value : "unknown";
}

function asMappingStatus(value: unknown): AltPlatformMappingStatus {
  return value === "mapped" ||
    value === "ambiguous" ||
    value === "unsupported" ||
    value === "not_found"
    ? value
    : "unmapped";
}

function hongKongDayStartIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const startUtc = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  ) - 8 * 60 * 60 * 1000;
  return new Date(startUtc).toISOString();
}

function settingsFromRow(row: Partial<AltSettingsRow> | null | undefined): AltSettingsRow {
  return {
    ...DEFAULT_ALT_SETTINGS,
    ...(row || {}),
    enabled: row?.enabled === true,
    model: asString(row?.model, DEFAULT_ALT_SETTINGS.model),
    fallback_model: asString(row?.fallback_model, DEFAULT_ALT_SETTINGS.fallback_model),
    daily_call_limit: Math.max(0, Math.round(asNumber(row?.daily_call_limit, DEFAULT_ALT_SETTINGS.daily_call_limit))),
    max_images_per_run: Math.max(1, Math.round(asNumber(row?.max_images_per_run, DEFAULT_ALT_SETTINGS.max_images_per_run))),
    max_images_per_call: Math.max(1, Math.round(asNumber(row?.max_images_per_call, DEFAULT_ALT_SETTINGS.max_images_per_call))),
  };
}

async function loadSettings(admin: DbClient): Promise<AltSettingsRow> {
  const { data, error } = await admin
    .from("alt_settings")
    .select("*")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  if (data) return settingsFromRow(data as Partial<AltSettingsRow>);

  const { error: insertError } = await admin.from("alt_settings").insert({ id: "default" });
  if (insertError) throw insertError;
  return { ...DEFAULT_ALT_SETTINGS };
}

async function usageSummary(
  admin: DbClient,
  settings: AltSettingsRow,
): Promise<AltUsageSummary> {
  const start = hongKongDayStartIso();
  const [usageResult, runResult] = await Promise.all([
    admin
      .from("alt_llm_usage")
      .select("id", { count: "exact", head: true })
      .gte("created_at", start),
    admin
      .from("alt_runs")
      .select("id", { count: "exact", head: true })
      .gte("created_at", start),
  ]);
  if (usageResult.error) throw usageResult.error;
  if (runResult.error) throw runResult.error;
  return {
    today: usageResult.count ?? 0,
    limit: settings.daily_call_limit,
    analyses: runResult.count ?? 0,
  };
}

async function accessRoleForStaff(admin: DbClient, staffId: string | null | undefined): Promise<string> {
  if (!staffId) return "user";
  const staff = await admin.from("staffs").select("user_role").eq("id", staffId).maybeSingle();
  if (staff.error) return "user";
  return resolveAccessRole((staff.data as { user_role?: string | null } | null)?.user_role);
}

async function resolveAppUser(
  admin: DbClient,
  authUserId: string,
  email: string,
): Promise<{ id: string | null; roleTag: string | null }> {
  if (!authUserId) return { id: null, roleTag: null };

  const byAuth = await admin
    .from("users")
    .select("id, staff_id")
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (!byAuth.error && byAuth.data?.id) {
    const staffId = (byAuth.data as { staff_id?: string | null }).staff_id;
    return { id: String(byAuth.data.id), roleTag: await accessRoleForStaff(admin, staffId) };
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) return { id: null, roleTag: null };

  const byEmail = await admin
    .from("users")
    .select("id, staff_id")
    .eq("email", normalizedEmail)
    .limit(1)
    .maybeSingle();
  if (!byEmail.error && byEmail.data?.id) {
    const staffId = (byEmail.data as { staff_id?: string | null }).staff_id;
    return { id: String(byEmail.data.id), roleTag: await accessRoleForStaff(admin, staffId) };
  }

  return { id: null, roleTag: null };
}

async function authenticate(admin: DbClient, req: Request): Promise<{
  authUserId: string;
  appUserId: string | null;
  appRoleTag: string | null;
}> {
  const token = extractBearerToken(req);
  if (!token) throw new AltRequestError("unauthorized", "未登入", 401);

  if (token === SUPABASE_ANON_KEY) {
    if (!ALLOW_ANON) {
      throw new AltRequestError("unauthorized", "ALT 助手需要登入後才能使用", 401);
    }
    return { authUserId: "", appUserId: null, appRoleTag: null };
  }

  let authUser: { id: string; email?: string } | null = null;
  try {
    const { data, error } = await admin.auth.getUser(token);
    if (!error && data?.user) authUser = { id: data.user.id, email: data.user.email || "" };
  } catch {
    authUser = null;
  }
  if (!authUser) {
    throw new AltRequestError("unauthorized", "登入狀態已失效，請重新登入", 401);
  }

  const appUser = await resolveAppUser(admin, authUser.id, authUser.email || "");
  return { authUserId: authUser.id, appUserId: appUser.id, appRoleTag: appUser.roleTag };
}

async function loadSiteDomain(admin: DbClient, siteId: string): Promise<string> {
  if (!siteId) return "";
  const { data, error } = await admin
    .from("webandsystem_list")
    .select("domain_url")
    .eq("id", siteId)
    .maybeSingle();
  if (error) throw error;
  return String(data?.domain_url || "").trim();
}

async function loadSitePlatform(admin: DbClient, siteId: string): Promise<string> {
  if (!siteId) return "";
  const { data, error } = await admin
    .from("webandsystem_list")
    .select("platform")
    .eq("id", siteId)
    .maybeSingle();
  if (error) return "";
  return String(data?.platform || "").trim();
}

function envAllowedHosts(): string[] {
  return (Deno.env.get("ALT_ALLOWED_HOSTS") || "")
    .split(",")
    .map((value) => normalizeHost(value))
    .filter(Boolean);
}

interface RegisteredSite {
  id: string;
  name: string;
  rawDomain: string;
  host: string;
  platform: string;
}

/** 一次讀齊已登記站點；白名單與「URL → 站點」解析都用它。 */
async function loadRegisteredSites(admin: DbClient): Promise<RegisteredSite[]> {
  const { data, error } = await admin
    .from("webandsystem_list")
    .select("id, website_name, domain_url, platform");
  if (error) throw error;

  const sites: RegisteredSite[] = [];
  for (const row of data || []) {
    const rawDomain = String(row.domain_url || "").trim();
    if (!rawDomain) continue;
    let host = "";
    try {
      const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(rawDomain) ? rawDomain : `https://${rawDomain}`);
      host = normalizeHost(parsed.hostname);
    } catch {
      // 忽略格式不良的既有資料
      continue;
    }
    if (!host) continue;
    sites.push({
      id: String(row.id || ""),
      name: String(row.website_name || ""),
      rawDomain,
      host,
      platform: String(row.platform || ""),
    });
  }
  return sites;
}

/** 已審核的網域別名（alt_site_targets）；migration 未套用時回空陣列。 */
async function loadApprovedAliasHosts(admin: DbClient): Promise<string[]> {
  const { data, error } = await admin
    .from("alt_site_targets")
    .select("allowed_hosts, canonical_url");
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  const hosts: string[] = [];
  for (const row of data || []) {
    for (const value of (row.allowed_hosts as string[] | null) || []) {
      const host = normalizeHost(String(value || ""));
      if (host) hosts.push(host);
    }
    const canonical = String(row.canonical_url || "").trim();
    if (canonical) {
      try {
        const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(canonical) ? canonical : `https://${canonical}`);
        const host = normalizeHost(parsed.hostname);
        if (host) hosts.push(host);
      } catch {
        // 忽略格式不良的 canonical URL
      }
    }
  }
  return hosts;
}

/**
 * 所有可抓取的頁面 hosts：ALT_ALLOWED_HOSTS + **全部已登記站點** + 已審核別名。
 *
 * 關鍵：白名單不再只看「下拉選單目前選中的站點」。使用者貼任何一個公司已登記
 * 站點的 URL 都應該可以分析，否則換站測試就會被上一個選取站點擋住。
 */
async function loadAllowedHosts(
  admin: DbClient,
  siteTarget?: AltSiteTargetRow | null,
): Promise<string[]> {
  const hosts = new Set<string>(envAllowedHosts());
  for (const site of await loadRegisteredSites(admin)) hosts.add(site.host);
  for (const host of await loadApprovedAliasHosts(admin)) hosts.add(host);
  if (siteTarget) {
    for (const host of resolveSiteAllowedHosts({ target: siteTarget, envHosts: [] })) {
      hosts.add(host);
    }
  }
  return Array.from(hosts);
}

/** 由頁面 URL 找最相符的已登記站點（取最長網域，避免 example.com 蓋過 sub.example.com）。 */
function findRegisteredSiteForUrl(
  sites: RegisteredSite[],
  pageUrl: string,
): RegisteredSite | null {
  const host = hostOf(pageUrl);
  if (!host) return null;
  const matches = sites.filter((site) => hostMatches(host, site.host));
  if (matches.length === 0) return null;
  return matches.reduce((best, current) => (current.host.length > best.host.length ? current : best));
}

/** 由頁面 URL 找已審核的站點 target（allowed hosts／canonical 命中）。 */
async function findSiteTargetForUrl(
  admin: DbClient,
  pageUrl: string,
): Promise<AltSiteTargetRow | null> {
  const host = hostOf(pageUrl);
  if (!host) return null;
  const { data, error } = await admin.from("alt_site_targets").select("*");
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  for (const row of data || []) {
    const target = normalizeSiteTarget(row as Partial<AltSiteTargetRow>);
    const candidates = [...target.allowed_hosts, hostOf(target.canonical_url)].filter(Boolean);
    if (candidates.some((candidate) => hostMatches(host, candidate))) return target;
  }
  return null;
}

interface AltSiteContext {
  siteId: string;
  siteDomain: string;
  siteTarget: AltSiteTargetRow | null;
  allowedHosts: string[];
  sites: RegisteredSite[];
  matchedSite: RegisteredSite | null;
}

/**
 * 解析這次請求要用的站點：**URL 的網域優先**，其次才是下拉選單的 site_id。
 * 這樣資料會記到正確站點，白名單也不會被上一個選取站點限制。
 */
async function resolveSiteContext(
  admin: DbClient,
  input: { siteId?: string; siteTargetId?: string; pageUrl: string },
): Promise<AltSiteContext> {
  const sites = await loadRegisteredSites(admin);
  const matchedSite = findRegisteredSiteForUrl(sites, input.pageUrl);
  const explicitTarget = input.siteTargetId
    ? await loadSiteTargetById(admin, input.siteTargetId)
    : null;
  const urlTarget = explicitTarget ? null : await findSiteTargetForUrl(admin, input.pageUrl);
  const hintedSiteId = String(input.siteId || "").trim();
  // 已登記站點 > 已審核 target > 下拉提示；未登記但已加入 target 的新網域也會記到正確站點。
  const siteId = matchedSite?.id || urlTarget?.site_id || hintedSiteId || "";
  const siteTarget =
    explicitTarget ||
    urlTarget ||
    (siteId ? await resolveSiteTargetForRun(admin, { siteId }) : null);
  const siteDomain =
    matchedSite?.rawDomain || (siteId ? await loadSiteDomain(admin, siteId) : "");
  const allowedHosts = await loadAllowedHosts(admin, siteTarget);
  return { siteId, siteDomain, siteTarget, allowedHosts, sites, matchedSite };
}

/** HOST_NOT_ALLOWED 時附上目前白名單樣本，讓使用者知道要登記哪個網域。 */
function withRegisteredHostsHint(message: string, hosts: string[]): string {
  if (hosts.length === 0) {
    return `${message} 目前沒有任何已登記網域；請在「網站系統」加入，或設定 ALT_ALLOWED_HOSTS。`;
  }
  const sample = hosts.slice(0, 8).join("、");
  const suffix = hosts.length > 8 ? "…" : "";
  return `${message} 目前已登記的網域例如：${sample}${suffix}。`;
}

// ---------------------------------------------------------------------------
// 關鍵詞候選（含 GSC impressions，如實標示）
// ---------------------------------------------------------------------------

interface KeywordSourceRow {
  keyword: string;
  level: string;
  search_volume: number | null;
  target_page: string | null;
  source: string;
  impressions: number | null;
}

async function loadKeywordSources(
  admin: DbClient,
  siteId: string,
): Promise<KeywordSourceRow[]> {
  if (!siteId) return [];
  const { data, error } = await admin
    .from("seo_keywords")
    .select("keyword, level, search_volume, target_page, source, gsc_site_url")
    .eq("website_profile_id", siteId)
    .limit(300);
  if (error || !data) {
    if (error) console.error("[alt-pilot] load seo_keywords", error.message);
    return [];
  }

  const rows: KeywordSourceRow[] = data.map((row) => ({
    keyword: String(row.keyword || ""),
    level: String(row.level || "level_3"),
    search_volume: row.search_volume == null ? null : Number(row.search_volume),
    target_page: row.target_page ? String(row.target_page) : null,
    source: String(row.source || "manual"),
    impressions: null,
  }));

  // GSC：只查這批關鍵字的曝光數（28 天），標成 impressions，不冒充 search_volume。
  try {
    const keywords = rows.map((row) => row.keyword).filter(Boolean).slice(0, 150);
    if (keywords.length === 0) return rows;

    const { data: sites, error: siteError } = await admin
      .from("gsc_sites")
      .select("site_url")
      .eq("website_profile_id", siteId);
    if (siteError || !sites || sites.length === 0) return rows;

    const siteUrls = sites.map((site) => String(site.site_url || "")).filter(Boolean);
    if (siteUrls.length === 0) return rows;

    const cutoff = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const { data: metrics, error: metricError } = await admin
      .from("gsc_query_daily_metrics")
      .select("query, impressions")
      .in("site_url", siteUrls.slice(0, 10))
      .in("query", keywords)
      .gte("metric_date", cutoff)
      .limit(5000);
    if (metricError || !metrics) return rows;

    const totals = new Map<string, number>();
    for (const metric of metrics) {
      const query = String(metric.query || "").trim().toLowerCase();
      if (!query) continue;
      totals.set(query, (totals.get(query) || 0) + asNumber(metric.impressions));
    }
    for (const row of rows) {
      const impressions = totals.get(row.keyword.trim().toLowerCase());
      if (impressions != null) row.impressions = impressions;
    }
  } catch (error) {
    console.error("[alt-pilot] load gsc impressions", error instanceof Error ? error.message : error);
  }

  return rows;
}

async function buildCandidatesForPage(
  admin: DbClient,
  siteId: string,
  pageUrl: string,
  canonicalUrl: string,
): Promise<AltKeywordCandidate[]> {
  const sources = await loadKeywordSources(admin, siteId);
  if (sources.length === 0) return [];
  return buildKeywordCandidates({
    siteId,
    pageUrl,
    canonicalUrl,
    keywords: sources,
  });
}

/**
 * 站點詞庫：用來偵測模型硬塞「不在本頁候選集、頁面也沒有」的 SEO 詞。
 * 只取長度 ≥3 的詞，避免短詞誤判；上限 120 個。
 */
async function loadSiteVocabulary(
  admin: DbClient,
  siteId: string,
  extraKeyword = "",
): Promise<string[]> {
  const sources = await loadKeywordSources(admin, siteId);
  return siteVocabulary(
    sources.map((source) => ({
      id: "",
      keyword: source.keyword,
      level: source.level,
      search_volume: source.search_volume,
      impressions: source.impressions,
      target_page: source.target_page,
      source: source.source,
      match: "site_related" as const,
      score: 0,
      reason: "",
    })),
    extraKeyword ? [extraKeyword] : [],
  ).slice(0, 120);
}

// ---------------------------------------------------------------------------
// analyze
// ---------------------------------------------------------------------------

const ALT_RETENTION_DAYS = 7;

async function purgeExpiredAltRuns(admin: DbClient): Promise<void> {
  const cutoff = new Date(Date.now() - ALT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await admin.from("alt_runs").delete().lt("created_at", cutoff);
  if (error) console.error("[alt-pilot] purge expired runs", error);
}

/** 同步審計獨立保留期（不隨 run 七日清除）。 */
async function purgeExpiredSyncJobs(admin: DbClient): Promise<void> {
  const cutoff = new Date(
    Date.now() - ALT_SYNC_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const { error } = await admin.from("alt_sync_jobs").delete().lt("created_at", cutoff);
  if (error && !isMissingTable(error)) console.error("[alt-pilot] purge expired sync jobs", error);
}

function imageHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function imageContextExcerpt(image: AltImageCandidate): string {
  return truncateText(
    [image.nearbyHeading, image.nearbyCaption, image.nearbyParagraph]
      .map((value) => normalizeWhitespace(value))
      .filter(Boolean)
      .join(" | "),
    500,
  );
}

function suggestionRowForImage(input: {
  run: AltRunRow;
  image: AltImageCandidate;
  keyword: string;
  keywordCandidates: AltKeywordCandidate[];
  pageEvidence: AltPageContext["evidence"];
}): Record<string, unknown> {
  const { run, image, keyword, keywordCandidates, pageEvidence } = input;
  return {
    run_id: run.id,
    image_url: image.url,
    image_host: imageHost(image.url),
    image_key: image.imageKey,
    occurrence_index: image.occurrenceIndex,
    dom_path: image.domPath,
    resolved_srcset: image.resolvedSrcset,
    source_attributes: image.sourceAttributes,
    filename: image.filename,
    location: image.location,
    current_alt: image.currentAlt,
    context_excerpt: imageContextExcerpt(image),
    context_before: image.contextBefore,
    context_after: image.contextAfter,
    context_before_chars: image.contextBeforeChars,
    context_after_chars: image.contextAfterChars,
    local_evidence: image.localEvidence,
    page_evidence: pageEvidence ?? null,
    keyword_candidates: keywordCandidates,
    decorative_reason: image.decorativeReason,
    platform_mapping_status: image.platformMappingStatus,
    used_local_evidence_ids: [],
    used_keyword_candidate_ids: [],
    uncertainties: [],
    keyword,
    decorative: image.decorative,
    status: "pending" as const,
    suggested_alt: "",
    short_alt: "",
    external_object_id: "",
    mapping_method: "",
    baseline_hash: buildBaselineHash({
      imageUrl: image.url,
      currentAlt: image.currentAlt,
    }),
    sync_status: "unsynced",
    synced_at: null,
    reviewed_by: null,
    reviewed_at: null,
  };
}

async function persistAnalyzedImages(
  admin: DbClient,
  run: AltRunRow,
  images: AltImageCandidate[],
  keyword: string,
  keywordCandidates: AltKeywordCandidate[],
  pageEvidence: AltPageContext["evidence"],
): Promise<void> {
  const rows = images
    .filter((image) => /^https?:\/\//i.test(image.url))
    .map((image) => suggestionRowForImage({ run, image, keyword, keywordCandidates, pageEvidence }));
  if (rows.length === 0) return;
  const { error } = await admin
    .from("alt_suggestions")
    .upsert(rows, { onConflict: "run_id,image_key", ignoreDuplicates: true });
  if (error) throw error;
}

async function loadRun(admin: DbClient, runId: string): Promise<AltRunRow> {
  if (!runId) throw new AltRequestError("invalid_run", "缺少 run_id", 400);
  const { data, error } = await admin.from("alt_runs").select("*").eq("id", runId).maybeSingle();
  if (error) throw error;
  if (!data) throw new AltRequestError("not_found", "找不到這次 ALT 分析紀錄", 404);
  return data as AltRunRow;
}

function isMissingPlatformMetaColumn(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const text = `${shape?.code || ""} ${shape?.message || ""} ${shape?.details || ""}`;
  return (
    (shape?.code === "PGRST204" || shape?.code === "42703") &&
    /platform_meta/i.test(text)
  );
}

/**
 * 平台導航中繼資料獨立寫入，不影響 analyze 主流程。
 * 若 migration 尚未套用（欄位不存在），安靜跳過，前端 fallback 公開頁；
 * 其他 DB 錯誤仍然照常拋出，不吞掉真正的問題。
 */
async function persistPlatformMeta(
  admin: DbClient,
  runId: string,
  meta: AltPlatformMeta,
  clearWhenEmpty = false,
): Promise<boolean> {
  if (!runId) return false;
  const hasValue = Boolean(meta.shopify_shop_domain || meta.framer_site_id);
  if (!hasValue && !clearWhenEmpty) return false;
  const { error } = await admin
    .from("alt_runs")
    .update({ platform_meta: meta })
    .eq("id", runId);
  if (!error) return true;
  if (isMissingPlatformMetaColumn(error)) return false;
  throw error;
}

async function loadSuggestions(admin: DbClient, runId: string): Promise<AltSuggestionRow[]> {
  const { data, error } = await admin
    .from("alt_suggestions")
    .select("*")
    .eq("run_id", runId)
    .order("occurrence_index", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as AltSuggestionRow[];
}

async function updateRunCounts(admin: DbClient, runId: string, model?: string): Promise<void> {
  const suggestions = await loadSuggestions(admin, runId);
  const generated = suggestions.filter((suggestion) =>
    normalizeWhitespace(suggestion.suggested_alt).length > 0
  ).length;
  const approved = suggestions.filter((suggestion) => suggestion.status === "approved").length;

  const { error } = await admin
    .from("alt_runs")
    .update({
      generated_count: generated,
      approved_count: approved,
      status: generated > 0 ? "ready" : "analyzed",
      ...(model ? { model } : {}),
    })
    .eq("id", runId);
  if (error) throw error;
}

function pageFromRun(run: AltRunRow): AltPageContext {
  const lines = String(run.context_summary || "").split("\n");
  const lineValue = (prefix: string): string => {
    const line = lines.find((item) => item.startsWith(prefix));
    return line ? line.slice(prefix.length).trim() : "";
  };
  const h2Line = lineValue("H2：");
  const bodyIndex = lines.findIndex((line) => line.startsWith("正文："));
  const paragraphs =
    bodyIndex >= 0
      ? lines
          .slice(bodyIndex + 1)
          .map((line) => line.replace(/^\d+\.\s*/, "").trim())
          .filter(Boolean)
      : [];

  return {
    url: run.page_url,
    host: run.page_host,
    title: run.page_title || lineValue("頁面："),
    description: lineValue("描述："),
    lang: run.page_lang,
    canonical: "",
    ogTitle: "",
    ogDescription: "",
    h1: lineValue("H1："),
    h2s: h2Line ? h2Line.split(" / ").map((item) => item.trim()).filter(Boolean) : [],
    h3s: [],
    paragraphs,
    wordCount: 0,
    summary: run.context_summary,
    imageCount: run.image_count,
    skippedImageCount: 0,
    backgroundImageCount: 0,
    truncated: false,
    evidence: (run.page_evidence as AltPageContext["evidence"]) ?? null,
    renderMode: run.render_mode === "rendered" ? "rendered" : "static",
  };
}

function normalizeImageInputs(value: unknown, max: number, pageUrl: string): AltImageCandidate[] {
  if (!Array.isArray(value)) {
    throw new AltRequestError("invalid_images", "images 必須是陣列", 400);
  }

  const images: AltImageCandidate[] = [];
  const seen = new Set<string>();

  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const url = asString(record.url).trim();
    if (!/^https?:\/\//i.test(url)) continue;

    const occurrenceIndex = Math.max(
      0,
      Math.round(asNumber(record.occurrence_index ?? record.occurrenceIndex, images.length)),
    );
    const imageKey =
      asString(record.image_key ?? record.imageKey).trim() ||
      buildImageKey(pageUrl, url, occurrenceIndex);
    if (seen.has(imageKey)) continue;
    seen.add(imageKey);

    const contextBefore = truncateText(asString(record.context_before ?? record.contextBefore), 200);
    const contextAfter = truncateText(asString(record.context_after ?? record.contextAfter), 200);
    // 分析頁面帶回的證據最完整（含 heading／caption）；優先用它，
    // 只有沒有帶回時才由 context 欄位重建，避免歷史紀錄生成時丟失證據。
    const providedEvidence = normalizeLocalEvidenceList(
      record.localEvidence ?? record.local_evidence,
      imageKey,
    );
    const evidenceText = (kind: AltImageCandidate["localEvidence"][number]["kind"]): string =>
      providedEvidence.find((evidence) => evidence.kind === kind)?.text || "";
    const candidate: AltImageCandidate = {
      url,
      filename: truncateText(asString(record.filename), 120),
      location: asLocation(record.location),
      currentAlt: truncateText(asString(record.currentAlt ?? record.current_alt), 300),
      hasAltAttr: Boolean(record.hasAltAttr ?? record.has_alt_attr),
      width: record.width == null ? null : Math.round(asNumber(record.width)) || null,
      height: record.height == null ? null : Math.round(asNumber(record.height)) || null,
      ariaHidden: Boolean(record.ariaHidden ?? record.aria_hidden),
      role: asString(record.role),
      decorative: Boolean(record.decorative),
      skipReason: null,
      nearbyHeading: truncateText(
        asString(record.nearbyHeading ?? record.nearby_heading) || evidenceText("heading"),
        220,
      ),
      nearbyCaption: truncateText(
        asString(record.nearbyCaption ?? record.nearby_caption) || evidenceText("caption"),
        220,
      ),
      nearbyParagraph: truncateText(
        asString(record.nearbyParagraph ?? record.nearby_paragraph) || evidenceText("paragraph"),
        220,
      ),
      imageKey,
      occurrenceIndex,
      domPath: truncateText(asString(record.dom_path ?? record.domPath), 400),
      sourceAttributes:
        record.source_attributes && typeof record.source_attributes === "object"
          ? (record.source_attributes as Record<string, string>)
          : {},
      resolvedSrcset: asString(record.resolved_srcset ?? record.resolvedSrcset),
      contextBefore,
      contextAfter,
      contextBeforeChars: Array.from(contextBefore).length,
      contextAfterChars: Array.from(contextAfter).length,
      localContextLimited: Boolean(record.localContextLimited ?? record.local_context_limited),
      localEvidence: [],
      localEvidenceIds: [],
      pageEvidenceId: asString(record.page_evidence_id ?? record.pageEvidenceId),
      keywordCandidateIds: Array.isArray(record.keyword_candidate_ids)
        ? (record.keyword_candidate_ids as unknown[]).map((id) => String(id)).filter(Boolean)
        : [],
      decorativeReason: asString(record.decorativeReason ?? record.decorative_reason),
      platformMappingStatus: asMappingStatus(
        record.platformMappingStatus ?? record.platform_mapping_status,
      ),
      platformHint: asString(record.platformHint ?? record.platform_hint),
    };
    candidate.localEvidence = providedEvidence.length > 0
      ? providedEvidence
      : buildLocalEvidence(candidate);
    candidate.localEvidenceIds = candidate.localEvidence.map((evidence) => evidence.id);

    images.push(candidate);
    if (images.length >= max) break;
  }

  return images;
}

// ---------------------------------------------------------------------------
// generate
// ---------------------------------------------------------------------------

async function recordUsage(
  admin: DbClient,
  runId: string,
  suggestionId: string | null,
  result: ProviderResult,
): Promise<void> {
  const { error } = await admin.from("alt_llm_usage").insert({
    run_id: runId,
    suggestion_id: suggestionId,
    model: result.model,
    provider: result.provider,
    use_case: "alt_generate",
    tokens_in: result.tokensIn,
    tokens_out: result.tokensOut,
    cost_usd: result.costUsd,
  });
  if (error) console.error("[alt-pilot] usage insert failed", error.message);
}

interface UsageState {
  calls: number;
  limit: number;
}

interface GeneratedImageResult {
  draft: AltSuggestionDraft;
  result: ProviderResult;
  imageHash: string;
  issues: ReturnType<typeof combineIssues>;
  risk: AltRisk;
}

interface GenerateContext {
  keywordCandidates: AltKeywordCandidate[];
  vocabulary: string[];
  pageEvidence: AltPageContext["evidence"];
  keyword: string;
}

function suggestionPatchFromGenerated(input: {
  image: AltImageCandidate;
  generated: GeneratedImageResult;
  keyword: string;
  keywordCandidates: AltKeywordCandidate[];
  pageEvidence: AltPageContext["evidence"];
}): Record<string, unknown> {
  const { image, generated, keyword, keywordCandidates, pageEvidence } = input;
  return {
    image_hash: generated.imageHash,
    image_key: image.imageKey,
    occurrence_index: image.occurrenceIndex,
    dom_path: image.domPath,
    resolved_srcset: image.resolvedSrcset,
    source_attributes: image.sourceAttributes,
    context_excerpt: imageContextExcerpt(image),
    context_before: image.contextBefore,
    context_after: image.contextAfter,
    context_before_chars: image.contextBeforeChars,
    context_after_chars: image.contextAfterChars,
    local_evidence: image.localEvidence,
    page_evidence: pageEvidence ?? null,
    keyword_candidates: keywordCandidates,
    suggested_alt: generated.draft.alt,
    short_alt: generated.draft.short_alt,
    alternatives: generated.draft.alternatives,
    rationale: generated.draft.rationale,
    keyword,
    confidence: generated.draft.confidence,
    risk: generated.risk,
    issues: generated.issues,
    decorative: generated.draft.decorative,
    decorative_reason: image.decorativeReason || generated.draft.decorative_reason,
    provider: generated.result.provider,
    used_local_evidence_ids: generated.draft.used_local_evidence_ids,
    used_keyword_candidate_ids: generated.draft.used_keyword_candidate_ids,
    uncertainties: generated.draft.uncertainties,
    status: "pending",
    final_alt: null,
    reviewed_by: null,
    reviewed_at: null,
    baseline_hash: buildBaselineHash({
      imageUrl: image.url,
      currentAlt: image.currentAlt,
    }),
    sync_status: "unsynced",
    synced_at: null,
  };
}

async function upsertGeneratedSuggestion(params: {
  admin: DbClient;
  run: AltRunRow;
  image: AltImageCandidate;
  keyword: string;
  keywordCandidates: AltKeywordCandidate[];
  pageEvidence: AltPageContext["evidence"];
  generated: GeneratedImageResult;
}): Promise<AltSuggestionRow> {
  const { admin, image, keyword, keywordCandidates, pageEvidence, generated } = params;
  const row = {
    ...suggestionRowForImage({
      run: params.run,
      image,
      keyword,
      keywordCandidates,
      pageEvidence,
    }),
    ...suggestionPatchFromGenerated({ image, generated, keyword, keywordCandidates, pageEvidence }),
  };

  const { data, error } = await admin
    .from("alt_suggestions")
    .upsert(row, { onConflict: "run_id,image_key" })
    .select("*")
    .single();
  if (error) throw error;
  return data as AltSuggestionRow;
}

async function upsertFailedSuggestion(params: {
  admin: DbClient;
  run: AltRunRow;
  image: AltImageCandidate;
  keyword: string;
  code: string;
  message: string;
}): Promise<AltSuggestionRow> {
  const { admin, run, image, keyword, code, message } = params;
  const row = {
    ...suggestionRowForImage({
      run,
      image,
      keyword,
      keywordCandidates: [],
      pageEvidence: null,
    }),
    image_hash: null,
    suggested_alt: "",
    short_alt: "",
    alternatives: [],
    rationale: "",
    confidence: 0,
    risk: "medium",
    issues: [{ id: code, severity: "hard", message: truncateText(message, 500) }],
    provider: "",
    status: "failed",
    final_alt: null,
  };

  const { data, error } = await admin
    .from("alt_suggestions")
    .upsert(row, { onConflict: "run_id,image_key" })
    .select("*")
    .single();
  if (error) throw error;
  return data as AltSuggestionRow;
}

// ---------------------------------------------------------------------------
// handlers
// ---------------------------------------------------------------------------

async function handleDiscover(admin: DbClient, body: Record<string, unknown>) {
  const siteId = asString(body.site_id).trim();
  const siteDomain = await loadSiteDomain(admin, siteId);
  const inputUrl = asString(body.sitemap_url).trim();

  if (!inputUrl && !siteDomain) {
    throw new AltRequestError(
      "invalid_sitemap",
      "請提供 sitemap URL，或先選擇一個已登記站點。",
      400,
    );
  }

  const sitemapUrl = normalizePageUrl(
    inputUrl || new URL("/sitemap.xml", normalizePageUrl(siteDomain)).href,
    siteDomain || undefined,
  );
  const allowedHosts = await loadAllowedHosts(admin);
  const root = await fetchSitemapText(sitemapUrl, allowedHosts);
  const parsed = parseSitemap(root.xml, root.finalUrl);
  const warnings: string[] = [];
  const pages = new Set<string>();
  // 白名單是所有已登記站點；但「站點盤點」只列這次選取站點的頁面。
  const siteHost = hostOf(siteDomain);

  const addPages = (urls: string[]): void => {
    for (const url of urls) {
      if (pages.size >= 300) return;
      // 子 sitemap 若仍是 index，其 loc 會是 .xml；不要把它當成頁面。
      if (isSitemapUrl(url)) continue;
      try {
        const host = new URL(url).hostname;
        const inScope = siteHost
          ? hostMatches(host, siteHost)
          : allowedHosts.some((allowed) => hostMatches(host, allowed));
        if (inScope) pages.add(url);
      } catch {
        // skip malformed URL
      }
    }
  };

  if (parsed.kind === "sitemapindex") {
    const children = parsed.urls.slice(0, 5);
    for (const child of children) {
      try {
        const fetched = await fetchSitemapText(child, allowedHosts);
        const childParsed = parseSitemap(fetched.xml, fetched.finalUrl);
        addPages(childParsed.urls);
      } catch (error) {
        warnings.push(
          `略過子 sitemap：${child}（${error instanceof Error ? error.message : String(error)}）`,
        );
      }
    }
  } else {
    addPages(parsed.urls);
  }

  const allPages = Array.from(pages);
  return {
    sitemap_url: root.finalUrl,
    kind: parsed.kind,
    sitemap_count: parsed.kind === "sitemapindex" ? parsed.urls.length : 1,
    pages: allPages.slice(0, 100).map((url) => ({ url })),
    truncated: allPages.length > 100,
    warnings: warnings.slice(0, 5),
  };
}

async function handleDiagnoseSite(admin: DbClient, body: Record<string, unknown>): Promise<AltDiagnoseResult> {
  const siteId = asString(body.site_id).trim();
  const siteTargetId = asString(body.site_target_id).trim();
  const preliminaryTarget = siteTargetId ? await loadSiteTargetById(admin, siteTargetId) : null;
  const preliminaryDomain = await loadSiteDomain(admin, siteId);
  const rawUrl =
    asString(body.url).trim() ||
    preliminaryDomain ||
    String(preliminaryTarget?.canonical_url || "");

  if (!rawUrl) {
    throw new AltRequestError("invalid_url", "請提供要診斷的頁面 URL 或站點網域", 400);
  }

  let pageUrl: string;
  try {
    pageUrl = normalizePageUrl(rawUrl, preliminaryDomain || undefined);
  } catch (error) {
    throw new AltRequestError(
      "invalid_url",
      error instanceof Error ? error.message : "頁面 URL 格式不正確",
      400,
    );
  }

  // URL 的網域優先：即使下拉選單停在上一個站點，也能診斷正確的站點。
  const context = await resolveSiteContext(admin, { siteId, siteTargetId, pageUrl });
  const allowedHosts = context.allowedHosts;
  const maxBytes = resolveHtmlByteLimit(Deno.env.get("ALT_MAX_HTML_BYTES"));
  const diagnosed = await diagnoseSite(pageUrl, allowedHosts, { maxBytes });

  const summary = diagnosed.ok ? summarizeHtml(diagnosed.html) : null;
  const shell = summary
    ? looksLikeJsShell({
        html: diagnosed.html,
        textChars: summary.textChars,
        imageElements: summary.imageElements,
        paragraphCount: summary.paragraphCount,
        headingCount: summary.headingCount,
      })
    : { isShell: false, reasons: [] as string[] };
  const rendererRequired = Boolean(shell.isShell);
  const platformInfo = diagnosed.ok
    ? detectPlatformFromHtml(diagnosed.html, diagnosed.finalUrl)
    : { platform: 'unknown' as const, evidence: [] as string[] };

  const sitePlatformValue = await loadSitePlatform(admin, context.siteId || siteId);
  const platform = context.siteTarget?.platform && context.siteTarget.platform !== "unknown"
    ? context.siteTarget.platform
    : platformInfo.platform !== "unknown"
      ? platformInfo.platform
      : normalizePlatform(sitePlatformValue);

  const errorCode = diagnosed.errorCode;
  const notes: string[] = [];
  if (!context.matchedSite) {
    notes.push(
      context.siteTarget
        ? `網域 ${hostOf(pageUrl) || '（未知）'} 未登記在「網站系統」，但已用站點 target 的 allowed hosts 處理。`
        : `網域 ${hostOf(pageUrl) || '（未知）'} 不在「網站系統」的已登記網域內；請加入該站點，或在站點 target 的 allowed hosts 加入。`,
    );
  } else if (context.matchedSite.id !== siteId) {
    notes.push(`已按 URL 對應到站點「${context.matchedSite.name || context.matchedSite.id}」。`);
  }
  if (summary) {
    notes.push(`可讀文字 ${summary.textChars} 字、段落 ${summary.paragraphCount} 個、圖片 ${summary.imageElements} 個。`);
  }
  for (const reason of shell.reasons) notes.push(`JS 空殼特徵：${reason}`);
  if (platformInfo.evidence.length > 0) notes.push(`平台特徵：${platformInfo.evidence.join('、')}`);
  if (sitePlatformValue && platform !== normalizePlatform(sitePlatformValue)) {
    notes.push(`站點主檔標記為 ${sitePlatformValue}，但頁面特徵指向 ${platform}，建議更新站點 target。`);
  }
  if (diagnosed.ok && rendererRequired && !rendererConfigured()) {
    notes.push("需要渲染，但尚未設定 ALT_RENDERER_URL；analyze 會回 JS_RENDER_REQUIRED。");
  }

  const hops: AltDiagnoseHop[] = diagnosed.hops.map((hop) => ({
    url: hop.url,
    status: hop.status,
    location: hop.location,
    allowed: hop.allowed,
    error_code: hop.error_code,
    elapsed_ms: hop.elapsed_ms,
  }));

  return {
    ok: diagnosed.ok,
    input_url: pageUrl,
    final_url: diagnosed.finalUrl,
    http_status: diagnosed.httpStatus,
    bytes: diagnosed.bytes,
    elapsed_ms: diagnosed.elapsedMs,
    renderer_required: rendererRequired,
    render_mode: rendererRequired && rendererConfigured() ? "rendered" : "static",
    platform,
    allowed_hosts: allowedHosts,
    hops,
    error_code: errorCode,
    error_message:
      errorCode === "HOST_NOT_ALLOWED" || errorCode === "REDIRECT_HOST_NOT_ALLOWED"
        ? withRegisteredHostsHint(diagnosed.errorMessage, allowedHosts)
        : diagnosed.errorMessage,
    failure_class: failureClassOf(errorCode),
    suggestions: failureSuggestions(errorCode, {
      status: diagnosed.httpStatus,
      host: (() => {
        try {
          return new URL(pageUrl).hostname;
        } catch {
          return '';
        }
      })(),
      finalHost: (() => {
        try {
          return new URL(diagnosed.finalUrl).hostname;
        } catch {
          return '';
        }
      })(),
    }),
    title: summary?.title || "",
    image_elements: summary?.imageElements ?? 0,
    text_chars: summary?.textChars ?? 0,
    notes,
  };
}

async function handleAnalyze(
  admin: DbClient,
  body: Record<string, unknown>,
  appUserId: string | null,
): Promise<AltAnalyzeResponse> {
  const settings = await loadSettings(admin);
  if (!settings.enabled) {
    throw new AltRequestError("disabled", "ALT 助手已停用，請聯絡管理員。", 503);
  }

  const siteId = asString(body.site_id).trim();
  const siteTargetId = asString(body.site_target_id).trim();
  const preliminaryDomain = await loadSiteDomain(admin, siteId);

  let pageUrl: string;
  try {
    pageUrl = normalizePageUrl(asString(body.url), preliminaryDomain || undefined);
  } catch (error) {
    throw new AltRequestError(
      "invalid_url",
      error instanceof Error ? error.message : "頁面 URL 格式不正確",
      400,
    );
  }

  // URL 的網域優先：貼任何已登記站點的 URL 都不應被下拉選單的上一個站點擋住，
  // 分析結果也要記到正確站點（關鍵詞、站點 target、同步都用它）。
  const siteContext = await resolveSiteContext(admin, { siteId, siteTargetId, pageUrl });
  const effectiveSiteId = siteContext.siteId;
  const siteTarget = siteContext.siteTarget;

  const requestedOffset = Math.max(0, Math.floor(asNumber(body.image_offset, 0)));
  const requestedLimit = Math.max(
    1,
    Math.min(ALT_ANALYZE_WINDOW_MAX, Math.floor(asNumber(body.image_limit, ALT_ANALYZE_WINDOW_DEFAULT))),
  );
  const existingRunId = asString(body.run_id).trim();
  let existingRun: AltRunRow | null = existingRunId ? await loadRun(admin, existingRunId) : null;
  // 只有「接續既有 run」才允許非零 offset；新 run 一律從第 0 張開始建檔。
  const offset = existingRun ? requestedOffset : 0;
  if (existingRun) {
    const current = normalizePageUrl(existingRun.page_url);
    if (normalizeForCompare(current) !== normalizeForCompare(pageUrl)) {
      throw new AltRequestError(
        "run_page_mismatch",
        "這次分析紀錄的頁面與要分批載入的頁面不同，請重新分析。",
        400,
      );
    }
  }

  // 每個頁面最多 max_images_per_run 個實例；窗口本身也不得超過，
  // 這樣就不會出現「已寫入超過上限」的半套狀態。
  const coveredBefore = existingRun
    ? (await loadSuggestions(admin, existingRun.id)).length
    : 0;
  const remaining = Math.max(0, settings.max_images_per_run - coveredBefore);
  if (existingRun && remaining <= 0) {
    throw new AltRequestError(
      "too_many_images",
      `這個頁面已建檔 ${coveredBefore} 張，達到 alt_settings.max_images_per_run = ${settings.max_images_per_run} 的上限。`,
      400,
    );
  }
  const limit = Math.max(1, Math.min(requestedLimit, remaining > 0 ? remaining : requestedLimit));

  const allowedHosts = siteContext.allowedHosts;
  const maxBytes = resolveHtmlByteLimit(Deno.env.get("ALT_MAX_HTML_BYTES"));

  let fetched: Awaited<ReturnType<typeof fetchPageHtml>>;
  try {
    fetched = await fetchPageHtml(pageUrl, allowedHosts, { maxBytes });
  } catch (error) {
    if (
      error instanceof AltFetchError &&
      (error.code === "HOST_NOT_ALLOWED" || error.code === "REDIRECT_HOST_NOT_ALLOWED")
    ) {
      throw new AltFetchError(
        error.code,
        withRegisteredHostsHint(error.message, allowedHosts),
        error.status,
        error.hops,
      );
    }
    throw error;
  }
  let renderMode: "static" | "rendered" = "static";
  const notes: string[] = [];
  if (!siteContext.matchedSite) {
    notes.push(
      siteTarget
        ? `網域 ${hostOf(pageUrl) || '（未知）'} 未登記在「網站系統」，但已用站點 target 的 allowed hosts 處理（site_id=${siteTarget.site_id || '未綁定'}）。`
        : `網域 ${hostOf(pageUrl) || '（未知）'} 不在「網站系統」的已登記網域內；請先加入該站點，或在站點 target 的 allowed hosts 加入後重試。`,
    );
  } else if (siteContext.matchedSite.id !== siteId) {
    notes.push(`已按 URL 對應到站點「${siteContext.matchedSite.name || siteContext.matchedSite.id}」。`);
  }

  let analysis = analyzePage(fetched.html, fetched.finalUrl, {
    imageOffset: offset,
    imageLimit: limit,
    renderMode,
  });

  const shell = looksLikeJsShell({
    html: fetched.html,
    textChars: analysis.textChars,
    imageElements: analysis.imageElements,
    paragraphCount: analysis.page.paragraphs.length,
    headingCount: [analysis.page.h1, ...analysis.page.h2s, ...analysis.page.h3s].filter(Boolean).length,
  });

  if (shell.isShell) {
    if (!rendererConfigured()) {
      throw new AltFetchError(
        "JS_RENDER_REQUIRED",
        `這頁是 JavaScript 空殼（${shell.reasons.join('；')}），需要瀏覽器渲染；請設定 ALT_RENDERER_URL 後重試。`,
        422,
      );
    }
    const rendered = await renderPage(pageUrl, { maxBytes });
    renderMode = "rendered";
    fetched = {
      html: rendered.html,
      finalUrl: rendered.finalUrl,
      status: 200,
      bytes: rendered.bytes,
      elapsedMs: rendered.elapsedMs,
      hops: fetched.hops,
    };
    notes.push(`靜態 HTML 是 JS 空殼，已用 ${rendered.renderer} 渲染後再分析。`);
    analysis = analyzePage(fetched.html, fetched.finalUrl, {
      imageOffset: offset,
      imageLimit: limit,
      renderMode,
    });
    if (analysis.images.length === 0 && analysis.page.paragraphs.length === 0) {
      throw new AltFetchError(
        'JS_RENDER_REQUIRED',
        '渲染後仍然沒有可讀內容；頁面可能需要登入或被平台封鎖。',
        422,
      );
    }
  }

  if (analysis.images.length === 0 && analysis.page.paragraphs.length === 0) {
    throw new AltRequestError(
      "parse_empty",
      "此頁沒有抓到可讀正文或圖片；可能是 JS 渲染、需要登入，或不是公開頁面。",
      422,
    );
  }

  const pageHash = await sha256Hex(
    new TextEncoder().encode(
      `${analysis.page.title}\n${analysis.page.h1}\n${analysis.page.summary}`,
    ),
  );

  const keywordCandidates = await buildCandidatesForPage(
    admin,
    effectiveSiteId,
    pageUrl,
    analysis.page.canonical,
  );
  const requestedKeyword = normalizeWhitespace(asString(body.keyword));
  const keyword = requestedKeyword || pickPrimaryKeyword(keywordCandidates);

  const pageEvidence = analysis.page.evidence ?? null;
  if (pageEvidence) {
    for (const image of analysis.images) {
      image.pageEvidenceId = pageEvidence.id;
      image.keywordCandidateIds = candidateIds(keywordCandidates);
    }
  }

  const detectedPlatform = detectPlatformFromHtml(fetched.html, fetched.finalUrl).platform;
  const sitePlatformColumn = detectedPlatform !== "unknown" ? "" : await loadSitePlatform(admin, effectiveSiteId);
  const platform = siteTarget?.platform && siteTarget.platform !== "unknown"
    ? siteTarget.platform
    : detectedPlatform !== "unknown"
      ? detectedPlatform
      : normalizePlatform(sitePlatformColumn);

  // 只抽公開的 shop domain／Framer project id，供批准後開後台；不保存 token 或登入態。
  const platformMeta = extractPlatformMeta(fetched.html, fetched.finalUrl);

  let run: AltRunRow;
  if (existingRun) {
    const { data, error } = await admin
      .from("alt_runs")
      .update({
        page_host: analysis.page.host,
        page_title: analysis.page.title,
        page_lang: analysis.page.lang,
        page_hash: pageHash,
        context_summary: analysis.page.summary,
        keyword,
        image_count: analysis.imageTotal,
        image_total: analysis.imageElements,
        image_offset: analysis.imageOffset,
        image_limit: analysis.imageLimit,
        page_evidence: pageEvidence,
        keyword_candidates: keywordCandidates,
        platform,
        site_target_id: siteTarget?.id ?? existingRun.site_target_id ?? null,
        render_mode: renderMode,
      })
      .eq("id", existingRun.id)
      .select("*")
      .single();
    if (error) throw error;
    run = data as AltRunRow;
  } else {
    const { data, error } = await admin
      .from("alt_runs")
      .insert({
        site_id: effectiveSiteId || null,
        site_target_id: siteTarget?.id ?? null,
        page_url: pageUrl,
        page_host: analysis.page.host,
        page_title: analysis.page.title,
        page_lang: analysis.page.lang,
        page_hash: pageHash,
        context_summary: analysis.page.summary,
        keyword,
        status: "analyzed",
        image_count: analysis.imageTotal,
        image_total: analysis.imageElements,
        image_offset: analysis.imageOffset,
        image_limit: analysis.imageLimit,
        page_evidence: pageEvidence,
        keyword_candidates: keywordCandidates,
        platform,
        render_mode: renderMode,
        generated_count: 0,
        approved_count: 0,
        model: settings.model,
        created_by: appUserId,
      })
      .select("*")
      .single();
    if (error) throw error;
    run = data as AltRunRow;
  }

  if (
    await persistPlatformMeta(
      admin,
      run.id,
      platformMeta,
      Boolean(existingRun?.platform_meta?.shopify_shop_domain || existingRun?.platform_meta?.framer_site_id),
    )
  ) {
    run = { ...run, platform_meta: platformMeta };
  }

  await persistAnalyzedImages(
    admin,
    run,
    analysis.images,
    keyword,
    keywordCandidates,
    pageEvidence,
  );
  await updateRunCounts(admin, run.id, settings.model);
  await purgeExpiredAltRuns(admin);

  return {
    run,
    page: analysis.page,
    images: analysis.images,
    usage: await usageSummary(admin, settings),
    image_total: analysis.imageTotal,
    image_elements: analysis.imageElements,
    image_offset: analysis.imageOffset,
    image_limit: analysis.imageLimit,
    has_more: analysis.hasMore,
    render_mode: renderMode,
    notes: [...notes, ...analysis.warnings],
  };
}

async function handleGenerate(admin: DbClient, body: Record<string, unknown>) {
  const settings = await loadSettings(admin);
  if (!settings.enabled) {
    throw new AltRequestError("disabled", "ALT 助手已停用，請聯絡管理員。", 503);
  }

  const run = await loadRun(admin, asString(body.run_id));
  const images = normalizeImageInputs(body.images, settings.max_images_per_call, run.page_url);
  if (images.length === 0) {
    throw new AltRequestError("invalid_images", "請至少選擇一張可處理的圖片", 400);
  }

  const existing = await loadSuggestions(admin, run.id);
  const existingKeys = new Set(existing.map((suggestion) => suggestion.image_key || suggestion.image_url));
  const newImageCount = images.filter(
    (image) => !existingKeys.has(image.imageKey),
  ).length;
  if (existing.length + newImageCount > settings.max_images_per_run) {
    throw new AltRequestError(
      "too_many_images",
      `每個頁面最多 ${settings.max_images_per_run} 張圖，這次會超過上限。`,
      400,
    );
  }

  const keyword = normalizeWhitespace(asString(body.keyword) || run.keyword);
  const keywordCandidates = Array.isArray(run.keyword_candidates)
    ? (run.keyword_candidates as AltKeywordCandidate[])
    : [];
  const pageEvidence = (run.page_evidence as AltPageContext["evidence"]) ?? null;
  const context: GenerateContext = {
    keywordCandidates,
    // 站點完整詞庫（不只本頁候選）才能偵測「非候選 SEO 詞」被硬塞。
    vocabulary: await loadSiteVocabulary(admin, run.site_id || "", keyword),
    pageEvidence,
    keyword,
  };

  const usageToday = await usageSummary(admin, settings);
  const usage: UsageState = { calls: usageToday.today, limit: usageToday.limit };
  const existingByKey = new Map(
    existing.map((suggestion) => [suggestion.image_key || suggestion.image_url, suggestion]),
  );
  const results: AltSuggestionRow[] = [];
  const errors: Array<{ image_url: string; image_key?: string; code: string; error: string }> = [];

  const pendingImages: AltImageCandidate[] = [];
  for (const image of images) {
    const previous = existingByKey.get(image.imageKey);
    if (previous?.status === "approved") {
      results.push(previous);
      continue;
    }
    pendingImages.push(image);
  }

  let externalSeoSummary: {
    cache_hits: number;
    live_searches: number;
    related_keywords: string[];
  } = { cache_hits: 0, live_searches: 0, related_keywords: [] };

  if (pendingImages.length > 0) {
    const hasNonDecorative = pendingImages.some((img) => !img.decorative);
    if (hasNonDecorative && isAltQuotaExceeded(usage.calls, usage.limit)) {
      const firstBlocked = pendingImages.find((img) => !img.decorative) || pendingImages[0]!;
      errors.push({
        image_url: firstBlocked.url,
        image_key: firstBlocked.imageKey,
        code: "quota_exceeded",
        error: "今日 ALT 生成次數已達上限。",
      });
    } else {
      const page = pageFromRun(run);
      const existingAltTexts = existing
        .filter((row) => row.status !== "rejected")
        .map((row) => normalizeWhitespace(row.final_alt || row.suggested_alt))
        .filter(Boolean);
      const applyGrokbotOutcome = async (
        batchOutcome: Awaited<ReturnType<typeof runGrokbotSeoBatch>>,
      ) => {
        for (const llmResult of batchOutcome.llmResults) {
          if (llmResult.provider !== "grokbot") {
            throw new AltProviderError("provider_error", "ALT 必須由 GrokBot 生成");
          }
          usage.calls += 1;
          await recordUsage(admin, run.id, null, llmResult);
        }

        externalSeoSummary = {
          cache_hits: externalSeoSummary.cache_hits + batchOutcome.externalSeo.cacheHits,
          live_searches: externalSeoSummary.live_searches + batchOutcome.externalSeo.liveSearches,
          related_keywords: Array.from(new Set([
            ...externalSeoSummary.related_keywords,
            ...batchOutcome.externalSeo.relatedKeywords,
          ])),
        };

        for (const item of batchOutcome.items) {
          if (item.provider !== "grokbot") {
            throw new AltProviderError("provider_error", "ALT 必須由 GrokBot 生成");
          }
          const generated: GeneratedImageResult = {
            draft: item.draft,
            result: {
              text: "",
              provider: "grokbot",
              model: item.model,
              tokensIn: 0,
              tokensOut: 0,
              costUsd: 0,
            },
            imageHash: "",
            issues: item.issues,
            risk: item.risk,
          };
          const suggestion = await upsertGeneratedSuggestion({
            admin,
            run,
            image: item.image,
            keyword,
            keywordCandidates: item.keywordCandidates,
            pageEvidence,
            generated,
          });
          results.push(suggestion);
        }
      };

      try {
        await applyGrokbotOutcome(await runGrokbotSeoBatch({
          admin,
          page,
          images: pendingImages,
          settings,
          primaryKeyword: keyword,
          baseKeywordCandidates: keywordCandidates,
          siteVocabulary: context.vocabulary,
          existingAlts: existingAltTexts,
        }));
      } catch (batchError) {
        // 整批失敗時改為逐張再請 GrokBot 生成，仍不改用其他模型。
        console.warn("[alt-pilot] grokbot batch retry per image:", batchError instanceof Error ? batchError.message : batchError);
        for (const image of pendingImages) {
          if (!image.decorative && isAltQuotaExceeded(usage.calls, usage.limit)) {
            errors.push({
              image_url: image.url,
              image_key: image.imageKey,
              code: "quota_exceeded",
              error: "今日 ALT 生成次數已達上限。",
            });
            break;
          }
          try {
            await applyGrokbotOutcome(await runGrokbotSeoBatch({
              admin,
              page,
              images: [image],
              settings,
              primaryKeyword: keyword,
              baseKeywordCandidates: keywordCandidates,
              siteVocabulary: context.vocabulary,
              existingAlts: existingAltTexts,
            }));
          } catch (error) {
            const code = error instanceof AltRequestError
              ? error.code
              : error instanceof AltFetchError
                ? error.code
                : error instanceof AltProviderError
                  ? error.code
                  : error instanceof AltModelParseError
                    ? error.code
                    : "generate_failed";
            const message = error instanceof Error ? error.message : String(error);
            try {
              const failed = await upsertFailedSuggestion({
                admin,
                run,
                image,
                keyword,
                code,
                message,
              });
              results.push(failed);
            } catch (insertError) {
              console.error("[alt-pilot] failed suggestion insert", insertError);
            }
            errors.push({ image_url: image.url, image_key: image.imageKey, code, error: message });
            if (code === "quota_exceeded") break;
          }
        }
      }
    }
  }

  await updateRunCounts(admin, run.id, settings.model);

  return {
    suggestions: results,
    errors,
    usage: await usageSummary(admin, settings),
    external_seo: externalSeoSummary,
  };
}

function existingAlts(suggestions: AltSuggestionRow[], excludeKey: string): string[] {
  return suggestions
    .filter(
      (suggestion) =>
        (suggestion.image_key || suggestion.image_url) !== excludeKey &&
        suggestion.status !== "rejected",
    )
    .map((suggestion) => normalizeWhitespace(suggestion.final_alt || suggestion.suggested_alt))
    .filter(Boolean);
}

async function handleRegenerate(admin: DbClient, body: Record<string, unknown>) {
  const settings = await loadSettings(admin);
  if (!settings.enabled) {
    throw new AltRequestError("disabled", "ALT 助手已停用，請聯絡管理員。", 503);
  }

  const suggestionId = asString(body.suggestion_id);
  if (!suggestionId) throw new AltRequestError("invalid_suggestion", "缺少 suggestion_id", 400);

  const { data: suggestion, error } = await admin
    .from("alt_suggestions")
    .select("*")
    .eq("id", suggestionId)
    .maybeSingle();
  if (error) throw error;
  if (!suggestion) throw new AltRequestError("not_found", "找不到這張圖的 ALT 建議", 404);

  const run = await loadRun(admin, String(suggestion.run_id));
  const existing = await loadSuggestions(admin, run.id);
  const keyword = normalizeWhitespace(asString(body.keyword) || run.keyword);
  const keywordCandidates = Array.isArray(run.keyword_candidates)
    ? (run.keyword_candidates as AltKeywordCandidate[])
    : [];
  const pageEvidence = (run.page_evidence as AltPageContext["evidence"]) ?? null;
  const context: GenerateContext = {
    keywordCandidates,
    vocabulary: await loadSiteVocabulary(admin, run.site_id || "", keyword),
    pageEvidence,
    keyword,
  };
  const usageToday = await usageSummary(admin, settings);
  const usage: UsageState = { calls: usageToday.today, limit: usageToday.limit };

  const record = suggestion as Record<string, unknown>;
  const imageKeyForEvidence = String(record.image_key || "");
  const localEvidence = normalizeLocalEvidenceList(
    record.local_evidence,
    imageKeyForEvidence,
  );
  const evidenceText = (kind: AltImageCandidate["localEvidence"][number]["kind"]): string =>
    localEvidence.find((evidence) => evidence.kind === kind)?.text || "";
  const image: AltImageCandidate = {
    url: String(record.image_url),
    filename: String(record.filename || ""),
    location: asLocation(record.location),
    currentAlt: String(record.current_alt || ""),
    hasAltAttr: true,
    width: null,
    height: null,
    ariaHidden: false,
    role: "",
    decorative: Boolean(record.decorative),
    skipReason: null,
    nearbyHeading: evidenceText("heading"),
    nearbyCaption: evidenceText("caption"),
    nearbyParagraph: evidenceText("paragraph") || String(record.context_excerpt || ""),
    imageKey: imageKeyForEvidence,
    occurrenceIndex: Number(record.occurrence_index) || 0,
    domPath: String(record.dom_path || ""),
    sourceAttributes: (record.source_attributes as Record<string, string>) || {},
    resolvedSrcset: String(record.resolved_srcset || ""),
    contextBefore: String(record.context_before || ""),
    contextAfter: String(record.context_after || ""),
    contextBeforeChars: Number(record.context_before_chars) || 0,
    contextAfterChars: Number(record.context_after_chars) || 0,
    localContextLimited: false,
    localEvidence,
    localEvidenceIds: localEvidence.map((evidence) => evidence.id),
    pageEvidenceId: pageEvidence?.id || "",
    keywordCandidateIds: candidateIds(keywordCandidates),
    decorativeReason: String(record.decorative_reason || ""),
    platformMappingStatus: asMappingStatus(record.platform_mapping_status),
    platformHint: "",
  };

  try {
    if (!image.decorative && isAltQuotaExceeded(usage.calls, usage.limit)) {
      throw new AltRequestError("quota_exceeded", "今日 ALT 生成次數已達上限。", 429);
    }

    let generated: GeneratedImageResult;
    let effectiveCandidates = keywordCandidates;

    const batchOutcome = await runGrokbotSeoBatch({
        admin,
        page: pageFromRun(run),
        images: [image],
        settings,
        primaryKeyword: keyword,
        baseKeywordCandidates: keywordCandidates,
        siteVocabulary: context.vocabulary,
        existingAlts: existingAlts(existing, image.imageKey),
      });
      for (const llmResult of batchOutcome.llmResults) {
        usage.calls += 1;
        await recordUsage(admin, run.id, suggestionId, llmResult);
      }
      const item = batchOutcome.items[0];
      if (!item) throw new AltModelParseError("GrokBot 未回傳重生成結果");
      if (item.provider !== "grokbot") {
        throw new AltProviderError("provider_error", "ALT 必須由 GrokBot 生成");
      }
      effectiveCandidates = item.keywordCandidates;
      generated = {
        draft: item.draft,
        result: {
          text: "",
          provider: "grokbot",
          model: item.model,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
        },
        imageHash: "",
        issues: item.issues,
        risk: item.risk,
      };

    const { data: updated, error: updateError } = await admin
      .from("alt_suggestions")
      .update(
        suggestionPatchFromGenerated({
          image,
          generated,
          keyword,
          keywordCandidates: effectiveCandidates,
          pageEvidence,
        }),
      )
      .eq("id", suggestionId)
      .select("*")
      .single();
    if (updateError) throw updateError;

    await updateRunCounts(admin, run.id, settings.model);

    return {
      suggestion: updated as AltSuggestionRow,
      usage: await usageSummary(admin, settings),
    };
  } catch (error) {
    const code = error instanceof AltRequestError
      ? error.code
      : error instanceof AltFetchError
        ? error.code
        : error instanceof AltProviderError
          ? error.code
          : error instanceof AltModelParseError
            ? error.code
            : "generate_failed";
    const message = error instanceof Error ? error.message : String(error);
    await admin
      .from("alt_suggestions")
      .update({
        status: "failed",
        risk: "medium",
        issues: [{ id: code, severity: "hard", message: truncateText(message, 500) }],
      })
      .eq("id", suggestionId);
    throw error;
  }
}

async function handleVerify(admin: DbClient, body: Record<string, unknown>): Promise<AltVerifyResult> {
  const run = await loadRun(admin, asString(body.run_id));
  const allowedHosts = await loadAllowedHosts(admin);
  const fetched = await fetchPageHtml(run.page_url, allowedHosts);
  const analysis = analyzePage(fetched.html, fetched.finalUrl, { imageLimit: 500 });
  const suggestions = await loadSuggestions(admin, run.id);
  const approved = suggestions.filter(
    (suggestion) =>
      (suggestion.status === "pending" ||
        suggestion.status === "approved" ||
        suggestion.status === "exported") &&
      (suggestion.decorative || normalizeWhitespace(suggestion.final_alt || suggestion.suggested_alt).length > 0),
  );

  const byKey = new Map(
    analysis.images.map((image) => [image.imageKey, image]),
  );
  const byUrl = new Map<string, AltImageCandidate[]>();
  for (const image of analysis.images) {
    const key = normalizeAssetUrl(image.url);
    const list = byUrl.get(key) || [];
    list.push(image);
    byUrl.set(key, list);
  }

  const missing: AltVerifyResult["missing"] = [];
  let matched = 0;

  for (const suggestion of approved) {
    const expected = normalizeWhitespace(suggestion.final_alt || suggestion.suggested_alt);
    const key = String(suggestion.image_key || "");
    let image = key ? byKey.get(key) : undefined;
    if (!image) {
      const sameUrl = byUrl.get(normalizeAssetUrl(suggestion.image_url)) || [];
      const occurrence = Number(suggestion.occurrence_index) || 0;
      image = sameUrl[Math.min(occurrence, Math.max(0, sameUrl.length - 1))];
    }
    const actual = image ? image.currentAlt : "";
    if (normalizeForCompare(actual) === normalizeForCompare(expected)) {
      matched += 1;
    } else {
      missing.push({
        image_url: suggestion.image_url,
        image_key: suggestion.image_key || undefined,
        expected,
        actual,
      });
    }
  }

  return {
    checked: approved.length,
    matched,
    missing,
    note: analysis.hasMore
      ? `這頁有 ${analysis.imageTotal} 個圖片實例，驗證只比對前 ${analysis.images.length} 個。`
      : undefined,
  };
}

async function handleDeleteRun(
  admin: DbClient,
  body: Record<string, unknown>,
  roleTag: string | null,
) {
  if (!canManageAltPilot(roleTag)) {
    throw new AltRequestError("forbidden", "只有管理人員可以刪除歷史紀錄。", 403);
  }

  const runId = asString(body.run_id).trim();
  if (!runId) throw new AltRequestError("invalid_run", "缺少 run_id", 400);

  const { error } = await admin.from("alt_runs").delete().eq("id", runId);
  if (error) throw error;
  return { deleted: runId };
}

function requireSyncManager(roleTag: string | null): void {
  if (!canManageAltPilot(roleTag)) {
    throw new AltRequestError(
      "forbidden",
      "自動寫入會直接修改線上網站，只有管理人員可以執行；其他人可用 CSV／手動指引。",
      403,
    );
  }
}

async function handleListSiteTargets(admin: DbClient) {
  const ready = await altSyncSchemaReady(admin);
  if (!ready) {
    return { schema_ready: false, targets: [] as AltSiteTargetRow[] };
  }
  return { schema_ready: true, targets: await loadSiteTargets(admin) };
}

async function handleSaveSiteTarget(
  admin: DbClient,
  body: Record<string, unknown>,
  roleTag: string | null,
) {
  requireSyncManager(roleTag);
  const target = await saveSiteTarget(admin, body.target ?? body);
  return { target };
}

async function handlePreflight(
  admin: DbClient,
  body: Record<string, unknown>,
  appUserId: string | null,
) {
  await purgeExpiredSyncJobs(admin);
  return buildPreflight(admin, {
    runId: asString(body.run_id).trim(),
    siteTargetId: asString(body.site_target_id).trim() || undefined,
    suggestionIds: Array.isArray(body.suggestion_ids)
      ? (body.suggestion_ids as unknown[]).map((id) => String(id)).filter(Boolean)
      : undefined,
    appUserId,
  });
}

async function handleSyncApproved(
  admin: DbClient,
  body: Record<string, unknown>,
  roleTag: string | null,
) {
  requireSyncManager(roleTag);
  return executeSync(admin, {
    jobId: asString(body.job_id).trim(),
    confirm: body.confirm === true,
    publish: body.publish === true ? true : body.publish === false ? false : undefined,
  });
}

async function handleRetrySyncItem(
  admin: DbClient,
  body: Record<string, unknown>,
  roleTag: string | null,
) {
  requireSyncManager(roleTag);
  return retrySyncItem(admin, {
    jobId: asString(body.job_id).trim(),
    itemId: asString(body.item_id).trim(),
  });
}

async function handleVerifySync(
  admin: DbClient,
  body: Record<string, unknown>,
  roleTag: string | null,
) {
  requireSyncManager(roleTag);
  const jobId = asString(body.job_id).trim();
  const bundle = await loadJobBundle(admin, jobId);
  const target = bundle.job.site_target_id
    ? await loadSiteTargetById(admin, String(bundle.job.site_target_id))
    : null;
  const allowedHosts = await loadAllowedHosts(admin, target);
  return verifySync(admin, { jobId, allowedHosts });
}

async function handleSyncJob(admin: DbClient, body: Record<string, unknown>) {
  const bundle = await loadJobBundle(admin, asString(body.job_id).trim());
  return { job: bundle.job, items: bundle.items };
}

async function handlePluginCreatePairing(
  admin: DbClient,
  body: Record<string, unknown>,
  appUserId: string | null,
  roleTag: string | null,
): Promise<Record<string, unknown>> {
  if (!canManageAltPilot(roleTag)) {
    throw new AltRequestError("forbidden", "只有管理人員可以建立 Framer 插件配對碼。", 403);
  }
  if (!appUserId) throw new AltRequestError("unauthorized", "缺少使用者身份。", 401);
  const targetId = asString(body.site_target_id).trim();
  const target = await loadSiteTargetById(admin, targetId);
  if (!target) throw new AltRequestError("target_not_found", "找不到站點設定。", 404);
  if (target.platform !== "framer") {
    throw new AltRequestError("not_framer", "這個站點不是 Framer。", 400);
  }
  const projectId = asString(target.framer_project_id).trim();
  if (!projectId) {
    throw new AltRequestError("project_missing", "站點尚未設定 Framer project id。", 400);
  }

  const now = Date.now();
  let code = "";
  for (let attempt = 0; attempt < 8; attempt += 1) {
    code = String(Math.floor(100000 + Math.random() * 900000));
    const { data: existing } = await admin
      .from("alt_plugin_sessions")
      .select("id")
      .eq("pairing_code", code)
      .maybeSingle();
    if (!existing) break;
    code = "";
  }
  if (!code) throw new AltRequestError("code_failed", "無法產生配對碼，請重試。", 500);

  const expiresAt = new Date(now + 5 * 60 * 1000).toISOString();
  const { data: created, error: insertError } = await admin
    .from("alt_plugin_sessions")
    .insert({
      pairing_code: code,
      user_id: appUserId,
      site_target_id: target.id,
      project_id: projectId,
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id, pairing_code, expires_at")
    .single();
  if (insertError) throw insertError;
  return {
    session_id: created.id,
    code: created.pairing_code,
    expires_at: created.expires_at,
    project_id: projectId,
  };
}

async function handlePluginPresence(
  admin: DbClient,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const targetId = asString(body.site_target_id).trim();
  if (!targetId) throw new AltRequestError("missing_target", "缺少 site target。", 400);
  const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("alt_plugin_sessions")
    .select("project_id, last_seen_at, status")
    .eq("site_target_id", targetId)
    .eq("status", "paired")
    .gte("last_seen_at", cutoff)
    .order("last_seen_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return {
    online: Boolean(data),
    project_id: data?.project_id || "",
    last_seen_at: data?.last_seen_at || "",
  };
}

async function handlePluginCreateTask(
  admin: DbClient,
  body: Record<string, unknown>,
  appUserId: string | null,
  roleTag: string | null,
): Promise<Record<string, unknown>> {
  if (!canManageAltPilot(roleTag)) {
    throw new AltRequestError("forbidden", "只有管理人員可以送到 Framer 插件。", 403);
  }
  const runId = asString(body.run_id).trim();
  const siteTargetId = asString(body.site_target_id).trim();
  const suggestionIds = Array.isArray(body.suggestion_ids)
    ? body.suggestion_ids.map((id) => asString(id)).filter(Boolean)
    : [];
  if (!runId) throw new AltRequestError("missing_run", "缺少 run id。", 400);
  if (!siteTargetId) throw new AltRequestError("missing_target", "缺少 site target。", 400);
  if (suggestionIds.length === 0) {
    throw new AltRequestError("missing_suggestions", "沒有可送出的 ALT。", 400);
  }

  const preflight = await buildPreflight(admin, {
    runId,
    siteTargetId,
    suggestionIds,
    appUserId,
  });
  const ready = preflight.items.filter(
    (item) => item.status === "ready" && item.external_object_id,
  );
  if (ready.length === 0) {
    throw new AltRequestError(
      "nothing_ready",
      preflight.blockers[0] || "沒有可寫入的 Framer 圖層。",
      400,
    );
  }
  const payload = ready.map((item) => ({
    suggestion_id: item.suggestion_id,
    image_key: item.image_key,
    image_url: item.image_url,
    before_alt: item.before_alt,
    after_alt: item.after_alt,
    external_object_id: item.external_object_id,
    external_object_type: "FramerNode",
    page_url: preflight.page_url,
    mapping_note: item.mapping_note,
  }));
  const { data: task, error: insertError } = await admin
    .from("alt_plugin_tasks")
    .insert({
      site_target_id: siteTargetId,
      run_id: runId,
      suggestion_ids: suggestionIds,
      payload,
      status: "pending",
      created_by: appUserId,
    })
    .select("id, created_at")
    .single();
  if (insertError) throw insertError;
  return {
    task_id: task.id,
    created_at: task.created_at,
    items_count: payload.length,
    page_url: preflight.page_url,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders, status: 200 });
  }
  if (req.method !== "POST") {
    return errorResponse("method_not_allowed", "只接受 POST", 405);
  }

  try {
    const admin = adminClient();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asString(body.action);

    // Worker callback path：唔需要 Supabase 用戶 JWT，只用 webhook token 驗證。
    // 同時接受舊 routine 的 body（冇 action，只有 task_id + results），避免 401。
    const isGrokbotCallback =
      action === "grokbot_task_result" ||
      (!action && Boolean(asString(body.task_id).trim()) && Array.isArray(body.results));
    if (isGrokbotCallback) {
      const expected = (Deno.env.get("GROK_BOT_FILL_WEBHOOK_TOKEN") || "").trim();
      const provided = asString(body.token).trim();
      if (!expected || !safeEqual(provided, expected)) {
        return errorResponse("unauthorized", "無效的 Grok Bot callback token", 401);
      }
      const results = Array.isArray(body.results)
        ? (body.results as Array<Record<string, unknown>>)
        : [];
      try {
        const data = await recordGrokbotTaskResult(admin, {
          taskId: asString(body.task_id).trim(),
          results,
        });
        return jsonResponse({ ok: true, data });
      } catch (callbackError) {
        return errorResponse(
          "callback_error",
          callbackError instanceof Error ? callbackError.message : String(callbackError),
          400,
        );
      }
    }

    if (action === "shopify_credential_import") {
      const expected = (
        Deno.env.get("SHOPIFY_CREDENTIAL_IMPORT_TOKEN") ||
        Deno.env.get("GROK_BOT_FILL_WEBHOOK_TOKEN") ||
        ""
      ).trim();
      const provided = asString(body.token).trim();
      if (!expected || !safeEqual(provided, expected)) {
        return errorResponse("unauthorized", "無效的 Shopify credential import token", 401);
      }
      const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
      try {
        const data = await importShopifyCredentials(admin, rows);
        return jsonResponse({ ok: true, data });
      } catch (importError) {
        return errorResponse(
          "import_error",
          importError instanceof Error ? importError.message : String(importError),
          400,
        );
      }
    }

    if (action === "shopify_fill_canary") {
      const expected = (
        Deno.env.get("SHOPIFY_CREDENTIAL_IMPORT_TOKEN") ||
        Deno.env.get("GROK_BOT_FILL_WEBHOOK_TOKEN") ||
        ""
      ).trim();
      const provided = asString(body.token).trim();
      if (!expected || !safeEqual(provided, expected)) {
        return errorResponse("unauthorized", "無效的 Shopify canary token", 401);
      }
      const preflight = await buildPreflight(admin, {
        runId: asString(body.run_id).trim(),
        siteTargetId: asString(body.site_target_id).trim(),
        suggestionIds: Array.isArray(body.suggestion_ids)
          ? body.suggestion_ids.map((id) => asString(id)).filter(Boolean)
          : [],
        appUserId: null,
      });
      if (!preflight.can_sync) {
        return jsonResponse({ ok: true, data: { preflight } });
      }
      const synced = await executeSync(admin, {
        jobId: preflight.job_id,
        confirm: true,
        publish: true,
      });
      return jsonResponse({ ok: true, data: { preflight, synced } });
    }

    const auth = await authenticate(admin, req);

    if (action === "discover") {
      return jsonResponse({ ok: true, data: await handleDiscover(admin, body) });
    }
    if (action === "diagnose_site") {
      return jsonResponse({ ok: true, data: await handleDiagnoseSite(admin, body) });
    }
    if (action === "analyze") {
      return jsonResponse({ ok: true, data: await handleAnalyze(admin, body, auth.appUserId) });
    }
    if (action === "generate") {
      return jsonResponse({ ok: true, data: await handleGenerate(admin, body) });
    }
    if (action === "regenerate") {
      return jsonResponse({ ok: true, data: await handleRegenerate(admin, body) });
    }
    if (action === "verify") {
      return jsonResponse({ ok: true, data: await handleVerify(admin, body) });
    }
    if (action === "delete_run") {
      return jsonResponse({
        ok: true,
        data: await handleDeleteRun(admin, body, auth.appRoleTag),
      });
    }
    if (action === "list_site_targets") {
      return jsonResponse({ ok: true, data: await handleListSiteTargets(admin) });
    }
    if (action === "save_site_target") {
      return jsonResponse({
        ok: true,
        data: await handleSaveSiteTarget(admin, body, auth.appRoleTag),
      });
    }
    if (action === "preflight_sync") {
      return jsonResponse({
        ok: true,
        data: await handlePreflight(admin, body, auth.appUserId),
      });
    }
    if (action === "sync_approved") {
      return jsonResponse({
        ok: true,
        data: await handleSyncApproved(admin, body, auth.appRoleTag),
      });
    }
    if (action === "retry_sync_item") {
      return jsonResponse({
        ok: true,
        data: await handleRetrySyncItem(admin, body, auth.appRoleTag),
      });
    }
    if (action === "verify_sync") {
      return jsonResponse({
        ok: true,
        data: await handleVerifySync(admin, body, auth.appRoleTag),
      });
    }
    if (action === "sync_job") {
      return jsonResponse({ ok: true, data: await handleSyncJob(admin, body) });
    }
    if (action === "plugin_create_pairing") {
      return jsonResponse({
        ok: true,
        data: await handlePluginCreatePairing(admin, body, auth.appUserId, auth.appRoleTag),
      });
    }
    if (action === "plugin_presence") {
      return jsonResponse({ ok: true, data: await handlePluginPresence(admin, body) });
    }
    if (action === "plugin_create_task") {
      return jsonResponse({
        ok: true,
        data: await handlePluginCreateTask(admin, body, auth.appUserId, auth.appRoleTag),
      });
    }
    if (action === "grokbot_status") {
      return jsonResponse({
        ok: true,
        data: await getGrokbotStatus(admin, {
          siteId: asString(body.site_id) || null,
          runId: asString(body.run_id) || null,
        }),
      });
    }
    if (action === "grokbot_fill") {
      const suggestionIds = Array.isArray(body.suggestion_ids)
        ? body.suggestion_ids.map((id) => asString(id)).filter(Boolean)
        : [];
      return jsonResponse({
        ok: true,
        data: await executeGrokbotFill(admin, {
          runId: asString(body.run_id).trim(),
          suggestionIds,
          siteTargetId: asString(body.site_target_id).trim() || undefined,
          publish: body.publish === true,
          enqueueOffline: body.enqueue_offline === true,
          appUserId: auth.appUserId,
          roleTag: auth.appRoleTag,
        }),
      });
    }
    if (action === "grokbot_task") {
      return jsonResponse({
        ok: true,
        data: { task: await getGrokbotTask(admin, asString(body.task_id).trim()) },
      });
    }

    return errorResponse("invalid_action", `未知的 action：${action || "（空白）"}`, 400);
  } catch (error) {
    if (error instanceof AltRequestError) {
      return errorResponse(error.code, error.message, error.status);
    }
    if (error instanceof AltSyncRequestError) {
      return errorResponse(error.code, error.message, error.status);
    }
    if (error instanceof AltFetchError) {
      return errorResponse(error.code, error.message, error.status);
    }
    if (error instanceof AltProviderError) {
      return errorResponse(error.code, error.message, error.status);
    }
    if (error instanceof AltModelParseError) {
      return errorResponse(error.code, error.message, 422);
    }
    if (isMissingTable(error)) {
      return errorResponse(
        "schema_missing",
        `ALT 助手資料表尚未建立，請先執行 migration（20261125183000_alt_pilot.sql、${ALT_SYNC_MIGRATION_FILE}）。`,
        500,
      );
    }
    if (isMissingColumn(error)) {
      return errorResponse(
        "schema_missing",
        `ALT 助手 v2 欄位尚未建立，請先執行 migration（${ALT_SYNC_MIGRATION_FILE}）。`,
        500,
      );
    }
    console.error("[alt-pilot] unexpected error", error);
    return errorResponse(
      "internal_error",
      error instanceof Error ? error.message : "ALT 助手發生未預期錯誤",
      500,
    );
  }
});
