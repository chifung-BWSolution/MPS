import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  type FramerActiveMcpSession,
  type FramerConnectionRow,
  FramerMcpClient,
  blockFramerProjectReopen,
  connectSharedFramerMcp,
  corsHeaders,
  formatFramerSessionLimitError,
  framerProjectSessionKey,
  getFramerSessionOpenBlock,
  getValidFramerAccessToken,
  isFramerProjectSessionStaleError,
  isFramerSessionLimitError,
  isFramerTransportStaleError,
  jsonResponse,
  loadFramerConnection,
  markFramerSessionLimit,
  normalizeFramerSessionSlot,
  readCachedFramerSession,
  replaceSharedFramerTransport,
  requireUser,
  saveCachedFramerSession,
  supabaseAdmin,
  touchSharedFramerTransport,
  upsertFramerConnection,
} from "../_shared/framer-mcp.ts";
import {
  buildFramerPublishProgram,
  formatFramerPublishNote,
  readFramerPublishPayload,
  shouldPublishAfterSync,
  type FramerPublishResult,
} from "../../../src/lib/framerPublish.ts";
import {
  CODE_COMPONENTS,
  WIDGET_CONTROL_TITLES,
  buildCodeComponentForKind,
  normalizeChromeLocale,
  widgetControlProps,
  type CodeComponentBundle,
  type FooterWidgetSpec,
  type NavbarWidgetSpec,
  type SharedChromePresets,
  type WidgetSpec,
} from "../_shared/readdy-code-components.ts";

async function invokeFramer<T>(
  supabase: ReturnType<typeof supabaseAdmin>,
  accessToken: string,
  rowHolder: { row: FramerConnectionRow | null },
  run: (client: FramerMcpClient) => Promise<T>,
  options?: { retryTransport?: boolean; slot?: number },
): Promise<T> {
  const retryTransport = options?.retryTransport !== false;
  const slot = normalizeFramerSessionSlot(options?.slot ?? 0);
  let client = await connectSharedFramerMcp(supabase, accessToken, rowHolder.row, slot);
  const attempt = async (current: FramerMcpClient) => {
    const result = await run(current);
    await touchSharedFramerTransport(supabase, current.getSessionId(), slot);
    rowHolder.row = await loadFramerConnection(supabase);
    return result;
  };
  try {
    return await attempt(client);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isFramerSessionLimitError(msg)) {
      await markFramerSessionLimit(supabase);
      throw new Error(formatFramerSessionLimitError(msg));
    }
    if (!isFramerTransportStaleError(msg)) throw error;
    client = await replaceSharedFramerTransport(supabase, accessToken, slot);
    rowHolder.row = await loadFramerConnection(supabase);
    if (!retryTransport) throw error;
    try {
      return await attempt(client);
    } catch (retryError) {
      const retryMsg = retryError instanceof Error ? retryError.message : String(retryError);
      if (isFramerSessionLimitError(retryMsg)) {
        await markFramerSessionLimit(supabase);
        throw new Error(formatFramerSessionLimitError(retryMsg));
      }
      throw retryError;
    }
  }
}

type IrSection = {
  renderedScenes?: Partial<Record<"desktop" | "tablet" | "phone", unknown>>;
  id: string;
  step: number;
  name: string;
  sectionKind: string;
  framerType: "Stack" | "Grid" | "Frame";
  direction: "horizontal" | "vertical";
  gridSpan: string;
  columns: number;
  gap: number;
  padding: string;
  background: string;
  textColor: string;
  accentColor: string;
  elements: {
    badge?: string;
    heading?: string;
    brandSubtitle?: string;
    subheading?: string;
    paragraphs?: string[];
    buttons?: Array<{ label: string; variant?: string; href?: string }>;
    navLinks?: Array<string | { label: string; href?: string }>;
    logos?: string[];
    cards?: Array<{
      title: string;
      description: string;
      tag?: string;
      imageUrl?: string;
      tagline?: string;
      href?: string;
    }>;
    footerColumns?: Array<{ title: string; links: Array<{ label: string; href?: string }> }>;
    footerLead?: {
      tagline?: string;
      contactTitle?: string;
      contactLines?: Array<{ label: string; href?: string }>;
      quickTitle?: string;
      quickLinks?: Array<{ label: string; href?: string }>;
      company?: string;
    };
    imageUrl?: string;
    backgroundImage?: string;
    overlay?: string;
  };
  syncStatus?: string;
};

type IrPayload = {
  renderedPage?: { scenePath: string };
  sharedChrome?: SharedChromePresets;
  pageMeta?: {
    path: string;
    title: string;
    locale?: string;
    pageKind?: string;
    sourceFile?: string;
    framerPageNodeId?: string | null;
    framerBreakpointId?: string | null;
  };
  gridConfig: {
    desktop_width: number;
    container_max_width: number;
    columns: number;
    gutter: number;
  };
  designTokens: {
    colors: Record<string, string>;
    typography: { fontFamily: string; bodyFont?: string; h1Size: number; h2Size: number; bodySize: number };
  };
  sections: IrSection[];
};

function normalizeComparablePath(p: string): string {
  const s = String(p || "/").trim();
  if (!s || s === "/") return "/";
  const withLead = s.startsWith("/") ? s : `/${s}`;
  return withLead.replace(/\/+$/, "") || "/";
}

function extractProjectId(projectUrl: string): string {
  const clean = String(projectUrl || "").split(/[?#]/)[0].trim();
  const match = clean.match(/--([a-zA-Z0-9]+)/);
  if (match) return match[1];
  const parts = clean.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || clean;
}

function extractMcpText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";
  const content = (result as { content?: Array<{ text?: string }> }).content;
  if (Array.isArray(content)) {
    return content.map((item) => item?.text || "").filter(Boolean).join("\n");
  }
  return "";
}

type FramerWorkspacePayload = {
  id: string;
  name: string;
  role: string | null;
  plan: string | null;
  canCreate: boolean;
};

type FramerProjectPayload = {
  id: string;
  title: string;
  url: string;
  workspaceId: string | null;
  workspaceName: string | null;
  lastOpenedAt: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function unwrapToolRecord(result: unknown): Record<string, unknown> {
  assertMcpOk(result);
  const record = asRecord(result);
  if (!record) return {};
  const structured = asRecord(record.structuredContent);
  if (structured) return structured;
  const text = extractMcpText(result).trim();
  if (text.startsWith("{")) {
    try {
      const parsed = asRecord(JSON.parse(text));
      if (parsed) return parsed;
    } catch {
      // 文字結果不是 JSON
    }
  }
  return record;
}

function normalizeFramerWorkspaces(raw: Record<string, unknown>): FramerWorkspacePayload[] {
  const list = Array.isArray(raw.workspaces) ? raw.workspaces : [];
  const workspaces: FramerWorkspacePayload[] = [];
  for (const item of list) {
    const row = asRecord(item);
    if (!row) continue;
    const id = String(row.id || "").trim();
    const name = String(row.name || "").trim();
    if (!id || !name) continue;
    const permissions = Array.isArray(row.permissions) ? row.permissions.map((entry) => String(entry)) : [];
    workspaces.push({
      id,
      name,
      role: row.role ? String(row.role) : null,
      plan: row.plan ? String(row.plan) : null,
      canCreate: permissions.includes("create_project"),
    });
  }
  return workspaces;
}

function normalizeFramerProjects(raw: Record<string, unknown>): {
  projects: FramerProjectPayload[];
  nextCursor: string;
} {
  const list = Array.isArray(raw.projects) ? raw.projects : [];
  const projects: FramerProjectPayload[] = [];
  for (const item of list) {
    const row = asRecord(item);
    if (!row) continue;
    const id = String(row.id || "").trim();
    if (!id) continue;
    const workspace = asRecord(row.workspace);
    projects.push({
      id,
      title: String(row.title || id).trim() || id,
      url: String(row.url || `https://framer.com/projects/${id}`).trim(),
      workspaceId: workspace ? String(workspace.id || "").trim() || null : null,
      workspaceName: workspace ? String(workspace.name || "").trim() || null : null,
      lastOpenedAt: row.lastOpenedAt ? String(row.lastOpenedAt) : null,
    });
  }
  const nextCursor = typeof raw.nextCursor === "string" ? raw.nextCursor.trim() : "";
  return { projects, nextCursor };
}

function normalizeCreatedProject(
  raw: Record<string, unknown>,
  fallbackTitle: string,
  workspaceId: string,
): FramerProjectPayload {
  const nested = asRecord(raw.project) || raw;
  const id = String(nested.id || nested.projectId || "").trim();
  if (!id) throw new Error("Framer 沒有回傳新專案編號。");
  const workspace = asRecord(nested.workspace);
  return {
    id,
    title: String(nested.title || fallbackTitle).trim() || fallbackTitle,
    url: String(nested.url || `https://framer.com/projects/${id}`).trim(),
    workspaceId: (workspace ? String(workspace.id || "").trim() : "") || workspaceId,
    workspaceName: workspace ? String(workspace.name || "").trim() || null : null,
    lastOpenedAt: null,
  };
}

function extractSessionHandle(result: unknown): string | null {
  const queue: unknown[] = [result];
  const seen = new Set<unknown>();
  while (queue.length > 0 && seen.size < 40) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    if (typeof current === "string") {
      const match =
        current.match(/"session"\s*:\s*"([^"]+)"/) ||
        current.match(/Pass session\s+([A-Za-z0-9_-]+)/i);
      if (match?.[1]) return match[1];
      continue;
    }
    if (typeof current !== "object") continue;
    seen.add(current);
    const record = current as Record<string, unknown>;
    if (typeof record.session === "string" && record.session.trim()) return record.session.trim();
    for (const value of Object.values(record)) queue.push(value);
  }
  return null;
}

function assertMcpOk(result: unknown): void {
  if (!result || typeof result !== "object") return;
  const record = result as {
    isError?: boolean;
    error?: unknown;
    content?: Array<{ text?: string }>;
    structuredContent?: { error?: unknown; output?: { error?: unknown } };
    output?: { error?: unknown };
  };
  const nestedError = record.structuredContent?.output?.error ?? record.structuredContent?.error ?? record.output?.error ?? record.error;
  if (!record.isError && !nestedError) return;
  const detail = (nestedError ? String(nestedError) : "") || record.content?.map((item) => item.text || "").join(" ").trim();
  throw new Error(detail || "Framer MCP exec 失敗");
}

function extractExecPayload(result: unknown): Record<string, unknown> {
  const candidates: unknown[] = [];
  const push = (value: unknown) => {
    if (value !== undefined) candidates.push(value);
  };
  push(result);
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    push(record.structuredContent);
    push(record.output);
    const text = extractMcpText(result);
    if (text) {
      try {
        push(JSON.parse(text));
      } catch {
        // exec 文字結果不一定是 JSON
      }
    }
  }

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const record = candidate as Record<string, unknown>;
    const output = record.output;
    if (output && typeof output === "object") {
      const inner = (output as { result?: unknown }).result;
      if (inner && typeof inner === "object") return inner as Record<string, unknown>;
    }
    if ("pageId" in record || "sectionId" in record || typeof record.ok === "boolean") return record;
  }
  return {};
}

function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(String(color || "").trim());
  if (!match) return color;
  const hex = match[1];
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function normalizeFramerPadding(raw: string | undefined, fallback: string): string {
  const parts = String(raw || fallback).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} ${parts[1]} ${parts[0]} ${parts[1]}`;
  if (parts.length === 3) return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[1]}`;
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

function fontCandidates(name: string | undefined): string[] {
  const raw = String(name || "").trim();
  if (!raw) return [];
  const families: string[] = [];
  let quote = "";
  let current = "";
  for (const char of raw) {
    if (quote) {
      if (char === quote) quote = "";
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === ",") {
      const family = current.trim();
      if (family) families.push(family);
      current = "";
      continue;
    }
    current += char;
  }
  const last = current.trim();
  if (last) families.push(last);
  const generic = /^(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|emoji|cursive|fantasy|math|fangsong)$/i;
  const seen = new Set<string>();
  const concrete: string[] = [];
  for (const family of families) {
    const key = family.toLowerCase();
    if (generic.test(family) || seen.has(key)) continue;
    seen.add(key);
    concrete.push(family);
  }
  return concrete;
}

function usableFont(name: string | undefined): string | undefined {
  return fontCandidates(name)[0];
}

function cssTextLength(value: string | undefined): string | undefined {
  const length = String(value || "").trim();
  if (!length || length === "normal") return undefined;
  return length;
}

function isLightHex(color: string | undefined): boolean {
  const hex = String(color || "").trim();
  if (!hex.startsWith("#")) return false;
  const raw = hex.slice(1);
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 >= 0.62;
}

