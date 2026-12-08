/**
 * 內容來源抓取的純函式：公開網址檢查、Sitemap／頁面 metadata 解析。
 * 網路請求留在 Edge Function；這裡只做可單測的判斷與解析。
 */

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.google.com',
]);

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '').trim();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (BLOCKED_HOSTS.has(host)) return true;
  if (host.includes(':')) {
    if (host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
  }

  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const parts = ipv4.slice(1).map((part) => Number(part));
  if (parts.some((part) => part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a === 255) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(String(raw ?? '').trim());
  } catch {
    throw new Error('網址格式不正確');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('只接受 http 或 https');
  }
  if (url.username || url.password) throw new Error('網址不可包含帳號密碼');
  if (isBlockedHostname(url.hostname)) {
    throw new Error('不允許存取內網、本機或雲端中繼資料位址');
  }
  return url;
}

function decodeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .trim();
}

export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
}

export function parseSitemapXml(xml: string): { kind: 'index' | 'urlset'; entries: SitemapEntry[] } {
  const source = String(xml ?? '');
  const isIndex = /<sitemapindex\b/i.test(source);
  const tag = isIndex ? 'sitemap' : 'url';
  const blocks = [...source.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))];
  const entries: SitemapEntry[] = [];
  for (const block of blocks) {
    const loc = /<loc>\s*([^<]+)\s*<\/loc>/i.exec(block[1])?.[1]?.trim() ?? '';
    if (!loc) continue;
    const lastmod = /<lastmod>\s*([^<]+)\s*<\/lastmod>/i.exec(block[1])?.[1]?.trim() ?? null;
    entries.push({ loc: decodeXml(loc), lastmod: lastmod ? decodeXml(lastmod) : null });
  }
  return { kind: isIndex ? 'index' : 'urlset', entries };
}

export function isWithinHours(iso: string | null | undefined, hours: number, now = Date.now()): boolean {
  if (!iso) return false;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return false;
  const age = now - time;
  return age >= -5 * 60_000 && age <= hours * 3_600_000;
}

function stripTags(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function metaContent(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name|itemprop)=["']${escaped}["']`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) return decodeXml(match[1]);
  }
  return '';
}

export interface PageMetadata {
  title: string;
  description: string;
  publishedAt: string | null;
}

export function parsePageMetadata(html: string): PageMetadata {
  const source = String(html ?? '');
  const ogTitle = metaContent(source, 'og:title');
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1] ?? '';
  const title = stripTags(ogTitle || titleTag).slice(0, 200);
  const description = stripTags(
    metaContent(source, 'og:description') || metaContent(source, 'description'),
  ).slice(0, 500);
  const publishedRaw =
    metaContent(source, 'article:published_time') ||
    metaContent(source, 'og:published_time') ||
    (/<time\b[^>]*datetime=["']([^"']+)["']/i.exec(source)?.[1] ?? '');
  const publishedAt = publishedRaw && Number.isFinite(Date.parse(publishedRaw)) ? new Date(publishedRaw).toISOString() : null;
  return { title, description, publishedAt };
}
