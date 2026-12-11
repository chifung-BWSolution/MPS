/**
 * Shopify ALT adapter（獨立於文章建立 adapter）
 *
 * 為什麼獨立：`contentAdapters/shopify.ts` 是「建立 blog 文章」的 adapter，
 * 不代表能改圖片 ALT。這個模組只做「把 ALT 寫到正確的圖片實例」：
 *
 *   1. Files／媒體庫 → Admin GraphQL `fileUpdate`（保存 file GID）
 *   2. Blog 圖片     → 更新 article body_html 內對應 <img> 的 alt（保存 article ID + 節點位置）
 *   3. Page 圖片     → 更新 page body_html 內對應 <img> 的 alt（保存 page ID + 節點位置）
 *   4. 商品、theme、CDN 無唯一映射者 → unsupported，不誤寫其他資源
 *
 * 憑證沿用 `contentVault` AES-256-GCM 解密後的 token，以 `X-Shopify-Access-Token`
 * 傳遞；本模組不讀寫 DB、不記錄 token。
 *
 * fetch 可注入，契約測試不需要連 Shopify。
 */

import { normalizeAssetUrl } from '../../../../src/lib/altUrl.ts';
import type { AltPlatformMappingStatus, AltSyncMappingMethod } from '../../../../src/lib/altTypes.ts';

const DEFAULT_TIMEOUT_MS = 20_000;
export const SHOPIFY_ALT_API_VERSION = '2024-10';

export interface ShopifyAltConfig {
  shopDomain: string;
  token: string;
  apiVersion?: string;
}

export interface ShopifyAltMapping {
  mapping_status: AltPlatformMappingStatus;
  mapping_method: AltSyncMappingMethod;
  external_object_id: string;
  external_object_type: string;
  current_alt: string;
  note: string;
  /** 寫回 body_html 時需要的位置資訊（不存 token）。 */
  node_index: number;
  handle: string;
}

export class ShopifyAltError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'ShopifyAltError';
    this.code = code;
    this.status = status;
  }
}

