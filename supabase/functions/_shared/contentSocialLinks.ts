/**
 * 站外文案補上主站已上線文章的網址。
 * 只使用文章狀態為 published／manual_done 的 live_url。
 * 查詢失敗時不改文案，避免把現有連結清掉。
 */

const LIVE_STATUSES = new Set(["published", "manual_done"]);

type LinkDb = {
  // supabase-js 的查詢器是鏈式的，這裡只約束入口。
  // deno-lint-ignore no-explicit-any
  from: (table: string) => any;
};

function warn(message: string): void {
  console.warn(`[content-social] ${message}`);
}

function stripHttpUrls(text: string): string {
  return (text || "")
    .replace(/https?:\/\/[^\s<>"'）】]+/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function applyMainSiteLinks(copy: string, urls: readonly string[]): string {
  const base = stripHttpUrls(copy);
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const url = (raw || "").trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const key = url.replace(/\/+$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(url);
  }
  if (unique.length === 0) return base;
  if (!base) return unique.join("\n");
  return `${base}\n\n${unique.join("\n")}`;
}

export async function syncSocialCopiesForArticle(db: LinkDb, articleId: string): Promise<void> {
  const { data, error } = await db
    .from("content_social_site_articles")
    .select("post_id")
    .eq("article_id", articleId);
  if (error) {
    warn(`讀取站文關聯失敗：${error.message}`);
    return;
  }
  const postIds = [...new Set(
    ((data ?? []) as { post_id?: string }[])
      .map((row) => row.post_id)
      .filter((id): id is string => Boolean(id)),
  )];
  for (const postId of postIds) {
    await syncSocialCopiesForPost(db, postId);
  }
}

export async function syncSocialCopiesForPost(db: LinkDb, postId: string): Promise<void> {
  const { data: targetRows, error: targetError } = await db
    .from("content_social_targets")
    .select("id, account_id, copy_text")
    .eq("post_id", postId);
  if (targetError) {
    warn(`讀取導流失敗：${targetError.message}`);
    return;
  }
  const targets = (targetRows ?? []) as { id: string; account_id: string; copy_text: string | null }[];
  if (targets.length === 0) return;

  const targetAccountIds = [...new Set(targets.map((row) => row.account_id).filter(Boolean))];
  const { data: ownMembers, error: memberError } = await db
    .from("content_social_group_members")
    .select("group_id, account_id")
    .in("account_id", targetAccountIds);
  if (memberError) {
    warn(`讀取帳號所屬組失敗：${memberError.message}`);
    return;
  }
  const memberships = (ownMembers ?? []) as { group_id: string; account_id: string }[];
  const groupIds = [...new Set(memberships.map((row) => row.group_id).filter(Boolean))];

  let groupMembers = memberships;
  if (groupIds.length > 0) {
    const { data: allMembers, error: groupError } = await db
      .from("content_social_group_members")
      .select("group_id, account_id")
      .in("group_id", groupIds);
    if (groupError) {
      warn(`讀取組內帳號失敗：${groupError.message}`);
      return;
    }
    groupMembers = (allMembers ?? []) as { group_id: string; account_id: string }[];
  }

  const accountIds = [...new Set([
    ...targetAccountIds,
    ...groupMembers.map((row) => row.account_id),
  ].filter(Boolean))];
  const { data: accountRows, error: accountError } = await db
    .from("content_social_accounts")
    .select("id, platform, site_id, archived")
    .in("id", accountIds);
  if (accountError) {
    warn(`讀取帳號失敗：${accountError.message}`);
    return;
  }
  const accounts = (accountRows ?? []) as {
    id: string;
    platform: string | null;
    site_id: string | null;
    archived: boolean | null;
  }[];
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const groupsByAccount = new Map<string, Set<string>>();
  for (const member of groupMembers) {
    const set = groupsByAccount.get(member.account_id) ?? new Set<string>();
    set.add(member.group_id);
    groupsByAccount.set(member.account_id, set);
  }

  const framerSitesByGroup = new Map<string, Set<string>>();
  for (const account of accounts) {
    if (account.archived || account.platform !== "framer" || !account.site_id) continue;
    for (const groupId of groupsByAccount.get(account.id) ?? []) {
      const set = framerSitesByGroup.get(groupId) ?? new Set<string>();
      set.add(account.site_id);
      framerSitesByGroup.set(groupId, set);
    }
  }

  const { data: linkRows, error: linkError } = await db
    .from("content_social_site_articles")
    .select("site_id, article_id")
    .eq("post_id", postId);
  if (linkError) {
    warn(`讀取主站文章關聯失敗：${linkError.message}`);
    return;
  }
  const links = (linkRows ?? []) as { site_id: string; article_id: string }[];
  const articleIds = [...new Set(links.map((row) => row.article_id).filter(Boolean))];
  const liveBySite = new Map<string, string[]>();
  if (articleIds.length > 0) {
    const { data: articleRows, error: articleError } = await db
      .from("content_articles")
      .select("id, site_id, status, live_url")
      .in("id", articleIds);
    if (articleError) {
      warn(`讀取主站文章失敗：${articleError.message}`);
      return;
    }
    for (const article of (articleRows ?? []) as {
      site_id?: string;
      status?: string;
      live_url?: string | null;
    }[]) {
      const siteId = article.site_id || "";
      const url = (article.live_url || "").trim();
      if (!siteId || !LIVE_STATUSES.has(article.status || "") || !/^https?:\/\//i.test(url)) continue;
      const list = liveBySite.get(siteId) ?? [];
      list.push(url);
      liveBySite.set(siteId, list);
    }
  }

  for (const target of targets) {
    const account = accountById.get(target.account_id);
    if (!account || account.platform === "framer") continue;
    const siteIds = new Set<string>();
    for (const groupId of groupsByAccount.get(target.account_id) ?? []) {
      for (const siteId of framerSitesByGroup.get(groupId) ?? []) siteIds.add(siteId);
    }
    const urls: string[] = [];
    for (const siteId of siteIds) {
      for (const url of liveBySite.get(siteId) ?? []) urls.push(url);
    }
    const next = applyMainSiteLinks(target.copy_text || "", urls);
    if (next === (target.copy_text || "")) continue;
    const { error: updateError } = await db
      .from("content_social_targets")
      .update({ copy_text: next })
      .eq("id", target.id);
    if (updateError) warn(`寫入主站連結失敗（${target.id}）：${updateError.message}`);
  }
}
