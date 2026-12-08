/**
 * 社媒自動營運 V3 · 選題硬門檻與綜合評分（純函式）
 *
 * 分數 = 0.45R + 0.20H + 0.15F + 0.10C + 0.10N
 * 超過 72 小時、命中排除詞、相關度低於門檻，直接落選。
 * 這個檔同時給 Edge Function、預覽 API 與 Node 自測載入，不得碰瀏覽器或資料庫。
 */

import { titleSimilarity } from './contentSocialCluster.ts';
import {
  todayInZone,
  zonedWallTimeToUtc,
  HONG_KONG_TIME_ZONE,
} from './contentFormat.ts';

export const TOPIC_MAX_AGE_HOURS = 72;
export const TOPIC_FRESH_HOURS = 24;
export const DEFAULT_RELEVANCE_THRESHOLD = 60;
export const GROUP_DAILY_PICK_MAX = 3;
export const SELECTION_WINDOWS = ['09:00', '15:00'] as const;

export type AutopilotLevel = 0 | 1 | 2;
export type MatchDecisionStatus =
  | 'selected'
  | 'pending_confirm'
  | 'rejected'
  | 'generated'
  | 'generation_failed'
  | 'skipped';

export interface ScoringGroupProfile {
  id: string;
  name: string;
  siteId: string | null;
  primaryTag: string;
  groupTags: readonly string[];
  includeKeywords: readonly string[];
  excludeKeywords: readonly string[];
  angleNote: string;
  relevanceThreshold: number;
  autopilotLevel: AutopilotLevel;
  /** 分組每日上限；0 = 跟隨主站，選題仍最多 3 篇 */
  dailyLimit: number;
  /** 今日已承接篇數 */
  usedToday: number;
}

export interface ScoringEvent {
  id: string;
  title: string;
  summary: string;
  /** 0–100，已含來源權重 */
  heat: number;
  publishedAt: string | null;
  createdAt: string;
  /** 不同來源數，至少 1 */
  evidenceCount: number;
  sourceId: string | null;
}

export interface ScoreFactors {
  relevance: number;
  heat: number;
  freshness: number;
  corroboration: number;
  novelty: number;
}

export interface PairScore {
  eventId: string;
  groupId: string;
  siteId: string | null;
  score: number;
  factors: ScoreFactors;
  reason: string;
  rejectCode: string | null;
  eligible: boolean;
}

export interface AllocatedPick {
  eventId: string;
  groupId: string;
  siteId: string;
  score: number;
  status: 'selected' | 'pending_confirm';
}

export interface AllocationResult {
  picks: AllocatedPick[];
  /** 過門檻但因配額沒入選 */
  quotaRejected: { eventId: string; groupId: string }[];
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function normalizeAutopilotLevel(value: unknown): AutopilotLevel {
  const parsed = Math.trunc(Number(value));
  if (parsed === 0 || parsed === 1) return parsed;
  return 2;
}

export function normalizeRelevanceThreshold(value: unknown): number {
  const parsed = Math.trunc(Number(value));
  if (!Number.isFinite(parsed)) return DEFAULT_RELEVANCE_THRESHOLD;
  return Math.max(0, Math.min(100, parsed));
}

/** 關鍵詞清單：去空白、去重、最多 20 個、每個最多 40 字 */
export function normalizeKeywordList(value: unknown, limit = 20): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，\n]/) : [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const text = String(item ?? '').trim().slice(0, 40);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

export function normalizeExampleUrls(value: unknown, limit = 3): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,，]/) : [];
  const result: string[] = [];
  for (const item of raw) {
    const text = String(item ?? '').trim();
    if (!/^https?:\/\//i.test(text)) continue;
    result.push(text.slice(0, 500));
    if (result.length >= limit) break;
  }
  return result;
}

export function eventAgeHours(
  publishedAt: string | null | undefined,
  createdAt: string | null | undefined,
  now: Date = new Date(),
): number {
  const raw = (publishedAt || createdAt || '').trim();
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now.getTime() - time) / 3_600_000);
}

