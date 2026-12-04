/**
 * ALT Pilot · HTML 解析（純函式）
 *
 * 目標不是完整 HTML parser，而是從公開頁面穩定抽出：
 *   - title / meta / canonical / lang
 *   - H1–H3、正文段落、圖片附近的 caption
 *   - 所有可處理的 <img>「實例」：同一個 URL 出現兩次是兩個實例
 *   - 每張圖前後各最多 200 個 Unicode 字元（按詞邊界截斷）
 *   - 一次性的全頁證據（page evidence）
 *
 * v2 不再用 40 張硬截斷：`analyzePage` 回傳整頁實例總數，並可用
 * `imageOffset`／`imageLimit` 分批取窗口，呼叫端負責分批建檔。
 *
 * 不使用 DOM，讓 Edge Function（Deno）與瀏覽器都能執行。
 */

import {
  countChars,
  countWords,
  decodeHtmlEntities,
  normalizeWhitespace,
  sliceContextAfter,
  sliceContextBefore,
  truncateText,
} from './altText.ts';
import { buildImageKey } from './altHash.ts';
import { buildLocalEvidence, buildPageEvidence, evidenceTier } from './altEvidence.ts';
import type {
  AltImageCandidate,
  AltImageLocation,
  AltPageAnalysis,
  AltPageContext,
  AltPageEvidence,
  AltRenderMode,
} from './altTypes.ts';

const MAX_CONTEXT_CHARS = 6000;
const MAX_PARAGRAPHS = 12;
const MAX_IMAGE_INSTANCES = 1000;
const CONTEXT_SOURCE_CHARS = 900;
const MAX_SOURCE_ATTRS = 14;
const MAX_ATTR_VALUE_CHARS = 300;

const TEXT_BLOCK_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'li',
  'figcaption',
  'blockquote',
  'td',
  'th',
  'dt',
  'dd',
  'summary',
  'caption',
]);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4']);
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);
const MAX_DOM_DEPTH = 14;

const TAG_RE = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const ATTR_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** 與圖片來源對照後仍值得保留的屬性（同步映射與除錯用）。 */
const KEPT_SOURCE_ATTRS = [
  'src',
  'srcset',
  'sizes',
  'data-src',
  'data-srcset',
  'data-lazy-src',
  'data-original',
  'data-bg',
  'alt',
  'title',
  'width',
  'height',
  'role',
  'aria-hidden',
  'loading',
  'hidden',
  'class',
  'id',
];

interface RawBlock {
  tag: string;
  text: string;
  start: number;
  end: number;
  /** 語義區塊位置：page-level 分析會排除 header／footer 的導覽與版權文字。 */
  location: AltImageLocation;
}

interface RawImage {
  attrs: Record<string, string>;
  pos: number;
  end: number;
  location: AltImageLocation;
  domPath: string;
  elementIndex: number;
}

interface Capture {
  tag: string;
  text: string;
  start: number;
  location: AltImageLocation;
}

interface ScanResult {
  title: string;
  lang: string;
  canonical: string;
  meta: Record<string, string>;
  baseHref: string;
  blocks: RawBlock[];
  images: RawImage[];
  backgroundImageCount: number;
}

export interface AltAnalyzeOptions {
  /** 這次要回傳的窗口起點（0 起）。 */
  imageOffset?: number;
  /** 這次要回傳的實例上限；預設 120。 */
  imageLimit?: number;
  /** 渲染後的頁面要標記出來，讓 UI 知道不是靜態 HTML 的結果。 */
  renderMode?: AltRenderMode;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(raw))) {
    const name = (match[1] || '').toLowerCase();
    if (!name || name === '/') continue;
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[name] = decodeHtmlEntities(value);
  }
  return attrs;
}

function stripNonContent(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, ' ')
    .replace(/<template\b[\s\S]*?<\/template\s*>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, ' ');
}