function looksLikeSourceCode(text: string): boolean {
  return /(?:className|onClick|onChange|onSubmit)\s*=|\bset[A-Z]\w*\(|=>\s*\{|<\/?[A-Za-z][^>\n]{0,80}>/.test(text);
}

function gridResponsive(columns: number): ResponsiveOverrides | undefined {
  if (columns <= 1) return undefined;
  const tabletColumns = columns >= 3 ? 2 : columns;
  const tablet = tabletColumns !== columns ? { gridColumnCount: tabletColumns } : undefined;
  const phone = columns >= 4
    ? { gridColumnCount: 2 }
    : {
        layout: "stack",
        stackDirection: "vertical",
        gap: "16px",
        width: "100%",
        height: "auto",
      };
  return { tablet, phone };
}

function framerLink(href: unknown): string | undefined {
  const url = String(href || "").trim();
  if (!url || url === "#") return undefined;
  if (url.startsWith("/") && !url.startsWith("//")) {
    const match = /^([^?#]+)([?#][\s\S]*)?$/.exec(url);
    if (match) {
      const cleanPath = match[1].replace(/\/+$/, "") || "/";
      return cleanPath + (match[2] || "");
    }
  }
  return url;
}

function readNavLink(link: unknown): { label: string; href?: string } {
  if (typeof link === "string") return { label: link };
  if (link && typeof link === "object") {
    const row = link as { label?: string; href?: string };
    return { label: String(row.label || ""), href: framerLink(row.href) };
  }
  return { label: "" };
}

function htmlTagForSection(kind: string): "header" | "nav" | "footer" | "section" {
  if (kind === "navbar") return "nav";
  if (kind === "footer") return "footer";
  return "section";
}

function compactAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null && value !== "") next[key] = value;
  }
  return next;
}

type ResponsiveOverrides = {
  tablet?: Record<string, unknown>;
  phone?: Record<string, unknown>;
};

type AppearSpec = { opacity: number; y: string; delay: number };

type FramerWriteOp = (
  | { op: "frame"; id: string; parent: string; attrs: Record<string, unknown>; responsive?: ResponsiveOverrides; appear?: AppearSpec }
  | { op: "text"; id: string; parent: string; attrs: Record<string, unknown>; responsive?: ResponsiveOverrides; appear?: AppearSpec; fontNames?: string[]; responsiveFonts?: Partial<Record<"tablet" | "phone", string[]>> }
  | { op: "image"; id: string; parent: string; url: string; attrs: Record<string, unknown>; responsive?: ResponsiveOverrides; appear?: AppearSpec }
  | { op: "widget"; id: string; parent: string; widget: WidgetSpec; widgetProps: Record<string, string | number | boolean>; attrs: Record<string, unknown>; responsive?: ResponsiveOverrides; appear?: AppearSpec }
) & { backgroundUrl?: string; replicaImages?: Partial<Record<"tablet" | "phone", string>> };

type FramerExecSpec = {
  stamp: string;
  pagePath: string;
  pageTitle: string;
  pageNodeId: string | null;
  desktopWidth: string;
  primaryColor: string | null;
  rendered?: boolean;
  flowRoots?: boolean;
  codeComponents?: Partial<Record<WidgetSpec["kind"], CodeComponentBundle>>;
  controlTitles?: Record<string, string | string[]>;
  pageGeometry?: Record<"desktop" | "tablet" | "phone", { height: number; background?: string }>;
  expectedMarkers?: string[];
  redundantPageTitle?: string;
  marker?: string;
  backgroundImage?: string | null;
  ops: FramerWriteOp[];
  sections?: Array<{ marker?: string; ops: FramerWriteOp[]; backgroundImage?: string | null }>;
};

type SceneLayout = {
  mode?: "stack" | "grid" | "absolute";
  clip?: boolean;
  direction?: "horizontal" | "vertical";
  columns?: number;
  tabletColumns?: number;
  phoneColumns?: number;
  gap?: string;
  padding?: string;
  width?: string;
  height?: string;
  measuredHeight?: string;
  maxWidth?: string;
  align?: "start" | "center" | "end";
  justify?: "start" | "center" | "end" | "space-between";
  position?: "relative" | "absolute" | "fixed";
  wrap?: boolean;
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
  zIndex?: number;
  minHeight?: string;
  columnSpan?: number;
};

type SceneStyle = {
  gradient?: string;
  fillImagePositionX?: "left" | "center" | "right";
  fillImagePositionY?: "top" | "center" | "bottom";
  lineHeight?: string;
  letterSpacing?: string;
  opacity?: number;
  background?: string;
  backgroundImage?: string;
  color?: string;
  border?: string;
  shadow?: string;
  radius?: string;
  fontSize?: string;
  fontWeight?: number;
  fontFamily?: string;
  textAlign?: "left" | "center" | "right" | "justify";
};

type SceneNode = {
  id: string;
  type: "section" | "stack" | "grid" | "text" | "image" | "widget";
  name?: string;
  text?: string;
  src?: string;
  htmlTag?: string;
  href?: string;
  widget?: WidgetSpec;
  appear?: AppearSpec;
  layout?: SceneLayout;
  style?: SceneStyle;
  children?: SceneNode[];
};

function isSceneNode(value: unknown): value is SceneNode {
  if (!value || typeof value !== "object") return false;
  const node = value as SceneNode;
  return typeof node.id === "string" &&
    (node.type === "section" || node.type === "stack" || node.type === "grid" || node.type === "text" || node.type === "image" || node.type === "widget");
}

function sceneTextWidth(text: string, parentKind: "grid" | "row" | "stack"): string {
  if (parentKind === "row" && text.length < 32) return "auto";
  return "1fr";
}

function sceneFrameWidth(node: SceneNode, parentKind: "grid" | "row" | "stack"): string {
  if (node.layout?.width) return node.layout.width;
  if (parentKind === "grid") return "1fr";
  if (parentKind === "row") {
    const textLength = (node.children || []).reduce((sum, child) => sum + String(child.text || "").length, 0);
    return textLength > 40 || (node.children?.length || 0) >= 3 ? "1fr" : "auto";
  }
  return "100%";
}

function buildNodeOps(
  scene: SceneNode,
  sectionId: string,
): { ops: FramerWriteOp[]; backgroundImage: string | null } {
  const stamp = Date.now().toString(36);
  const ops: FramerWriteOp[] = [];
  let seq = 0;
  const nextId = () => `sn${stamp}${seq++}`;

  const visit = (
    node: SceneNode,
    parent: string,
    parentKind: "grid" | "row" | "stack",
    isRoot: boolean,
    phoneFill: boolean,
  ) => {
    if (node.type === "text") {
      const text = String(node.text || "").trim();
      if (!text || looksLikeSourceCode(text)) return;
      ops.push({
        op: "text",
        id: nextId(),
        parent,
        attrs: compactAttrs({
          name: (node.name || text).slice(0, 48),
          text,
          width: sceneTextWidth(text, parentKind),
          textColor: node.style?.color,
          fontSize: node.style?.fontSize,
          fontWeight: node.style?.fontWeight,
          lineHeight: cssTextLength(node.style?.lineHeight),
          letterSpacing: cssTextLength(node.style?.letterSpacing),
          textAlignment: node.style?.textAlign,
          textWrap: node.htmlTag === "h1" ? "balance" : undefined,
          tag: node.href ? "a" : node.htmlTag,
          link: framerLink(node.href),
        }),
        fontNames: fontCandidates(node.style?.fontFamily),
        responsive: phoneFill ? { phone: { width: "100%" } } : undefined,
      });
      return;
    }

    if (node.type === "image") {
      if (!node.src) return;
      ops.push({
        op: "image",
        id: nextId(),
        parent,
        url: node.src,
        attrs: compactAttrs({
          name: (node.name || "Image").slice(0, 48),
          width: node.layout?.width || "100%",
          height: node.layout?.height || "auto",
          radius: node.style?.radius,
          overflow: "clip",
        }),
        responsive: phoneFill ? { phone: { width: "100%", height: "auto" } } : undefined,
      });
      return;
    }

    const columns = node.layout?.columns || 1;
    const childSpans = (node.children || []).map((child) => child.layout?.columnSpan || 0);
    const spanSum = childSpans.reduce((sum, span) => sum + span, 0);
    const spanRow = node.type === "grid"
      && columns > 1
      && childSpans.length > 1
      && childSpans.every((span) => span > 0)
      && spanSum === columns;
    if (spanRow) {
      for (const child of node.children || []) {
        const span = child.layout?.columnSpan || 1;
        child.layout = {
          ...(child.layout || {}),
          width: `${Math.round((span / columns) * 1000) / 10}%`,
        };
      }
    }
    const isGrid = node.type === "grid" && columns > 1 && !spanRow;
    const horizontal = spanRow || (!isGrid && node.layout?.direction === "horizontal");
    const absolute = node.layout?.position === "absolute";
    const fixed = isRoot && node.layout?.position === "fixed";
    const phoneColumns = node.layout?.phoneColumns;
    const tabletColumns = node.layout?.tabletColumns;
    let responsive: ResponsiveOverrides | undefined;
    let childPhoneFill = phoneFill;
    if (isGrid) {
      const resolvedPhone = phoneColumns ?? (columns >= 4 ? 2 : 1);
      const phone = resolvedPhone <= 1
        ? { layout: "stack", stackDirection: "vertical", gap: "16px", width: "100%", height: "auto" }
        : { gridColumnCount: resolvedPhone };
      const resolvedTablet = tabletColumns ?? (columns >= 3 ? 2 : columns);
      const tablet = resolvedTablet === columns
        ? undefined
        : resolvedTablet <= 1
          ? { layout: "stack", stackDirection: "vertical", gap: "16px", width: "100%", height: "auto" }
          : { gridColumnCount: resolvedTablet };
      responsive = { tablet, phone };
      childPhoneFill = resolvedPhone <= 1;
    } else if (spanRow || (horizontal && (node.children || []).some((child) => sceneFrameWidth(child, "row") === "1fr"))) {
      responsive = { phone: { stackDirection: "vertical", width: "100%", height: "auto", gap: "24px" } };
      childPhoneFill = true;
    } else if (horizontal && (node.children?.length || 0) > 6) {
      responsive = { tablet: { visible: false }, phone: { visible: false } };
    }
    if (phoneFill && !isRoot) {
      responsive = {
        tablet: responsive?.tablet,
        phone: { ...(responsive?.phone || {}), width: "100%", height: "auto" },
      };
    }

    const id = nextId();
    const distribute = node.layout?.justify === "space-between"
      ? "space-between"
      : node.layout?.justify === "center"
        ? "center"
        : "start";
    ops.push({
      op: "frame",
      id,
      parent,
      attrs: compactAttrs({
        name: (node.name || node.type).slice(0, 60),
        elementId: isRoot ? `readdy-${sectionId}` : `readdy-${sectionId}--${node.id}`,
        htmlTag: isRoot
          ? node.htmlTag === "header" || node.htmlTag === "nav" || node.htmlTag === "footer" ? node.htmlTag : "section"
          : undefined,
        layout: isGrid ? "grid" : "stack",
        stackDirection: isGrid ? undefined : horizontal ? "horizontal" : "vertical",
        stackAlignment: node.layout?.align,
        stackDistribution: distribute,
        gridColumnCount: isGrid ? columns : undefined,
        gridRowHeightType: isGrid ? "fit" : undefined,
        gridColumnMinWidth: isGrid ? (columns > 6 ? "0px" : "180px") : undefined,
        gap: distribute === "space-between" ? undefined : node.layout?.gap,
        width: absolute ? "100%" : isRoot ? "100%" : sceneFrameWidth(node, parentKind),
        height: node.layout?.height || "auto",
        maxWidth: isRoot ? undefined : node.layout?.maxWidth,
        padding: node.layout?.padding,
        minHeight: node.layout?.minHeight,
        fill: node.style?.background,
        border: node.style?.border,
        radius: node.style?.radius,
        overflow: "clip",
        position: fixed ? "fixed" : absolute ? "absolute" : node.layout?.position === "relative" ? "relative" : undefined,
        top: fixed ? "0px" : absolute ? node.layout?.top || "0px" : undefined,
        left: fixed ? "0px" : absolute ? node.layout?.left || "0px" : undefined,
        right: fixed ? "0px" : absolute ? node.layout?.right || "0px" : undefined,
        bottom: absolute ? node.layout?.bottom || "0px" : undefined,
        zIndex: fixed ? 5 : node.layout?.zIndex,
        link: framerLink(node.href),
      }),
      responsive,
    });

    const childKind = isGrid ? "grid" : horizontal ? "row" : "stack";
    for (const child of node.children || []) visit(child, id, childKind, false, childPhoneFill);
  };

  visit(scene, "$bp", "stack", true, false);
  return {
    ops,
    backgroundImage: scene.style?.backgroundImage || null,
  };
}

type ColorPalette = {
  surface: string;
  onSurface: string;
  overlay: string;
  muted: string;
};

function paletteFromTokens(colors?: Record<string, string>): ColorPalette {
  const bag = colors || {};
  return {
    surface: bag.surface || bag.background || "#F7F7F5",
    onSurface: bag.onSurface || bag.text || bag.foreground || "#1A1A1A",
    overlay: bag.overlay || "rgba(0, 0, 0, 0.45)",
    muted: bag.muted || "#F4F4F2",
  };
}

const PAGE_EXEC_CHAR_LIMIT = 180_000;
const PAGE_EXEC_SMALL_BATCH_CHAR_LIMIT = 90_000;

function isFlowLayout(node: SceneNode | undefined): boolean {
  if (
    !node ||
    node.type === "text" ||
    node.type === "image" ||
    node.type === "widget" ||
    (node.layout?.mode !== "stack" && node.layout?.mode !== "grid")
  ) {
    return false;
  }
  const children = (node.children || []).filter(isSceneNode);
  return children.some((child) => child.layout?.position !== "absolute" && child.layout?.position !== "fixed");
}

function canUseFlowRoots(
  sections: IrSection[],
  scenesById: Map<string, IrSection["renderedScenes"]>,
): boolean {
  const devices = ["desktop", "tablet", "phone"] as const;
  let hasAnyFlowScene = false;
  for (const section of sections) {
    const variants = scenesById.get(section.id);
    if (!variants) continue;
    for (const device of devices) {
      const node = variants[device];
      if (isSceneNode(node) && isFlowLayout(node)) {
        hasAnyFlowScene = true;
        break;
      }
    }
    if (hasAnyFlowScene) break;
  }
  if (!hasAnyFlowScene) return false;

  for (const device of devices) {
    const roots: SceneNode[] = [];
    for (const section of sections) {
      const node = scenesById.get(section.id)?.[device];
      if (!isSceneNode(node) || node.layout?.position === "fixed") continue;
      roots.push(node);
    }
    if (roots.length === 0) continue;
    let expectedTop: number | null = null;
    for (let i = 0; i < roots.length; i++) {
      const root = roots[i];
      if (root.layout?.width !== "100%") return false;
      const left = Number.parseFloat(root.layout?.left || "0");
      if (!Number.isFinite(left) || (Math.abs(left) > 2 && !root.layout?.maxWidth)) return false;
      const top = Number.parseFloat(root.layout?.top || "0");
      if (!Number.isFinite(top)) return false;
      if (i === 0) {
        if (top > 4) return false;
      } else if (expectedTop === null || Math.abs(top - expectedTop) > 4) {
        return false;
      }
      const rawHeight = root.layout?.measuredHeight || root.layout?.height || "";
      const height = Number.parseFloat(rawHeight);
      if (!Number.isFinite(height) || height < 0) return false;
      expectedTop = top + height;
    }
  }
  return true;
}

function buildRenderedOps(
  section: IrSection,
  absoluteRoots = false,
  stageWidths?: Record<"desktop" | "tablet" | "phone", string>,
): FramerWriteOp[] {
  const scenes = section.renderedScenes;
  if (!scenes) return [];
  const ops: FramerWriteOp[] = [];
  type Variants = Partial<Record<"desktop" | "tablet" | "phone", SceneNode>>;
  type DeviceFlows = Partial<Record<"desktop" | "tablet" | "phone", boolean>>;
  const devices = ["desktop", "tablet", "phone"] as const;
  const readVariants = <T>(values: Partial<Record<typeof devices[number], T>>) => {
    const result: Variants = {};
    for (const key of devices) if (isSceneNode(values[key])) result[key] = values[key] as SceneNode;
    return result;
  };
  const hasTextNode = (item: SceneNode | undefined): boolean =>
    Boolean(item && (item.type === "text" || (item.children || []).some(hasTextNode)));
  const isFullWidthNode = (item: SceneNode | undefined): boolean =>
    Boolean(item && item.layout?.width === "100%" && (!item.layout?.left || item.layout.left === "0px"));
  const variants = readVariants(scenes);
  const navWidthByDevice = { desktop: new Set<SceneNode>(), tablet: new Set<SceneNode>(), phone: new Set<SceneNode>() };
  const findNavLists = (node: SceneNode, root: boolean, fitNavWidth: Set<SceneNode>) => {
    const list = node.children?.length === 1 ? node.children[0] : undefined;
    if (node.htmlTag === "nav" && list && /^(ul|ol)$/.test(list.htmlTag || "") &&
      list.layout?.mode === "stack" && list.layout.direction === "horizontal" && list.layout.position === "relative" &&
      list.children?.length) {
      const links = list.children.flatMap((item) => {
        const link = item.children?.length === 1 ? item.children[0] : undefined;
        const label = link?.children?.length === 1 ? link.children[0] : undefined;
        return item.htmlTag === "li" && link?.htmlTag === "a" && link.href &&
          label?.type === "text" && label.text && !label.text.includes("\n") &&
          [item, link, label].every((layer) => layer.layout?.position === "relative")
          ? [[item, link, label]] : [];
      });
      if (links.length === list.children.length) {
        if (!root) fitNavWidth.add(node);
        fitNavWidth.add(list);
        for (const layers of links) for (const layer of layers) fitNavWidth.add(layer);
      }
    }
    for (const child of node.children || []) if (isSceneNode(child)) findNavLists(child, false, fitNavWidth);
  };
  for (const device of devices) {
    const root = variants[device];
    if (root) findNavLists(root, true, navWidthByDevice[device]);
  }
  const attributes = (node: SceneNode | undefined, root: boolean, parentIsFlow: boolean, device: typeof devices[number]): Record<string, unknown> => {
    if (!node) return { visible: false, ...(root ? { height: "0px" } : {}) };
    const style = node.style;
    const layout = node.layout;
    const isFlow = isFlowLayout(node);
    const isGrid = isFlow && layout?.mode === "grid" && (layout?.columns || 0) >= 2;
    const isStack = isFlow && !isGrid;
    const isFixed = layout?.position === "fixed";
    const isAbsolute = isFixed || (root ? (absoluteRoots && !isFixed) : (!parentIsFlow || layout?.position === "absolute"));
    const widgetKind = node.type === "widget" ? node.widget?.kind : undefined;
    const effectiveZ =
      widgetKind === "card-slider" || widgetKind === "marquee" || widgetKind === "nav-dropdown"
        ? Math.max(5, Number(layout?.zIndex) || 0)
        : (isFixed ? (layout?.zIndex ?? 50) : layout?.zIndex);
    const downgradedFlow =
      !isFlow &&
      node.type !== "text" &&
      node.type !== "image" &&
      node.type !== "widget" &&
      (layout?.mode === "stack" || layout?.mode === "grid");
    const resolvedHeight = downgradedFlow && layout?.height === "auto" && layout?.measuredHeight
      ? layout.measuredHeight
      : layout?.height;
    const geometry = {
      visible: true,
      position: isFixed ? "fixed" : isAbsolute ? "absolute" : "relative",
      width: navWidthByDevice[device].has(node) ? "auto" : layout?.width,
      height: resolvedHeight,
      maxWidth: !isAbsolute ? layout?.maxWidth : undefined,
      minHeight: downgradedFlow ? undefined : layout?.minHeight,
      zIndex: effectiveZ,
      opacity: style?.opacity,
      left: isAbsolute ? (isFixed ? layout?.left || "0px" : layout?.left) : undefined,
      top: isAbsolute ? (isFixed ? layout?.top || "0px" : layout?.top) : undefined,
      right: isFixed && layout?.width === "100%" ? "0px" : undefined,
    };
    if (node.type === "widget") {
      return compactAttrs(geometry);
    }
    if (node.type === "text") {
      const textLink = framerLink(node.href);
      return compactAttrs({
        ...geometry,
        text: node.text,
        textColor: style?.color,
        fontSize: style?.fontSize,
        fontWeight: style?.fontWeight,
        lineHeight: cssTextLength(style?.lineHeight),
        letterSpacing: cssTextLength(style?.letterSpacing),
        textAlignment: style?.textAlign,
        tag: textLink ? "a" : node.htmlTag,
        link: textLink,
      });
    }
    const link = framerLink(node.href);
    const gradientColors = style?.gradient?.match(/rgba?\([^)]*\)/g);
    const flowAttrs = isGrid
      ? {
          layout: "grid",
          gridColumnCount: layout?.columns,
          gridRowHeightType: "fit",
          gridColumnMinWidth: "0px",
          gap: layout?.gap,
          padding: layout?.padding,
        }
      : isStack
        ? {
            layout: "stack",
            stackDirection: layout?.direction || "vertical",
            stackAlignment: layout?.align || "start",
            stackDistribution: layout?.justify || "start",
            gap: layout?.justify === "space-between" ? undefined : layout?.gap,
            padding: layout?.padding,
          }
        : {};
    return compactAttrs({
      ...geometry,
      ...flowAttrs,
      fill: style?.background || gradientColors?.[Math.floor(gradientColors.length / 2)],
      fillImagePositionX: style?.fillImagePositionX,
      fillImagePositionY: style?.fillImagePositionY,
      border: style?.border,
      shadow: style?.shadow,
      radius: style?.radius,
      overflow: layout?.clip || node.type === "image" ? "clip" : undefined,
      link,
      htmlTag: link ? "a" : root && /^(nav|header|footer|main|article|section)$/.test(node.htmlTag || "") ? node.htmlTag : undefined,
    });
  };
  const visit = (variants: Variants, parent: string, root: boolean, parentFlows: DeviceFlows = {}) => {
    const node = variants.desktop || variants.tablet || variants.phone;
    if (!node) return;
    const id = `render-${section.id}-${ops.length}`;
    const asset = (item?: SceneNode) => {
      const value = item?.src || item?.style?.backgroundImage;
      return /^https:\/\//i.test(value || "") ? value : undefined;
    };
    const backgroundUrl = asset(node);
    const primaryNode = variants.desktop || node;
    const rootIsFlow = Boolean(root && isFlowLayout(primaryNode));
    const centerStage = Boolean(root && !rootIsFlow && stageWidths && isFullWidthNode(variants.desktop));
    const attrs: Record<string, unknown> = {
      ...attributes(primaryNode, root, Boolean(parentFlows.desktop), variants.desktop ? "desktop" : variants.tablet ? "tablet" : "phone"),
      ...(!variants.desktop ? attributes(undefined, root, Boolean(parentFlows.desktop), "desktop") : {}),
      ...(centerStage ? { layout: "stack", stackDirection: "vertical", stackAlignment: "center" } : {}),
      name: (node.name || node.text || node.type).slice(0, 60),
      ...(root ? { elementId: `readdy-${section.id}` } : {}),
    };
    const replica = (device: "tablet" | "phone") => {
      const variant = variants[device];
      const overrides = attributes(variant, root, Boolean(parentFlows[device] ?? parentFlows.desktop), device);
      if (!variant) return overrides;
      if ((attrs.fill || backgroundUrl) && !overrides.fill && !asset(variant)) overrides.fill = "rgba(0, 0, 0, 0)";
      if (attrs.fillImagePositionX && !overrides.fillImagePositionX) overrides.fillImagePositionX = "center";
      if (attrs.fillImagePositionY && !overrides.fillImagePositionY) overrides.fillImagePositionY = "center";
      if (attrs.radius && !overrides.radius) overrides.radius = "0px";
      if (attrs.border && !overrides.border) overrides.border = "0px solid rgba(0, 0, 0, 0)";
      if (attrs.shadow && !overrides.shadow) overrides.shadow = "none";
      if (attrs.overflow === "clip" && !overrides.overflow) overrides.overflow = "visible";
      if (attrs.zIndex !== undefined && overrides.zIndex === undefined) overrides.zIndex = 0;
      if (attrs.opacity !== undefined && overrides.opacity === undefined) overrides.opacity = 1;
      if (attrs.padding && !overrides.padding) overrides.padding = "0px";
      if (attrs.gap && !overrides.gap && overrides.stackDistribution !== "space-between") overrides.gap = "0px";
      if (attrs.maxWidth && !overrides.maxWidth) overrides.maxWidth = "100%";
      if (attrs.minHeight && !overrides.minHeight) overrides.minHeight = "0px";
      return overrides;
    };
    const responsive = {
      tablet: replica("tablet"),
      phone: replica("phone"),
    };
    if (node.type === "widget" && node.widget) {
      if (root && (node.widget.kind === "navbar" || node.widget.kind === "footer")) {
        const isNavbar = node.widget.kind === "navbar";
        const chromeAttrs = (variant: SceneNode | undefined, device: typeof devices[number]) => {
          if (!variant) return { visible: false, height: "0px" };
          const base = attributes(variant, true, Boolean(parentFlows[device] ?? parentFlows.desktop), device);
          return compactAttrs({
            ...base,
            layout: "stack",
            stackDirection: "vertical",
            width: "100%",
            height: "auto",
            overflow: isNavbar ? "visible" : "clip",
            ...(isNavbar ? {
              position: "fixed",
              top: "0px",
              left: "0px",
              right: "0px",
              zIndex: Math.max(5, Number(base.zIndex) || 0),
            } : {}),
            htmlTag: isNavbar ? "header" : "footer",
          });
        };
        const primaryChrome = chromeAttrs(primaryNode, variants.desktop ? "desktop" : variants.tablet ? "tablet" : "phone");
        ops.push({
          op: "frame",
          id,
          parent,
          attrs: {
            ...primaryChrome,
            ...(!variants.desktop ? { visible: false, height: "0px" } : {}),
            name: (node.name || (isNavbar ? "Site Navbar" : "Site Footer")).slice(0, 60),
            elementId: `readdy-${section.id}`,
          },
          responsive: {
            tablet: chromeAttrs(variants.tablet, "tablet"),
            phone: chromeAttrs(variants.phone, "phone"),
          },
        });
        ops.push({
          op: "widget",
          id: `${id}-inst`,
          parent: id,
          widget: node.widget,
          widgetProps: widgetControlProps(node.widget),
          attrs: {
            visible: true,
            position: "relative",
            width: "100%",
            height: "auto",
            name: isNavbar ? "ReaddyNavbar" : "ReaddyFooter",
          },
          responsive: {
            tablet: { visible: Boolean(variants.tablet) },
            phone: { visible: Boolean(variants.phone) },
          },
          ...(node.appear ? { appear: node.appear } : {}),
        });
        return;
      }
      ops.push({
        op: "widget",
        id,
        parent,
        widget: node.widget,
        widgetProps: widgetControlProps(node.widget),
        attrs,
        responsive,
        ...(node.appear ? { appear: node.appear } : {}),
      });
      return;
    }
    ops.push({
      op: node.type === "text" ? "text" : "frame",
      id, parent, attrs, responsive, backgroundUrl,
      ...(node.type === "text" ? {
        fontNames: fontCandidates(primaryNode.style?.fontFamily),
        responsiveFonts: {
          tablet: fontCandidates(variants.tablet?.style?.fontFamily),
          phone: fontCandidates(variants.phone?.style?.fontFamily),
        },
      } : {}),
      ...(node.appear ? { appear: node.appear } : {}),
      replicaImages: { tablet: asset(variants.tablet), phone: asset(variants.phone) },
    });
    const children = new Map<string, Variants>();
    for (const device of devices) {
      for (const child of variants[device]?.children || []) {
        if (!isSceneNode(child)) continue;
        const key = child.id + "/" + child.type + "/" + (child.htmlTag || "");
        const childVariants = children.get(key) || {};
        childVariants[device] = child;
        children.set(key, childVariants);
      }
    }
    if (centerStage && stageWidths && children.size > 0) {
      const backdropItems: Variants[] = [];
      const contentItems: Variants[] = [];
      for (const child of children.values()) {
        const primary = child.desktop || child.tablet || child.phone;
        const isBackdropWidget =
          primary?.type === "widget" &&
          (primary.widget?.kind === "carousel" || primary.widget?.kind === "card-slider" || primary.widget?.kind === "marquee");
        if (isFullWidthNode(primary) && !hasTextNode(primary) && (primary?.type !== "widget" || isBackdropWidget)) {
          backdropItems.push(child);
        } else {
          contentItems.push(child);
        }
      }
      for (const child of backdropItems) visit(child, id, false);
      if (contentItems.length > 0) {
        // Emit full-bleed backdrop strips for full-width colored bars (e.g. nav bars) so their fill spans 100%
        for (const child of contentItems) {
          const d = child.desktop;
          if (!d || !isFullWidthNode(d)) continue;
          const dFill = d.style?.background || d.style?.gradient?.match(/rgba?\([^)]*\)/g)?.[0];
          const dBgUrl = asset(d);
          if (!dFill && !dBgUrl) continue;
          const stripAttrs = (variant: SceneNode | undefined): Record<string, unknown> => {
            if (!variant || !isFullWidthNode(variant)) return { visible: false };
            const fill = variant.style?.background || variant.style?.gradient?.match(/rgba?\([^)]*\)/g)?.[0];
            return compactAttrs({
              visible: true,
              position: "absolute",
              left: "0px",
              top: variant.layout?.top || "0px",
              width: "100%",
              height: variant.layout?.height,
              fill,
              opacity: variant.style?.opacity,
            });
          };
          ops.push({
            op: "frame",
            id: `render-${section.id}-${ops.length}`,
            parent: id,
            attrs: { ...stripAttrs(d), name: `${(d.name || "Bar").slice(0, 40)} Backdrop` },
            responsive: {
              tablet: stripAttrs(child.tablet),
              phone: stripAttrs(child.phone),
            },
            backgroundUrl: dBgUrl,
            replicaImages: { tablet: asset(child.tablet), phone: asset(child.phone) },
          });
        }
        const stageId = `render-${section.id}-${ops.length}`;
        const stageDevice = (variant: SceneNode | undefined, width: string): Record<string, unknown> => {
          if (!variant) return { visible: false, height: "0px" };
          return compactAttrs({
            visible: true,
            position: "relative",
            width,
            height: variant.layout?.height,
            zIndex: 1,
          });
        };
        ops.push({
          op: "frame",
          id: stageId,
          parent: id,
          attrs: { ...stageDevice(variants.desktop || node, stageWidths.desktop), name: "Content Stage" },
          responsive: {
            tablet: stageDevice(variants.tablet, stageWidths.tablet),
            phone: stageDevice(variants.phone, stageWidths.phone),
          },
        });
        for (const child of contentItems) visit(child, stageId, false);
      }
      return;
    }
    const childFlows: DeviceFlows = {
      desktop: isFlowLayout(variants.desktop),
      tablet: variants.tablet ? isFlowLayout(variants.tablet) : isFlowLayout(variants.desktop),
      phone: variants.phone ? isFlowLayout(variants.phone) : isFlowLayout(variants.desktop),
    };
    for (const child of children.values()) visit(child, id, false, childFlows);
  };
  visit(variants, "$bp", true);
  return ops;
}