/** 24 小時內 100；24–72 線性降到 0；超過 72 回 null（硬淘汰） */
export function freshnessScore(ageHours: number): number | null {
  if (!Number.isFinite(ageHours) || ageHours < 0) return 0;
  if (ageHours > TOPIC_MAX_AGE_HOURS) return null;
  if (ageHours <= TOPIC_FRESH_HOURS) return 100;
  const span = TOPIC_MAX_AGE_HOURS - TOPIC_FRESH_HOURS;
  return Math.round((100 * (TOPIC_MAX_AGE_HOURS - ageHours)) / span);
}

/** 1 個來源 20 分，每多一個不同來源提高，4 個以上 100 */
export function corroborationScore(distinctSources: number): number {
  const count = Math.max(1, Math.floor(Number(distinctSources)) || 1);
  if (count <= 1) return 20;
  if (count === 2) return 55;
  if (count === 3) return 80;
  return 100;
}

export function weightedHeat(heat: number, sourceWeight = 1): number {
  const weight = Number.isFinite(sourceWeight) ? Math.max(0.4, Math.min(1.6, sourceWeight)) : 1;
  return clampScore(Math.round(Number(heat) * weight));
}

/** 與近 30 天主文標題越不像，分數越高；空清單視為全新 */
export function noveltyScore(title: string, recentTitles: readonly string[]): number {
  const current = title.trim();
  if (!current || recentTitles.length === 0) return 100;
  let best = 0;
  for (const other of recentTitles) {
    const text = String(other ?? '').trim();
    if (!text) continue;
    best = Math.max(best, titleSimilarity(current, text));
  }
  if (best >= 0.75) return 0;
  return clampScore(Math.round((1 - best) * 100));
}

export function compositeScore(factors: ScoreFactors): number {
  const score =
    0.45 * clampScore(factors.relevance) +
    0.2 * clampScore(factors.heat) +
    0.15 * clampScore(factors.freshness) +
    0.1 * clampScore(factors.corroboration) +
    0.1 * clampScore(factors.novelty);
  return Math.round(score * 10) / 10;
}

function haystack(event: Pick<ScoringEvent, 'title' | 'summary'>): string {
  return `${event.title}\n${event.summary}`.toLowerCase();
}

export function matchedKeywords(text: string, keywords: readonly string[]): string[] {
  const body = text.toLowerCase();
  return keywords.filter((keyword) => keyword.trim() && body.includes(keyword.trim().toLowerCase()));
}

/**
 * 必含詞：有設定且一個都沒命中時，從相關度扣 15（不加到淘汰）。
 * 命中任一則加 8，上限 100。排除詞不在這裡處理。
 */
export function adjustRelevanceForIncludes(
  relevance: number,
  text: string,
  includeKeywords: readonly string[],
): { relevance: number; hits: string[] } {
  const hits = matchedKeywords(text, includeKeywords);
  if (includeKeywords.length === 0) return { relevance: clampScore(relevance), hits };
  if (hits.length === 0) return { relevance: clampScore(relevance - 15), hits };
  return { relevance: clampScore(relevance + 8), hits };
}

export function groupSelectionCapacity(group: Pick<ScoringGroupProfile, 'dailyLimit' | 'usedToday'>): number {
  const cap = Math.min(GROUP_DAILY_PICK_MAX, group.dailyLimit > 0 ? group.dailyLimit : GROUP_DAILY_PICK_MAX);
  return Math.max(0, cap - Math.max(0, Math.trunc(group.usedToday) || 0));
}

export function sourceVisibleToGroup(
  scopeTags: readonly string[],
  scopeGroupIds: readonly string[],
  group: Pick<ScoringGroupProfile, 'id' | 'primaryTag' | 'groupTags'>,
): boolean {
  const tags = scopeTags.map((tag) => tag.trim()).filter(Boolean);
  const ids = scopeGroupIds.map((id) => id.trim()).filter(Boolean);
  if (tags.length === 0 && ids.length === 0) return true;
  if (ids.includes(group.id)) return true;
  const owned = new Set([group.primaryTag, ...group.groupTags].map((tag) => tag.trim()).filter(Boolean));
  return tags.some((tag) => owned.has(tag));
}

