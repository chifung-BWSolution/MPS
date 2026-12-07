/**
 * 依文章結構決定配圖位置。提示詞上下文由 imagePromptContext 另組，這裡不直接呼叫模型。
 * 封面留在頁首，不寫進正文；內文圖數量按文字量動態決定（全篇含封面 4–6 張，
 * 可用站點蒸餾的 images 政策覆寫），位置均勻分散到各個內容完整的小節，
 * 避免全部擠在前段。圖片位址用 mps-asset:<slot>:<assetId>，
 * 預覽再換成簽名網址，發佈時換成站點網址。
 */

import { MAX_INLINE_IMAGE_SLOTS, type SiteStyleProfile } from './contentDomains.ts';

export interface ArticleImagePolicy {
  /** 每篇總圖數下限（含封面） */
  minTotal: number;
  /** 每篇總圖數上限（含封面） */
  maxTotal: number;
  /** 大約每多少字正文配一張內文圖 */
  charsPerImage: number;
}

/**
 * 預設配圖政策：全篇 4–6 張（1 封面 + 3–5 內文圖）。
 * 站點有蒸餾風格（editorial_profile.style.images）時以蒸餾值覆寫。
 */
export const DEFAULT_ARTICLE_IMAGE_POLICY: ArticleImagePolicy = {
  minTotal: 4,
  maxTotal: 6,
  charsPerImage: 420,
};

/** 站點蒸餾的配圖政策與視覺風格。沒有 style 時 policy 缺席，呼叫端用全域預設。 */
export interface SiteImageSettings {
  policy?: Partial<ArticleImagePolicy>;
  coverStyle: string;
  inlineStyle: string;
}

export function siteImageSettingsFromStyle(
  style: SiteStyleProfile | null | undefined,
): SiteImageSettings {
  if (!style) return { coverStyle: '', inlineStyle: '' };
  return {
    policy: {
      minTotal: style.images.perArticleMin,
      maxTotal: style.images.perArticleMax,
      charsPerImage: style.images.charsPerImage,
    },
    coverStyle: style.images.coverStyle.trim(),
    inlineStyle: style.images.inlineStyle.trim(),
  };
}

/** 封面已覆蓋導言畫面；計算內文圖密度時先扣掉這段字數 */
const INTRO_CHARS_COVERED_BY_COVER = 150;

export interface PlannedSlotImage {
  slotId: 'cover' | `inline-${number}`;
  alt: string;
  prompt: string;
  /** null = 導言，插在第一段之後 */
  anchorHeading: string | null;
  /** 該節裡第幾個「文字段落」之後插入，從 0 起（圖片行不算段落） */
  paragraphIndex: number;
}

interface SectionChunk {
  heading: string | null;
  text: string;
}


export function assetMarker(slotId: string, assetId: string): string {
  return `mps-asset:${slotId}:${assetId}`;
}

/** "inline-N" → N-1（0 起）；不是內文圖槽位或超出上限時回 null */
export function inlineSlotIndex(slotId: string | null | undefined): number | null {
  const match = /^inline-(\d+)$/.exec((slotId || '').trim());
  if (!match) return null;
  const index = Number(match[1]) - 1;
  if (!Number.isInteger(index) || index < 0 || index >= MAX_INLINE_IMAGE_SLOTS) return null;
  return index;
}

export function parseAssetMarker(src: string | null | undefined): { slotId: string; assetId: string } | null {
  const match = /^mps-asset:([^:]+):([0-9a-f-]{36})$/i.exec((src || '').trim());
  if (!match) return null;
  return { slotId: match[1], assetId: match[2] };
}

/** 內文淨字數（不含標題、圖片、空白），用來決定配圖數量 */
export function bodyProseChars(markdown: string | null | undefined): number {
  return collectProse((markdown || '').replace(/\r\n/g, '\n')).length;
}

/**
 * 依文字量決定內文圖數（不含封面）：
 *   內文圖 = round((淨字數 − 導言 150 字) / charsPerImage)，夾在
 *   [minTotal−1, minTotal−1 .. maxTotal−1] 之間。
 * 以預設政策計：1600 字 → 3 張（全篇 4）、2000 字 → 4 張（全篇 5）、
 * 2400 字以上 → 5 張（全篇 6）。字數相同結果必然相同（配圖重排靠這個穩定性）。
 */
