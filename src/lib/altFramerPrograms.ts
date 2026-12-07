/**
 * ALT Pilot · Framer Plugin API 程式（純字串與解析）
 *
 * 為什麼獨立成純模組：Framer 的 exec 程式只能在真實專案內執行，
 * 但「程式長什麼樣、回傳怎麼解析、圖片怎麼對應到節點」都可以在 Node 測試，
 * 不必連 Framer 就能驗證映射與衝突邏輯。
 *
 * 寫入方式依照官方 Plugin API：
 *   imageNode.backgroundImage.cloneWithAttributes({ altText }) → node.setAttributes(...)
 * 任何一步不支援就回報 unsupported／ambiguous，不猜測節點。
 */

import { normalizeAssetUrl } from './altUrl.ts';
import { normalizeForCompare } from './altText.ts';
import type { AltPlatformMappingStatus, AltSyncMappingMethod } from './altTypes.ts';

const MAX_INVENTORY_NODES = 4000;

export interface AltFramerInventoryImage {
  nodeId: string;
  pagePath: string;
  nodeType: string;
  name: string;
  /** 正規化前的原始 URL（寫入時要比對）。 */
  url: string;
  altText: string;
  /** 是哪個屬性提供圖片（backgroundImage／fill／getAttribute…）。 */
  source: string;
  canCloneWithAttributes: boolean;
  canSetAttributes: boolean;
  /** MCP agent API 用 tree.patch(nodeId,{altText}) 寫入；舊 plugin API 用 cloneWithAttributes。 */
  writeMode: 'backgroundImage' | 'altText';
  canPatchAttributes: boolean;
}

export interface AltFramerInventory {
  ok: boolean;
  pages: Array<{ path: string; nodeId: string }>;
  images: AltFramerInventoryImage[];
  capabilities: Record<string, unknown> | null;
  warnings: string[];
  /** 診斷用：實際讀到哪些屬性、哪些 API 存在。 */
  probe: Record<string, unknown>;
  error: string;
}

export interface AltFramerMappingResult {
  mapping_status: AltPlatformMappingStatus;
  mapping_method: AltSyncMappingMethod;
  external_object_id: string;
  external_object_type: string;
  current_alt: string;
  note: string;
  image: AltFramerInventoryImage | null;
}

