/**
 * ALT Pilot · 證據（純函式）
 *
 * 兩個層次：
 *   1. 全頁證據（page evidence）：每頁只建一次，所有圖片引用同一個 id。
 *   2. 局部證據（local evidence）：圖片前後各最多 200 字、最近標題、caption。
 *
 * 「高／中置信」只描述證據來源，不是模型自評分數：
 *   - high：有局部文字（前後文、標題、caption、相鄰段落）
 *   - medium：只有全頁證據（標題／章節／正文）
 *   - local_context_limited：兩者都缺 → 明確標示，不假裝高置信
 *
 * 全部是確定性啟發式，不呼叫模型，避免為了產生「語意」而編造內容。
 */

import { buildLocalEvidenceId, buildPageEvidenceId } from './altHash.ts';
import { countChars, normalizeWhitespace, truncateText } from './altText.ts';
import type {
  AltImageCandidate,
  AltKeywordCandidate,
  AltLocalEvidence,
  AltPageContext,
  AltPageEvidence,
} from './altTypes.ts';

export const ALT_PAGE_EVIDENCE_VERSION = 1;
const MAX_TOPICS = 8;
const MAX_ENTITIES = 8;
const MAX_SECTION_SUMMARIES = 6;
const MAX_EVIDENCE_ITEMS = 8;
const MAX_EVIDENCE_CHARS = 320;

export type AltEvidenceTier = 'high' | 'medium' | 'local_context_limited';

const TRANSACTIONAL = /(價錢|價格|收費|報價|優惠|購買|落單|購物車|price|pricing|buy|purchase|cart|checkout|discount|sale)/i;
const LEAD = /(聯絡|查詢|預約|報名|諮詢|contact|enquir|booking|reserve|consult|quote|demo)/i;
const COMMERCIAL = /(服務|解決方案|方案|設計|工程|裝修|代理|顧問|service|solution|design|build|renovation|agency|consulting)/i;
const INFORMATIONAL = /(文章|指南|教學|知識|新聞|部落格|blog|article|guide|how to|news|insight)/i;

const B2B = /(企業|公司|商戶|品牌|集團|corporate|b2b|enterprise|business|brand)/i;
const CONSUMER = /(個人|家庭|情侶|親子|學生|訪客|personal|family|couple|student|visitor)/i;

function uniqueStrings(values: readonly string[], limit: number): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = normalizeWhitespace(value);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

function detectIntent(page: Pick<AltPageContext, 'title' | 'h1' | 'h2s' | 'description'>): string {
  const text = [page.title, page.h1, page.description, ...(page.h2s || [])].join(' ');
  if (TRANSACTIONAL.test(text)) return 'transactional';
  if (LEAD.test(text)) return 'lead_generation';
  if (COMMERCIAL.test(text)) return 'commercial';
  if (INFORMATIONAL.test(text)) return 'informational';
  return 'informational';
}

function detectAudience(page: Pick<AltPageContext, 'title' | 'h1' | 'description' | 'paragraphs'>): string {
  const text = [page.title, page.h1, page.description, ...(page.paragraphs || []).slice(0, 3)].join(' ');
  if (B2B.test(text) && !CONSUMER.test(text)) return '企業客戶';
  if (CONSUMER.test(text) && !B2B.test(text)) return '一般消費者';
  if (B2B.test(text) && CONSUMER.test(text)) return '企業與一般客戶';
  return '一般訪客';
}

function detectTopics(page: Pick<AltPageContext, 'title' | 'h1' | 'h2s' | 'h3s'>): string[] {
  const fromHeadings = [page.h1, ...(page.h2s || []), ...(page.h3s || [])]
    .map((heading) => normalizeWhitespace(heading))
    .filter(Boolean)
    .map((heading) => truncateText(heading.replace(/[｜|·•\-–—:：].*$/, '').trim(), 40));
  const topics = uniqueStrings(fromHeadings, MAX_TOPICS);
  if (topics.length > 0) return topics;
  return uniqueStrings(String(page.title || '').split(/[｜|·•\-–—:：,，、]/), MAX_TOPICS);
}

