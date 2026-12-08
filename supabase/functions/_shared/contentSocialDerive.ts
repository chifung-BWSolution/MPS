/**
 * 社媒自動化營運 V2 · Stage 2 分流生成服務（主文母本 → 分組社媒分流包）
 *
 * 契約：docs/content-social-v2-api-contract.md §1.5、§3
 * 設計書：docs/content-social-v2-design.md §2.3（不變量 4：長文與配圖單一真相源）
 *
 * 為什麼抽成獨立檔案：
 *   `content-social:derive_for_article` 與 `content-worker:derive_social_distributions`
 *   必須共用同一套「讀主文 → 逐組改寫 → upsert targets → 同步主文網址」流程，
 *   不能各寫一份，否則後台按鈕與 worker 重試會產生兩種結果。
 *
 * 規則摘要：
 *   - 只改寫「未發佈」的分流包；`published / publishing / cancelled` 一律不動。
 *   - `stale_only` 只重寫 `is_stale = true` 的組；其餘 skip `up_to_date`。
 *   - 已經有分流包的組：重寫平台文案、`is_stale = false`、更新 `tags_snapshot`。
 *   - 沒有分流包的組：LLM 成功後才 insert（失敗不留下半套資料）。
 *   - 同一分組內同平台多帳號共用一份文案；`framer` 是組的主站帳號，不是貼文目標。
 *   - 每個平台文案會先清掉原文網址，再統一補上該組推廣連結；主文網址由
 *     `syncSocialCopiesForArticle` 在流程最後一次補齊。
 */

import { deriveGroupSocialCopies, SocialLlmError } from "./contentSocialLlm.ts";
import { serviceClient } from "./contentAuth.ts";
import { syncSocialCopiesForArticle } from "./contentSocialLinks.ts";
import { emptyMediaManifest } from "../../../src/lib/contentDomains.ts";
import { platformOrder, stripHttpUrls } from "../../../src/lib/contentSocialGenerate.ts";
import {
  appendPromotionLinkToCopy,
  normalizePromotionUrl,
  parseSocialPromotionPlan,
  type PromotionContext,
  type SocialPromotionPlan,
} from "../../../src/lib/contentSocialPromotion.ts";
import { estimateLlmCostUsd } from "../../../src/lib/contentFormat.ts";
import { contentFingerprint } from "../../../src/lib/contentSocialDedupe.ts";
import type { DeriveForArticleResult } from "../../../src/lib/contentWorkbench.ts";

type Db = ReturnType<typeof serviceClient>;

/** 可派發／重寫的主文狀態（契約 §1.5；published 後仍允許補派發） */
const DERIVABLE_ARTICLE_STATUSES: ReadonlySet<string> = new Set([
  "draft",
  "pending_review",
  "changes_requested",
  "approved",
  "scheduled",
  "published",
]);

/** 已鎖定、不可被 Stage 2 改寫的分流包狀態 */
const LOCKED_POST_STATUSES: ReadonlySet<string> = new Set([
  "published",
  "publishing",
  "cancelled",
]);

const DERIVE_BODY_LIMIT = 6_000;

/** 帶 HTTP 狀態碼的服務錯誤：index 直接轉成 `{ ok:false, code, error }`。 */
export class SocialDeriveError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "SocialDeriveError";
    this.status = status;
    this.code = code;
  }
}

export interface DeriveForArticleOptions {
  article_id: string;
  /** 只派發到指定分組；未帶 = 該主站下所有符合條件的分組 */
  group_ids?: string[];
  /** true = 只重寫 stale 分組（用於「依最新主文重寫全部」） */
  stale_only?: boolean;
  /** true = 已有分流包就跳過（Stage 1 剛建完主文的即時派發用） */
  only_missing?: boolean;
  /** 時間預算（epoch ms）：超過就跳過剩餘組別，交給 worker／下次呼叫 */
  deadlineAt?: number;
}

interface ArticleRow {
  id: string;
  site_id: string;
  title: string | null;
  excerpt: string | null;
  body_md: string | null;
  status: string;
  event_id: string | null;
  primary_tag_snapshot: string | null;
  deleted_at: string | null;
}

interface SiteRow {
  id: string;
  name: string;
  primary_tag: string;
}

interface GroupRow {
  id: string;
  name: string;
  archived: boolean | null;
  target_site_id: string | null;
  group_tags: string[] | null;
  group_angle_note: string | null;
  promotion_url: string | null;
  promotion_plan: unknown;
  default_delay_minutes: number | null;
}

