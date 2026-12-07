/**
 * 站外文案補上「這批指定的網站文章」網址與品牌組推廣連結。
 *
 * 2026-12-07 起：
 *   - 連結來源改成 `content_social_site_articles`（這批的網站文章），
 *     不再用品牌組的 Framer 主站帳號。
 *   - 品牌組的 promotion_url 會保留／補上，不會被清連結邏輯洗掉。
 *   - 只使用文章狀態為 published／manual_done 的 live_url。
 *
 * V2（2026-12-08）起：
 *   - 分流包直接以 `content_social_posts.article_id` 關聯主文；
 *     `syncSocialCopiesForArticle` 先查這條外鍵，橋接表只作為歷史資料 fallback。
 *   - 主文定稿／排期後，把同一篇主文底下「所有分組、所有平台」的 target 一次同步。
 *
 * 查詢失敗時不改文案，避免把現有連結清掉。
 */

import { applyMainSiteLinks } from "../../../src/lib/contentSocialGenerate.ts";
import { normalizePromotionUrl } from "../../../src/lib/contentSocialPromotion.ts";
import {
  plannedArticleUrl,
  resolvePublishChannel,
} from "../../../src/lib/contentPublishChannel.ts";

const LIVE_STATUSES = new Set(["published", "manual_done"]);
const PLANNED_STATUSES = new Set(["approved", "scheduled"]);