export function planInlineImageCount(
  markdown: string | null | undefined,
  policy?: Partial<ArticleImagePolicy>,
): number {
  const merged = { ...DEFAULT_ARTICLE_IMAGE_POLICY, ...(policy ?? {}) };
  const minInline = Math.max(1, Math.round(merged.minTotal) - 1);
  const maxInline = Math.max(minInline, Math.min(MAX_INLINE_IMAGE_SLOTS, Math.round(merged.maxTotal) - 1));
  const charsPerImage = Math.max(120, Math.round(merged.charsPerImage));
  const effective = Math.max(0, bodyProseChars(markdown) - INTRO_CHARS_COVERED_BY_COVER);
  const raw = Math.round(effective / charsPerImage);
  return Math.min(maxInline, Math.max(minInline, raw));
}

/**
 * 配圖計畫：1 封面 + N 內文圖（N 依文字量，全篇 4–6 張）。
 * 內文圖錨點均勻分散到各個有實質內容（≥60 字）的 H2/H3 小節、插在第一個
 * 文字段落之後；小節不夠時同一小節依段落序往後放，不會全部疊在同一位置。
 * 相同正文必然得到相同計畫（插圖後重算不會移位）。
 */
export function planArticleImages(
  title: string,
  markdown: string | null | undefined,
  options: { policy?: Partial<ArticleImagePolicy> } = {},
): PlannedSlotImage[] {
  const sections = splitSections(markdown || '');
  const headed = sections.filter((section) => section.heading);
  const inlineCount = planInlineImageCount(markdown, options.policy);

  const plans: PlannedSlotImage[] = [
    {
      slotId: 'cover',
      alt: clip(title || '封面', 80),
      prompt: '',
      anchorHeading: null,
      paragraphIndex: 0,
    },
  ];

  let candidates = headed.filter((section) => plain(section.text).length >= 60);
  if (candidates.length === 0) candidates = headed;

  const usageByHeading = new Map<string, number>();
  for (let index = 0; index < inlineCount; index += 1) {
    const slotId = `inline-${index + 1}` as const;
    if (candidates.length === 0) {
      // 全文沒有小節：依序插在導言第 1、2、3… 段之後
      plans.push({
        slotId,
        alt: clip(`文內配圖 ${index + 1}`, 80),
        prompt: '',
        anchorHeading: null,
        paragraphIndex: index,
      });
      continue;
    }
    const picked = candidates[
      Math.min(
        candidates.length - 1,
        inlineCount === 1 ? 0 : Math.floor((index * candidates.length) / inlineCount),
      )
    ];
    const used = usageByHeading.get(picked.heading || '') ?? 0;
    usageByHeading.set(picked.heading || '', used + 1);
    plans.push({
      slotId,
      alt: clip(picked.heading || `文內配圖 ${index + 1}`, 80),
      prompt: '',
      anchorHeading: picked.heading,
      paragraphIndex: used,
    });
  }
  return plans;
}

/** 提示詞若整段沿用正文，就不能拿去生圖。短名稱不算。 */
export function imagePromptCopiesSource(prompt: string, source: string): boolean {
  if (/depict only this passage/i.test(prompt)) return true;
  const haystack = prompt.replace(/\s+/g, '').toLowerCase();
  const needle = plain(source).replace(/\s+/g, '').toLowerCase();
  if (!haystack || needle.length < 8) return false;
  const window = needle.length < 20 ? needle.length : 20;
  for (let index = 0; index + window <= needle.length; index += 4) {
    if (haystack.includes(needle.slice(index, index + window))) return true;
  }
  return false;
}

/** 生圖提示詞的上下文權重：插入點前 100 個非空白字元＝高、再往前 100 個＝中、全文＝低 */
export const NEAR_CONTEXT_CHARS = 100;
export const MID_CONTEXT_CHARS = 200;

export type ImagePromptAnchor = 'anchored' | 'cover' | 'missing';

/**
 * 生圖提示詞的上下文。字數是去除空白後的字元，不是 countWords。
 *   - 內文 near：插入點之前最近 100 個非空白字元。前文不足時留空。
 *   - 內文 mid：再往前第 101–200 個非空白字元，與 near 不重疊。
 *   - global：標題＋完整正文純文字，包含插入點之後的正文。
 *   - 封面不建立 near／mid，開頭沒有額外優先權。
 *   - missing：內文圖找不到實際錨點。near／mid 必須為空，不得退回文章開頭。
 */
export interface ImagePromptContext {
  role: 'cover' | 'inline';
  near: string;
  mid: string;
  global: string;
  /** 內文圖的 near＋mid，給照抄檢查用。封面與失錨為空字串。 */
  local: string;
  anchor: ImagePromptAnchor;
}

