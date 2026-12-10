/**
 * ALT Pilot · Prompt 組裝與模型輸出解析（v2）
 *
 * 重點不是「看圖說故事」，而是把圖片放回頁面脈絡，並讓模型使用「有 id 的證據」：
 *   全頁證據（page evidence，一頁一次）
 *   → 局部證據（前後 200 字、最近標題、caption，逐張）
 *   → 關鍵詞候選（有來源、有排序原因，可完全不用）
 *
 * 模型只回 JSON；`used_*` 欄位會被品質規則核對，避免模型假裝用了證據。
 */

import {
  countChars,
  normalizeWhitespace,
  truncateText,
} from './altText.ts';
import {
  formatKeywordCandidatesForPrompt,
  formatLocalEvidenceForPrompt,
  formatPageEvidenceForPrompt,
} from './altEvidence.ts';
import { stableHashHex } from './altHash.ts';
import {
  ALT_GROKBOT_KEYWORD_SOURCE,
  type AltGrokbotFillTaskPayload,
  type AltImageCandidate,
  type AltKeywordCandidate,
  type AltLocalEvidence,
  type AltPageContext,
  type AltPageEvidence,
  type AltRisk,
  type AltSuggestionDraft,
} from './altTypes.ts';

export class AltModelParseError extends Error {
  readonly code = 'model_parse_error';

  constructor(message: string) {
    super(message);
    this.name = 'AltModelParseError';
  }
}

export const ALT_PROMPT_VERSION = 2;

export interface BuildAltPromptInput {
  page: AltPageContext;
  image: AltImageCandidate;
  /** 兼容舊呼叫：單一關鍵字會被視為候選之一。 */
  keyword?: string;
  keywordCandidates?: AltKeywordCandidate[];
  pageEvidence?: AltPageEvidence | null;
  localEvidence?: AltLocalEvidence[];
  brandTone?: string;
  existingAlts?: string[];
}

function languageRule(lang: string): string {
  if (/^zh/i.test(lang)) return '繁體中文，20–60 個中文字（硬上限 125 個字元）';
  if (/^en/i.test(lang)) return 'English, 40–125 characters';
  return '與頁面相同的語言，20–60 個字（硬上限 125 字元）';
}

function renderKeywordCandidates(input: BuildAltPromptInput): string {
  const candidates = input.keywordCandidates || [];
  if (candidates.length > 0) return formatKeywordCandidatesForPrompt(candidates.slice(0, 12));
  const legacy = normalizeWhitespace(input.keyword || '');
  if (legacy) {
    return `- （未建立候選集）本次指定關鍵字：${legacy}；可用則用一次，不可用就省略。`;
  }
  return '（沒有可用關鍵詞候選；不必硬塞關鍵詞）';
}

