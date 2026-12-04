/**
 * ALT Pilot · 關鍵詞候選（純函式）
 *
 * 原則（PRD §3.4）：
 *   - 關鍵詞只是「有來源的語義證據」，不是每張圖都要塞。
 *   - 先以 canonical target page 精確匹配，再退到站內相關詞。
 *   - `search_volume` 只放供應商數值；GSC 數字一律標成 `impressions`。
 *   - 每個候選都保留來源與排序原因，讓 UI 能解釋「為什麼是這個詞」。
 */

import { buildKeywordCandidateId } from './altHash.ts';
import { normalizeWhitespace } from './altText.ts';
import { normalizeHostList } from './altUrl.ts';
import type { AltKeywordCandidate } from './altTypes.ts';

export interface AltKeywordSourceRow {
  id?: string;
  keyword: string;
  level?: string | null;
  search_volume?: number | null;
  target_page?: string | null;
  source?: string | null;
  impressions?: number | null;
}

export interface AltKeywordCandidateInput {
  siteId: string;
  pageUrl: string;
  canonicalUrl?: string;
  keywords: readonly AltKeywordSourceRow[];
  limit?: number;
}

export const ALT_KEYWORD_CANDIDATE_LIMIT = 12;

const LEVEL_SCORE: Record<string, number> = {
  level_1: 60,
  level_2: 35,
  level_3: 15,
};

function safePath(raw: string, base?: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value, base || undefined);
    let path = url.pathname || '/';
    if (path.length > 1) path = path.replace(/\/+$/, '');
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${path}`;
  } catch {
    return '';
  }
}

function pathOnly(raw: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  const withHost = safePath(value);
  if (!withHost) return '';
  const index = withHost.indexOf('/');
  return index >= 0 ? withHost.slice(index) : '/';
}

function numeric(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function metricScore(value: number | null, weight: number, scale: number): number {
  if (value == null || value <= 0) return 0;
  return Math.min(weight, Math.round(Math.sqrt(value) * scale));
}

/**
 * 產生排序好的關鍵詞候選集。`pageUrl` 是實際分析的頁面；`canonicalUrl`
 * 若存在（`<link rel=canonical>`）優先當匹配基準。
 */
export function buildKeywordCandidates(input: AltKeywordCandidateInput): AltKeywordCandidate[] {
  const limit = Math.max(1, Math.min(50, input.limit ?? ALT_KEYWORD_CANDIDATE_LIMIT));
  const canonicalKey = safePath(input.canonicalUrl || '') || safePath(input.pageUrl);
  const canonicalPath = pathOnly(input.canonicalUrl || input.pageUrl);
  const siteId = String(input.siteId || '').trim();

  const seen = new Set<string>();
  const candidates: AltKeywordCandidate[] = [];

  for (const row of input.keywords) {
    const keyword = normalizeWhitespace(row.keyword || '');
    if (!keyword) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const targetPath = pathOnly(row.target_page || '');
    const targetKey = safePath(row.target_page || '', input.pageUrl);
    let match: AltKeywordCandidate['match'] = 'site_related';
    if (targetKey && canonicalKey && targetKey === canonicalKey) match = 'canonical_exact';
    else if (targetPath && canonicalPath && targetPath === canonicalPath) match = 'path_exact';

    const level = normalizeWhitespace(row.level || 'level_3') || 'level_3';
    const searchVolume = numeric(row.search_volume);
    const impressions = numeric(row.impressions);

    const matchScore = match === 'canonical_exact' ? 220 : match === 'path_exact' ? 150 : 0;
    const levelScore = LEVEL_SCORE[level] ?? LEVEL_SCORE.level_3;
    const volumeScore = metricScore(searchVolume, 40, 1);
    const impressionScore = metricScore(impressions, 60, 2);
    const score = matchScore + levelScore + volumeScore + impressionScore;

    const reasons: string[] = [];
    if (match === 'canonical_exact') reasons.push('target page 與 canonical URL 完全一致');
    else if (match === 'path_exact') reasons.push('target page 路徑與本頁一致');
    else reasons.push('同站其他頁面的詞，只作背景參考');
    reasons.push(level === 'level_1' ? '第一層核心詞' : level === 'level_2' ? '第二層支援詞' : '第三層長尾詞');
    if (searchVolume != null && searchVolume > 0) reasons.push(`search_volume=${searchVolume}`);
    if (impressions != null && impressions > 0) reasons.push(`GSC impressions=${impressions}`);

    candidates.push({
      id: buildKeywordCandidateId(siteId, keyword),
      keyword,
      level,
      search_volume: searchVolume,
      impressions,
      target_page: row.target_page ? String(row.target_page) : null,
      source: normalizeWhitespace(row.source || '') || 'manual',
      match,
      score,
      reason: reasons.join('；'),
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.keyword.localeCompare(b.keyword));
  return candidates.slice(0, limit);
}

/** 選擇本次建議的主關鍵字：canonical 精確匹配優先，其次分數最高。 */
export function pickPrimaryKeyword(candidates: readonly AltKeywordCandidate[]): string {
  if (!candidates || candidates.length === 0) return '';
  const exact = candidates.find((candidate) => candidate.match === 'canonical_exact');
  return (exact || candidates[0]).keyword;
}

/** 站點詞彙（供品質規則判斷「非候選 SEO 詞」）；只取較長的詞避免誤判。 */
export function siteVocabulary(
  candidates: readonly AltKeywordCandidate[],
  extra: readonly string[] = [],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of [...candidates.map((candidate) => candidate.keyword), ...extra]) {
    const keyword = normalizeWhitespace(value || '');
    if (keyword.length < 3) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(keyword);
  }
  return result;
}

export function candidateIds(candidates: readonly AltKeywordCandidate[]): string[] {
  return candidates.map((candidate) => candidate.id);
}

/** 只保留合法 host 的 target page（避免站外詞被當成本頁詞）。 */
export function isOnSiteTarget(targetPage: string | null | undefined, allowedHosts: readonly string[]): boolean {
  const value = String(targetPage || '').trim();
  if (!value) return false;
  let host = '';
  try {
    host = new URL(value).hostname;
  } catch {
    return false;
  }
  const normalized = normalizeHostList(allowedHosts);
  return normalized.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
