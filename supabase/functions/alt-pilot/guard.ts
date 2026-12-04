/**
 * ALT Pilot · Edge Function 抓取守門員（v2）
 *
 * 三層防護：
 *   1. 頁面只允許已登記網域（alt_site_targets.allowed_hosts / webandsystem_list / ALT_ALLOWED_HOSTS）
 *   2. 每一跳 redirect 都重做 allowlist、DNS 私人 IP 與公開網路檢查
 *   3. HTML 以串流累計位元組，超限立刻中止，不先把整頁讀進記憶體
 *
 * 錯誤一律帶分類代碼（PRD §3.1）：REDIRECT_HOST_NOT_ALLOWED、HTML_TOO_LARGE、
 * JS_RENDER_REQUIRED、UPSTREAM_HTTP_ERROR、DNS_OR_TLS_ERROR …，
 * 讓站點診斷可以分開顯示，而不是統稱「連線失敗」。
 */

import { hostMatches, normalizeHost } from '../../../src/lib/altUrl.ts';
import { classifyHttpStatus, classifyNetworkError } from '../../../src/lib/altDiagnostics.ts';
import type { AltFetchErrorCode } from '../../../src/lib/altTypes.ts';

export class AltFetchError extends Error {
  readonly code: AltFetchErrorCode;
  readonly status: number;
  /** 已完成的轉址鏈，讓上層可以顯示「卡在哪一跳」。 */
  readonly hops: FetchHop[];

  constructor(code: AltFetchErrorCode, message: string, status = 502, hops: FetchHop[] = []) {
    super(message);
    this.name = 'AltFetchError';
    this.code = code;
    this.status = status;
    this.hops = hops;
  }
}

const USER_AGENT = 'MPS-AltPilot/2.0';
/** HTML 硬上限：預設 8MB（v1 的 2MB 讓 4MB 的站直接被判失敗）。 */
export const ALT_HTML_BYTE_LIMIT = 8 * 1024 * 1024;
export const ALT_HTML_BYTE_LIMIT_MIN = 512 * 1024;
export const ALT_HTML_BYTE_LIMIT_MAX = 16 * 1024 * 1024;
const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
/** 允許的正常轉址（http→https、www、尾斜線）；每一跳仍然驗證。 */
export const MAX_REDIRECTS = 5;

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
};

export interface FetchHop {
  url: string;
  status: number | null;
  location: string | null;
  allowed: boolean;
  error_code: AltFetchErrorCode | '';
  elapsed_ms: number;
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.get('Authorization') ?? '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

export function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [a, b] = [Number(match[1]), Number(match[2])];
  if ([a, b].some((part) => part > 255)) return true;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateIpv6(host: string): boolean {
  const value = host.toLowerCase();
  return (
    value === '::' ||
    value === '::1' ||
    value.startsWith('fc') ||
    value.startsWith('fd') ||
    value.startsWith('fe80') ||
    value.startsWith('::ffff:')
  );
}

export function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || (host.includes(':') && /^[0-9a-f:]+$/i.test(host));
}

/** 同步檢查；不碰 DNS，適合圖片這種大量且低風險的請求。 */
export function assertPublicHost(host: string): void {
  const value = normalizeHost(host);
  if (!value) throw new AltFetchError('INVALID_HOST', '缺少有效網域', 400);
  if (value === 'localhost' || value.endsWith('.localhost')) {
    throw new AltFetchError('HOST_NOT_ALLOWED', '不可抓取 localhost', 400);
  }
  if (isPrivateIpv4(value) || isPrivateIpv6(value)) {
    throw new AltFetchError('HOST_NOT_ALLOWED', '不可抓取內網或保留 IP', 400);
  }
  if (!value.includes('.') && !isIpLiteral(value)) {
    throw new AltFetchError('HOST_NOT_ALLOWED', '不可抓取單一標籤主機', 400);
  }
}

