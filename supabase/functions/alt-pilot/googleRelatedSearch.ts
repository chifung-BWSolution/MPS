/**
 * 真實 Google「其他人也搜尋了以下項目」與圖片搜尋（udm=2）類似主題詞。
 * HTML 在本地解析，不把網頁餵給 LLM。沒有真實通道結果時回傳空陣列。
 */

import {
  buildCommercialSuggestQueries,
  cleanCompetitorAltText,
  externalKeywordReason,
  filterCommercialSeoTerms,
  isCommercialSuggestQuery,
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

/**
 * Google Suggest 端點。香港站要用 hl=zh-HK；用 zh-TW 會混入台灣用語。
 * 英文頁即使 gl=HK，Google 仍共用全球英文語料，所以查詢本身要帶 Hong Kong（見 buildCommercialSuggestQueries）。
 */
export function googleSuggestUrl(query: string, lang: string, region: string): string {
  const hl = /^en/i.test(lang) ? 'en' : 'zh-HK';
  const gl = (region || 'HK').toUpperCase();
  return `https://suggestqueries.google.com/complete/search?client=firefox&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&q=${encodeURIComponent(query)}`;
}

async function fetchSuggestTerms(
  query: string,
  seed: string,
  lang: string,
  region: string,
  fetchFn: typeof fetch,
): Promise<string[]> {
  if (!isCommercialSuggestQuery(query)) return [];
  const endpoint = googleSuggestUrl(query, lang, region);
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

async function fetchBingSuggestTerms(query: string, seed: string, fetchFn: typeof fetch): Promise<string[]> {
  if (!isCommercialSuggestQuery(query)) return [];
  const endpoint = `https://api.bing.com/osjson.aspx?mkt=zh-HK&query=${encodeURIComponent(query)}`;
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

function decodeAttr(value: string): string {
  return value
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, digits: string) => {
      const code = Number(digits);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function hostnameOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function isStockOrSocialHost(host: string): boolean {
  return /(pinterest|pinimg|istockphoto|shutterstock|freepik|gettyimages|unsplash|pexels|dreamstime|alamy|123rf|wikipedia|wikimedia|facebook|instagram|youtube|xiaohongshu)\./i
    .test(`${host}.`);
}

/** 香港網域（.hk／.com.hk／.org.hk…）；同行頁抽樣只信這個。 */
const HK_HOST = /\.hk$/i;

/** 其他國家的 ccTLD：英文查詢的 Bing 圖片很常混入英國／澳洲／美國站，先擋掉。 */
const FOREIGN_COUNTRY_HOST =
  /\.(?:uk|au|nz|ca|ie|us|de|fr|es|it|nl|be|ch|at|se|no|dk|fi|jp|kr|cn|tw|mo|sg|my|ph|id|th|vn|in|ae|sa|br|mx|ar|za|ru|pl|pt|tr|il)$/i;

/**
 * 非 .hk 的 gTLD 只能用頁面內容判斷是否香港站：
 * 頁面有「香港／Hong Kong」或 lang/hreflang 標成 zh-HK、en-HK 才收。
 */
export function mentionsHongKong(html: string): boolean {
  const head = String(html || '').slice(0, 200_000);
  if (/香港|hong\s*kong/i.test(head)) return true;
  return /(?:lang|hreflang)\s*=\s*["'](?:zh|en)[-_]HK["']/i.test(head);
}

export interface BingSimilarImageParse {
  titles: string[];
  pageUrls: string[];
  chips: string[];
}

/**
 * 解析 Bing 香港圖片搜尋裡 `a.iusc` 的 `m` JSON（同類圖標題 t、來源頁 purl）與頂部細分 Chips。
 */
export function parseBingImagesSimilarHtml(html: string, seed: string): BingSimilarImageParse {
  const source = String(html || '');
  const titles: string[] = [];
  const pageUrls: string[] = [];
  const seenTitles = new Set<string>();
  const seenUrls = new Set<string>();
  const tagRe = /<a\b[^>]*\biusc\b[^>]*>/gi;
  let tag: RegExpExecArray | null;
  while ((tag = tagRe.exec(source))) {
    const attrs = tag[0];
    const encoded = /(?:\s|^)m\s*=\s*"([^"]*)"/i.exec(attrs)?.[1]
      || /(?:\s|^)m\s*=\s*'([^']*)'/i.exec(attrs)?.[1]
      || '';
    if (!encoded) continue;
    let payload: { t?: unknown; purl?: unknown } | null = null;
    try {
      payload = JSON.parse(decodeAttr(encoded)) as { t?: unknown; purl?: unknown };
    } catch {
      payload = null;
    }
    const title = cleanCompetitorAltText(String(payload?.t || ''));
    const titleKey = normalizeSeedKey(title);
    if (title && titleKey && !seenTitles.has(titleKey)) {
      seenTitles.add(titleKey);
      titles.push(title);
    }
    const pageUrl = String(payload?.purl || '').trim();
    if (/^https?:\/\//i.test(pageUrl) && !seenUrls.has(pageUrl)) {
      seenUrls.add(pageUrl);
      pageUrls.push(pageUrl);
    }
    if (titles.length >= 8 && pageUrls.length >= 8) break;
  }

  const chipRaw: string[] = [];
  const titleRe = /class="[^"]*suggestion-title[^"]*"[^>]*>([^<]+)/gi;
  let chip: RegExpExecArray | null;
  while ((chip = titleRe.exec(source))) chipRaw.push(decodeHtml(chip[1] || ''));
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((chip = anchorRe.exec(source))) {
    const attrs = chip[1] || '';
    if (!/suggestion|images\/search|\/images\//i.test(attrs)) continue;
    const aria = /aria-label="([^"]+)"/i.exec(attrs);
    chipRaw.push(decodeHtml(aria?.[1] || chip[2] || ''));
  }

  return {
    titles: titles.slice(0, 8),
    pageUrls: pageUrls.slice(0, 8),
    chips: uniqueTerms(seed, chipRaw, 8),
  };
}

