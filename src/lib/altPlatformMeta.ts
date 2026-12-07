/**
 * ALT Pilot · 從公開 HTML 抽平台導航中繼資料（純函式）
 *
 * 目的：批准 ALT 後要立即開 Shopify Admin／Framer 專案，但批准當下不應該
 * 再抓一次頁面。analyze 時已拿到 HTML，這裡只抽公開、可安全放進資料庫的
 * shop domain／Framer project id；不碰 token、cookie、登入態。
 *
 * 任何解析失敗都回空值，讓前端 fallback 公開頁，不阻擋分析。
 */

import type { AltPlatformMeta } from './altTypes.ts';
import { isHttpUrl, normalizeHost } from './altUrl.ts';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function safeHttpUrl(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value || !isHttpUrl(value)) return '';
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

/** 只接受 host 或完整 URL；不把 path／query／port 留在 shop domain。 */
export function normalizeShopifyShopDomain(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  let host = value;
  if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname;
    } catch {
      return '';
    }
  } else {
    host = host.split(/[/?#]/)[0] || '';
  }
  host = host.replace(/:\d+$/, '');
  host = normalizeHost(host);
  if (!host || !host.includes('.') || /\s/.test(host)) return '';
  if (!/^[a-z0-9.-]+$/.test(host)) return '';
  return host;
}

/**
 * 接受 Framer project id 或 project URL：
 *   - `5CQGO9JikGSjOCRugZFa5m`
 *   - `https://framer.com/projects/Slug--5CQGO9JikGSjOCRugZFa5m-1BR5X`
 * 只保留 `--` 後、下一個 `-` 前的 project id。
 */
export function normalizeFramerProjectId(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  const projectMatch = /projects\/([^/?#]+)/i.exec(value);
  const candidate = projectMatch?.[1] || value;
  const afterDash = candidate.split('--').pop() || '';
  const id = afterDash.split('-')[0] || '';
  return /^[A-Za-z0-9]{6,64}$/.test(id) ? id : '';
}

function attributeValue(tag: string, name: string): string {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tag);
  return match?.[1] ?? match?.[2] ?? '';
}

function* findTags(html: string, name: string, limit = 400): Generator<string> {
  const pattern = new RegExp(`<${name}\\b[^>]*>`, 'gi');
  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = pattern.exec(html)) && count < limit) {
    count += 1;
    yield match[0];
  }
}

function extractCanonicalUrl(html: string, finalUrl: string): string {
  for (const tag of findTags(html, 'link')) {
    if (!/\brel\s*=\s*["'][^"']*canonical/i.test(tag)) continue;
    const href = safeHttpUrl(attributeValue(tag, 'href'));
    if (href) return href;
  }
  for (const tag of findTags(html, 'meta')) {
    if (!/\bproperty\s*=\s*["']og:url["']/i.test(tag)) continue;
    const content = safeHttpUrl(attributeValue(tag, 'content'));
    if (content) return content;
  }
  return safeHttpUrl(finalUrl);
}

function hasCjk(value: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/.test(value);
}

function extractShopifyShopDomain(html: string): string {
  const patterns: RegExp[] = [
    /Shopify\.shop\s*=\s*["']([^"']+)["']/i,
    /"shop"\s*:\s*["']([a-z0-9][a-z0-9.-]*\.myshopify\.com)["']/i,
    /shopify_shop_domain["']?\s*[:=]\s*["']([^"']+)["']/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match?.[1]) continue;
    const host = normalizeShopifyShopDomain(match[1]);
    // shop domain 不可能是中文；避免把整段誤匹配的字串寫進 DB。
    if (host && !hasCjk(host)) return host;
  }
  return '';
}

function extractFramerSiteId(html: string): string {
  const siteMatch = /framerusercontent\.com\/sites\/([A-Za-z0-9]+)/i.exec(html);
  const fromSite = normalizeFramerProjectId(siteMatch?.[1]);
  if (fromSite) return fromSite;

  for (const tag of findTags(html, 'meta')) {
    if (!/\bname\s*=\s*["']framer-project-id["']/i.test(tag)) continue;
    const id = normalizeFramerProjectId(attributeValue(tag, 'content'));
    if (id) return id;
  }

  const dataAttr = /data-framer-project-id\s*=\s*["']([^"']+)["']/i.exec(html);
  return normalizeFramerProjectId(dataAttr?.[1]);
}

export function emptyAltPlatformMeta(): AltPlatformMeta {
  return {
    shopify_shop_domain: '',
    framer_site_id: '',
    canonical_url: '',
    evidence: [],
  };
}

export function extractPlatformMeta(html: string, finalUrl: string): AltPlatformMeta {
  const source = typeof html === 'string' ? html : '';
  if (!source) return emptyAltPlatformMeta();

  try {
    const evidence: string[] = [];
    const shopifyShopDomain = extractShopifyShopDomain(source);
    if (shopifyShopDomain) evidence.push('Shopify.shop');

    const framerSiteId = extractFramerSiteId(source);
    if (framerSiteId) evidence.push('Framer site');

    const canonicalUrl = extractCanonicalUrl(source, finalUrl);
    if (canonicalUrl) evidence.push('canonical URL');

    return {
      shopify_shop_domain: shopifyShopDomain,
      framer_site_id: framerSiteId,
      canonical_url: canonicalUrl,
      evidence: evidence.slice(0, 8),
    };
  } catch {
    return emptyAltPlatformMeta();
  }
}

/** DB／Edge response 的防禦式解析；壞資料回空物件，不丟錯。 */
export function normalizeAltPlatformMeta(value: unknown): AltPlatformMeta {
  const record = asRecord(value);
  const rawEvidence = Array.isArray(record.evidence) ? record.evidence : [];
  const evidence: string[] = [];
  for (const item of rawEvidence) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    if (!text || text.length > 80) continue;
    if (!evidence.includes(text)) evidence.push(text);
    if (evidence.length >= 8) break;
  }

  return {
    shopify_shop_domain: normalizeShopifyShopDomain(record.shopify_shop_domain),
    // 舊資料把 site id 存在 framer_project_id；讀回時統一成 framer_site_id。
    framer_site_id: normalizeFramerProjectId(record.framer_site_id ?? record.framer_project_id),
    canonical_url: safeHttpUrl(record.canonical_url),
    evidence,
  };
}