function mergeSharedChromeForSync(
  opsList: FramerWriteOp[],
  baseChrome?: SharedChromePresets,
): SharedChromePresets {
  const navbar: Record<string, NavbarWidgetSpec> = { ...(baseChrome?.navbar || {}) };
  const footer: Record<string, FooterWidgetSpec> = { ...(baseChrome?.footer || {}) };
  for (const op of opsList) {
    if (op.op !== "widget") continue;
    if (op.widget.kind === "navbar" && !op.widget.useSharedPreset) {
      const locale = normalizeChromeLocale(op.widget.locale);
      const existing = navbar[locale];
      navbar[locale] = {
        ...op.widget,
        locale,
        ...(existing?.customCss ? { customCss: existing.customCss } : {}),
      };
    } else if (op.widget.kind === "footer" && !op.widget.useSharedPreset) {
      const locale = normalizeChromeLocale(op.widget.locale);
      const existing = footer[locale];
      footer[locale] = {
        ...op.widget,
        locale,
        ...(existing?.customCss ? { customCss: existing.customCss } : {}),
      };
    }
  }
  return {
    ...(Object.keys(navbar).length > 0 ? { navbar } : {}),
    ...(Object.keys(footer).length > 0 ? { footer } : {}),
  };
}

function collectCodeComponents(
  opsList: FramerWriteOp[],
  sharedChrome?: SharedChromePresets,
): FramerExecSpec["codeComponents"] | undefined {
  const merged = mergeSharedChromeForSync(opsList, sharedChrome);
  const result: Partial<Record<WidgetSpec["kind"], CodeComponentBundle>> = {};
  let found = false;
  for (const op of opsList) {
    if (op.op !== "widget") continue;
    if (op.widget.kind === "navbar" || op.widget.kind === "footer") {
      const locale = normalizeChromeLocale(op.widget.locale);
      const hasPreset = Boolean(merged[op.widget.kind]?.[locale] || merged[op.widget.kind]?.default);
      if (hasPreset) {
        op.widgetProps = widgetControlProps({
          kind: op.widget.kind,
          locale,
          useSharedPreset: true,
        } as WidgetSpec);
      }
    }
    if (!result[op.widget.kind]) {
      result[op.widget.kind] = buildCodeComponentForKind(op.widget.kind, merged);
      found = true;
    }
  }
  return found ? result : undefined;
}

function bundleSection(
  section: IrSection,
  ir: IrPayload,
  index: number,
  legacyScene?: SceneNode | null,
  renderedScenes?: IrSection["renderedScenes"],
  absoluteRoots = false,
  useStageWidths = absoluteRoots,
  sharedChrome?: SharedChromePresets,
): { marker: string; ops: FramerWriteOp[]; backgroundImage: string | null } {
  const palette = paletteFromTokens(ir.designTokens?.colors);
  const font = usableFont(ir.designTokens?.typography?.fontFamily) || usableFont(ir.designTokens?.typography?.bodyFont);
  const stageWidths = useStageWidths
    ? { desktop: `${ir.gridConfig?.desktop_width || 1440}px`, tablet: "834px", phone: "390px" }
    : undefined;
  const effectiveChrome = sharedChrome || ir.sharedChrome;
  const locale = normalizeChromeLocale(ir.pageMeta?.locale);
  const built = renderedScenes
    ? { ops: buildRenderedOps({ ...section, renderedScenes }, absoluteRoots, stageWidths), backgroundImage: null }
    : legacyScene
      ? buildNodeOps(legacyScene, section.id)
      : buildSectionOps(section, ir.gridConfig, font, usableFont(ir.designTokens?.typography?.bodyFont), palette, effectiveChrome, locale);
  const prefix = `b${index}`;
  for (const op of built.ops) {
    op.id = prefix + op.id;
    if (op.parent !== "$bp") op.parent = prefix + op.parent;
  }
  return {
    marker: `readdy-${section.id}`,
    ops: built.ops,
    backgroundImage: built.backgroundImage,
  };
}