const ENTITY_CJK_SUFFIX = /([\u3400-\u9fff]{2,8})(公司|集團|中心|工作室|設計|工程|酒店|餐廳|學院|協會|品牌|商店)/g;
const ENTITY_LATIN = /\b([A-Z][A-Za-z0-9&.'-]{2,}(?:\s+[A-Z][A-Za-z0-9&.'-]{1,}){0,3})\b/g;
const CJK_PARTICLE = /[的與和及為由到、，。；：,.;:]/;

function detectEntities(page: Pick<AltPageContext, 'title' | 'h1' | 'h2s' | 'paragraphs'>): string[] {
  const text = [page.title, page.h1, ...(page.h2s || []), ...(page.paragraphs || []).slice(0, 4)]
    .filter(Boolean)
    .join(' ');
  const found: string[] = [];

  ENTITY_CJK_SUFFIX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ENTITY_CJK_SUFFIX.exec(text))) {
    // 只在詞邊界（字串開頭或前一個字元不是中文）才接受，避免從句子中間切出假實體。
    const before = match.index === 0 ? '' : text[match.index - 1];
    if (before && /[\u3400-\u9fff]/.test(before)) continue;
    let prefix = match[1];
    // 前綴若混入助詞，取最後一段（「工的一站式辦公室」→「一站式辦公室」）。
    const lastSegment = prefix.split(CJK_PARTICLE).filter(Boolean).pop() || prefix;
    prefix = lastSegment;
    if (prefix.length < 2) continue;
    found.push(normalizeWhitespace(`${prefix}${match[2]}`));
    if (found.length >= MAX_ENTITIES * 2) break;
  }

  ENTITY_LATIN.lastIndex = 0;
  while ((match = ENTITY_LATIN.exec(text))) {
    const candidate = normalizeWhitespace(match[1]);
    // 全是常見標題字（例如 SEO、CTA）就不要當實體。
    if (candidate.length < 3 || /^(SEO|CTA|FAQ|URL|HTML)$/i.test(candidate)) continue;
    found.push(candidate);
    if (found.length >= MAX_ENTITIES * 2) break;
  }

  return uniqueStrings(found, MAX_ENTITIES);
}

function buildSectionSummaries(
  page: Pick<AltPageContext, 'h2s' | 'paragraphs'>,
): Array<{ heading: string; summary: string }> {
  const headings = (page.h2s || []).filter(Boolean).slice(0, MAX_SECTION_SUMMARIES);
  const paragraphs = (page.paragraphs || []).filter(Boolean);
  if (headings.length === 0) {
    return paragraphs.slice(0, 3).map((paragraph, index) => ({
      heading: `段落 ${index + 1}`,
      summary: truncateText(paragraph, 180),
    }));
  }

  const summaries: Array<{ heading: string; summary: string }> = [];
  for (const heading of headings) {
    const reduced = normalizeWhitespace(heading).replace(/[｜|·•\-–—]/g, '');
    const related = paragraphs.find((paragraph) => {
      const value = normalizeWhitespace(paragraph);
      return reduced.length >= 2 && value.includes(reduced.slice(0, Math.min(6, reduced.length)));
    });
    summaries.push({
      heading: truncateText(heading, 120),
      summary: truncateText(related || '', 180),
    });
  }
  return summaries;
}

/**
 * 每頁一次的全頁語意摘要。同一份內容永遠得到同一 id。
 * `options.sectionSummaries` 由解析器依實際位置提供（H2 之後最近的段落）；
 * 沒有提供時退回關鍵詞比對的近似摘要。
 */