export function buildAltPrompt(input: BuildAltPromptInput): { system: string; user: string } {
  const { page, image } = input;
  const lang = page.lang || 'zh-HK';
  const objects = (input.existingAlts || [])
    .map((alt) => normalizeWhitespace(alt))
    .filter(Boolean)
    .slice(0, 20);
  const pageEvidence = input.pageEvidence ?? page.evidence ?? null;
  const localEvidence = input.localEvidence ?? image.localEvidence ?? [];

  const system = [
    '你是一位資深無障礙（WCAG）與 SEO 編輯。你的任務是為網站圖片寫 alt 文字，不是寫廣告文案。',
    '第一目標：讓看不到圖片的人理解畫面內容與它在這一頁的作用。SEO 是第二目標。',
    '',
    '## 必須遵守',
    '1. 描述這張圖在這頁的角色與畫面；至少一個具體視覺細節（物件、材質、顏色、動作、地點、人數、圖表類型）。',
    '2. 只使用提供的證據（局部證據 ID、全頁證據 ID、關鍵詞候選 ID）；不要編造人物身分、品牌、地點或數據。',
    '3. 關鍵詞是可選項：只有當它在這張圖的畫面或局部上下文真的成立時，才自然使用一次；不可堆砌、不可照抄 H1、不可只寫關鍵詞，也不可以每到一張圖就塞同一個詞。',
    `4. 語言：${languageRule(lang)}。`,
    '5. 不要用「圖片／照片／圖像／image／photo／picture of」開頭；不要 emoji、引號、句末句號；不要用「點擊這裡／按此／見下圖」這類要視覺才能理解的指示。',
    '6. 若圖片是純裝飾（漸變背景、分隔線、裝飾圖示），回 decorative=true 且 alt=""，並在 decorative_reason 說明原因；不要硬寫。',
    '7. 圖片含可讀文字（海報、圖表、招牌）時，只取關鍵 1–2 個詞，不要全文 OCR。',
    '8. 不要與同頁其他圖片的 alt 重複，也不要逐字重複圖片下方的 caption。',
    '9. 如果證據不足，寧可寫得保守，並在 uncertainties 列出你不確定的地方；不要用猜測填空。',
    '10. 只輸出 JSON，不要 Markdown 圍欄、前言或解釋。',
    '',
    '## 輸出 JSON（欄位必須齊全）',
    JSON.stringify(
      {
        alt: '最終建議（字串；裝飾圖為空字串）',
        short_alt: '短版，≤60 字元（字串）',
        alternatives: ['備選 1', '備選 2'],
        rationale: '一到兩句：為何這樣寫、用到哪個畫面細節與哪個證據',
        confidence: 0.0,
        risk: 'low | medium | high',
        decorative: false,
        decorative_reason: '若不是裝飾圖則空字串',
        used_local_evidence_ids: ['le_...'],
        used_page_evidence: 'pe_... 或空字串',
        used_keyword_candidate_ids: ['kw_...'],
        uncertainties: ['你不確定的地方，可空陣列'],
        issues: ['模型自覺的問題，可空陣列'],
      },
      null,
      0,
    ),
  ].join('\n');

  const userLines = [
    '## 頁面上下文',
    `- URL：${page.url}`,
    `- 頁面標題：${page.title || '（未提供）'}`,
    `- H1：${page.h1 || '（未提供）'}`,
    `- H2：${page.h2s.length > 0 ? page.h2s.join(' / ') : '（未提供）'}`,
    `- 頁面語言：${lang}`,
    `- 品牌語氣：${normalizeWhitespace(input.brandTone || '專業、可信、具體')}`,
    '',
    '## 全頁證據（這一頁只建一次，所有圖片共用）',
    formatPageEvidenceForPrompt(pageEvidence),
    '',
    '## 頁面文字摘要（正文節錄；用來理解圖片在這一頁的作用）',
    truncateText(page.summary || '（此頁沒有可讀正文）', 2400),
    '',
    '## 關鍵詞候選（有來源；可用可不用）',
    renderKeywordCandidates(input),
    '',
    '## 這張圖片',
    `- 圖片 URL：${image.url}`,
    `- 檔名：${image.filename || '（無）'}`,
    `- 所在區塊：${image.location}`,
    `- 頁面內位置：第 ${image.occurrenceIndex + 1} 個圖片實例${image.domPath ? `（${image.domPath}）` : ''}`,
    `- 現有 alt：${image.currentAlt || '（空白）'}`,
    `- 最近標題：${image.nearbyHeading || '（無）'}`,
    `- 圖片下方 caption：${image.nearbyCaption || '（無）'}`,
    `- 前一段文字：${image.nearbyParagraph || '（無）'}`,
    `- 圖片前文（最多 200 字）：${image.contextBefore || '（無）'}`,
    `- 圖片後文（最多 200 字）：${image.contextAfter || '（無）'}`,
    '',
    '## 局部證據（可用 ID 引用）',
    formatLocalEvidenceForPrompt(localEvidence),
    image.decorative
      ? `- 系統判斷：這張圖在 DOM 被標記為裝飾圖（${image.decorativeReason || '原因未記錄'}）；若畫面確實沒有資訊價值，回 decorative=true、alt=""。`
      : image.localContextLimited
        ? '- 系統判斷：這張圖前後沒有足夠可讀文字，局部上下文不足；請保守描述，並在 uncertainties 註明。'
        : '',
  ].filter(Boolean);

  if (objects.length > 0) {
    userLines.push('', '## 同頁其他圖片的 alt（避免重複）', ...objects.map((alt) => `- ${alt}`));
  }

  userLines.push(
    '',
    '## 請回答',
    '只輸出一個 JSON 物件。alt 必須是可直接貼進 <img alt="..."> 的純文字。',
    'used_local_evidence_ids / used_page_evidence / used_keyword_candidate_ids 只能填上面實際出現的 ID；沒有用到就給空值。',
  );

  return { system, user: userLines.join('\n') };
}