function buildSectionOps(
  section: IrSection,
  grid: IrPayload["gridConfig"],
  fontName: string | undefined,
  bodyFontName?: string,
  palette: ColorPalette = paletteFromTokens(),
  sharedChrome?: SharedChromePresets,
  locale = "default",
): { ops: FramerWriteOp[]; backgroundImage: string | null } {
  const stamp = Date.now().toString(36);
  const root = `sec${stamp}`;
  const inner = `in${stamp}`;
  const ops: FramerWriteOp[] = [];
  const el = section.elements || {};
  const gap = `${section.gap || grid.gutter || 16}px`;
  const horizontal = section.direction === "horizontal";
  const isNavbar = section.sectionKind === "navbar";
  const isHero = section.sectionKind === "hero";
  const isFooter = section.sectionKind === "footer";
  const isTransparentBg = String(section.background || "").trim().toLowerCase() === "transparent";
  const cardHeavy = Array.isArray(el.cards) && el.cards.length >= 3;
  const brandFill =
    !isHero &&
    !isNavbar &&
    (section.sectionKind !== "cta" || cardHeavy) &&
    Boolean(section.background) &&
    Boolean(section.accentColor) &&
    section.background.trim().toUpperCase() === section.accentColor.trim().toUpperCase();
  const effectiveBg = brandFill
    ? palette.surface
    : isNavbar && isTransparentBg
      ? isLightHex(section.textColor)
        ? palette.onSurface
        : palette.surface
      : section.background;
  const effectiveText =
    brandFill && (!section.textColor || isLightHex(section.textColor))
      ? palette.onSurface
      : section.textColor || (isLightHex(effectiveBg) ? palette.onSurface : palette.surface);
  const denseNav = isNavbar && Array.isArray(el.navLinks) && el.navLinks.length > 8;
  const containerMaxWidth = isNavbar
    ? Math.max(grid.container_max_width, (grid.desktop_width || 1440) - 48)
    : isHero
      ? Math.min(grid.container_max_width, 720)
      : grid.container_max_width;
  const sectionPadding = denseNav
    ? "12px 16px 12px 16px"
    : normalizeFramerPadding(section.padding, isNavbar ? "16px 24px 16px 24px" : "64px 32px 64px 32px");
  const headingFont = fontName || bodyFontName;
  const textFont = bodyFontName ? { fontName: bodyFontName } : headingFont ? { fontName: headingFont } : {};
  const headingFontAttr = headingFont ? { fontName: headingFont } : {};
  const lightSurface = isLightHex(effectiveBg) || effectiveBg === "transparent";
  const cardFill = lightSurface ? palette.muted : "rgba(255, 255, 255, 0.08)";

  if ((isNavbar || isFooter) && sharedChrome) {
    const chromeLocale = normalizeChromeLocale(locale);
    const existingPreset = isNavbar
      ? sharedChrome?.navbar?.[chromeLocale] || sharedChrome?.navbar?.default
      : sharedChrome?.footer?.[chromeLocale] || sharedChrome?.footer?.default;
    const inlineSpec: NavbarWidgetSpec | FooterWidgetSpec = isNavbar
      ? {
          kind: "navbar",
          locale: chromeLocale,
          brandName: el.heading || "Brand",
          brandSubtitle: el.brandSubtitle,
          brandHref: "/",
          items: (el.navLinks || []).map((raw) => {
            const parsed = readNavLink(raw);
            return { label: parsed.label, href: parsed.href || "#" };
          }),
          ctaLabel: el.buttons?.[0]?.label,
          ctaHref: el.buttons?.[0]?.href,
          secondaryCtaLabel: el.buttons?.[1]?.label,
          secondaryCtaHref: el.buttons?.[1]?.href,
          showDropdowns: false,
          showMobileMenu: Array.isArray(el.navLinks) && el.navLinks.length > 0,
          showCta: Boolean(el.buttons?.[0]?.label),
          showLangSwitcher: false,
          bgColor: effectiveBg,
          textColor: effectiveText,
          accentColor: section.accentColor,
          fontFamily: bodyFontName || fontName,
          brandFontFamily: headingFont,
          maxWidth: containerMaxWidth,
          height: 76,
          positionMode: "fixed",
        }
      : {
          kind: "footer",
          locale: chromeLocale,
          brandName: el.heading,
          brandHref: "/",
          tagline: el.footerLead?.tagline,
          contactTitle: el.footerLead?.contactTitle,
          contactLines: el.footerLead?.contactLines,
          quickTitle: el.footerLead?.quickTitle,
          quickLinks: el.footerLead?.quickLinks,
          columns: el.footerColumns && el.footerColumns.length > 0
            ? el.footerColumns
            : (Array.isArray(el.navLinks) && el.navLinks.length > 0
                ? [{ title: "Links", links: el.navLinks.map(readNavLink) }]
                : []),
          buttons: el.buttons,
          copyright: el.subheading,
          company: el.footerLead?.company,
          showBrand: Boolean(el.heading || el.footerLead?.tagline),
          showContact: Boolean(el.footerLead?.contactLines?.length),
          showColumns: Boolean(el.footerColumns?.length || el.footerLead?.quickLinks?.length || el.navLinks?.length),
          showCta: Boolean(el.buttons?.length),
          showBottomBar: Boolean(el.subheading || el.footerLead?.company),
          bgColor: effectiveBg,
          textColor: effectiveText,
          accentColor: section.accentColor,
          fontFamily: bodyFontName || fontName,
          headingFontFamily: headingFont,
          maxWidth: containerMaxWidth,
        };
    const widgetSpec: WidgetSpec = existingPreset
      ? ({ kind: isNavbar ? "navbar" : "footer", locale: chromeLocale, useSharedPreset: true } as WidgetSpec)
      : inlineSpec;
    ops.push({
      op: "frame",
      id: root,
      parent: "$bp",
      attrs: compactAttrs({
        name: section.name || (isNavbar ? "Site Navbar" : "Site Footer"),
        elementId: `readdy-${section.id}`,
        htmlTag: htmlTagForSection(section.sectionKind),
        layout: "stack",
        stackDirection: "vertical",
        width: "100%",
        height: "auto",
        overflow: isNavbar ? "visible" : "clip",
        position: isNavbar ? "fixed" : undefined,
        top: isNavbar ? "0px" : undefined,
        left: isNavbar ? "0px" : undefined,
        right: isNavbar ? "0px" : undefined,
        zIndex: isNavbar ? 5 : undefined,
      }),
    });
    ops.push({
      op: "widget",
      id: `${root}-inst`,
      parent: root,
      widget: widgetSpec,
      widgetProps: widgetControlProps(widgetSpec),
      attrs: {
        visible: true,
        position: "relative",
        width: "100%",
        height: "auto",
        name: isNavbar ? "ReaddyNavbar" : "ReaddyFooter",
      },
    });
    return { ops, backgroundImage: null };
  }

  ops.push({
    op: "frame",
    id: root,
    parent: "$bp",
    attrs: compactAttrs({
      name: section.name,
      elementId: `readdy-${section.id}`,
      htmlTag: htmlTagForSection(section.sectionKind),
      layout: "stack",
      stackDirection: "vertical",
      stackAlignment: "center",
      width: "100%",
      height: "auto",
      fill: effectiveBg,
      padding: sectionPadding,
      overflow: isNavbar ? "visible" : "clip",
      position: isNavbar ? "fixed" : undefined,
      top: isNavbar ? "0px" : undefined,
      left: isNavbar ? "0px" : undefined,
      right: isNavbar ? "0px" : undefined,
      zIndex: isNavbar ? 5 : undefined,
      minHeight: isHero ? "720px" : undefined,
      stackDistribution: isHero ? "center" : undefined,
      fillImagePositionX: isHero ? "center" : undefined,
      fillImagePositionY: isHero ? "top" : undefined,
    }),
    responsive: isHero
      ? {
          tablet: { minHeight: "640px", padding: "96px 24px 72px 24px" },
          phone: { minHeight: "560px", padding: "88px 16px 56px 16px" },
        }
      : isNavbar
        ? {
            tablet: { padding: "12px 20px 12px 20px" },
            phone: { padding: "12px 16px 12px 16px" },
          }
        : {
            tablet: { padding: "56px 24px 56px 24px" },
            phone: { padding: "48px 16px 48px 16px" },
          },
  });
  ops.push({
    op: "frame",
    id: inner,
    parent: root,
    attrs: compactAttrs({
      name: `Container_${containerMaxWidth}`,
      layout: "stack",
      stackDirection: horizontal ? "horizontal" : "vertical",
      stackAlignment: horizontal || isHero ? "center" : undefined,
      stackDistribution: horizontal ? "space-between" : "start",
      gap: horizontal ? (isNavbar ? (denseNav ? "8px" : "12px") : "16px") : gap,
      width: isHero ? "720px" : "100%",
      maxWidth: isHero ? "100%" : `${containerMaxWidth}px`,
      height: "auto",
    }),
    responsive: isNavbar
      ? {
          phone: {
            stackDirection: "vertical",
            stackDistribution: "center",
            stackAlignment: "center",
            gap: "12px",
            width: "100%",
            height: "auto",
          },
        }
      : undefined,
  });

  const pushText = (
    id: string,
    parent: string,
    text: string,
    attrs: Record<string, unknown>,
    hug = false,
    responsive?: ResponsiveOverrides,
    appearDelay?: number,
  ) => {
    if (looksLikeSourceCode(text)) return;
    ops.push({
      op: "text",
      id,
      parent,
      attrs: compactAttrs({
        text,
        width: hug ? "auto" : "1fr",
        ...textFont,
        ...attrs,
      }),
      responsive,
      ...(appearDelay === undefined
        ? {}
        : { appear: { opacity: 0, y: "18px", delay: appearDelay } }),
    });
  };

  let n = 0;
  const nextId = (prefix: string) => `${prefix}${stamp}${n++}`;

  if (section.sectionKind === "footer") {
    const lead = el.footerLead;
    const columns = Array.isArray(el.footerColumns) ? el.footerColumns.filter((column) => column.links?.length) : [];
    const top = nextId("ftop");
    ops.push({
      op: "frame",
      id: top,
      parent: inner,
      attrs: {
        name: "FooterTop",
        layout: "stack",
        stackDirection: "horizontal",
        stackAlignment: "start",
        gap: "40px",
        width: "100%",
        height: "auto",
      },
      responsive: {
        tablet: { stackDirection: "vertical", width: "100%", height: "auto", gap: "28px" },
        phone: { stackDirection: "vertical", width: "100%", height: "auto", gap: "24px" },
      },
    });
    const brandId = nextId("fbrand");
    ops.push({
      op: "frame",
      id: brandId,
      parent: top,
      attrs: {
        name: "FooterBrand",
        layout: "stack",
        stackDirection: "vertical",
        stackAlignment: "start",
        gap: "12px",
        width: "3fr",
        height: "auto",
      },
      responsive: { phone: { width: "100%" }, tablet: { width: "100%" } },
    });
    if (el.heading) {
      pushText(nextId("fh"), brandId, el.heading, {
        textColor: effectiveText,
        fontSize: "18px",
        fontWeight: 700,
        textAlignment: "left",
        ...headingFontAttr,
      }, true);
    }
    if (lead?.tagline) {
      pushText(nextId("ftag"), brandId, lead.tagline, {
        textColor: withAlpha(effectiveText, 0.72),
        fontSize: "14px",
        textAlignment: "left",
        width: "100%",
        maxWidth: "448px",
      });
    }
    const footerButtons = Array.isArray(el.buttons) ? el.buttons.filter((button) => button.label) : [];
    if (footerButtons.length > 0) {
      const actions = nextId("factions");
      ops.push({
        op: "frame",
        id: actions,
        parent: brandId,
        attrs: {
          name: "FooterActions",
          layout: "stack",
          stackDirection: "horizontal",
          stackAlignment: "center",
          gap: "12px",
          width: "100%",
          height: "auto",
        },
        responsive: { phone: { stackDirection: "vertical", width: "100%", stackAlignment: "start" } },
      });
      for (const button of footerButtons.slice(0, 2)) {
        const primary = button.variant !== "secondary";
        const buttonId = nextId("fbtn");
        ops.push({
          op: "frame",
          id: buttonId,
          parent: actions,
          attrs: compactAttrs({
            name: button.label,
            layout: "stack",
            stackDirection: "horizontal",
            stackAlignment: "center",
            width: "auto",
            height: "auto",
            fill: primary ? section.accentColor : undefined,
            border: primary ? undefined : `1px solid ${section.accentColor}`,
            radius: "8px",
            padding: "10px 18px 10px 18px",
            link: framerLink(button.href),
            htmlTag: framerLink(button.href) ? "a" : "button",
          }),
        });
        pushText(nextId("fbl"), buttonId, button.label, {
          textColor: primary ? "#FFFFFF" : section.accentColor,
          fontSize: "14px",
          fontWeight: 600,
        }, true);
      }
    }
    const writeLinkColumn = (
      parent: string,
      title: string | undefined,
      links: Array<{ label?: string; href?: string }>,
      width: string,
    ) => {
      if (!title && links.length === 0) return;
      const columnId = nextId("fcol");
      ops.push({
        op: "frame",
        id: columnId,
        parent,
        attrs: {
          name: title || "Links",
          layout: "stack",
          stackDirection: "vertical",
          stackAlignment: "start",
          gap: "8px",
          width,
          height: "auto",
        },
        responsive: { phone: { width: "100%" }, tablet: { width: "100%" } },
      });
      if (title) {
        pushText(nextId("fct"), columnId, title, {
          textColor: effectiveText,
          fontSize: "14px",
          fontWeight: 700,
          textAlignment: "left",
          ...headingFontAttr,
        }, true);
      }
      for (const link of links) {
        if (!link.label) continue;
        const href = framerLink(link.href);
        pushText(nextId("fcl"), columnId, link.label, compactAttrs({
          textColor: withAlpha(effectiveText, 0.78),
          fontSize: "13px",
          textAlignment: "left",
          width: "100%",
          tag: href ? "a" : undefined,
          link: href,
        }));
      }
    };
    writeLinkColumn(top, lead?.contactTitle, lead?.contactLines || [], "2fr");
    writeLinkColumn(top, lead?.quickTitle, lead?.quickLinks || [], "1fr");
    if (columns.length > 0) {
      const count = Math.min(columns.length, 6);
      const gridId = nextId("fcols");
      ops.push({
        op: "frame",
        id: gridId,
        parent: inner,
        attrs: {
          name: "FooterColumns",
          layout: "grid",
          gridColumnCount: count,
          gridRowHeightType: "fit",
          gridColumnMinWidth: count >= 5 ? "140px" : "180px",
          gap: "28px 24px",
          width: "100%",
          height: "auto",
        },
        responsive: gridResponsive(count),
      });
      for (const column of columns) writeLinkColumn(gridId, column.title, column.links || [], "1fr");
    } else if (Array.isArray(el.navLinks) && el.navLinks.length > 0) {
      writeLinkColumn(inner, undefined, el.navLinks.map(readNavLink), "100%");
    }
    if (el.subheading || lead?.company) {
      const bar = nextId("fbar");
      ops.push({
        op: "frame",
        id: bar,
        parent: inner,
        attrs: {
          name: "FooterBar",
          layout: "stack",
          stackDirection: "horizontal",
          stackAlignment: "center",
          stackDistribution: "space-between",
          width: "100%",
          height: "auto",
          padding: "16px 0px 0px 0px",
        },
        responsive: { phone: { stackDirection: "vertical", stackAlignment: "start", gap: "8px" } },
      });
      if (el.subheading) {
        pushText(nextId("fcopy"), bar, el.subheading, {
          textColor: withAlpha(effectiveText, 0.62),
          fontSize: "12px",
        }, true);
      }
      if (lead?.company) {
        pushText(nextId("fco"), bar, lead.company, {
          textColor: withAlpha(effectiveText, 0.62),
          fontSize: "12px",
        }, true);
      }
    }
    return { ops, backgroundImage: null };
  }

  if (el.badge) {
    const badge = nextId("badge");
    ops.push({
      op: "frame",
      id: badge,
      parent: inner,
      attrs: compactAttrs({
        name: `${section.name} Badge`,
        layout: "stack",
        stackDirection: "horizontal",
        stackAlignment: "center",
        width: "auto",
        height: "auto",
        fill: withAlpha(section.accentColor, 0.13),
        radius: "999px",
        padding: "6px 14px 6px 14px",
      }),
    });
    pushText(nextId("t"), badge, el.badge, {
      name: "Badge",
      textColor: section.accentColor,
      fontSize: "12px",
      fontWeight: 600,
    }, true);
  }
  if (el.heading && !looksLikeSourceCode(el.heading)) {
    const size = isHero ? "48px" : isNavbar ? "17px" : "32px";
    const tag = isHero ? "h1" : isNavbar ? "div" : "h2";
    pushText(nextId("h"), inner, el.heading, {
      name: "Heading",
      tag,
      textColor: effectiveText,
      fontSize: size,
      fontWeight: 700,
      ...(isHero ? { width: "100%", textWrap: "balance" } : {}),
      textAlignment: isNavbar ? undefined : "center",
      ...headingFontAttr,
    }, isNavbar, isNavbar ? undefined : {
      tablet: { fontSize: isHero ? "40px" : "28px" },
      phone: { fontSize: isHero ? "32px" : "24px" },
    }, isHero ? 0 : undefined);
  }
  const paragraphLines = Array.isArray(el.paragraphs)
    ? el.paragraphs.map((para) => String(para || "").trim()).filter((para) => para && !looksLikeSourceCode(para))
    : [];
  const uniqueParagraphs: string[] = [];
  const seenParagraphs = new Set<string>();
  for (const para of paragraphLines) {
    if (seenParagraphs.has(para)) continue;
    seenParagraphs.add(para);
    uniqueParagraphs.push(para);
  }
  const subheadingText = String(el.subheading || "").trim();
  const subheadingLines = subheadingText.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const subheadingRepeatsParagraphs =
    uniqueParagraphs.length > 0 &&
    subheadingLines.length > 0 &&
    subheadingLines.every((line) => uniqueParagraphs.includes(line));
  if (subheadingText && !subheadingRepeatsParagraphs && !looksLikeSourceCode(subheadingText)) {
    pushText(nextId("sub"), inner, subheadingText, {
      name: "Subheading",
      tag: "p",
      textColor: withAlpha(effectiveText, 0.8),
      fontSize: "16px",
      ...(isHero ? { width: "100%" } : {}),
      textAlignment: isNavbar ? undefined : "center",
    }, false, {
      tablet: { fontSize: "16px" },
      phone: { fontSize: "15px" },
    }, isHero ? 0.12 : undefined);
  }
  if (uniqueParagraphs.length > 0) {
    uniqueParagraphs.forEach((para, index) => {
      if (!subheadingRepeatsParagraphs && subheadingText && para === subheadingText) return;
      pushText(nextId("p"), inner, para, {
        name: "Paragraph",
        tag: "p",
        textColor: withAlpha(effectiveText, 0.8),
        fontSize: "16px",
        ...(isHero ? { width: "100%" } : {}),
        textAlignment: isHero ? "center" : undefined,
      }, false, {
        phone: { fontSize: "15px" },
      }, isHero ? 0.18 + index * 0.08 : undefined);
    });
  }
  if (section.sectionKind === "footer" && Array.isArray(el.footerColumns) && el.footerColumns.length > 0) {
    const columnsId = nextId("fcols");
    ops.push({
      op: "frame",
      id: columnsId,
      parent: inner,
      attrs: {
        name: "FooterColumns",
        layout: "grid",
        gridColumnCount: Math.min(el.footerColumns.length, 4),
        gridRowHeightType: "fit",
        gap: "24px",
        width: "100%",
        height: "auto",
      },
      responsive: gridResponsive(Math.min(el.footerColumns.length, 4)),
    });
    for (const column of el.footerColumns) {
      const columnId = nextId("fcol");
      ops.push({
        op: "frame",
        id: columnId,
        parent: columnsId,
        attrs: {
          name: column.title,
          layout: "stack",
          stackDirection: "vertical",
          gap: "8px",
          width: "1fr",
          height: "auto",
        },
      });
      if (column.title) {
        pushText(nextId("fct"), columnId, column.title, {
          textColor: effectiveText,
          fontSize: "14px",
          fontWeight: 700,
        });
      }
      for (const link of column.links || []) {
        const href = framerLink(link.href);
        pushText(nextId("fcl"), columnId, link.label, compactAttrs({
          textColor: withAlpha(effectiveText, 0.8),
          fontSize: "13px",
          tag: href ? "a" : undefined,
          link: href,
        }));
      }
    }
  } else if (Array.isArray(el.navLinks) && el.navLinks.length > 0) {
    const row = nextId("nav");
    ops.push({
      op: "frame",
      id: row,
      parent: inner,
      attrs: {
        name: "NavLinks",
        layout: "stack",
        stackDirection: "horizontal",
        stackAlignment: "center",
        stackDistribution: "start",
        gap: denseNav ? "8px" : "20px",
        width: "auto",
        height: "auto",
      },
      responsive: {
        tablet: { visible: false },
        phone: { visible: false },
      },
    });
    for (const rawLink of el.navLinks) {
      const link = readNavLink(rawLink);
      if (!link.label) continue;
      pushText(nextId("nl"), row, link.label, compactAttrs({
        textColor: withAlpha(effectiveText, 0.88),
        fontSize: denseNav ? "12px" : "13px",
        tag: link.href ? "a" : undefined,
        link: link.href,
      }), true);
    }
  }
  if (Array.isArray(el.logos) && el.logos.length > 0) {
    const row = nextId("logos");
    ops.push({
      op: "frame",
      id: row,
      parent: inner,
      attrs: {
        name: "LogosStrip",
        layout: "stack",
        stackDirection: "horizontal",
        stackAlignment: "center",
        stackDistribution: "space-between",
        width: "100%",
        height: "auto",
      },
    });
    for (const logo of el.logos) {
      pushText(nextId("lg"), row, logo, {
        textColor: withAlpha(effectiveText, 0.6),
        fontSize: "15px",
        fontWeight: 600,
      }, true);
    }
  }
  if (Array.isArray(el.buttons) && el.buttons.length > 0) {
    const usableButtons = el.buttons.filter((button) => button.label && !looksLikeSourceCode(button.label));
    if (usableButtons.length > 0) {
    const row = nextId("actions");
    ops.push({
      op: "frame",
      id: row,
      parent: inner,
      attrs: {
        name: "Actions",
        layout: "stack",
        stackDirection: "horizontal",
        stackAlignment: "center",
        stackDistribution: isNavbar ? "start" : "center",
        gap: isNavbar ? "8px" : "12px",
        width: isNavbar ? "auto" : "100%",
        height: "auto",
      },
      responsive: isNavbar
        ? undefined
        : {
            phone: {
              stackDirection: "vertical",
              stackAlignment: "center",
              width: "100%",
              height: "auto",
            },
          },
      ...(isHero ? { appear: { opacity: 0, y: "18px", delay: 0.32 } } : {}),
    });
    for (const button of usableButtons) {
      const isPrimary = button.variant !== "secondary";
      const buttonId = nextId("btn");
      ops.push({
        op: "frame",
        id: buttonId,
        parent: row,
        attrs: compactAttrs({
          name: "Button",
          layout: "stack",
          stackDirection: "horizontal",
          stackAlignment: "center",
          width: "auto",
          height: "auto",
          fill: isPrimary ? section.accentColor : isNavbar ? withAlpha(effectiveText, 0.12) : undefined,
          radius: "8px",
          padding: denseNav ? "8px 12px 8px 12px" : isNavbar ? "8px 14px 8px 14px" : "10px 20px 10px 20px",
          overflow: "clip",
          link: framerLink(button.href),
          htmlTag: framerLink(button.href) ? "a" : "button",
        }),
      });
      pushText(nextId("bt"), buttonId, button.label, {
        textColor: isPrimary ? "#FFFFFF" : effectiveText,
        fontSize: isNavbar ? "12px" : "14px",
        fontWeight: 600,
      }, true);
    }
    }
  }
  if (Array.isArray(el.cards) && el.cards.length > 0) {
    const imageRow =
      el.cards.length >= 2 &&
      el.cards.length <= 4 &&
      el.cards.every((card) => Boolean(card.imageUrl));
    const columnCount = imageRow ? el.cards.length : section.columns || 3;
    const stackCards = section.framerType === "Stack" || columnCount <= 1;
    const gridId = nextId("cards");
    ops.push({
      op: "frame",
      id: gridId,
      parent: inner,
      attrs: stackCards
        ? {
            name: "CardsStack",
            layout: "stack",
            stackDirection: "vertical",
            gap: "12px",
            width: "100%",
            height: "auto",
          }
        : {
            name: "CardsGrid",
            layout: "grid",
            gridColumnCount: columnCount,
            gridRowHeightType: "fit",
            gap,
            width: "100%",
            height: "auto",
          },
      responsive: stackCards ? undefined : gridResponsive(columnCount),
    });
    const phoneStacksCards = !stackCards && columnCount < 4;
    for (const card of el.cards) {
      if (looksLikeSourceCode(card.title) || looksLikeSourceCode(card.description || "")) continue;
      const cardId = nextId("card");
      ops.push({
        op: "frame",
        id: cardId,
        parent: gridId,
        attrs: {
          name: card.title,
          layout: "stack",
          stackDirection: "vertical",
          gap: "10px",
          padding: "24px 24px 24px 24px",
          fill: cardFill,
          radius: "12px",
          width: stackCards ? "100%" : "1fr",
          height: "auto",
          overflow: "clip",
          ...(framerLink(card.href) ? { link: framerLink(card.href) } : {}),
        },
        responsive: phoneStacksCards
          ? { phone: { width: "100%", height: "auto" } }
          : undefined,
      });
      if (card.imageUrl) {
        ops.push({
          op: "image",
          id: nextId("cimg"),
          parent: cardId,
          url: card.imageUrl,
          attrs: {
            name: "CardImage",
            width: "100%",
            height: "200px",
            radius: "8px",
            overflow: "clip",
          },
        });
      }
      if (card.title) {
        pushText(nextId("ct"), cardId, card.title, {
          textColor: effectiveText,
          fontSize: "18px",
          fontWeight: 600,
          ...headingFontAttr,
        });
      }
      if (card.description) {
        pushText(nextId("cd"), cardId, card.description, {
          textColor: withAlpha(effectiveText, 0.7),
          fontSize: "14px",
        });
      }
      if (card.tagline) {
        pushText(nextId("ctl"), cardId, card.tagline, {
          textColor: withAlpha(effectiveText, 0.6),
          fontSize: "12px",
        });
      }
    }
  }
  if (el.imageUrl && !el.backgroundImage) {
    ops.push({
      op: "image",
      id: nextId("media"),
      parent: inner,
      url: el.imageUrl,
      attrs: {
        name: "SectionMedia",
        width: "100%",
        height: "360px",
        radius: "12px",
        overflow: "clip",
      },
    });
  }

  return {
    ops,
    backgroundImage: el.backgroundImage || null,
  };
}