/** 頁面請求額外做 DNS 解析，降低 DNS rebinding 風險；解析失敗不阻擋。 */
export async function assertPublicHostDeep(host: string): Promise<void> {
  assertPublicHost(host);
  const value = normalizeHost(host);
  if (isIpLiteral(value)) return;

  try {
    const resolver = (Deno as unknown as { resolveDns?: (name: string, type: string) => Promise<string[]> })
      .resolveDns;
    if (!resolver) return;
    const addresses = await resolver(value, 'A');
    for (const address of addresses) {
      if (isPrivateIpv4(address)) {
        throw new AltFetchError('HOST_NOT_ALLOWED', '網域解析到內網 IP', 400);
      }
    }
  } catch (error) {
    if (error instanceof AltFetchError) throw error;
    // DNS 失敗讓 fetch 自然報錯；不因 resolver 差異誤擋正常網站。
  }
}

export function assertAllowedPageHost(host: string, allowedHosts: string[]): void {
  if (allowedHosts.length === 0) {
    throw new AltFetchError('HOST_NOT_ALLOWED', '沒有可用的網域白名單', 403);
  }
  const value = normalizeHost(host);
  const allowed = allowedHosts.some((candidate) => hostMatches(value, candidate));
  if (!allowed) {
    throw new AltFetchError(
      'HOST_NOT_ALLOWED',
      `此網域未登記：${value}。請先在「站點連線」加入 allowed hosts，或設定 ALT_ALLOWED_HOSTS。`,
      403,
    );
  }
}

function redirectHostError(host: string, hops: FetchHop[]): AltFetchError {
  return new AltFetchError(
    'REDIRECT_HOST_NOT_ALLOWED',
    `轉址後的網域未在白名單：${normalizeHost(host)}。請確認這是同一品牌的新網域後再加入 allowed hosts。`,
    403,
    hops,
  );
}

function responseError(status: number, hops: FetchHop[] = []): AltFetchError {
  const code = classifyHttpStatus(status);
  const messages: Record<string, string> = {
    UPSTREAM_FORBIDDEN: `目標網站拒絕存取（HTTP ${status}）`,
    UPSTREAM_NOT_FOUND: `找不到頁面（HTTP ${status}）`,
    UPSTREAM_RATE_LIMITED: `目標網站限流（HTTP ${status}）`,
    UPSTREAM_UNAVAILABLE: `目標網站上游錯誤（HTTP ${status}）`,
    UPSTREAM_HTTP_ERROR: `目標網站回應 HTTP ${status}`,
  };
  return new AltFetchError(code, messages[code] || `目標網站回應 HTTP ${status}`, 502, hops);
}

function networkError(prefix: string, error: unknown, hops: FetchHop[]): AltFetchError {
  const message = error instanceof Error ? error.message : String(error);
  const code = classifyNetworkError(message);
  const label =
    code === 'TIMEOUT'
      ? '連線逾時'
      : code === 'DNS_OR_TLS_ERROR'
        ? 'DNS 或 TLS 連線失敗'
        : '無法連線目標網站';
  return new AltFetchError(code, `${prefix}：${label}（${message}）`, 502, hops);
}

export function decodeHtml(buffer: Uint8Array, contentType: string): string {
  const charsetMatch = contentType.match(/charset=([^\s;]+)/i);
  const charset = charsetMatch?.[1]?.trim().toLowerCase() || 'utf-8';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder('utf-8').decode(buffer);
  }
}

/**
 * 串流讀取並在超過上限時立刻中止。不做 arrayBuffer() 全讀，
 * 避免 4MB／數十 MB 頁面先把記憶體吃滿才被拒絕。
 */
export async function readBodyLimited(
  response: Response,
  limitBytes: number,
  onExceed: () => AltFetchError,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > limitBytes) throw onExceed();
    return buffer;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > limitBytes) {
      try {
        await reader.cancel();
      } catch {
        // cancel 失敗不影響錯誤回報
      }
      throw onExceed();
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export function resolveHtmlByteLimit(raw: string | undefined | null): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return ALT_HTML_BYTE_LIMIT;
  return Math.min(ALT_HTML_BYTE_LIMIT_MAX, Math.max(ALT_HTML_BYTE_LIMIT_MIN, parsed));
}

export interface FetchPageOptions {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  /** 由 renderer 產生的 HTML 直接沿用相同的大小／時間限制。 */
  accept?: string;
}

