/**
 * 每日選題窗口（09:00 / 15:00 HKT）。
 * shadow：只寫決策，不生成。live：L2 入選後走既有主文流水線。
 */
import { generateForEventV2 } from "./contentSocialPipeline.ts";
import { scoreEventsForGroups } from "./contentSocialLlm.ts";
import { HONG_KONG_TIME_ZONE, todayInZone, zonedWallTimeToUtc } from "../../../src/lib/contentFormat.ts";
import {
  allocateTopPicks,
  eventAgeHours,
  freshnessScore,
  lexicalRelevance,
  mergePicksBySiteEvent,
  normalizeAutopilotLevel,
  normalizeKeywordList,
  normalizeRelevanceThreshold,
  scoreEventForGroup,
  sourceVisibleToGroup,
  weightedHeat,
  type PairScore,
  type ScoringEvent,
  type ScoringGroupProfile,
} from "../../../src/lib/contentSocialScoring.ts";

type Db = {
  from: (table: string) => any;
};

interface SourceScope {
  id: string;
  scope_tags: string[];
  scope_group_ids: string[];
  weight: number;
}

interface GroupRow {
  id: string;
  name: string;
  archived: boolean | null;
  target_site_id: string | null;
  group_tags: string[] | null;
  group_angle_note: string | null;
  autopilot_level: number | null;
  include_keywords: string[] | null;
  exclude_keywords: string[] | null;
  relevance_threshold: number | null;
  example_urls: string[] | null;
  daily_distribution_limit: number | null;
}

interface EventRow {
  id: string;
  title: string;
  summary: string | null;
  url: string | null;
  heat: number | null;
  source_id: string | null;
  published_at: string | null;
  created_at: string;
  evidence_sources: string[] | null;
  status: string | null;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item ?? "").trim()).filter(Boolean) : [];
}

function hktDayStartIso(now = new Date()): string {
  return zonedWallTimeToUtc(todayInZone(HONG_KONG_TIME_ZONE, now), "00:00", HONG_KONG_TIME_ZONE).toISOString();
}

async function loadMode(db: Db): Promise<{ mode: "shadow" | "live"; enabled: boolean }> {
  const { data } = await db
    .from("content_settings")
    .select("feature_flags")
    .eq("id", "default")
    .maybeSingle();
  const flags = (data?.feature_flags ?? {}) as Record<string, unknown>;
  return {
    mode: flags.social_autopilot_mode === "live" ? "live" : "shadow",
    enabled: flags.social_autopilot !== false,
  };
}

async function budgetNote(db: Db): Promise<string | null> {
  const { data: settings } = await db
    .from("content_settings")
    .select("daily_ai_budget_usd")
    .eq("id", "default")
    .maybeSingle();
  const cap = Number(settings?.daily_ai_budget_usd);
  if (!Number.isFinite(cap) || cap <= 0) return null;
  const start = hktDayStartIso();
  const { data: rows, error } = await db
    .from("content_llm_usage")
    .select("cost_usd")
    .gte("created_at", start)
    .limit(500);
  if (error) return null;
  const spent = ((rows ?? []) as { cost_usd: number | null }[]).reduce(
    (sum, row) => sum + (Number(row.cost_usd) || 0),
    0,
  );
  if (spent >= cap) {
    const spentLabel = spent.toLocaleString("en-US", { maximumFractionDigits: 2, useGrouping: false });
    return `今日 AI 花費約 ${spentLabel} USD，已達上限 ${cap} USD，本窗口不評分、不生成`;
  }
  return null;
}

function toProfile(
  group: GroupRow,
  primaryTag: string,
  usedToday: number,
): ScoringGroupProfile {
  return {
    id: group.id,
    name: group.name,
    siteId: group.target_site_id,
    primaryTag,
    groupTags: textList(group.group_tags),
    includeKeywords: normalizeKeywordList(group.include_keywords),
    excludeKeywords: normalizeKeywordList(group.exclude_keywords),
    angleNote: String(group.group_angle_note ?? ""),
    relevanceThreshold: normalizeRelevanceThreshold(group.relevance_threshold),
    autopilotLevel: normalizeAutopilotLevel(group.autopilot_level),
    dailyLimit: Math.max(0, Math.trunc(Number(group.daily_distribution_limit ?? 0)) || 0),
    usedToday,
  };
}

