/**
 * ALT Pilot · 抓取診斷分類（純函式）
 *
 * PRD §2.1／§3.1：錯誤不可統稱「連線失敗」。這裡把 HTTP、DNS／TLS、逾時、
 * 大小上限、SPA 空殼、白名單轉址各自分類，並給可執行的修復建議。
 */

import type { AltFailureClass, AltFetchErrorCode, AltPlatform } from './altTypes.ts';

export const ALT_FETCH_ERROR_LABELS: Record<AltFetchErrorCode, string> = {
  INVALID_URL: '頁面 URL 格式不正確',
  INVALID_IMAGE_URL: '圖片 URL 格式不正確',
  INVALID_HOST: '主機名稱無效',
  HOST_NOT_ALLOWED: '網域未在白名單',
  REDIRECT_HOST_NOT_ALLOWED: '轉址後的網域未在白名單',
  TOO_MANY_REDIRECTS: '轉址次數過多',
  HTML_TOO_LARGE: 'HTML 超過大小上限',
  NOT_HTML: '目標不是 HTML 頁面',
  UPSTREAM_HTTP_ERROR: '目標網站回應錯誤',
  UPSTREAM_FORBIDDEN: '目標網站拒絕存取（403／401）',
  UPSTREAM_NOT_FOUND: '目標頁面不存在（404）',
  UPSTREAM_RATE_LIMITED: '目標網站限流（429）',
  UPSTREAM_UNAVAILABLE: '目標網站上游錯誤（5xx）',
  DNS_OR_TLS_ERROR: 'DNS 或 TLS 連線失敗',
  TIMEOUT: '連線逾時',
  JS_RENDER_REQUIRED: '需要瀏覽器渲染（JavaScript 空殼）',
  RENDERER_NOT_CONFIGURED: '尚未設定渲染服務',
  RENDERER_FAILED: '渲染服務失敗',
  IMAGE_FETCH_FAILED: '圖片下載失敗',
  IMAGE_TOO_LARGE: '圖片超過大小上限',
  IMAGE_UNSUPPORTED: '不支援的圖片格式',
};

export const ALT_FAILURE_CLASS_LABELS: Record<AltFailureClass, string> = {
  none: '正常',
  url: 'URL 格式',
  host_allowlist: '網域白名單',
  redirect: '轉址',
  size: '大小上限',
  upstream_http: '上游 HTTP',
  network: '網路（DNS／TLS／逾時）',
  render: '需要渲染',
  content: '內容解析',
  image: '圖片',
};

export function failureClassOf(code: AltFetchErrorCode | '' | null | undefined): AltFailureClass {
  switch (code) {
    case '':
    case null:
    case undefined:
      return 'none';
    case 'INVALID_URL':
    case 'INVALID_IMAGE_URL':
    case 'INVALID_HOST':
      return 'url';
    case 'HOST_NOT_ALLOWED':
      return 'host_allowlist';
    case 'REDIRECT_HOST_NOT_ALLOWED':
    case 'TOO_MANY_REDIRECTS':
      return 'redirect';
    case 'HTML_TOO_LARGE':
      return 'size';
    case 'UPSTREAM_HTTP_ERROR':
    case 'UPSTREAM_FORBIDDEN':
    case 'UPSTREAM_NOT_FOUND':
    case 'UPSTREAM_RATE_LIMITED':
    case 'UPSTREAM_UNAVAILABLE':
    case 'NOT_HTML':
      return 'upstream_http';
    case 'DNS_OR_TLS_ERROR':
    case 'TIMEOUT':
      return 'network';
    case 'JS_RENDER_REQUIRED':
    case 'RENDERER_NOT_CONFIGURED':
    case 'RENDERER_FAILED':
      return 'render';
    case 'IMAGE_FETCH_FAILED':
    case 'IMAGE_TOO_LARGE':
    case 'IMAGE_UNSUPPORTED':
      return 'image';
    default:
      return 'content';
  }
}

export function classifyHttpStatus(status: number): AltFetchErrorCode {
  if (status === 401 || status === 403) return 'UPSTREAM_FORBIDDEN';
  if (status === 404 || status === 410) return 'UPSTREAM_NOT_FOUND';
  if (status === 429) return 'UPSTREAM_RATE_LIMITED';
  if (status >= 500) return 'UPSTREAM_UNAVAILABLE';
  if (status >= 400) return 'UPSTREAM_HTTP_ERROR';
  return 'UPSTREAM_HTTP_ERROR';
}

