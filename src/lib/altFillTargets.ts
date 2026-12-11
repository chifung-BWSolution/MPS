/**
 * ALT Pilot · 批准後「要開哪個平台頁面」的純函式
 *
 * 只組 URL，不呼叫平台 API、不讀 token。批准當下用已載入的 run／site target／
 * 既有 preflight 映射即時決定：
 *   Shopify → https://{shop}.myshopify.com/admin（有 mapping 才到文章／頁面）
 *   Framer  → https://framer.com/projects/{id}（有 node id 才加 ?node=）
 *   其他    → 公開頁
 *
 * URL 一律只允許 http/https，且不接受帳密；避免把使用者輸入直接變成可執行連結。
 */

import type {
  AltGrokbotFillRoute,
  AltPlatform,
  AltPlatformMeta,
  AltRunRow,
  AltSiteTargetRow,
  AltSuggestionRow,
  AltSyncItemRow,
} from './altTypes.ts';
import { ALT_PLATFORM_LABELS } from './altTypes.ts';
import { hostMatches, hostOf, isHttpUrl } from './altUrl.ts';
import { normalizeFramerProjectId, normalizeShopifyShopDomain } from './altPlatformMeta.ts';

export type AltFillKind = 'shopify_admin' | 'framer_editor' | 'public_page' | 'unsupported';

export interface AltFillTarget {
  kind: AltFillKind;
  platform: AltPlatform;
  url: string;
  label: string;
  /** 是否已定位到具體文章／頁面／Framer 節點。 */
  exact: boolean;
  /** 給 UI tooltip／toast 的說明；fallback 時要說清楚原因。 */
  reason: string;
}

export interface AltFillHandoffItem {
  id: string;
  filename: string;
  alt: string;
  target: AltFillTarget;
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

/**
 * 決定這個 run 的實際平台：
 *   1. 已人工確認的 site target 優先。
 *   2. 公開 HTML 抽到的 platform_meta 比 alt_runs.platform 可靠；若兩者都有值，
 *      用 run.platform 做 tie-breaker（避免 Framer 站內嵌 Shopify 被誤判）。
 *   3. 都沒有才用分析時的 platform。
 */
export function inferAltFillPlatform(input: {
  siteTarget?: AltSiteTargetRow | null;
  runMeta?: AltPlatformMeta | null;
  runPlatform?: AltPlatform | null;
}): AltPlatform {
  const target = input.siteTarget;
  if (target?.platform && target.platform !== 'unknown') return target.platform;

  const hasShopify = Boolean(input.runMeta?.shopify_shop_domain);
  const hasFramer = Boolean(input.runMeta?.framer_site_id);
  if (hasShopify && hasFramer) {
    return input.runPlatform === 'shopify' ? 'shopify' : 'framer';
  }
  if (hasShopify) return 'shopify';
  if (hasFramer) return 'framer';
  return input.runPlatform && input.runPlatform !== 'unknown' ? input.runPlatform : 'unknown';
}

/**
 * 站點 target 是非同步載入的；切站／切 run 的瞬間可能還是上一個站點的 target。
 * 導航前一定要確認它屬於目前 run，否則會把 ALT 開到別的站後台。
 */
export function siteTargetForRun(
  target: AltSiteTargetRow | null,
  run: AltRunRow | null,
): AltSiteTargetRow | null {
  if (!target) return null;
  if (!run) return target;
  if (run.site_target_id && target.id === run.site_target_id) return target;
  if (run.site_id && target.site_id && target.site_id !== run.site_id) return null;
  // 舊 run 可能沒有 site_id；再用 host 對一次，避免把上一個站點的 target 用在這一頁。
  if (run.page_host) {
    const allowedHosts = Array.isArray(target.allowed_hosts) ? target.allowed_hosts : [];
    const hosts = [hostOf(target.canonical_url), ...allowedHosts].filter(Boolean);
    if (hosts.length > 0 && !hosts.some((host) => hostMatches(run.page_host, host))) return null;
  }
  return target;
}

function shopifyShopHost(
  target: AltSiteTargetRow | null | undefined,
  meta: AltPlatformMeta | null | undefined,
): string {
  for (const candidate of [target?.shopify_shop_domain, meta?.shopify_shop_domain]) {
    const host = normalizeShopifyShopDomain(candidate);
    if (host) return host;
  }
  return '';
}

type ShopifyResourceKind = 'article' | 'page' | 'file';

interface ShopifyMapping {
  kind: ShopifyResourceKind;
  id: string;
}

function shopifyMapping(
  suggestion: AltSuggestionRow | null | undefined,
  syncItem: AltSyncItemRow | null | undefined,
): ShopifyMapping | null {
  const type = String(syncItem?.external_object_type || '').trim();
  const method = String(syncItem?.mapping_method || suggestion?.mapping_method || '').trim();
  const id = String(syncItem?.external_object_id || suggestion?.external_object_id || '').trim();
  if (!type && !method) return null;

  if (/article/i.test(type) || method === 'shopify_article_body') {
    return { kind: 'article', id };
  }
  if (/page/i.test(type) || method === 'shopify_page_body') {
    return { kind: 'page', id };
  }
  if (/file/i.test(type) || method === 'shopify_file') {
    return { kind: 'file', id };
  }
  return null;
}

/** Shopify REST／GID 只取尾段數字；其他格式一律不猜。 */
function extractShopifyNumericId(raw: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  const gid = /gid:\/\/shopify\/[^/]+\/(\d+)/i.exec(value);
  if (gid?.[1]) return gid[1];
  return /^\d{1,20}$/.test(value) ? value : '';
}

function safeFramerProjectUrl(raw: unknown): string {
  const url = safeHttpUrl(raw);
  if (!url) return '';
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host !== 'framer.com' && !host.endsWith('.framer.com')) return '';
  } catch {
    return '';
  }
  return url;
}