interface AccountRow {
  id: string;
  platform: string;
  handle: string;
  display_name: string | null;
  archived: boolean | null;
}

interface ExistingPostRow {
  id: string;
  group_id: string | null;
  status: string;
  is_stale: boolean | null;
  tags_snapshot: unknown;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 主站固定標籤：以站點當下設定為準，站點尚未設定時退回產文快照。 */
function resolvePrimaryTag(site: SiteRow | null, article: ArticleRow): string {
  return text(site?.primary_tag) || text(article.primary_tag_snapshot);
}

function groupTagsOf(group: GroupRow): string[] {
  return Array.isArray(group.group_tags)
    ? group.group_tags.map((tag) => text(tag)).filter(Boolean)
    : [];
}

/** 平台清單：由組內帳號去重，排除 framer（它是組的主站帳號，不是貼文目標）。 */
function platformsForAccounts(accounts: readonly AccountRow[]): string[] {
  const platforms = new Set<string>();
  for (const account of accounts) {
    const platform = text(account.platform) || "other";
    if (platform === "framer") continue;
    platforms.add(platform);
  }
  return [...platforms].sort((left, right) => platformOrder(left) - platformOrder(right));
}

async function loadArticle(db: Db, articleId: string): Promise<ArticleRow> {
  const { data, error } = await db
    .from("content_articles")
    .select("id, site_id, title, excerpt, body_md, status, event_id, primary_tag_snapshot, deleted_at")
    .eq("id", articleId)
    .maybeSingle();
  if (error) {
    throw new SocialDeriveError(500, "db_error", `讀取主文失敗：${error.message}`);
  }
  const article = (data as ArticleRow | null) ?? null;
  if (!article || article.deleted_at) {
    throw new SocialDeriveError(404, "article_not_found", "找不到這篇主文");
  }
  if (!DERIVABLE_ARTICLE_STATUSES.has(article.status)) {
    throw new SocialDeriveError(
      409,
      "invalid_transition",
      `主文目前狀態（${article.status}）不可派發社媒分組`,
    );
  }
  return article;
}

async function loadSite(db: Db, siteId: string): Promise<SiteRow | null> {
  const { data, error } = await db
    .from("content_sites")
    .select("website_profile_id, primary_tag")
    .eq("website_profile_id", siteId)
    .maybeSingle();
  if (error) {
    throw new SocialDeriveError(500, "db_error", `讀取主站設定失敗：${error.message}`);
  }
  const row = data as { website_profile_id: string; primary_tag: string | null } | null;
  if (!row) return null;
  const { data: profile } = await db
    .from("webandsystem_list")
    .select("website_name")
    .eq("id", siteId)
    .maybeSingle();
  return {
    id: siteId,
    name: text((profile as { website_name?: string } | null)?.website_name) || "主站",
    primary_tag: text(row.primary_tag),
  };
}

/** 目標分組：綁定該主站、未歸檔；有帶 group_ids 就只處理指定組。 */
async function loadGroups(db: Db, article: ArticleRow, groupIds?: string[]): Promise<GroupRow[]> {
  let query = db
    .from("content_social_groups")
    .select(
      "id, name, archived, target_site_id, group_tags, group_angle_note, promotion_url, promotion_plan, default_delay_minutes",
    )
    .eq("target_site_id", article.site_id)
    .eq("archived", false)
    .order("name", { ascending: true });
  if (groupIds) {
    const ids = groupIds.map((id) => text(id)).filter(Boolean);
    if (ids.length === 0) return [];
    query = query.in("id", ids);
  }
  const { data, error } = await query;
  if (error) {
    throw new SocialDeriveError(500, "db_error", `讀取社媒分組失敗：${error.message}`);
  }
  return (data ?? []) as GroupRow[];
}

/** 每組的可用帳號（未歸檔帳號才算；歸檔帳號不參與派發）。 */
async function loadGroupAccounts(
  db: Db,
  groupIds: string[],
): Promise<Map<string, AccountRow[]>> {
  const map = new Map<string, AccountRow[]>();
  if (groupIds.length === 0) return map;
  const { data: members, error: memberError } = await db
    .from("content_social_group_members")
    .select("group_id, account_id")
    .in("group_id", groupIds);
  if (memberError) {
    throw new SocialDeriveError(500, "db_error", `讀取分組成員失敗：${memberError.message}`);
  }
  const memberRows = (members ?? []) as { group_id: string; account_id: string }[];
  if (memberRows.length === 0) return map;
  const accountIds = [...new Set(memberRows.map((row) => row.account_id))];
  const { data: accounts, error: accountError } = await db
    .from("content_social_accounts")
    .select("id, platform, handle, display_name, archived")
    .in("id", accountIds)
    .eq("archived", false);
  if (accountError) {
    throw new SocialDeriveError(500, "db_error", `讀取社群帳號失敗：${accountError.message}`);
  }
  const accountById = new Map(
    ((accounts ?? []) as AccountRow[]).map((account) => [account.id, account]),
  );
  for (const member of memberRows) {
    const account = accountById.get(member.account_id);
    if (!account) continue;
    const list = map.get(member.group_id) ?? [];
    list.push(account);
    map.set(member.group_id, list);
  }
  for (const [groupId, list] of map) {
    list.sort((left, right) => {
      const byPlatform = platformOrder(left.platform || "other") - platformOrder(right.platform || "other");
      if (byPlatform !== 0) return byPlatform;
      return (left.handle || "").localeCompare(right.handle || "", "en");
    });
    map.set(groupId, list);
  }
  return map;
}

/** 這篇主文底下已有的分流包（依 group_id 索引）。 */
async function loadExistingPosts(
  db: Db,
  articleId: string,
  groupIds: string[],
): Promise<Map<string, ExistingPostRow>> {
  const map = new Map<string, ExistingPostRow>();
  if (groupIds.length === 0) return map;
  const { data, error } = await db
    .from("content_social_posts")
    .select("id, group_id, status, is_stale, tags_snapshot")
    .eq("article_id", articleId)
    .in("group_id", groupIds);
  if (error) {
    throw new SocialDeriveError(500, "db_error", `讀取既有分流包失敗：${error.message}`);
  }
  for (const row of (data ?? []) as ExistingPostRow[]) {
    if (row.group_id) map.set(row.group_id, row);
  }
  return map;
}

/** 記錄 Stage 2 的 LLM 用量；失敗只 log，不影響派發。 */
async function recordDeriveUsage(
  db: Db,
  usage: { model: string; tokens_in: number; tokens_out: number } | null,
): Promise<void> {
  if (!usage) return;
  const { error } = await db.from("content_llm_usage").insert({
    site_id: null,
    article_id: null,
    job_id: null,
    model: usage.model,
    use_case: "social_derive",
    tokens_in: usage.tokens_in,
    tokens_out: usage.tokens_out,
    cost_usd: estimateLlmCostUsd(usage.model, usage.tokens_in, usage.tokens_out),
  });
  if (error) {
    console.warn(`[content-social-derive] 記錄 Stage 2 用量失敗：${error.message}`);
  }
}

/**
 * 平台文案寫進 targets：
 *   - 同平台多帳號共用同一份文案
 *   - 已 `published` 的 target 不動（人工已發出去的內容不得被覆蓋）
 *   - 缺的帳號補建 target（新加入分組的帳號也能收到這次派發）
 */
async function upsertTargetsForGroup(
  db: Db,
  postId: string,
  accounts: readonly AccountRow[],
  copies: Record<string, string>,
  promotion: PromotionContext | null,
): Promise<string[]> {
  const warnings: string[] = [];
  const { data: existingRows, error: readError } = await db
    .from("content_social_targets")
    .select("id, account_id, status, copy_text")
    .eq("post_id", postId);
  if (readError) {
    throw new SocialDeriveError(500, "db_error", `讀取分流目標失敗：${readError.message}`);
  }
  const existing = new Map(
    ((existingRows ?? []) as {
      id: string;
      account_id: string;
      status: string;
      copy_text: string | null;
    }[]).map((row) => [row.account_id, row]),
  );

  for (const account of accounts) {
    const platform = text(account.platform) || "other";
    if (platform === "framer") continue;
    const baseCopy = stripHttpUrls(copies[platform] || copies.other || "");
    const copy = appendPromotionLinkToCopy(
      baseCopy || stripHttpUrls(copies[platform] || ""),
      promotion,
    );
    if (!copy) {
      warnings.push(`@${account.handle || account.id}：沒有可寫入的文案，已跳過`);
      continue;
    }

    const current = existing.get(account.id);
    if (current) {
      if (current.status === "published") continue;
      if ((current.copy_text || "") === copy) continue;
      const { error } = await db
        .from("content_social_targets")
        .update({ copy_text: copy })
        .eq("id", current.id);
      if (error) warnings.push(`@${account.handle || account.id}：更新文案失敗（${error.message}）`);
      continue;
    }

    const { error } = await db
      .from("content_social_targets")
      .insert({ post_id: postId, account_id: account.id, copy_text: copy, status: "pending" });
    // (post_id, account_id) 唯一鍵撞到＝併發寫入，視為已完成
    if (error && String((error as { code?: string }).code ?? "") !== "23505") {
      warnings.push(`@${account.handle || account.id}：建立分流目標失敗（${error.message}）`);
    }
  }
  return warnings;
}

/**
 * 主文 → 分組分流包（Stage 2）。
 *
 * 每組獨立處理：單組 LLM 失敗只記 skipped，不中斷其他組；回傳契約
 * `DeriveForArticleResult`。完成後把主文網址（已上線用 live_url、已排期用預定網址）
 * 同步到這篇主文底下所有 target 的文案。
 */
export async function deriveForArticle(
  db: Db,
  options: DeriveForArticleOptions,
): Promise<DeriveForArticleResult> {
  const article = await loadArticle(db, options.article_id);
  const [site, groups] = await Promise.all([
    loadSite(db, article.site_id),
    loadGroups(db, article, options.group_ids),
  ]);
  const primaryTag = resolvePrimaryTag(site, article);
  const groupIds = groups.map((group) => group.id);
  const [accountsByGroup, existingByGroup] = await Promise.all([
    loadGroupAccounts(db, groupIds),
    loadExistingPosts(db, article.id, groupIds),
  ]);

  const derived: DeriveForArticleResult["derived"] = [];
  const skipped: DeriveForArticleResult["skipped"] = [];
  const warnings: string[] = [];

  for (const group of groups) {
    if (options.deadlineAt && Date.now() >= options.deadlineAt) {
      skipped.push({ group_id: group.id, group_name: group.name, reason: "deadline" });
      continue;
    }
    const accounts = accountsByGroup.get(group.id) ?? [];
    const platforms = platformsForAccounts(accounts);
    if (platforms.length === 0) {
      skipped.push({ group_id: group.id, group_name: group.name, reason: "no_accounts" });
      continue;
    }

    const existing = existingByGroup.get(group.id) ?? null;
    if (existing) {
      if (options.only_missing) {
        skipped.push({ group_id: group.id, group_name: group.name, reason: "exists" });
        continue;
      }
      if (LOCKED_POST_STATUSES.has(existing.status)) {
        skipped.push({ group_id: group.id, group_name: group.name, reason: "published" });
        continue;
      }
      if (options.stale_only && existing.is_stale !== true) {
        skipped.push({ group_id: group.id, group_name: group.name, reason: "up_to_date" });
        continue;
      }
    }

    const promotionUrl = normalizePromotionUrl(group.promotion_url);
    // Stage 2 prompt 需要明確的 plan 欄位（型別上不接受 undefined）
    const promotion: { url: string; plan: SocialPromotionPlan | null } | null = promotionUrl
      ? { url: promotionUrl, plan: parseSocialPromotionPlan(group.promotion_plan) }
      : null;

    // 先把標籤整理成這次生成的快照（站點當下主標籤 + 分組自訂標籤）
    const tagsSnapshot = {
      primary_tag: primaryTag,
      group_tags: groupTagsOf(group),
    };

    let llmResult: Awaited<ReturnType<typeof deriveGroupSocialCopies>>;
    try {
      llmResult = await deriveGroupSocialCopies({
        article: {
          title: text(article.title) || "未命名文章",
          excerpt: text(article.excerpt) || null,
          body_md: (article.body_md || "").slice(0, DERIVE_BODY_LIMIT),
          primary_tag: primaryTag,
        },
        site: { id: article.site_id, name: site?.name || "主站" },
        group: {
          id: group.id,
          name: group.name,
          group_tags: groupTagsOf(group),
          group_angle_note: text(group.group_angle_note) || null,
        },
        promotion,
        platforms,
        eventTitle: null,
        timeoutMs: options.deadlineAt
          ? Math.max(10_000, Math.min(45_000, options.deadlineAt - Date.now()))
          : 45_000,
      });
    } catch (error) {
      const reason = error instanceof SocialLlmError ? error.code : "llm_failed";
      warnings.push(
        `${group.name}：${error instanceof Error ? error.message : "改寫失敗"}（已跳過，可重試）`,
      );
      skipped.push({ group_id: group.id, group_name: group.name, reason: reason || "llm_failed" });
      continue;
    }
    // 用量在成功後才寫（避免失敗時留下假的 token 紀錄）
    await recordDeriveUsage(db, llmResult.usage);

    const generatorMetaSnapshot = {
      model: llmResult.model,
      source: "stage2_derive",
      primary_tag: primaryTag,
      group_tags: groupTagsOf(group),
      derived_at: new Date().toISOString(),
    };
    // 主文摘要只用來讓分流包仍有一句話可顯示（長文一律讀主文，不重複存）
    const postBody = text(article.excerpt) || "";

    try {
      if (existing) {
        const { error } = await db
          .from("content_social_posts")
          .update({
            title: text(article.title) || "未命名文章",
            body_md: postBody,
            generator: "gemini",
            tags_snapshot: tagsSnapshot,
            is_stale: false,
            rejection_reason: null,
            derive_generation_meta: generatorMetaSnapshot,
            content_fingerprint: contentFingerprint(
              text(article.title) || "未命名文章",
              Object.values(llmResult.copies).join("\n"),
            ),
          })
          .eq("id", existing.id);
        if (error) {
          warnings.push(`${group.name}：更新分流包失敗（${error.message}）`);
          skipped.push({ group_id: group.id, group_name: group.name, reason: "db_error" });
          continue;
        }
        const targetWarnings = await upsertTargetsForGroup(
          db,
          existing.id,
          accounts,
          llmResult.copies,
          promotion,
        );
        warnings.push(...targetWarnings);
        derived.push({
          post_id: existing.id,
          group_id: group.id,
          group_name: group.name,
          stale: existing.is_stale === true,
        });
        continue;
      }

      const { data: inserted, error: insertError } = await db
        .from("content_social_posts")
        .insert({
          article_id: article.id,
          group_id: group.id,
          event_id: article.event_id,
          title: text(article.title) || "未命名文章",
          body_md: postBody,
          body_html: null,
          status: "pending_review",
          generator: "gemini",
          domains: [],
          media_manifest: emptyMediaManifest(),
          tags_snapshot: tagsSnapshot,
          is_stale: false,
          derive_generation_meta: generatorMetaSnapshot,
          content_fingerprint: contentFingerprint(
            text(article.title) || "未命名文章",
            Object.values(llmResult.copies).join("\n"),
          ),
        })
        .select("id")
        .single();

      if (insertError) {
        // 併發（worker 與手動同時跑）撞 (article_id, group_id) 唯一索引：改走更新路徑
        if (String((insertError as { code?: string }).code ?? "") === "23505") {
          const { data: concurrent } = await db
            .from("content_social_posts")
            .select("id")
            .eq("article_id", article.id)
            .eq("group_id", group.id)
            .maybeSingle();
          const concurrentId = text((concurrent as { id?: string } | null)?.id);
          if (concurrentId) {
            const targetWarnings = await upsertTargetsForGroup(
              db,
              concurrentId,
              accounts,
              llmResult.copies,
              promotion,
            );
            warnings.push(...targetWarnings);
            derived.push({
              post_id: concurrentId,
              group_id: group.id,
              group_name: group.name,
              stale: false,
            });
            continue;
          }
        }
        warnings.push(`${group.name}：建立分流包失敗（${insertError.message}）`);
        skipped.push({ group_id: group.id, group_name: group.name, reason: "db_error" });
        continue;
      }

      const postId = text((inserted as { id?: string } | null)?.id);
      if (!postId) {
        skipped.push({ group_id: group.id, group_name: group.name, reason: "db_error" });
        continue;
      }
      const targetWarnings = await upsertTargetsForGroup(
        db,
        postId,
        accounts,
        llmResult.copies,
        promotion,
      );
      warnings.push(...targetWarnings);
      derived.push({
        post_id: postId,
        group_id: group.id,
        group_name: group.name,
        stale: false,
      });
    } catch (error) {
      warnings.push(
        `${group.name}：寫入分流資料失敗（${error instanceof Error ? error.message : String(error)}）`,
      );
      skipped.push({ group_id: group.id, group_name: group.name, reason: "db_error" });
    }
  }

  // 最後一次把主文網址（live_url／預定網址）同步到全部分組的 target 文案
  try {
    await syncSocialCopiesForArticle(db, article.id);
  } catch (error) {
    warnings.push(`主文網址同步失敗：${error instanceof Error ? error.message : String(error)}`);
  }

  return { article_id: article.id, derived, skipped, warnings };
}