function buildFramerProgram(spec: FramerExecSpec): string {
  return `const spec = ${JSON.stringify(spec)};
const { tree } = api;
const warnings = [];
const writeNonce = spec.stamp + "-" + Math.random().toString(36).slice(2, 9);
function normReadBackText(value) {
  return String(value || "")
    .replace(/[\\u2018\\u2019]/g, "'")
    .replace(/[\\u201C\\u201D]/g, '"')
    .replace(/\\u00A0/g, " ")
    .replace(/\\s+/g, " ")
    .trim();
}
function normPath(p) {
  const s = String(p || "/").trim();
  if (!s || s === "/") return "/";
  let withLead = s.startsWith("/") ? s : "/" + s;
  while (withLead.length > 1 && withLead.endsWith("/")) withLead = withLead.slice(0, -1);
  return withLead || "/";
}
function pickBreakpoint(page) {
  const frames = (page.children || []).filter((child) => child.type === "FrameNode");
  return frames.find((child) => child.$isPrimary)
    || frames.find((child) => String(child.name || "").toLowerCase() === "desktop")
    || frames.slice().sort((a, b) => parseInt(String(b.width || "0"), 10) - parseInt(String(a.width || "0"), 10))[0]
    || null;
}
function framesOf(page) {
  return (page.children || []).filter((child) => child.type === "FrameNode");
}
function findNamedFrame(page, name) {
  const target = String(name || "").toLowerCase();
  return framesOf(page).find((child) => String(child.name || "").toLowerCase() === target) || null;
}
function pxOf(value, fallback) {
  const n = parseInt(String(value || ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
function asCreatedNode(created, id) {
  if (created && typeof created === "object" && created.id) return created;
  return tree.get(id);
}
function patchReplica(replica, nodeId, attrs) {
  if (!replica || !nodeId || !attrs) return;
  const keys = Object.keys(attrs).filter((key) => attrs[key] !== undefined && attrs[key] !== null);
  if (!keys.length) return;
  const next = {};
  for (const key of keys) next[key] = attrs[key];
  tree.patch(String(replica.id) + String(nodeId), next);
}
const target = normPath(spec.pagePath);
const pages = tree.getNodesOfTypes("WebPageNode");
const pageByPath = new Map();
for (const item of pages) {
  if (!item || !item.path) continue;
  const normalized = normPath(item.path);
  pageByPath.set(normalized, item);
  pageByPath.set(normalized.toLowerCase(), item);
}
function matchPageForLink(rawLink) {
  if (typeof rawLink !== "string" || !rawLink.startsWith("/") || rawLink.startsWith("//")) return null;
  const match = /^([^?#]+)([?#][\s\S]*)?$/.exec(rawLink);
  if (!match) return null;
  const normalized = normPath(match[1]);
  const matched = pageByPath.get(normalized) || pageByPath.get(normalized.toLowerCase()) || null;
  return matched ? normPath(matched.path) + (match[2] || "") : null;
}
function normalizeWidgetLink(rawLink) {
  if (typeof rawLink !== "string" || !rawLink.startsWith("/") || rawLink.startsWith("//")) return rawLink;
  const matched = matchPageForLink(rawLink);
  if (matched) return matched;
  const q = rawLink.indexOf("?");
  const h = rawLink.indexOf("#");
  const cut = q >= 0 && h >= 0 ? Math.min(q, h) : Math.max(q, h);
  const pathPart = cut >= 0 ? rawLink.slice(0, cut) : rawLink;
  const suffix = cut >= 0 ? rawLink.slice(cut) : "";
  return normPath(pathPart) + suffix;
}
function normalizeWidgetProps(props) {
  if (!props || typeof props !== "object") return props;
  const next = { ...props };
  if (typeof next.ctaHref === "string" && next.ctaHref) {
    next.ctaHref = normalizeWidgetLink(next.ctaHref);
  }
  for (const key of ["itemsJson", "linksJson", "cardsJson"]) {
    if (typeof next[key] !== "string") continue;
    try {
      const arr = JSON.parse(next[key]);
      if (Array.isArray(arr)) {
        next[key] = JSON.stringify(
          arr.map((item) => (
            item && typeof item === "object" && typeof item.href === "string"
              ? { ...item, href: normalizeWidgetLink(item.href) }
              : item
          )),
        );
      }
    } catch { /* Keep raw JSON when malformed. */ }
  }
  return next;
}
function normalizeInsertAttrs(opType, attrs) {
  const next = { ...attrs };
  if (typeof next.link === "string" && next.link) {
    next["link.href"] = matchPageForLink(next.link) || next.link;
    delete next.link;
    if (opType !== "text" && next.htmlTag === "a") delete next.htmlTag;
  }
  return next;
}
let page = spec.pageNodeId ? tree.get(spec.pageNodeId) : null;
if (!page || page.type !== "WebPageNode" || normPath(page.path) !== target) {
  page = pages.find((item) => normPath(item.path) === target) || null;
}
let created = false;
if (!page) {
  if (target === "/") throw new Error("專案沒有路徑為 / 的首頁");
  page = tree.insert("WebPageNode", "readdy-page-" + writeNonce, {
    name: spec.pageTitle || target,
    path: target,
  });
  created = true;
}
let breakpoint = pickBreakpoint(page);
if (!breakpoint) {
  breakpoint = tree.insert("FrameNode", "readdy-desktop-" + writeNonce, {
    parent: page.id,
    name: "Desktop",
    layout: "stack",
    stackDirection: "vertical",
    width: spec.desktopWidth,
    height: "auto",
    overflow: "clip",
  });
} else if (spec.rendered && pxOf(breakpoint.width, 0) !== pxOf(spec.desktopWidth, 0)) {
  try {
    tree.patch(breakpoint.id, { width: spec.desktopWidth });
    breakpoint = tree.get(breakpoint.id) || breakpoint;
  } catch (error) {
    warnings.push("Desktop 斷點寬度未能自動調整為 " + spec.desktopWidth + ": " + error);
  }
}
const desktopPx = spec.rendered
  ? pxOf(spec.desktopWidth, pxOf(breakpoint.width, 1200))
  : pxOf(breakpoint.width, pxOf(spec.desktopWidth, 1200));
let tabletBp = findNamedFrame(page, "Tablet");
let phoneBp = findNamedFrame(page, "Phone");
if (!tabletBp) {
  const tabletId = "readdy-tablet-" + writeNonce;
  tabletBp = asCreatedNode(tree.createVariant(breakpoint.id, tabletId, {
    gesture: null,
    name: "Tablet",
    left: (desktopPx + 80) + "px",
    width: spec.rendered ? "834px" : "810px",
    height: "auto",
    overflow: "clip",
  }), tabletId);
} else if (spec.rendered && (pxOf(tabletBp.width, 0) !== 834 || pxOf(tabletBp.left, 0) < desktopPx + 40)) {
  try {
    tree.patch(tabletBp.id, { width: "834px", left: (desktopPx + 80) + "px" });
    tabletBp = tree.get(tabletBp.id) || tabletBp;
  } catch (error) {
    warnings.push("Tablet 斷點寬度未能自動調整為 834px: " + error);
  }
}
const tabletPx = spec.rendered ? 834 : pxOf(tabletBp && tabletBp.width, 810);
const tabletLeft = spec.rendered
  ? Math.max(pxOf(tabletBp && tabletBp.left, desktopPx + 80), desktopPx + 80)
  : pxOf(tabletBp && tabletBp.left, desktopPx + 80);
if (!phoneBp) {
  const phoneId = "readdy-phone-" + writeNonce;
  phoneBp = asCreatedNode(tree.createVariant(breakpoint.id, phoneId, {
    gesture: null,
    name: "Phone",
    left: (tabletLeft + tabletPx + 80) + "px",
    width: "390px",
    height: "auto",
    overflow: "clip",
  }), phoneId);
} else if (spec.rendered && (pxOf(phoneBp.width, 0) !== 390 || pxOf(phoneBp.left, 0) < tabletLeft + tabletPx + 40)) {
  try {
    tree.patch(phoneBp.id, { width: "390px", left: (tabletLeft + tabletPx + 80) + "px" });
    phoneBp = tree.get(phoneBp.id) || phoneBp;
  } catch (error) {
    warnings.push("Phone 斷點寬度未能自動調整為 390px: " + error);
  }
}
if (spec.rendered) {
  const expectedWidths = [[breakpoint, spec.desktopWidth], [tabletBp, "834px"], [phoneBp, "390px"]];
  for (const [node, width] of expectedWidths) {
    if (!node || pxOf(node.width, 0) !== pxOf(width, 0)) {
      warnings.push("Framer 斷點寬度和來源擷取寬度不同，請覆核 " + width);
    }
  }
}
let parent = breakpoint;
if (spec.pageGeometry || breakpoint.$layoutTemplateId) {
  const marker = breakpoint.$layoutTemplateId ? "readdy-page-content" : "readdy-rendered-content";
  const existing = (breakpoint.children || []).find((child) => child.elementId === marker);
  if (existing) parent = existing;
  else {
    parent = tree.insert("FrameNode", "readdy-content-" + writeNonce, {
      parent: breakpoint.id,
      name: "Readdy Content",
      elementId: marker,
      layout: "stack",
      stackDirection: "vertical",
      stackAlignment: "center",
      width: "100%",
      height: "auto",
      overflow: "clip",
    });
  }
}
if (!breakpoint.$layoutTemplateId && breakpoint.layout !== "stack") {
  tree.patch(breakpoint.id, { layout: "stack", height: "auto", stackDirection: "vertical" });
}
if (spec.pageGeometry) {
  const viewportAttrs = (device) => {
    const layout = spec.pageGeometry[device];
    const fill = /^(?:rgba?[(]|#)/.test(layout.background || "") ? layout.background : undefined;
    return {
      height: spec.flowRoots ? "auto" : layout.height + "px",
      ...(spec.flowRoots ? { stackAlignment: "center" } : {}),
      ...(fill ? { fill } : {}),
    };
  };
  tree.patch(parent.id, viewportAttrs("desktop"));
  patchReplica(tabletBp, parent.id, viewportAttrs("tablet"));
  patchReplica(phoneBp, parent.id, viewportAttrs("phone"));
}
if (spec.primaryColor) {
  const tokens = tree.getNodesOfTypes("ColorStyleTokenNode");
  const token = tokens.find((item) => item.name === "Readdy/Primary");
  if (!token) {
    tree.insert("ColorStyleTokenNode", "readdy-primary-" + writeNonce, {
      name: "Readdy/Primary",
      light: spec.primaryColor,
    });
  } else if (token.light !== spec.primaryColor) {
    tree.patch(token.id, { light: spec.primaryColor });
  }
}
const codeComponentCache = {};
let cachedComponentCatalog = null;
let cachedCodeCapability = null;
async function ensureCodeComponent(kind) {
  if (Object.prototype.hasOwnProperty.call(codeComponentCache, kind)) return codeComponentCache[kind];
  const def = spec.codeComponents && spec.codeComponents[kind];
  if (!def || !api.files || !api.components || !api.controls) {
    codeComponentCache[kind] = null;
    return null;
  }
  if (cachedCodeCapability === null) {
    try {
      const caps = typeof api.getCapabilities === "function" ? await api.getCapabilities() : null;
      cachedCodeCapability = caps ? caps.canManageCodeFiles === true : false;
    } catch {
      cachedCodeCapability = false;
    }
  }
  if (!cachedCodeCapability) {
    warnings.push("目前的 Framer 授權未開放建立 Code Components，互動組件改以靜態預留框匯入");
    codeComponentCache[kind] = null;
    return null;
  }
  try {
    if (!cachedComponentCatalog) cachedComponentCatalog = await api.components.list();
    let existingList = cachedComponentCatalog?.project?.code?.[def.filePath];
    let writeRes = null;
    const isNoChangeErr = (e) => /matches the current source|nothing changed/i.test(String(e || ""));
    if (Array.isArray(existingList) && existingList.length > 0 && typeof api.files.write === "function") {
      try {
        writeRes = await api.files.write(def.filePath, def.source);
      } catch (writeErr) {
        if (!isNoChangeErr(writeErr)) throw writeErr;
      }
    } else if (typeof api.files.create === "function") {
      try {
        writeRes = await api.files.create(def.filePath, def.source);
      } catch (err) {
        if (typeof api.files.write === "function") {
          try {
            writeRes = await api.files.write(def.filePath, def.source);
          } catch (writeErr) {
            if (!isNoChangeErr(writeErr)) throw writeErr;
          }
        } else {
          throw err;
        }
      }
    }
    let candidates = (writeRes && Array.isArray(writeRes.components) && writeRes.components.length)
      ? writeRes.components
      : (Array.isArray(existingList) ? existingList : []);
    if (!candidates.length && typeof api.components.list === "function") {
      cachedComponentCatalog = await api.components.list();
      existingList = cachedComponentCatalog?.project?.code?.[def.filePath];
      if (Array.isArray(existingList)) candidates = existingList;
    }
    const comp = candidates.find((item) => item && item.type === "component") || candidates[0];
    if (!comp || !comp.id) {
      const diagSummary = writeRes && Array.isArray(writeRes.diagnostics) && writeRes.diagnostics.length
        ? " (" + JSON.stringify(writeRes.diagnostics.slice(0, 3)) + ")"
        : "";
      warnings.push("Code Component 建立後未偵測到匯出元件: " + def.filePath + diagSummary);
      codeComponentCache[kind] = null;
      return null;
    }
    let lookup = await api.controls.components([comp.id]);
    const pickLookupEntry = (res) =>
      (res && res[comp.id]) ||
      (res && Object.values(res).find((v) => v && typeof v === "object" && !v.error && v.controls)) ||
      null;
    let entry = pickLookupEntry(lookup);
    let controls = entry && !entry.error ? entry.controls : null;
    if (!controls || (typeof controls === "object" && Object.keys(controls).length === 0)) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      lookup = await api.controls.components([comp.id]);
      entry = pickLookupEntry(lookup);
      controls = entry && !entry.error ? entry.controls : null;
    }
    const resolved = {
      id: comp.id,
      controls,
      lookupError: entry && entry.error ? String(entry.error) : null,
      lookupKeys: lookup && typeof lookup === "object" ? Object.keys(lookup) : [],
    };
    codeComponentCache[kind] = resolved;
    return resolved;
  } catch (error) {
    warnings.push("Code Component 寫入失敗 (" + def.filePath + "): " + error);
    codeComponentCache[kind] = null;
    return null;
  }
}
function mapWidgetControls(controls, propValues, nodeSnapshot) {
  const mapped = {};
  if (!propValues) return mapped;
  const titleMap = spec.controlTitles || {};
  const stripPrefix = (k) => String(k || "").replace(/^\$control__/, "");
  const toControlKey = (id) => {
    const s = String(id || "");
    return s.startsWith("$control__") ? s : "$control__" + s;
  };
  const entries = Array.isArray(controls)
    ? controls.map((c) => [c && (c.key || c.name || c.id), c])
    : (controls && typeof controls === "object" ? Object.entries(controls) : []);
  const nodeKeys = nodeSnapshot && typeof nodeSnapshot === "object" ? Object.keys(nodeSnapshot) : [];
  const hasAnyControls = entries.length > 0;
  for (const [propName, rawValue] of Object.entries(propValues)) {
    if (rawValue === undefined || rawValue === null) continue;
    const expectedTitle = titleMap[propName];
    const normTitles = Array.isArray(expectedTitle)
      ? expectedTitle.map((t) => String(t).trim().toLowerCase())
      : (expectedTitle ? [String(expectedTitle).trim().toLowerCase()] : []);
    let matchedId = null;
    for (const [entryKey, def] of entries) {
      const cleanEntryKey = stripPrefix(entryKey);
      if (!def || typeof def !== "object") {
        if (cleanEntryKey === propName) {
          matchedId = entryKey;
          break;
        }
        continue;
      }
      const id = def.id || entryKey;
      const defTitle = String(def.title || def.label || "").trim().toLowerCase();
      const titleMatch = Boolean(defTitle && normTitles.includes(defTitle));
      if (
        cleanEntryKey === propName ||
        stripPrefix(def.id) === propName ||
        stripPrefix(def.key) === propName ||
        stripPrefix(def.name) === propName ||
        stripPrefix(def.property) === propName ||
        titleMatch
      ) {
        matchedId = id;
        break;
      }
    }
    if (matchedId) {
      mapped[toControlKey(matchedId)] = rawValue;
    } else if (nodeKeys.includes("$control__" + propName)) {
      mapped["$control__" + propName] = rawValue;
    } else if (nodeKeys.includes(propName)) {
      mapped[propName] = rawValue;
    } else if (!hasAnyControls) {
      mapped["$control__" + propName] = rawValue;
    }
  }
  return mapped;
}
async function writeSection(sectionSpec) {
  const isFixedRoot = Boolean(
    !breakpoint.$layoutTemplateId &&
    sectionSpec.ops &&
    sectionSpec.ops[0] &&
    sectionSpec.ops[0].parent === "$bp" &&
    sectionSpec.ops[0].attrs &&
    sectionSpec.ops[0].attrs.position === "fixed",
  );
  const sectionHost = isFixedRoot ? breakpoint : parent;
  let insertIndex = null;
  let stale = [];
  if (sectionSpec.marker) {
    const hostChildren = tree.get(sectionHost.id)?.children || sectionHost.children || [];
    for (let i = 0; i < hostChildren.length; i++) {
      if (hostChildren[i].elementId === sectionSpec.marker && insertIndex === null) insertIndex = i;
    }
    const staleIds = new Set();
    for (const container of sectionHost.id === parent.id ? [parent] : [parent, breakpoint]) {
      const list = tree.get(container.id)?.children || container.children || [];
      for (const child of list) {
        if (child.elementId === sectionSpec.marker) staleIds.add(child.id);
      }
    }
    stale = Array.from(staleIds);
  }
  const imageLayers = new Map();
  for (const op of sectionSpec.ops || []) {
    for (const url of [op.op === "image" ? op.url : undefined, op.backgroundUrl, ...Object.values(op.replicaImages || {})]) {
      if (url && !imageLayers.has(url)) imageLayers.set(url, op.attrs?.name || op.id);
    }
  }
  if (sectionSpec.backgroundImage && !imageLayers.has(sectionSpec.backgroundImage)) {
    imageLayers.set(sectionSpec.backgroundImage, sectionSpec.marker);
  }
  const assetFills = Object.create(null);
  await Promise.all(Array.from(imageLayers.keys(), async (url) => {
    try {
      assetFills[url] = await tree.assetReference(url);
    } catch (error) {
      assetFills[url] = null;
      warnings.push("圖片略過 " + url + ": " + error);
    }
  }));
  const failedImage = Array.from(imageLayers.keys()).find(url => !assetFills[url]);
  if (spec.rendered && failedImage) {
    const host = /^https?:\\/\\/([^/?#]+)/i.exec(failedImage)?.[1]?.split("@").pop() || "未知來源";
    throw new Error("來源圖層的圖片未能載入：" + sectionSpec.marker + " · " + imageLayers.get(failedImage) + " (" + host + ")");
  }
  if (!spec.rendered) for (const id of stale) tree.remove(id);
  const ids = { $bp: sectionHost.id };
  let sectionId = null;
  const stagedRoots = [];
  try {
    for (const op of sectionSpec.ops || []) {
      const parentId = ids[op.parent];
      if (!parentId) throw new Error("缺少父層 " + op.parent);
      const wireId = spec.rendered ? writeNonce + "-" + op.id : op.id;
      const insertAttrs = normalizeInsertAttrs(op.op, op.attrs || {});
      const href = insertAttrs["link.href"];
      delete insertAttrs["link.href"];
      let node;
      if (op.op === "widget") {
        const widgetProps = normalizeWidgetProps(op.widgetProps);
        const compInfo = op.widget ? await ensureCodeComponent(op.widget.kind) : null;
        if (compInfo && compInfo.id) {
          const controlAttrs = mapWidgetControls(compInfo.controls, widgetProps, null);
          node = tree.insert("ComponentInstanceNode", wireId, {
            ...insertAttrs,
            ...controlAttrs,
            parent: parentId,
            component: compInfo.id,
          });
          let instSnap = tree.get(node.id);
          const desiredControls = mapWidgetControls(compInfo.controls, widgetProps, instSnap);
          const missingPatch = {};
          for (const [ck, cv] of Object.entries(desiredControls)) {
            if (!instSnap || instSnap[ck] !== cv) missingPatch[ck] = cv;
          }
          if (Object.keys(missingPatch).length > 0 && typeof tree.patch === "function") {
            try { tree.patch(node.id, missingPatch); } catch { /* Best-effort control patch */ }
            instSnap = tree.get(node.id);
          }
          const primaryKey = ["slidesJson", "cardsJson", "itemsJson", "linksJson", "tabsJson", "statesJson", "fieldsJson", "src"]
            .find((k) => widgetProps && widgetProps[k] !== undefined);
          const hasPrimaryValue = (snap, expected) => Boolean(
            snap && Object.keys(snap).some((k) => (k.startsWith("$control__") || k === primaryKey) && snap[k] === expected),
          );
          if (primaryKey && !hasPrimaryValue(instSnap, widgetProps[primaryKey]) && typeof tree.patch === "function") {
            try { tree.patch(node.id, widgetProps); } catch { /* Best-effort raw prop fallback */ }
            instSnap = tree.get(node.id);
          }
          if (primaryKey && !hasPrimaryValue(instSnap, widgetProps[primaryKey])) {
            const ctrlKeys = compInfo.controls && typeof compInfo.controls === "object" ? Object.keys(compInfo.controls) : [];
            const nodeControlKeys = instSnap ? Object.keys(instSnap).filter((k) => k.startsWith("$control__") || k.endsWith("Json")) : [];
            warnings.push(
              "Code Component 控制項未生效 (" + (op.widget?.kind || "widget") + ", comp=" + compInfo.id +
              (compInfo.lookupError ? ", err=" + compInfo.lookupError : "") +
              ", controls=" + JSON.stringify(ctrlKeys.slice(0, 8)) +
              ", attempted=" + JSON.stringify(Object.keys(desiredControls).slice(0, 8)) +
              ", nodeKeys=" + JSON.stringify(nodeControlKeys.slice(0, 8)) + ")",
            );
          }
        } else {
          warnings.push("互動組件改以預留框匯入: " + (op.attrs?.name || op.widget?.kind || "widget"));
          node = tree.insert("FrameNode", wireId, { ...insertAttrs, parent: parentId });
        }
      } else if (op.op === "image") {
        const fill = assetFills[op.url];
        if (!fill) continue;
        node = tree.insert("FrameNode", wireId, { ...insertAttrs, parent: parentId, fill });
      } else if (op.op === "text") {
        node = tree.insert("RichTextNode", wireId, { ...insertAttrs, parent: parentId });
        const useFont = (nodeId, names) => {
          if (!nodeId || !names || !names.length) return;
          let applied = false;
          let lastError = null;
          for (const name of names) {
            try {
              tree.patch(nodeId, { fontName: name });
              const snap = tree.get(nodeId);
              if (snap && snap.fontName === name) {
                applied = true;
                break;
              }
            } catch (error) {
              lastError = error;
            }
          }
          if (!applied) warnings.push("字體清單都未能套用，改用 Framer 預設：" + names.join("、") + (lastError ? " (" + lastError + ")" : ""));
        };
        useFont(node.id, op.fontNames);
        if (tabletBp) useFont(String(tabletBp.id) + node.id, (op.responsiveFonts && op.responsiveFonts.tablet) || op.fontNames);
        if (phoneBp) useFont(String(phoneBp.id) + node.id, (op.responsiveFonts && op.responsiveFonts.phone) || op.fontNames);
      } else {
        const fill = assetFills[op.backgroundUrl];
        node = tree.insert("FrameNode", wireId, { ...insertAttrs, parent: parentId, ...(fill ? { fill } : {}) });
      }
      ids[op.id] = node.id;
      if (op.parent === "$bp") stagedRoots.push(node.id);
      if (!spec.rendered && op.parent === "$bp" && insertIndex !== null && typeof tree.setParent === "function") {
        try {
          await tree.setParent(node.id, parentId, insertIndex);
        } catch (error) {
          warnings.push("區塊順序未能還原: " + error);
        }
      }
      if (op.appear) {
        tree.patch(node.id, {
          "appearEffect.enter.opacity": op.appear.opacity,
          "appearEffect.enter.y": op.appear.y,
          "appearEffect.enter.transition.type": "tween",
          "appearEffect.enter.transition.duration": 0.8,
          "appearEffect.enter.transition.delay": op.appear.delay,
          "appearEffect.enter.transition.ease": [0.22, 1, 0.36, 1],
        });
      }
      if (href) {
        try {
          tree.patch(node.id, { "link.href": href });
        } catch { /* Report unresolved links after reading the node. */ }
      }
      if (op.responsive) {
        const tabletFill = assetFills[op.replicaImages?.tablet];
        const phoneFill = assetFills[op.replicaImages?.phone];
        const tabletAttrs = op.responsive.tablet ? normalizeInsertAttrs(op.op, op.responsive.tablet) : undefined;
        const phoneAttrs = op.responsive.phone ? normalizeInsertAttrs(op.op, op.responsive.phone) : undefined;
        patchReplica(tabletBp, node.id, tabletFill ? { ...tabletAttrs, fill: tabletFill } : tabletAttrs);
        patchReplica(phoneBp, node.id, phoneFill ? { ...phoneAttrs, fill: phoneFill } : phoneAttrs);
      }
      const readBack = tree.get(node.id);
      if (href && readBack?.link?.href !== href) warnings.push("連結未能寫入 " + href);
      if (!readBack || (typeof readBack.text === "string" && op.op === "text" && normReadBackText(readBack.text) !== normReadBackText(op.attrs.text))) {
        if (spec.rendered) throw new Error("圖層寫入後讀回不一致：" + op.attrs.name);
        warnings.push("圖層讀回不一致: " + op.attrs.name);
      }
      if (op.parent === "$bp" && sectionSpec.marker && readBack && readBack.elementId !== sectionSpec.marker) {
        try {
          tree.patch(node.id, { elementId: sectionSpec.marker });
        } catch {
          warnings.push("無法寫入區塊標記: " + sectionSpec.marker);
        }
      }
      if (op.parent === "$bp") sectionId = node.id;
    }
    if (sectionSpec.backgroundImage && sectionId) {
      const fill = assetFills[sectionSpec.backgroundImage];
      if (fill) tree.patch(sectionId, { fill });
      else if (!warnings.some((item) => String(item).indexOf(sectionSpec.backgroundImage) >= 0)) {
        warnings.push("背景圖略過: " + sectionSpec.backgroundImage);
      }
    }
    if (spec.rendered) {
      if (!sectionId || stagedRoots.length !== 1) throw new Error("區塊沒有有效的根圖層：" + sectionSpec.marker);
      if (insertIndex !== null && typeof tree.setParent === "function") await tree.setParent(sectionId, sectionHost.id, insertIndex);
    }
  } catch (error) {
    if (spec.rendered) for (const id of stagedRoots) {
      try { tree.remove(id); } catch { /* A subsequent retry removes duplicate managed roots. */ }
    }
    throw error;
  }
  if (spec.rendered) for (const id of stale) tree.remove(id);
  return sectionId;
}
const sectionSpecs = (spec.sections && spec.sections.length)
  ? spec.sections
  : [{ marker: spec.marker, ops: spec.ops, backgroundImage: spec.backgroundImage }];
const sectionIds = [];
for (const sectionSpec of sectionSpecs) {
  if (!sectionSpec || !sectionSpec.ops || !sectionSpec.ops.length) continue;
  sectionIds.push(await writeSection(sectionSpec));
}
const sectionId = sectionIds.length ? sectionIds[sectionIds.length - 1] : null;
const missingMarkers = [];
let presentMarkers = [];
if (spec.expectedMarkers) {
  const realized = tree.get(parent.id);
  const children = realized?.children || [];
  const bpChildren = parent.id === breakpoint.id ? [] : (tree.get(breakpoint.id)?.children || []);
  const allChildren = [...children, ...bpChildren];
  presentMarkers = allChildren.map(child => child.elementId || child.name || child.id);
  const desired = spec.expectedMarkers.map(marker => allChildren.find(child => child.elementId === marker));
  spec.expectedMarkers.forEach((marker, index) => { if (!desired[index]) missingMarkers.push(marker); });
  if (missingMarkers.length) {
    warnings.push("頁面讀回缺少區塊，請覆核 Framer 圖層");
  } else {
    const managed = child => /^readdy-(?:sec-[0-9]+|dom(?:-[0-9]+)+)$/.test(child.elementId || "");
    const keepIds = new Set(desired.map(child => child.id));
    for (const child of children.filter(managed)) {
      if (!keepIds.has(child.id)) tree.remove(child.id);
    }
    if (spec.pageGeometry && parent.id !== breakpoint.id) {
      for (const previous of bpChildren.filter(managed)) {
        if (!keepIds.has(previous.id)) tree.remove(previous.id);
      }
    }
    const desiredInParent = desired.filter(child => children.some(item => item.id === child.id));
    if (spec.redundantPageTitle && parent.id !== breakpoint.id && !breakpoint.$layoutTemplateId) {
      const contentIndex = bpChildren.findIndex(child => child.id === parent.id);
      const candidates = bpChildren.slice(0, Math.max(0, contentIndex))
        .map(child => tree.get(child.id))
        .filter(node => node?.type === "RichTextNode" && !node.elementId &&
          normReadBackText(node.text) === normReadBackText(spec.redundantPageTitle));
      if (candidates.length === 1) tree.remove(candidates[0].id);
    }
    const first = children.findIndex(managed);
    if (typeof tree.setParent === "function" && first >= 0) {
      for (let i = 0; i < desiredInParent.length; i++) {
        try {
          await tree.setParent(desiredInParent[i].id, parent.id, first + i);
        } catch {
          warnings.push("區塊順序未能還原: " + desiredInParent[i].elementId);
        }
      }
    }
  }
}
return {
  pageId: page.id,
  pagePath: page.path,
  breakpointId: breakpoint.id,
  tabletBreakpointId: tabletBp ? tabletBp.id : null,
  phoneBreakpointId: phoneBp ? phoneBp.id : null,
  sectionId,
  missingMarkers,
  presentMarkers,
  created,
  warnings,
};`;
}