function framerProjectBase(
  target: AltSiteTargetRow | null | undefined,
): string {
  const fromUrl = safeFramerProjectUrl(target?.framer_project_url);
  if (fromUrl) return fromUrl;
  const id = normalizeFramerProjectId(target?.framer_project_id);
  return id ? `https://framer.com/projects/${id}` : '';
}

/**
 * Framer editor deep link for a specific node.
 * `?node=` is the URL shape Framer uses when a layer is selected; if Framer
 * changes it, callers should still fall back to the project URL.
 */
export function framerEditorNodeUrl(
  projectUrlOrId: string,
  nodeId: string,
): string {
  const node = String(nodeId || '').trim();
  if (!node) return '';
  let base = String(projectUrlOrId || '').trim();
  if (!base) return '';
  if (!/^https?:\/\//i.test(base)) {
    const id = normalizeFramerProjectId(base);
    if (!id) return '';
    base = `https://framer.com/projects/${id}`;
  }
  const safe = safeFramerProjectUrl(base);
  if (!safe) return '';
  try {
    const url = new URL(safe);
    url.searchParams.set('node', node);
    return url.href;
  } catch {
    return '';
  }
}

function framerNodeId(
  suggestion: AltSuggestionRow | null | undefined,
  syncItem: AltSyncItemRow | null | undefined,
): string {
  const type = String(syncItem?.external_object_type || '').trim();
  const method = String(syncItem?.mapping_method || suggestion?.mapping_method || '').trim();
  const id = String(syncItem?.external_object_id || suggestion?.external_object_id || '').trim();
  if (type !== 'FramerNode' && method !== 'framer_node_background_image') return '';
  return /^[A-Za-z0-9_-]{1,80}$/.test(id) ? id : '';
}