export function scoreEventForGroup(input: {
  event: ScoringEvent;
  group: ScoringGroupProfile;
  relevance: number;
  relevanceReason: string;
  recentTitles: readonly string[];
  now?: Date;
}): PairScore {
  const now = input.now ?? new Date();
  const age = eventAgeHours(input.event.publishedAt, input.event.createdAt, now);
  const fresh = freshnessScore(age);
  const text = haystack(input.event);
  const excluded = matchedKeywords(text, input.group.excludeKeywords);
  const base: PairScore = {
    eventId: input.event.id,
    groupId: input.group.id,
    siteId: input.group.siteId,
    score: 0,
    factors: {
      relevance: 0,
      heat: clampScore(input.event.heat),
      freshness: fresh ?? 0,
      corroboration: corroborationScore(input.event.evidenceCount),
      novelty: noveltyScore(input.event.title, input.recentTitles),
    },
    reason: input.relevanceReason,
    rejectCode: null,
    eligible: false,
  };

  if (fresh == null) {
    return { ...base, reason: '超過 72 小時，已淘汰', rejectCode: 'stale' };
  }
  if (excluded.length > 0) {
    return {
      ...base,
      reason: `命中排除詞：${excluded.slice(0, 3).join('、')}`,
      rejectCode: 'excluded',
    };
  }

  const adjusted = adjustRelevanceForIncludes(
    input.relevance,
    text,
    input.group.includeKeywords,
  );
  const factors: ScoreFactors = { ...base.factors, relevance: adjusted.relevance, freshness: fresh };
  const score = compositeScore(factors);
  const includeNote = adjusted.hits.length > 0 ? `；命中必含詞 ${adjusted.hits.slice(0, 3).join('、')}` : '';
  if (adjusted.relevance < input.group.relevanceThreshold) {
    return {
      ...base,
      score,
      factors,
      reason: `${input.relevanceReason || '相關度不足'}${includeNote}`,
      rejectCode: 'low_relevance',
    };
  }
  return {
    ...base,
    score,
    factors,
    reason: `${input.relevanceReason || '主題相符'}${includeNote}`,
    eligible: true,
  };
}

/**
 * 每個分組在剩餘額度內取最高分；同一主站同一熱點可被多組選中（稍後合併成一篇主文）。
 * 站點 dailyArticleLimit = 0 表示主站不設上限。
 */
export function allocateTopPicks(input: {
  pairs: readonly PairScore[];
  groups: readonly ScoringGroupProfile[];
  siteArticleLimit: Readonly<Record<string, number>>;
  siteUsedToday: Readonly<Record<string, number>>;
}): AllocationResult {
  const groups = new Map(input.groups.map((group) => [group.id, group]));
  const groupLeft = new Map<string, number>();
  for (const group of input.groups) {
    groupLeft.set(group.id, group.autopilotLevel === 0 ? 0 : groupSelectionCapacity(group));
  }
  const siteLeft = new Map<string, number>();
  for (const [siteId, limit] of Object.entries(input.siteArticleLimit)) {
    if (limit > 0) {
      siteLeft.set(siteId, Math.max(0, limit - (input.siteUsedToday[siteId] ?? 0)));
    }
  }
  const siteEventTaken = new Set<string>();
  const picks: AllocatedPick[] = [];
  const quotaRejected: AllocationResult['quotaRejected'] = [];
  const ranked = input.pairs
    .filter((pair) => pair.eligible && pair.siteId)
    .slice()
    .sort((left, right) => right.score - left.score || left.eventId.localeCompare(right.eventId));

  for (const pair of ranked) {
    const group = groups.get(pair.groupId);
    const siteId = pair.siteId;
    if (!group || !siteId || group.autopilotLevel === 0) continue;
    const groupRemain = groupLeft.get(pair.groupId) ?? 0;
    const siteKey = `${siteId}:${pair.eventId}`;
    const siteRemain = siteLeft.has(siteId) ? (siteLeft.get(siteId) ?? 0) : Number.POSITIVE_INFINITY;
    const siteAlready = siteEventTaken.has(siteKey);
    const producesArticle = group.autopilotLevel >= 2;
    if (groupRemain <= 0 || (producesArticle && !siteAlready && siteRemain <= 0)) {
      quotaRejected.push({ eventId: pair.eventId, groupId: pair.groupId });
      continue;
    }
    groupLeft.set(pair.groupId, groupRemain - 1);
    if (producesArticle && !siteAlready && siteLeft.has(siteId)) {
      siteLeft.set(siteId, (siteLeft.get(siteId) ?? 0) - 1);
      siteEventTaken.add(siteKey);
    } else if (producesArticle && !siteAlready) {
      siteEventTaken.add(siteKey);
    }
    picks.push({
      eventId: pair.eventId,
      groupId: pair.groupId,
      siteId,
      score: pair.score,
      status: group.autopilotLevel === 1 ? 'pending_confirm' : 'selected',
    });
  }
  return { picks, quotaRejected };
}

