/**
 * ALT Pilot · 渲染後備（Browserless／Playwright）
 *
 * 只處理「靜態 HTML 是 JS 空殼」的頁面。設計原則：
 *   - 沒有可用 renderer 時回傳明確 JS_RENDER_REQUIRED，不可回空分析成功。
 *   - 渲染前後都套用相同的 URL 安全檢查（allowlist 已由呼叫端做過）。
 *   - 渲染結果仍受 HTML 大小上限與逾時限制。
 *   - 只讀 HTML，不執行站方腳本以外的授權流程、不帶 cookie。
 *
 * 設定（Edge Function secrets）：
 *   ALT_RENDERER_URL    Browserless `/content` 端點，例如 https://chrome.browserless.io/content
 *   ALT_RENDERER_TOKEN  選填；會以 token query 參數附加
 */

import { AltFetchError, readBodyLimited, resolveHtmlByteLimit } from './guard.ts';

export interface AltRendererPage {
  html: string;
  finalUrl: string;
  bytes: number;
  elapsedMs: number;
  renderer: string;
}

export interface AltRendererOptions {
  maxBytes?: number;
  timeoutMs?: number;
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle0' | 'networkidle2';
}

export interface AltRendererConfig {
  url: string;
  token: string;
}

const DEFAULT_TIMEOUT_MS = 25_000;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

function envValue(name: string): string {
  try {
    return (Deno.env.get(name) || '').trim();
  } catch {
    return '';
  }
}

export function readRendererConfig(): AltRendererConfig | null {
  const rawUrl = envValue('ALT_RENDERER_URL');
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return { url: url.href, token: envValue('ALT_RENDERER_TOKEN') };
  } catch {
    return null;
  }
}

export function rendererConfigured(): boolean {
  return readRendererConfig() !== null;
}

function withToken(rawUrl: string, token: string): string {
  if (!token) return rawUrl;
  try {
    const url = new URL(rawUrl);
    if (!url.searchParams.get('token')) url.searchParams.set('token', token);
    return url.href;
  } catch {
    return rawUrl;
  }
}

/**
 * 用 Browserless `/content` 抓渲染後的 HTML。回應直接是 HTML；
 * 若服務回 JSON（`{ html, url }`），也一併支援。
 */
export async function renderPage(
  targetUrl: string,
  options: AltRendererOptions = {},
): Promise<AltRendererPage> {
  const config = readRendererConfig();
  if (!config) {
    throw new AltFetchError(
      'RENDERER_NOT_CONFIGURED',
      '這頁需要瀏覽器渲染，但尚未設定 ALT_RENDERER_URL。',
      503,
    );
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? resolveHtmlByteLimit(envValue('ALT_MAX_HTML_BYTES'));
  const startedAt = Date.now();

  let response: Response;
  try {
    response = await fetch(withToken(config.url, config.token), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/html,application/json;q=0.9,*/*;q=0.5',
      },
      body: JSON.stringify({
        url: targetUrl,
        gotoOptions: {
          waitUntil: options.waitUntil || 'networkidle2',
          timeout: Math.min(timeoutMs, 60_000),
        },
        bestAttempt: true,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AltFetchError(
      'RENDERER_FAILED',
      /timeout|aborted/i.test(message) ? '渲染服務逾時' : `渲染服務無法連線：${message}`,
      502,
    );
  }

  if (!response.ok) {
    throw new AltFetchError('RENDERER_FAILED', `渲染服務回應 HTTP ${response.status}`, 502);
  }

  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > maxBytes) {
    throw new AltFetchError(
      'HTML_TOO_LARGE',
      `渲染後的 HTML 超過 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`,
      413,
    );
  }

  const bytes = await readBodyLimited(
    response,
    Math.min(maxBytes, MAX_RESPONSE_BYTES),
    () =>
      new AltFetchError(
        'HTML_TOO_LARGE',
        `渲染後的 HTML 超過 ${Math.round(maxBytes / 1024 / 1024)}MB 上限`,
        413,
      ),
  );
  const text = new TextDecoder('utf-8').decode(bytes);

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    try {
      const payload = JSON.parse(text) as { html?: unknown; url?: unknown; error?: unknown };
      if (typeof payload.error === 'string' && payload.error.trim()) {
        throw new AltFetchError('RENDERER_FAILED', `渲染服務回報錯誤：${payload.error}`, 502);
      }
      const html = typeof payload.html === 'string' ? payload.html : '';
      if (!html.trim()) {
        throw new AltFetchError('RENDERER_FAILED', '渲染服務回傳空 HTML', 502);
      }
      return {
        html,
        finalUrl: typeof payload.url === 'string' && payload.url.trim() ? payload.url.trim() : targetUrl,
        bytes: bytes.byteLength,
        elapsedMs: Date.now() - startedAt,
        renderer: 'browserless',
      };
    } catch (error) {
      if (error instanceof AltFetchError) throw error;
      throw new AltFetchError('RENDERER_FAILED', '渲染服務回傳無法解析的 JSON', 502);
    }
  }

  if (!/<html|<!doctype/i.test(text)) {
    throw new AltFetchError('RENDERER_FAILED', '渲染服務沒有回傳 HTML 頁面', 502);
  }

  return {
    html: text,
    finalUrl: targetUrl,
    bytes: bytes.byteLength,
    elapsedMs: Date.now() - startedAt,
    renderer: 'browserless',
  };
}