function resolveBaseUrl(html: string, finalUrl: string): string {
  const baseMatch = html.match(/<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const baseHref = (baseMatch?.[1] || baseMatch?.[2] || '').trim();
  try {
    return baseHref ? new URL(baseHref, finalUrl).href : finalUrl;
  } catch {
    return finalUrl;
  }
}

function countBackgroundImages(cleaned: string): number {
  const matches = cleaned.match(/background(?:-image)?\s*:\s*url\(\s*(['"]?)([^'")]+)\1\s*\)/gi);
  return matches ? matches.length : 0;
}

/** DOM 路徑：`tag:nth(n)` 串起來，只用於定位與除錯，不用於同步寫入。 */
interface DomFrame {
  tag: string;
  counters: Map<string, number>;
}

function domPathOf(stack: readonly DomFrame[], tag: string): string {
  const segments = stack.slice(-MAX_DOM_DEPTH).map((frame) => frame.tag);
  const parent = stack[stack.length - 1];
  const index = parent ? parent.counters.get(tag) || 0 : 0;
  segments.push(`${tag}:nth(${index})`);
  return segments.join('>');
}

function scanDocument(html: string, baseUrl: string): ScanResult {
  const cleaned = stripNonContent(html);
  const blocks: RawBlock[] = [];
  const images: RawImage[] = [];
  const captures: Capture[] = [];

  let title = '';
  let lang = '';
  let canonical = '';
  let baseHref = '';
  const meta: Record<string, string> = {};

  let headerDepth = 0;
  let footerDepth = 0;
  let mainDepth = 0;
  let lastIndex = 0;
  let elementIndex = 0;

  const currentLocation = (): AltImageLocation =>
    headerDepth > 0 ? 'header' : footerDepth > 0 ? 'footer' : mainDepth > 0 ? 'main' : 'unknown';

  // 根 frame 代表 document；children counters 記錄每個 tag 已出現次數。
  const stack: DomFrame[] = [{ tag: '#document', counters: new Map() }];

  const finishCapture = (tag: string, end: number): void => {
    let index = -1;
    for (let i = captures.length - 1; i >= 0; i -= 1) {
      if (captures[i].tag === tag) {
        index = i;
        break;
      }
    }
    if (index === -1) return;
    const capture = captures[index];
    captures.splice(index, 1);
    const text = normalizeWhitespace(capture.text);
    if (!text) return;
    if (tag === 'title') {
      title = text;
      return;
    }
    if (TEXT_BLOCK_TAGS.has(tag)) {
      blocks.push({ tag, text, start: capture.start, end, location: capture.location });
    }
  };

  TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_RE.exec(cleaned))) {
    const raw = match[0];
    const name = (match[1] || '').toLowerCase();
    const attrRaw = match[2] || '';
    const isClosing = raw.startsWith('</');
    const selfClosing = raw.endsWith('/>');
    const start = match.index;
    const end = TAG_RE.lastIndex;

    const textChunk = cleaned.slice(lastIndex, start);
    if (textChunk && captures.length > 0) {
      captures[captures.length - 1].text += textChunk;
    }
    lastIndex = end;

    const attrs = parseAttributes(attrRaw);

    // DOM 路徑與堆疊維護（先算 index，再進出堆疊）。
    let domPath = '';
    if (!isClosing) {
      const parent = stack[stack.length - 1];
      const nextIndex = (parent.counters.get(name) || 0) + 1;
      parent.counters.set(name, nextIndex);
      if (name === 'img') {
        domPath = domPathOf(stack, name);
        elementIndex += 1;
      }
    }

    if (name === 'html' && attrs.lang) lang = normalizeWhitespace(attrs.lang);
    if (name === 'base' && attrs.href) baseHref = attrs.href;
    if (name === 'meta') {
      const key = (attrs.name || attrs.property || '').toLowerCase();
      if (key && attrs.content) meta[key] = attrs.content;
    }
    if (name === 'link' && /canonical/i.test(attrs.rel || '') && attrs.href) {
      canonical = attrs.href;
    }

    if (name === 'header') {
      if (isClosing) headerDepth = Math.max(0, headerDepth - 1);
      else if (!selfClosing) headerDepth += 1;
    } else if (name === 'footer') {
      if (isClosing) footerDepth = Math.max(0, footerDepth - 1);
      else if (!selfClosing) footerDepth += 1;
    } else if (name === 'main' || name === 'article') {
      if (isClosing) mainDepth = Math.max(0, mainDepth - 1);
      else if (!selfClosing) mainDepth += 1;
    }

    if (name === 'img' && !isClosing) {
      images.push({
        attrs,
        pos: start,
        end,
        location: currentLocation(),
        domPath,
        elementIndex,
      });
    }

    // 堆疊進出（void 元素與自關閉標籤不進堆疊）。
    if (isClosing) {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tag === name) {
          stack.length = i;
          break;
        }
      }
    } else if (!selfClosing && !VOID_TAGS.has(name)) {
      stack.push({ tag: name, counters: new Map() });
    }

    if (name === 'title') {
      if (!isClosing && !selfClosing) {
        captures.push({ tag: 'title', text: '', start, location: currentLocation() });
      } else if (isClosing) {
        finishCapture('title', end);
      }
      continue;
    }

    if (TEXT_BLOCK_TAGS.has(name)) {
      if (!isClosing && !selfClosing) {
        captures.push({ tag: name, text: '', start, location: currentLocation() });
      } else if (isClosing) {
        finishCapture(name, end);
      }
    }
  }

  for (const capture of captures) {
    const text = normalizeWhitespace(capture.text);
    if (text && capture.tag !== 'title') {
      blocks.push({
        tag: capture.tag,
        text,
        start: capture.start,
        end: cleaned.length,
        location: capture.location,
      });
    }
  }

  blocks.sort((a, b) => a.start - b.start || a.end - b.end);

  return {
    title,
    lang,
    canonical,
    meta,
    baseHref,
    blocks,
    images,
    backgroundImageCount: countBackgroundImages(cleaned),
  };
}

function getFirst(attrs: Record<string, string>, keys: string[]): string {
  for (const key of keys) {
    const value = (attrs[key] || '').trim();
    if (value) return value;
  }
  return '';
}

function pickSrcset(attrs: Record<string, string>): string {
  const raw = getFirst(attrs, ['srcset', 'data-srcset', 'imagesrcset']);
  if (!raw) return '';

  let best = '';
  let bestScore = -1;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [url, descriptor = ''] = trimmed.split(/\s+/);
    if (!url || url.startsWith('data:')) continue;
    let score = 0;
    if (/w$/i.test(descriptor)) score = Number.parseInt(descriptor, 10) || 0;
    else if (/x$/i.test(descriptor)) score = (Number.parseFloat(descriptor) || 1) * 1000;
    if (score > bestScore) {
      bestScore = score;
      best = url;
    }
  }
  return best;
}

