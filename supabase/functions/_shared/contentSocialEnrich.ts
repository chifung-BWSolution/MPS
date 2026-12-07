/**
 * 社媒批次寫完之後：打領域標籤，並為領域命中的已啟用站點各寫一篇待審文章。
 * 文字模型不生照片。封面用 SVG 圖卡，已有文章但沒封面時也會補上。
 * 同一 post + site 已有文章就不再重寫正文。rewriteExisting 只用於重跑同一篇。
 */

import { askSocialJson, generateSocialSiteArticle } from "./contentSocialLlm.ts";
import { getContentAdapter } from "./contentAdapters/index.ts";
import { ContentVaultError, unsealCredential } from "./contentVault.ts";
import { serviceClient, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL } from "./contentAuth.ts";
import { renderMarkdownToHtml } from "../../../src/lib/contentGenerate.ts";
import { buildSvgCard, SVG_CARD_HEIGHT, SVG_CARD_WIDTH } from "../../../src/lib/contentMedia.ts";
import {
  canonicalUrl,
  ensureUniqueSlug,
  HONG_KONG_TIME_ZONE,
  slugifyTitle,
  zonedWallTimeToUtc,
  todayInZone,
  addDaysToDateString,
  DEFAULT_BRAND_VOICE,
  DEFAULT_SEO_DEFAULTS,
} from "../../../src/lib/contentFormat.ts";
import {
  editorialProfileAfterShallowAnalysis,
  emptyEditorialProfile,
  inferDomainsFromText,
  intersectDomains,
  normalizeContentDomains,
  parseEditorialProfile,
  type ContentDomainId,
  type EditorialProfile,
  type RecentArticleSnippet,
} from "../../../src/lib/contentDomains.ts";
import type { ContentBrief, ContentSite } from "../../../src/lib/contentTypes.ts";
import {
  ensurePromotionLinkInMarkdown,
  normalizePromotionUrl,
  type PromotionContext,
  type SocialPromotionPlan,
} from "../../../src/lib/contentSocialPromotion.ts";

type Db = ReturnType<typeof serviceClient>;

const COVER_BUCKET = "content-assets";