export function buildPageEvidence(
  page: Pick<
    AltPageContext,
    'url' | 'title' | 'lang' | 'description' | 'h1' | 'h2s' | 'h3s' | 'paragraphs' | 'wordCount' | 'imageCount'
  >,
  options: { sectionSummaries?: Array<{ heading: string; summary: string }> } = {},
): AltPageEvidence {
  const signature = [
    page.title,
    page.h1,
    ...(page.h2s || []),
    ...(page.paragraphs || []).slice(0, 3),
  ].join('\u0001');

  const topics = detectTopics(page);
  const entities = detectEntities(page).filter(
    (entity) => !topics.some((topic) => topic === entity),
  );

  return {
    id: buildPageEvidenceId(page.url, signature),
    version: ALT_PAGE_EVIDENCE_VERSION,
    url: page.url,
    title: normalizeWhitespace(page.title || ''),
    lang: normalizeWhitespace(page.lang || ''),
    intent: detectIntent(page),
    audience: detectAudience(page),
    topics,
    entities,
    sectionSummaries:
      options.sectionSummaries && options.sectionSummaries.length > 0
        ? options.sectionSummaries.slice(0, MAX_SECTION_SUMMARIES)
        : buildSectionSummaries(page),
    wordCount: Math.max(0, Math.round(page.wordCount || 0)),
    paragraphCount: (page.paragraphs || []).length,
    imageCount: Math.max(0, Math.round(page.imageCount || 0)),
    generatedAt: new Date().toISOString(),
  };
}

export type AltLocalEvidenceSource = Pick<
  AltImageCandidate,
  | 'imageKey'
  | 'nearbyHeading'
  | 'nearbyCaption'
  | 'nearbyParagraph'
  | 'contextBefore'
  | 'contextAfter'
>;

/**
 * 把圖片的相鄰文字轉成有 id 的局部證據；重複文字只保留第一個來源。
 * 前後文各自是一項，因為它們是最貼近圖片的證據。
 */