function buildSharedChromeSyncProgram(sharedChrome: SharedChromePresets): string {
  const bundles: CodeComponentBundle[] = [];
  if (sharedChrome.navbar && Object.keys(sharedChrome.navbar).length > 0) {
    bundles.push(buildCodeComponentForKind("navbar", sharedChrome));
  }
  if (sharedChrome.footer && Object.keys(sharedChrome.footer).length > 0) {
    bundles.push(buildCodeComponentForKind("footer", sharedChrome));
  }
  return `const bundles = ${JSON.stringify(bundles)};
const warnings = [];
const updatedFiles = [];
if (!api.files || !api.components) {
  throw new Error("目前的 Framer 工作階段未開放 Code Files API，無法同步共用頁首頁尾");
}
const caps = typeof api.getCapabilities === "function" ? await api.getCapabilities() : null;
if (caps && caps.canManageCodeFiles !== true) {
  throw new Error("目前的 Framer 授權未開放建立 Code Components，無法同步共用頁首頁尾");
}
const catalog = await api.components.list();
const isNoChangeErr = (e) => /matches the current source|nothing changed/i.test(String(e || ""));
for (const def of bundles) {
  const existingList = catalog?.project?.code?.[def.filePath];
  if (Array.isArray(existingList) && existingList.length > 0 && typeof api.files.write === "function") {
    try {
      await api.files.write(def.filePath, def.source);
      updatedFiles.push(def.filePath);
    } catch (writeErr) {
      if (!isNoChangeErr(writeErr)) throw writeErr;
      warnings.push(def.filePath + " 內容未變更，略過覆寫");
    }
  } else if (typeof api.files.create === "function") {
    try {
      await api.files.create(def.filePath, def.source);
      updatedFiles.push(def.filePath);
    } catch (createErr) {
      if (typeof api.files.write === "function") {
        try {
          await api.files.write(def.filePath, def.source);
          updatedFiles.push(def.filePath);
        } catch (writeErr) {
          if (!isNoChangeErr(writeErr)) throw writeErr;
          warnings.push(def.filePath + " 內容未變更，略過覆寫");
        }
      } else {
        throw createErr;
      }
    }
  } else if (typeof api.files.write === "function") {
    try {
      await api.files.write(def.filePath, def.source);
      updatedFiles.push(def.filePath);
    } catch (writeErr) {
      if (!isNoChangeErr(writeErr)) throw writeErr;
    }
  }
}
return { ok: true, updatedFiles, warnings };`;
}