async function readLimitedText(response: Response, limit: number): Promise<string> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    return text.slice(0, limit);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let output = '';
  while (received < limit) {
    const step = await reader.read();
    if (step.done) break;
    received += step.value.byteLength;
    output += decoder.decode(step.value, { stream: true });
  }
  try {
    await reader.cancel();
  } catch {
    // 已取夠前段就停止，取消失敗不影響解析。
  }
  return output.slice(0, limit);
}

function altsFromHtml(html: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const tags = String(html || '').match(/<img\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const match = /\balt\s*=\s*"([^"]*)"/i.exec(tag) || /\balt\s*=\s*'([^']*)'/i.exec(tag);
    if (!match) continue;
    const alt = cleanCompetitorAltText(decodeAttr(match[1] || ''));
    const key = normalizeSeedKey(alt);
    if (!alt || !key || seen.has(key)) continue;
    seen.add(key);
    found.push(alt);
    if (found.length >= 8) break;
  }
  return found;
}

/**
 * 對前 2–3 個非自身、非圖庫的同行公開頁做輕量抓取，抽出 8–80 字的真實 img alt。
 */
export async function sampleCompetitorPageAlts(
  urls: readonly string[],
  selfHost: string,
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<string[]> {
  const self = hostnameOf(selfHost.includes('://') ? selfHost : `https://${selfHost}`);
  const targets: string[] = [];
  const seenUrls = new Set<string>();
  for (const raw of urls) {
    const url = String(raw || '').trim();
    const host = hostnameOf(url);
    if (!host || host === self || isStockOrSocialHost(host) || seenUrls.has(url)) continue;
    seenUrls.add(url);
    targets.push(url);
    if (targets.length >= 3) break;
  }

  const collected: string[] = [];
  const seen = new Set<string>();
  for (const url of targets) {
    const host = hostnameOf(url);
    if (!HK_HOST.test(host) && FOREIGN_COUNTRY_HOST.test(host)) continue;
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(3_500),
        headers: {
          Accept: 'text/html',
          'Accept-Language': 'zh-HK,zh;q=0.9',
          'User-Agent': 'Mozilla/5.0 (compatible; MPSAltPilot/1.0; +https://mps.local/alt-pilot)',
        },
      });
      if (!response.ok) continue;
      const html = await readLimitedText(response, 180_000);
      if (!HK_HOST.test(host) && !mentionsHongKong(html)) continue;
      for (const alt of altsFromHtml(html)) {
        const key = normalizeSeedKey(alt);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        collected.push(alt);
        if (collected.length >= 8) return collected;
      }
    } catch {
      // 單一同行頁失敗不影響其他頁與主流程。
    }
  }
  return collected;
}