/** 只讀：列出頁面與所有可當圖片的節點，不改任何東西。 */
export function buildFramerAltInventoryProgram(options: {
  maxNodes?: number;
  includeProbe?: boolean;
  /** 只掃這些頁面路徑（正規化後比較）；空陣列＝全部頁面。 */
  pagePaths?: string[];
} = {}): string {
  const maxNodes = Math.max(50, Math.min(MAX_INVENTORY_NODES, options.maxNodes ?? MAX_INVENTORY_NODES));
  const includeProbe = options.includeProbe !== false;
  const pageFilter = Array.isArray(options.pagePaths)
    ? options.pagePaths.map((path) => normalizePath(path)).filter(Boolean).slice(0, 20)
    : [];
  return `const limits = { maxNodes: ${maxNodes}, pageFilter: ${JSON.stringify(pageFilter)} };
const { tree } = api;
function normUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return (url.hostname.toLowerCase().replace(/^www\\./, "") + decodeURIComponent(url.pathname)).replace(/\\/{2,}/g, "/");
  } catch {
    return value.split("?")[0].split("#")[0];
  }
}
function normPath(raw) {
  const value = String(raw || "/").trim().split("?")[0].split("#")[0];
  if (!value) return "/";
  const withLead = value.startsWith("/") ? value : "/" + value;
  return withLead.length > 1 ? withLead.replace(/\\/+$/, "") : "/";
}
function assetOf(node) {
  const candidates = [];
  const nodeAlt = typeof node.altText === "string" ? node.altText : "";
  const push = (value, source) => {
    if (value === undefined || value === null) return;
    candidates.push({ value, source });
  };
  try { push(node.backgroundImage, "backgroundImage"); } catch (error) {}
  try { push(node.image, "image"); } catch (error) {}
  try { push(node.fill, "fill"); } catch (error) {}
  try {
    if (typeof node.getAttribute === "function") {
      push(node.getAttribute("backgroundImage"), "getAttribute:backgroundImage");
      push(node.getAttribute("fill"), "getAttribute:fill");
    }
  } catch (error) {}
  let attrs = null;
  try { attrs = typeof node.getAttributes === "function" ? node.getAttributes() : null; } catch (error) {}
  if (attrs && typeof attrs === "object") {
    push(attrs.backgroundImage, "attrs.backgroundImage");
    push(attrs.image, "attrs.image");
    push(attrs.fill, "attrs.fill");
  }
  for (const entry of candidates) {
    const value = entry.value;
    if (typeof value === "string") {
      const url = value.trim();
      // MCP agent API exposes image fills as data:framer/asset-reference,... strings.
      if (!url || !/^(https?:\\/\\/|data:framer\\/asset-reference)/i.test(url)) continue;
      return {
        url,
        altText: nodeAlt,
        source: entry.source,
        writeMode: "altText",
        canCloneWithAttributes: false,
        canPatchAttributes: typeof tree.patch === "function",
        keys: [],
      };
    }
    if (!value || typeof value !== "object") continue;
    const url = String(value.url || value.src || value.assetUrl || value.srcset || "").trim();
    if (!url || !/^https?:\\/\\//i.test(url)) continue;
    const alt = typeof value.altText === "string"
      ? value.altText
      : (typeof value.alt === "string" ? value.alt : nodeAlt);
    return {
      url,
      altText: alt,
      source: entry.source,
      writeMode: "backgroundImage",
      canCloneWithAttributes: typeof value.cloneWithAttributes === "function",
      canPatchAttributes: typeof tree.patch === "function",
      keys: Object.keys(value).slice(0, 24),
    };
  }
  return null;
}
const out = {
  ok: true,
  pages: [],
  images: [],
  capabilities: null,
  warnings: [],
  probe: {},
};
try { out.capabilities = await api.getCapabilities(); } catch (error) { out.capabilities = null; }
const pages = tree.getNodesOfTypes("WebPageNode") || [];
const pageById = new Map();
for (const page of pages) {
  if (!page || !page.id) continue;
  const path = normPath(page.path || "/");
  if (limits.pageFilter.length > 0 && limits.pageFilter.indexOf(path) === -1) continue;
  pageById.set(page.id, path);
  out.pages.push({ path, nodeId: String(page.id), name: String(page.name || "") });
}
const walkState = { visited: 0, truncated: false, probed: 0, attrKeys: {}, sources: {}, withAsset: 0 };
function visit(nodeId, pagePath, depth) {
  if (walkState.visited >= limits.maxNodes) { walkState.truncated = true; return; }
  if (depth > 40) return;
  let node = null;
  try { node = tree.get(nodeId); } catch (error) { return; }
  if (!node) return;
  walkState.visited += 1;
  const type = String(node.type || "");
  const nodeName = String(node.name || "");
  if (${includeProbe ? 'walkState.probed < 40' : 'false'} && /image|fill|alt/i.test(Object.keys(node).join(","))) {
    walkState.probed += 1;
    for (const key of Object.keys(node)) {
      if (/image|fill|alt/i.test(key)) walkState.attrKeys[key] = true;
    }
  }
  const asset = assetOf(node);
  if (asset) {
    walkState.withAsset += 1;
    walkState.sources[asset.source] = (walkState.sources[asset.source] || 0) + 1;
    out.images.push({
      nodeId: String(node.id || nodeId),
      pagePath,
      nodeType: type,
      name: nodeName,
      url: asset.url,
      altText: asset.altText,
      source: asset.source,
      canCloneWithAttributes: asset.canCloneWithAttributes,
      canSetAttributes:
        asset.canPatchAttributes ||
        typeof node.setAttributes === "function" ||
        typeof node.setAttribute === "function",
      writeMode: asset.writeMode,
      canPatchAttributes: asset.canPatchAttributes,
      assetKeys: asset.keys,
    });
  }
  const children = Array.isArray(node.children) ? node.children : [];
  for (const child of children) {
    const childId = child && (child.id || child.nodeId);
    if (childId) visit(childId, pagePath, depth + 1);
  }
}
for (const [pageId, pagePath] of pageById.entries()) visit(pageId, pagePath, 0);
out.probe = {
  visitedNodes: walkState.visited,
  truncated: walkState.truncated,
  imagesFound: walkState.withAsset,
  assetSources: walkState.sources,
  nodeAttributeKeys: Object.keys(walkState.attrKeys),
  hasSetAttributes: typeof tree.patch === "function",
  treeMethods: typeof tree === "object" ? Object.keys(tree).filter((key) => typeof tree[key] === "function").slice(0, 40) : [],
};
if (walkState.truncated) out.warnings.push("節點數超過上限 " + limits.maxNodes + "，只掃到部分頁面。");
return out;`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBool(value: unknown): boolean {
  return value === true;
}

/** 解析 inventory 程式的回傳；容錯處理 MCP 包裝與缺欄位。 */
export function parseFramerAltInventory(payload: Record<string, unknown> | null | undefined): AltFramerInventory {
  const record = asRecord(payload) || {};
  const nested = asRecord(record.inventory) || record;
  const rawPages = Array.isArray(nested.pages) ? nested.pages : [];
  const rawImages = Array.isArray(nested.images) ? nested.images : [];

  const pages = rawPages
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const nodeId = asString(row.nodeId);
      const path = asString(row.path, '/');
      if (!nodeId) return null;
      return { path, nodeId, name: asString(row.name) };
    })
    .filter((item): item is { path: string; nodeId: string; name: string } => item !== null);

  const images = rawImages
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const nodeId = asString(row.nodeId);
      const url = asString(row.url);
      if (!nodeId || !url) return null;
      return {
        nodeId,
        pagePath: asString(row.pagePath, '/'),
        nodeType: asString(row.nodeType),
        name: asString(row.name),
        url,
        altText: asString(row.altText),
        source: asString(row.source, 'unknown'),
        canCloneWithAttributes: asBool(row.canCloneWithAttributes),
        canSetAttributes: asBool(row.canSetAttributes),
        writeMode: row.writeMode === 'altText' ? 'altText' : 'backgroundImage',
        canPatchAttributes: asBool(row.canPatchAttributes),
      };
    })
    .filter((item): item is AltFramerInventoryImage => item !== null);

  const capabilities = asRecord(nested.capabilities);

  return {
    ok: record.ok !== false,
    pages: pages.map(({ path, nodeId }) => ({ path, nodeId })),
    images,
    capabilities: capabilities || null,
    warnings: Array.isArray(nested.warnings) ? nested.warnings.map((item) => String(item)) : [],
    probe: asRecord(nested.probe) || {},
    error: asString(record.error),
  };
}