export interface FetchedPage {
  html: string;
  finalUrl: string;
  status: number;
  bytes: number;
  elapsedMs: number;
  hops: FetchHop[];
}

/** 逐跳抓頁；每一跳都驗 allowlist 與公開 IP，並記錄診斷資料。 */
export async function fetchPageHtml(
  rawUrl: string,
  allowedHosts: string[],
  options: FetchPageOptions = {},
): Promise<FetchedPage> {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    throw new AltFetchError('INVALID_URL', '頁面 URL 格式不正確', 400);
  }

  const maxBytes = options.maxBytes ?? ALT_HTML_BYTE_LIMIT;
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const hops: FetchHop[] = [];
  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const hopStartedAt = Date.now();
    try {
      assertAllowedPageHost(current.hostname, allowedHosts);
      await assertPublicHostDeep(current.hostname);
    } catch (error) {
      const fetchError = error instanceof AltFetchError ? error : null;
      hops.push({
        url: current.href,
        status: null,
        location: null,
        allowed: false,
        error_code: fetchError?.code || 'INVALID_HOST',
        elapsed_ms: Date.now() - hopStartedAt,
      });
      if (fetchError && fetchError.code === 'HOST_NOT_ALLOWED') {
        throw new AltFetchError(
          hop > 0 ? 'REDIRECT_HOST_NOT_ALLOWED' : 'HOST_NOT_ALLOWED',
          fetchError.message,
          403,
          hops,
        );
      }
      throw error;
    }

    let response: Response;
    try {
      response = await fetch(current.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent': USER_AGENT,
          Accept: options.accept || 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'zh-HK,zh;q=0.9,en;q=0.8',
        },
      });
    } catch (error) {
      hops.push({
        url: current.href,
        status: null,
        location: null,
        allowed: true,
        error_code: classifyNetworkError(error instanceof Error ? error.message : String(error)),
        elapsed_ms: Date.now() - hopStartedAt,
      });
      throw networkError('無法連線目標網站', error, hops);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        hops.push({
          url: current.href,
          status: response.status,
          location: null,
          allowed: true,
          error_code: 'UPSTREAM_HTTP_ERROR',
          elapsed_ms: Date.now() - hopStartedAt,
        });
        throw new AltFetchError('UPSTREAM_HTTP_ERROR', '目標網站回傳空 redirect', 502, hops);
      }

      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        hops.push({
          url: current.href,
          status: response.status,
          location,
          allowed: true,
          error_code: 'UPSTREAM_HTTP_ERROR',
          elapsed_ms: Date.now() - hopStartedAt,
        });
        throw new AltFetchError('UPSTREAM_HTTP_ERROR', `目標網站 redirect 到無效位置：${location}`, 502, hops);
      }

      const nextAllowed = allowedHosts.some((candidate) => hostMatches(next.hostname, candidate));
      hops.push({
        url: current.href,
        status: response.status,
        location: next.href,
        allowed: nextAllowed,
        error_code: nextAllowed ? '' : 'REDIRECT_HOST_NOT_ALLOWED',
        elapsed_ms: Date.now() - hopStartedAt,
      });

      if (!nextAllowed) throw redirectHostError(next.hostname, hops);
      if (hop === maxRedirects) {
        throw new AltFetchError('TOO_MANY_REDIRECTS', '目標網站 redirect 次數過多', 502, hops);
      }
      current = next;
      continue;
    }

    if (!response.ok) {
      hops.push({
        url: current.href,
        status: response.status,
        location: null,
        allowed: true,
        error_code: classifyHttpStatus(response.status),
        elapsed_ms: Date.now() - hopStartedAt,
      });
      throw responseError(response.status, hops);
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      hops.push({
        url: current.href,
        status: response.status,
        location: null,
        allowed: true,
        error_code: 'NOT_HTML',
        elapsed_ms: Date.now() - hopStartedAt,
      });
      throw new AltFetchError('NOT_HTML', `目標不是 HTML（${contentType}）`, 422, hops);
    }

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > maxBytes) {
      hops.push({
        url: current.href,
        status: response.status,
        location: null,
        allowed: true,
        error_code: 'HTML_TOO_LARGE',
        elapsed_ms: Date.now() - hopStartedAt,
      });
      throw new AltFetchError(
        'HTML_TOO_LARGE',
        `頁面 HTML 超過 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`,
        413,
        hops,
      );
    }

    let bytes: Uint8Array;
    try {
      bytes = await readBodyLimited(response, maxBytes, () =>
        new AltFetchError(
          'HTML_TOO_LARGE',
          `頁面 HTML 超過 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`,
          413,
          hops,
        ),
      );
    } catch (error) {
      if (error instanceof AltFetchError) {
        hops.push({
          url: current.href,
          status: response.status,
          location: null,
          allowed: true,
          error_code: error.code,
          elapsed_ms: Date.now() - hopStartedAt,
        });
        throw error;
      }
      hops.push({
        url: current.href,
        status: response.status,
        location: null,
        allowed: true,
        error_code: classifyNetworkError(error instanceof Error ? error.message : String(error)),
        elapsed_ms: Date.now() - hopStartedAt,
      });
      throw networkError('讀取頁面內容失敗', error, hops);
    }

    hops.push({
      url: current.href,
      status: response.status,
      location: null,
      allowed: true,
      error_code: '',
      elapsed_ms: Date.now() - hopStartedAt,
    });

    return {
      html: decodeHtml(bytes, contentType),
      finalUrl: current.href,
      status: response.status,
      bytes: bytes.byteLength,
      elapsedMs: Date.now() - startedAt,
      hops,
    };
  }

  throw new AltFetchError('TOO_MANY_REDIRECTS', '目標網站 redirect 次數過多', 502, hops);
}