/** 同站多組選中同一熱點 → 一次主文、多個分組 id */
export function mergePicksBySiteEvent(
  picks: readonly AllocatedPick[],
): { eventId: string; siteId: string; groupIds: string[] }[] {
  const map = new Map<string, { eventId: string; siteId: string; groupIds: string[] }>();
  for (const pick of picks) {
    if (pick.status !== 'selected') continue;
    const key = `${pick.eventId}:${pick.siteId}`;
    const current = map.get(key) ?? { eventId: pick.eventId, siteId: pick.siteId, groupIds: [] };
    if (!current.groupIds.includes(pick.groupId)) current.groupIds.push(pick.groupId);
    map.set(key, current);
  }
  return [...map.values()];
}

export function nextSelectionWindowIso(now: Date = new Date()): string {
  const day = todayInZone(HONG_KONG_TIME_ZONE, now);
  for (const time of SELECTION_WINDOWS) {
    const slot = zonedWallTimeToUtc(day, time, HONG_KONG_TIME_ZONE);
    if (slot.getTime() > now.getTime()) return slot.toISOString();
  }
  const [year, month, date] = day.split('-').map((part) => Number(part));
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  const nextDay = next.toISOString().slice(0, 10);
  return zonedWallTimeToUtc(nextDay, SELECTION_WINDOWS[0], HONG_KONG_TIME_ZONE).toISOString();
}

/** 沒有模型時的相關度估算：標籤與必含詞重合。只給預覽，正式窗口仍要模型。 */
export function lexicalRelevance(
  event: Pick<ScoringEvent, 'title' | 'summary'>,
  group: Pick<ScoringGroupProfile, 'primaryTag' | 'groupTags' | 'includeKeywords' | 'angleNote'>,
): { relevance: number; reason: string } {
  const text = haystack(event);
  const needles = [group.primaryTag, ...group.groupTags, ...group.includeKeywords]
    .map((item) => item.trim())
    .filter((item) => item.length >= 2);
  const hits = needles.filter((item) => text.includes(item.toLowerCase()));
  if (needles.length === 0) {
    return { relevance: 40, reason: '未設定主題詞，僅依基礎相關度估算' };
  }
  const ratio = hits.length / needles.length;
  const relevance = clampScore(Math.round(35 + ratio * 65));
  const reason = hits.length > 0
    ? `未呼叫模型，關鍵詞重疊：${hits.slice(0, 3).join('、')}`
    : '未呼叫模型，標題未命中主題詞';
  void group.angleNote;
  return { relevance, reason };
}

export function stepSourceWeight(current: number, direction: 'down' | 'up'): number {
  const weight = Number.isFinite(current) && current > 0 ? current : 1;
  const next = direction === 'down' ? weight * 0.85 : weight * 1.05;
  return Math.round(Math.max(0.4, Math.min(1.6, weight === next ? weight : next)) * 100) / 100;
}

export function nextSourceWeight(
  current: number,
  stats: { offTopicRejects: number; approvals: number; clicks: number },
): number {
  let weight = Number.isFinite(current) && current > 0 ? current : 1;
  if (stats.offTopicRejects >= 3) weight *= 0.85;
  if (stats.clicks >= 50 && stats.approvals >= 2) weight *= 1.1;
  return Math.round(Math.max(0.4, Math.min(1.6, weight)) * 100) / 100;
}

export const POST_REJECT_CODES = ['off_topic', 'fact_issue', 'duplicate', 'low_quality', 'other'] as const;
export type PostRejectCode = (typeof POST_REJECT_CODES)[number];

export function normalizePostRejectCode(value: unknown): PostRejectCode | null {
  const text = String(value ?? '').trim();
  return (POST_REJECT_CODES as readonly string[]).includes(text) ? (text as PostRejectCode) : null;
}