const DNS_PATTERN = /(dns|name or service not known|getaddrinfo|enotfound|nodename|servfail|nxdomain)/i;
const TLS_PATTERN = /(tls|ssl|certificate|cert|handshake|self-signed|unable to verify)/i;
const TIMEOUT_PATTERN = /(timeout|timed out|etimedout|aborted|aborterror)/i;
const CONNECT_PATTERN = /(econnrefused|econnreset|ehostunreach|enetunreach|connection reset|connection refused)/i;

/** 把 fetch／Deno 丟出的錯誤訊息收斂成診斷碼。 */
export function classifyNetworkError(message: string): AltFetchErrorCode {
  const text = String(message || '');
  if (TIMEOUT_PATTERN.test(text)) return 'TIMEOUT';
  if (DNS_PATTERN.test(text)) return 'DNS_OR_TLS_ERROR';
  if (TLS_PATTERN.test(text)) return 'DNS_OR_TLS_ERROR';
  if (CONNECT_PATTERN.test(text)) return 'UPSTREAM_UNAVAILABLE';
  return 'UPSTREAM_HTTP_ERROR';
}

/** 每個錯誤碼的修復建議；給站點診斷面板直接顯示。 */
export function failureSuggestions(
  code: AltFetchErrorCode | '' | null | undefined,
  context: { status?: number | null; host?: string; finalHost?: string } = {},
): string[] {
  switch (code) {
    case 'HOST_NOT_ALLOWED':
      return [
        `在「站點連線」把 ${context.host || '此網域'} 加入 allowed hosts（或設定 ALT_ALLOWED_HOSTS）。`,
        '若是舊網域轉到新網域，請只加入已審核的新網域，不要用萬用字元。',
      ];
    case 'REDIRECT_HOST_NOT_ALLOWED':
      return [
        `轉址終點是 ${context.finalHost || '另一個網域'}，但未列入白名單。`,
        '確認那是同一品牌的新網域後，把新網域加入站點 allowed hosts；可疑或不相關的轉址不可加入。',
      ];
    case 'TOO_MANY_REDIRECTS':
      return ['檢查站點的 http→https、www/non-www 與尾斜線設定，減少不必要的轉址跳轉。'];
    case 'HTML_TOO_LARGE':
      return [
        `HTML 超過上限（目前 ${'8MB'}）。請確認頁面沒有把整份 CMS 資料內嵌在 HTML。`,
        '必要時調高 ALT_MAX_HTML_BYTES（仍受硬上限保護，不會把整頁讀進記憶體）。',
      ];
    case 'JS_RENDER_REQUIRED':
    case 'RENDERER_NOT_CONFIGURED':
      return [
        '這頁是 SPA／JavaScript 空殼，靜態 HTML 沒有內容。',
        '在 Edge Function secrets 設定 ALT_RENDERER_URL（Browserless／Playwright 服務）後重試。',
      ];
    case 'RENDERER_FAILED':
      return ['渲染服務回應失敗；檢查 ALT_RENDERER_URL、token 與服務配額，然後重試。'];
    case 'UPSTREAM_FORBIDDEN':
      return [
        `站方以 HTTP ${context.status ?? 403} 拒絕服務 UA 或 IP。`,
        '請站方允許 MPS-AltPilot User-Agent，或改用官方 API；不要嘗試繞過 bot 防護。',
      ];
    case 'UPSTREAM_NOT_FOUND':
      return ['頁面不存在或商店已關閉。這是站點本身狀態，不會標記為成功。'];
    case 'UPSTREAM_RATE_LIMITED':
      return ['站方限流；稍後重試，必要時降低批次速度。'];
    case 'UPSTREAM_UNAVAILABLE':
      return ['站方上游錯誤（5xx）；記錄並稍後重試，不繞過安全檢查。'];
    case 'UPSTREAM_HTTP_ERROR':
      return [`站方回應 HTTP ${context.status ?? '未知'}；先確認頁面在瀏覽器可正常開啟。`];
    case 'DNS_OR_TLS_ERROR':
      return ['DNS 解析或 TLS 憑證失敗；確認網域仍存在、憑證未過期。'];
    case 'TIMEOUT':
      return ['連線逾時；稍後重試或檢查站方回應速度。'];
    case 'NOT_HTML':
      return ['目標不是 HTML（可能是 PDF、圖片或 API）；請改用實際頁面 URL。'];
    case 'INVALID_URL':
      return ['請貼上完整的 http/https 頁面 URL。'];
    default:
      return [];
  }
}

