/**
 * 社媒自動化營運 V2 · 兩階段生成流水線（Stage 1 主文 → Stage 2 分組分流）
 *
 * 契約：docs/content-social-v2-api-contract.md §2
 * 設計書：docs/content-social-v2-design.md §4.2
 *
 * 流程：
 *   1. 選站：手動 site_ids → 或依 event.matched_tags（空時 LLM 分類並回寫）
 *      再過濾 active + primary_tag、站點每日主文上限、分組每日承接上限，
 *      同標籤多站或站點有 site_fit_rules 時做受眾適配判斷。
 *   2. Stage 1：同一 (event_id, site_id) 已有主文就複用；否則組 ContentBrief
 *      → Gemini 產主文 → insert content_articles（origin='hotspot'）
 *      → slug/canonical → 非同步 kick generate_media（失敗不擋主文）。
 *   3. Stage 2：對該站符合條件的分組呼叫 deriveForArticle（只補缺的），
 *      產出 content_social_posts + content_social_targets。
 *
 * 重要：分組的 promotion_url **不得**注入主文（設計書 §3 #1 職責分離）；
 *      主文配圖只生成一次，所有分組共用（不變量 4）。
 */

import {
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_URL,
  serviceClient,
} from "./contentAuth.ts";
import {
  checkSiteAudienceFit,
  classifyEventPrimaryTags,
  generateSocialSiteArticle,
  SocialLlmError,
} from "./contentSocialLlm.ts";
import { deriveForArticle, SocialDeriveError } from "./contentSocialDerive.ts";
import { renderMarkdownToHtml } from "../../../src/lib/contentGenerate.ts";
import {
  canonicalUrl,
  DEFAULT_BRAND_VOICE,
  DEFAULT_SEO_DEFAULTS,
  ensureUniqueSlug,
  HONG_KONG_TIME_ZONE,
  slugifyTitle,
  todayInZone,
  zonedWallTimeToUtc,
} from "../../../src/lib/contentFormat.ts";
import { emptyMediaManifest, parseEditorialProfile } from "../../../src/lib/contentDomains.ts";
import { buildDeriveSocialDistributionsJobPayload } from "../../../src/lib/contentSocialJobs.ts";
import type { ContentBrief } from "../../../src/lib/contentTypes.ts";

type Db = ReturnType<typeof serviceClient>;

const CHUNK_SIZE = 100;
/** 單站 Stage 1 給模型的時間上限（整個請求仍受呼叫端 deadlineAt 控制）。 */
const STAGE1_TIMEOUT_MS = 55_000;

export interface PipelineEvent {
  id: string;
  title: string;
  summary: string | null;
  url?: string | null;
  matched_tags?: string[] | null;
}

export interface PipelineArticle {
  article_id: string;
  site_id: string;
  site_name: string;
  title: string;
  status: string;
  /** true = 本次新建；false = 複用既有主文 */
  created: boolean;
}

export interface PipelineSkippedSite {
  site_id: string;
  site_name: string;
  reason: string;
}

export interface PipelineResult {
  articles: PipelineArticle[];
  /** 新分流包的 DB 資料列（由呼叫端 hydrate 成 SocialPostView） */
  posts: Record<string, unknown>[];
  skipped: PipelineSkippedSite[];
  warnings: string[];
}

export interface GenerateForEventV2Options {
  /** 手動指定主站；未帶 = 依熱點標籤自動選站 */
  siteIds?: string[];
  /**
   * 選題窗口指定的分組。
   * 省略＝該主站符合每日上限的分組都可派發。
   * 空陣列＝只產主文，不派分流。
   */
  selectedGroupIds?: string[];
  /** 本次最多寫入幾篇分流包（軟上限，主要給 auto_tick 的每日預算用） */
  maxPosts?: number;
  /** 時間預算（epoch ms）：超時未完成的分組留給 derive_for_article 或下次 tick */
  deadlineAt?: number;
}

