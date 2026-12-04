/**
 * ALT Pilot · 文字工具（瀏覽器、Node、Deno 共用）
 *
 * 這個檔案刻意不依賴任何 DOM / React / 平台 API，讓 Edge Function
 * 可以直接以相對路徑 import，單元測試也能用 `node` 跑。
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  bull: '•',
  cent: '¢',
  copy: '©',
  deg: '°',
  divide: '÷',
  euro: '€',
  gt: '>',
  hellip: '…',
  laquo: '«',
  ldquo: '“',
  lsquo: '‘',
  lt: '<',
  mdash: '—',
  middot: '·',
  nbsp: ' ',
  ndash: '–',
  para: '¶',
  permil: '‰',
  plusmn: '±',
  pound: '£',
  quot: '"',
  raquo: '»',
  rdquo: '”',
  reg: '®',
  rsquo: '’',
  sect: '§',
  times: '×',
  trade: '™',
  yen: '¥',
};

/** 解碼 HTML entity；不完整或無法解析時保留原文。 */
export function decodeHtmlEntities(input: string): string {
  const source = String(input ?? '');
  if (!source || source.indexOf('&') === -1) return source;

  return source.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body.startsWith('#')) {
      const isHex = body[1]?.toLowerCase() === 'x';
      const numeric = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 0x10ffff) return match;
      try {
        return String.fromCodePoint(numeric);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

export function normalizeWhitespace(input: string): string {
  return decodeHtmlEntities(String(input ?? '')).replace(/\s+/g, ' ').trim();
}

export function countChars(input: string): number {
  return Array.from(String(input ?? '')).length;
}

export function truncateText(input: string, maxChars: number, suffix = '…'): string {
  const text = String(input ?? '');
  const limit = Math.max(0, maxChars);
  if (limit <= 0) return '';
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  if (limit <= suffix.length) return chars.slice(0, limit).join('');
  return `${chars.slice(0, limit - Array.from(suffix).length).join('')}${suffix}`;
}

const WORD_CHAR = /[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF'’-]/;
const IS_CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

function isWordChar(char: string | undefined): boolean {
  return Boolean(char) && WORD_CHAR.test(String(char));
}

function isBoundary(char: string | undefined): boolean {
  if (!char) return true;
  if (IS_CJK.test(char)) return true;
  return !isWordChar(char);
}

export interface AltContextSlice {
  text: string;
  chars: number;
}

/**
 * 取「前文」尾段：最多 maxChars 個 Unicode 字元，且不從半個英文單詞開始。
 * 中文沒有空格，逐字邊界即可。回傳實際長度讓 UI／DB 保存。
 */
export function sliceContextBefore(input: string, maxChars: number): AltContextSlice {
  const text = normalizeWhitespace(input);
  const chars = Array.from(text);
  if (chars.length <= maxChars) return { text, chars: chars.length };
  const start = chars.length - Math.max(0, maxChars);
  if (start <= 0) return { text, chars: chars.length };
  let cut = start;
  // 起點落在英文單詞中間時，往後推到詞邊界；最多推 24 個字元，避免整段被丟掉。
  let guard = 0;
  while (cut < chars.length && !isBoundary(chars[cut - 1]) && guard < 24) {
    cut += 1;
    guard += 1;
  }
  const slice = chars.slice(cut).join('').trimStart();
  return { text: slice, chars: Array.from(slice).length };
}

/**
 * 取「後文」前段：最多 maxChars 個 Unicode 字元，且不切在半個英文單詞中間。
 */
export function sliceContextAfter(input: string, maxChars: number): AltContextSlice {
  const text = normalizeWhitespace(input);
  const chars = Array.from(text);
  if (chars.length <= maxChars) return { text, chars: chars.length };
  let end = Math.max(0, maxChars);
  let guard = 0;
  while (end > 0 && end < chars.length && isWordChar(chars[end - 1]) && isWordChar(chars[end]) && guard < 24) {
    end -= 1;
    guard += 1;
  }
  const slice = chars.slice(0, end).join('').trimEnd();
  return { text: slice, chars: Array.from(slice).length };
}

/** 中文字逐字計、英文以詞計；用來顯示頁面字數，不用於精確語言統計。 */
export function countWords(input: string): number {
  const text = String(input ?? '');
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (text.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latin;
}

/** 比較用：去掉大小寫、空白、標點與符號，避免「，」造成誤判重複。 */
export function normalizeForCompare(input: string): string {
  return String(input ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function cjkRatio(input: string): number {
  const chars = Array.from(String(input ?? '')).filter((char) => /[A-Za-z0-9\u3400-\u9fff]/.test(char));
  if (chars.length === 0) return 0;
  const cjk = chars.filter((char) => /[\u3400-\u9fff]/.test(char)).length;
  return cjk / chars.length;
}

export function containsCjk(input: string): boolean {
  return /[\u3400-\u9fff]/.test(String(input ?? ''));
}

export function escapeRegExp(input: string): string {
  return String(input ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 去掉 HTML 標籤並解碼 entity，用於模型回傳或匯出前的清理。 */
export function stripHtmlTags(input: string): string {
  return normalizeWhitespace(String(input ?? '').replace(/<[^>]*>/g, ' '));
}