/** 照抄檢查要用的正文。封面對全文，內文對插入點前的 near／mid。 */
export function imagePromptCopyGuard(context: ImagePromptContext): string {
  if (context.anchor === 'missing') return '';
  return context.role === 'cover' ? context.global : context.local;
}

/**
 * 內文圖插入點前方的文字。封面與失錨沒有這段高權重，回空字串，不改取文章開頭。
 */
export function paragraphBeforeImage(
  markdown: string | null | undefined,
  slotId: string,
  title = '',
): string {
  const context = imagePromptContext(markdown, slotId, title);
  if (context.role === 'cover' || context.anchor === 'missing') return '';
  return context.local;
}

export function imagePromptContext(
  markdown: string | null | undefined,
  slotId: string,
  title = '',
): ImagePromptContext {
  const source = (markdown || '').replace(/\r\n/g, '\n');
  const global = fullArticleGlobal(source, title);
  if (slotId === 'cover') {
    return { role: 'cover', near: '', mid: '', global, local: '', anchor: 'cover' };
  }

  let host = source;
  let anchor: ImagePromptAnchor = hasSlotMarker(source, slotId) ? 'anchored' : 'missing';
  if (anchor === 'missing') {
    const marked = markPlannedSlot(source, slotId, title);
    if (marked && hasSlotMarker(marked, slotId)) {
      host = marked;
      anchor = 'anchored';
    }
  }
  if (anchor === 'missing') {
    return { role: 'inline', near: '', mid: '', global, local: '', anchor: 'missing' };
  }

  const normalized = normalizeProse(proseBeforeMarker(host, slotId));
  const near = normalized.slice(Math.max(0, normalized.length - NEAR_CONTEXT_CHARS));
  const mid = normalized.slice(
    Math.max(0, normalized.length - MID_CONTEXT_CHARS),
    Math.max(0, normalized.length - NEAR_CONTEXT_CHARS),
  );
  return { role: 'inline', near, mid, global, local: `${mid}${near}`, anchor: 'anchored' };
}

export class ImagePromptContractError extends Error {
  readonly code = 'anchor_missing';

  constructor(message: string) {
    super(message);
    this.name = 'ImagePromptContractError';
  }
}

/**
 * 組出送進配圖模型的完整指示。封面與內文圖是兩套契約。
 * 失錨直接丟出 ImagePromptContractError，呼叫端不得改用文章開頭。
 */