async function execOnFramerProject(input: {
  supabase: ReturnType<typeof supabaseAdmin>;
  accessToken: string;
  rowHolder: { row: FramerConnectionRow | null };
  projectId: string;
  projectUrl: string;
  sessionSlot: number;
  hintedSession?: { project_id?: string; project_session?: string } | null;
  program: string;
}): Promise<{ payload: Record<string, unknown>; session: FramerActiveMcpSession | null }> {
  const sessionKey = framerProjectSessionKey(input.projectId, input.sessionSlot);
  const openGate = getFramerSessionOpenBlock(input.rowHolder.row, input.projectId, Date.now(), input.sessionSlot);
  const cached = readCachedFramerSession(input.rowHolder.row, sessionKey);
  const hinted = !openGate.blocked && !cached && input.hintedSession?.project_id === input.projectId
    ? String(input.hintedSession.project_session || "").trim()
    : "";
  let active: FramerActiveMcpSession | null = cached || (hinted
    ? {
      project_id: input.projectId,
      project_url: input.projectUrl,
      mcp_session_id: null,
      project_session: hinted,
      opened_at: new Date().toISOString(),
      last_used_at: new Date().toISOString(),
    }
    : null);

  if (!active?.project_session) {
    if (openGate.blocked) {
      throw new Error(formatFramerSessionLimitError(`retry after ${openGate.retryAfterSeconds}s`));
    }
    await invokeFramer(input.supabase, input.accessToken, input.rowHolder, async (client) => {
      const opened = await client.callTool("open_project", { projectId: input.projectUrl || input.projectId });
      assertMcpOk(opened);
      const projectSession = extractSessionHandle(opened);
      if (!projectSession) {
        throw new Error(`open_project 未回傳 session：${extractMcpText(opened).slice(0, 280)}`);
      }
      const nowIso = new Date().toISOString();
      active = {
        project_id: input.projectId,
        project_url: input.projectUrl,
        mcp_session_id: client.getSessionId(),
        project_session: projectSession,
        opened_at: nowIso,
        last_used_at: nowIso,
      };
      await saveCachedFramerSession(input.supabase, sessionKey, active);
      input.rowHolder.row = await loadFramerConnection(input.supabase);
    }, { retryTransport: false, slot: input.sessionSlot });
  }

  try {
    const payload = await invokeFramer(input.supabase, input.accessToken, input.rowHolder, async (client) => {
      if (!active?.project_session) {
        throw new Error(formatFramerSessionLimitError("missing project session"));
      }
      const result = await client.callTool("exec", {
        session: active.project_session,
        program: input.program,
      });
      assertMcpOk(result);
      const nowIso = new Date().toISOString();
      active = {
        ...active,
        project_url: input.projectUrl || active.project_url,
        mcp_session_id: client.getSessionId() ?? active.mcp_session_id,
        last_used_at: nowIso,
      };
      await saveCachedFramerSession(input.supabase, sessionKey, active);
      return extractExecPayload(result);
    }, { slot: input.sessionSlot });
    return { payload, session: active };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (isFramerSessionLimitError(msg)) throw error;
    if (isFramerProjectSessionStaleError(msg)) {
      await blockFramerProjectReopen(input.supabase, input.projectId, input.projectUrl, Date.now(), input.sessionSlot);
      throw new Error(formatFramerSessionLimitError(msg));
    }
    throw error;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }
  const auth = await requireUser(req);
  if ("response" in auth) return auth.response;

  const startedAt = Date.now();

  try {
    const body = (await req.json()) as {
      action?: string;
      call_read_docs?: boolean;
      doc_args?: Record<string, unknown>;
      doc_paths?: string[];
      open_project_id?: string;
      list_projects?: boolean;
      title?: string;
      workspace_id?: string;
      job_id?: string;
      step_index?: number;
      framer_project_url?: string;
      page_path?: string;
      page_title?: string;
      session_slot?: number;
      mcp_session?: {
        project_id?: string;
        mcp_session_id?: string | null;
        project_session?: string;
      } | null;
      scene?: unknown;
      shared_chrome?: SharedChromePresets;
      sync_page?: boolean;
      prepare_page?: boolean;
      reuse_page_setup?: boolean;
      publish?: boolean;
    };

    if (body.action === "inspect_mcp") {
      const supabase = supabaseAdmin();
      const { accessToken, row } = await getValidFramerAccessToken(supabase);
      const rowHolder = { row };
      const projectId = String(body.open_project_id || "").trim();
      const cached = projectId ? readCachedFramerSession(row, projectId) : null;
      let sessionHandle = cached?.project_session || null;
      const tools = await invokeFramer(supabase, accessToken, rowHolder, (mcp) => mcp.listTools());

      let projectsResult: unknown = null;
      if (body.list_projects) {
        projectsResult = await invokeFramer(
          supabase,
          accessToken,
          rowHolder,
          (mcp) => mcp.callTool("list_projects", { limit: 10 }),
        ).catch((e) => ({ error: String(e) }));
      }

      let openResult: unknown = null;
      if (projectId && !sessionHandle) {
        const gate = getFramerSessionOpenBlock(rowHolder.row, projectId);
        if (gate.blocked) {
          throw new Error(formatFramerSessionLimitError(`retry after ${gate.retryAfterSeconds}s`));
        }
        openResult = await invokeFramer(supabase, accessToken, rowHolder, async (mcp) => {
          const opened = await mcp.callTool("open_project", { projectId });
          assertMcpOk(opened);
          return opened;
        }, { retryTransport: false });
        sessionHandle = extractSessionHandle(openResult);
        if (sessionHandle) {
          const nowIso = new Date().toISOString();
          await saveCachedFramerSession(supabase, projectId, {
            project_id: projectId,
            project_url: projectId,
            mcp_session_id: null,
            project_session: sessionHandle,
            opened_at: nowIso,
            last_used_at: nowIso,
          });
        }
      }

      const docResults: Record<string, unknown> = {};
      if (sessionHandle && Array.isArray(body.doc_paths)) {
        for (const p of body.doc_paths) {
          docResults[p] = await invokeFramer(
            supabase,
            accessToken,
            rowHolder,
            (mcp) => mcp.callTool("read_docs", { session: sessionHandle, path: p }),
          ).catch((e) => ({ error: String(e) }));
        }
      } else if (body.call_read_docs || body.doc_args) {
        docResults.default = await invokeFramer(
          supabase,
          accessToken,
          rowHolder,
          (mcp) => mcp.callTool("read_docs", body.doc_args || {}),
        ).catch((e) => ({ error: String(e) }));
      }

      return jsonResponse({
        ok: true,
        tools,
        projects_result: projectsResult,
        open_result: openResult,
        session_handle: sessionHandle,
        session_reused: Boolean(cached?.project_session),
        doc_results: docResults,
      });
    }

    if (body.action === "list_framer_catalog" || body.action === "create_framer_project") {
      const supabase = supabaseAdmin();
      const { accessToken, row } = await getValidFramerAccessToken(supabase);
      const rowHolder = { row };

      if (body.action === "list_framer_catalog") {
        const listed = await invokeFramer(supabase, accessToken, rowHolder, async (mcp) => {
          const workspaces = normalizeFramerWorkspaces(
            unwrapToolRecord(await mcp.callTool("list_workspaces", {})),
          );
          const projects: FramerProjectPayload[] = [];
          const seen = new Set<string>();
          let cursor = "";
          let truncated = false;
          for (let page = 0; page < 8; page++) {
            const args: Record<string, unknown> = { limit: 100 };
            if (cursor) args.cursor = cursor;
            let pageRaw: Record<string, unknown>;
            try {
              pageRaw = unwrapToolRecord(await mcp.callTool("list_projects", args));
            } catch (error) {
              if (projects.length === 0) throw error;
              truncated = true;
              break;
            }
            const batch = normalizeFramerProjects(pageRaw);
            for (const project of batch.projects) {
              if (seen.has(project.id)) continue;
              seen.add(project.id);
              projects.push(project);
            }
            if (!batch.nextCursor || batch.nextCursor === cursor || batch.projects.length === 0) {
              cursor = "";
              break;
            }
            cursor = batch.nextCursor;
            if (page === 7) truncated = true;
          }
          return { workspaces, projects, truncated };
        });
        await upsertFramerConnection(supabase, { last_used_at: new Date().toISOString() });
        return jsonResponse({ ok: true, ...listed });
      }

      const title = String(body.title || "").trim();
      const workspaceId = String(body.workspace_id || "").trim();
      if (!title) return jsonResponse({ error: "請輸入 Framer 專案名稱。" }, 400);
      if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(workspaceId)) {
        return jsonResponse({ error: "請選擇 Framer 工作區。" }, 400);
      }
      const created = await invokeFramer(supabase, accessToken, rowHolder, async (mcp) => {
        return normalizeCreatedProject(
          unwrapToolRecord(await mcp.callTool("create_project", { title, workspaceId })),
          title,
          workspaceId,
        );
      }, { retryTransport: false });
      await upsertFramerConnection(supabase, { last_used_at: new Date().toISOString() });
      return jsonResponse({ ok: true, project: created });
    }

    if (body.action === "sync_shared_chrome") {
      const projectUrl = String(body.framer_project_url || "").trim();
      const projectId = extractProjectId(projectUrl);
      if (!projectId) return jsonResponse({ error: "請先選擇 Framer 專案。" }, 400);
      const sharedChrome = body.shared_chrome;
      if (!sharedChrome || ((!sharedChrome.navbar || Object.keys(sharedChrome.navbar).length === 0) &&
          (!sharedChrome.footer || Object.keys(sharedChrome.footer).length === 0))) {
        return jsonResponse({ error: "目前沒有可同步的共用 Navbar 或 Footer 設定。" }, 400);
      }
      const supabase = supabaseAdmin();
      const { accessToken, row } = await getValidFramerAccessToken(supabase);
      const rowHolder: { row: FramerConnectionRow | null } = { row };
      const sessionSlot = normalizeFramerSessionSlot(body.session_slot);
      try {
        const executed = await execOnFramerProject({
          supabase,
          accessToken,
          rowHolder,
          projectId,
          projectUrl,
          sessionSlot,
          hintedSession: body.mcp_session,
          program: buildSharedChromeSyncProgram(sharedChrome),
        });
        const requested = typeof body.publish === "boolean" ? body.publish : undefined;
        let publish: FramerPublishResult = { ok: true, skipped: true };
        if (shouldPublishAfterSync(rowHolder.row?.auto_publish, requested)) {
          try {
            const published = await execOnFramerProject({
              supabase,
              accessToken,
              rowHolder,
              projectId,
              projectUrl,
              sessionSlot,
              hintedSession: executed.session
                ? { project_id: executed.session.project_id, project_session: executed.session.project_session }
                : body.mcp_session,
              program: buildFramerPublishProgram(),
            });
            publish = readFramerPublishPayload(published.payload);
          } catch (pubErr) {
            publish = { ok: false, error: pubErr instanceof Error ? pubErr.message : String(pubErr) };
          }
        }
        return jsonResponse({
          ok: true,
          updated_files: Array.isArray(executed.payload.updatedFiles) ? executed.payload.updatedFiles : [],
          warnings: Array.isArray(executed.payload.warnings) ? executed.payload.warnings : [],
          duration_ms: Date.now() - startedAt,
          publish,
          mcp_session: executed.session
            ? {
                project_id: executed.session.project_id,
                mcp_session_id: executed.session.mcp_session_id,
                project_session: executed.session.project_session,
              }
            : null,
        });
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message : String(error);
        const isSessionLimit = isFramerSessionLimitError(rawMsg);
        const displayMsg = isSessionLimit ? formatFramerSessionLimitError(rawMsg) : rawMsg;
        if (isSessionLimit) {
          return jsonResponse({
            error: displayMsg,
            error_code: "framer_session_limit",
            retry_after_seconds: 360,
          }, 429);
        }
        return jsonResponse({ error: displayMsg }, 400);
      }
    }

    if (body.action === "publish_project") {
      const projectUrl = String(body.framer_project_url || "").trim();
      const projectId = extractProjectId(projectUrl);
      if (!projectId) return jsonResponse({ error: "請先選擇 Framer 專案。" }, 400);
      const supabase = supabaseAdmin();
      const { accessToken, row } = await getValidFramerAccessToken(supabase);
      const rowHolder: { row: FramerConnectionRow | null } = { row };
      const requested = typeof body.publish === "boolean" ? body.publish : undefined;
      if (!shouldPublishAfterSync(row?.auto_publish, requested)) {
        return jsonResponse({ ok: true, publish: { ok: true, skipped: true } });
      }
      const sessionSlot = normalizeFramerSessionSlot(body.session_slot);
      try {
        const executed = await execOnFramerProject({
          supabase,
          accessToken,
          rowHolder,
          projectId,
          projectUrl,
          sessionSlot,
          hintedSession: body.mcp_session,
          program: buildFramerPublishProgram(),
        });
        const publish = readFramerPublishPayload(executed.payload);
        return jsonResponse({
          ok: true,
          publish,
          mcp_session: executed.session
            ? {
              project_id: executed.session.project_id,
              mcp_session_id: executed.session.mcp_session_id,
              project_session: executed.session.project_session,
            }
            : null,
        });
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message : String(error);
        const isSessionLimit = isFramerSessionLimitError(rawMsg);
        const displayMsg = isSessionLimit ? formatFramerSessionLimitError(rawMsg) : rawMsg;
        if (isSessionLimit) {
          return jsonResponse({
            error: displayMsg,
            error_code: "framer_session_limit",
            retry_after_seconds: 360,
          }, 429);
        }
        return jsonResponse({ ok: true, publish: { ok: false, error: displayMsg } });
      }
    }

    const jobId = String(body.job_id || "").trim();
    const stepIndex = Number(body.step_index ?? 0);
    if (!jobId) {
      return jsonResponse({ error: "缺少 job_id" }, 400);
    }

    const supabase = supabaseAdmin();
    const { data: job, error: jobErr } = await supabase
      .from("framer_sync_jobs")
      .select("*")
      .eq("id", jobId)
      .single();

    if (jobErr || !job) {
      return jsonResponse({ error: `找不到同步任務 ${jobId}` }, 404);
    }

    const irPayload = job.ir_payload as IrPayload | null;
    if (!irPayload || !Array.isArray(irPayload.sections)) {
      return jsonResponse({ error: "此任務尚未完成 IR 解析。" }, 400);
    }
    const preparePage = auth.userId === null && body.prepare_page === true;
    const preparedPageId = auth.userId === null && body.reuse_page_setup === true
      ? irPayload.pageMeta?.framerPageNodeId ?? null
      : null;
    if (body.sync_page && preparedPageId && job.status === "completed") {
      return jsonResponse({ ok: true, framer_page_node_id: preparedPageId, job_status: "completed" });
    }
    const scenePath = irPayload.renderedPage?.scenePath;
    const rendered = Boolean(scenePath);
    const scenesById = new Map<string, NonNullable<IrSection["renderedScenes"]>>();
    let pageGeometry: FramerExecSpec["pageGeometry"];
    if (scenePath && (preparePage || body.sync_page || stepIndex > 0)) {
      if (!/^assets\/rendered\/[0-9a-f-]+\/scenes\.json$/i.test(scenePath)) {
        return jsonResponse({ error: "來源圖層路徑無效，請重新擷取頁面。" }, 400);
      }
      const { data, error } = await supabase.storage.from("readdy-framer-assets").download(scenePath);
      if (error || !data) return jsonResponse({ error: "無法讀取來源圖層，請重新擷取頁面。" }, 409);
      const recorded = JSON.parse(await data.text()) as Record<"desktop" | "tablet" | "phone", unknown[]> & {
        geometry?: FramerExecSpec["pageGeometry"];
      };
      if (recorded.geometry && (["desktop", "tablet", "phone"] as const).every((key) => {
        const height = recorded.geometry?.[key]?.height;
        return typeof height === "number" && Number.isFinite(height) && height > 0 && height <= 30000;
      })) pageGeometry = recorded.geometry;
      for (const device of ["desktop", "tablet", "phone"] as const) {
        for (const node of recorded[device] || []) {
          if (!isSceneNode(node)) continue;
          const variants = scenesById.get(node.id) || {};
          variants[device] = node;
          scenesById.set(node.id, variants);
        }
      }
      if (irPayload.sections.some((section) => !scenesById.has(section.id))) {
        return jsonResponse({ error: "來源圖層不完整，請重新擷取頁面。" }, 409);
      }
    }

    const pagePath = String(body.page_path || irPayload.pageMeta?.path || "/").trim() || "/";
    const pageTitle = String(body.page_title || irPayload.pageMeta?.title || pagePath).trim();
    const projectUrl = String(body.framer_project_url || job.framer_project_url || "").trim();
    const projectId = extractProjectId(projectUrl);
    const sessionSlot = normalizeFramerSessionSlot(body.session_slot);
    const sessionKey = framerProjectSessionKey(projectId, sessionSlot);
    const existingLogs = Array.isArray(job.step_logs) ? [...job.step_logs] : [];
    const addLog = (level: string, message: string) => {
      existingLogs.push({
        ts: new Date().toISOString(),
        level,
        stage: "mcp",
        message,
      });
    };

    const { accessToken, row } = await getValidFramerAccessToken(supabase);
    const rowHolder: { row: FramerConnectionRow | null } = { row };
    const openGate = getFramerSessionOpenBlock(row, projectId, Date.now(), sessionSlot);
    const cachedSession = readCachedFramerSession(row, sessionKey);
    const hintedProjectSession =
      !openGate.blocked &&
      !cachedSession &&
      body.mcp_session &&
      body.mcp_session.project_id === projectId &&
      typeof body.mcp_session.project_session === "string"
        ? body.mcp_session.project_session.trim()
        : "";
    const clientHintSession: FramerActiveMcpSession | null = hintedProjectSession
      ? {
          project_id: projectId,
          project_url: projectUrl,
          mcp_session_id: null,
          project_session: hintedProjectSession,
          opened_at: new Date().toISOString(),
          last_used_at: new Date().toISOString(),
        }
      : null;

    let activeSession: FramerActiveMcpSession | null = cachedSession || clientHintSession;
    let toolNames: string[] = [];
    let reusedSession = Boolean(activeSession?.project_session);

    const grid = irPayload.gridConfig || {
      desktop_width: 1200,
      container_max_width: 1120,
      columns: 12,
      gutter: 24,
    };
    const desktopWidth = `${grid.desktop_width || 1200}px`;
    const primaryColor = irPayload.designTokens?.colors?.primary || irPayload.designTokens?.colors?.accent || null;

    const rememberPage = (pageId: string | null, breakpointId: string | null) => {
      if (irPayload.pageMeta) {
        irPayload.pageMeta.framerPageNodeId = pageId;
        irPayload.pageMeta.framerBreakpointId = breakpointId;
        if (!irPayload.pageMeta.path) irPayload.pageMeta.path = pagePath;
        if (!irPayload.pageMeta.title) irPayload.pageMeta.title = pageTitle;
      } else {
        irPayload.pageMeta = {
          path: pagePath,
          title: pageTitle,
          framerPageNodeId: pageId,
          framerBreakpointId: breakpointId,
        };
      }
    };

    const execWithClient = async (
      mcpClient: FramerMcpClient,
      projectSession: string,
      spec: FramerExecSpec,
    ): Promise<Record<string, unknown>> => {
      const program = buildFramerProgram(spec);
      const programBytes = new TextEncoder().encode(program).byteLength;
      const stage = spec.expectedMarkers ? "讀回" : spec.sections?.length
        ? `寫入 ${spec.sections.length} 個區塊`
        : spec.ops.length ? "逐區塊寫入" : "頁面準備";
      const execStartedAt = performance.now();
      const result = await mcpClient.callTool("exec", { session: projectSession, program }).then((result) => {
        assertMcpOk(result);
        return result;
      }).finally(() => {
        addLog("info", `Framer exec（${stage}）：${Math.round(performance.now() - execStartedAt)} ms，${programBytes} bytes`);
      });
      const payload = extractExecPayload(result);
      const collectExecRejections = (src: unknown): string[] => {
        const out: string[] = [];
        const inspect = (obj: unknown) => {
          if (!obj || typeof obj !== "object") return;
          const rec = obj as Record<string, unknown>;
          for (const key of ["rejected", "rejectedKeys", "failedKeys", "diagnostics"]) {
            const val = rec[key];
            if (Array.isArray(val) && val.length > 0) {
              out.push(`${key}: ${JSON.stringify(val.slice(0, 6))}`);
            } else if (val && typeof val === "object" && Object.keys(val as Record<string, unknown>).length > 0) {
              out.push(`${key}: ${JSON.stringify(val)}`);
            }
          }
        };
        inspect(src);
        if (src && typeof src === "object") {
          const outObj = (src as Record<string, unknown>).output;
          inspect(outObj);
          if (outObj && typeof outObj === "object") inspect((outObj as Record<string, unknown>).result);
        }
        return out;
      };
      const rejectionNotes = [...collectExecRejections((result as Record<string, unknown>)?.structuredContent)];
      const rawMcpText = extractMcpText(result);
      if (rawMcpText) {
        try {
          rejectionNotes.push(...collectExecRejections(JSON.parse(rawMcpText)));
        } catch { /* Non-JSON MCP text */ }
      }
      if (rejectionNotes.length > 0) {
        const existingWarnings = Array.isArray(payload.warnings) ? payload.warnings.map(String) : [];
        payload.warnings = [...existingWarnings, ...rejectionNotes.map((n) => `Framer exec ${n}`)];
      }
      const wroteSection = Boolean((spec.sections && spec.sections.length > 0) || spec.ops.length > 0);
      if (wroteSection && !payload.sectionId) {
        const raw = extractMcpText(result).replace(/\s+/g, " ").trim().slice(0, 300);
        throw new Error(`Framer exec 未回傳 sectionId${raw ? `：${raw}` : ""}`);
      }
      return payload;
    };

    const runFramerProgram = async (spec: FramerExecSpec): Promise<Record<string, unknown>> => {
      if (!activeSession?.project_session) {
        const gate = getFramerSessionOpenBlock(rowHolder.row, projectId, Date.now(), sessionSlot);
        if (gate.blocked) {
          throw new Error(formatFramerSessionLimitError(`retry after ${gate.retryAfterSeconds}s`));
        }
        await invokeFramer(supabase, accessToken, rowHolder, async (client) => {
          if (toolNames.length === 0) {
            const tools = await client.listTools();
            toolNames = tools.map((tool) => tool.name);
          }
          const opened = await client.callTool("open_project", { projectId: projectUrl || projectId });
          assertMcpOk(opened);
          const projectSession = extractSessionHandle(opened);
          if (!projectSession) {
            throw new Error(`open_project 未回傳 session：${extractMcpText(opened).slice(0, 280)}`);
          }
          const nowIso = new Date().toISOString();
          const session: FramerActiveMcpSession = {
            project_id: projectId,
            project_url: projectUrl,
            mcp_session_id: client.getSessionId(),
            project_session: projectSession,
            opened_at: nowIso,
            last_used_at: nowIso,
          };
          activeSession = session;
          reusedSession = false;
          await saveCachedFramerSession(supabase, sessionKey, session);
          rowHolder.row = await loadFramerConnection(supabase);
        }, { retryTransport: false, slot: sessionSlot });
      }

      try {
        return await invokeFramer(supabase, accessToken, rowHolder, async (client) => {
          if (!activeSession?.project_session) {
            throw new Error(formatFramerSessionLimitError("missing project session"));
          }
          const payload = await execWithClient(client, activeSession.project_session, spec);
          const nowIso = new Date().toISOString();
          const updated: FramerActiveMcpSession = {
            ...activeSession,
            project_url: projectUrl || activeSession.project_url,
            mcp_session_id: client.getSessionId() ?? activeSession.mcp_session_id,
            last_used_at: nowIso,
          };
          activeSession = updated;
          await saveCachedFramerSession(supabase, sessionKey, updated);
          return payload;
        }, { slot: sessionSlot });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (isFramerSessionLimitError(msg)) throw error;
        if (isFramerProjectSessionStaleError(msg)) {
          await blockFramerProjectReopen(supabase, projectId, projectUrl, Date.now(), sessionSlot);
          activeSession = null;
          throw new Error(formatFramerSessionLimitError(msg));
        }
        throw error;
      }
    };

    const serializeSessionHint = () =>
      activeSession
        ? {
            project_id: activeSession.project_id,
            mcp_session_id: activeSession.mcp_session_id,
            project_session: activeSession.project_session,
          }
        : null;

    const publishAfterWrite = async (): Promise<FramerPublishResult> => {
      const requested = typeof body.publish === "boolean" ? body.publish : undefined;
      if (!shouldPublishAfterSync(rowHolder.row?.auto_publish, requested)) {
        return { ok: true, skipped: true };
      }
      addLog("info", "正在 Publish 到 Framer…");
      try {
        const executed = await execOnFramerProject({
          supabase,
          accessToken,
          rowHolder,
          projectId,
          projectUrl,
          sessionSlot,
          hintedSession: activeSession
            ? { project_id: activeSession.project_id, project_session: activeSession.project_session }
            : body.mcp_session,
          program: buildFramerPublishProgram(),
        });
        if (executed.session) activeSession = executed.session;
        const publish = readFramerPublishPayload(executed.payload);
        addLog(publish.ok ? "success" : "warn", formatFramerPublishNote(publish) || "Publish 完成");
        return publish;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const publish: FramerPublishResult = { ok: false, error: message };
        addLog("warn", formatFramerPublishNote(publish) || message);
        return publish;
      }
    };

    const recordWarnings = (result: Record<string, unknown>) => {
      if (Array.isArray(result.warnings)) {
        for (const warning of result.warnings) addLog("warn", String(warning));
      }
    };
    const flowRoots = Boolean(pageGeometry) && canUseFlowRoots(irPayload.sections, scenesById);
    const absoluteRoots = Boolean(pageGeometry) && !flowRoots;

    const finalizeRenderedPage = async (pageNodeId: string | null, trace = "") => {
      const headings = irPayload.sections.flatMap((section) => {
        const heading = section.elements.heading?.trim();
        return section.sectionKind !== "navbar" && heading ? [heading] : [];
      });
      const hasExpandedTitle = headings[0]?.startsWith(pageTitle) &&
        /^[ ,，:：]/.test(headings[0].slice(pageTitle.length));
      const final = await runFramerProgram({
        stamp: Date.now().toString(36),
        pagePath: normalizeComparablePath(pagePath),
        pageTitle,
        pageNodeId,
        desktopWidth,
        primaryColor: null,
        rendered,
        flowRoots,
        pageGeometry,
        expectedMarkers: irPayload.sections.map((section) => `readdy-${section.id}`),
        redundantPageTitle: hasExpandedTitle && !headings.includes(pageTitle) ? pageTitle : undefined,
        ops: [],
      });
      recordWarnings(final);
      if (!Array.isArray(final.missingMarkers)) throw new Error("Framer 未回傳區塊讀回結果。");
      if (final.missingMarkers.length > 0) {
        const missing = new Set(final.missingMarkers);
        for (const section of irPayload.sections) {
          if (missing.has(`readdy-${section.id}`)) section.syncStatus = "failed";
        }
        const present = Array.isArray(final.presentMarkers) ? final.presentMarkers.slice(0, 12).join(", ") : "";
        throw new Error(`Framer 讀回缺少區塊（${final.missingMarkers.join(", ")}；畫布現有：${present || "無"}${trace ? `；寫入：${trace}` : ""}），請重試此頁同步。`);
      }
    };

    const effectiveSharedChrome = body.shared_chrome || irPayload.sharedChrome;

    if (preparePage || body.sync_page) {
      const hasUnsynced = irPayload.sections.some((section) => section.syncStatus !== "synced");
      const pending = preparePage ? [] : irPayload.sections.flatMap((section, index) => (hasUnsynced && section.syncStatus === "synced") ? [] : [{
        section, index, bundle: bundleSection(section, irPayload, index, null, scenesById.get(section.id), absoluteRoots, Boolean(pageGeometry), effectiveSharedChrome),
      }]).map((item) => ({ ...item, chars: JSON.stringify(item.bundle).length }));
      const batches: typeof pending[] = [];
      let current: typeof pending = [];
      let size = 0;
      for (const item of pending) {
        if (current.length > 0 && size + item.chars > PAGE_EXEC_CHAR_LIMIT) {
          batches.push(current);
          current = [];
          size = 0;
        }
        current.push(item);
        size += item.chars;
      }
      if (current.length > 0) batches.push(current);
      const batchResults: string[] = [];
      if (!preparePage) addLog("info", `整頁寫入 ${pending.length} 個區塊，分成 ${Math.max(batches.length, 1)} 次 exec`);
      let pageNodeId = preparedPageId ?? irPayload.pageMeta?.framerPageNodeId ?? null;
      let needsSetup = !preparedPageId;
      const recordPreparedPage = (result: Record<string, unknown>) => {
        if (typeof result.pageId !== "string" || !result.pageId) {
          throw new Error("Framer 未回傳已準備的頁面 ID");
        }
        pageNodeId = result.pageId;
        rememberPage(pageNodeId, typeof result.breakpointId === "string" ? result.breakpointId : null);
        needsSetup = false;
      };
      const prepareTarget = async () => {
        const setup = await runFramerProgram({
          stamp: Date.now().toString(36),
          pagePath: normalizeComparablePath(pagePath),
          pageTitle,
          pageNodeId,
          desktopWidth,
          rendered,
          flowRoots,
          pageGeometry,
          primaryColor,
          ops: [],
        });
        recordWarnings(setup);
        recordPreparedPage(setup);
      };
      try {
        if (preparePage || (needsSetup && batches.length === 0)) await prepareTarget();
        if (preparePage) {
          const { error } = await supabase.from("framer_sync_jobs").update({
            status: "syncing",
            ir_payload: irPayload,
            step_logs: existingLogs,
            error_log: null,
            updated_at: new Date().toISOString(),
          }).eq("id", jobId);
          if (error) throw new Error("無法保存 Framer 頁面準備狀態：" + error.message);
          return jsonResponse({ ok: true, prepared: true, mcp_session: serializeSessionHint() });
        }
        for (const [batchIndex, batch] of batches.entries()) {
          try {
            const batchPayload = await runFramerProgram({
              stamp: Date.now().toString(36),
              pagePath: normalizeComparablePath(pagePath),
              pageTitle,
              pageNodeId,
              desktopWidth,
              rendered,
              flowRoots,
              codeComponents: collectCodeComponents(batch.flatMap((item) => item.bundle.ops), effectiveSharedChrome),
              controlTitles: WIDGET_CONTROL_TITLES,
              pageGeometry,
              primaryColor: needsSetup ? primaryColor : null,
              ops: [],
              sections: batch.map((item) => item.bundle),
            });
            recordWarnings(batchPayload);
            if (needsSetup) recordPreparedPage(batchPayload);
            batchResults.push(`${batch.map((b) => b.section.id).join("+")}=>${String(batchPayload.sectionId || "null")}(ops:${batch.map((b) => b.bundle.ops.length).join("+")})`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (isFramerSessionLimitError(message)) throw error;
            const batchChars = batch.reduce((total, item) => total + item.chars, 0);
            if (batch.length > 1 && batchChars > PAGE_EXEC_SMALL_BATCH_CHAR_LIMIT) {
              const middle = Math.ceil(batch.length / 2);
              addLog("warn", `較大批次寫入失敗，拆成兩批重試：${message}`);
              batches.splice(batchIndex + 1, 0, batch.slice(0, middle), batch.slice(middle));
              continue;
            }
            addLog("warn", `整批寫入失敗，改為逐區塊：${message}`);
            if (needsSetup) await prepareTarget();
            for (const item of batch) {
              const singlePayload = await runFramerProgram({
                stamp: Date.now().toString(36),
                pagePath: normalizeComparablePath(pagePath),
                pageTitle,
                pageNodeId,
                desktopWidth,
                rendered,
                flowRoots,
                codeComponents: collectCodeComponents(item.bundle.ops, effectiveSharedChrome),
                controlTitles: WIDGET_CONTROL_TITLES,
                pageGeometry,
                primaryColor: null,
                marker: item.bundle.marker,
                backgroundImage: item.bundle.backgroundImage,
                ops: item.bundle.ops,
              });
              recordWarnings(singlePayload);
              batchResults.push(`${item.section.id}=>${String(singlePayload.sectionId || "null")}(ops:${item.bundle.ops.length})`);
              item.section.syncStatus = "synced";
              await supabase.from("framer_sync_jobs").update({
                current_step: item.index + 1,
                status: "syncing",
                ir_payload: irPayload,
                step_logs: existingLogs,
                updated_at: new Date().toISOString(),
              }).eq("id", jobId);
            }
            continue;
          }
          for (const item of batch) item.section.syncStatus = "synced";
          const last = batch[batch.length - 1];
          await supabase.from("framer_sync_jobs").update({
            current_step: last.index + 1,
            status: "syncing",
            ir_payload: irPayload,
            step_logs: existingLogs,
            updated_at: new Date().toISOString(),
          }).eq("id", jobId);
        }
        if (rendered) await finalizeRenderedPage(pageNodeId, batchResults.join("; "));
        const publish = await publishAfterWrite();
        addLog("info", publish.skipped ? "Framer 已寫入，畫面待覆核。" : "Framer 已寫入。");
        const { error: saveError } = await supabase.from("framer_sync_jobs").update({
          current_step: irPayload.sections.length,
          status: "completed",
          ir_payload: irPayload,
          step_logs: existingLogs,
          error_log: null,
          updated_at: new Date().toISOString(),
        }).eq("id", jobId);
        if (saveError) throw new Error("無法保存 Framer 同步狀態：" + saveError.message);
        return jsonResponse({
          ok: true,
          step_index: irPayload.sections.length,
          page_path: pagePath,
          framer_page_node_id: pageNodeId,
          duration_ms: Date.now() - startedAt,
          tools_discovered: toolNames,
          tool_called: "exec",
          mcp_session: serializeSessionHint(),
          session_reused: reusedSession,
          logs: existingLogs.slice(-6),
          publish,
          job_status: "completed",
        });
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message : String(error);
        const isSessionLimit = isFramerSessionLimitError(rawMsg);
        const displayMsg = isSessionLimit ? formatFramerSessionLimitError(rawMsg) : rawMsg;
        addLog("error", displayMsg);
        await supabase.from("framer_sync_jobs").update({
          status: "failed",
          error_log: displayMsg,
          ir_payload: irPayload,
          step_logs: existingLogs,
          updated_at: new Date().toISOString(),
        }).eq("id", jobId);
        return jsonResponse(
          isSessionLimit
            ? { error: displayMsg, error_code: "framer_session_limit", retry_after_seconds: 360 }
            : { error: displayMsg },
          isSessionLimit ? 429 : 400,
        );
      }
    }

    // Step 0: locate or create the target page, then sync the primary color token.
    if (stepIndex === 0) {
      addLog(
        "info",
        activeSession
          ? `準備同步 mcp.framer.com，目標頁面 ${pagePath}（複用既有工作階段）`
          : `已連線 mcp.framer.com，目標頁面 ${pagePath}`,
      );

      try {
        const payload = await runFramerProgram({
          stamp: Date.now().toString(36),
          pagePath: normalizeComparablePath(pagePath),
          pageTitle,
          pageNodeId: irPayload.pageMeta?.framerPageNodeId || null,
          desktopWidth,
          primaryColor,
          ops: [],
        });
        const pageNodeId = typeof payload.pageId === "string" ? payload.pageId : null;
        const breakpointId = typeof payload.breakpointId === "string" ? payload.breakpointId : null;
        rememberPage(pageNodeId, breakpointId);
        const warnings = Array.isArray(payload.warnings) ? payload.warnings.map(String) : [];
        for (const warning of warnings) addLog("warn", warning);
        const sessionModeLabel = reusedSession ? "複用既有工作階段" : "開啟工作階段";
        addLog(
          "success",
          `已用 exec（${sessionModeLabel}）定位頁面 ${normalizeComparablePath(pagePath)}${pageNodeId ? `（${pageNodeId}）` : ""}${payload.created ? "，並建立缺少的頁面" : ""}，並分別準備 Desktop / Tablet / Phone 三個斷點，主色 ${primaryColor || "未設定"}`,
        );

        await supabase
          .from("framer_sync_jobs")
          .update({
            status: "syncing",
            current_step: 0,
            ir_payload: irPayload,
            step_logs: existingLogs,
            error_log: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", jobId);

        return jsonResponse({
          ok: true,
          step_index: 0,
          duration_ms: Date.now() - startedAt,
          tools_discovered: toolNames,
          tool_called: "exec",
          root_node_id: pageNodeId,
          page_path: pagePath,
          framer_page_node_id: pageNodeId,
          framer_breakpoint_id: breakpointId,
          mcp_session: serializeSessionHint(),
          session_reused: reusedSession,
          logs: existingLogs.slice(-6),
          job_status: "syncing",
        });
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message : String(error);
        const isSessionLimit = isFramerSessionLimitError(rawMsg);
        const displayMsg = isSessionLimit ? formatFramerSessionLimitError(rawMsg) : rawMsg;
        addLog("error", displayMsg);
        await supabase
          .from("framer_sync_jobs")
          .update({
            status: "failed",
            error_log: displayMsg,
            step_logs: existingLogs,
            updated_at: new Date().toISOString(),
          })
          .eq("id", jobId);
        return jsonResponse(
          isSessionLimit
            ? {
                error: displayMsg,
                error_code: "framer_session_limit",
                retry_after_seconds: 360,
                tools_discovered: toolNames,
              }
            : { error: displayMsg, tools_discovered: toolNames },
          isSessionLimit ? 429 : 400,
        );
      }
    }

    // Step 1..N: Write one section only to the matched page node
    const sectionIdx = stepIndex - 1;
    const section = irPayload.sections[sectionIdx];
    if (!section) {
      return jsonResponse({ error: `無效的區塊步驟 step_index=${stepIndex}` }, 400);
    }

    let targetNodeId: string | null = irPayload.pageMeta?.framerPageNodeId || null;
    const toolCalled = "exec";

    const built = bundleSection(section, irPayload, sectionIdx, isSceneNode(body.scene) ? body.scene : null, scenesById.get(section.id), absoluteRoots, Boolean(pageGeometry), effectiveSharedChrome);
    addLog("info", `區塊 [${section.name}] 由伺服器場景寫入（${built.ops.length} 個節點）`);
    try {
      const payload = await runFramerProgram({
        stamp: Date.now().toString(36),
        pagePath: normalizeComparablePath(pagePath),
        pageTitle,
        pageNodeId: targetNodeId,
        desktopWidth,
        rendered,
        flowRoots,
        codeComponents: collectCodeComponents(built.ops, effectiveSharedChrome),
        controlTitles: WIDGET_CONTROL_TITLES,
        pageGeometry,
        primaryColor: null,
        marker: `readdy-${section.id}`,
        backgroundImage: built.backgroundImage,
        ops: built.ops,
      });
      if (typeof payload.pageId !== "string" || !payload.pageId) {
        throw new Error("exec 已執行但未回傳頁面 id");
      }
      targetNodeId = payload.pageId;
      const breakpointId = typeof payload.breakpointId === "string" ? payload.breakpointId : null;
      rememberPage(targetNodeId, breakpointId ?? irPayload.pageMeta?.framerBreakpointId ?? null);
      recordWarnings(payload);
      if (rendered && irPayload.sections.every((candidate) => candidate === section || candidate.syncStatus === "synced")) {
        await finalizeRenderedPage(targetNodeId);
      }
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : String(error);
      const isSessionLimit = isFramerSessionLimitError(rawMsg);
      const displayMsg = isSessionLimit ? formatFramerSessionLimitError(rawMsg) : rawMsg;
      section.syncStatus = "failed";
      addLog("error", `區塊 [${section.name}] 寫入失敗：${displayMsg}`);
      await supabase
        .from("framer_sync_jobs")
        .update({
          status: "failed",
          ir_payload: irPayload,
          error_log: displayMsg,
          step_logs: existingLogs,
          updated_at: new Date().toISOString(),
        })
        .eq("id", jobId);
      return jsonResponse(
        isSessionLimit
          ? {
              error: displayMsg,
              error_code: "framer_session_limit",
              retry_after_seconds: 360,
              tool_called: "exec",
              tools_discovered: toolNames,
            }
          : { error: displayMsg, tool_called: "exec", tools_discovered: toolNames },
        isSessionLimit ? 429 : 400,
      );
    }

    section.syncStatus = "synced";
    const allSynced = irPayload.sections.every((s) => s.syncStatus === "synced");
    const nextStatus = allSynced ? "completed" : "syncing";
    const durationMs = Date.now() - startedAt;
    const sessionModeLabel = reusedSession ? "複用既有工作階段" : "開啟工作階段";

    addLog(
      "success",
      `Step ${stepIndex}/${irPayload.sections.length} [${section.name}] 已分別寫入 Desktop、Tablet、Phone（${sessionModeLabel}，${durationMs}ms）`,
    );
    const publish = await publishAfterWrite();

    await supabase
      .from("framer_sync_jobs")
      .update({
        current_step: stepIndex,
        status: nextStatus,
        ir_payload: irPayload,
        step_logs: existingLogs,
        error_log: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);

    return jsonResponse({
      ok: true,
      step_index: stepIndex,
      section_id: section.id,
      page_path: pagePath,
      framer_page_node_id: targetNodeId,
      duration_ms: durationMs,
      tools_discovered: toolNames,
      tool_called: toolCalled,
      mcp_session: serializeSessionHint(),
      session_reused: reusedSession,
      logs: existingLogs.slice(-4),
      publish,
      job_status: nextStatus,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isFramerSessionLimitError(message)) {
      return jsonResponse({
        error: formatFramerSessionLimitError(message),
        error_code: "framer_session_limit",
        retry_after_seconds: 360,
      }, 429);
    }
    return jsonResponse({ error: message }, 500);
  }
});