function publicFallback(
  platform: AltPlatform,
  pageUrl: string,
  reason: string,
): AltFillTarget {
  if (!pageUrl) {
    return {
      kind: 'unsupported',
      platform,
      url: '',
      label: '找不到頁面',
      exact: false,
      reason: `${reason}；也沒有可用的公開頁 URL。`,
    };
  }
  return {
    kind: 'public_page',
    platform,
    url: pageUrl,
    label: '公開頁面',
    exact: false,
    reason,
  };
}

export function resolveAltFillTarget(input: {
  platform: AltPlatform;
  pageUrl: string;
  siteTarget?: AltSiteTargetRow | null;
  runMeta?: AltPlatformMeta | null;
  suggestion?: AltSuggestionRow | null;
  syncItem?: AltSyncItemRow | null;
}): AltFillTarget {
  const platform = input.platform || 'unknown';
  const pageUrl = safeHttpUrl(input.pageUrl);

  if (platform === 'shopify') {
    const shop = shopifyShopHost(input.siteTarget, input.runMeta);
    if (!shop) {
      return publicFallback(platform, pageUrl, '缺少 Shopify shop domain，無法開啟 Admin');
    }

    const adminBase = `https://${shop}/admin`;
    const mapping = shopifyMapping(input.suggestion, input.syncItem);
    if (mapping) {
      if (mapping.kind === 'file') {
        return {
          kind: 'shopify_admin',
          platform,
          url: `${adminBase}/settings/files`,
          label: 'Shopify 媒體庫',
          exact: false,
          reason: '個別 Shopify file URL 未經驗證，開媒體庫列表；用檔名搜尋。',
        };
      }
      const numericId = extractShopifyNumericId(mapping.id);
      if (numericId) {
        const isArticle = mapping.kind === 'article';
        return {
          kind: 'shopify_admin',
          platform,
          url: `${adminBase}/${isArticle ? 'articles' : 'pages'}/${numericId}`,
          label: isArticle ? 'Shopify 文章編輯器' : 'Shopify 頁面編輯器',
          exact: true,
          reason: isArticle
            ? '已從 preflight 映射到具體文章。'
            : '已從 preflight 映射到具體頁面。',
        };
      }
    }

    return {
      kind: 'shopify_admin',
      platform,
      url: adminBase,
      label: 'Shopify Admin',
      exact: false,
      reason: '尚未有 preflight 映射，開 Admin 首頁；可用頁面 URL／檔名在後台搜尋。',
    };
  }

  if (platform === 'framer') {
    const project = framerProjectBase(input.siteTarget);
    if (!project) {
      return publicFallback(
        platform,
        pageUrl,
        '尚未在站點 target 對應 Framer project（公開 HTML 的 sites/<id> 不是 project id），開公開頁',
      );
    }

    const nodeId = framerNodeId(input.suggestion, input.syncItem);
    let url = project;
    if (nodeId) {
      try {
        const parsed = new URL(project);
        parsed.searchParams.set('node', nodeId);
        url = parsed.href;
      } catch {
        url = project;
      }
    }

    return {
      kind: 'framer_editor',
      platform,
      url,
      label: nodeId ? 'Framer 專案（已定位節點）' : 'Framer 專案',
      exact: Boolean(nodeId),
      reason: nodeId
        ? '已從 preflight 映射到 Framer node。'
        : '沒有 node ID，開專案首頁；用頁面名稱／檔名在圖層找。',
    };
  }

  return publicFallback(
    platform,
    pageUrl,
    `${ALT_PLATFORM_LABELS[platform] || platform} 暫不支援開啟後台編輯器`,
  );
}

function siteOrigin(pageUrl: string): string {
  const safe = safeHttpUrl(pageUrl);
  if (!safe) return '';
  try {
    return new URL(safe).origin;
  } catch {
    return '';
  }
}

/** 整個欄位本身就是一個 http(s) 網址才採用，避免從備註句子裡抽到無關連結。 */
function exactHttpUrl(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (!value || /\s/.test(value)) return '';
  return safeHttpUrl(value);
}