export interface AltFramerMatchInput {
  imageUrl: string;
  /** 頁面上目前的 ALT；MCP agent API 的圖片節點可直接用 altText 精準對應。 */
  currentAlt?: string;
  /** 第幾個同 URL 實例（0 起）。 */
  occurrenceIndex: number;
  pagePath: string;
  /** 同一頁同 URL 的實例總數；用來判斷「多實例但節點不足」。 */
  sameUrlCount?: number;
}

function normalizePath(value: string): string {
  const raw = String(value || '/').trim().split('?')[0].split('#')[0];
  if (!raw) return '/';
  const withLead = raw.startsWith('/') ? raw : `/${raw}`;
  return withLead.length > 1 ? withLead.replace(/\/+$/, '') : '/';
}

/**
 * 把一個圖片實例對應到 Framer 節點。
 * 順序：同頁 → 同 URL → occurrence；任何不確定都回 ambiguous／unsupported。
 */
export function matchFramerInventoryImage(
  inventory: AltFramerInventory,
  input: AltFramerMatchInput,
): AltFramerMappingResult {
  const targetPath = normalizePath(input.pagePath);
  const targetAsset = normalizeAssetUrl(input.imageUrl);

  const mapImage = (image: AltFramerInventoryImage, note: string): AltFramerMappingResult => {
    if (image.pagePath && normalizePath(image.pagePath) !== targetPath) {
      return {
        mapping_status: 'ambiguous',
        mapping_method: 'none',
        external_object_id: image.nodeId,
        external_object_type: image.nodeType || 'FramerNode',
        current_alt: image.altText,
        note: `節點在頁面 ${image.pagePath}，與分析頁面 ${targetPath} 不同。`,
        image,
      };
    }
    if (image.writeMode === 'altText') {
      if (!image.canPatchAttributes) {
        return {
          mapping_status: 'unsupported',
          mapping_method: 'none',
          external_object_id: image.nodeId,
          external_object_type: image.nodeType || 'FramerNode',
          current_alt: image.altText,
          note: '這個節點沒有 tree.patch，無法寫入 altText。',
          image,
        };
      }
      return {
        mapping_status: 'mapped',
        mapping_method: 'framer_image_asset',
        external_object_id: image.nodeId,
        external_object_type: image.nodeType || 'FramerNode',
        current_alt: image.altText,
        note,
        image,
      };
    }
    if (!image.canSetAttributes) {
      return {
        mapping_status: 'unsupported',
        mapping_method: 'none',
        external_object_id: image.nodeId,
        external_object_type: image.nodeType || 'FramerNode',
        current_alt: image.altText,
        note: '這個節點沒有 setAttributes API，無法寫入 altText。',
        image,
      };
    }
    if (!image.canCloneWithAttributes) {
      return {
        mapping_status: 'ambiguous',
        mapping_method: 'none',
        external_object_id: image.nodeId,
        external_object_type: image.nodeType || 'FramerNode',
        current_alt: image.altText,
        note: `圖片來源屬性（${image.source}）沒有 cloneWithAttributes，無法安全複製後只改 altText；保留手動指引。`,
        image,
      };
    }
    return {
      mapping_status: 'mapped',
      mapping_method: 'framer_node_background_image',
      external_object_id: image.nodeId,
      external_object_type: image.nodeType || 'FramerNode',
      current_alt: image.altText,
      note,
      image,
    };
  };

  // MCP agent API 的圖片 fill 是 asset reference，不是公開圖片 URL；先用目前 ALT 精準對應。
  const currentAltKey = normalizeForCompare(input.currentAlt || '');
  if (currentAltKey) {
    const altMatches = inventory.images.filter(
      (image) =>
        normalizePath(image.pagePath) === targetPath &&
        normalizeForCompare(image.altText) === currentAltKey,
    );
    if (altMatches.length === 1) {
      return mapImage(
        altMatches[0],
        `Framer 節點 ${altMatches[0].nodeId}（${altMatches[0].source}；用目前 ALT 精準對應）`,
      );
    }
    if (altMatches.length > 1) {
      // 同一個 ALT 可能同時出現在 desktop／tablet／phone 等變體節點；
      // 寫入 base node（最短 id）後，Framer 會把變體同步。
      const base = [...altMatches].sort(
        (a, b) => a.nodeId.length - b.nodeId.length || a.nodeId.localeCompare(b.nodeId),
      )[0];
      return mapImage(
        base,
        `Framer 節點 ${base.nodeId}（同 ALT 有 ${altMatches.length} 個變體；寫入 base node，Framer 會同步變體）`,
      );
    }
  }

  const sameAsset = inventory.images.filter(
    (image) => normalizeAssetUrl(image.url) === targetAsset,
  );
  const samePage = sameAsset.filter((image) => normalizePath(image.pagePath) === targetPath);
  const pool = samePage.length > 0 ? samePage : sameAsset;

  if (pool.length === 0) {
    return {
      mapping_status: 'not_found',
      mapping_method: 'none',
      external_object_id: '',
      external_object_type: 'FramerNode',
      current_alt: '',
      note: currentAltKey
        ? 'Framer 專案內找不到目前 ALT 相同的節點；可能由 CMS、code component 或外部 iframe 提供。'
        : '這張圖在頁面上沒有目前 ALT，Framer MCP 無法用 altText 精準對應；不自動寫入。',
      image: null,
    };
  }

  const ordered = [...pool].sort((a, b) => a.nodeId.localeCompare(b.nodeId));
  const index = Math.max(0, Math.trunc(input.occurrenceIndex));
  if (index >= ordered.length) {
    return {
      mapping_status: 'ambiguous',
      mapping_method: 'none',
      external_object_id: '',
      external_object_type: 'FramerNode',
      current_alt: '',
      note: `同一 URL 在 Framer 只有 ${ordered.length} 個節點，但頁面有 ${input.sameUrlCount ?? index + 1} 個實例，無法唯一對應。`,
      image: null,
    };
  }

  return mapImage(ordered[index], `Framer 節點 ${ordered[index].nodeId}（${ordered[index].source}）`);
}