async function countGroupPostsToday(db: Db, groupIds: string[], dayStart: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (groupIds.length === 0) return counts;
  const { data, error } = await db
    .from("content_social_posts")
    .select("group_id")
    .in("group_id", groupIds)
    .gte("created_at", dayStart);
  if (error) return counts;
  for (const row of (data ?? []) as { group_id: string | null }[]) {
    if (!row.group_id) continue;
    counts.set(row.group_id, (counts.get(row.group_id) ?? 0) + 1);
  }
  return counts;
}

async function countSiteArticlesToday(db: Db, siteIds: string[], dayStart: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (siteIds.length === 0) return counts;
  const { data, error } = await db
    .from("content_articles")
    .select("site_id")
    .in("site_id", siteIds)
    .eq("origin", "hotspot")
    .is("deleted_at", null)
    .gte("created_at", dayStart);
  if (error) return counts;
  for (const row of (data ?? []) as { site_id: string }[]) {
    counts.set(row.site_id, (counts.get(row.site_id) ?? 0) + 1);
  }
  return counts;
}

async function recentTitles(db: Db, siteId: string): Promise<string[]> {
  const since = new Date(Date.now() - 30 * 24 * 3_600_000).toISOString();
  const { data, error } = await db
    .from("content_articles")
    .select("title")
    .eq("site_id", siteId)
    .is("deleted_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) return [];
  return ((data ?? []) as { title: string | null }[])
    .map((row) => String(row.title ?? "").trim())
    .filter(Boolean);
}

async function upsertMatch(
  db: Db,
  row: Record<string, unknown>,
  force = false,
): Promise<void> {
  const eventId = String(row.event_id);
  const groupId = String(row.group_id);
  const { data: existing } = await db
    .from("content_event_matches")
    .select("id, status")
    .eq("event_id", eventId)
    .eq("group_id", groupId)
    .maybeSingle();
  const status = String((existing as { status?: string } | null)?.status ?? "");
  // 已生成、已跳過、待人確認、尚未寫完的入選，下一輪窗口不能蓋掉。
  if (status === "generated") return;
  if (!force && (status === "skipped" || status === "pending_confirm" || status === "selected")) return;
  if (existing && (existing as { id: string }).id) {
    await db.from("content_event_matches").update(row).eq("id", (existing as { id: string }).id);
    return;
  }
  await db.from("content_event_matches").insert(row);
}

function bump(bag: Record<string, number>, key: string): void {
  bag[key] = (bag[key] ?? 0) + 1;
}

export async function runSelectWindow(
  db: Db,
  now = new Date(),
): Promise<Record<string, unknown>> {
  const gate = await loadMode(db);
  const mode = gate.mode;
  const paused = gate.enabled ? null : "自動營運已關閉，本窗口未評分";
  const blocked = paused ?? await budgetNote(db);
  const dayStart = hktDayStartIso(now);

  const { data: runRow, error: runError } = await db
    .from("content_autopilot_runs")
    .insert({
      window_at: now.toISOString(),
      mode,
      scanned: 0,
      rejected_by: {},
      selected: 0,
      generated: 0,
      failed: 0,
      notes: blocked,
    })
    .select("id")
    .single();
  if (runError) throw new Error(runError.message ?? "建立選題窗口日誌失敗");
  const windowId = String((runRow as { id: string }).id);

  if (blocked) {
    return { window_id: windowId, mode, skipped: true, notes: blocked };
  }

  const [eventsRes, groupsRes, sourcesRes, sitesRes] = await Promise.all([
    db
      .from("content_hot_events")
      .select("id, title, summary, url, heat, source_id, published_at, created_at, evidence_sources, status")
      .eq("status", "open")
      .gte("created_at", new Date(now.getTime() - 7 * 24 * 3_600_000).toISOString())
      .order("heat", { ascending: false })
      .limit(80),
    db
      .from("content_social_groups")
      .select("id, name, archived, target_site_id, group_tags, group_angle_note, autopilot_level, include_keywords, exclude_keywords, relevance_threshold, example_urls, daily_distribution_limit")
      .eq("archived", false),
    db.from("content_sources").select("id, scope_tags, scope_group_ids, config, enabled"),
    db.from("content_sites").select("website_profile_id, primary_tag, daily_article_limit, status"),
  ]);
  if (eventsRes.error) throw new Error(eventsRes.error.message);
  if (groupsRes.error) throw new Error(groupsRes.error.message);
  if (sourcesRes.error) throw new Error(sourcesRes.error.message);
  if (sitesRes.error) throw new Error(sitesRes.error.message);

  const events = ((eventsRes.data ?? []) as EventRow[]).filter((event) => {
    const age = eventAgeHours(event.published_at, event.created_at, now);
    return freshnessScore(age) != null;
  });
  const sites = ((sitesRes.data ?? []) as {
    website_profile_id: string;
    primary_tag: string | null;
    daily_article_limit: number | null;
    status: string | null;
  }[]).filter((site) => site.status === "active");
  const tagBySite = new Map(sites.map((site) => [site.website_profile_id, String(site.primary_tag ?? "").trim()]));
  const siteLimit: Record<string, number> = {};
  for (const site of sites) {
    siteLimit[site.website_profile_id] = Math.max(0, Math.trunc(Number(site.daily_article_limit ?? 0)) || 0);
  }
  const sources = new Map<string, SourceScope>();
  for (const source of (sourcesRes.data ?? []) as {
    id: string;
    scope_tags: string[] | null;
    scope_group_ids: string[] | null;
    config: { selection_weight?: number } | null;
    enabled: boolean | null;
  }[]) {
    if (source.enabled === false) continue;
    sources.set(source.id, {
      id: source.id,
      scope_tags: textList(source.scope_tags),
      scope_group_ids: textList(source.scope_group_ids),
      weight: Number(source.config?.selection_weight ?? 1) || 1,
    });
  }

  const groups = ((groupsRes.data ?? []) as GroupRow[]).filter(
    (group) => group.target_site_id && tagBySite.has(group.target_site_id) && normalizeAutopilotLevel(group.autopilot_level) > 0,
  );
  const usedByGroup = await countGroupPostsToday(db, groups.map((group) => group.id), dayStart);
  const profiles = groups.map((group) =>
    toProfile(group, tagBySite.get(group.target_site_id ?? "") ?? "", usedByGroup.get(group.id) ?? 0),
  );
  const profilesBySite = new Map<string, ScoringGroupProfile[]>();
  for (const profile of profiles) {
    if (!profile.siteId) continue;
    const list = profilesBySite.get(profile.siteId) ?? [];
    list.push(profile);
    profilesBySite.set(profile.siteId, list);
  }

  const rejectedBy: Record<string, number> = {};
  const pairs: PairScore[] = [];
  let scanned = 0;
  const deadline = Date.now() + 70_000;

  for (const [siteId, siteGroups] of profilesBySite) {
    if (Date.now() > deadline) break;
    const visible = events.filter((event) => {
      const source = event.source_id ? sources.get(event.source_id) : null;
      return siteGroups.some((group) =>
        source
          ? sourceVisibleToGroup(source.scope_tags, source.scope_group_ids, group)
          : true,
      );
    }).slice(0, 20);
    scanned += visible.length;
    const titles = await recentTitles(db, siteId);
    let relevance = new Map<string, { relevance: number; reason: string }>();
    let llmFailed = false;
    try {
      relevance = await scoreEventsForGroups(
        visible.map((event) => ({ id: event.id, title: event.title, summary: event.summary })),
        siteGroups.map((group) => ({
          id: group.id,
          name: group.name,
          primaryTag: group.primaryTag,
          groupTags: group.groupTags,
          includeKeywords: group.includeKeywords,
          excludeKeywords: group.excludeKeywords,
          angleNote: group.angleNote,
          exampleUrls: groups.find((row) => row.id === group.id)?.example_urls ?? [],
        })),
        18_000,
      );
    } catch (error) {
      llmFailed = true;
      bump(rejectedBy, "llm_unavailable");
      console.warn(`[content-social-select] 相關度評分失敗（${siteId}）：${error instanceof Error ? error.message : String(error)}`);
    }

    for (const event of visible) {
      const source = event.source_id ? sources.get(event.source_id) : null;
      const evidence = Math.max(1, textList(event.evidence_sources).length || 1);
      const scoringEvent: ScoringEvent = {
        id: event.id,
        title: event.title,
        summary: event.summary ?? "",
        heat: weightedHeat(Number(event.heat ?? 0), source?.weight ?? 1),
        publishedAt: event.published_at,
        createdAt: event.created_at,
        evidenceCount: evidence,
        sourceId: event.source_id,
      };
      for (const group of siteGroups) {
        if (source && !sourceVisibleToGroup(source.scope_tags, source.scope_group_ids, group)) {
          bump(rejectedBy, "out_of_scope");
          continue;
        }
        if (llmFailed) {
          pairs.push({
            eventId: event.id,
            groupId: group.id,
            siteId,
            score: 0,
            factors: { relevance: 0, heat: scoringEvent.heat, freshness: 0, corroboration: 0, novelty: 0 },
            reason: "模型評分失敗，本窗口不入選",
            rejectCode: "llm_unavailable",
            eligible: false,
          });
          continue;
        }
        const cell = relevance.get(`${event.id}\t${group.id}`);
        if (!cell) {
          bump(rejectedBy, "llm_incomplete");
          pairs.push({
            eventId: event.id,
            groupId: group.id,
            siteId,
            score: 0,
            factors: { relevance: 0, heat: scoringEvent.heat, freshness: 0, corroboration: 0, novelty: 0 },
            reason: "模型沒有評完這一格，本窗口不入選",
            rejectCode: "llm_incomplete",
            eligible: false,
          });
          continue;
        }
        const pair = scoreEventForGroup({
          event: scoringEvent,
          group,
          relevance: cell.relevance,
          relevanceReason: cell.reason,
          recentTitles: titles,
          now,
        });
        if (pair.rejectCode) bump(rejectedBy, pair.rejectCode);
        pairs.push(pair);
      }
    }
  }

  const siteIds = [...profilesBySite.keys()];
  const siteUsed = await countSiteArticlesToday(db, siteIds, dayStart);
  const siteUsedRecord: Record<string, number> = {};
  for (const [siteId, count] of siteUsed) siteUsedRecord[siteId] = count;
  const allocation = allocateTopPicks({
    pairs,
    groups: profiles,
    siteArticleLimit: siteLimit,
    siteUsedToday: siteUsedRecord,
  });
  const picked = new Set(allocation.picks.map((pick) => `${pick.eventId}:${pick.groupId}`));
  const quota = new Set(allocation.quotaRejected.map((item) => `${item.eventId}:${item.groupId}`));

  for (const pair of pairs) {
    const key = `${pair.eventId}:${pair.groupId}`;
    const pick = allocation.picks.find((item) => item.eventId === pair.eventId && item.groupId === pair.groupId);
    let status = "rejected";
    let rejectCode = pair.rejectCode;
    if (pick) {
      status = pick.status;
      rejectCode = null;
    } else if (quota.has(key) && pair.eligible) {
      status = "rejected";
      rejectCode = "quota";
      bump(rejectedBy, "quota");
    }
    await upsertMatch(db, {
      event_id: pair.eventId,
      group_id: pair.groupId,
      score: pair.score || (pick ? pick.score : 0),
      factors: pair.factors,
      reason: rejectCode === "quota" ? "額度已滿，本窗口未入選" : pair.reason,
      status,
      reject_code: rejectCode,
      window_id: windowId,
    });
  }

  let generated = 0;
  let failed = 0;
  if (mode === "live") {
    const eventsById = new Map(events.map((event) => [event.id, event]));
    for (const bundle of mergePicksBySiteEvent(allocation.picks)) {
      if (Date.now() > deadline) break;
      const event = eventsById.get(bundle.eventId);
      if (!event) continue;
      try {
        const result = await generateForEventV2(
          db as never,
          { id: event.id, title: event.title, summary: event.summary, url: event.url },
          {
            siteIds: [bundle.siteId],
            selectedGroupIds: bundle.groupIds,
            deadlineAt: deadline,
          },
        );
        const article = result.articles.find((item) => item.site_id === bundle.siteId) ?? result.articles[0];
        if (!article) {
          failed += bundle.groupIds.length;
          for (const groupId of bundle.groupIds) {
            await upsertMatch(db, {
              event_id: bundle.eventId,
              group_id: groupId,
              status: "generation_failed",
              reject_code: "generation_failed",
              reason: result.warnings[0] || result.skipped[0]?.reason || "沒有產出主文",
              window_id: windowId,
            }, true);
          }
          continue;
        }
        for (const groupId of bundle.groupIds) {
          const post = result.posts.find((row) => String(row.group_id ?? "") === groupId);
          await upsertMatch(db, {
            event_id: bundle.eventId,
            group_id: groupId,
            status: "generated",
            article_id: article.article_id,
            post_id: post ? String(post.id) : null,
            reason: post ? "已生成主文與分流" : "已生成主文；此組沒有社媒賬號，略過分流",
            window_id: windowId,
          }, true);
          generated += 1;
        }
      } catch (error) {
        failed += bundle.groupIds.length;
        const message = error instanceof Error ? error.message : String(error);
        for (const groupId of bundle.groupIds) {
          await upsertMatch(db, {
            event_id: bundle.eventId,
            group_id: groupId,
            status: "generation_failed",
            reject_code: "generation_failed",
            reason: message.slice(0, 300),
            window_id: windowId,
          }, true);
        }
      }
    }
  }

  const selectedCount = allocation.picks.length;
  await db
    .from("content_autopilot_runs")
    .update({
      scanned,
      rejected_by: rejectedBy,
      selected: selectedCount,
      generated,
      failed,
      notes: mode === "shadow" ? "影子模式：已記錄決策，未生成稿件" : null,
    })
    .eq("id", windowId);

  return {
    window_id: windowId,
    mode,
    scanned,
    selected: selectedCount,
    generated,
    failed,
    rejected_by: rejectedBy,
  };
}

export async function previewGroupProfile(
  db: Db,
  input: {
    groupId: string;
    includeKeywords?: unknown;
    excludeKeywords?: unknown;
    relevanceThreshold?: unknown;
    angleNote?: unknown;
    groupTags?: unknown;
  },
  now = new Date(),
): Promise<Record<string, unknown>> {
  const { data: groupRow, error } = await db
    .from("content_social_groups")
    .select("id, name, target_site_id, group_tags, group_angle_note, autopilot_level, include_keywords, exclude_keywords, relevance_threshold, daily_distribution_limit")
    .eq("id", input.groupId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!groupRow) throw new Error("找不到這個賬號分組");
  const group = groupRow as GroupRow;
  let primaryTag = "";
  if (group.target_site_id) {
    const { data: site } = await db
      .from("content_sites")
      .select("primary_tag")
      .eq("website_profile_id", group.target_site_id)
      .maybeSingle();
    primaryTag = String((site as { primary_tag?: string } | null)?.primary_tag ?? "");
  }
  const profile = toProfile(
    {
      ...group,
      include_keywords: normalizeKeywordList(input.includeKeywords ?? group.include_keywords),
      exclude_keywords: normalizeKeywordList(input.excludeKeywords ?? group.exclude_keywords),
      relevance_threshold: normalizeRelevanceThreshold(input.relevanceThreshold ?? group.relevance_threshold),
      group_angle_note: input.angleNote != null ? String(input.angleNote) : group.group_angle_note,
      group_tags: Array.isArray(input.groupTags) ? input.groupTags.map((tag) => String(tag)) : group.group_tags,
    },
    primaryTag,
    0,
  );
  const { data: eventRows, error: eventError } = await db
    .from("content_hot_events")
    .select("id, title, summary, url, heat, source_id, published_at, created_at, evidence_sources, status")
    .neq("status", "ignored")
    .gte("created_at", new Date(now.getTime() - 7 * 24 * 3_600_000).toISOString())
    .order("heat", { ascending: false })
    .limit(30);
  if (eventError) throw new Error(eventError.message);
  const titles = profile.siteId ? await recentTitles(db, profile.siteId) : [];
  const rows = ((eventRows ?? []) as EventRow[]).map((event) => {
    const scoringEvent: ScoringEvent = {
      id: event.id,
      title: event.title,
      summary: event.summary ?? "",
      heat: weightedHeat(Number(event.heat ?? 0), 1),
      publishedAt: event.published_at,
      createdAt: event.created_at,
      evidenceCount: Math.max(1, textList(event.evidence_sources).length || 1),
      sourceId: event.source_id,
    };
    const lexical = lexicalRelevance(scoringEvent, profile);
    const pair = scoreEventForGroup({
      event: scoringEvent,
      group: profile,
      relevance: lexical.relevance,
      relevanceReason: lexical.reason,
      recentTitles: titles,
      now,
    });
    return {
      event_id: event.id,
      title: event.title,
      score: pair.score,
      eligible: pair.eligible,
      reject_code: pair.rejectCode,
      reason: pair.reason,
      url: event.url,
    };
  });
  rows.sort((left, right) => Number(right.score) - Number(left.score));
  return {
    group_id: profile.id,
    threshold: profile.relevanceThreshold,
    selected: rows.filter((row) => row.eligible).slice(0, 3),
    rejected: rows.filter((row) => !row.eligible).slice(0, 8),
  };
}

export async function generateConfirmedMatch(
  db: Db,
  matchId: string,
): Promise<Record<string, unknown>> {
  const { data, error } = await db
    .from("content_event_matches")
    .select("id, event_id, group_id, status")
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const match = data as { id: string; event_id: string; group_id: string; status: string } | null;
  if (!match) throw new Error("找不到這筆選題");
  if (match.status === "generated") return { match_id: match.id, status: "generated" };
  if (match.status !== "pending_confirm" && match.status !== "selected") {
    return { match_id: match.id, status: match.status };
  }
  const { data: eventRow, error: eventError } = await db
    .from("content_hot_events")
    .select("id, title, summary, url, published_at, created_at")
    .eq("id", match.event_id)
    .maybeSingle();
  if (eventError || !eventRow) throw new Error(eventError?.message ?? "找不到熱點");
  const { data: groupRow } = await db
    .from("content_social_groups")
    .select("target_site_id")
    .eq("id", match.group_id)
    .maybeSingle();
  const siteId = String((groupRow as { target_site_id?: string } | null)?.target_site_id ?? "");
  if (!siteId) throw new Error("這個分組還沒有綁定主站");
  const event = eventRow as {
    id: string;
    title: string;
    summary: string | null;
    url: string | null;
    published_at: string | null;
    created_at: string | null;
  };
  if (freshnessScore(eventAgeHours(event.published_at, event.created_at, new Date())) == null) {
    await db.from("content_event_matches").update({
      status: "rejected",
      reject_code: "stale",
      reason: "超過 72 小時，不再生成",
    }).eq("id", match.id);
    return { match_id: match.id, status: "rejected", reject_code: "stale" };
  }
  const result = await generateForEventV2(
    db as never,
    event,
    { siteIds: [siteId], selectedGroupIds: [match.group_id], deadlineAt: Date.now() + 90_000 },
  );
  const article = result.articles[0];
  if (!article) {
    await db.from("content_event_matches").update({
      status: "generation_failed",
      reject_code: "generation_failed",
      reason: result.warnings[0] || result.skipped[0]?.reason || "沒有產出主文",
    }).eq("id", match.id);
    return { match_id: match.id, status: "generation_failed", warnings: result.warnings };
  }
  const post = result.posts.find((row) => String(row.group_id ?? "") === match.group_id);
  await db.from("content_event_matches").update({
    status: "generated",
    article_id: article.article_id,
    post_id: post ? String(post.id) : null,
    reason: post ? "已依確認生成" : "已生成主文；此組沒有社媒賬號，略過分流",
  }).eq("id", match.id);
  return {
    match_id: match.id,
    status: "generated",
    article_id: article.article_id,
    post_id: post ? String(post.id) : null,
  };
}