type LinkDb = {
  // supabase-js 的查詢器是鏈式的，這裡只約束入口。
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

function warn(message: string): void {
  console.warn(`[content-social] ${message}`);
}

export async function syncSocialCopiesForArticle(db: LinkDb, articleId: string): Promise<void> {
  const postIds = new Set<string>();

  // V2 主路徑：分流包直接掛 article_id（1 主文 → N 分組分流包）
  const { data, error } = await db
    .from("content_social_posts")
    .select("id")
    .eq("article_id", articleId);
  if (error) {
    warn(`讀取主文分流包失敗，改用橋接表：${error.message}`);
  } else {
    for (const row of (data ?? []) as { id?: string }[]) {
      if (row.id) postIds.add(row.id);
    }
  }

  // 歷史資料 fallback：舊流程用 content_social_site_articles 建立 N:M 關聯
  const { data: linkRows, error: linkError } = await db
    .from("content_social_site_articles")
    .select("post_id")
    .eq("article_id", articleId);
  if (linkError) {
    warn(`讀取站文關聯失敗：${linkError.message}`);
  } else {
    for (const row of (linkRows ?? []) as { post_id?: string }[]) {
      if (row.post_id) postIds.add(row.post_id);
    }
  }

  for (const postId of postIds) {
    // 舊分流包不在橋接表時，直接把這篇主文當成同步來源，避免查不到文章而清空連結
    await syncSocialCopiesForPost(db, postId, { extraArticleIds: [articleId] });
  }
}

async function loadPromotionUrl(db: LinkDb, postId: string): Promise<string | null> {
  const { data: postRow, error } = await db
    .from("content_social_posts")
    .select("group_id")
    .eq("id", postId)
    .maybeSingle();
  if (error) {
    warn(`讀取稿件品牌組失敗：${error.message}`);
    return null;
  }
  const groupId = (postRow as { group_id?: string | null } | null)?.group_id;
  if (!groupId) return null;
  const { data: groupRow, error: groupError } = await db
    .from("content_social_groups")
    .select("promotion_url")
    .eq("id", groupId)
    .maybeSingle();
  if (groupError) {
    warn(`讀取品牌組推廣連結失敗：${groupError.message}`);
    return null;
  }
  return normalizePromotionUrl((groupRow as { promotion_url?: string | null } | null)?.promotion_url);
}

export async function syncSocialCopiesForPost(
  db: LinkDb,
  postId: string,
  options?: { extraArticleIds?: readonly string[] },
): Promise<void> {
  const { data: targetRows, error: targetError } = await db
    .from("content_social_targets")
    .select("id, copy_text")
    .eq("post_id", postId);
  if (targetError) {
    warn(`讀取導流失敗：${targetError.message}`);
    return;
  }
  const targets = (targetRows ?? []) as { id: string; copy_text: string | null }[];
  if (targets.length === 0) return;

  // 這批指定的網站文章（不再看品牌組的 Framer 主站帳號）
  const { data: linkRows, error: linkError } = await db
    .from("content_social_site_articles")
    .select("site_id, article_id")
    .eq("post_id", postId);
  if (linkError) {
    warn(`讀取主站文章關聯失敗：${linkError.message}`);
    return;
  }
  const links = (linkRows ?? []) as { site_id: string; article_id: string }[];
  // V2：分流包直接掛 article_id，呼叫端可把主文 id 帶進來（不依賴橋接表）
  const articleIds = [...new Set([
    ...links.map((row) => row.article_id).filter(Boolean),
    ...(options?.extraArticleIds ?? []).map((id) => (id || "").trim()).filter(Boolean),
  ])];

  const siteUrls: string[] = [];
  if (articleIds.length > 0) {
    const { data: articleRows, error: articleError } = await db
      .from("content_articles")
      .select("id, site_id, status, live_url, slug, canonical, section_id")
      .in("id", articleIds);
    if (articleError) {
      warn(`讀取主站文章失敗：${articleError.message}`);
      return;
    }
    const articles = (articleRows ?? []) as {
      id: string;
      site_id: string;
      status?: string;
      live_url?: string | null;
      slug?: string | null;
      canonical?: string | null;
      section_id?: string | null;
    }[];
    const siteIds = [...new Set(articles.map((article) => article.site_id).filter(Boolean))];
    const sectionIds = [...new Set(articles.map((article) => article.section_id).filter(Boolean))] as string[];

    const sitesById = new Map<string, { adapter: string; publish_mode: string; domain: string | null; platform: string | null }>();
    if (siteIds.length > 0) {
      const { data: siteRows } = await db
        .from("content_sites")
        .select("website_profile_id, adapter, publish_mode")
        .in("website_profile_id", siteIds);
      const { data: profileRows } = await db
        .from("webandsystem_list")
        .select("id, domain_url, platform")
        .in("id", siteIds);
      const profiles = new Map(
        ((profileRows ?? []) as { id: string; domain_url?: string | null; platform?: string | null }[])
          .map((row) => [row.id, row]),
      );
      for (const row of (siteRows ?? []) as { website_profile_id: string; adapter: string; publish_mode: string }[]) {
        const profile = profiles.get(row.website_profile_id);
        sitesById.set(row.website_profile_id, {
          adapter: row.adapter,
          publish_mode: row.publish_mode,
          domain: profile?.domain_url ?? null,
          platform: profile?.platform ?? null,
        });
      }
    }

    const sectionsById = new Map<string, { id: string; external_id: string | null }>();
    if (sectionIds.length > 0) {
      const { data: sectionRows } = await db
        .from("content_site_sections")
        .select("id, external_id")
        .in("id", sectionIds);
      for (const row of (sectionRows ?? []) as { id: string; external_id?: string | null }[]) {
        sectionsById.set(row.id, { id: row.id, external_id: row.external_id ?? null });
      }
    }

    for (const article of articles) {
      const liveUrl = (article.live_url || "").trim();
      if (LIVE_STATUSES.has(article.status || "") && /^https?:\/\//i.test(liveUrl)) {
        siteUrls.push(liveUrl);
        continue;
      }
      // 已批准／已排程的自動發佈站：先用預定網址，讓社交文案排程時就帶連結
      if (!PLANNED_STATUSES.has(article.status || "")) continue;
      const site = sitesById.get(article.site_id);
      if (!site) continue;
      const channel = resolvePublishChannel({
        adapter: site.adapter,
        publish_mode: site.publish_mode,
        platform: site.platform,
      });
      if (channel.mode !== "auto") continue;
      const planned = plannedArticleUrl({
        adapter: site.adapter,
        publish_mode: site.publish_mode,
        domain: site.domain,
        article,
        section: article.section_id ? sectionsById.get(article.section_id) ?? null : null,
      });
      if (planned) siteUrls.push(planned);
    }
  }

  const promotionUrl = await loadPromotionUrl(db, postId);
  const keepUrls = promotionUrl ? [promotionUrl] : [];
  for (const target of targets) {
    const next = applyMainSiteLinks(target.copy_text || "", siteUrls, keepUrls);
    if (next === (target.copy_text || "")) continue;
    const { error: updateError } = await db
      .from("content_social_targets")
      .update({ copy_text: next })
      .eq("id", target.id);
    if (updateError) warn(`寫入主站連結失敗（${target.id}）：${updateError.message}`);
  }
}