/**
 * Bing 圖片搜尋（香港）。mkt 只影響介面語言，真正把結果鎖在香港的是 cc=HK；
 * 少了他，英文查詢（例如 timber slat wall）會直接回英國／澳洲站。
 */
export function bingImagesSearchUrl(seed: string): string {
  return `https://www.bing.com/images/search?q=${encodeURIComponent(seed)}&mkt=zh-HK&setlang=zh-hant&cc=HK&form=HDRSC2`;
}

async function fetchBingImagesHtml(
  seed: string,
  fetchFn: typeof fetch,
): Promise<{ html: string; status: number | null; note: string }> {
  const endpoint = bingImagesSearchUrl(seed);
  try {
    const response = await fetchFn(endpoint, {
      method: 'GET',
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      headers: {
        Accept: 'text/html',
        'Accept-Language': 'zh-HK,zh;q=0.9',
        'User-Agent': 'Mozilla/5.0 (compatible; MPSAltPilot/1.0; +https://mps.local/alt-pilot)',
      },
    });
    if (!response.ok) return { html: '', status: response.status, note: `http_${response.status}` };
    const html = await readLimitedText(response, 400_000);
    return { html, status: response.status, note: html ? 'ok' : 'empty' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { html: '', status: null, note: message.slice(0, 80) };
  }
}

/**
 * 多通道採集。Bing 同類圖 ALT → 同行頁抽樣 → Serper／Browserless 容錯 → 商業 Suggest 矩陣。
 * xAI web_search 由呼叫端在整批種子仍不足 4 條時合併成一次請求。
 * 通道失敗時放棄該通道，不把模型腦補詞補進去。寫出前一律過商業意圖過濾。
 */
export interface RelatedKeywordChannelNote {
  name: string;
  status: number | null;
  count: number;
  note: string;
}

export interface CommercialImageIntel {
  terms: RealRelatedKeyword[];
  competitorAlts: string[];
  channels: RelatedKeywordChannelNote[];
}

function rememberTerms(
  bucket: Array<{ term: string; source: ExternalKeywordSource }>,
  seen: Set<string>,
  terms: readonly string[],
  source: ExternalKeywordSource,
): number {
  let added = 0;
  for (const term of terms) {
    const key = normalizeSeedKey(term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    bucket.push({ term, source });
    added += 1;
    if (bucket.length >= 24) break;
  }
  return added;
}

export async function collectRealGoogleRelatedKeywords(input: {
  seed: string;
  lang?: string;
  region?: string;
  fetchFn?: typeof fetch;
  page?: { title?: string; h1?: string; h2s?: string[]; summary?: string; url?: string };
  selfHost?: string;
  /** 為 true 時不在這個種子裡呼叫 xAI，改由批次編排合併查詢。 */
  deferWebSearch?: boolean;
}): Promise<CommercialImageIntel> {
  const seed = normalizeWhitespace(input.seed);
  const channels: RelatedKeywordChannelNote[] = [];
  if (!seed || normalizeSeedKey(seed) === 'seed') {
    return { terms: [], competitorAlts: [], channels };
  }
  const lang = input.lang || 'zh-HK';
  const region = (input.region || 'HK').toUpperCase();
  const fetchFn = input.fetchFn || globalThis.fetch;
  const tagged: Array<{ term: string; source: ExternalKeywordSource }> = [];
  const seen = new Set<string>();

  const bing = await fetchBingImagesHtml(seed, fetchFn);
  const similar = parseBingImagesSimilarHtml(bing.html, seed);
  const chipCount = rememberTerms(tagged, seen, similar.chips, 'bing_images');
  const sampled = similar.pageUrls.length > 0
    ? await sampleCompetitorPageAlts(similar.pageUrls, input.selfHost || input.page?.url || '', fetchFn)
    : [];
  const competitorAlts: string[] = [];
  const seenAlts = new Set<string>();
  for (const alt of [...similar.titles, ...sampled]) {
    const clean = cleanCompetitorAltText(alt);
    const key = normalizeSeedKey(clean);
    if (!clean || !key || seenAlts.has(key)) continue;
    seenAlts.add(key);
    competitorAlts.push(clean);
    if (competitorAlts.length >= 8) break;
  }
  channels.push({
    name: 'bing_images',
    status: bing.status,
    count: chipCount + competitorAlts.length,
    note: bing.note,
  });

  if (envValue('SERPER_API_KEY')) {
    const before = tagged.length;
    const serper = await fetchSerperTerms(seed, lang, region, fetchFn);
    rememberTerms(tagged, seen, serper.pasf, 'google_pasf');
    rememberTerms(tagged, seen, serper.images, 'google_images');
    channels.push({
      name: 'serper',
      status: 200,
      count: tagged.length - before,
      note: tagged.length > before ? 'ok' : 'empty',
    });
  }

  if (envValue('BROWSERLESS_TOKEN')) {
    const query = encodeURIComponent(seed);
    const serpUrl = `https://www.google.com.hk/search?q=${query}&hl=zh-HK&gl=hk&gbv=1&pws=0&nfpr=1`;
    const imageUrl = `https://www.google.com.hk/search?tbm=isch&q=${query}&hl=zh-HK&gl=hk&gbv=1`;
    const bingUrl = bingImagesSearchUrl(seed);
    const [serp, images, bingFallback] = await Promise.all([
      fetchBrowserlessHtml(serpUrl, fetchFn, 'short'),
      fetchBrowserlessHtml(imageUrl, fetchFn, 'short'),
      similar.titles.length + similar.chips.length === 0
        ? fetchBrowserlessHtml(bingUrl, fetchFn, 'short')
        : Promise.resolve({ html: '', status: null, note: 'skipped' }),
    ]);
    const pasf = parseGoogleSerpRelatedHtml(serp.html, seed);
    const imageTerms = parseGoogleImagesRelatedHtml(images.html, seed);
    const before = tagged.length;
    rememberTerms(tagged, seen, pasf, 'google_pasf');
    rememberTerms(tagged, seen, imageTerms, 'google_images');
    if (bingFallback.html) {
      const fallback = parseBingImagesSimilarHtml(bingFallback.html, seed);
      rememberTerms(tagged, seen, fallback.chips, 'bing_images');
      for (const alt of fallback.titles) {
        const clean = cleanCompetitorAltText(alt);
        const key = normalizeSeedKey(clean);
        if (!clean || !key || seenAlts.has(key)) continue;
        seenAlts.add(key);
        competitorAlts.push(clean);
      }
    }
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
    if (tagged.length === before && serp.html) {
      channels.push({
        name: 'browserless_parse',
        status: serp.status,
        count: 0,
        note: /其他人也搜尋了以下項目|People also search for|相關搜尋/i.test(serp.html) ? 'heading_present' : 'heading_missing',
      });
    }
  }

  const queries = buildCommercialSuggestQueries(seed, input.page);
  const [googleSuggests, bingSuggests] = await Promise.all([
    Promise.all(queries.map((query) => fetchSuggestTerms(query, seed, lang, region, fetchFn))),
    Promise.all(queries.map((query) => fetchBingSuggestTerms(query, seed, fetchFn))),
  ]);
  const beforeSuggest = tagged.length;
  rememberTerms(tagged, seen, googleSuggests.flat(), 'google_suggest');
  const googleAdded = tagged.length - beforeSuggest;
  rememberTerms(tagged, seen, bingSuggests.flat(), 'bing_suggest');
  channels.push({
    name: 'google_suggest',
    status: 200,
    count: googleAdded,
    note: googleAdded > 0 ? 'ok' : 'empty',
  });
  channels.push({
    name: 'bing_suggest',
    status: 200,
    count: tagged.length - beforeSuggest - googleAdded,
    note: tagged.length > beforeSuggest + googleAdded ? 'ok' : 'empty',
  });

  if (!input.deferWebSearch && tagged.length + competitorAlts.length < 4 && envValue('XAI_API_KEY')) {
    const web = await searchViaXaiResponsesWebSearch(seed);
    const clean = uniqueTerms(seed, web.terms);
    const added = rememberTerms(tagged, seen, clean, 'xai_web_search');
    channels.push({ name: 'xai_web_search', status: web.status, count: added, note: web.note });
  }

  const ranked = filterCommercialSeoTerms(tagged.map((item) => item.term), 8);
  const terms: RealRelatedKeyword[] = ranked.map((term) => {
    const tag = tagged.find((item) => normalizeSeedKey(item.term) === normalizeSeedKey(term));
    const source = tag?.source || 'google_suggest';
    return { term, source, reason: externalKeywordReason(source, seed) };
  });
  return { terms, competitorAlts: competitorAlts.slice(0, 8), channels };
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
