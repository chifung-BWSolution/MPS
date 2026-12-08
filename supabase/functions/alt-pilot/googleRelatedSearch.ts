/**
 * 真實 Google「其他人也搜尋了以下項目」與圖片搜尋（udm=2）類似主題詞。
 * HTML 在本地解析，不把網頁餵給 LLM。沒有真實通道結果時回傳空陣列。
 */

import {
  externalKeywordReason,
  isShortSearchSeed,
  normalizeSeedKey,
  type ExternalKeywordSource,
} from '../../../src/lib/altPrompt.ts';
import { normalizeWhitespace, truncateText } from '../../../src/lib/altText.ts';
import { searchViaXaiResponsesWebSearch } from './providers.ts';

export interface RealRelatedKeyword {
  term: string;
  source: ExternalKeywordSource;
  reason: string;
}

const SEARCH_TIMEOUT_MS = 8_000;
const BROWSERLESS_HOST = 'https://production-sfo.browserless.io/content';
const NAV_TERMS = new Set([
  '圖片',
  '新聞',
  '影片',
  '短片',
  '地圖',
  '購物',
  '航班',
  '書籍',
  '財經',
  '全部',
  '搜尋',
  '網頁',
  '工具',
  '設定',
  '登入',
  '相關搜尋',
  '其他人也搜尋了以下項目',
  '跳至主內容',
  '無障礙功能說明',
  '無障礙功能',
  'ai 模式',
  'images',
  'news',
  'videos',
  'maps',
  'shopping',
  'flights',
  'books',
  'all',
  'web',
  'search',
]);

function envValue(name: string): string {
  const deno = (globalThis as { Deno?: { env?: { get(key: string): string | undefined } } }).Deno;
  return (deno?.env?.get(name) || '').trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, digits: string) => {
      const code = Number(digits);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function queryFromHref(attrs: string): string {
  const match = /[?&](?:q|query)=([^&"#]+)/i.exec(attrs);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1].replace(/\+/g, ' ')).trim();
  } catch {
    return match[1].replace(/\+/g, ' ').trim();
  }
}

function anchorsIn(html: string): Array<{ text: string; query: string; attrs: string }> {
  const found: Array<{ text: string; query: string; attrs: string }> = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    found.push({
      attrs: match[1] || '',
      text: decodeHtml(match[2] || ''),
      query: queryFromHref(match[1] || ''),
    });
  }
  return found;
}

export function looksLikeGoogleBlock(html: string, status = 200): boolean {
  if (status === 429 || status === 503) return true;
  return /unusual traffic|recaptcha|our systems have detected|\/sorry\/index|detected unusual traffic/i.test(
    html.slice(0, 8_000),
  );
}

function acceptTerm(seed: string, raw: string): string {
  const term = truncateText(normalizeWhitespace(raw), 36);
  const key = normalizeSeedKey(term);
  if (!key || key === normalizeSeedKey(seed) || key === 'seed') return '';
  if (Array.from(term).length < 2 || Array.from(term).length > 32) return '';
  if (NAV_TERMS.has(term.toLowerCase())) return '';
  if (/^https?:\/\//i.test(term)) return '';
  return term;
}

function uniqueTerms(seed: string, rawTerms: readonly string[], limit = 8): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of rawTerms) {
    const term = acceptTerm(seed, raw);
    const key = normalizeSeedKey(term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    clean.push(term);
    if (clean.length >= limit) break;
  }
  return clean;
}

/** 只收「另一個搜尋詞」的 /search?q= 連結，丟掉同一詞的分頁標籤與頁首導覽。 */
function harvestSearchLinks(html: string, seed: string, limit = 8): string[] {
  const raw: string[] = [];
  for (const anchor of anchorsIn(html)) {
    if (!/\/search/i.test(anchor.attrs)) continue;
    const query = acceptTerm(seed, anchor.query);
    if (query) raw.push(query);
  }
  return uniqueTerms(seed, raw, limit);
}

function sectionAfter(html: string, heading: RegExp): string {
  const match = heading.exec(html);
  if (!match) return '';
  return html.slice(match.index + match[0].length, match.index + match[0].length + 9_000);
}

/**
 * 解析 Google 香港搜尋頁的「其他人也搜尋了以下項目 / 相關搜尋 / People also search for」。
 */
export function parseGoogleSerpRelatedHtml(html: string, seed: string): string[] {
  const source = String(html || '');
  if (!source || looksLikeGoogleBlock(source)) return [];
  const headed = sectionAfter(
    source,
    /其他人也搜尋了以下項目|其他人也在搜尋|相關搜尋|People also search for|People also searched for|Related searches/i,
  );
  const fromHeading = headed ? harvestSearchLinks(headed, seed) : [];
  if (fromHeading.length > 0) return fromHeading;
  return harvestSearchLinks(source, seed);
}

/**
 * 解析 Google 圖片搜尋（udm=2）頂部類似圖片細分標籤與同類主題短詞。
 */
export function parseGoogleImagesRelatedHtml(html: string, seed: string): string[] {
  const source = String(html || '');
  if (!source || looksLikeGoogleBlock(source)) return [];
  const headed = sectionAfter(source, /類似圖片|相關圖片|related images/i);
  const fromHeading = headed ? harvestSearchLinks(headed, seed) : [];
  if (fromHeading.length > 0) return fromHeading;
  const chips = anchorsIn(source).filter((anchor) => /udm=2|nzmxze|t3fojb|r1qtmb/i.test(anchor.attrs));
  const fromChips = harvestSearchLinks(chips.map((anchor) => `<a ${anchor.attrs}>${anchor.text}</a>`).join(''), seed);
  if (fromChips.length > 0) return fromChips;
  return harvestSearchLinks(source, seed);
}

async function fetchBrowserlessHtml(
  pageUrl: string,
  fetchFn: typeof fetch,
  wait: 'short' | 'long' = 'short',
): Promise<{ html: string; status: number | null; note: string }> {
  const token = envValue('BROWSERLESS_TOKEN');
  if (!token) return { html: '', status: null, note: 'unset' };
  const endpoint = new URL(BROWSERLESS_HOST);
  endpoint.searchParams.set('token', token);
  const goto = wait === 'long'
    ? { waitUntil: 'networkidle2', timeout: 15_000 }
    : { waitUntil: 'domcontentloaded', timeout: 8_000 };
  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(wait === 'long' ? 18_000 : 10_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: pageUrl,
        gotoOptions: goto,
        waitForTimeout: wait === 'long' ? 1200 : 300,
      }),
    });
    const html = await response.text();
    if (!response.ok) return { html: '', status: response.status, note: `http_${response.status}` };
    if (looksLikeGoogleBlock(html, response.status)) {
      return { html: '', status: response.status, note: 'captcha' };
    }
    return { html, status: response.status, note: 'ok' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { html: '', status: null, note: message.slice(0, 80) };
  }
}