export interface AltFramerWriteItem {
  nodeId: string;
  expectedUrl: string;
  expectedAlt: string;
  alt: string;
}

/**
 * 寫入程式。每個節點都先驗 baseline（URL + 目前 alt），不同就回 baseline_mismatch，
 * 不會覆蓋別人在分析後做的修改。
 */
export function buildFramerAltWriteProgram(items: readonly AltFramerWriteItem[]): string {
  const spec = { items: items.slice(0, 100) };
  return `const spec = ${JSON.stringify(spec)};
const { tree } = api;
const branch = tree.createBranch({});
await tree.switchBranch(branch.id);
function normUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    return (url.hostname.toLowerCase().replace(/^www\\./, "") + decodeURIComponent(url.pathname)).replace(/\\/{2,}/g, "/");
  } catch {
    return value.split("?")[0].split("#")[0];
  }
}
function normAlt(raw) {
  return String(raw == null ? "" : raw).replace(/\\s+/g, " ").trim();
}
const results = [];
for (const item of spec.items) {
  const base = { nodeId: item.nodeId, ok: false, error: "", currentAlt: "", readbackAlt: null };
  try {
    const node = tree.get(item.nodeId);
    if (!node) { results.push({ ...base, error: "node_not_found" }); continue; }
    const currentAlt = typeof node.altText === "string" ? node.altText : "";
    const asset = node.backgroundImage;
    const fill = node.fill;
    const hasObjectBackground = asset && typeof asset === "object";
    const hasImageFill =
      (typeof fill === "string" && /^(data:framer\\/asset-reference|https?:\\/\\/)/i.test(fill)) ||
      (typeof node.altText === "string");

    if (hasObjectBackground) {
      const currentUrl = String(asset.url || asset.src || "");
      if (normUrl(currentUrl) !== normUrl(item.expectedUrl)) {
        results.push({ ...base, error: "baseline_url_mismatch", currentUrl });
        continue;
      }
      if (normAlt(currentAlt) !== normAlt(item.expectedAlt)) {
        results.push({ ...base, error: "baseline_alt_mismatch", currentAlt });
        continue;
      }
      if (typeof asset.cloneWithAttributes !== "function" || typeof node.setAttributes !== "function") {
        results.push({ ...base, error: "unsupported_api", currentAlt });
        continue;
      }
      const next = asset.cloneWithAttributes({ altText: item.alt });
      await node.setAttributes({ backgroundImage: next });
      let readbackAlt = null;
      try {
        const after = tree.get(item.nodeId);
        if (after && after.backgroundImage && typeof after.backgroundImage.altText === "string") {
          readbackAlt = after.backgroundImage.altText;
        }
      } catch (error) {}
      results.push({
        nodeId: item.nodeId,
        ok: readbackAlt === null ? true : normAlt(readbackAlt) === normAlt(item.alt),
        error: readbackAlt === null ? "" : (normAlt(readbackAlt) === normAlt(item.alt) ? "" : "readback_mismatch"),
        currentAlt,
        readbackAlt,
      });
      continue;
    }

    if (hasImageFill) {
      if (normAlt(currentAlt) !== normAlt(item.expectedAlt)) {
        results.push({ ...base, error: "baseline_alt_mismatch", currentAlt });
        continue;
      }
      if (typeof tree.patch !== "function") {
        results.push({ ...base, error: "unsupported_api", currentAlt });
        continue;
      }
      tree.patch(item.nodeId, { altText: item.alt });
      let readbackAlt = null;
      try {
        const after = tree.get(item.nodeId);
        if (after && typeof after.altText === "string") readbackAlt = after.altText;
      } catch (error) {}
      results.push({
        nodeId: item.nodeId,
        ok: readbackAlt === null ? true : normAlt(readbackAlt) === normAlt(item.alt),
        error: readbackAlt === null ? "" : (normAlt(readbackAlt) === normAlt(item.alt) ? "" : "readback_mismatch"),
        currentAlt,
        readbackAlt,
      });
      continue;
    }

    results.push({ ...base, error: "background_image_missing" });
  } catch (error) {
    results.push({ ...base, error: String((error && error.message) || error) });
  }
}
const baseBranchId = branch.baseId || "main";
const hasSuccess = results.some((result) => result.ok);
if (!hasSuccess) {
  try { await tree.switchBranch(baseBranchId); tree.deleteBranch(branch.id); } catch (error) {}
  return { ok: true, results };
}
let merged = null;
try {
  merged = await tree.mergeBranch(branch.id);
} catch (error) {
  return { ok: false, error: "branch_merge_failed: " + String((error && error.message) || error), results };
}
for (const result of results) {
  if (!result.ok) continue;
  const item = spec.items.find((entry) => entry.nodeId === result.nodeId);
  if (!item) continue;
  try {
    const after = tree.get(result.nodeId);
    const readback = after && typeof after.altText === "string" ? after.altText : null;
    result.readbackAlt = readback;
    result.ok = readback === null ? true : normAlt(readback) === normAlt(item.alt);
    result.error = readback === null || result.ok ? "" : "readback_mismatch";
  } catch (error) {}
}
return {
  ok: true,
  results,
  branch: { id: branch.id, title: branch.title },
  merged: merged ? { id: merged.id, title: merged.title } : null,
};`;
}