function pickImageUrl(attrs: Record<string, string>): string {
  const direct = getFirst(attrs, [
    'src',
    'data-src',
    'data-lazy-src',
    'data-original',
    'data-url',
    'data-image',
    'data-bg',
  ]);
  const srcset = pickSrcset(attrs);
  if (srcset) return srcset;

  const lazy = getFirst(attrs, ['data-src', 'data-lazy-src', 'data-original', 'data-url']);
  const looksLikePlaceholder =
    /(?:placeholder|blank|spacer|transparent|lazy|1x1|pixel)/i.test(direct) ||
    direct.startsWith('data:') ||
    direct.startsWith('blob:');
  if (lazy && looksLikePlaceholder) return lazy;

  return direct;
}

function resolveImageUrl(raw: string, baseUrl: string): string | null {
  const value = (raw || '').trim().replace(/^url\(\s*(['"]?)(.*?)\1\s*\)$/i, '$2');
  if (!value) return null;
  try {
    const url = new URL(value, baseUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

function guessFilename(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const last = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
    const withoutExt = last.replace(/\.[a-z0-9]{2,5}$/i, '');
    return normalizeWhitespace(withoutExt.replace(/[-_]+/g, ' ')) || 'image';
  } catch {
    return 'image';
  }
}

function numberAttr(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value.replace(/[^\d]/g, ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function skipReasonFor(url: string, width: number | null, height: number | null): string | null {
  const lower = url.toLowerCase();
  if (lower.startsWith('blob:')) return 'blob';
  if (/\.svg(?:$|[?#])/.test(lower)) return 'svg';
  if (/\.gif(?:$|[?#])/.test(lower)) return 'gif';
  if (width !== null && height !== null && width <= 2 && height <= 2) return 'tracking_pixel';
  return null;
}

interface DecorativeVerdict {
  decorative: boolean;
  reason: string;
}

function decorativeVerdict(
  attrs: Record<string, string>,
  width: number | null,
  height: number | null,
): DecorativeVerdict {
  const reasons: string[] = [];
  if ((attrs['aria-hidden'] || '').toLowerCase() === 'true') reasons.push('aria-hidden="true"');
  if (Object.prototype.hasOwnProperty.call(attrs, 'hidden')) reasons.push('hidden 屬性');
  const role = (attrs.role || '').toLowerCase();
  if (role === 'presentation' || role === 'none') reasons.push(`role="${role}"`);
  if (width !== null && height !== null && width <= 24 && height <= 24) {
    reasons.push(`尺寸 ${width}×${height}（圖示）`);
  }
  return { decorative: reasons.length > 0, reason: reasons.join('；') };
}

function nearestBlock(
  blocks: RawBlock[],
  pos: number,
  tags: Set<string>,
  direction: 'before' | 'after',
): RawBlock | null {
  let found: RawBlock | null = null;
  for (const block of blocks) {
    if (!tags.has(block.tag)) continue;
    if (direction === 'before') {
      if (block.end <= pos) found = block;
      else break;
    } else if (block.start >= pos) {
      found = block;
      break;
    }
  }
  return found;
}

/** 圖片前後的連續文字：只取距離圖片 1500 字元內的相鄰段落，避免把整頁當成「局部上下文」。 */
const LOCAL_CONTEXT_DISTANCE = 1500;

function collectAdjacentText(
  blocks: RawBlock[],
  pos: number,
  endPos: number,
  direction: 'before' | 'after',
): string {
  const parts: string[] = [];
  let total = 0;
  if (direction === 'before') {
    let cursor = pos;
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const block = blocks[i];
      if (block.end > pos) continue;
      if (cursor - block.end > LOCAL_CONTEXT_DISTANCE) break;
      parts.unshift(block.text);
      total += block.text.length;
      cursor = block.start;
      if (total >= CONTEXT_SOURCE_CHARS) break;
    }
  } else {
    let cursor = endPos;
    for (const block of blocks) {
      if (block.start < endPos) continue;
      if (block.start - cursor > LOCAL_CONTEXT_DISTANCE) break;
      parts.push(block.text);
      total += block.text.length;
      cursor = block.end;
      if (total >= CONTEXT_SOURCE_CHARS) break;
    }
  }
  return parts.join(' ');
}

/** 章節摘要用：H2 之後最近的段落，距離限制在 2500 字元內。 */
function buildSectionSummariesFromBlocks(
  blocks: RawBlock[],
): Array<{ heading: string; summary: string }> {
  const headings = blocks.filter((block) => block.tag === 'h2').slice(0, 6);
  if (headings.length === 0) return [];
  const summaries: Array<{ heading: string; summary: string }> = [];
  for (const heading of headings) {
    const following = blocks.find(
      (block) =>
        block.start >= heading.end &&
        block.start - heading.end <= 2500 &&
        (block.tag === 'p' || block.tag === 'li' || block.tag === 'figcaption'),
    );
    summaries.push({
      heading: truncateText(heading.text, 120),
      summary: following ? truncateText(following.text, 200) : '',
    });
  }
  return summaries;
}

function platformHintForUrl(url: string): string {
  const lower = String(url || '').toLowerCase();
  if (lower.includes('framerusercontent.com')) return 'framer';
  if (lower.includes('cdn.shopify.com') || lower.includes('/cdn/shop/')) return 'shopify';
  if (lower.includes('website-files.com')) return 'webflow';
  if (lower.includes('/wp-content/')) return 'wordpress';
  if (lower.includes('readdy')) return 'readdy';
  return '';
}

function pickSourceAttributes(attrs: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of KEPT_SOURCE_ATTRS) {
    const value = attrs[key];
    if (value == null || value === '') continue;
    result[key] = truncateText(normalizeWhitespace(value), MAX_ATTR_VALUE_CHARS);
    if (Object.keys(result).length >= MAX_SOURCE_ATTRS) break;
  }
  return result;
}

interface BuiltImages {
  /** 全部可處理實例（未分頁）。 */
  all: AltImageCandidate[];
  /** 全頁 <img> 元素數（含略過）。 */
  elementCount: number;
  skipped: number;
  warnings: string[];
}

function buildImages(
  scan: ScanResult,
  baseUrl: string,
  pageUrl: string,
  pageEvidence: AltPageEvidence,
): BuiltImages {
  const all: AltImageCandidate[] = [];
  const warnings: string[] = [];
  let skipped = 0;

  for (const rawImage of scan.images) {
    if (all.length >= MAX_IMAGE_INSTANCES) {
      warnings.push(
        `頁面圖片超過 ${MAX_IMAGE_INSTANCES} 個實例，已停在 ${MAX_IMAGE_INSTANCES}；請分批分析其餘區塊。`,
      );
      break;
    }

    const resolved = resolveImageUrl(pickImageUrl(rawImage.attrs), baseUrl);
    if (!resolved) {
      skipped += 1;
      continue;
    }

    const width = numberAttr(rawImage.attrs.width);
    const height = numberAttr(rawImage.attrs.height);
    const skipReason = skipReasonFor(resolved, width, height);
    if (skipReason) {
      skipped += 1;
      continue;
    }

    const occurrenceIndex = all.length;
    const imageKey = buildImageKey(pageUrl, resolved, occurrenceIndex);
    const heading = nearestBlock(scan.blocks, rawImage.pos, HEADING_TAGS, 'before');
    const paragraph = nearestBlock(scan.blocks, rawImage.pos, new Set(['p', 'li', 'td', 'blockquote']), 'before');
    const caption = nearestBlock(scan.blocks, rawImage.pos, new Set(['figcaption', 'caption']), 'after');
    const captionText =
      caption && caption.start - rawImage.pos <= 1200 ? truncateText(caption.text, 220) : '';

    const before = sliceContextBefore(
      collectAdjacentText(scan.blocks, rawImage.pos, rawImage.end, 'before'),
      200,
    );
    const after = sliceContextAfter(
      collectAdjacentText(scan.blocks, rawImage.pos, rawImage.end, 'after'),
      200,
    );

    const decorative = decorativeVerdict(rawImage.attrs, width, height);
    const resolvedSrcset = pickSrcset(rawImage.attrs);
    const candidate: AltImageCandidate = {
      url: resolved,
      filename: guessFilename(resolved),
      location: rawImage.location,
      currentAlt: normalizeWhitespace(rawImage.attrs.alt || ''),
      hasAltAttr: Object.prototype.hasOwnProperty.call(rawImage.attrs, 'alt'),
      width,
      height,
      ariaHidden: (rawImage.attrs['aria-hidden'] || '').toLowerCase() === 'true',
      role: (rawImage.attrs.role || '').toLowerCase(),
      decorative: decorative.decorative,
      skipReason: null,
      nearbyHeading: heading ? truncateText(heading.text, 220) : '',
      nearbyCaption: captionText,
      nearbyParagraph: paragraph ? truncateText(paragraph.text, 220) : '',
      imageKey,
      occurrenceIndex,
      domPath: rawImage.domPath,
      sourceAttributes: pickSourceAttributes(rawImage.attrs),
      resolvedSrcset: resolvedSrcset ? resolveImageUrl(resolvedSrcset, baseUrl) || '' : '',
      contextBefore: before.text,
      contextAfter: after.text,
      contextBeforeChars: before.chars,
      contextAfterChars: after.chars,
      localContextLimited: false,
      localEvidence: [],
      localEvidenceIds: [],
      pageEvidenceId: pageEvidence.id,
      keywordCandidateIds: [],
      decorativeReason: decorative.reason,
      platformMappingStatus: 'unmapped',
      platformHint: platformHintForUrl(resolved),
    };

    const localEvidence = buildLocalEvidence(candidate);
    candidate.localEvidence = localEvidence;
    candidate.localEvidenceIds = localEvidence.map((item) => item.id);
    candidate.localContextLimited =
      evidenceTier({ ...candidate, localEvidence }, pageEvidence) === 'local_context_limited';

    all.push(candidate);
  }

  return { all, elementCount: scan.images.length, skipped, warnings };
}

function buildPage(
  scan: ScanResult,
  finalUrl: string,
  imageCount: number,
  skippedImageCount: number,
  hasMore: boolean,
  renderMode: AltRenderMode,
  pageEvidence: AltPageEvidence,
  notes: string[],
): AltPageContext {
  // 全頁語意分析只看主內容：header／footer 的導覽與版權文字會稀釋主題。
  const contentBlocks = scan.blocks.filter(
    (block) => block.location !== 'header' && block.location !== 'footer',
  );
  const h1 = contentBlocks.find((block) => block.tag === 'h1')?.text || '';
  const h2s = contentBlocks
    .filter((block) => block.tag === 'h2')
    .map((block) => block.text)
    .filter((text, index, list) => text && list.indexOf(text) === index)
    .slice(0, 8);
  const h3s = contentBlocks
    .filter((block) => block.tag === 'h3')
    .map((block) => block.text)
    .filter((text, index, list) => text && list.indexOf(text) === index)
    .slice(0, 8);

  const paragraphs: string[] = [];
  const paragraphSeen = new Set<string>();
  for (const block of contentBlocks) {
    if (block.tag !== 'p' && block.tag !== 'li' && block.tag !== 'figcaption') continue;
    if (block.text.length < 20) continue;
    if (paragraphSeen.has(block.text)) continue;
    paragraphSeen.add(block.text);
    paragraphs.push(block.text);
    if (paragraphs.length >= MAX_PARAGRAPHS) break;
  }

  const title = normalizeWhitespace(
    scan.title || scan.meta['og:title'] || scan.meta['twitter:title'] || h1 || '',
  );
  const description = normalizeWhitespace(
    scan.meta.description || scan.meta['og:description'] || scan.meta['twitter:description'] || '',
  );
  const lang = normalizeWhitespace(scan.lang || '');
  const canonical = resolveImageUrl(scan.canonical, finalUrl) || '';

  let host = '';
  try {
    host = new URL(finalUrl).host;
  } catch {
    host = '';
  }

  const summaryLines = [
    title ? `頁面：${title}` : '',
    h1 ? `H1：${h1}` : '',
    h2s.length > 0 ? `H2：${h2s.join(' / ')}` : '',
    description ? `描述：${description}` : '',
    paragraphs.length > 0
      ? `正文：\n${paragraphs
          .slice(0, 6)
          .map((paragraph, index) => `${index + 1}. ${paragraph}`)
          .join('\n')}`
      : '',
  ].filter(Boolean);

  const summary = truncateText(summaryLines.join('\n'), MAX_CONTEXT_CHARS);
  const wordCount = countWords([title, h1, ...h2s, ...paragraphs].join(' '));

  return {
    url: finalUrl,
    host,
    title,
    description,
    lang,
    canonical,
    ogTitle: normalizeWhitespace(scan.meta['og:title'] || ''),
    ogDescription: normalizeWhitespace(scan.meta['og:description'] || ''),
    h1,
    h2s,
    h3s,
    paragraphs,
    wordCount,
    summary,
    imageCount,
    skippedImageCount,
    backgroundImageCount: scan.backgroundImageCount,
    truncated: hasMore,
    evidence: pageEvidence,
    renderMode,
    notes,
  };
}

/**
 * 分析一頁 HTML。`finalUrl` 應為 redirect 後的最終 URL，用於解析相對路徑。
 *
 * 回傳的 `images` 是窗口（預設整頁前 120 個實例）；`imageTotal` 是整頁
 * 可處理實例總數，呼叫端可用 `imageOffset` 續抓，不會靜默截斷。
 */
export function analyzePage(
  html: string,
  finalUrl: string,
  options: AltAnalyzeOptions = {},
): AltPageAnalysis {
  const safeFinalUrl = (() => {
    try {
      const url = new URL(finalUrl);
      url.hash = '';
      return url.href;
    } catch {
      return 'https://example.invalid/';
    }
  })();

  const renderMode: AltRenderMode = options.renderMode === 'rendered' ? 'rendered' : 'static';
  const baseUrl = resolveBaseUrl(html, safeFinalUrl);
  const scan = scanDocument(html, baseUrl);

  // 先建 page evidence，圖片才能引用同一個 id。
  const draftPage = buildPage(scan, safeFinalUrl, 0, 0, false, renderMode, {
    id: '',
    version: 1,
    url: safeFinalUrl,
    title: '',
    lang: '',
    intent: '',
    audience: '',
    topics: [],
    sectionSummaries: [],
    entities: [],
    wordCount: 0,
    paragraphCount: 0,
    imageCount: 0,
    generatedAt: '',
  }, []);
  const pageEvidence = buildPageEvidence(draftPage, {
    sectionSummaries: buildSectionSummariesFromBlocks(
      scan.blocks.filter((block) => block.location !== 'header' && block.location !== 'footer'),
    ),
  });

  const built = buildImages(scan, baseUrl, safeFinalUrl, pageEvidence);
  const imageTotal = built.all.length;
  const offset = Math.max(0, Math.min(imageTotal, Math.floor(options.imageOffset ?? 0)));
  const limit = Math.max(1, Math.floor(options.imageLimit ?? 120));
  const windowImages = built.all.slice(offset, offset + limit);
  const hasMore = offset + windowImages.length < imageTotal;

  const notes = [...built.warnings];
  if (offset > 0) notes.push(`已從第 ${offset + 1} 個圖片實例開始（共 ${imageTotal} 個）。`);
  if (hasMore) {
    notes.push(`這頁還有 ${imageTotal - offset - windowImages.length} 個圖片實例未建檔，可繼續分批分析。`);
  }

  const page = buildPage(
    scan,
    safeFinalUrl,
    imageTotal,
    built.skipped,
    hasMore,
    renderMode,
    { ...pageEvidence, imageCount: imageTotal },
    notes,
  );

  return {
    page,
    images: windowImages,
    imageTotal,
    imageElements: built.elementCount,
    imageOffset: offset,
    imageLimit: limit,
    hasMore,
    renderMode,
    warnings: [...built.warnings, ...notes.filter((note) => !built.warnings.includes(note))],
    textChars: countChars(`${page.title} ${page.paragraphs.join(' ')}`),
  };
}

/** 給診斷用的輕量摘要：不建候選、不建證據。 */
export function summarizeHtml(html: string): {
  title: string;
  textChars: number;
  paragraphCount: number;
  headingCount: number;
  imageElements: number;
} {
  const scan = scanDocument(html, 'https://example.invalid/');
  const textChars = scan.blocks.reduce((sum, block) => sum + countChars(block.text), 0);
  return {
    title: scan.title,
    textChars,
    paragraphCount: scan.blocks.filter((block) => block.tag === 'p').length,
    headingCount: scan.blocks.filter((block) => HEADING_TAGS.has(block.tag)).length,
    imageElements: scan.images.length,
  };
}

export const ALT_PAGE_PARSER_LIMITS = {
  maxImages: MAX_IMAGE_INSTANCES,
  maxImageInstances: MAX_IMAGE_INSTANCES,
  maxContextChars: MAX_CONTEXT_CHARS,
  maxParagraphs: MAX_PARAGRAPHS,
  contextChars: 200,
} as const;