/**
 * GrokBot 要打開的編輯器，不是給人看的公開頁。
 * 已填的手動發佈網址或站點備註（整段就是網址）優先。
 * 其餘用各平台固定入口：WordPress 媒體庫、Shopify Admin、Framer 專案、
 * Webflow Dashboard、Readdy 已登入的專案首頁。
 */
export function resolveGrokbotEditorUrl(input: {
  platform: AltPlatform;
  pageUrl: string;
  siteTarget?: AltSiteTargetRow | null;
  runMeta?: AltPlatformMeta | null;
  suggestion?: AltSuggestionRow | null;
  syncItem?: AltSyncItemRow | null;
  manualPublishUrl?: string | null;
}): string {
  const override = exactHttpUrl(input.manualPublishUrl) || exactHttpUrl(input.siteTarget?.notes);
  if (override) return override;

  const target = resolveAltFillTarget(input);
  if (target.kind === 'shopify_admin' || target.kind === 'framer_editor') return target.url;

  const origin = siteOrigin(input.pageUrl);
  if (input.platform === 'wordpress' && origin) return `${origin}/wp-admin/upload.php?mode=list`;
  if (input.platform === 'webflow') return 'https://webflow.com/dashboard';
  if (input.platform === 'framer') return 'https://framer.com/projects';
  if (input.platform === 'readdy') return 'https://readdy.ai/';
  if (input.platform === 'shopify' && origin) return `${origin}/admin`;
  return target.url;
}

function grokbotFillInstruction(platform: AltPlatform, adminUrl: string): string {
  if (platform === 'wordpress' || /\/wp-admin(?:\/|$)/.test(adminUrl)) {
    return '這是 WordPress 媒體庫。用目前已登入的 Cookie 呼叫 /wp-json/wp/v2/media?search=檔名，以 source_url 對上檔名後，核對 alt_text 與 before_alt，再 POST /wp-json/wp/v2/media/{id} 寫入 alt_text。也可以點開附件，填替代文字後按更新。';
  }
  if (platform === 'shopify' || /\/admin(?:\/|$)/.test(adminUrl)) {
    return '這是 Shopify Admin。在媒體庫或對應文章／頁面用檔名找到圖片，核對目前 ALT 與 before_alt 後寫入 after。';
  }
  if (platform === 'framer' || /framer\.com\/projects/.test(adminUrl)) {
    return '這是 Framer。打開與這個網站網域對應的專案，用檔名或頁面找到圖片，核對目前 Alt 與 before_alt 後寫入。';
  }
  if (platform === 'webflow' || /webflow\.com\/dashboard/.test(adminUrl)) {
    return '這是 Webflow Dashboard。打開與這個網站網域對應的網站，到 Assets 用檔名找到圖片，核對目前 Alt 與 before_alt 後寫入。';
  }
  if (platform === 'readdy' || /readdy\.ai/.test(adminUrl)) {
    return '這是 Readdy。在左側專案列表打開與這個網站網域對應的專案，用 Selector 選到該圖片。若有 Alt 或替代文字欄，核對 before_alt 後寫入；不要換成另一張圖。';
  }
  return '打開 admin_url。它若是後台，用檔名找到圖片並核對 before_alt 後寫入 ALT。它若是公開頁，先點頁面上的編輯或 wp-admin 入口，進入已登入的編輯器再填。';
}

/** 剪貼簿只放 ALT 本身，讓使用者可以直接貼上；裝飾圖回空字串（alt=""）。 */
export function buildAltCopyText(alt: string | null | undefined, decorative = false): string {
  if (decorative) return '';
  return String(alt ?? '').trim();
}

/** 批次 handoff 的「複製全部」用 TSV；檔名與 ALT 內不能留 tab／換行。 */
export function buildAltHandoffTsv(items: readonly AltFillHandoffItem[]): string {
  return items
    .map(
      (item) =>
        `${item.filename.replace(/[\t\r\n]+/g, ' ')}\t${item.alt.replace(/[\t\r\n]+/g, ' ')}`,
    )
    .join('\n');
}