/** 沒有封面才補一張 SVG 圖卡。文字模型沒有生圖能力，不呼叫影像 API。 */
async function ensureSvgCover(db: Db, articleId: string, siteName: string | null): Promise<void> {
  const { data: article, error } = await db
    .from("content_articles")
    .select("id, site_id, title, excerpt, cover_asset_id")
    .eq("id", articleId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const row = article as {
    id: string;
    site_id: string;
    title: string | null;
    excerpt: string | null;
    cover_asset_id: string | null;
  } | null;
  if (!row || row.cover_asset_id) return;

  const title = text(row.title) || "未命名文章";
  const svg = buildSvgCard({
    title,
    subtitle: text(row.excerpt) || null,
    brand: siteName,
    variant: "cover",
  });
  const bytes = new TextEncoder().encode(svg);
  const storagePath = `sites/${row.site_id}/covers/${articleId}.svg`;
  const { error: uploadError } = await db.storage.from(COVER_BUCKET).upload(storagePath, bytes, {
    contentType: "image/svg+xml",
    upsert: true,
  });
  if (uploadError) throw new Error(uploadError.message);

  const { data: asset, error: assetError } = await db
    .from("content_assets")
    .insert({
      site_id: row.site_id,
      bucket: COVER_BUCKET,
      storage_path: storagePath,
      filename: `${articleId}.svg`,
      mime_type: "image/svg+xml",
      bytes: bytes.byteLength,
      source: "vector",
      tags: ["cover"],
      alt: title.slice(0, 200),
      license_info: "MPS 自動生成圖卡",
      width: SVG_CARD_WIDTH,
      height: SVG_CARD_HEIGHT,
    })
    .select("id")
    .single();
  if (assetError || !asset) throw new Error(assetError?.message || "封面素材寫入失敗");

  const { error: coverError } = await db
    .from("content_articles")
    .update({ cover_asset_id: (asset as { id: string }).id })
    .eq("id", articleId)
    .is("cover_asset_id", null);
  if (coverError) throw new Error(coverError.message);
}

const ADAPTER_CREDENTIAL_KINDS: Record<string, string[]> = {
  next_custom: ["http_bearer", "http_hmac"],
  beauty100: ["beauty100_admin"],
  wordpress: ["wp_app_password"],
  shopify: ["shopify_admin"],
  webflow: ["webflow_token"],
};

export interface EnrichOutcome {
  ok: true;
  sites: number;
  created: number;
  note: string | null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function loadPost(db: Db, postId: string) {
  const { data, error } = await db
    .from("content_social_posts")
    .select("id, title, body_md, domains, enrich_note, event_id, group_id")
    .eq("id", postId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as {
    id: string;
    title: string | null;
    body_md: string | null;
    domains: unknown;
    enrich_note: string | null;
    event_id: string | null;
    group_id: string | null;
  } | null;
}

interface EnrichGroupRow {
  id: string;
  name: string;
  target_site_id: string | null;
  promotion_url: string | null;
  promotion_plan: unknown;
}

/** 讀品牌組的目標主站、推廣連結與落地頁計畫；查詢失敗只 warning，不擋文章。 */
async function loadEnrichGroup(db: Db, groupId: string | null): Promise<EnrichGroupRow | null> {
  if (!groupId) return null;
  const { data, error } = await db
    .from("content_social_groups")
    .select("id, name, target_site_id, promotion_url, promotion_plan")
    .eq("id", groupId)
    .maybeSingle();
  if (error) {
    console.warn(`[content-social-enrich] 讀取品牌組失敗（${groupId}）：${error.message}`);
    return null;
  }
  return (data as EnrichGroupRow | null) ?? null;
}

async function classifyDomains(sample: string): Promise<ContentDomainId[]> {
  const inferred = inferDomainsFromText(sample);
  if (inferred.length > 0) return inferred;
  const payload = await askSocialJson(
    [
      "你只能從 beauty、fashion 兩個 id 裡選領域。beauty＝美妝，fashion＝時尚。",
      "不要發明其他標籤。沒有把握就回傳空陣列。只輸出 JSON：{\"domains\":[\"beauty\"]}",
      "",
      sample.slice(0, 1500),
    ].join("\n"),
    18_000,
  );
  return normalizeContentDomains(payload?.domains);
}

async function describeArticles(
  articles: RecentArticleSnippet[],
  siteName: string,
): Promise<Pick<EditorialProfile, "summary" | "preferences">> {
  if (articles.length === 0) {
    return { summary: "", preferences: "" };
  }
  const lines = articles
    .map((article, index) => `${index + 1}. ${article.title}｜${article.excerpt}`)
    .join("\n");
  const payload = await askSocialJson(
    [
      `閱讀「${siteName}」最近文章，用香港書面語摘要這站的內容喜好。`,
      "只輸出 JSON：{\"summary\":\"80字內\",\"preferences\":\"語氣、常寫題材、避免的寫法，120字內\"}",
      "",
      lines.slice(0, 2500),
    ].join("\n"),
    18_000,
  );
  return {
    summary: text(payload?.summary).slice(0, 200),
    preferences: text(payload?.preferences).slice(0, 240),
  };
}

async function loadSecret(db: Db, siteId: string, adapterName: string): Promise<string | null> {
  const kinds = ADAPTER_CREDENTIAL_KINDS[adapterName] ?? [];
  if (kinds.length === 0) return null;
  const { data, error } = await db
    .from("content_site_credentials")
    .select("kind, ciphertext")
    .eq("site_id", siteId)
    .in("kind", kinds);
  if (error || !data?.length) return null;
  const row = (data as { kind: string; ciphertext: string }[])[0];
  try {
    return await unsealCredential(row.ciphertext);
  } catch (error) {
    if (error instanceof ContentVaultError) return null;
    throw error;
  }
}

export async function readSiteArticles(
  db: Db,
  site: { website_profile_id: string; adapter: string; domain: string | null; name: string },
): Promise<RecentArticleSnippet[]> {
  const adapter = getContentAdapter(site.adapter as ContentSite["adapter"]);
  if (!adapter.listRecentArticles) return [];
  const secret = await loadSecret(db, site.website_profile_id, adapter.name);
  if (!secret) return [];
  return adapter.listRecentArticles({
    site: {
      id: site.website_profile_id,
      name: site.name,
      domain: site.domain,
      publishMode: "manual",
      timezone: HONG_KONG_TIME_ZONE,
    },
    credentials: { secret },
  });
}

export async function refreshSiteDirection(
  db: Db,
  siteId: string,
  options: { preserveDomains: boolean },
): Promise<{ domains: ContentDomainId[]; profile: EditorialProfile; warning: string | null }> {
  const { data: siteRow, error } = await db
    .from("content_sites")
    .select("website_profile_id, adapter, domains, editorial_profile, brand_voice, locale")
    .eq("website_profile_id", siteId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!siteRow) throw new Error("找不到站點設定");

  const { data: profileRow } = await db
    .from("webandsystem_list")
    .select("website_name, domain_url, brand")
    .eq("id", siteId)
    .maybeSingle();
  const name = text((profileRow as { website_name?: string } | null)?.website_name) || siteId;
  const domain = text((profileRow as { domain_url?: string } | null)?.domain_url) || null;
  const currentDomains = normalizeContentDomains((siteRow as { domains?: unknown }).domains);
  const currentProfile = parseEditorialProfile((siteRow as { editorial_profile?: unknown }).editorial_profile);

  let articles: RecentArticleSnippet[] = [];
  let warning: string | null = null;
  try {
    articles = await readSiteArticles(db, {
      website_profile_id: siteId,
      adapter: text((siteRow as { adapter?: string }).adapter) || "manual",
      domain,
      name,
    });
  } catch (error) {
    warning = error instanceof Error ? error.message : "讀取站內文章失敗";
    articles = [];
  }

  const described = await describeArticles(articles, name);
  let domains = currentDomains;
  let domainSource = currentProfile.domainSource;
  if (!options.preserveDomains && domains.length === 0) {
    const sample = [name, domain ?? "", ...articles.map((item) => `${item.title} ${item.excerpt}`)].join("\n");
    domains = await classifyDomains(sample);
    domainSource = domains.length > 0 ? "llm" : null;
    if (domains.length === 0) {
      warning = warning || "未能從站名或最近文章判斷美妝／時尚，請手動選擇領域";
    }
  } else if (options.preserveDomains && domains.length > 0) {
    domainSource = "manual";
  }

  const profile = editorialProfileAfterShallowAnalysis(currentProfile, {
    summary: described.summary,
    preferences: described.preferences,
    sampleTitles: articles.map((item) => item.title).filter(Boolean).slice(0, 10),
    analyzedAt: new Date().toISOString(),
    articlesRead: articles.length,
    articlesAvailable: articles.length > 0,
    domainSource,
    note: articles.length > 0 ? null : "未讀到站內文章",
  });

  const { error: updateError } = await db
    .from("content_sites")
    .update({ domains, editorial_profile: profile })
    .eq("website_profile_id", siteId);
  if (updateError) throw new Error(updateError.message);

  return { domains, profile, warning };
}

async function dailyArticleCount(db: Db): Promise<{ limit: number; count: number }> {
  const { data } = await db.from("content_settings").select("daily_article_limit").eq("id", "default").maybeSingle();
  const limit = Number((data as { daily_article_limit?: number } | null)?.daily_article_limit ?? 0);
  if (!Number.isFinite(limit) || limit <= 0) return { limit: 0, count: 0 };
  const date = todayInZone(HONG_KONG_TIME_ZONE);
  const dayStart = zonedWallTimeToUtc(date, "00:00", HONG_KONG_TIME_ZONE).toISOString();
  const dayEnd = zonedWallTimeToUtc(addDaysToDateString(date, 1), "00:00", HONG_KONG_TIME_ZONE).toISOString();
  const { count } = await db
    .from("content_articles")
    .select("id", { count: "exact", head: true })
    .gte("created_at", dayStart)
    .lt("created_at", dayEnd);
  return { limit, count: count ?? 0 };
}

async function existingSlugs(db: Db, siteId: string): Promise<string[]> {
  const { data } = await db.from("content_articles").select("slug").eq("site_id", siteId).limit(400);
  return ((data ?? []) as { slug: string | null }[]).map((row) => row.slug || "").filter(Boolean);
}

export async function enrichSocialPost(
  db: Db,
  postId: string,
  startedAt: number,
  options?: { rewriteExisting?: boolean },
): Promise<EnrichOutcome> {
  const post = await loadPost(db, postId);
  if (!post) return { ok: true, sites: 0, created: 0, note: "找不到社媒稿" };

  const group = await loadEnrichGroup(db, post.group_id);
  const promotionUrl = normalizePromotionUrl(group?.promotion_url);
  const promotionPlan =
    group?.promotion_plan && typeof group.promotion_plan === "object"
      ? (group.promotion_plan as SocialPromotionPlan)
      : null;
  const promotion: PromotionContext | null = promotionUrl
    ? { url: promotionUrl, plan: promotionPlan }
    : null;

  let domains = normalizeContentDomains(post.domains);
  if (domains.length === 0) {
    domains = await classifyDomains(`${post.title ?? ""}\n${(post.body_md ?? "").slice(0, 1200)}`);
    if (domains.length > 0) {
      await db.from("content_social_posts").update({ domains }).eq("id", post.id);
    }
  }
  // 有指定主站的組不需要靠 domain 命中；沒有指定才要求至少一個領域。
  if (domains.length === 0 && !group?.target_site_id) {
    const note = "這篇內容對不上美妝或時尚，沒有站點文章";
    await db.from("content_social_posts").update({ enrich_note: note }).eq("id", post.id);
    await kickAutomaticImages(post.id);
    return { ok: true, sites: 0, created: 0, note };
  }

  const { data: siteRows, error: siteError } = await db
    .from("content_sites")
    .select("website_profile_id, adapter, status, health, domains, editorial_profile, locale, timezone, seo_defaults, brand_voice, cadence")
    .eq("status", "active");
  if (siteError) throw new Error(siteError.message);

  // 組指定的主站即使不在 active 清單也要處理（會另外檢查健康與狀態）
  const activeSiteRows = [...((siteRows ?? []) as Record<string, unknown>[])];
  if (group?.target_site_id && !activeSiteRows.some((row) => text(row.website_profile_id) === group.target_site_id)) {
    const { data: targetRow, error: targetError } = await db
      .from("content_sites")
      .select("website_profile_id, adapter, status, health, domains, editorial_profile, locale, timezone, seo_defaults, brand_voice, cadence")
      .eq("website_profile_id", group.target_site_id)
      .maybeSingle();
    if (targetError) {
      console.warn(`[content-social-enrich] 讀取指定主站失敗：${targetError.message}`);
    } else if (targetRow) {
      activeSiteRows.unshift(targetRow as Record<string, unknown>);
    }
  }

  const notes: string[] = [];
  let created = 0;
  let considered = 0;
  const quota = await dailyArticleCount(db);
  let usedToday = quota.count;

  for (const raw of activeSiteRows) {
    if (Date.now() - startedAt > 70_000) {
      throw new Error("時間不足，未完成的站點留到下一輪");
    }
    const siteId = text(raw.website_profile_id);
    if (!siteId) continue;
    const isTargetSite = Boolean(group?.target_site_id) && group?.target_site_id === siteId;
    if (text(raw.status) !== "active") {
      if (isTargetSite) notes.push(`${siteId}：指定主站不是 active，略過`);
      continue;
    }
    if (text(raw.health) === "down") {
      notes.push(`${siteId}：站點健康異常，略過`);
      continue;
    }

    let siteDomains = normalizeContentDomains(raw.domains);
    if (siteDomains.length === 0) {
      const refreshed = await refreshSiteDirection(db, siteId, { preserveDomains: false });
      siteDomains = refreshed.domains;
    }
    const matched = intersectDomains(domains, siteDomains);
    // 組指定主站不需要 domain 命中；否則沿用舊的領域交集。
    if (matched.length === 0 && !isTargetSite) continue;
    considered += 1;

    const { data: linked } = await db
      .from("content_social_site_articles")
      .select("article_id")
      .eq("post_id", post.id)
      .eq("site_id", siteId)
      .maybeSingle();
    const existingArticleId = text((linked as { article_id?: string } | null)?.article_id);
    if (existingArticleId && !options?.rewriteExisting) {
      try {
        const { data: profileRow } = await db
          .from("webandsystem_list")
          .select("website_name")
          .eq("id", siteId)
          .maybeSingle();
        await ensureSvgCover(
          db,
          existingArticleId,
          text((profileRow as { website_name?: string } | null)?.website_name) || null,
        );
      } catch (error) {
        notes.push(`${siteId}：封面圖卡失敗`);
        console.warn("[content-social-enrich] cover", error instanceof Error ? error.message : error);
      }
      continue;
    }

    if (!existingArticleId && quota.limit > 0 && usedToday >= quota.limit) {
      notes.push(`${siteId}：今日文章上限已滿`);
      continue;
    }

    const { data: profileRow } = await db
      .from("webandsystem_list")
      .select("website_name, domain_url")
      .eq("id", siteId)
      .maybeSingle();
    const siteName = text((profileRow as { website_name?: string } | null)?.website_name) || siteId;
    const domain = text((profileRow as { domain_url?: string } | null)?.domain_url) || null;
    const { data: sections } = await db
      .from("content_site_sections")
      .select("id, name")
      .eq("site_id", siteId)
      .limit(10);
    const section = ((sections ?? []) as { id: string; name: string }[])[0] ?? null;
    const profile = parseEditorialProfile(raw.editorial_profile ?? emptyEditorialProfile());
    const voiceSource = (raw.brand_voice && typeof raw.brand_voice === "object"
      ? raw.brand_voice
      : {}) as Partial<typeof DEFAULT_BRAND_VOICE>;
    const seoSource = (raw.seo_defaults && typeof raw.seo_defaults === "object"
      ? raw.seo_defaults
      : {}) as Partial<typeof DEFAULT_SEO_DEFAULTS>;
    const voice = { ...DEFAULT_BRAND_VOICE, ...voiceSource };
    const seo = { ...DEFAULT_SEO_DEFAULTS, ...seoSource };
    const direction = [profile.summary, profile.preferences, profile.note].filter(Boolean).join("\n");
    let eventTitle = "";
    if (post.event_id) {
      const { data: eventRow } = await db
        .from("content_hot_events")
        .select("title")
        .eq("id", post.event_id)
        .maybeSingle();
      eventTitle = text((eventRow as { title?: string } | null)?.title);
    }

    const brief: ContentBrief = {
      siteId,
      siteName,
      domain,
      locale: text(raw.locale) || "zh-HK",
      timezone: text(raw.timezone) || HONG_KONG_TIME_ZONE,
      keyword: text(post.title) || "今日熱點",
      keywordIntent: null,
      cluster: (matched.length > 0 ? matched : domains).join(","),
      audience: voice.audience,
      tone: voice.tone,
      cta: voice.cta,
      factBoundaries: voice.factBoundaries,
      bannedWords: voice.bannedWords,
      sectionName: section?.name ?? null,
      wordCountMin: seo.wordCountMin,
      wordCountMax: seo.wordCountMax,
      internalLinksMin: 0,
      internalLinksMax: seo.internalLinksMax,
      internalLinkCandidates: [],
      existingTitles: profile.sampleTitles,
      publishAt: null,
      language: text(raw.locale) || "zh-HK",
      writingDirection: direction || null,
      sourceMaterial: `熱點原題：${eventTitle || post.title || ""}\n社媒標題：${post.title ?? ""}\n摘要：${(post.body_md ?? "").replace(/\s+/g, " ").slice(0, 400)}`,
      style: profile.style,
      promotion: promotion ? { url: promotion.url, plan: promotion.plan ?? null } : null,
    };

    try {
      const generated = await generateSocialSiteArticle(brief, 70_000);
      // 模型可能沒帶到推廣連結；這裡保證文章一定有，位置依落地頁分析計畫。
      const bodyMd = ensurePromotionLinkInMarkdown(generated.generated.body_md, promotion);
      const nextBody = {
        title: generated.generated.title,
        excerpt: generated.generated.excerpt,
        body_md: bodyMd,
        body_html: renderMarkdownToHtml(bodyMd),
        meta_title: generated.generated.meta_title,
        meta_description: generated.generated.meta_description,
        language: brief.language,
      };
      if (existingArticleId) {
        const { error: updateError } = await db
          .from("content_articles")
          .update(nextBody)
          .eq("id", existingArticleId);
        if (updateError) {
          notes.push(`${siteName}：重寫文章失敗`);
          continue;
        }
        created += 1;
        continue;
      }
      const slug = ensureUniqueSlug(
        generated.generated.slug || slugifyTitle(generated.generated.title),
        await existingSlugs(db, siteId),
      );
      const canonical = canonicalUrl(seo.canonicalBase || domain, slug);
      const { data: article, error: insertError } = await db
        .from("content_articles")
        .insert({
          site_id: siteId,
          section_id: section?.id ?? null,
          ...nextBody,
          slug,
          canonical,
          status: "pending_review",
          checks: { source: "social_enrich", post_id: post.id, domains: matched.length > 0 ? matched : domains },
        })
        .select("id")
        .single();
      if (insertError || !article) {
        notes.push(`${siteName}：寫入文章失敗`);
        continue;
      }
      const articleId = (article as { id: string }).id;
      const { error: linkError } = await db.from("content_social_site_articles").insert({
        post_id: post.id,
        site_id: siteId,
        article_id: articleId,
      });
      if (linkError) {
        notes.push(`${siteName}：文章已建立但關聯失敗`);
        continue;
      }
      try {
        await ensureSvgCover(db, articleId, siteName);
      } catch (error) {
        notes.push(`${siteName}：文章已建立，封面圖卡失敗`);
        console.warn("[content-social-enrich] cover", error instanceof Error ? error.message : error);
      }
      created += 1;
      usedToday += 1;
    } catch (error) {
      notes.push(`${siteName}：${error instanceof Error ? error.message : "生成失敗"}`.slice(0, 180));
    }
  }

  const note = notes.slice(0, 8).join("；") || null;
  await db.from("content_social_posts").update({ enrich_note: note }).eq("id", post.id);
  await kickAutomaticImages(post.id);
  return { ok: true, sites: considered, created, note };
}

/** 文字寫完就排封面和兩張文內圖。生圖在另一個請求裡逐張跑，不卡住這次寫文。 */
async function kickAutomaticImages(postId: string): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/content-social`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "generate_media", queue_missing: true, post_id: postId }),
    });
    if (!response.ok) {
      console.warn(`[content-social-enrich] 排程配圖失敗 ${response.status}`);
    }
  } catch (error) {
    console.warn("[content-social-enrich] 排程配圖失敗", error instanceof Error ? error.message : error);
  }
}