interface PipelineSite {
  id: string;
  name: string;
  domain: string | null;
  primary_tag: string;
  daily_article_limit: number;
  site_fit_rules: string | null;
  locale: string;
  timezone: string;
  editorial_profile: unknown;
  brand_voice: unknown;
  seo_defaults: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

/** 香港時間今日 00:00 的 UTC ISO（所有每日配額同一口徑）。 */
function hktDayStartIso(): string {
  const date = todayInZone(HONG_KONG_TIME_ZONE);
  return zonedWallTimeToUtc(date, "00:00", HONG_KONG_TIME_ZONE).toISOString();
}

/** 讀所有 active 站點的寫作設定；站點主檔（名稱／網域）一次補齊。 */
async function loadActiveSites(db: Db): Promise<PipelineSite[]> {
  const { data: siteRows, error } = await db
    .from("content_sites")
    .select(
      "website_profile_id, primary_tag, daily_article_limit, site_fit_rules, locale, timezone, editorial_profile, brand_voice, seo_defaults",
    )
    .eq("status", "active")
    .order("website_profile_id", { ascending: true });
  if (error) throw new Error(`讀取主站設定失敗：${error.message}`);
  const rows = (siteRows ?? []) as {
    website_profile_id: string;
    primary_tag: string | null;
    daily_article_limit: number | null;
    site_fit_rules: string | null;
    locale: string | null;
    timezone: string | null;
    editorial_profile: unknown;
    brand_voice: unknown;
    seo_defaults: unknown;
  }[];
  if (rows.length === 0) return [];

  const profiles = new Map<string, { name: string; domain: string | null }>();
  for (const batch of chunk(rows.map((row) => row.website_profile_id), CHUNK_SIZE)) {
    const { data: profileRows } = await db
      .from("webandsystem_list")
      .select("id, website_name, domain_url")
      .in("id", batch);
    for (const row of (profileRows ?? []) as {
      id: string;
      website_name: string | null;
      domain_url: string | null;
    }[]) {
      profiles.set(row.id, {
        name: text(row.website_name) || "主站",
        domain: text(row.domain_url) || null,
      });
    }
  }

  return rows
    .filter((row) => Boolean(text(row.primary_tag)))
    .map((row) => {
      const profile = profiles.get(row.website_profile_id);
      return {
        id: row.website_profile_id,
        name: profile?.name ?? "主站",
        domain: profile?.domain ?? null,
        primary_tag: text(row.primary_tag),
        daily_article_limit: Math.max(0, Math.trunc(Number(row.daily_article_limit ?? 0)) || 0),
        site_fit_rules: text(row.site_fit_rules) || null,
        locale: text(row.locale) || "zh-HK",
        timezone: text(row.timezone) || HONG_KONG_TIME_ZONE,
        editorial_profile: row.editorial_profile,
        brand_voice: row.brand_voice,
        seo_defaults: row.seo_defaults,
      };
    });
}

/** 讀事件的 matched_tags（欄位不存在或查詢失敗時回 null，退回自動分類）。 */
async function loadMatchedTags(db: Db, event: PipelineEvent): Promise<string[] | null> {
  if (Array.isArray(event.matched_tags)) return event.matched_tags;
  const { data, error } = await db
    .from("content_hot_events")
    .select("matched_tags")
    .eq("id", event.id)
    .maybeSingle();
  if (error) return null;
  const raw = (data as { matched_tags?: unknown } | null)?.matched_tags;
  return Array.isArray(raw)
    ? raw.map((tag) => text(tag)).filter(Boolean)
    : null;
}

/**
 * 選出這次要產主文的站點：
 *   - 手動 siteIds：只處理指定站（必須是 active 且有 primary_tag）
 *   - 自動：依 matched_tags／分類結果對主站標籤；沒有命中就回空陣列，不再塞給全部站
 */
async function resolveTargetSites(
  db: Db,
  event: PipelineEvent,
  siteIds?: string[],
): Promise<{ sites: PipelineSite[]; warnings: string[] }> {
  const warnings: string[] = [];
  const sites = await loadActiveSites(db);
  if (sites.length === 0) return { sites: [], warnings };

  const requested = (siteIds ?? []).map((id) => text(id)).filter(Boolean);
  if (requested.length > 0) {
    const wanted = new Set(requested);
    return { sites: sites.filter((site) => wanted.has(site.id)), warnings };
  }

  let matched = await loadMatchedTags(db, event);
  if (!matched || matched.length === 0) {
    const activeTags = [...new Set(sites.map((site) => site.primary_tag))];
    try {
      matched = await classifyEventPrimaryTags(
        { title: event.title, summary: event.summary, url: event.url ?? null },
        activeTags,
      );
    } catch (error) {
      warnings.push(`主站標籤分類失敗，已跳過：${error instanceof Error ? error.message : String(error)}`);
      return { sites: [], warnings };
    }
    if (matched.length > 0) {
      // 回寫分類結果：下一次 auto_tick／雷達不必再花一次 Token
      const { error } = await db
        .from("content_hot_events")
        .update({ matched_tags: matched })
        .eq("id", event.id);
      if (error) {
        console.warn(`[content-social-pipeline] 回寫 matched_tags 失敗（${event.id}）：${error.message}`);
      }
    }
  }

  const tags = new Set((matched ?? []).map((tag) => text(tag)).filter(Boolean));
  if (tags.size === 0) {
    warnings.push("熱點沒有命中任何主站標籤，已跳過");
    return { sites: [], warnings };
  }
  const pool = sites.filter((site) => tags.has(site.primary_tag));
  if (pool.length === 0) {
    warnings.push("命中的標籤沒有對應的 active 主站，已跳過");
    return { sites: [], warnings };
  }
  return { sites: pool, warnings };
}

/** 站點今日已建立的熱點主文數（HKT 日界，不含已刪除）。 */
async function countTodayHotspotArticles(
  db: Db,
  siteId: string,
  dayStartIso: string,
): Promise<number> {
  const { count, error } = await db
    .from("content_articles")
    .select("id", { count: "exact", head: true })
    .eq("site_id", siteId)
    .eq("origin", "hotspot")
    .is("deleted_at", null)
    .gte("created_at", dayStartIso);
  if (error) {
    console.warn(`[content-social-pipeline] 統計站點今日主文失敗（${siteId}）：${error.message}`);
    return 0;
  }
  return count ?? 0;
}

/**
 * 分組每日承接上限：`daily_distribution_limit = 0` 跟隨主站全部。
 * 回傳「本次允許派發的 group_ids」；null = 該站沒有任何上限限制。
 */
async function resolveDerivableGroupIds(
  db: Db,
  siteId: string,
  dayStartIso: string,
): Promise<string[] | null> {
  const { data: groupRows, error } = await db
    .from("content_social_groups")
    .select("id, daily_distribution_limit")
    .eq("target_site_id", siteId)
    .eq("archived", false);
  if (error) {
    console.warn(`[content-social-pipeline] 讀取分組承接上限失敗（${siteId}）：${error.message}`);
    return null;
  }
  const rows = (groupRows ?? []) as { id: string; daily_distribution_limit: number | null }[];
  const limited = rows.filter(
    (row) => Math.max(0, Math.trunc(Number(row.daily_distribution_limit ?? 0)) || 0) > 0,
  );
  if (limited.length === 0) return null;

  const counts = new Map<string, number>();
  const { data: postRows, error: postError } = await db
    .from("content_social_posts")
    .select("group_id")
    .in("group_id", limited.map((row) => row.id))
    .not("article_id", "is", null)
    .gte("created_at", dayStartIso);
  if (!postError) {
    for (const row of (postRows ?? []) as { group_id: string | null }[]) {
      if (!row.group_id) continue;
      counts.set(row.group_id, (counts.get(row.group_id) ?? 0) + 1);
    }
  }

  const allowed: string[] = [];
  for (const row of rows) {
    const limit = Math.max(0, Math.trunc(Number(row.daily_distribution_limit ?? 0)) || 0);
    if (limit > 0 && (counts.get(row.id) ?? 0) >= limit) continue;
    allowed.push(row.id);
  }
  return allowed;
}

/** 同一事件 × 同一主站唯一主文（DB 部分唯一索引保證）。 */
async function findEventSiteArticle(
  db: Db,
  eventId: string,
  siteId: string,
): Promise<{ id: string; title: string | null; status: string } | null> {
  const { data, error } = await db
    .from("content_articles")
    .select("id, title, status")
    .eq("event_id", eventId)
    .eq("site_id", siteId)
    .is("deleted_at", null)
    .neq("status", "cancelled")
    .limit(1)
    .maybeSingle();
  if (error) {
    console.warn(`[content-social-pipeline] 讀取既有主文失敗（${siteId}）：${error.message}`);
    return null;
  }
  return (data as { id: string; title: string | null; status: string } | null) ?? null;
}

/** 組 Stage 1 的 ContentBrief（沿用 enrich 的 brief 組法，但不注入分組推廣連結）。 */
function buildStage1Brief(
  site: PipelineSite,
  event: PipelineEvent,
  siteName: string,
  domain: string | null,
  sectionName: string | null,
): ContentBrief {
  const profile = parseEditorialProfile(site.editorial_profile);
  const voice = { ...DEFAULT_BRAND_VOICE, ...asRecord(site.brand_voice) } as typeof DEFAULT_BRAND_VOICE;
  const seo = { ...DEFAULT_SEO_DEFAULTS, ...asRecord(site.seo_defaults) } as typeof DEFAULT_SEO_DEFAULTS;
  const direction = [profile.summary, profile.preferences, profile.note].filter(Boolean).join("\n");
  return {
    siteId: site.id,
    siteName,
    domain,
    locale: site.locale,
    timezone: site.timezone,
    keyword: event.title,
    keywordIntent: null,
    cluster: site.primary_tag,
    audience: text((voice as { audience?: unknown }).audience),
    tone: text((voice as { tone?: unknown }).tone),
    cta: text((voice as { cta?: unknown }).cta),
    factBoundaries: text((voice as { factBoundaries?: unknown }).factBoundaries),
    bannedWords: Array.isArray((voice as { bannedWords?: unknown }).bannedWords)
      ? ((voice as { bannedWords: unknown[] }).bannedWords).map((item) => text(item)).filter(Boolean)
      : [],
    sectionName,
    wordCountMin: Number((seo as { wordCountMin?: unknown }).wordCountMin) || DEFAULT_SEO_DEFAULTS.wordCountMin,
    wordCountMax: Number((seo as { wordCountMax?: unknown }).wordCountMax) || DEFAULT_SEO_DEFAULTS.wordCountMax,
    internalLinksMin: 0,
    internalLinksMax: Number((seo as { internalLinksMax?: unknown }).internalLinksMax) || DEFAULT_SEO_DEFAULTS.internalLinksMax,
    internalLinkCandidates: [],
    existingTitles: profile.sampleTitles,
    publishAt: null,
    language: site.locale,
    writingDirection: direction || null,
    sourceMaterial: [
      `熱點原題：${event.title}`,
      event.summary ? `摘要：${event.summary}` : "",
    ].filter(Boolean).join("\n"),
    style: profile.style,
    // 站點層若設定 default_promotion_url，仍只作用在「主文」；分組 promotion_url 不進主文
    promotion: null,
  };
}

/** 站點既有 slug（避免主文撞同一站既有文章）。查詢失敗回空陣列。 */
async function loadExistingSlugs(db: Db, siteId: string): Promise<string[]> {
  const { data, error } = await db
    .from("content_articles")
    .select("slug")
    .eq("site_id", siteId)
    .limit(400);
  if (error) return [];
  return ((data ?? []) as { slug: string | null }[])
    .map((row) => text(row.slug))
    .filter(Boolean);
}

/** 非同步 kick 主文配圖：用內部 service_role 呼叫 generate_media，失敗只記錄。 */
function kickArticleMedia(articleId: string): void {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return;
  const work = (async () => {
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/content-social`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          apikey: SUPABASE_SERVICE_ROLE_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "generate_media",
          article_id: articleId,
          queue_missing: true,
        }),
      });
      if (!response.ok) {
        console.warn(`[content-social-pipeline] 排程主文配圖失敗（${articleId}）：HTTP ${response.status}`);
      }
    } catch (error) {
      console.warn(
        `[content-social-pipeline] 排程主文配圖失敗（${articleId}）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  })();
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void } })
    .EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(work);
  else void work;
}