export function extractJsonObject(raw: string): unknown {
  const text = String(raw ?? '').trim();
  if (!text) throw new AltModelParseError('模型回傳空白');

  const withoutFence = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = withoutFence.indexOf('{');
  const end = withoutFence.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new AltModelParseError('模型沒有回傳 JSON 物件');
  }

  try {
    return JSON.parse(withoutFence.slice(start, end + 1));
  } catch (error) {
    throw new AltModelParseError(
      `模型 JSON 解析失敗：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? normalizeWhitespace(value) : '';
}

function asStringArray(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const text = asString(item);
    if (!text || result.includes(text)) continue;
    result.push(text);
    if (result.length >= limit) break;
  }
  return result;
}

function asIdArray(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const id = String(item ?? '').trim();
    if (!/^[a-z]{2}_[a-z0-9_]+$/i.test(id)) continue;
    if (result.includes(id)) continue;
    result.push(id);
    if (result.length >= limit) break;
  }
  return result;
}

function asRisk(value: unknown): AltRisk {
  return value === 'low' || value === 'medium' || value === 'high' ? value : 'medium';
}

function asConfidence(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0.5;
  return Math.min(1, Math.max(0, numeric));
}

/** 把模型輸出正規化成固定欄位；缺 alt 時保留空字串，交由品質規則判斷。 */
export function normalizeAltDraft(value: unknown): AltSuggestionDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AltModelParseError('模型 JSON 不是物件');
  }

  const record = value as Record<string, unknown>;
  const alt = truncateText(asString(record.alt) || asString(record.suggested_alt), 300);
  const shortAltRaw = asString(record.short_alt);
  const decorative = record.decorative === true || record.decorative === 'true';
  // 裝飾圖一律輸出空 alt；非裝飾圖即使模型回空字串也保留空值，
  // 由品質規則標成 hard issue，避免「空字串」被誤當成裝飾圖而放行。
  const normalizedAlt = decorative ? '' : alt;
  const shortAlt = decorative ? '' : truncateText(shortAltRaw || alt, 60);
  const alternatives = asStringArray(record.alternatives, 3).filter(
    (item) => item !== normalizedAlt,
  );

  return {
    alt: normalizedAlt,
    short_alt: shortAlt,
    alternatives,
    rationale: truncateText(asString(record.rationale), 600),
    confidence: asConfidence(record.confidence),
    risk: asRisk(record.risk),
    decorative,
    decorative_reason: decorative ? truncateText(asString(record.decorative_reason), 200) : '',
    issues: asStringArray(record.issues, 6),
    used_local_evidence_ids: asIdArray(record.used_local_evidence_ids, 8),
    used_page_evidence: String(record.used_page_evidence ?? '').trim().slice(0, 64),
    used_keyword_candidate_ids: asIdArray(record.used_keyword_candidate_ids, 6),
    uncertainties: asStringArray(record.uncertainties, 5),
  };
}

export function parseAltModelJson(raw: string): AltSuggestionDraft {
  return normalizeAltDraft(extractJsonObject(raw));
}

/** 給 UI 顯示字數用；與品質規則的 hard limit 一致。 */
export const ALT_ALT_MAX_CHARS = 125;
export const ALT_ALT_TARGET_MAX_CHARS = 60;
export const ALT_SHORT_ALT_MAX_CHARS = 60;
export const ALT_ALT_MIN_CHARS_ZH = 12;
export const ALT_ALT_MIN_CHARS_EN = 25;

export function altCharCount(value: string): number {
  return countChars(value);
}

// ---------------------------------------------------------------------------
// GrokBot 批次外部 SEO 關鍵詞（「其他人也在搜」）Prompt A / B 與解析器
// ---------------------------------------------------------------------------

export function normalizeSeedKey(seed: string): string {
  return normalizeWhitespace(String(seed || ''))
    .toLowerCase()
    .replace(/[|｜·•—–\-_,，、。！？!?()（）[\]【】"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

const BLOCKED_VISUAL_SEED = /^(seed|keyword|keywords|image|photo|picture|圖片|照片|圖像)$/i;
const BRAND_VISUAL_SEED = /bw\s*design|bw\s*event|bwevent|event\s*360/i;

/** 香港用戶會打進搜尋框的短詞：中文 2–6 字，英文 2–4 個詞。 */
export function isShortSearchSeed(seed: string): boolean {
  const text = normalizeWhitespace(seed);
  const key = normalizeSeedKey(text);
  if (!key || BLOCKED_VISUAL_SEED.test(key) || BRAND_VISUAL_SEED.test(text)) return false;
  const cjk = text.match(/[\u4e00-\u9fff]/g) || [];
  if (cjk.length > 0) return cjk.length >= 2 && cjk.length <= 6;
  const words = text.split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.length <= 4 && text.length <= 48;
}

export type ExternalKeywordSource =
  | 'google_pasf'
  | 'google_images'
  | 'google_suggest'
  | 'bing_images'
  | 'bing_suggest'
  | 'xai_web_search'
  | 'competitor_alt';

export function externalKeywordReason(source: ExternalKeywordSource, seed: string): string {
  const topic = truncateText(normalizeWhitespace(seed), 24);
  if (source === 'competitor_alt') return `同行 ALT 參考（圖片主題：${topic}）`;
  if (source === 'bing_images') return `Bing 同類圖片標題（圖片主題：${topic}）`;
  if (source === 'bing_suggest') return `Bing 商業熱搜（圖片主題：${topic}）`;
  if (source === 'google_images') return `Google 類似圖片熱搜（圖片主題：${topic}）`;
  if (source === 'google_suggest') return `Google 熱搜建議（圖片主題：${topic}）`;
  if (source === 'xai_web_search') return `Google 其他人也在搜（連網核實，圖片主題：${topic}）`;
  return `Google 其他人也在搜（圖片主題：${topic}）`;
}

/**
 * 論壇、字典、負面與圖庫垃圾詞。命中即不能寫進客戶官網 ALT。
 * 拉丁詞用詞邊界，避免誤傷一般英文產品名裡的字母片段。
 */
const COMMERCIAL_NOISE =
  /(?:\b(?:ptt|dcard|lihkg|wikipedia|youtube|facebook|ig)\b)|(?:連登|知乎|百度|淘寶|小紅書|維基|缺點|壞處|後悔|失敗|投訴|黑店|英文|意思|定義|拼音|讀音|風水|禁忌|免費下載|免費|下載|桌布|wallpaper|clipart|meme)/i;

const COMMERCIAL_BOOSTS = [
  '香港',
  '訂造',
  '訂製',
  '設計',
  '工程',
  '寫字樓',
  '辦公室',
  '方案',
  '統籌',
  '場地',
  '安裝',
  '尺寸',
  '報價',
  '推薦',
  '規劃',
  '批發',
] as const;

export function isCommercialNoise(term: string): boolean {
  return COMMERCIAL_NOISE.test(normalizeWhitespace(term));
}

/** 同行 ALT／圖片標題：8–80 字，去掉 logo、檔名與垃圾詞。 */
export function cleanCompetitorAltText(raw: string): string {
  const text = truncateText(normalizeWhitespace(raw), 80);
  const count = Array.from(text).length;
  if (count < 8 || count > 80) return '';
  if (isCommercialNoise(text)) return '';
  if (/logo|icon|sprite|favicon|placeholder/i.test(text)) return '';
  if (/\.(jpe?g|png|gif|webp|svg|avif)$/i.test(text)) return '';
  if (/^[a-z0-9 _.-]{8,}$/i.test(text)) return '';
  return text;
}

/**
 * 商業意圖過濾：剔除論壇／字典／負面詞，並把含香港商業詞根的詞排到前面。
 * 回傳順序就是寫進 ALT 與快取的優先序。
 */
export function filterCommercialSeoTerms(terms: readonly string[], limit = 8): string[] {
  const ranked: Array<{ term: string; score: number; index: number }> = [];
  const seen = new Set<string>();
  terms.forEach((raw, index) => {
    const term = truncateText(normalizeWhitespace(raw), 48);
    const key = normalizeSeedKey(term);
    if (!key || key === 'seed' || seen.has(key)) return;
    if (Array.from(term).length < 2) return;
    if (isCommercialNoise(term)) return;
    seen.add(key);
    let score = 1;
    for (const boost of COMMERCIAL_BOOSTS) {
      if (term.includes(boost)) score += 3;
    }
    ranked.push({ term, score, index });
  });
  ranked.sort((left, right) => right.score - left.score || left.index - right.index);
  return ranked.slice(0, Math.max(1, limit)).map((item) => item.term);
}

/** Suggest 查詢可以比看圖短詞長，但仍要是搜尋框裡會出現的短句。 */
export function isCommercialSuggestQuery(query: string): boolean {
  const text = normalizeWhitespace(query);
  const key = normalizeSeedKey(text);
  if (!key || BLOCKED_VISUAL_SEED.test(key) || BRAND_VISUAL_SEED.test(text)) return false;
  const cjk = text.match(/[\u4e00-\u9fff]/g) || [];
  if (cjk.length > 0) return cjk.length >= 2 && cjk.length <= 16;
  const words = text.split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.length <= 6 && text.length <= 64;
}

interface CommercialSuggestPage {
  title?: string;
  h1?: string;
  h2s?: readonly string[];
  summary?: string;
  url?: string;
}

/**
 * 把核心短詞展開成 3–4 組買家會打的查詢，而不是裸查一個詞去收論壇聯想。
 * 修飾詞跟著頁面行業走：傢俬用訂造，活動用場地，工程用工程。
 *
 * 英文種子要另外處理：Google 的英文建議沒有「香港版」（實測 gl=HK 與 gl=US 回傳完全一樣），
 * 所以英文查詢必須自己補 Hong Kong 才不會收回英美術語；也不能套中文修飾詞，
 * 否則會出現「訂造 corporate lobby」這種中英混合查詢。
 */
export function buildCommercialSuggestQueries(seed: string, page?: CommercialSuggestPage): string[] {
  const clean = normalizeWhitespace(seed);
  if (!clean || (!isCommercialSuggestQuery(clean) && !isShortSearchSeed(clean))) return [];
  const isLatin = !/[\u4e00-\u9fff]/.test(clean);
  const queries = [clean];

  if (isLatin) {
    if (!/hong\s*kong/i.test(clean)) queries.push(`${clean} Hong Kong`);
  } else {
    const context = [page?.title, page?.h1, page?.summary, ...(page?.h2s || []), page?.url, clean]
      .filter(Boolean)
      .join(' ');
    let prefix = '訂造';
    let suffix = '設計';
    if (/傢俬|傢俱|家具|辦公桌|文件櫃|儲物櫃/.test(context)) {
      prefix = '訂造';
      suffix = '設計';
    } else if (/酒會|典禮|剪綵|活動策劃|派對/.test(context)) {
      prefix = '香港';
      suffix = '場地';
    } else if (/到會|餐飲|宴會/.test(context)) {
      prefix = '香港';
      suffix = '到會';
    } else if (/紅酒|香檳|葡萄酒/.test(context)) {
      prefix = '香港';
      suffix = '推薦';
    } else if (/工程|裝修|間隔/.test(context)) {
      prefix = '香港';
      suffix = '工程';
    } else if (/室內|辦公室|寫字樓|會議/.test(context)) {
      prefix = '訂造';
      suffix = '設計';
    }

    if (!clean.includes('香港')) queries.push(`${clean} 香港`);
    if (prefix && !clean.startsWith(prefix) && prefix !== '香港') queries.push(`${prefix}${clean}`);
    if (suffix && !clean.includes(suffix)) queries.push(`${clean} ${suffix}`);
  }
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const query of queries) {
    const text = normalizeWhitespace(query);
    const key = normalizeSeedKey(text);
    if (!key || seen.has(key) || !isCommercialSuggestQuery(text)) continue;
    seen.add(key);
    unique.push(text);
    if (unique.length >= 4) break;
  }
  return unique;
}

function cleanFilenamePhrase(filename: string): string {
  const withoutExt = String(filename || '')
    .trim()
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!withoutExt) return '';
  // 過濾純流水號、UUID、雜湊檔名（例如 IMG_1234、a8f3b2c1d9e0、framer_asset_01）
  if (/^(img|dsc|image|photo|pic|screenshot|asset|frame|untitled)\s*\d*$/i.test(withoutExt)) {
    return '';
  }
  if (/^[a-f0-9\s]{10,}$/i.test(withoutExt) || /^\d+$/.test(withoutExt)) {
    return '';
  }
  const tokens = withoutExt
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !/^[a-f0-9]{8,}$/i.test(token) && !/^\d{3,}$/.test(token));
  return truncateText(tokens.slice(0, 4).join(' '), 28);
}

function cleanSeedTopic(raw: string): string {
  const firstSegment = normalizeWhitespace(String(raw || ''))
    .split(/[|｜·•—–\-:：/]/)[0]
    ?.trim() || '';
  return truncateText(firstSegment, 26);
}

export interface DerivedSeedQueries {
  seeds: string[];
  /** imageKey（或 url）→ 對應的 seed query */
  imageSeedMap: Record<string, string>;
}

/**
 * Layer 1 零 Token 主題聚類：把同批非裝飾圖片收斂成 1–3 個高辨識度 Seed Query，
 * 避免 20 張圖重複搜 20 次 Google。
 */
export function deriveImageSeedQueries(input: {
  page: Pick<AltPageContext, 'title' | 'h1' | 'h2s' | 'lang'>;
  images: readonly AltImageCandidate[];
  primaryKeyword?: string;
  maxSeeds?: number;
}): DerivedSeedQueries {
  const maxSeeds = Math.max(1, Math.min(input.maxSeeds ?? 3, 5));
  const baseTopic =
    cleanSeedTopic(input.primaryKeyword || '') ||
    cleanSeedTopic(input.page.h1 || '') ||
    cleanSeedTopic(input.page.title || '') ||
    cleanSeedTopic(input.page.h2s?.[0] || '');

  const seeds: string[] = [];
  const seenKeys = new Set<string>();
  const keyToCanonicalSeed = new Map<string, string>();
  const imageSeedMap: Record<string, string> = {};

  const registerSeed = (candidate: string): string => {
    const clean = truncateText(normalizeWhitespace(candidate), 42);
    const key = normalizeSeedKey(clean);
    if (!key) return baseTopic || 'website';
    const existing = keyToCanonicalSeed.get(key);
    if (existing) return existing;
    if (seeds.length >= maxSeeds) {
      return seeds[0] || clean;
    }
    seenKeys.add(key);
    keyToCanonicalSeed.set(key, clean);
    seeds.push(clean);
    return clean;
  };

  if (baseTopic) registerSeed(baseTopic);

  for (const image of input.images) {
    const id = image.imageKey || image.url;
    if (image.decorative) continue;
    const sectionHint =
      cleanSeedTopic(image.nearbyHeading || '') ||
      cleanSeedTopic(image.nearbyCaption || '') ||
      cleanFilenamePhrase(image.filename || '');

    let combined = baseTopic;
    if (sectionHint) {
      const baseKey = normalizeSeedKey(baseTopic);
      const hintKey = normalizeSeedKey(sectionHint);
      if (!baseKey) {
        combined = sectionHint;
      } else if (hintKey && !baseKey.includes(hintKey) && !hintKey.includes(baseKey)) {
        combined = `${baseTopic} ${sectionHint}`;
      } else if (hintKey.length > baseKey.length) {
        combined = sectionHint;
      }
    }

    imageSeedMap[id] = registerSeed(combined || sectionHint || '香港商業設計');
  }

  return { seeds, imageSeedMap };
}

/**
 * 將外部 Google「其他人也在搜」關鍵詞池轉成標準 `AltKeywordCandidate[]`，
 * 與既有站內關鍵詞去重合併，供品質規則（`evaluateAlt`）與詳情面板共用。
 */
export function mergeExternalKeywordCandidates(
  relatedPool: Record<string, readonly string[]>,
  existingCandidates: readonly AltKeywordCandidate[] = [],
  reasonsByTerm: Readonly<Record<string, string>> = {},
): AltKeywordCandidate[] {
  const merged: AltKeywordCandidate[] = [...existingCandidates];
  const seen = new Set(existingCandidates.map((item) => normalizeSeedKey(item.keyword)).filter(Boolean));

  for (const [seed, terms] of Object.entries(relatedPool)) {
    for (const rawTerm of terms || []) {
      const keyword = truncateText(normalizeWhitespace(rawTerm), 48);
      const key = normalizeSeedKey(keyword);
      if (!key || key === 'seed' || Array.from(keyword).length < 2 || seen.has(key)) continue;
      seen.add(key);
      merged.push({
        id: `kw_ext_${stableHashHex(key).slice(0, 8)}`,
        keyword,
        level: 'level_2',
        search_volume: null,
        impressions: null,
        target_page: null,
        source: ALT_GROKBOT_KEYWORD_SOURCE,
        match: 'site_related',
        score: 78,
        reason: reasonsByTerm[key] || externalKeywordReason('google_pasf', seed),
      });
      if (merged.length >= 24) return merged;
    }
  }

  return merged;
}

/** 把主優化詞與同行 ALT 範本放進候選集，詳情面板與主表格用 `kind` 分開顯示。 */
export function attachCommercialAltContext(
  candidates: readonly AltKeywordCandidate[],
  primaryKeyword: string,
  competitorAlts: readonly string[],
): AltKeywordCandidate[] {
  const next: AltKeywordCandidate[] = candidates.map((item) => ({ ...item }));
  const seen = new Set(next.map((item) => normalizeSeedKey(item.keyword)).filter(Boolean));

  const push = (
    raw: string,
    kind: 'primary' | 'competitor_alt',
    reason: string,
    score: number,
  ) => {
    const keyword = kind === 'competitor_alt'
      ? cleanCompetitorAltText(raw)
      : truncateText(normalizeWhitespace(raw), 32);
    const key = normalizeSeedKey(keyword);
    if (!key) return;
    const existing = next.find((item) => normalizeSeedKey(item.keyword) === key);
    if (existing) {
      if (kind === 'primary') existing.kind = 'primary';
      return;
    }
    if (seen.has(key)) return;
    seen.add(key);
    next.push({
      id: `kw_ext_${stableHashHex(key).slice(0, 8)}`,
      keyword,
      level: kind === 'primary' ? 'level_1' : 'level_3',
      search_volume: null,
      impressions: null,
      target_page: null,
      source: ALT_GROKBOT_KEYWORD_SOURCE,
      match: 'site_related',
      score,
      reason,
      kind,
    });
  };

  if (primaryKeyword) {
    push(primaryKeyword, 'primary', '主優化詞：依同行命名提煉的核心產品或空間詞', 96);
  }
  for (const alt of competitorAlts.slice(0, 5)) {
    push(alt, 'competitor_alt', '同行ALT參考：同類圖片公開頁的真實 alt 或圖片標題', 64);
  }
  return next.slice(0, 28);
}

export function splitGrokbotKeywordRoles(candidates: readonly AltKeywordCandidate[]): {
  primary: AltKeywordCandidate | null;
  competitorAlts: AltKeywordCandidate[];
  hotKeywords: AltKeywordCandidate[];
} {
  const external = candidates.filter((item) => item.source === ALT_GROKBOT_KEYWORD_SOURCE);
  return {
    primary: external.find((item) => item.kind === 'primary') || null,
    competitorAlts: external.filter((item) => item.kind === 'competitor_alt'),
    hotKeywords: external.filter((item) => item.kind !== 'primary' && item.kind !== 'competitor_alt'),
  };
}

export interface BuildGrokbotVisualSeedPromptInput {
  page: AltPageContext;
  images: readonly AltImageCandidate[];
  primaryKeyword?: string;
}

/**
 * Prompt V5-1：商業視覺定位。判斷這張圖在這一頁要賣的產品／空間，而不是逐件描寫像素。
 */
export function buildGrokbotVisualSeedPrompt(input: BuildGrokbotVisualSeedPromptInput): {
  system: string;
  user: string;
} {
  const lang = input.page.lang || 'zh-HK';
  const seedRule = /^en/i.test(lang)
    ? '英文頁請輸出 2–4 個英文詞'
    : '繁體中文頁請輸出 2–5 個中文字';
  const system = [
    '你是香港商業 SEO 視覺策略師（GrokBot）。',
    '請結合「頁面商業主題」觀察每張圖片，判斷這張圖在商業頁面上要賣什麼產品／服務／空間方案，而不是做圖庫式的看圖說話。',
    '',
    '嚴格規則：',
    '1. entity（商業主體，4–12字）：這張圖在該頁面代表的核心產品、服務或商業空間（例如在辦公傢俬頁看到木桌椅，應定位為「寫字樓茶水間休閒桌椅」而非「飯廳餐桌」；看到職員打字應定位為「木紋職員辦公桌工作位」而非「黑西裝女職員」）。',
    '2. selling_point（視覺賣點，4–14字）：畫面中真正對買家有價值的材質、工藝、結構或場景細節（如「玻璃隔間與長木會議枱」「靜音緩衝趟門五金」「維港夜景香檳祝酒」；忽略路人衣著髮型、冷氣機、水杯等無關雜物）。',
    `3. seed（核心搜尋短詞）：香港買家找這類產品圖片時會打的最核心短詞，去品牌名，${seedRule}。同批相近圖片共用同一 seed，整批最多 3 個不同 seed。`,
    '4. 只輸出單一壓縮 JSON，不要 Markdown 圍欄或解釋：',
    '{"items":[{"image_key":"","entity":"","selling_point":"","seed":"","decorative":false}]}',
  ].join('\n');

  const compactImages = input.images.map((image) => {
    const key = image.imageKey || image.url;
    const ctx = truncateText(
      normalizeWhitespace([image.nearbyParagraph, image.contextBefore, image.contextAfter].filter(Boolean).join(' ')),
      80,
    );
    return {
      image_key: key,
      file: truncateText(image.filename || '', 40),
      heading: truncateText(image.nearbyHeading || '', 36),
      caption: truncateText(image.nearbyCaption || '', 40),
      ctx,
    };
  });

  const user = [
    `Page: ${truncateText(input.page.title || '', 80)} | H1: ${truncateText(input.page.h1 || '', 60)}`,
    input.primaryKeyword ? `Page topic (do not copy as seed if it is a brand or longer than 6 Chinese characters): ${truncateText(input.primaryKeyword, 40)}` : '',
    `Images (${compactImages.length}):`,
    JSON.stringify(compactImages),
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user };
}

export interface ParsedGrokbotVisualSeeds {
  seeds: string[];
  imageSeedMap: Record<string, string>;
  /** 視覺賣點；舊版 `visual` 也寫進這裡，讓快取回應仍可合成。 */
  visuals: Record<string, string>;
  entities: Record<string, string>;
}

/**
 * 解析 Prompt A-1。過長、品牌詞與範例鍵名 `seed` 一律丟棄，整批最多保留 3 個短詞。
 */
export function parseGrokbotVisualSeedJson(
  raw: string,
  images: readonly AltImageCandidate[],
): ParsedGrokbotVisualSeeds {
  const parsed = extractJsonObject(raw);
  const root =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  const rawItems = root && Array.isArray(root.items) ? root.items : [];
  if (rawItems.length === 0) {
    throw new AltModelParseError('GrokBot 看圖結果缺少 items');
  }

  const counts = new Map<string, { label: string; count: number }>();
  const assigned = new Map<string, string>();
  const visuals: Record<string, string> = {};
  const entities: Record<string, string> = {};

  rawItems.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
    const record = entry as Record<string, unknown>;
    const rawKey = String(record.image_key ?? '').trim();
    const matched =
      images.find((image) => (image.imageKey || image.url) === rawKey || image.url === rawKey) ||
      (rawItems.length === images.length ? images[index] : undefined);
    if (!matched) return;
    const imageKey = matched.imageKey || matched.url;
    const entity = truncateText(normalizeWhitespace(String(record.entity || '')), 12);
    const sellingPoint = truncateText(
      normalizeWhitespace(String(record.selling_point || record.visual || '')),
      record.selling_point ? 14 : 22,
    );
    if (entity) entities[imageKey] = entity;
    if (sellingPoint) visuals[imageKey] = sellingPoint;
    const seed = truncateText(normalizeWhitespace(String(record.seed || '')), 24);
    if (!isShortSearchSeed(seed)) return;
    const key = normalizeSeedKey(seed);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { label: seed, count: 1 });
    assigned.set(imageKey, seed);
  });

  const kept = Array.from(counts.entries())
    .sort((left, right) => right[1].count - left[1].count || left[1].label.localeCompare(right[1].label, 'zh-HK'))
    .slice(0, 3);
  if (kept.length === 0) {
    throw new AltModelParseError('GrokBot 看圖結果沒有可用的 2–6 字短搜尋詞');
  }
  const keptKeys = new Set(kept.map(([key]) => key));
  const fallback = kept[0][1].label;
  const imageSeedMap: Record<string, string> = {};
  for (const image of images) {
    if (image.decorative) continue;
    const imageKey = image.imageKey || image.url;
    const chosen = assigned.get(imageKey);
    const chosenKey = chosen ? normalizeSeedKey(chosen) : '';
    imageSeedMap[imageKey] = chosen && keptKeys.has(chosenKey) ? chosen : fallback;
  }

  return {
    seeds: kept.map(([, value]) => value.label),
    imageSeedMap,
    visuals,
    entities,
  };
}

export interface BuildGrokbotBatchPromptInput {
  page: AltPageContext;
  images: readonly AltImageCandidate[];
  relatedKeywordsBySeed: Record<string, readonly string[]>;
  imageSeedMap: Record<string, string>;
  unseededKeys?: ReadonlySet<string>;
  existingAlts?: readonly string[];
  primaryKeyword?: string;
  visualByImageKey?: Record<string, string>;
  entitiesByImageKey?: Record<string, string>;
  competitorAltsBySeed?: Record<string, readonly string[]>;
}

/**
 * Prompt A（方案 A）：單次批次多圖 SEO ALT 生成 Prompt（精簡 JSON I/O，省 70–85% Token）。
 */
export function buildGrokbotBatchPrompt(input: BuildGrokbotBatchPromptInput): {
  system: string;
  user: string;
} {
  const lang = input.page.lang || 'zh-HK';
  const langRule = /^en/i.test(lang)
    ? 'English, 40–110 characters (hard max 125)'
    : '繁體中文 22–52 字，硬上限 125 字元';

  const system = [
    '你是頂尖香港 SEO 圖片優化專家（GrokBot）。你的目標是寫出「真正能帶來搜尋排名與精準流量的商業優化 ALT」，絕不只是把圖片畫面直譯成文字。',
    '請根據每張圖的商業主體（entity）、視覺賣點（selling_point）、同類圖片同行網站真實 ALT／標題（competitor_alts），以及買家其他人也在搜的關鍵詞池（related_keywords），寫出建議 ALT。',
    '',
    '【反圖片翻譯鐵律（必須嚴格遵守）】：',
    '1. 禁止圖庫式路人與雜物描寫：禁止以人物衣著／性別／髮型（如「黑西裝女職員」「長髮女士」）或無關背景（如「牆上空調」「桌上筆電」）作為主詞；除非人物動作本身就是核心服務（如「師傅上門組裝」「專業侍酒師服務」）。',
    '2. 對標同行命名水準：參考 competitor_alts 的專業行業詞彙與命名結構（但不可抄襲同行品牌名，也不可逐字照抄），將畫面轉化為買家會搜尋的專業產品／空間方案表述。',
    '3. 自然融入 1–2 個高價值優化詞：每張圖必須包含 1 個核心產品／空間優化主詞，以及 1 個來自 related_keywords 的高意圖長尾延伸詞，並扣合該圖真實的 selling_point。同頁每張圖切入不同長尾詞、絕不重複。picked_keywords 只能填下方關鍵詞池實際存在的詞；池是空的就填 []，嚴禁編造外部詞。',
    `4. 長度與格式：${langRule}。不可用「圖片／照片／相片／image／photo」開頭；不用逗號堆砌詞串；不含 emoji、引號、句末句號。`,
    '5. 裝飾圖：純背景、漸變、分隔線或無資訊裝飾圖示設 decorative=true 且 alt=""。',
    '6. 只輸出單一壓縮 JSON，不要 Markdown 圍欄或解釋：',
    '{"items":[{"image_key":"","primary_keyword":"核心優化主詞","picked_keywords":["採用的外部熱搜詞1"],"alt":"最終優化建議ALT","short_alt":"<=30字精煉版ALT","alternatives":["備選優化ALT 1"],"decorative":false,"confidence":0.92,"rationale":"<=30字：說明對標了哪類同行命名並融入哪個熱搜詞"}]}',
  ].join('\n');

  const compactExisting = (input.existingAlts || [])
    .map((alt) => truncateText(normalizeWhitespace(alt), 70))
    .filter(Boolean)
    .slice(0, 16);

  const compactPool: Record<string, string[]> = {};
  for (const [seed, list] of Object.entries(input.relatedKeywordsBySeed)) {
    const trimmed = (list || [])
      .map((kw) => truncateText(normalizeWhitespace(kw), 36))
      .filter(Boolean)
      .slice(0, 8);
    if (trimmed.length > 0) compactPool[seed] = trimmed;
  }

  const compactAlts: Record<string, string[]> = {};
  for (const [seed, list] of Object.entries(input.competitorAltsBySeed || {})) {
    const trimmed = (list || [])
      .map((alt) => cleanCompetitorAltText(alt))
      .filter(Boolean)
      .slice(0, 5);
    if (trimmed.length > 0) compactAlts[seed] = trimmed;
  }

  const compactImages = input.images.map((image) => {
    const key = image.imageKey || image.url;
    const ctx = truncateText(
      normalizeWhitespace([image.nearbyParagraph, image.contextBefore, image.contextAfter].filter(Boolean).join(' ')),
      80,
    );
    const seed = input.imageSeedMap[key] || input.primaryKeyword || '';
    return {
      image_key: key,
      url: image.url,
      file: truncateText(image.filename || '', 40),
      loc: image.location,
      seed,
      entity: truncateText(input.entitiesByImageKey?.[key] || '', 12),
      selling_point: truncateText(input.visualByImageKey?.[key] || '', 22),
      heading: truncateText(image.nearbyHeading || '', 36),
      caption: truncateText(image.nearbyCaption || '', 40),
      ctx,
      cur_alt: truncateText(image.currentAlt || '', 40),
    };
  });

  const user = [
    `Page: ${truncateText(input.page.title || '', 80)} | H1: ${truncateText(input.page.h1 || '', 60)} | URL: ${input.page.url}`,
    input.primaryKeyword ? `Page topic: ${input.primaryKeyword}` : '',
    compactExisting.length > 0 ? `Existing ALTs (avoid duplicates): ${JSON.stringify(compactExisting)}` : '',
    `competitor_alts: ${JSON.stringify(compactAlts)}`,
    `related_keywords: ${JSON.stringify(compactPool)}`,
    `Images (${compactImages.length}):`,
    JSON.stringify(compactImages),
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user };
}

export interface ParsedGrokbotBatchItem {
  imageKey: string;
  pickedKeywords: string[];
  primaryKeyword: string;
  draft: AltSuggestionDraft;
}

export interface ParsedGrokbotBatchResult {
  discoveredKeywords: Record<string, string[]>;
  itemsByKey: Map<string, ParsedGrokbotBatchItem>;
}

/**
 * 解析 GrokBot 批次 JSON 回應，映射回每張圖的 `AltSuggestionDraft` 與選用外部關鍵詞。
 */
export function parseGrokbotBatchJson(
  raw: string,
  images: readonly AltImageCandidate[],
  candidatePool: readonly AltKeywordCandidate[] = [],
): ParsedGrokbotBatchResult {
  const parsed = extractJsonObject(raw);
  const root =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  if (!root) {
    throw new AltModelParseError('GrokBot 回傳的 JSON 不是物件');
  }

  // 離線自造詞不得進入外部關鍵詞池或快取。即使模型仍回傳 discovered_keywords 也直接丟棄。
  const discoveredKeywords: Record<string, string[]> = {};

  const rawItems = Array.isArray(root.items)
    ? root.items
    : typeof root.alt === 'string' && images.length === 1
      ? [root]
      : [];
  if (rawItems.length === 0) {
    throw new AltModelParseError('GrokBot 回傳缺少 items 陣列');
  }

  const candidateIdByKey = new Map<string, string>();
  for (const candidate of candidatePool) {
    const key = normalizeSeedKey(candidate.keyword);
    if (key && candidate.id) candidateIdByKey.set(key, candidate.id);
  }

  const itemsByKey = new Map<string, ParsedGrokbotBatchItem>();
  rawItems.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
    const record = entry as Record<string, unknown>;
    const fallbackImage = images[index];
    const rawKey = String(record.image_key ?? '').trim();
    const matchedImage =
      images.find((img) => (img.imageKey || img.url) === rawKey || img.url === rawKey) ||
      (rawItems.length === images.length ? fallbackImage : undefined);
    if (!matchedImage) return;

    const imageKey = matchedImage.imageKey || matchedImage.url;
    const pickedKeywords = asStringArray(record.picked_keywords, 4);
    const primaryKeyword = truncateText(asString(record.primary_keyword), 24);
    const matchedIds: string[] = [];
    for (const kw of pickedKeywords) {
      const id = candidateIdByKey.get(normalizeSeedKey(kw));
      if (id && !matchedIds.includes(id)) matchedIds.push(id);
    }

    const baseDraft = normalizeAltDraft({
      ...record,
      risk: record.risk || 'low',
      used_keyword_candidate_ids:
        matchedIds.length > 0 ? matchedIds : record.used_keyword_candidate_ids,
    });
    const cleanAlt = baseDraft.alt.replace(/[。.!！]+$/, '').replace(/^["'「『]|["'」』]$/g, '').trim();
    const draft: AltSuggestionDraft = {
      ...baseDraft,
      alt: baseDraft.decorative ? '' : cleanAlt,
      short_alt: baseDraft.decorative ? '' : truncateText(baseDraft.short_alt || cleanAlt, 60),
      rationale:
        baseDraft.rationale ||
        (pickedKeywords.length > 0 ? `結合外部熱搜詞：${pickedKeywords.join('、')}` : '依頁面脈絡與畫面生成'),
    };

    itemsByKey.set(imageKey, {
      imageKey,
      pickedKeywords,
      primaryKeyword,
      draft,
    });
  });

  return { discoveredKeywords, itemsByKey };
}

/**
 * Prompt B：給本機 Chrome "Login" Bridge / GrokBot 的超輕量批次填入指令。
 */
export function buildGrokbotFillPrompt(payload: AltGrokbotFillTaskPayload): string {
  return [
    'Task: Fill approved ALT texts into target website admin in ONE Chrome "Login" session (do NOT reopen per image).',
    'Rules:',
    '1. Match each image by filename, image_url, or dom_path.',
    '2. Verify current ALT == before_alt; if changed and non-empty, skip and return status="conflict".',
    '3. Fill exact after_alt (if decorative=true, set "").',
    `4. Save changes (publish=${payload.publish ? 'true' : 'false'}).`,
    '5. Return ONLY minified JSON: {"results":[{"suggestion_id":"","status":"synced|conflict|failed","note":"<=25字"}]}',
    '',
    'Payload:',
    JSON.stringify(payload),
  ].join('\n');
}