export interface AltShellProbe {
  html?: string;
  textChars: number;
  imageElements: number;
  paragraphCount: number;
  headingCount?: number;
}

export interface AltShellVerdict {
  isShell: boolean;
  reasons: string[];
}

const SHELL_MARKERS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /__NEXT_DATA__/, reason: 'Next.js 資料掛載點（__NEXT_DATA__）' },
  { pattern: /__NUXT__/, reason: 'Nuxt 資料掛載點（__NUXT__）' },
  { pattern: /id=["']root["']/, reason: '只有 #root 掛載點' },
  { pattern: /id=["']app["']/, reason: '只有 #app 掛載點' },
  { pattern: /ng-app/, reason: 'Angular 掛載點' },
  { pattern: /enable\s*javascript|啟用\s*javascript|開啟\s*javascript/i, reason: '頁面要求啟用 JavaScript' },
  { pattern: /data-framer-|framerusercontent\.com/i, reason: 'Framer 前端渲染頁' },
];

/**
 * 判斷抓到的 HTML 是否只是 JS 空殼。規則保守：純文字與段落都很低才判定，
 * 避免把內容較少的正常頁面誤判成空殼。
 */
export function looksLikeJsShell(probe: AltShellProbe): AltShellVerdict {
  const reasons: string[] = [];
  const textChars = Math.max(0, probe.textChars || 0);
  const paragraphs = Math.max(0, probe.paragraphCount || 0);
  const images = Math.max(0, probe.imageElements || 0);
  const headings = Math.max(0, probe.headingCount || 0);

  if (textChars >= 600) return { isShell: false, reasons: [] };
  if (paragraphs > 0 || headings > 0) {
    // 有標題或段落就不算空殼，即使字數少（例如聯絡頁）。
    return { isShell: false, reasons: [] };
  }
  if (textChars >= 300 && images > 1) return { isShell: false, reasons: [] };

  const html = String(probe.html || '');
  for (const marker of SHELL_MARKERS) {
    if (marker.pattern.test(html)) reasons.push(marker.reason);
  }

  const isShell = textChars < 300 && paragraphs === 0 && headings === 0;
  if (isShell && reasons.length === 0) {
    reasons.push(`可讀文字只有 ${textChars} 字，且沒有標題或段落`);
  }
  return { isShell, reasons };
}

const PLATFORM_PATTERNS: Array<{ platform: AltPlatform; pattern: RegExp; label: string }> = [
  { platform: 'framer', pattern: /framerusercontent\.com|data-framer-|framer\.com\/sites/i, label: 'Framer 資產網域／標記' },
  { platform: 'shopify', pattern: /cdn\.shopify\.com|shopify-section|Shopify\.theme|shopify\.com\/s\//i, label: 'Shopify CDN／section' },
  { platform: 'webflow', pattern: /webflow\.(?:com|io)|data-wf-page|assets\.website-files\.com/i, label: 'Webflow 資產／標記' },
  { platform: 'wordpress', pattern: /\/wp-content\/|\/wp-includes\/|wp-json/i, label: 'WordPress 路徑' },
  { platform: 'readdy', pattern: /readdy\.(?:ai|com)|readdycdn/i, label: 'Readdy 資產' },
];

/** 由 HTML 特徵判斷真實平台；站點主檔的 platform 可能過時。 */
export function detectPlatformFromHtml(html: string, pageUrl = ''): {
  platform: AltPlatform;
  evidence: string[];
} {
  const evidence: string[] = [];
  let platform: AltPlatform = 'unknown';
  for (const entry of PLATFORM_PATTERNS) {
    if (entry.pattern.test(html)) {
      platform = entry.platform;
      evidence.push(entry.label);
      break;
    }
  }
  if (platform === 'unknown') {
    const host = (() => {
      try {
        return new URL(pageUrl).hostname.toLowerCase();
      } catch {
        return '';
      }
    })();
    if (/beauty100\./.test(host)) {
      platform = 'beauty100';
      evidence.push('beauty100 網域');
    }
  }
  return { platform, evidence };
}

/** 診斷結果的一句話總結，用於面板標題。 */
export function summarizeDiagnostics(
  errorCode: AltFetchErrorCode | '',
  httpStatus: number | null,
  bytes: number,
): string {
  if (!errorCode) return `正常（HTTP ${httpStatus ?? '—'}，${bytes} bytes）`;
  const label = ALT_FETCH_ERROR_LABELS[errorCode] || errorCode;
  return httpStatus ? `${label}（HTTP ${httpStatus}）` : label;
}