/**
 * Stage 2 保險：主文建立／複用後排一個 `derive_social_distributions` job。
 * inline Stage 2 若因 95 秒預算或單組 LLM 失敗而漏組，worker 會用 only_missing
 * 只補缺的組，不會重寫已存在的分流包。排 job 失敗不可阻擋主文產出。
 */
async function enqueueDeriveDistributionsJob(
  db: Db,
  articleId: string,
  groupIds?: string[],
): Promise<void> {
  try {
    const { error } = await db.from("content_jobs").insert({
      type: "derive_social_distributions",
      payload: buildDeriveSocialDistributionsJobPayload(articleId, groupIds),
      status: "queued",
      run_at: new Date(Date.now() + 30_000).toISOString(),
      max_attempts: 3,
    });
    if (error && String((error as { code?: string }).code ?? "") !== "23505") {
      console.warn(
        `[content-social-pipeline] enqueue derive job 失敗（${articleId}）：${error.message}`,
      );
    }
  } catch (error) {
    console.warn(
      `[content-social-pipeline] enqueue derive job 例外（${articleId}）：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/**
 * 流水線主入口：回傳本次建立／複用的主文與新分流包資料列。
 * 單一站或單一組失敗只記 skipped/warnings，不讓整批回滾。
 */
export async function generateForEventV2(
  db: Db,
  event: PipelineEvent,
  options: GenerateForEventV2Options = {},
): Promise<PipelineResult> {
  const skipped: PipelineSkippedSite[] = [];
  const warnings: string[] = [];
  let requestedSiteIds = options.siteIds;
  if ((!requestedSiteIds || requestedSiteIds.length === 0) && options.selectedGroupIds && options.selectedGroupIds.length > 0) {
    const { data: groupRows, error: groupError } = await db
      .from("content_social_groups")
      .select("target_site_id")
      .in("id", options.selectedGroupIds);
    if (groupError) {
      warnings.push(`讀取選中分組的主站失敗：${groupError.message}`);
    } else {
      requestedSiteIds = [...new Set(
        ((groupRows ?? []) as { target_site_id: string | null }[])
          .map((row) => text(row.target_site_id))
          .filter(Boolean),
      )];
    }
  }
  const { sites: matchedSites, warnings: siteWarnings } = await resolveTargetSites(
    db,
    event,
    requestedSiteIds,
  );
  warnings.push(...siteWarnings);
  if (matchedSites.length === 0) {
    return { articles: [], posts: [], skipped, warnings };
  }

  const dayStart = hktDayStartIso();
  const candidateSites: PipelineSite[] = [];
  for (const site of matchedSites) {
    if (site.daily_article_limit > 0) {
      const used = await countTodayHotspotArticles(db, site.id, dayStart);
      if (used >= site.daily_article_limit) {
        skipped.push({
          site_id: site.id,
          site_name: site.name,
          reason: `daily_article_limit（今日 ${used}/${site.daily_article_limit}）`,
        });
        continue;
      }
    }
    candidateSites.push(site);
  }
  if (candidateSites.length === 0) {
    return { articles: [], posts: [], skipped, warnings };
  }

  // 受眾適配：只有「同主標籤多站」或「站點有 site_fit_rules」才呼叫，單站且無規則不燒 Token
  const tagCounts = new Map<string, number>();
  for (const site of candidateSites) {
    tagCounts.set(site.primary_tag, (tagCounts.get(site.primary_tag) ?? 0) + 1);
  }
  const fitSites: PipelineSite[] = [];
  for (const site of candidateSites) {
    const needsFit = Boolean(site.site_fit_rules) || (tagCounts.get(site.primary_tag) ?? 0) > 1;
    if (!needsFit) {
      fitSites.push(site);
      continue;
    }
    const profile = parseEditorialProfile(site.editorial_profile);
    const voice = { ...DEFAULT_BRAND_VOICE, ...asRecord(site.brand_voice) } as typeof DEFAULT_BRAND_VOICE;
    let fit = { fit: true, reason: "" };
    try {
      fit = await checkSiteAudienceFit(
        { title: event.title, summary: event.summary },
        {
          name: site.name,
          primary_tag: site.primary_tag,
          site_fit_rules: site.site_fit_rules,
          audience: text((voice as { audience?: unknown }).audience),
          tone: text((voice as { tone?: unknown }).tone),
          summary: profile.summary,
        },
      );
    } catch (error) {
      warnings.push(`${site.name}：受眾適配判斷失敗，預設放行（${error instanceof Error ? error.message : String(error)}）`);
    }
    if (fit.fit) {
      fitSites.push(site);
    } else {
      skipped.push({
        site_id: site.id,
        site_name: site.name,
        reason: `受眾不適配：${fit.reason || "站點受眾規則不符"}`,
      });
    }
  }

  const articles: PipelineArticle[] = [];
  const articleIds: string[] = [];

  // ---------- Stage 1：主文 ----------
  for (const site of fitSites) {
    if (options.deadlineAt && Date.now() >= options.deadlineAt) {
      skipped.push({ site_id: site.id, site_name: site.name, reason: "deadline" });
      continue;
    }
    const existing = await findEventSiteArticle(db, event.id, site.id);
    if (existing) {
      articles.push({
        article_id: existing.id,
        site_id: site.id,
        site_name: site.name,
        title: text(existing.title) || event.title,
        status: existing.status,
        created: false,
      });
      articleIds.push(existing.id);
      continue;
    }

    try {
      const { data: sectionRows } = await db
        .from("content_site_sections")
        .select("id, name")
        .eq("site_id", site.id)
        .limit(1);
      const section = ((sectionRows ?? []) as { id: string; name: string }[])[0] ?? null;
      const brief = buildStage1Brief(site, event, site.name, site.domain, section?.name ?? null);
      // 每個站的 LLM 時間不可超過本輪剩餘預算（避免多站把 150 秒 Edge 上限吃爆）
      const remainingBudget = options.deadlineAt
        ? options.deadlineAt - Date.now()
        : STAGE1_TIMEOUT_MS;
      if (remainingBudget < 10_000) {
        skipped.push({ site_id: site.id, site_name: site.name, reason: "deadline" });
        continue;
      }
      const generated = await generateSocialSiteArticle(
        brief,
        Math.min(STAGE1_TIMEOUT_MS, remainingBudget),
      );
      const draft = generated.generated;
      const slug = ensureUniqueSlug(
        text(draft.slug) || slugifyTitle(draft.title),
        await loadExistingSlugs(db, site.id),
      );
      const seo = { ...DEFAULT_SEO_DEFAULTS, ...asRecord(site.seo_defaults) } as typeof DEFAULT_SEO_DEFAULTS;
      const canonical = canonicalUrl(
        text((seo as { canonicalBase?: unknown }).canonicalBase) || site.domain,
        slug,
      );
      const bodyMd = text(draft.body_md);
      const { data: inserted, error: insertError } = await db
        .from("content_articles")
        .insert({
          site_id: site.id,
          section_id: section?.id ?? null,
          origin: "hotspot",
          event_id: event.id,
          primary_tag_snapshot: site.primary_tag,
          title: text(draft.title) || event.title,
          slug,
          canonical,
          excerpt: text(draft.excerpt),
          body_md: bodyMd,
          body_html: renderMarkdownToHtml(bodyMd),
          meta_title: text(draft.meta_title),
          meta_description: text(draft.meta_description),
          language: site.locale,
          status: "pending_review",
          media_manifest: emptyMediaManifest(),
          generation_meta: {
            source: "hotspot_stage1",
            model: "gemini",
            event_title: event.title,
            site_primary_tag: site.primary_tag,
            fit_reason: site.site_fit_rules ? "site_fit_checked" : "single_site",
          },
          checks: { source: "hotspot_stage1", primary_tag: site.primary_tag },
        })
        .select("id, title, status")
        .single();

      if (insertError) {
        // 併發撞 (event_id, site_id) 唯一索引：改為複用另一個請求剛建好的主文
        if (String((insertError as { code?: string }).code ?? "") === "23505") {
          const concurrent = await findEventSiteArticle(db, event.id, site.id);
          if (concurrent) {
            articles.push({
              article_id: concurrent.id,
              site_id: site.id,
              site_name: site.name,
              title: text(concurrent.title) || event.title,
              status: concurrent.status,
              created: false,
            });
            articleIds.push(concurrent.id);
            continue;
          }
        }
        warnings.push(`${site.name}：建立主文失敗（${insertError.message}）`);
        skipped.push({ site_id: site.id, site_name: site.name, reason: "db_error" });
        continue;
      }

      const articleId = text((inserted as { id?: string } | null)?.id);
      if (!articleId) {
        skipped.push({ site_id: site.id, site_name: site.name, reason: "db_error" });
        continue;
      }
      articles.push({
        article_id: articleId,
        site_id: site.id,
        site_name: site.name,
        title: text((inserted as { title?: string } | null)?.title) || event.title,
        status: text((inserted as { status?: string } | null)?.status) || "pending_review",
        created: true,
      });
      articleIds.push(articleId);
      // 主文配圖非同步 kick；失敗不擋主文（審核時仍可手動補圖）
      kickArticleMedia(articleId);
    } catch (error) {
      const message = error instanceof SocialLlmError
        ? `${error.code}：${error.message}`
        : error instanceof Error
          ? error.message
          : String(error);
      warnings.push(`${site.name}：主文生成失敗（${message}）`);
      skipped.push({ site_id: site.id, site_name: site.name, reason: "stage1_failed" });
    }
  }

  // ---------- Stage 2：分組分流 ----------
  const postIds: string[] = [];
  const siteById = new Map(fitSites.map((site) => [site.id, site]));
  /** undefined＝該主站全部分組；[]＝只留主文 */
  const derivePlan = new Map<string, string[] | undefined>();
  for (const article of articles) {
    if (options.maxPosts != null && postIds.length >= options.maxPosts) break;
    if (options.deadlineAt && Date.now() >= options.deadlineAt) break;
    const site = siteById.get(article.site_id);
    if (!site) continue;
    try {
      const allowedGroups = await resolveDerivableGroupIds(db, site.id, dayStart);
      const selectedIds = options.selectedGroupIds;
      const narrowed = selectedIds
        ? selectedIds.filter((id) => !allowedGroups || allowedGroups.includes(id))
        : allowedGroups;
      if (narrowed && narrowed.length === 0) {
        skipped.push({
          site_id: site.id,
          site_name: site.name,
          reason: selectedIds
            ? "選中的分組今日已達承接上限，只保留主文"
            : "daily_distribution_limit（全部分組已達今日上限）",
        });
        derivePlan.set(article.article_id, []);
        continue;
      }
      derivePlan.set(article.article_id, narrowed ?? undefined);
      const result = await deriveForArticle(db, {
        article_id: article.article_id,
        only_missing: true,
        ...(narrowed ? { group_ids: narrowed } : {}),
        deadlineAt: options.deadlineAt,
      });
      warnings.push(...result.warnings);
      for (const item of result.derived) postIds.push(item.post_id);
    } catch (error) {
      const message = error instanceof SocialDeriveError
        ? `${error.code}：${error.message}`
        : error instanceof Error
          ? error.message
          : String(error);
      warnings.push(`${site.name}：Stage 2 派發失敗（${message}）`);
    }
  }

  // 讀回新分流包資料列，交給 index 以既有 hydratePosts 轉成 SocialPostView
  const posts: Record<string, unknown>[] = [];
  for (const batch of chunk([...new Set(postIds)], CHUNK_SIZE)) {
    if (batch.length === 0) continue;
    const { data, error } = await db
      .from("content_social_posts")
      .select("*")
      .in("id", batch);
    if (error) {
      warnings.push(`讀取新分流包失敗：${error.message}`);
      continue;
    }
    posts.push(...((data ?? []) as Record<string, unknown>[]));
  }

  // 保險：即使 inline Stage 2 因 deadline／LLM 失敗漏組，worker 仍會補齊缺的分流包。
  for (const articleId of [...new Set(articleIds)]) {
    const planned = derivePlan.has(articleId) ? derivePlan.get(articleId) : options.selectedGroupIds;
    await enqueueDeriveDistributionsJob(db, articleId, planned);
  }

  // 熱點至少產出一篇主文 → 轉 used，避免 auto_tick 重複掃描（與舊流程語義一致）
  if (articles.length > 0) {
    const { error } = await db
      .from("content_hot_events")
      .update({ status: "used" })
      .eq("id", event.id)
      .neq("status", "used");
    if (error) {
      console.warn(`[content-social-pipeline] 更新熱點狀態失敗（${event.id}）：${error.message}`);
    }
  }

  return { articles, posts, skipped, warnings };
}