export interface GrokbotFillRouteDecision {
  route: AltGrokbotFillRoute;
  oauthProvider: 'framer' | 'shopify' | null;
  reason: string;
}

export interface GrokBotCloudFillItem {
  suggestion_id: string;
  filename: string;
  image_url: string;
  before_alt: string;
  after_alt: string;
  decorative: boolean;
}

export interface GrokBotCloudFillBody {
  context: string;
  event: 'alt_fill';
  platform: AltPlatform;
  page_url: string;
  admin_url: string;
  site_url: string;
  publish: boolean;
  items: GrokBotCloudFillItem[];
}

/** 交給雲端 Grok Bot routine webhook 的正文。`context` 是它和 routine 指令一起讀到的話。 */
export function buildGrokBotCloudFillBody(input: {
  platform: AltPlatform;
  pageUrl: string;
  adminUrl: string;
  siteUrl: string;
  publish: boolean;
  items: readonly GrokBotCloudFillItem[];
}): GrokBotCloudFillBody {
  const lines = input.items.map((item, index) => {
    const alt = item.decorative ? '' : item.after_alt;
    return `${index + 1}. ${item.filename || item.image_url} | before=${item.before_alt} | after=${alt} | id=${item.suggestion_id}`;
  });
  return {
    event: 'alt_fill',
    platform: input.platform,
    page_url: input.pageUrl,
    admin_url: input.adminUrl,
    site_url: input.siteUrl,
    publish: input.publish,
    items: input.items.map((item) => ({ ...item })),
    context: [
      `平台：${ALT_PLATFORM_LABELS[input.platform] || input.platform}。`,
      '用你雲端電腦上已經登入的同一個帳號操作這個網站的編輯器，把這些圖片的 ALT 填進去。可以呼叫編輯器工具，也可以像人一樣點開欄位後輸入。',
      `直接打開 admin_url：${input.adminUrl}`,
      grokbotFillInstruction(input.platform, input.adminUrl),
      '不要改用別的帳號，也不要使用呼叫端的本機電腦。',
      '寫入前核對畫面上的 ALT 與 before_alt 一致；不一致就跳過，不要覆蓋。',
      'decorative 為 true 時把 ALT 留空。',
      `publish=${input.publish ? 'true' : 'false'}。不要發布整個網站，除非 publish 為 true。`,
      ...lines,
    ].join('\n'),
  };
}

/**
 * 有已連接的 server-side credential 就先用 direct API，不再依賴本機 app／雲端電腦。
 * 沒有 credential 或有圖層問題時，才 fallback 到雲端 Grok Bot。
 */
export function resolveGrokbotFillRoute(input: {
  platform: AltPlatform;
  framerProjectConfigured: boolean;
  framerConnected: boolean;
  shopifyShopConfigured: boolean;
  shopifyCredentialConnected: boolean;
  workerOnline: boolean;
  enqueueOffline?: boolean;
}): GrokbotFillRouteDecision {
  if (input.platform === 'framer' && input.framerConnected && input.framerProjectConfigured) {
    return {
      route: 'framer_oauth_mcp',
      oauthProvider: null,
      reason: 'Framer OAuth 已連接，直接經 MCP 寫入 ALT，不需要本機 Grok Bot。',
    };
  }
  if (input.platform === 'shopify' && input.shopifyCredentialConnected && input.shopifyShopConfigured) {
    return {
      route: 'shopify_oauth_api',
      oauthProvider: null,
      reason: 'Shopify Admin API 已連接，直接寫入 ALT，不需要本機 Grok Bot。',
    };
  }
  const label = ALT_PLATFORM_LABELS[input.platform] || input.platform;
  return {
    route: 'grok_bot_cloud',
    oauthProvider: null,
    reason: `沒有可用的 server-side credential，已交給雲端 Grok Bot，用已登入的工作階段在${label}編輯器填入 ALT。`,
  };
}
