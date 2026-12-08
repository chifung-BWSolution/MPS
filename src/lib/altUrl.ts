/**
 * ALT Pilot · URL 正規化與網域比對（瀏覽器、Node、Deno 共用）
 *
 * 只做字串與 URL 解析，不做 DNS；SSRF 的 IP 檢查在 Edge Function 的 guard.ts。
 */

export function normalizeHost(host: string): string {
  return String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

export function hostOf(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || /\s/.test(trimmed) || trimmed.startsWith('/')) return '';
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) return '';
  const candidate = hasScheme ? trimmed : `https://${trimmed.replace(/^\/+/, '')}`;
  try {
    const hostname = normalizeHost(new URL(candidate).hostname);
    if (!hasScheme && !hostname.includes('.') && hostname !== 'localhost') return '';
    return hostname;
  } catch {
    return '';
  }
}

export function hostMatches(host: string, allowedHost: string): boolean {
  const target = normalizeHost(host);
  const allowed = normalizeHost(allowedHost);
  if (!target || !allowed) return false;
  return target === allowed || target.endsWith(`.${allowed}`);
}

function withScheme(raw: string): string {
  const trimmed = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

/**
 * 把使用者輸入變成可 fetch 的絕對 URL。
 * - 允許只輸入網域（補 https://）
 * - 允許相對於站點的 path（例如 `/about`）
 * - 移除 fragment；保留 query（CDN 圖片參數可能必要）
 */
export function normalizePageUrl(raw: string, base?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('請輸入頁面 URL');

  let candidate = withScheme(trimmed);
  if (base && (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../'))) {
    candidate = new URL(trimmed, withScheme(base)).href;
  }

  const url = new URL(candidate);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('只支援 http / https 頁面');
  }
  if (url.username || url.password) {
    throw new Error('URL 不可包含帳號密碼');
  }
  url.hash = '';
  if (!url.pathname) url.pathname = '/';
  return url.href;
}

export function isHttpUrl(raw: string): boolean {
  try {
    const url = new URL(String(raw || ''));
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sameHost(a: string, b: string): boolean {
  return hostMatches(hostOf(a), hostOf(b));
}

/**
 * 圖片 URL 正規化（只用於比對，不改寫來源）：
 * - 小寫主機、去掉 `www.`、去掉 query 與 fragment
 * - 解 percent-encoding；CDN 常加 `?v=123`、`?scale-down-to=512`，比對時不該受影響
 */
export function normalizeAssetUrl(raw: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = decodeURIComponent(url.pathname);
    return `${host}${path}`.replace(/\/{2,}/g, '/');
  } catch {
    return '';
  }
}

export function sameAssetUrl(a: string, b: string): boolean {
  const left = normalizeAssetUrl(a);
  const right = normalizeAssetUrl(b);
  return Boolean(left) && left === right;
}

/** 只取檔名（不含 query），用於 Shopify Files 查詢與人工比對。 */
export function assetFilename(raw: string): string {
  try {
    const url = new URL(String(raw || ''));
    return decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    return '';
  }
}

/** 站點別名：`allowedHosts` 可以包含主網域與已審核的舊／新網域。 */
export function findMatchingHost(host: string, allowedHosts: readonly string[]): string {
  const value = normalizeHost(host);
  if (!value) return '';
  return allowedHosts.find((candidate) => hostMatches(value, candidate)) || '';
}

/** 把使用者輸入的 host 清單正規化、去重、去掉空值。 */
export function normalizeHostList(values: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values || []) {
    const host = normalizeHost(String(value || ''));
    if (!host || !host.includes('.')) continue;
    if (seen.has(host)) continue;
    seen.add(host);
    result.push(host);
  }
  return result;
}