export interface AltFramerWriteResult {
  nodeId: string;
  ok: boolean;
  error: string;
  currentAlt: string;
  readbackAlt: string | null;
}

export function parseFramerAltWriteResult(
  payload: Record<string, unknown> | null | undefined,
): AltFramerWriteResult[] {
  const record = asRecord(payload) || {};
  const raw = Array.isArray(record.results) ? record.results : [];
  return raw
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const nodeId = asString(row.nodeId);
      if (!nodeId) return null;
      return {
        nodeId,
        ok: row.ok === true,
        error: asString(row.error),
        currentAlt: asString(row.currentAlt),
        readbackAlt: typeof row.readbackAlt === 'string' ? row.readbackAlt : null,
      };
    })
    .filter((item): item is AltFramerWriteResult => item !== null);
}

/** 讀回程式：只讀指定節點目前的背景圖 URL 與 altText（MCP agent API 的 altText 在節點上）。 */
export function buildFramerAltReadbackProgram(nodeIds: readonly string[]): string {
  const ids = nodeIds.slice(0, 100);
  return `const ids = ${JSON.stringify(ids)};
const { tree } = api;
const results = [];
for (const nodeId of ids) {
  try {
    const node = tree.get(nodeId);
    if (!node) { results.push({ nodeId, found: false }); continue; }
    const asset = node.backgroundImage || null;
    const fill = node.fill;
    const url = asset && typeof asset === "object"
      ? String(asset.url || asset.src || "")
      : (typeof fill === "string" ? fill : "");
    const altText = typeof node.altText === "string"
      ? node.altText
      : (asset && typeof asset === "object" && typeof asset.altText === "string" ? asset.altText : null);
    results.push({
      nodeId,
      found: true,
      url,
      altText,
    });
  } catch (error) {
    results.push({ nodeId, found: false, error: String((error && error.message) || error) });
  }
}
return { ok: true, results };`;
}

export interface AltFramerReadback {
  nodeId: string;
  found: boolean;
  url: string;
  altText: string | null;
  error: string;
}

export function parseFramerAltReadback(
  payload: Record<string, unknown> | null | undefined,
): AltFramerReadback[] {
  const record = asRecord(payload) || {};
  const raw = Array.isArray(record.results) ? record.results : [];
  return raw
    .map((item) => {
      const row = asRecord(item);
      if (!row) return null;
      const nodeId = asString(row.nodeId);
      if (!nodeId) return null;
      return {
        nodeId,
        found: row.found === true,
        url: asString(row.url),
        altText: typeof row.altText === 'string' ? row.altText : null,
        error: asString(row.error),
      };
    })
    .filter((item): item is AltFramerReadback => item !== null);
}

/** 由頁面 URL 取得 Framer 專案內的路徑（`/office-design`）。 */
export function framerPagePathOf(pageUrl: string): string {
  try {
    const url = new URL(pageUrl);
    return normalizePath(url.pathname || '/');
  } catch {
    return '/';
  }
}