async function fetchSerperTerms(
  seed: string,
  lang: string,
  region: string,
  fetchFn: typeof fetch,
): Promise<{ pasf: string[]; images: string[] }> {
  const apiKey = envValue('SERPER_API_KEY');
  if (!apiKey) return { pasf: [], images: [] };
  const hl = /^en/i.test(lang) ? 'en' : 'zh-tw';
  const gl = (region || 'hk').toLowerCase();
  const post = async (path: string) => {
    const response = await fetchFn(`https://google.serper.dev/${path}`, {
      method: 'POST',
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: seed, gl, hl, num: 8 }),
    });
    if (!response.ok) return null;
    return await response.json().catch(() => null);
  };
  try {
    const [search, images] = await Promise.all([post('search'), post('images')]);
    const searchPayload = search as {
      relatedSearches?: Array<{ query?: string }>;
      peopleAlsoAsk?: Array<{ question?: string }>;
    } | null;
    const imagePayload = images as { images?: Array<{ title?: string }> } | null;
    return {
      pasf: uniqueTerms(seed, [
        ...(searchPayload?.relatedSearches || []).map((item) => String(item.query || '')),
        ...(searchPayload?.peopleAlsoAsk || []).map((item) => String(item.question || '').replace(/[?？]+$/, '')),
      ]),
      images: uniqueTerms(seed, (imagePayload?.images || []).map((item) => String(item.title || ''))),
    };
  } catch {
    return { pasf: [], images: [] };
  }
}