export function buildImagePromptInstruction(input: {
  context: ImagePromptContext;
  title?: string;
  direction?: string;
  visualStyle?: string;
  retryWithoutCopy?: boolean;
}): string {
  if (input.context.anchor === 'missing') {
    throw new ImagePromptContractError('找不到內文圖插入點，不能改用文章開頭');
  }
  const direction = (input.direction || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const visualStyle = (input.visualStyle || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const styleLine = visualStyle
    || '（未提供。不要猜測品牌色，也不要套用任何固定雜誌視覺。）';
  const factLine = '視覺風格與文案語氣都不得新增試用、醫療功效、認證、報價或背書，也不得把它們畫進畫面。';
  const retry = input.retryWithoutCopy
    ? '上一次你把正文抄進提示詞了。這次只寫攝影畫面，不要保留任何原文。'
    : '';
  const shared = [
    '提示詞只用中文描述畫面：主體、物件、動作、場景、光線、構圖、鏡頭。20 到 800 字。',
    '禁止把上下文原句、摘錄或標題句子照抄進提示詞。不要用引號包住原文。',
    /允許畫面文字/.test(visualStyle)
      ? '這張圖是中文資訊圖，必須寫上清楚的繁體中文標題和短句。不要亂碼、不要無意義英文、不要浮水印。'
      : '畫面不要文字、浮水印或標誌。',
    factLine,
    retry,
    '只輸出 JSON：{"prompt":"..."}',
  ].filter(Boolean);

  if (input.context.role === 'cover') {
    return [
      '你是編輯攝影指導。這張圖是封面。',
      '先閱讀標題與完整正文，提煉全篇主題和一個代表性場景，再寫生圖提示詞。',
      '不要建立近景或中景權重。文章開頭沒有額外優先權，不可把開頭句子當成畫面主體。',
      '開頭若只是軼事，而全文主題在後段，畫面必須跟全篇主題，而不是跟開頭。',
      ...shared,
      '',
      '【封面 · 標題與完整正文】',
      input.context.global || `標題：${(input.title || '').trim() || '文章'}`,
      '',
      '【站點視覺風格】',
      styleLine,
      '',
      `【改寫方向】${direction || '依全篇主題寫一個代表性畫面'}`,
    ].join('\n');
  }

  return [
    '你是編輯攝影指導。這張圖是內文插圖，只服務這個插入點。',
    '三段上下文權重必須嚴格分開：',
    '1. 高權重是插入點之前最近 100 個非空白字元，決定畫面主體、物件與動作。這段為空時不要虛構主體，也不要改用文章開頭或標題。',
    '2. 中權重是再往前第 101 到 200 個非空白字元，與高權重不重疊，只補充場景、氛圍、光線與配色。這段為空就不要補。',
    '3. 低權重是標題加完整正文，必須包含插入點之後的文字。它只用來維持全篇主題，不得推翻高權重，不得另立主體，不得把標題句子畫進畫面。',
    ...shared,
    '',
    '【高權重 · 插入點前 100 字】',
    input.context.near || '（無）',
    '',
    '【中權重 · 再往前 100 字】',
    input.context.mid || '（無）',
    '',
    '【低權重 · 標題與完整正文】',
    input.context.global || `標題：${(input.title || '').trim() || '文章'}`,
    '',
    '【站點視覺風格】',
    styleLine,
    '',
    `【改寫方向】${direction || '依高權重段落的具體物件和動作寫一個畫面'}`,
  ].join('\n');
}

/** 模型暫時失敗時的固定描述。沒有站點視覺風格時，不套用雜誌身份。 */
export function fallbackImagePrompt(title: string, alt: string, visualStyle = ''): string {
  const subject = [alt, title]
    .map((value) => (value || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('，')
    .slice(0, 160);
  const style = visualStyle.replace(/\s+/g, ' ').trim().slice(0, 240);
  const allowText = /允許畫面文字/.test(style);
  const base = allowText
    ? `中文資訊圖，主體清楚：${subject || '與文章主題直接相關的步驟'}。扁平插畫，編號卡片，標題和短句用清楚的繁體中文，不要亂碼或浮水印。`
    : `寫實編輯照片，主體清楚：${subject || '與文章主題直接相關的物件'}。自然光，構圖乾淨，不要文字、浮水印、標誌。`;
  if (!style) return base;
  return `${base} 只採用這項視覺約束：${style}。不得因此加入試用、醫療功效、認證、報價、背書或標誌。`;
}

function normalizeProse(text: string): string {
  return text.replace(/\s+/g, '').trim();
}

/** 低權重全文：標題＋完整正文，保留插入點之後的文字。 */
function fullArticleGlobal(source: string, title: string): string {
  const heading = title.replace(/\s+/g, ' ').trim();
  const body = articlePlainText(source);
  return [
    heading ? `標題：${heading}` : '',
    body ? `正文：${body}` : '',
  ].filter(Boolean).join('\n');
}

function articlePlainText(source: string): string {
  const parts: string[] = [];
  for (const block of source.split(/\n\s*\n/)) {
    const trimmed = block.trim();
    if (!trimmed || /^#{1,6}\s/.test(trimmed)) continue;
    const text = plain(trimmed);
    if (text) parts.push(text);
  }
  return parts.join('');
}

function slotMarkerPattern(slotId: string): RegExp {
  return new RegExp(`!\\[[^\\]]*\\]\\(mps-asset:${escapeRegExp(slotId)}:[^)]+\\)`);
}

function hasSlotMarker(markdown: string, slotId: string): boolean {
  return slotMarkerPattern(slotId).test(markdown);
}

function proseBeforeMarker(markdown: string, slotId: string): string {
  const match = slotMarkerPattern(slotId).exec(markdown);
  if (!match) return '';
  return articlePlainText(markdown.slice(0, match.index));
}

/** 把計畫中的槽位用假 assetId 模擬插入，用來推算「圖片前方」的文字 */
function markPlannedSlot(source: string, slotId: string, title: string): string | null {
  const plan = planArticleImages(title, source).find((item) => item.slotId === slotId);
  if (!plan) return null;
  return upsertSlotImage(source, plan, '00000000-0000-4000-8000-000000000001');
}

export function upsertSlotImage(
  markdown: string | null | undefined,
  plan: PlannedSlotImage,
  assetId: string,
): string {
  if (plan.slotId === 'cover') return markdown || '';
  const source = (markdown || '').replace(/\r\n/g, '\n');
  const line = `![${sanitizeAlt(plan.alt)}](${assetMarker(plan.slotId, assetId)})`;
  const existing = new RegExp(`!\\[[^\\]]*\\]\\(mps-asset:${escapeRegExp(plan.slotId)}:[^)]+\\)\\n?`);
  if (existing.test(source)) return source.replace(existing, `${line}\n`);
  return insertAtAnchor(source, plan.anchorHeading, plan.paragraphIndex, line);
}

export function listAssetMarkers(source: string | null | undefined): Array<{ slotId: string; assetId: string }> {
  const found: Array<{ slotId: string; assetId: string }> = [];
  const seen = new Set<string>();
  const re = /mps-asset:([^:\s"']+):([0-9a-f-]{36})/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source || ''))) {
    const assetId = match[2].toLowerCase();
    if (seen.has(assetId)) continue;
    seen.add(assetId);
    found.push({ slotId: match[1], assetId: match[2] });
  }
  return found;
}

export function substituteAssetMarkers(html: string, replacements: Array<{ assetId: string; url: string }>): string {
  let next = html;
  for (const item of replacements) {
    if (!item.assetId || !item.url) continue;
    next = next.replace(new RegExp(`mps-asset:[^:"'\\s]+:${escapeRegExp(item.assetId)}`, 'g'), item.url);
  }
  return next;
}

function collectProse(source: string): string {
  const parts: string[] = [];
  for (const block of source.split(/\n\s*\n/)) {
    const text = proseBlock(block.trim());
    if (text) parts.push(text);
  }
  return parts.join('');
}

function proseBlock(block: string): string {
  if (/^#{1,6}\s/.test(block)) return '';
  if (/^!\[[^\]]*\]\(/.test(block)) return '';
  const text = plain(block);
  return text.length >= 8 ? text : '';
}

/** 整行只有圖片語法（一張或多張）時視為圖片行，不算文字段落 */
const IMAGE_ONLY_LINE = /^(?:!\[[^\]]*\]\([^)]+\)\s*)+$/;

function splitSections(markdown: string): SectionChunk[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const chunks: Array<{ heading: string | null; lines: string[] }> = [{ heading: null, lines: [] }];
  for (const line of lines) {
    const heading = /^(#{2,3})\s+(.+?)\s*$/.exec(line.trim());
    if (heading) chunks.push({ heading: heading[2].trim(), lines: [] });
    else chunks[chunks.length - 1].lines.push(line);
  }
  return chunks.map((chunk) => ({ heading: chunk.heading, text: chunk.lines.join('\n').trim() }));
}

function insertAtAnchor(markdown: string, heading: string | null, paragraphIndex: number, line: string): string {
  const lines = markdown.split('\n');
  let start = 0;
  if (heading) {
    const found = lines.findIndex((item) => {
      const match = /^(#{2,3})\s+(.+?)\s*$/.exec(item.trim());
      return match?.[2].trim() === heading;
    });
    start = found >= 0 ? found + 1 : 0;
  }
  let end = lines.length;
  if (heading) {
    for (let index = start; index < lines.length; index += 1) {
      if (/^(#{1,3})\s+/.test(lines[index].trim())) {
        end = index;
        break;
      }
    }
  }
  const section = lines.slice(start, end);
  const insertAt = offsetAfterParagraph(section, paragraphIndex);
  const next = [...lines.slice(0, start), ...section.slice(0, insertAt), '', line, '', ...section.slice(insertAt), ...lines.slice(end)];
  return next.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/**
 * 第 paragraphIndex 個「文字段落」結束後的插入位（從 0 起）。
 * 圖片行（含 mps-asset marker）視為附屬於前一段，不佔段落序——
 * 這樣插圖後重新規劃，段落序號不會被已插入的圖推歪。
 */
function offsetAfterParagraph(lines: string[], paragraphIndex: number): number {
  let seen = -1;
  let inParagraph = false;
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (trimmed !== '' && IMAGE_ONLY_LINE.test(trimmed)) continue;
    const blank = trimmed === '';
    if (!blank && !inParagraph) {
      seen += 1;
      inParagraph = true;
    }
    if (blank && inParagraph) {
      if (seen >= paragraphIndex) return index;
      inParagraph = false;
    }
  }
  return lines.length;
}

function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(text: string, max: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;
  return normalized.slice(0, max - 1).trim();
}

function sanitizeAlt(alt: string): string {
  return alt.replace(/[\[\]]/g, '').trim() || '配圖';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