export interface DiagnosedPage {
  ok: boolean;
  inputUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  bytes: number;
  elapsedMs: number;
  hops: FetchHop[];
  html: string;
  errorCode: AltFetchErrorCode | '';
  errorMessage: string;
}

/**
 * 站點診斷：即使失敗也要回傳「每一跳 + 錯誤碼」，不能只丟一個例外。
 * 成功時把 HTML 一併回傳，讓呼叫端可以判斷是否只是 JS 空殼。
 */
export async function diagnoseSite(
  rawUrl: string,
  allowedHosts: string[],
  options: FetchPageOptions = {},
): Promise<DiagnosedPage> {
  const startedAt = Date.now();
  try {
    const page = await fetchPageHtml(rawUrl, allowedHosts, options);
    return {
      ok: true,
      inputUrl: rawUrl,
      finalUrl: page.finalUrl,
      httpStatus: page.status,
      bytes: page.bytes,
      elapsedMs: page.elapsedMs || Date.now() - startedAt,
      hops: page.hops,
      html: page.html,
      errorCode: '',
      errorMessage: '',
    };
  } catch (error) {
    const fetchError = error instanceof AltFetchError ? error : null;
    return {
      ok: false,
      inputUrl: rawUrl,
      finalUrl: fetchError?.hops?.[fetchError.hops.length - 1]?.url || rawUrl,
      httpStatus: fetchError?.hops?.[fetchError.hops.length - 1]?.status ?? null,
      bytes: 0,
      elapsedMs: Date.now() - startedAt,
      hops: fetchError?.hops || [],
      html: '',
      errorCode: fetchError?.code || classifyNetworkError(error instanceof Error ? error.message : String(error)),
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface FetchedSitemap {
  xml: string;
  finalUrl: string;
}

/**
 * 抓 sitemap（XML）。與 fetchPageHtml 相同的 allowlist／private IP／redirect 規則，
 * 但允許 XML／text，上限 5MB。
 */
export async function fetchSitemapText(
  rawUrl: string,
  allowedHosts: string[],
): Promise<FetchedSitemap> {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    throw new AltFetchError('INVALID_URL', 'sitemap URL 格式不正確', 400);
  }

  const hops: FetchHop[] = [];
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    assertAllowedPageHost(current.hostname, allowedHosts);
    await assertPublicHostDeep(current.hostname);

    let response: Response;
    try {
      response = await fetch(current.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/xml,text/xml,text/plain;q=0.9,*/*;q=0.5',
        },
      });
    } catch (error) {
      throw networkError('無法連線 sitemap', error, hops);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new AltFetchError('UPSTREAM_HTTP_ERROR', 'sitemap 回傳空 redirect', 502, hops);
      const next = new URL(location, current);
      const allowed = allowedHosts.some((candidate) => hostMatches(next.hostname, candidate));
      if (!allowed) throw redirectHostError(next.hostname, hops);
      if (hop === MAX_REDIRECTS) {
        throw new AltFetchError('TOO_MANY_REDIRECTS', 'sitemap redirect 次數過多', 502, hops);
      }
      current = next;
      continue;
    }

    if (!response.ok) throw responseError(response.status, hops);

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType && !/xml|text\//i.test(contentType)) {
      throw new AltFetchError('NOT_HTML', `目標不是 sitemap XML（${contentType}）`, 422, hops);
    }

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_SITEMAP_BYTES) {
      throw new AltFetchError('HTML_TOO_LARGE', 'sitemap 超過 5MB 上限', 413, hops);
    }

    const bytes = await readBodyLimited(
      response,
      MAX_SITEMAP_BYTES,
      () => new AltFetchError('HTML_TOO_LARGE', 'sitemap 超過 5MB 上限', 413, hops),
    );

    return {
      xml: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''),
      finalUrl: current.href,
    };
  }

  throw new AltFetchError('TOO_MANY_REDIRECTS', 'sitemap redirect 次數過多', 502, hops);
}

export interface FetchedImage {
  bytes: Uint8Array;
  mimeType: string;
  hash: string;
  contentType: string;
  finalUrl: string;
}

export async function fetchImageBytes(rawUrl: string): Promise<FetchedImage> {
  let current: URL;
  try {
    current = new URL(rawUrl);
  } catch {
    throw new AltFetchError('INVALID_IMAGE_URL', '圖片 URL 格式不正確', 422);
  }
  if (current.protocol !== 'http:' && current.protocol !== 'https:') {
    throw new AltFetchError('INVALID_IMAGE_URL', '只支援 http / https 圖片', 422);
  }

  const hops: FetchHop[] = [];
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    assertPublicHost(current.hostname);

    let response: Response;
    try {
      response = await fetch(current.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': USER_AGENT,
          // 不主動要 AVIF；Gemini／Grok 對 AVIF 支援不穩定，讓 CDN 回 webp/jpeg。
          Accept: 'image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.5',
        },
      });
    } catch (error) {
      throw networkError('無法下載圖片', error, hops);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new AltFetchError('IMAGE_FETCH_FAILED', '圖片回傳空 redirect', 502, hops);
      if (hop === MAX_REDIRECTS) {
        throw new AltFetchError('IMAGE_FETCH_FAILED', '圖片 redirect 次數過多', 502, hops);
      }
      current = new URL(location, current);
      continue;
    }

    if (!response.ok) throw responseError(response.status, hops);

    const rawType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const mimeType = MIME_ALIASES[rawType] || rawType;
    if (mimeType === 'image/svg+xml' || mimeType === 'image/gif') {
      throw new AltFetchError('IMAGE_UNSUPPORTED', `不處理 ${mimeType} 圖片`, 415, hops);
    }
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
      throw new AltFetchError('IMAGE_UNSUPPORTED', `不支援的圖片格式：${rawType || '未知'}`, 415, hops);
    }

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_IMAGE_BYTES) {
      throw new AltFetchError('IMAGE_TOO_LARGE', '圖片超過 6MB 上限', 413, hops);
    }

    const bytes = await readBodyLimited(
      response,
      MAX_IMAGE_BYTES,
      () => new AltFetchError('IMAGE_TOO_LARGE', '圖片超過 6MB 上限', 413, hops),
    );

    return {
      bytes,
      mimeType,
      hash: await sha256Hex(bytes),
      contentType: rawType,
      finalUrl: current.href,
    };
  }

  throw new AltFetchError('IMAGE_FETCH_FAILED', '圖片 redirect 次數過多', 502, hops);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