async function fetchSuggestTerms(seed: string, lang: string, region: string, fetchFn: typeof fetch): Promise<string[]> {
  if (!isShortSearchSeed(seed)) return [];
  const hl = /^en/i.test(lang) ? 'en' : 'zh-TW';
  const gl = (region || 'HK').toUpperCase();
  const endpoint = `https://suggestqueries.google.com/complete/search?client=firefox&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&q=${encodeURIComponent(seed)}`;
  try {
    const response = await fetchFn(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const payload = await response.json().catch(() => null) as unknown;
    if (!Array.isArray(payload) || !Array.isArray(payload[1])) return [];
    return uniqueTerms(seed, (payload[1] as unknown[]).map((item) => String(item || '')));
  } catch {
    return [];
  }
}

function pushTerms(
  bucket: RealRelatedKeyword[],
  seen: Set<string>,
  seed: string,
  terms: readonly string[],
  source: ExternalKeywordSource,
): void {
  for (const term of terms) {
    const key = normalizeSeedKey(term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    bucket.push({ term, source, reason: externalKeywordReason(source, seed) });
    if (bucket.length >= 8) return;
  }
}

/**
 * 多通道採集。Serper → Browserless SERP + 圖片搜尋 → 詞數不足才用 xAI web_search → 短詞 Suggest 補充。
 * 通道失敗或遇到驗證碼時放棄該通道，不把模型腦補詞補進去。
 */
export interface RelatedKeywordChannelNote {
  name: string;
  status: number | null;
  count: number;
  note: string;
}

export async function collectRealGoogleRelatedKeywords(input: {
  seed: string;
  lang?: string;
  region?: string;
  fetchFn?: typeof fetch;
}): Promise<{ terms: RealRelatedKeyword[]; channels: RelatedKeywordChannelNote[] }> {
  const seed = normalizeWhitespace(input.seed);
  const channels: RelatedKeywordChannelNote[] = [];
  if (!seed || normalizeSeedKey(seed) === 'seed') {
    return { terms: [], channels };
  }
  const lang = input.lang || 'zh-HK';
  const region = (input.region || 'HK').toUpperCase();
  const fetchFn = input.fetchFn || globalThis.fetch;
  const found: RealRelatedKeyword[] = [];
  const seen = new Set<string>();

  const beforeSerper = found.length;
  const serper = await fetchSerperTerms(seed, lang, region, fetchFn);
  pushTerms(found, seen, seed, serper.pasf, 'google_pasf');
  pushTerms(found, seen, seed, serper.images, 'google_images');
  if (envValue('SERPER_API_KEY')) {
    channels.push({
      name: 'serper',
      status: 200,
      count: found.length - beforeSerper,
      note: found.length > beforeSerper ? 'ok' : 'empty',
    });
  }

  if (envValue('BROWSERLESS_TOKEN')) {
    const query = encodeURIComponent(seed);
    const serpUrl = `https://www.google.com.hk/search?q=${query}&hl=zh-HK&gl=hk&gbv=1&pws=0&nfpr=1`;
    const imageUrl = `https://www.google.com.hk/search?tbm=isch&q=${query}&hl=zh-HK&gl=hk&gbv=1`;
    const [serp, images] = await Promise.all([
      fetchBrowserlessHtml(serpUrl, fetchFn, 'short'),
      fetchBrowserlessHtml(imageUrl, fetchFn, 'short'),
    ]);
    const pasf = parseGoogleSerpRelatedHtml(serp.html, seed);
    const imageTerms = parseGoogleImagesRelatedHtml(images.html, seed);
    const before = found.length;
    pushTerms(found, seen, seed, pasf, 'google_pasf');
    pushTerms(found, seen, seed, imageTerms, 'google_images');
    channels.push({
      name: 'browserless_serp',
      status: serp.status,
      count: pasf.length,
      note: serp.note,
    });
    channels.push({
      name: 'browserless_images',
      status: images.status,
      count: imageTerms.length,
      note: images.note,
    });
    if (found.length === before && serp.html) {
      channels.push({
        name: 'browserless_parse',
        status: serp.status,
        count: 0,
        note: /其他人也搜尋了以下項目|People also search for|相關搜尋/i.test(serp.html) ? 'heading_present' : 'heading_missing',
      });
    }
  }

  if (found.length < 3 && envValue('XAI_API_KEY')) {
    const web = await searchViaXaiResponsesWebSearch(seed);
    const clean = uniqueTerms(seed, web.terms);
    pushTerms(found, seen, seed, clean, 'xai_web_search');
    channels.push({ name: 'xai_web_search', status: web.status, count: clean.length, note: web.note });
  }

  if (found.length < 8) {
    const before = found.length;
    const suggest = await fetchSuggestTerms(seed, lang, region, fetchFn);
    pushTerms(found, seen, seed, suggest, 'google_suggest');
    channels.push({
      name: 'google_suggest',
      status: 200,
      count: found.length - before,
      note: suggest.length > 0 ? 'ok' : 'empty',
    });
  }

  return { terms: found.slice(0, 8), channels };
}

export async function fetchRealGoogleRelatedKeywords(input: {
  seed: string;
  lang?: string;
  region?: string;
  fetchFn?: typeof fetch;
}): Promise<RealRelatedKeyword[]> {
  const report = await collectRealGoogleRelatedKeywords(input);
  return report.terms;
}