function baseUrl(config: ShopifyAltConfig): string {
  const domain = String(config.shopDomain || '').trim();
  if (!domain) throw new ShopifyAltError('missing_shop_domain', '站點沒有設定 Shopify shop domain', 400);
  return (/^https?:\/\//i.test(domain) ? domain : `https://${domain}`).replace(/\/+$/, '');
}

function apiVersion(config: ShopifyAltConfig): string {
  return String(config.apiVersion || SHOPIFY_ALT_API_VERSION).trim() || SHOPIFY_ALT_API_VERSION;
}

function restHeaders(config: ShopifyAltConfig): Record<string, string> {
  return {
    'X-Shopify-Access-Token': config.token,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function request(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ShopifyAltError('timeout', `Shopify 請求逾時（${timeoutMs}ms）`);
    }
    throw new ShopifyAltError('network_error', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text.slice(0, 500) };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function escapeHtmlAttribute(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeHtmlAttribute(value: string): string {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export interface HtmlImageMatch {
  index: number;
  tag: string;
  src: string;
  alt: string;
  hasAlt: boolean;
  start: number;
  end: number;
}

const IMG_TAG_RE = /<img\b[^>]*>/gi;
const SRC_ATTR_RE = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;
const SRCSET_ATTR_RE = /\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const ALT_ATTR_RE = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i;

/** 找出 body_html 內所有 <img>，含正規化後的 src 與現有 alt。 */
export function findHtmlImages(html: string): HtmlImageMatch[] {
  const matches: HtmlImageMatch[] = [];
  IMG_TAG_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMG_TAG_RE.exec(html))) {
    const tag = match[0];
    const srcMatch = SRC_ATTR_RE.exec(tag);
    let src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? '').trim();
    if (!src) {
      const srcsetMatch = SRCSET_ATTR_RE.exec(tag);
      const srcset = (srcsetMatch?.[1] ?? srcsetMatch?.[2] ?? '').trim();
      src = srcset.split(',')[0]?.trim().split(/\s+/)[0] || '';
    }
    const altMatch = ALT_ATTR_RE.exec(tag);
    matches.push({
      index: matches.length,
      tag,
      src,
      alt: unescapeHtmlAttribute(altMatch?.[1] ?? altMatch?.[2] ?? altMatch?.[3] ?? ''),
      hasAlt: Boolean(altMatch),
      start: match.index,
      end: match.index + tag.length,
    });
  }
  return matches;
}

export interface HtmlAltEdit {
  ok: boolean;
  html: string;
  before_alt: string;
  matched_index: number;
  error: string;
}

/**
 * 把 body_html 裡指定圖片實例的 alt 換掉；找不到就回錯誤，不亂改其他 <img>。
 * `occurrenceIndex` 是「同一個 URL 出現的第幾個」，與分析時的 occurrence 對應。
 */
export function replaceHtmlImageAlt(
  html: string,
  targetUrl: string,
  occurrenceIndex: number,
  nextAlt: string,
): HtmlAltEdit {
  const target = normalizeAssetUrl(targetUrl);
  if (!target) {
    return { ok: false, html, before_alt: '', matched_index: -1, error: 'invalid_target_url' };
  }

  const matches = findHtmlImages(html).filter(
    (item) => sameShopifyImage(item.src, targetUrl),
  );
  if (matches.length === 0) {
    return { ok: false, html, before_alt: '', matched_index: -1, error: 'image_not_in_body' };
  }
  const index = Math.max(0, Math.trunc(occurrenceIndex));
  if (index >= matches.length) {
    return {
      ok: false,
      html,
      before_alt: '',
      matched_index: -1,
      error: `只有 ${matches.length} 個同 URL 圖片，找不到第 ${index + 1} 個`,
    };
  }

  const targetMatch = matches[index];
  const altAttribute = `alt="${escapeHtmlAttribute(nextAlt)}"`;
  let tag = targetMatch.tag;
  if (ALT_ATTR_RE.test(tag)) {
    tag = tag.replace(ALT_ATTR_RE, altAttribute);
  } else if (/\/>$/.test(tag)) {
    tag = tag.replace(/\/>$/, ` ${altAttribute} />`);
  } else {
    tag = tag.replace(/>$/, ` ${altAttribute}>`);
  }

  return {
    ok: true,
    html: `${html.slice(0, targetMatch.start)}${tag}${html.slice(targetMatch.end)}`,
    before_alt: targetMatch.alt,
    matched_index: targetMatch.index,
    error: '',
  };
}

interface ArticlePageRecord {
  id: string;
  handle: string;
  title: string;
  bodyHtml: string;
  blogId?: string;
}

export interface ShopifyContentRecords {
  articles: ArticlePageRecord[];
  pages: ArticlePageRecord[];
}

/** 一次抓齊 article／page 清單；preflight 多張圖時共用，避免重複請求。 */
export async function listShopifyContentRecords(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
): Promise<ShopifyContentRecords> {
  const [articles, pages] = await Promise.all([
    listArticles(fetchImpl, config),
    listPages(fetchImpl, config),
  ]);
  return { articles, pages };
}

async function listArticles(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
): Promise<ArticlePageRecord[]> {
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/articles.json?limit=250&fields=id,handle,title,body_html,blog_id`,
    { method: 'GET', headers: restHeaders(config) },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_articles_failed',
      `讀取 Shopify articles 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
  const rows = Array.isArray(payload.articles) ? (payload.articles as Record<string, unknown>[]) : [];
  return rows
    .map((row) => ({
      id: row.id == null ? '' : String(row.id),
      handle: asString(row.handle),
      title: asString(row.title),
      bodyHtml: asString(row.body_html),
      blogId: row.blog_id == null ? undefined : String(row.blog_id),
    }))
    .filter((row) => row.id && row.bodyHtml);
}

async function listPages(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
): Promise<ArticlePageRecord[]> {
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/pages.json?limit=250&fields=id,handle,title,body_html`,
    { method: 'GET', headers: restHeaders(config) },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_pages_failed',
      `讀取 Shopify pages 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
  const rows = Array.isArray(payload.pages) ? (payload.pages as Record<string, unknown>[]) : [];
  return rows
    .map((row) => ({
      id: row.id == null ? '' : String(row.id),
      handle: asString(row.handle),
      title: asString(row.title),
      bodyHtml: asString(row.body_html),
    }))
    .filter((row) => row.id && row.bodyHtml);
}

function lastPathSegment(pageUrl: string): string {
  try {
    const url = new URL(pageUrl);
    const parts = url.pathname.split('/').filter(Boolean);
    return (parts[parts.length - 1] || '').toLowerCase();
  } catch {
    return '';
  }
}

function looksLikeArticlePath(pageUrl: string): boolean {
  try {
    return /\/blogs\//i.test(new URL(pageUrl).pathname);
  } catch {
    return false;
  }
}

interface BodyMatch {
  record: ArticlePageRecord;
  occurrenceIndex: number;
  beforeAlt: string;
  sameUrlCount: number;
}

function matchBody(
  records: readonly ArticlePageRecord[],
  pageUrl: string,
  imageUrl: string,
  occurrence: number,
): BodyMatch | null {
  const target = normalizeAssetUrl(imageUrl);
  if (!target) return null;
  const handle = lastPathSegment(pageUrl);

  const ranked = [...records].sort((a, b) => {
    const aRank = a.handle && a.handle.toLowerCase() === handle ? 0 : 1;
    const bRank = b.handle && b.handle.toLowerCase() === handle ? 0 : 1;
    return aRank - bRank;
  });

  for (const record of ranked) {
    const matches = findHtmlImages(record.bodyHtml).filter(
      (item) => sameShopifyImage(item.src, imageUrl),
    );
    if (matches.length === 0) continue;
    // 頁面 DOM 的 occurrence 可能大過 body_html 內同一 URL 的出現次數；
    // 若 body 只有一張，就直接對應那一張，不要因此跳過 article 而誤配 Files。
    const matchIndex = Math.min(occurrence, matches.length - 1);
    return {
      record,
      occurrenceIndex: matchIndex,
      beforeAlt: matches[matchIndex].alt,
      sameUrlCount: matches.length,
    };
  }
  return null;
}

interface ShopifyFileNode {
  id: string;
  alt: string;
  url: string;
  filename: string;
}

export type ShopifyFileRecord = ShopifyFileNode;

async function queryFiles(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  search: string,
): Promise<ShopifyFileNode[]> {
  const query = `query AltFiles($query: String!) {
    files(first: 50, query: $query) {
      nodes {
        ... on MediaImage { id alt image { url } }
        ... on GenericFile { id alt url }
      }
    }
  }`;
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/graphql.json`,
    {
      method: 'POST',
      headers: restHeaders(config),
      body: JSON.stringify({ query, variables: { query: search } }),
    },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_graphql_failed',
      `Shopify GraphQL 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
  const errors = Array.isArray(payload.errors) ? payload.errors : [];
  if (errors.length > 0) {
    const message = errors
      .map((item) => asString(asRecord(item)?.message, 'GraphQL error'))
      .join('；');
    throw new ShopifyAltError('shopify_graphql_error', `Shopify GraphQL 錯誤：${message}`);
  }
  const data = asRecord(payload.data);
  const files = asRecord(data?.files);
  const nodes = Array.isArray(files?.nodes) ? (files.nodes as Record<string, unknown>[]) : [];
  return nodes
    .map((node) => {
      const image = asRecord(node.image);
      const url = asString(image?.url) || asString(node.url);
      const id = asString(node.id);
      if (!id || !url) return null;
      return {
        id,
        alt: asString(node.alt),
        url,
        filename: url.split('?')[0].split('/').pop() || '',
      };
    })
    .filter((item): item is ShopifyFileNode => item !== null);
}

function filenameOf(imageUrl: string): string {
  try {
    return decodeURIComponent(new URL(imageUrl).pathname.split('/').filter(Boolean).pop() || '');
  } catch {
    return '';
  }
}

/** Shopify 會把同一個檔案同時放在 cdn.shopify.com 和自訂網域 /cdn/shop/ 路徑。 */
function sameShopifyImage(left: string, right: string): boolean {
  const normalizedLeft = normalizeAssetUrl(left);
  const normalizedRight = normalizeAssetUrl(right);
  if (normalizedLeft && normalizedLeft === normalizedRight) return true;
  const leftName = filenameOf(left).toLowerCase();
  const rightName = filenameOf(right).toLowerCase();
  return Boolean(leftName) && leftName === rightName;
}

/** 依檔名查 Files／媒體庫；preflight 會依檔名快取，避免同一張圖重查。 */
export async function searchShopifyFiles(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  filename: string,
): Promise<ShopifyFileRecord[]> {
  if (!filename) return [];
  return queryFiles(fetchImpl, config, `filename:${filename.replace(/"/g, '')}`);
}

interface ShopifyProductMediaRecord {
  productId: string;
  mediaId: string;
  alt: string;
  url: string;
}

async function searchProductMedia(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  pageUrl: string,
  imageUrl: string,
): Promise<ShopifyProductMediaRecord | null> {
  let handle = '';
  try {
    handle = decodeURIComponent(new URL(pageUrl).pathname.match(/\/products\/([^/?#]+)/)?.[1] || '');
  } catch {
    handle = '';
  }
  if (!handle) return null;

  const query = `query AltProductMedia($handle: String!) {
    productByHandle(handle: $handle) {
      id
      media(first: 50) {
        nodes {
          ... on MediaImage { id alt image { url } }
        }
      }
    }
  }`;
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/graphql.json`,
    {
      method: 'POST',
      headers: restHeaders(config),
      body: JSON.stringify({ query, variables: { handle } }),
    },
  );
  const payload = await readJson(response);
  if (!response.ok) return null;
  const product = asRecord(asRecord(payload.data)?.productByHandle);
  const productId = String(product?.id || '');
  const nodes = asRecord(product?.media)?.nodes;
  if (!productId || !Array.isArray(nodes)) return null;

  const targetName = filenameOf(imageUrl).toLowerCase();
  const targetNorm = normalizeAssetUrl(imageUrl);
  for (const node of nodes as Record<string, unknown>[]) {
    const image = asRecord(node.image);
    const url = asString(image?.url);
    const mediaId = asString(node.id);
    if (!url || !mediaId) continue;
    const sameName = targetName && filenameOf(url).toLowerCase() === targetName;
    if (normalizeAssetUrl(url) === targetNorm || sameName) {
      return {
        productId,
        mediaId,
        alt: asString(node.alt),
        url,
      };
    }
  }
  return null;
}


/**
 * 唯讀 preflight：判斷圖片該寫 Files、article、page，或是不支援。
 * 不寫入任何東西。
 *
 * `records`／`files` 可由呼叫端預先載入並重用（同一頁多張圖時大幅減少請求）。
 */
export async function preflightShopifyAlt(input: {
  config: ShopifyAltConfig;
  pageUrl: string;
  imageUrl: string;
  occurrenceIndex: number;
  fetchImpl?: typeof fetch;
  records?: ShopifyContentRecords | null;
  files?: ShopifyFileRecord[] | null;
}): Promise<ShopifyAltMapping> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const { config, pageUrl, imageUrl } = input;
  const occurrence = Math.max(0, Math.trunc(input.occurrenceIndex));
  const url = String(imageUrl || '');

  const unsupported = (note: string): ShopifyAltMapping => ({
    mapping_status: 'unsupported',
    mapping_method: 'none',
    external_object_id: '',
    external_object_type: 'Shopify',
    current_alt: '',
    note,
    node_index: -1,
    handle: '',
  });

  if (!/^https?:\/\//i.test(url)) return unsupported('圖片 URL 不是 http/https，無法對應 Shopify 資源。');
  const host = (() => {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const shopHost = (() => {
    try {
      return new URL(baseUrl(config)).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const looksLikeShopifyAsset =
    host === 'cdn.shopify.com' ||
    /(?:^|\.)myshopify\.com$/.test(host) ||
    (shopHost !== '' && host === shopHost);
  if (!looksLikeShopifyAsset) {
    return unsupported(
      `圖片來自 ${host || '未知網域'}，不是 Shopify CDN；可能是 theme／外部 CDN，沒有唯一對應的資源。`,
    );
  }

  // 1) Blog article body（含 inline <img alt>）
  if (looksLikeArticlePath(pageUrl)) {
    const articles = input.records?.articles?.length
      ? input.records.articles
      : await listArticles(fetchImpl, config);
    const match = matchBody(articles, pageUrl, url, occurrence);
    if (match) {
      return {
        mapping_status: 'mapped',
        mapping_method: 'shopify_article_body',
        external_object_id: match.record.id,
        external_object_type: 'ShopifyArticle',
        current_alt: match.beforeAlt,
        note: `文章 ${match.record.handle || match.record.id} 的 body_html 內第 ${match.occurrenceIndex + 1} 個圖片（同 URL 共 ${match.sameUrlCount} 個）`,
        node_index: match.occurrenceIndex,
        handle: match.record.handle,
      };
    }
  }

  // 2) Page body
  const pages = input.records?.pages?.length
    ? input.records.pages
    : await listPages(fetchImpl, config);
  const pageMatch = matchBody(pages, pageUrl, url, occurrence);
  if (pageMatch) {
    return {
      mapping_status: 'mapped',
      mapping_method: 'shopify_page_body',
      external_object_id: pageMatch.record.id,
      external_object_type: 'ShopifyPage',
      current_alt: pageMatch.beforeAlt,
      note: `頁面 ${pageMatch.record.handle || pageMatch.record.id} 的 body_html 內第 ${pageMatch.occurrenceIndex + 1} 個圖片（同 URL 共 ${pageMatch.sameUrlCount} 個）`,
      node_index: pageMatch.occurrenceIndex,
      handle: pageMatch.record.handle,
    };
  }

  // 3) Product media（商品圖 ALT，REST product image endpoint）
  const productMedia = await searchProductMedia(fetchImpl, config, pageUrl, url);
  if (productMedia) {
    return {
      mapping_status: 'mapped',
      mapping_method: 'shopify_product_media',
      external_object_id: `${productMedia.productId}|${productMedia.mediaId}`,
      external_object_type: 'ShopifyProductMedia',
      current_alt: productMedia.alt,
      note: `Shopify 商品圖片 ${productMedia.mediaId}（${productMedia.productId}）`,
      node_index: 0,
      handle: filenameOf(url),
    };
  }

  // 4) Files／媒體庫（用檔名搜尋，再用正規化 URL 確認）
  const filename = filenameOf(url);
  if (filename) {
    const files = input.files ?? (await searchShopifyFiles(fetchImpl, config, filename));
    const target = normalizeAssetUrl(url);
    const matched = files.filter((file) => normalizeAssetUrl(file.url) === target);
    if (matched.length > 0) {
      const file = matched[Math.min(occurrence, matched.length - 1)];
      return {
        mapping_status: 'mapped',
        mapping_method: 'shopify_file',
        external_object_id: file.id,
        external_object_type: 'ShopifyFile',
        current_alt: file.alt,
        note: `Shopify Files ${file.id}（${filename}）`,
        node_index: 0,
        handle: filename,
      };
    }
  }

  return unsupported(
    'Shopify 內找不到對應的 Files 或 page／article body 圖片；可能是商品圖、theme 資源或外部 CDN，不自動寫入。',
  );
}

async function updateArticleBody(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  articleId: string,
  bodyHtml: string,
): Promise<void> {
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/articles/${encodeURIComponent(articleId)}.json`,
    {
      method: 'PUT',
      headers: restHeaders(config),
      body: JSON.stringify({ article: { id: Number(articleId), body_html: bodyHtml } }),
    },
  );
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_article_update_failed',
      `更新 Shopify article 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
}

async function updatePageBody(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  pageId: string,
  bodyHtml: string,
): Promise<void> {
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/pages/${encodeURIComponent(pageId)}.json`,
    {
      method: 'PUT',
      headers: restHeaders(config),
      body: JSON.stringify({ page: { id: Number(pageId), body_html: bodyHtml } }),
    },
  );
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_page_update_failed',
      `更新 Shopify page 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
}

async function updateFileAlt(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  fileId: string,
  alt: string,
): Promise<string> {
  const mutation = `mutation AltFileUpdate($file: FileUpdateInput!) {
    fileUpdate(file: $file) {
      file { id alt }
      userErrors { field message }
    }
  }`;
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/graphql.json`,
    {
      method: 'POST',
      headers: restHeaders(config),
      body: JSON.stringify({ query: mutation, variables: { file: { id: fileId, alt } } }),
    },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    throw new ShopifyAltError(
      'shopify_file_update_failed',
      `Shopify fileUpdate 失敗（HTTP ${response.status}）`,
      response.status,
    );
  }
  const data = asRecord(payload.data);
  const result = asRecord(data?.fileUpdate);
  const userErrors = Array.isArray(result?.userErrors) ? result.userErrors : [];
  if (userErrors.length > 0) {
    const message = userErrors
      .map((item) => asString(asRecord(item)?.message, 'fileUpdate error'))
      .join('；');
    throw new ShopifyAltError('shopify_file_update_rejected', `Shopify 拒絕更新 ALT：${message}`, 422);
  }
  const file = asRecord(result?.file);
  return asString(file?.alt);
}

async function readFileAlt(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  fileId: string,
): Promise<{ ok: boolean; alt: string; error: string }> {
  const query = `query AltFile($id: ID!) {
    node(id: $id) { ... on MediaImage { id alt } ... on GenericFile { id alt } }
  }`;
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/graphql.json`,
    {
      method: 'POST',
      headers: restHeaders(config),
      body: JSON.stringify({ query, variables: { id: fileId } }),
    },
  );
  if (!response.ok) return { ok: false, alt: '', error: `HTTP ${response.status}` };
  const payload = await readJson(response);
  const node = asRecord(asRecord(payload.data)?.node);
  if (!node) return { ok: false, alt: '', error: 'file_not_found' };
  return { ok: true, alt: asString(node.alt), error: '' };
}

function numericShopifyId(value: string): string {
  return String(value || '').split('/').pop() || '';
}

async function readProductImageAlt(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  productId: string,
  imageId: string,
): Promise<{ ok: boolean; alt: string; error: string }> {
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/products/${numericShopifyId(productId)}/images/${numericShopifyId(imageId)}.json?fields=id,alt`,
    { method: 'GET', headers: restHeaders(config) },
  );
  if (!response.ok) return { ok: false, alt: '', error: `HTTP ${response.status}` };
  const payload = await readJson(response);
  return { ok: true, alt: asString(asRecord(payload.image)?.alt), error: '' };
}

async function updateProductImageAlt(
  fetchImpl: typeof fetch,
  config: ShopifyAltConfig,
  productId: string,
  imageId: string,
  alt: string,
): Promise<string> {
  const imageNumeric = numericShopifyId(imageId);
  const response = await request(
    fetchImpl,
    `${baseUrl(config)}/admin/api/${apiVersion(config)}/products/${numericShopifyId(productId)}/images/${imageNumeric}.json`,
    {
      method: 'PUT',
      headers: restHeaders(config),
      body: JSON.stringify({ image: { id: Number(imageNumeric), alt } }),
    },
  );
  const payload = await readJson(response);
  if (!response.ok) {
    const message = asString(asRecord(payload.errors)?.alt?.[0]) || `HTTP ${response.status}`;
    throw new ShopifyAltError('shopify_product_image_update_failed', `更新商品圖 ALT 失敗：${message}`, response.status);
  }
  return asString(asRecord(payload.image)?.alt);
}

/**
 * 寫入單一項目的 ALT，並在寫入後立刻讀回（平台讀回與公開頁驗證要分開記錄）。
 * 只接受 preflight 已確定 mapping 的項目。
 *
 * `expectedCurrentAlt` 是 preflight 當下的 ALT：若平台現在不是這個值，代表
 * 分析後有人改過，回 `baseline_alt_mismatch` 且**不寫入**（PRD §4.1）。
 */
export async function writeShopifyAlt(input: {
  config: ShopifyAltConfig;
  pageUrl: string;
  imageUrl: string;
  mapping: ShopifyAltMapping;
  alt: string;
  expectedCurrentAlt?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; readback_alt: string; readback_status: 'matched' | 'mismatch' | 'failed'; error: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const { config, mapping } = input;
  if (mapping.mapping_status !== 'mapped') {
    return { ok: false, readback_alt: '', readback_status: 'failed', error: 'mapping_not_ready' };
  }
  const expected = input.expectedCurrentAlt == null ? null : String(input.expectedCurrentAlt);
  const baselineMismatch = (current: string) => ({
    ok: false,
    readback_alt: current,
    readback_status: 'mismatch' as const,
    error: 'baseline_alt_mismatch',
  });

  try {
    if (mapping.mapping_method === 'shopify_product_media') {
      const [productId, mediaId] = String(mapping.external_object_id || '').split('|');
      if (!productId || !mediaId) {
        return { ok: false, readback_alt: '', readback_status: 'failed', error: 'invalid_product_media_mapping' };
      }
      if (expected != null) {
        const current = await readProductImageAlt(fetchImpl, config, productId, mediaId);
        if (!current.ok) {
          return { ok: false, readback_alt: '', readback_status: 'failed', error: current.error };
        }
        if (current.alt.trim() !== expected.trim()) return baselineMismatch(current.alt);
      }
      const readback = await updateProductImageAlt(fetchImpl, config, productId, mediaId, input.alt);
      const matched = readback.trim() === input.alt.trim();
      return {
        ok: matched,
        readback_alt: readback,
        readback_status: matched ? 'matched' : 'mismatch',
        error: matched ? '' : 'readback_mismatch',
      };
    }

    if (mapping.mapping_method === 'shopify_file') {
      if (expected != null) {
        const current = await readFileAlt(fetchImpl, config, mapping.external_object_id);
        if (!current.ok) {
          return { ok: false, readback_alt: '', readback_status: 'failed', error: current.error };
        }
        if (current.alt.trim() !== expected.trim()) return baselineMismatch(current.alt);
      }
      const readback = await updateFileAlt(fetchImpl, config, mapping.external_object_id, input.alt);
      const matched = readback.trim() === input.alt.trim();
      return {
        ok: matched,
        readback_alt: readback,
        readback_status: matched ? 'matched' : 'mismatch',
        error: matched ? '' : 'readback_mismatch',
      };
    }

    if (mapping.mapping_method === 'shopify_article_body' || mapping.mapping_method === 'shopify_page_body') {
      const isArticle = mapping.mapping_method === 'shopify_article_body';
      const resource = isArticle ? 'articles' : 'pages';
      const key = isArticle ? 'article' : 'page';
      const readResponse = await request(
        fetchImpl,
        `${baseUrl(config)}/admin/api/${apiVersion(config)}/${resource}/${encodeURIComponent(mapping.external_object_id)}.json?fields=id,body_html`,
        { method: 'GET', headers: restHeaders(config) },
      );
      if (!readResponse.ok) {
        throw new ShopifyAltError(
          'shopify_read_failed',
          `讀取 ${isArticle ? 'article' : 'page'} 失敗（HTTP ${readResponse.status}）`,
          readResponse.status,
        );
      }
      const readPayload = await readJson(readResponse);
      const bodyHtml = asString(asRecord(readPayload[key])?.body_html);
      if (!bodyHtml) {
        throw new ShopifyAltError('shopify_body_missing', '讀不到頁面／文章正文，無法安全更新 ALT');
      }

      const edit = replaceHtmlImageAlt(bodyHtml, input.imageUrl, mapping.node_index, input.alt);
      if (!edit.ok) {
        return { ok: false, readback_alt: '', readback_status: 'failed', error: edit.error };
      }
      if (expected != null && edit.before_alt.trim() !== expected.trim()) {
        return baselineMismatch(edit.before_alt);
      }
      if (isArticle) {
        await updateArticleBody(fetchImpl, config, mapping.external_object_id, edit.html);
      } else {
        await updatePageBody(fetchImpl, config, mapping.external_object_id, edit.html);
      }

      const verifyResponse = await request(
        fetchImpl,
        `${baseUrl(config)}/admin/api/${apiVersion(config)}/${resource}/${encodeURIComponent(mapping.external_object_id)}.json?fields=id,body_html`,
        { method: 'GET', headers: restHeaders(config) },
      );
      const verifyPayload = await readJson(verifyResponse);
      const verifyHtml = asString(asRecord(verifyPayload[key])?.body_html);
      const verifyImages = findHtmlImages(verifyHtml).filter(
        (item) => sameShopifyImage(item.src, input.imageUrl),
      );
      const readback = verifyImages[Math.min(mapping.node_index, verifyImages.length - 1)]?.alt ?? '';
      const matched = readback.trim() === input.alt.trim();
      return {
        ok: matched,
        readback_alt: readback,
        readback_status: matched ? 'matched' : 'mismatch',
        error: matched ? '' : 'readback_mismatch',
      };
    }

    return { ok: false, readback_alt: '', readback_status: 'failed', error: 'unsupported_mapping' };
  } catch (error) {
    return {
      ok: false,
      readback_alt: '',
      readback_status: 'failed',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 平台讀回（verify_sync 用）：只讀，不寫。 */
export async function readShopifyAlt(input: {
  config: ShopifyAltConfig;
  pageUrl: string;
  imageUrl: string;
  mapping: ShopifyAltMapping;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; alt: string; error: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const { config, mapping } = input;
  try {
    if (mapping.mapping_method === 'shopify_product_media') {
      const [productId, mediaId] = String(mapping.external_object_id || '').split('|');
      if (!productId || !mediaId) return { ok: false, alt: '', error: 'invalid_product_media_mapping' };
      return await readProductImageAlt(fetchImpl, config, productId, mediaId);
    }

    if (mapping.mapping_method === 'shopify_file') {
      return await readFileAlt(fetchImpl, config, mapping.external_object_id);
    }

    const isArticle = mapping.mapping_method === 'shopify_article_body';
    const resource = isArticle ? 'articles' : 'pages';
    const key = isArticle ? 'article' : 'page';
    const response = await request(
      fetchImpl,
      `${baseUrl(config)}/admin/api/${apiVersion(config)}/${resource}/${encodeURIComponent(mapping.external_object_id)}.json?fields=id,body_html`,
      { method: 'GET', headers: restHeaders(config) },
    );
    if (!response.ok) return { ok: false, alt: '', error: `HTTP ${response.status}` };
    const payload = await readJson(response);
    const bodyHtml = asString(asRecord(payload[key])?.body_html);
    const images = findHtmlImages(bodyHtml).filter(
      (item) => sameShopifyImage(item.src, input.imageUrl),
    );
    const matched = images[Math.min(mapping.node_index, images.length - 1)];
    return { ok: Boolean(matched), alt: matched?.alt || '', error: matched ? '' : 'image_not_found' };
  } catch (error) {
    return { ok: false, alt: '', error: error instanceof Error ? error.message : String(error) };
  }
}