export function buildLocalEvidence(image: AltLocalEvidenceSource): AltLocalEvidence[] {
  const candidates: Array<{ kind: AltLocalEvidence['kind']; text: string }> = [
    { kind: 'heading', text: image.nearbyHeading || '' },
    { kind: 'caption', text: image.nearbyCaption || '' },
    { kind: 'paragraph', text: image.nearbyParagraph || '' },
    { kind: 'preceding_text', text: image.contextBefore || '' },
    { kind: 'following_text', text: image.contextAfter || '' },
  ];

  const seen = new Set<string>();
  const evidence: AltLocalEvidence[] = [];
  for (const candidate of candidates) {
    const text = truncateText(normalizeWhitespace(candidate.text), MAX_EVIDENCE_CHARS);
    if (!text) continue;
    const key = `${candidate.kind}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    evidence.push({
      id: buildLocalEvidenceId(image.imageKey || 'unknown', candidate.kind, evidence.length),
      kind: candidate.kind,
      text,
      chars: countChars(text),
    });
    if (evidence.length >= MAX_EVIDENCE_ITEMS) break;
  }
  return evidence;
}

/** 局部證據是否足以支撐「高置信」；不足時要明確標記。 */
export function hasLocalEvidence(image: AltLocalEvidenceSource): boolean {
  return [
    image.contextBefore,
    image.contextAfter,
    image.nearbyHeading,
    image.nearbyCaption,
    image.nearbyParagraph,
  ].some((value) => normalizeWhitespace(value || '').length >= 4);
}

const LOCAL_EVIDENCE_KINDS = new Set<AltLocalEvidence['kind']>([
  'heading',
  'caption',
  'paragraph',
  'preceding_text',
  'following_text',
  'link',
  'list',
]);

/**
 * 把「客戶端／DB 帶回來的 local evidence」正規化。
 *
 * 為什麼需要：正式流程會由分析結果帶回 `localEvidence`（含標題／caption 兩項），
 * 但 suggestions 只分開存 context_before／context_after／context_excerpt，沒有
 * 獨立欄位存 nearbyHeading／nearbyCaption。若每次生成都重建 evidence，從歷史
 * 紀錄生成時就會少了標題與 caption 證據。所以優先用呼叫端帶回的清單，
 * 只有真的沒有時才由欄位重建。
 */
export function normalizeLocalEvidenceList(
  value: unknown,
  imageKey: string,
  limit = MAX_EVIDENCE_ITEMS,
): AltLocalEvidence[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: AltLocalEvidence[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const kindRaw = String(record.kind ?? '').trim() as AltLocalEvidence['kind'];
    const kind = LOCAL_EVIDENCE_KINDS.has(kindRaw) ? kindRaw : 'paragraph';
    const text = truncateText(normalizeWhitespace(String(record.text ?? '')), MAX_EVIDENCE_CHARS);
    if (!text) continue;
    const key = `${kind}:${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const providedId = String(record.id ?? '').trim();
    const id = /^le_[A-Za-z0-9_]+$/.test(providedId)
      ? providedId
      : buildLocalEvidenceId(imageKey || 'unknown', kind, result.length);
    result.push({ id, kind, text, chars: countChars(text) });
    if (result.length >= Math.max(1, limit)) break;
  }
  return result;
}

export function evidenceTier(
  image: AltLocalEvidenceSource & { localEvidence?: AltLocalEvidence[] },
  pageEvidence: AltPageEvidence | null | undefined,
): AltEvidenceTier {
  if (hasLocalEvidence(image) || (image.localEvidence || []).length > 0) return 'high';
  if (pageEvidence && (pageEvidence.title || pageEvidence.topics.length > 0 || pageEvidence.sectionSummaries.length > 0)) {
    return 'medium';
  }
  return 'local_context_limited';
}

export const ALT_EVIDENCE_TIER_LABELS: Record<AltEvidenceTier, string> = {
  high: '高置信（局部上下文）',
  medium: '中置信（全頁證據）',
  local_context_limited: '局部上下文不足',
};

/** Prompt 用的全頁證據文字（限長，避免 prompt 爆掉）。 */
export function formatPageEvidenceForPrompt(evidence: AltPageEvidence | null | undefined): string {
  if (!evidence) return '（未建立全頁證據）';
  const lines = [
    `- ID：${evidence.id}`,
    `- 頁面意圖：${evidence.intent}`,
    `- 目標受眾：${evidence.audience}`,
    `- 主題：${evidence.topics.join('、') || '（無）'}`,
    `- 重要實體：${evidence.entities.join('、') || '（無）'}`,
    evidence.sectionSummaries.length > 0
      ? `- 章節：${evidence.sectionSummaries
          .map((section) => `${section.heading}${section.summary ? `（${section.summary}）` : ''}`)
          .join('；')}`
      : '',
  ].filter(Boolean);
  return truncateText(lines.join('\n'), 1600);
}

export function formatLocalEvidenceForPrompt(evidence: readonly AltLocalEvidence[]): string {
  if (!evidence || evidence.length === 0) return '（沒有局部文字證據）';
  return evidence
    .map((item) => `- [${item.id}] ${item.kind}：${item.text}`)
    .join('\n');
}

export function formatKeywordCandidatesForPrompt(candidates: readonly AltKeywordCandidate[]): string {
  if (!candidates || candidates.length === 0) return '（沒有可用關鍵詞候選；不必硬塞關鍵詞）';
  return candidates
    .map((candidate) => {
      const metrics = [
        candidate.level,
        candidate.search_volume == null ? '' : `search_volume=${candidate.search_volume}`,
        candidate.impressions == null ? '' : `GSC impressions=${candidate.impressions}`,
        candidate.source ? `source=${candidate.source}` : '',
      ]
        .filter(Boolean)
        .join('、');
      return `- [${candidate.id}] ${candidate.keyword}（${metrics}；${candidate.match}：${candidate.reason}）`;
    })
    .join('\n');
}
