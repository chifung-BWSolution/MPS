/// <reference lib="dom" />

import { CAPTURE_DEVICES, LAYOUT_MEASUREMENT_VERSION, type CaptureDevice, type LayoutRegion, type PageLayout } from "./readdy-layout-score.ts";
import { fitCapturedImage, splitCssLayers } from "./readdy-image-layout.ts";
import { inferContainerStackLayout, type ContainerStyleSnapshot, type FlowChildBox, type InferredContainerLayout } from "./readdy-stack-layout.ts";
import { applyPaintedTextCase, mergePaintedText, readPaintedTextLines, type TextFragment } from "./readdy-text-layout.ts";

// Keep the measurement independent of importer IDs and component names. Framer and
// the source site can render equivalent content with different DOM structures.
function measurePageLayout(version: number): PageLayout {
  const root = document.documentElement;
  const regions: LayoutRegion[] = [];
  const seen = new Set<string>();
  const fragments: TextFragment[] = [];
  function collectText(node: ChildNode, transform: string, clip?: DOMRect) {
    for (const fragment of readPaintedTextLines(node)) {
      const left = Math.max(0, clip?.left ?? -Infinity, fragment.left);
      const right = Math.min(root.clientWidth, clip?.right ?? Infinity, fragment.right);
      const top = Math.max(0, clip?.top ?? -Infinity, fragment.top);
      const bottom = Math.min(root.scrollHeight, clip?.bottom ?? Infinity, fragment.bottom);
      if (right - left >= 1 && bottom - top >= 3) {
        fragments.push({ text: applyPaintedTextCase(fragment.text, transform), left, right, top, bottom });
      }
      if (fragments.length > 4800) throw new Error("頁面超過文字覆核上限");
    }
  }
  function add(key: string, rect: DOMRect, clip?: DOMRect) {
    const left = Math.max(0, rect.left, clip?.left ?? -Infinity);
    const right = Math.min(root.clientWidth, rect.right, clip?.right ?? Infinity);
    const top = Math.max(0, Math.max(rect.top, clip?.top ?? -Infinity) + scrollY);
    const bottom = Math.min(root.scrollHeight, Math.min(rect.bottom, clip?.bottom ?? Infinity) + scrollY);
    if (right - left < 4 || bottom - top < 4) return;
    const signature = JSON.stringify([key, ...[left, top, right, bottom].map(Math.round)]);
    if (seen.has(signature)) return;
    seen.add(signature);
    regions.push({ key, x: left, y: top, width: right - left, height: bottom - top });
    if (regions.length > 2400) throw new Error("頁面超過版面覆核上限");
  }
  function visit(el: Element, clip?: DOMRect) {
    if (el.matches("script,style,link,meta,noscript,template,defs")) return;
    const css = getComputedStyle(el);
    if (css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) return;
    const box = el.getBoundingClientRect();
    const isFloatingFixed = css.position === "fixed" &&
      !el.matches("header,nav") &&
      !el.closest("header,nav") &&
      !el.querySelector("header,nav") &&
      !(box.top <= 4 && Math.abs(box.width - root.clientWidth) < 2);
    if (isFloatingFixed) return;
    if (el.matches("img,svg,canvas,video,iframe") || /url\(|gradient\(/.test(css.backgroundImage)) {
      if (el instanceof HTMLImageElement && el.naturalWidth > 0) {
        const image = fitCapturedImage(box.width, box.height, el.naturalWidth, el.naturalHeight, css.objectFit, css.objectPosition);
        const painted = image && new DOMRect(
          Math.max(box.left, box.left + image.x), Math.max(box.top, box.top + image.y),
          Math.min(box.right, box.left + image.x + image.width) - Math.max(box.left, box.left + image.x),
          Math.min(box.bottom, box.top + image.y + image.height) - Math.max(box.top, box.top + image.y),
        );
        if (!painted || (painted.width > 0 && painted.height > 0)) add("image", painted || box, clip);
      } else if (!(el instanceof HTMLImageElement)) {
        add("image", box, clip);
      }
      if (el.matches("svg,canvas,video,iframe")) return;
    } else if (el !== document.body && (el.matches("button,input,select,textarea") ||
      (box.width >= 48 && box.height >= 20 && css.backgroundColor !== "rgba(0, 0, 0, 0)" &&
        !(box.width >= root.clientWidth - 2 && box.height >= root.scrollHeight - 2) &&
        css.backgroundColor !== "transparent"))) {
      add("surface", box, clip);
    }
    const clipsX = /^(hidden|clip)$/.test(css.overflowX);
    const clipsY = /^(hidden|clip)$/.test(css.overflowY);
    let childClip = clip;
    if (clipsX || clipsY) {
      const left = Math.max(clip?.left ?? -1e6, clipsX ? box.left : -1e6);
      const top = Math.max(clip?.top ?? -1e6, clipsY ? box.top : -1e6);
      const right = Math.min(clip?.right ?? 1e6, clipsX ? box.right : 1e6);
      const bottom = Math.min(clip?.bottom ?? 1e6, clipsY ? box.bottom : 1e6);
      childClip = new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
    }
    for (const child of Array.from(el.childNodes)) {
      if (child instanceof Element) visit(child, childClip);
      else if (child.nodeType === Node.TEXT_NODE) collectText(child, css.textTransform, childClip);
    }
  }
  visit(document.body);
  for (const { text, left, top, right, bottom } of mergePaintedText(fragments)) {
    add("text:" + text.slice(0, 1000), new DOMRect(left, top, right - left, bottom - top));
  }
  const appRoot = document.querySelector("#root, #app, #__next");
  let background = [document.body, root, appRoot]
    .map((el) => (el ? getComputedStyle(el).backgroundColor : "rgba(0, 0, 0, 0)"))
    .find((value) => value && value !== "rgba(0, 0, 0, 0)") || "rgba(0, 0, 0, 0)";
  if (background === "rgba(0, 0, 0, 0)") {
    const shell = (appRoot || document.body).children.length === 1 ? (appRoot || document.body).children[0] : null;
    if (shell) {
      const shellBox = shell.getBoundingClientRect();
      const shellBg = getComputedStyle(shell).backgroundColor;
      if (shellBg && shellBg !== "rgba(0, 0, 0, 0)" && Math.abs(shellBox.width - root.clientWidth) < 2 && shellBox.height >= innerHeight - 2) {
        background = shellBg;
      }
    }
  }
  return { version, width: innerWidth, height: root.scrollHeight, background, regions };
}

// Runs inside Chromium. Keep this function self-contained for Browserless page.evaluate.
async function captureVisiblePage(unwrappedIds: string[] | null = null) {
  const root = document.querySelector("#root, #app, #__next") || document.body;
  const blocks: Array<{ element: Element; id: string }> = [];
  const unwrapped: string[] = [];
  function collectBlocks(container: Element, prefix: string, depth = 0) {
    Array.from(container.children).forEach((element, index) => {
      const id = prefix + "-" + index;
      if (Array.isArray(unwrappedIds)) {
        if (unwrappedIds.includes(id)) {
          unwrapped.push(id);
          collectBlocks(element, id, depth + 1);
          return;
        }
        blocks.push({ element, id });
        return;
      }
      if (depth < 4 && element.matches("div,main") && element.children.length > 0) {
        const css = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        const children = Array.from(element.children);
        const isVerticalFlow = css.display === "block" ||
          (css.display === "flex" && css.flexDirection === "column") ||
          (css.display === "grid" && (!css.gridTemplateColumns || css.gridTemplateColumns === "none" || css.gridTemplateColumns.trim().split(/\s+/).length <= 1));
        const hasAbsoluteChild = children.some((child) => getComputedStyle(child).position === "absolute");
        const wrapsLandmarks = children.some((child) => child.matches("header,nav,main,section,footer,article"));
        const zeroPadding = css.padding
          ? css.padding === "0px"
          : [css.paddingTop, css.paddingRight, css.paddingBottom, css.paddingLeft].every((v) => !v || v === "0px");
        const zeroBorder = css.borderWidth
          ? css.borderWidth === "0px"
          : [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].every((v) => !v || v === "0px");
        const zeroMargin = css.margin
          ? css.margin === "0px"
          : [css.marginTop, css.marginBottom].every((v) => !v || v === "0px");
        const isPageWrapper = isVerticalFlow &&
          (css.position === "static" || (css.position === "relative" && !hasAbsoluteChild)) &&
          (css.backgroundColor === "rgba(0, 0, 0, 0)" || wrapsLandmarks) &&
          (!css.backgroundImage || css.backgroundImage === "none") &&
          (!css.borderRadius || css.borderRadius === "0px") &&
          (!css.maxWidth || css.maxWidth === "none") &&
          zeroPadding && zeroBorder && zeroMargin &&
          Math.abs(box.width - document.documentElement.clientWidth) < 2 &&
          !Array.from(element.childNodes).some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());
        if (isPageWrapper) {
          unwrapped.push(id);
          collectBlocks(element, id, depth + 1);
          return;
        }
      }
      blocks.push({ element, id });
    });
  }
  collectBlocks(root, "dom");
  const round = (n: number) => Math.round(n * 10) / 10 + "px";
  const safeUrl = (value: string | null) => {
    if (!value) return undefined;
    try {
      const url = new URL(value, location.href);
      if (/^(https?:|mailto:|tel:)$/.test(url.protocol)) {
        return url.origin === location.origin ? url.pathname + url.search + url.hash : url.href;
      }
    } catch { /* Unsupported URL. */ }
  };
  let count = 0;
  const limitations = new Set<string>();
  const rasterized = new Map<Element, string>();
  const coverAlignment = (position: string) => {
    const [horizontal, vertical, extra] = (position || "50% 50%").trim().split(/\s+/);
    const horizontalAlignment: Partial<Record<string, "left" | "center" | "right">> = {
      "0%": "left", "50%": "center", "100%": "right", left: "left", center: "center", right: "right",
    };
    const verticalAlignment: Partial<Record<string, "top" | "center" | "bottom">> = {
      "0%": "top", "50%": "center", "100%": "bottom", top: "top", center: "center", bottom: "bottom",
    };
    const x = horizontalAlignment[horizontal];
    const y = verticalAlignment[vertical];
    // Preserve measured cropping for positions Framer's alignment controls cannot represent.
    return !extra && x && y ? { fillImagePositionX: x, fillImagePositionY: y } : undefined;
  };
  const backgrounds = new Map<Element, {
    src: string; x: number; y: number; width: number; height: number;
    cover?: ReturnType<typeof coverAlignment>;
  }[]>();
  const inlineIcons = Array.from(root.querySelectorAll("svg:not(svg svg)")).filter((svg) => {
    const bounds = svg.getBoundingClientRect();
    const style = getComputedStyle(svg);
    return bounds.width > 0 && bounds.height > 0 && style.visibility === "visible" &&
      bounds.width <= 480 && bounds.height <= 480;
  });
  const iconFontElements = Array.from(root.querySelectorAll("i,span")).filter((el) => {
    if (el.children.length > 0 || el.textContent?.trim()) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    const bounds = el.getBoundingClientRect();
    if (bounds.width < 6 || bounds.height < 6 || bounds.width > 96 || bounds.height > 96) return false;
    const before = getComputedStyle(el, "::before");
    const raw = before.content || "";
    if (!raw || raw === "none" || raw === "normal" || raw === '""' || raw === "''") return false;
    const glyph = raw.replace(/^["']|["']$/g, "");
    if (!glyph) return false;
    const cp = glyph.codePointAt(0) ?? 0;
    return cp >= 0xE000 || /\b(ri-|fa-|icon|material)/i.test(`${el.className || ""} ${before.fontFamily || ""}`);
  });
  let rasterBytes = 0;
  async function decodeImage(src: string) {
    const image = new Image();
    image.src = src;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        image.decode(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Image decode timed out")), 1000); }),
      ]);
      return image;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  async function vectorPng(svg: SVGSVGElement, width: number, height: number) {
    const image = await decodeImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/png");
    if (data.length > 65536 || rasterBytes + data.length > 1024 * 1024) throw new Error("Raster image exceeds budget");
    rasterBytes += data.length;
    return data;
  }
  await Promise.all(inlineIcons.slice(0, 48).map(async (svg) => {
    const bounds = svg.getBoundingClientRect();
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(bounds.width));
    clone.setAttribute("height", String(bounds.height));
    const styled = [svg, ...Array.from(svg.querySelectorAll("*"))];
    [clone, ...Array.from(clone.querySelectorAll("*"))].forEach((node, index) => {
      const style = getComputedStyle(styled[index]);
      for (const key of ["color", "fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin"]) {
        const value = style.getPropertyValue(key);
        if (value) (node as SVGElement).style.setProperty(key, value);
      }
    });
    clone.querySelectorAll("script,foreignObject").forEach((element) => element.remove());
    try {
      rasterized.set(svg, await vectorPng(clone, bounds.width * 2, bounds.height * 2));
    } catch {
      limitations.add("部分向量圖示未能保留");
    }
  }));
  for (const el of iconFontElements.slice(0, 64)) {
    try {
      const bounds = el.getBoundingClientRect();
      const before = getComputedStyle(el, "::before");
      const glyph = (before.content || "").replace(/^["']|["']$/g, "");
      if (!glyph) continue;
      const w = Math.max(12, Math.ceil(bounds.width * 2));
      const h = Math.max(12, Math.ceil(bounds.height * 2));
      const iconCanvas = document.createElement("canvas");
      iconCanvas.width = w;
      iconCanvas.height = h;
      const iconCtx = iconCanvas.getContext("2d");
      if (!iconCtx) continue;
      const fontSize = Math.max(10, (Number.parseFloat(before.fontSize) || bounds.height) * 2);
      iconCtx.font = `${before.fontStyle || "normal"} ${before.fontWeight || "400"} ${fontSize}px ${before.fontFamily}`;
      iconCtx.fillStyle = before.color || getComputedStyle(el).color || "#ffffff";
      iconCtx.textAlign = "center";
      iconCtx.textBaseline = "middle";
      iconCtx.fillText(glyph, w / 2, h / 2);
      const data = iconCanvas.toDataURL("image/png");
      if (data.length <= 65536 && rasterBytes + data.length <= 1024 * 1024) {
        rasterBytes += data.length;
        rasterized.set(el, data);
      }
    } catch { /* Keep icon fallback if font glyph rasterization fails. */ }
  }
  const cssBackgrounds = Array.from(root.querySelectorAll("*")).slice(0, 2200).flatMap((element) => {
    const css = getComputedStyle(element);
    return !element.matches("img,svg,svg *") && css.backgroundImage !== "none" && css.visibility === "visible"
      ? [{ element, css }]
      : [];
  });
  await Promise.all(cssBackgrounds.slice(0, 40).map(async ({ element, css }) => {
    const { width, height } = element.getBoundingClientRect();
    if (!width || !height) return;
    const layers = splitCssLayers(css.backgroundImage);
    const get = (value: string, index: number) => {
      const list = splitCssLayers(value);
      return list[index % list.length] || "";
    };
    try {
      if (splitCssLayers(css.backgroundBlendMode).some((mode) => mode !== "normal") ||
        css.backgroundAttachment.includes("fixed")) return;
      const painted = await Promise.all(layers.map(async (layer, index) => {
        const size = get(css.backgroundSize, index);
        const position = get(css.backgroundPosition, index);
        const repeat = get(css.backgroundRepeat, index);
        if (/^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(layer)) {
          const namespace = "http://www.w3.org/2000/svg";
          const svg = document.createElementNS(namespace, "svg");
          const w = Math.min(800, Math.ceil(width));
          const h = Math.min(800, Math.ceil(height));
          svg.setAttribute("width", String(w));
          svg.setAttribute("height", String(h));
          svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
          svg.setAttribute("preserveAspectRatio", "none");
          const foreign = document.createElementNS(namespace, "foreignObject");
          foreign.setAttribute("width", "100%");
          foreign.setAttribute("height", "100%");
          const surface = document.createElementNS("http://www.w3.org/1999/xhtml", "div") as HTMLElement;
          Object.assign(surface.style, {
            width: `${width}px`, height: `${height}px`,
            backgroundImage: layer, backgroundSize: size, backgroundPosition: position, backgroundRepeat: repeat,
          });
          foreign.append(surface);
          svg.append(foreign);
          return { src: await vectorPng(svg, w, h), x: 0, y: 0, width, height };
        }
        if (layer === "none") return null;
        const src = /^url\(["']?([^"']+?)["']?\)$/.exec(layer)?.[1];
        if (!src || !/^https:\/\//i.test(src)) throw new Error("Unsupported background image");
        const image = await decodeImage(src);
        const placed = fitCapturedImage(width, height, image.naturalWidth, image.naturalHeight, size, position);
        if (!placed || Math.abs(placed.width / placed.height - image.naturalWidth / image.naturalHeight) > 0.01 ||
          (repeat !== "no-repeat" && (placed.x > 0.5 || placed.y > 0.5 || placed.x + placed.width < width - 0.5 || placed.y + placed.height < height - 0.5))) {
          throw new Error("Unsupported background layout");
        }
        return { src, ...placed, cover: size === "cover" ? coverAlignment(position) : undefined };
      }));
      backgrounds.set(element, painted.filter((item) => item !== null));
    } catch { /* Keep the original bitmap and report the unsupported paint below. */ }
  }));
  const colorCache = new Map<string, string>();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const color = (value: string) => {
    if (!context || !value || /^(#|rgba?\()/.test(value)) return value;
    const cached = colorCache.get(value);
    if (cached) return cached;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
    const output = `rgba(${r}, ${g}, ${b}, ${+(alpha / 255).toFixed(3)})`;
    colorCache.set(value, output);
    return output;
  };
  type ParentFlow = {
    mode: "stack" | "grid";
    direction?: "horizontal" | "vertical";
    contentWidth: number;
    equalRowSiblings: boolean;
    hasMaxWidth?: boolean;
  };
  const parseSidePx = (specific?: string, shorthand?: string, index = 0): number => {
    const val = specific && specific.endsWith("px") ? Number.parseFloat(specific) : undefined;
    if (val !== undefined && Number.isFinite(val)) return val;
    const parts = String(shorthand || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 0;
    const nums = parts.map((p) => (p.endsWith("px") ? Number.parseFloat(p) || 0 : 0));
    if (nums.length === 1) return nums[0];
    if (nums.length === 2) return nums[index % 2];
    if (nums.length === 3) return nums[index === 0 ? 0 : index === 2 ? 2 : 1];
    return nums[index] ?? 0;
  };
  const toStyleSnapshot = (css: CSSStyleDeclaration): ContainerStyleSnapshot => ({
    display: css.display,
    flexDirection: css.flexDirection,
    flexWrap: css.flexWrap,
    justifyContent: css.justifyContent,
    alignItems: css.alignItems,
    gridTemplateColumns: css.gridTemplateColumns,
    rowGap: css.rowGap,
    columnGap: css.columnGap,
    gap: css.gap,
    padding: css.padding,
    paddingTop: css.paddingTop,
    paddingRight: css.paddingRight,
    paddingBottom: css.paddingBottom,
    paddingLeft: css.paddingLeft,
    borderWidth: css.borderWidth,
    borderTopWidth: css.borderTopWidth,
    borderRightWidth: css.borderRightWidth,
    borderBottomWidth: css.borderBottomWidth,
    borderLeftWidth: css.borderLeftWidth,
  });
  function visit(el: Element, id: string, parent: DOMRect | null, depth: number, parentFlow: ParentFlow | null = null): unknown {
    if (el.matches("script,style,link,meta,noscript,template")) return null;
    if (el.getAttribute("data-readdy-skip") === "1") return null;
    const css = getComputedStyle(el);
    if (css.display === "none" || css.visibility === "hidden" || css.opacity === "0") return null;
    const box = el.getBoundingClientRect();
    const isFloatingFixed = css.position === "fixed" &&
      !el.matches("header,nav") &&
      !el.closest("header,nav") &&
      !el.querySelector("header,nav") &&
      !(box.top <= 4 && Math.abs(box.width - document.documentElement.clientWidth) < 2);
    if (isFloatingFixed) return null;
    if (++count > 1800 || depth > 35) throw new Error("頁面圖層超過單次擷取上限");
    const tag = el.tagName.toLowerCase();
    const hasWidget = Boolean(el.getAttribute("data-readdy-widget"));
    const raster = hasWidget ? undefined : rasterized.get(el);
    if (!hasWidget && !raster && (el.matches("svg,canvas,video,iframe,input,select,textarea") || el.matches("button:not([disabled])"))) {
      limitations.add("互動控制項或媒體需要人工覆核");
      if (el.matches("svg,canvas,video,iframe")) return null;
    }
    const fixed = css.position === "fixed";
    const inFlow = Boolean(parentFlow) && !fixed && css.position !== "absolute";
    const viewportWidth = document.documentElement.clientWidth;
    const fullViewport = Math.abs(box.left) < 1 && Math.abs(box.width - viewportWidth) < 2;
    const fullParent = !parent || (Math.abs(parent.left) < 1 && Math.abs(parent.width - viewportWidth) < 2);
    const padTop = parseSidePx(css.paddingTop, css.padding, 0);
    const padRight = parseSidePx(css.paddingRight, css.padding, 1);
    const padBottom = parseSidePx(css.paddingBottom, css.padding, 2);
    const padLeft = parseSidePx(css.paddingLeft, css.padding, 3);
    const borderTop = parseSidePx(css.borderTopWidth, css.borderWidth, 0);
    const borderRight = parseSidePx(css.borderRightWidth, css.borderWidth, 1);
    const borderBottom = parseSidePx(css.borderBottomWidth, css.borderWidth, 2);
    const borderLeft = parseSidePx(css.borderLeftWidth, css.borderWidth, 3);
    const lineH = Number.parseFloat(css.lineHeight) || (Number.parseFloat(css.fontSize) || 16) * 1.4 || 24;
    const isLeafTextOrButton = el.children.length === 0 && Boolean(el.textContent?.trim());
    const isSingleLine = Math.max(0, box.height - padTop - padBottom - borderTop - borderBottom) <= lineH * 1.6;
    const paintedBackground = backgrounds.get(el);
    const imageUrl = !paintedBackground ? css.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1] : undefined;
    const gradient = !paintedBackground && css.backgroundImage.startsWith("linear-gradient(") && !imageUrl
      ? css.backgroundImage : undefined;
    const borderSide = css.borderTopWidth !== "0px"
      ? css.borderTop
      : css.borderBottomWidth !== "0px"
        ? css.borderBottom
        : css.borderLeftWidth !== "0px"
          ? css.borderLeft
          : css.borderRightWidth !== "0px"
            ? css.borderRight
            : undefined;
    const hasBgColor = css.backgroundColor !== "rgba(0, 0, 0, 0)" && css.backgroundColor !== "transparent";
    const hasFullBleedPaint = Boolean(hasBgColor || imageUrl || gradient || borderSide || paintedBackground?.length);
    const rawMaxW = css.maxWidth && css.maxWidth.endsWith("px") ? Number.parseFloat(css.maxWidth) : undefined;
    const hasExplicitMaxW = Boolean(rawMaxW && Number.isFinite(rawMaxW) && rawMaxW > 0);
    let flowWidth: string = fullViewport && fullParent ? "100%" : round(box.width);
    let inferredMaxWidth: string | undefined;
    if (!parent && hasExplicitMaxW) {
      const centeredInViewport = Math.abs(box.left - (viewportWidth - box.right)) <= 4;
      if (centeredInViewport || fullViewport) {
        flowWidth = "100%";
        inferredMaxWidth = round(rawMaxW!);
      }
    }
    if (inFlow && parentFlow) {
      if (parentFlow.mode === "grid") {
        flowWidth = "1fr";
        if (hasExplicitMaxW) inferredMaxWidth = round(rawMaxW!);
      } else if (parentFlow.direction === "vertical") {
        if (hasExplicitMaxW && (box.width >= rawMaxW! - 4 || Math.abs(box.width - parentFlow.contentWidth) <= 6)) {
          flowWidth = "100%";
          inferredMaxWidth = round(rawMaxW!);
        } else if (Math.abs(box.width - parentFlow.contentWidth) <= 6) {
          flowWidth = "100%";
          if (viewportWidth >= 1024 && !hasFullBleedPaint && !parentFlow.hasMaxWidth && parentFlow.contentWidth >= viewportWidth - 160) {
            inferredMaxWidth = round(box.width);
          }
        } else {
          if (hasExplicitMaxW) inferredMaxWidth = round(rawMaxW!);
          if (isLeafTextOrButton && isSingleLine) {
            flowWidth = "auto";
          } else {
            flowWidth = round(box.width);
          }
        }
      } else if (parentFlow.direction === "horizontal") {
        if (hasExplicitMaxW) inferredMaxWidth = round(rawMaxW!);
        const flexGrow = Number.parseFloat(css.flexGrow || "0") || 0;
        if (flexGrow > 0) {
          flowWidth = `${Math.max(1, Math.round(flexGrow))}fr`;
        } else if (parentFlow.equalRowSiblings) {
          flowWidth = "1fr";
        } else if (isLeafTextOrButton && isSingleLine) {
          flowWidth = "auto";
        } else {
          flowWidth = round(box.width);
        }
      }
    }
    const layout: Record<string, unknown> = {
      width: flowWidth,
      ...(inferredMaxWidth ? { maxWidth: inferredMaxWidth } : {}),
      height: round(box.height),
      position: fixed ? "fixed" : inFlow ? "relative" : parent ? "absolute" : "relative",
      left: round(box.left - (fixed ? 0 : parent?.left ?? 0)),
      top: round(box.top - (fixed ? 0 : parent?.top ?? 0)),
      zIndex: Number.isFinite(Number.parseInt(css.zIndex)) ? Number.parseInt(css.zIndex) : undefined,
      clip: css.overflow === "hidden" || css.overflow === "clip",
    };
    const style = {
      background: css.backgroundColor === "rgba(0, 0, 0, 0)" ? undefined : color(css.backgroundColor),
      backgroundImage: imageUrl,
      gradient,
      radius: css.borderRadius === "0px" ? undefined : css.borderRadius,
      border: borderSide,
      shadow: css.boxShadow && css.boxShadow !== "none" ? css.boxShadow : undefined,
      color: color(css.color),
      fontFamily: css.fontFamily,
      fontSize: css.fontSize,
      fontWeight: Number.parseInt(css.fontWeight),
      lineHeight: css.lineHeight,
      letterSpacing: css.letterSpacing,
      opacity: css.opacity === "1" ? undefined : Number(css.opacity),
      textAlign: css.textAlign === "center" || css.textAlign === "right" || css.textAlign === "justify"
        ? css.textAlign
        : css.textAlign === "end" ? "right" : "left",
    };
    const appearRaw = el.getAttribute("data-readdy-appear");
    let appear: { opacity: number; y: string; delay: number } | undefined;
    if (appearRaw) {
      try {
        const parsed = JSON.parse(appearRaw) as { opacity?: number; y?: string; delay?: number };
        if (typeof parsed.opacity === "number" && typeof parsed.y === "string") {
          appear = { opacity: parsed.opacity, y: parsed.y, delay: Number(parsed.delay) || 0 };
        }
      } catch { /* Ignore malformed appear hint. */ }
    }
    const href = el.matches("a[href]") ? safeUrl(el.getAttribute("href")) : undefined;
    const widgetRaw = el.getAttribute("data-readdy-widget");
    if (widgetRaw) {
      try {
        const widget = JSON.parse(widgetRaw) as { kind?: string; title?: string; states?: Array<{ portrait?: unknown }> };
        if (widget && typeof widget.kind === "string") {
          const widgetLayout: Record<string, unknown> = { ...layout };
          const flowWidgetWidth = inFlow
            ? (parentFlow?.mode === "grid" || parentFlow?.direction === "horizontal" ? "1fr" : "100%")
            : flowWidth;
          if (widget.kind === "accordion" || widget.kind === "tabs" || widget.kind === "state-switch" || widget.kind === "form") {
            widgetLayout.height = "auto";
            widgetLayout.measuredHeight = round(box.height);
            widgetLayout.minHeight = round(
              widget.kind === "accordion"
                ? box.height
                : widget.kind === "form"
                  ? Math.max(box.height, 140)
                  : Math.max(box.height, 120),
            );
            widgetLayout.width = flowWidgetWidth;
          } else if (widget.kind === "marquee") {
            widgetLayout.width = fullViewport && fullParent ? "100%" : flowWidgetWidth;
            widgetLayout.height = round(Math.max(box.height, 56));
          } else if (widget.kind === "mobile-menu") {
            widgetLayout.width = round(Math.max(box.width, 36));
            widgetLayout.height = round(Math.max(box.height, 36));
          } else if (widget.kind === "nav-dropdown") {
            widgetLayout.width = round(Math.max(box.width, 72));
            widgetLayout.height = round(Math.max(box.height, 32));
          } else if (widget.kind === "card-slider") {
            widgetLayout.width = flowWidgetWidth;
            widgetLayout.height = "auto";
            widgetLayout.measuredHeight = round(box.height + 56);
            widgetLayout.minHeight = round(Math.max(box.height + 48, 280));
          } else if (widget.kind === "embed") {
            widgetLayout.width = flowWidgetWidth;
            widgetLayout.height = round(Math.max(box.height, 240));
            widgetLayout.minHeight = round(Math.max(box.height, 240));
          } else if (widget.kind === "carousel") {
            widgetLayout.width = fullViewport && fullParent ? "100%" : flowWidth;
            widgetLayout.height = round(box.height);
          } else if (widget.kind === "navbar") {
            widgetLayout.width = "100%";
            widgetLayout.height = "auto";
            widgetLayout.measuredHeight = round(box.height);
          } else if (widget.kind === "footer") {
            widgetLayout.width = "100%";
            widgetLayout.height = "auto";
            widgetLayout.measuredHeight = round(box.height);
          }
          const widgetNames: Record<string, string> = {
            accordion: "FAQ Accordion",
            carousel: "Hero Carousel",
            "mobile-menu": "Mobile Menu",
            "nav-dropdown": "Nav Dropdown",
            tabs: "Interactive Tabs",
            marquee: "Infinite Marquee",
            "state-switch": Array.isArray(widget.states) && widget.states.some((state) => state?.portrait)
              ? "Case Showcase"
              : "Interactive Switcher",
            form: "Interactive Form",
            "card-slider": "Card Slider",
            embed: "Interactive Embed",
            navbar: "Site Navbar",
            footer: "Site Footer",
          };
          const widgetName = widget.kind === "embed" && typeof widget.title === "string" && widget.title.trim()
            ? widget.title.trim()
            : (widgetNames[widget.kind] || "Interactive Widget");
          return {
            id,
            type: "widget",
            name: widgetName,
            ...(el.matches("header,nav,footer") ? { htmlTag: el.tagName.toLowerCase() } : {}),
            widget,
            layout: widgetLayout,
            style,
            ...(appear ? { appear } : {}),
          };
        }
      } catch { /* Fall back to standard DOM capture if widget payload is malformed. */ }
    }
    if (!paintedBackground && css.backgroundImage !== "none") limitations.add("部分背景圖或漸層需要在 Framer 覆核");
    if (raster) return { id, type: "image", name: el.getAttribute("aria-label") || (el.tagName.toLowerCase() === "svg" ? "SVG" : "Icon"), src: raster, layout, style, ...(appear ? { appear } : {}) };
    if (el instanceof HTMLImageElement) {
      if (!el.naturalWidth && box.width && box.height) limitations.add("部分來源圖片未載入");
      if (!box.width || !box.height || !el.naturalWidth) return null;
      const border = [css.borderLeftWidth, css.borderRightWidth, css.borderTopWidth, css.borderBottomWidth].map((value) => Number.parseFloat(value) || 0);
      const padding = [css.paddingLeft, css.paddingRight, css.paddingTop, css.paddingBottom].map((value) => Number.parseFloat(value) || 0);
      const inset = border.map((value, index) => value + padding[index]);
      const contentWidth = box.width - inset[0] - inset[1];
      const contentHeight = box.height - inset[2] - inset[3];
      const placed = fitCapturedImage(contentWidth, contentHeight, el.naturalWidth, el.naturalHeight, css.objectFit, css.objectPosition);
      const src = el.currentSrc || el.src;
      const cover = css.objectFit === "cover" ? coverAlignment(css.objectPosition) : undefined;
      if (cover && fullViewport && fullParent && inset.every((value) => value === 0)) {
        return {
          id, type: "image", name: el.alt || "Image", src,
          layout: { ...layout, width: "100%", clip: true },
          style: { ...style, ...cover },
          ...(appear ? { appear } : {}),
        };
      }
      const uncropped = Boolean(placed) && Math.abs(placed!.x) < 1 && Math.abs(placed!.y) < 1 &&
        Math.abs(placed!.width - contentWidth) < 1 && Math.abs(placed!.height - contentHeight) < 1;
      if (uncropped && ((inFlow && inset.every((v) => v === 0)) || (fullViewport && fullParent && inset.every((v) => v === 0)))) {
        return {
          id,
          type: "image",
          name: el.alt || "Image",
          src,
          layout: { ...layout, width: inFlow ? flowWidth : "100%", clip: true },
          style,
          ...(appear ? { appear } : {}),
        };
      }
      if (placed) {
        return {
          id, type: parent ? "stack" : "section", name: el.alt || "Image", layout: { ...layout, clip: true }, style,
          ...(appear ? { appear } : {}),
          children: [{
            id: id + "-bitmap", type: "image", name: el.alt || "Image", src,
            layout: {
              position: "absolute", left: round(inset[0] + placed.x), top: round(inset[2] + placed.y),
              width: round(placed.width), height: round(placed.height),
            },
          }],
        };
      }
      limitations.add("部分圖片裁切位置需要覆核");
      return { id, type: "image", name: el.alt || "Image", src, layout, style, ...(appear ? { appear } : {}) };
    }
    const directNodes = Array.from(el.childNodes);
    const flowEls = new Set<Element>();
    const flowBoxes: FlowChildBox[] = [];
    const overlayEls = new Set<Element>();
    const directTexts: ChildNode[] = [];
    let visibleDirectElCount = 0;
    const containerContentLeft = box.left + borderLeft + padLeft;
    const containerContentRight = box.right - borderRight - padRight;
    const containerContentWidth = Math.max(0, containerContentRight - containerContentLeft);
    for (const child of directNodes) {
      if (child instanceof Element) {
        if (child.tagName === "BR") continue;
        if (child.matches("script,style,link,meta,noscript,template") || child.getAttribute("data-readdy-skip") === "1") continue;
        const cCss = getComputedStyle(child);
        if (cCss.display === "none" || cCss.visibility === "hidden" || cCss.opacity === "0") continue;
        const cBox = child.getBoundingClientRect();
        const cFloating = cCss.position === "fixed" &&
          !child.matches("header,nav") &&
          !child.closest("header,nav") &&
          !child.querySelector("header,nav") &&
          !(cBox.top <= 4 && Math.abs(cBox.width - viewportWidth) < 2);
        if (cFloating || cBox.width <= 0 || cBox.height <= 0) continue;
        visibleDirectElCount++;
        if (cCss.position === "absolute" || cCss.position === "fixed") {
          overlayEls.add(child);
        } else {
          const cMarginL = parseSidePx(cCss.marginLeft, cCss.margin, 3);
          const cMarginR = parseSidePx(cCss.marginRight, cCss.margin, 1);
          const cMaxW = cCss.maxWidth && cCss.maxWidth.endsWith("px") ? Number.parseFloat(cCss.maxWidth) : undefined;
          const cHasPaint = (cCss.backgroundColor !== "rgba(0, 0, 0, 0)" && cCss.backgroundColor !== "transparent") ||
            cCss.backgroundImage !== "none" ||
            Boolean(backgrounds.get(child)?.length);
          const centered = (cMarginL > 2 && cMarginR > 2 && Math.abs(cMarginL - cMarginR) <= 4) ||
            (Boolean(cMaxW && cMaxW > 0) && Math.abs((cBox.left - containerContentLeft) - (containerContentRight - cBox.right)) <= 4) ||
            (viewportWidth >= 1024 && !hasExplicitMaxW && !inferredMaxWidth && Math.abs(cBox.width - containerContentWidth) <= 6 &&
              containerContentWidth >= viewportWidth - 160 && !cHasPaint);
          flowEls.add(child);
          flowBoxes.push({
            left: cBox.left,
            top: cBox.top,
            right: cBox.right,
            bottom: cBox.bottom,
            width: cBox.width,
            height: cBox.height,
            centered,
          });
        }
      } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        directTexts.push(child);
      }
    }

    if (!parent && !hasExplicitMaxW && fullViewport && viewportWidth >= 1024 && !hasFullBleedPaint && !fixed && overlayEls.size === 0) {
      layout.maxWidth = round(viewportWidth);
    }

    const isLeafFlowText = visibleDirectElCount === 0 && directTexts.length > 0 && !paintedBackground?.length;
    const inferred: InferredContainerLayout | null = isLeafFlowText
      ? null
      : inferContainerStackLayout(
          { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height },
          toStyleSnapshot(css),
          flowBoxes,
          visibleDirectElCount > 0 && directTexts.length > 0,
        );

    let childParentFlow: ParentFlow | null = null;
    if (isLeafFlowText) {
      const paddingStr = padTop <= 0.5 && padRight <= 0.5 && padBottom <= 0.5 && padLeft <= 0.5
        ? undefined
        : `${Math.round(padTop * 10) / 10}px ${Math.round(padRight * 10) / 10}px ${Math.round(padBottom * 10) / 10}px ${Math.round(padLeft * 10) / 10}px`;
      layout.mode = "stack";
      layout.direction = "vertical";
      layout.align = style.textAlign === "center" ? "center" : style.textAlign === "right" ? "end" : "start";
      if (paddingStr) layout.padding = paddingStr;
      layout.measuredHeight = round(box.height);
      layout.height = "auto";
      if (!inFlow) layout.minHeight = round(box.height);
    } else if (inferred) {
      layout.mode = inferred.mode;
      if (inferred.direction) layout.direction = inferred.direction;
      if (inferred.columns !== undefined) layout.columns = inferred.columns;
      if (inferred.gap) layout.gap = inferred.gap;
      if (inferred.padding) layout.padding = inferred.padding;
      if (inferred.align) layout.align = inferred.align;
      if (inferred.justify) layout.justify = inferred.justify;
      layout.measuredHeight = round(box.height);
      layout.height = "auto";
      const minH = Number.parseFloat(css.minHeight || "0") || 0;
      let extraHeight = false;
      if (inferred.mode === "stack" && inferred.direction === "horizontal" && flowBoxes.length > 0) {
        const maxChildH = Math.max(...flowBoxes.map((b) => b.height));
        extraHeight = box.height > maxChildH + padTop + padBottom + borderTop + borderBottom + 4;
      } else if (inferred.mode === "stack" && inferred.direction === "vertical" && (inferred.justify === "center" || inferred.justify === "end") && flowBoxes.length > 0) {
        const spanH = flowBoxes[flowBoxes.length - 1].bottom - flowBoxes[0].top;
        extraHeight = box.height > spanH + padTop + padBottom + borderTop + borderBottom + 4;
      }
      if (overlayEls.size > 0 || Boolean(paintedBackground?.length) || minH > 0 || extraHeight) {
        layout.minHeight = round(Math.max(box.height, minH));
      }
      const contentWidth = Math.max(0, box.width - padLeft - padRight - borderLeft - borderRight);
      const equalRowSiblings = inferred.mode === "stack" &&
        inferred.direction === "horizontal" &&
        flowBoxes.length >= 2 &&
        (Math.max(...flowBoxes.map((b) => b.width)) - Math.min(...flowBoxes.map((b) => b.width))) <= 6 &&
        flowBoxes.reduce((sum, b) => sum + b.width, 0) >= contentWidth * 0.85;
      childParentFlow = {
        mode: inferred.mode,
        direction: inferred.direction,
        contentWidth,
        equalRowSiblings,
        hasMaxWidth: Boolean(layout.maxWidth) || Boolean(parentFlow?.hasMaxWidth),
      };
    } else if (flowBoxes.length > 0 && inFlow && layout.width === "100%" && !layout.maxWidth && viewportWidth >= 1024) {
      layout.maxWidth = round(box.width);
    }

    const children: unknown[] = [];
    if (paintedBackground?.length) {
      const responsiveCover = fullViewport && paintedBackground.some((layer) => layer.cover);
      children.push({
        id: id + "-background", type: "stack", name: "Background",
        layout: { position: "absolute", left: "0px", top: "0px", width: "100%", height: responsiveCover ? "100%" : round(box.height), clip: true },
        style: { radius: style.radius },
        children: paintedBackground.slice().reverse().map(({ src, x, y, width, height, cover }, index) => ({
          id: id + "-background-" + index, name: "Background image", type: "image", src,
          layout: fullViewport && cover ? {
            position: "absolute", left: "0px", top: "0px", width: "100%", height: "100%",
          } : {
            position: "absolute",
            left: round(x),
            top: round(y),
            width: fullViewport && Math.abs(x) < 1 && Math.abs(width - box.width) < 2 ? "100%" : round(width),
            height: round(height),
          },
          ...(fullViewport && cover ? { style: cover } : {}),
        })),
      });
    }
    if (isLeafFlowText) {
      const combined = directNodes.map((node) => {
        if (node instanceof Element && node.tagName === "BR") return "\n";
        return node.nodeType === Node.TEXT_NODE ? node.textContent || "" : "";
      }).join("");
      const normalized = applyPaintedTextCase(combined, css.textTransform).replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").trim();
      if (normalized) {
        const narrow = parentFlow ? box.width < parentFlow.contentWidth - 8 : false;
        children.push({
          id: id + "-0",
          type: "text",
          text: normalized,
          htmlTag: /^h[1-6]$/.test(tag) ? tag : "p",
          layout: {
            position: "relative",
            width: isSingleLine && narrow ? "auto" : "100%",
            height: "auto",
          },
          style: { ...style, opacity: undefined },
        });
      }
    } else {
      const fontPx = (value: string | null | undefined) => Math.round(Number.parseFloat(value || "") || 0);
      const linePx = (value: string | null | undefined, size: number) => {
        const parsed = value && value.endsWith("px") ? Number.parseFloat(value) : NaN;
        return Number.isFinite(parsed) && parsed > 0 ? parsed : Math.max(12, size * 1.35);
      };
      const normAlign = (value: string | null | undefined) =>
        value === "center" || value === "right" || value === "justify"
          ? value
          : value === "end" ? "right" : "left";
      const hasVisualBox = (target: Element, targetCss: CSSStyleDeclaration) => {
        if (targetCss.backgroundColor && targetCss.backgroundColor !== "rgba(0, 0, 0, 0)" && targetCss.backgroundColor !== "transparent") return true;
        if (targetCss.backgroundImage && targetCss.backgroundImage !== "none") return true;
        if (backgrounds.get(target)?.length) return true;
        if (targetCss.boxShadow && targetCss.boxShadow !== "none") return true;
        const borderWidths = [targetCss.borderTopWidth, targetCss.borderRightWidth, targetCss.borderBottomWidth, targetCss.borderLeftWidth];
        if (borderWidths.some((side, idx) => parseSidePx(side, targetCss.borderWidth, idx) > 0.5)) return true;
        const paddings = [targetCss.paddingTop, targetCss.paddingRight, targetCss.paddingBottom, targetCss.paddingLeft];
        if (paddings.some((side, idx) => parseSidePx(side, targetCss.padding, idx) > 0.5)) return true;
        return false;
      };
      const readPlainText = (node: Node, transform: string): string => {
        if (node.nodeType === Node.TEXT_NODE) return applyPaintedTextCase(node.textContent || "", transform);
        if (node instanceof Element) {
          if (node.tagName === "BR") return "\n";
          if (node.matches("script,style,noscript,template") || node.getAttribute("data-readdy-skip") === "1") return "";
          const nCss = getComputedStyle(node);
          if (nCss.display === "none" || nCss.visibility === "hidden" || nCss.opacity === "0") return "";
          const nextTransform = nCss.textTransform && nCss.textTransform !== "none" ? nCss.textTransform : transform;
          const childList = Array.from(node.childNodes || []);
          if (childList.length) return childList.map((item) => readPlainText(item, nextTransform)).join("");
          return applyPaintedTextCase(node.textContent || "", nextTransform);
        }
        return "";
      };
      const inlineSentence = /^(p|span|h[1-6]|em|strong|small|label)$/.test(tag);
      const canMergeText = layout.mode !== "grid" &&
        !(layout.mode === "stack" && layout.direction === "horizontal" && !inlineSentence);
      const inlineTags = new Set(["SPAN", "BR", "EM", "STRONG", "B", "I", "SMALL", "WBR", "SUB", "SUP", "MARK"]);
      const plainTextElement = (target: Element) => {
        if (!canMergeText || target.matches("li,a[href],img,svg,video,button,input,textarea,select,form,iframe,canvas")) return false;
        if (target.getAttribute("data-readdy-widget") || target.getAttribute("data-readdy-skip") === "1" || target.getAttribute("data-readdy-appear")) return false;
        if (target.querySelector("a[href],img,svg,video,button,input,textarea,select,form,iframe,canvas")) return false;
        if (Array.from(target.children).some((nested) => !inlineTags.has(nested.tagName))) return false;
        const targetCss = getComputedStyle(target);
        if (targetCss.display === "none" || targetCss.visibility === "hidden" || targetCss.opacity === "0") return false;
        if (targetCss.position === "absolute" || targetCss.position === "fixed") return false;
        if (hasVisualBox(target, targetCss)) return false;
        const targetMaxW = targetCss.maxWidth && targetCss.maxWidth.endsWith("px") ? Number.parseFloat(targetCss.maxWidth) : undefined;
        if (targetMaxW && Number.isFinite(targetMaxW) && containerContentWidth > 0 && targetMaxW < containerContentWidth - 8) return false;
        const targetBox = target.getBoundingClientRect();
        if (targetBox.width <= 0 || targetBox.height <= 0) return false;
        const size = fontPx(targetCss.fontSize);
        if (!size || !(target.textContent || "").trim()) return false;
        return Array.from(target.querySelectorAll("*")).every((nested) => {
          if (nested.tagName === "BR") return true;
          const nestedCss = getComputedStyle(nested);
          if (nestedCss.display === "none" || nestedCss.visibility === "hidden" || nestedCss.opacity === "0") return true;
          if (hasVisualBox(nested, nestedCss)) return false;
          return fontPx(nestedCss.fontSize) === size;
        });
      };
      type TextPiece = {
        text: string;
        left: number;
        top: number;
        right: number;
        bottom: number;
        size: number;
        lineH: number;
        color: string;
        weight: number;
        align: string;
        source: Element;
        ink: boolean;
      };
      const pieces: TextPiece[] = [];
      const nextRow = (previous: TextPiece, piece: TextPiece) =>
        piece.top >= previous.bottom - 2 ||
        piece.top - previous.top > Math.max(6, Math.min(previous.lineH, piece.lineH) * 0.45);
      const flushPieces = () => {
        if (!pieces.length) return;
        const ordered = pieces.slice().sort((a, b) => a.top - b.top || a.left - b.left);
        let text = "";
        let previous: TextPiece | null = null;
        const rowSpans: Array<{ left: number; right: number; top: number; bottom: number; ink: boolean; source: Element }> = [];
        const activePieces: TextPiece[] = [];
        for (const piece of ordered) {
          const part = piece.text.replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").trim();
          if (!part) continue;
          activePieces.push(piece);
          const row = !previous || nextRow(previous, piece);
          if (!previous) text = part;
          else if (row) text += "\n" + part;
          else text += (/\s$/.test(text) ? "" : " ") + part;
          if (row) {
            rowSpans.push({
              left: piece.left,
              right: piece.right,
              top: piece.top,
              bottom: piece.bottom,
              ink: piece.ink,
              source: piece.source,
            });
          } else {
            const currentRow = rowSpans[rowSpans.length - 1];
            currentRow.left = Math.min(currentRow.left, piece.left);
            currentRow.right = Math.max(currentRow.right, piece.right);
            currentRow.top = Math.min(currentRow.top, piece.top);
            currentRow.bottom = Math.max(currentRow.bottom, piece.bottom);
            currentRow.ink = currentRow.ink && piece.ink;
          }
          previous = piece;
        }
        if (text && activePieces.length && rowSpans.length) {
          const sourceCss = getComputedStyle(activePieces[0].source);
          const left = Math.min(...activePieces.map((piece) => piece.left));
          const top = Math.min(...activePieces.map((piece) => piece.top));
          const bottom = Math.max(...activePieces.map((piece) => piece.bottom));
          const sourceTag = activePieces[0].source.tagName.toLowerCase();
          const rowWidth = Math.max(...rowSpans.map((span) => span.right - span.left));
          const widthBuffer = activePieces.some((piece) => piece.ink)
            ? Math.max(12, rowWidth * 0.06)
            : Math.max(8, rowWidth * 0.05);
          const width = rowWidth + widthBuffer;
          const rawLineHeight = sourceCss.lineHeight;
          const parsedLineHeight = rawLineHeight && rawLineHeight.endsWith("px") ? Number.parseFloat(rawLineHeight) : NaN;
          const hasExplicitLineHeight = Number.isFinite(parsedLineHeight) && parsedLineHeight > 0;
          const sourceSize = fontPx(sourceCss.fontSize) || activePieces[0].size || 16;
          const sameSourceInkStride =
            !hasExplicitLineHeight &&
            rowSpans.length > 1 &&
            rowSpans[0].ink &&
            rowSpans[1].ink &&
            rowSpans[0].source === rowSpans[1].source
              ? rowSpans[1].top - rowSpans[0].top
              : 0;
          const validStride = sameSourceInkStride >= sourceSize * 0.9 && sameSourceInkStride <= sourceSize * 2.2
            ? sameSourceInkStride
            : 0;
          const resolvedLineHeight = hasExplicitLineHeight
            ? rawLineHeight
            : validStride > 0
              ? Math.round(validStride * 10) / 10 + "px"
              : rawLineHeight;
          const pieceLineH = linePx(resolvedLineHeight, sourceSize);
          const singleLinePiece = rowSpans.length <= 1 && !text.includes("\n") && (bottom - top) <= pieceLineH * 1.6;
          const narrowPiece = containerContentWidth > 0 ? rowWidth < containerContentWidth - 8 : true;
          const isVerticalStack = layout.mode === "stack" && layout.direction !== "horizontal";
          const isHorizontalStack = layout.mode === "stack" && layout.direction === "horizontal";
          let textLayout: Record<string, unknown>;
          if (isVerticalStack) {
            const needsAutoInVertical = singleLinePiece && narrowPiece &&
              (layout.align === "center" || layout.align === "end");
            textLayout = { position: "relative", width: needsAutoInVertical ? "auto" : "100%", height: "auto" };
          } else if (isHorizontalStack) {
            const flexGrow = Number.parseFloat(sourceCss.flexGrow || "0") || 0;
            const hWidth = singleLinePiece && narrowPiece
              ? "auto"
              : flexGrow > 0
                ? `${Math.max(1, Math.round(flexGrow))}fr`
                : !narrowPiece
                  ? "100%"
                  : round(Math.max(24, width));
            textLayout = { position: "relative", width: hWidth, height: "auto" };
          } else {
            textLayout = {
              position: "absolute",
              left: round(left - box.left),
              top: round(top - box.top),
              width: round(Math.max(24, width)),
              height: "auto",
            };
          }
          children.push({
            id: id + "-text-" + children.length,
            type: "text",
            text,
            htmlTag: /^h[1-6]$/.test(sourceTag) ? sourceTag : "p",
            layout: textLayout,
            style: {
              color: color(sourceCss.color),
              fontFamily: sourceCss.fontFamily,
              fontSize: sourceCss.fontSize,
              fontWeight: Number.parseInt(sourceCss.fontWeight, 10),
              lineHeight: resolvedLineHeight,
              letterSpacing: sourceCss.letterSpacing,
              textAlign: normAlign(sourceCss.textAlign),
            },
          });
        }
        pieces.length = 0;
      };
      const pushPiece = (piece: TextPiece) => {
        const previous = pieces[pieces.length - 1];
        const canMergeWithPrev = !previous || (() => {
          if (previous.size !== piece.size) return false;
          const sameLine = !nextRow(previous, piece);
          const sameColor = previous.color === piece.color;
          const sameWeight = previous.weight === piece.weight;
          const sameAlign = previous.align === piece.align;
          const line = Math.max(8, previous.lineH, piece.lineH);
          if (sameLine) {
            const inlineRun = inlineSentence && layout.mode !== "stack" && (previous.ink || piece.ink);
            if (!inlineRun && (!sameColor || !sameWeight || !sameAlign)) return false;
            const gap = piece.left - previous.right;
            return gap <= line * 0.85;
          }
          if (layout.mode === "stack" && layout.direction === "vertical" && !previous.ink && !piece.ink) {
            return false;
          }
          if (!sameColor || !sameWeight || !sameAlign) return false;
          const gap = piece.top - previous.bottom;
          if (!previous.ink && !piece.ink) {
            if (gap > 2) return false;
          } else if (gap > line * 0.85) {
            return false;
          }
          if (piece.align === "left" && Math.abs(piece.left - previous.left) > Math.max(16, line)) {
            return false;
          }
          return true;
        })();
        if (!canMergeWithPrev) flushPieces();
        pieces.push(piece);
      };
      directNodes.forEach((child, index) => {
        if (child instanceof Element) {
          if (child.tagName === "BR" && pieces.length) {
            const previous = pieces[pieces.length - 1];
            pieces.push({
              ...previous,
              text: "\n",
              left: previous.left,
              top: previous.bottom,
              right: previous.left,
              bottom: previous.bottom + 1,
            });
            return;
          }
          if (plainTextElement(child)) {
            const childCss = getComputedStyle(child);
            const childBox = child.getBoundingClientRect();
            const childSize = fontPx(childCss.fontSize);
            pushPiece({
              text: readPlainText(child, childCss.textTransform),
              left: childBox.left,
              top: childBox.top,
              right: childBox.right,
              bottom: childBox.bottom,
              size: childSize,
              lineH: linePx(childCss.lineHeight, childSize),
              color: color(childCss.color),
              weight: Number.parseInt(childCss.fontWeight, 10) || 400,
              align: normAlign(childCss.textAlign),
              source: child,
              ink: false,
            });
            return;
          }
          flushPieces();
          const nextFlow = flowEls.has(child) ? childParentFlow : null;
          const node = visit(child, id + "-" + index, box, depth + 1, nextFlow);
          if (node) children.push(node);
          return;
        }
        if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
          const size = fontPx(css.fontSize);
          const elLineH = linePx(css.lineHeight, size);
          const elColor = color(css.color);
          const elWeight = Number.parseInt(css.fontWeight, 10) || 400;
          const elAlign = normAlign(css.textAlign);
          const lines = readPaintedTextLines(child);
          if (canMergeText) {
            for (const line of lines) {
              pushPiece({
                text: applyPaintedTextCase(line.text, css.textTransform),
                left: line.left,
                top: line.top,
                right: line.right,
                bottom: line.bottom,
                size,
                lineH: elLineH,
                color: elColor,
                weight: elWeight,
                align: elAlign,
                source: el,
                ink: true,
              });
            }
          } else if (lines.length) {
            pushPiece({
              text: lines.map((line) => applyPaintedTextCase(line.text, css.textTransform)).join("\n"),
              left: Math.min(...lines.map((line) => line.left)),
              top: Math.min(...lines.map((line) => line.top)),
              right: Math.max(...lines.map((line) => line.right)),
              bottom: Math.max(...lines.map((line) => line.bottom)),
              size,
              lineH: elLineH,
              color: elColor,
              weight: elWeight,
              align: elAlign,
              source: el,
              ink: true,
            });
            flushPieces();
          }
        }
      });
      flushPieces();
    }
    type PaintLayer = {
      type?: string;
      src?: string;
      text?: string;
      layout?: Record<string, string | number | boolean>;
      style?: { background?: string; backgroundImage?: string; gradient?: string; color?: string };
      widget?: { kind?: string; contrastOverlay?: boolean };
      children?: PaintLayer[];
    };
    const layers = children as PaintLayer[];
    const hasText = (layer: PaintLayer): boolean =>
      Boolean(layer.text) || Boolean(layer.children?.some(hasText));
    const hasLightText = (layer: PaintLayer): boolean => {
      // Text on its own filled control already has a separate background.
      if (layer.style?.background) return false;
      const rgb = layer.style?.color?.match(/^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/);
      return Boolean(layer.text && rgb && rgb.slice(1).every((channel) => Number(channel) >= 235)) ||
        Boolean(layer.children?.some(hasLightText));
    };
    const hasPhoto = (layer: PaintLayer): boolean =>
      /^https:\/\//i.test(layer.src || layer.style?.backgroundImage || "") ||
      layer.widget?.kind === "carousel" || Boolean(layer.children?.some(hasPhoto));
    const shadeCarousel = (layer: PaintLayer): boolean => {
      if (layer.widget?.kind === "carousel") {
        layer.widget.contrastOverlay = true;
        return true;
      }
      return Boolean(layer.children?.some(shadeCarousel));
    };
    const coversSection = (layer: PaintLayer) => {
      const bounds = layer.layout;
      return bounds?.position === "absolute" &&
        Math.abs(Number.parseFloat(String(bounds.left))) <= 1 &&
        Math.abs(Number.parseFloat(String(bounds.top))) <= 1 &&
        (bounds.width === "100%" || Math.abs(Number.parseFloat(String(bounds.width)) - box.width) <= 2) &&
        Math.abs(Number.parseFloat(String(bounds.height)) - box.height) <= 2;
    };
    const hasOverlay = (layer: PaintLayer): boolean =>
      Boolean(layer.style?.gradient || (layer.style?.background && !hasPhoto(layer))) ||
      Boolean(layer.children?.some((child) => coversSection(child) && hasOverlay(child)));
    const foregroundIndex = layers.findIndex(hasText);
    if (foregroundIndex >= 0 && layers.slice(foregroundIndex).some(hasLightText)) {
      const backdrop = layers.slice(0, foregroundIndex).filter(coversSection);
      const photo = backdrop.filter(hasPhoto).at(-1);
      const photoIndex = photo ? backdrop.indexOf(photo) : 0;
      const carouselShaded = backdrop.some(shadeCarousel);
      const cssPhoto = /^https:\/\//i.test(imageUrl || "") ||
        Boolean(paintedBackground?.some((item) => /^https:\/\//i.test(item.src)));
      if (!carouselShaded && (photo || cssPhoto) &&
        !/gradient\(/.test(css.backgroundImage || "") &&
        !backdrop.slice(photoIndex).some(hasOverlay)) {
        // Keep the translucent gradient in the same asset pipeline as captured CSS gradients.
        const mask = document.createElement("canvas");
        const scale = Math.min(1, 400 / Math.max(box.width, box.height));
        mask.width = Math.max(1, Math.round(box.width * scale));
        mask.height = Math.max(1, Math.round(box.height * scale));
        const paint = mask.getContext("2d");
        if (paint) {
          const shade = paint.createLinearGradient(0, 0, mask.width, 0);
          shade.addColorStop(0, "rgba(0, 0, 0, 0.68)");
          shade.addColorStop(1, "rgba(0, 0, 0, 0.59)");
          paint.fillStyle = shade;
          paint.fillRect(0, 0, mask.width, mask.height);
          const imageIndex = photo ? layers.indexOf(photo) : -1;
          children.splice(imageIndex + 1, 0, {
            id: id + "-contrast-overlay", type: "image", name: "Text Contrast Overlay",
            src: mask.toDataURL("image/png"),
            layout: {
              position: "absolute", left: "0px", top: "0px",
              width: "100%", height: round(box.height), zIndex: photo?.layout?.zIndex,
            },
          });
        }
      }
    }
    if (layout.mode === "stack" || layout.mode === "grid") {
      const hasInFlowChild = children.some((item) => {
        const pos = (item as { layout?: { position?: string } })?.layout?.position;
        return pos !== "absolute" && pos !== "fixed";
      });
      if (!hasInFlowChild) {
        delete layout.mode;
        delete layout.direction;
        delete layout.columns;
        delete layout.gap;
        delete layout.padding;
        delete layout.align;
        delete layout.justify;
        delete layout.measuredHeight;
        delete layout.minHeight;
        layout.height = round(box.height);
      }
    }
    if (!children.length && !style.background && !imageUrl && !gradient && !style.border) return null;
    if (css.display === "contents") limitations.add("display: contents 版面需要人工覆核");
    return { id, type: parent ? "stack" : "section", name: el.getAttribute("aria-label") || tag, htmlTag: tag, href, layout, style, ...(appear ? { appear } : {}), children };
  }
  const scenes = (blocks.length ? blocks : [{ element: root, id: "dom-0" }])
    .map(({ element, id }) => visit(element, id, null, 0)).filter(Boolean);
  return { scenes, limitations: [...limitations], unwrapped };
}

export const VIEWPORTS = { tablet: 834, phone: 390 } as const;

// Load scroll-triggered content for the editable scene and retain its entrance hint.
async function prepareScrollReveals() {
  const start = window.scrollY;
  const viewport = window.innerHeight;
  const maxScroll = document.documentElement.scrollHeight - viewport;
  if (maxScroll <= start) return;

  const candidates = Array.from(document.body.querySelectorAll<HTMLElement>("*")).flatMap((element) => {
    if (element.closest('header,nav,footer,dialog,[role="dialog"],[aria-hidden="true"],svg')) return [];
    const css = getComputedStyle(element);
    const opacity = Number(css.opacity);
    if (css.display === "none" || css.position === "fixed" || css.position === "sticky" ||
      (opacity > 0.01 && css.visibility !== "hidden")) return [];
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.bottom <= 0) return [];
    const y = css.transform === "none" ? 0 : new DOMMatrixReadOnly(css.transform).m42;
    const hasMotion = css.transform !== "none" ||
      (css.transitionDuration.split(",").some((duration) => Number.parseFloat(duration) > 0) &&
        css.transitionProperty.split(",").some((property) => /^(all|opacity|visibility|transform)$/.test(property.trim())));
    if (rect.top < viewport && !hasMotion) return [];
    return [{ element, top: rect.top + start - y, bottom: rect.bottom + start - y, y }];
  });
  if (!candidates.length) return;

  const settle = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const pending = new Set(candidates);
  const revealed = new Map<HTMLElement, { opacity: string; visibility: string; transform: string }>();
  try {
    for (let top = Math.min(start + 1, maxScroll); pending.size; top = Math.min(top + viewport * 0.75, maxScroll)) {
      window.scrollTo({ top, behavior: "instant" });
      await settle();
      for (const candidate of pending) {
        if (candidate.top >= top + viewport) continue;
        if (candidate.bottom <= top) {
          pending.delete(candidate);
          continue;
        }
        const { element, y } = candidate;
        for (const animation of element.getAnimations()) {
          if ("transitionProperty" in animation && /^(opacity|transform|visibility)$/.test(String(animation.transitionProperty))) {
            animation.finish();
          }
        }
        const css = getComputedStyle(element);
        if (css.visibility !== "visible" || Number(css.opacity) <= 0.01) continue;
        const finalY = css.transform === "none" ? 0 : new DOMMatrixReadOnly(css.transform).m42;
        element.setAttribute("data-readdy-appear", JSON.stringify({ opacity: 0, y: Math.round(y - finalY) + "px", delay: 0 }));
        revealed.set(element, { opacity: css.opacity, visibility: css.visibility, transform: css.transform });
        pending.delete(candidate);
      }
      if (top === maxScroll) break;
    }
  } finally {
    window.scrollTo({ top: start, behavior: "instant" });
    await settle();
  }
  // Replayable reveals can disappear again when the probe returns to the top.
  for (const [element, visibleStyle] of revealed) {
    const css = getComputedStyle(element);
    if (css.visibility === "visible" && Number(css.opacity) >= Number(visibleStyle.opacity) - 0.01) continue;
    for (const [property, value] of Object.entries(visibleStyle)) element.style.setProperty(property, value, "important");
  }
}

// Runs inside Chromium around the interaction probes, after the source screenshot.
async function discardProbeOverlays(probe: () => Promise<void>): Promise<void> {
  const dialogSelector = 'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"]';
  const visibleOverlays = () => {
    const width = document.documentElement.clientWidth;
    const height = window.innerHeight;
    return Array.from(document.body.querySelectorAll<HTMLElement>("*")).filter((element) => {
      const css = getComputedStyle(element);
      const dialog = element.matches(dialogSelector);
      if (!dialog && css.position !== "fixed") return false;
      if (css.display === "none" || css.visibility === "hidden" || Number(css.opacity) === 0) return false;
      const bounds = element.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1) return false;
      return dialog || (bounds.left <= 4 && bounds.top <= 4 &&
        bounds.right >= width - 4 && bounds.bottom >= height - 4);
    });
  };
  const before = new Set(visibleOverlays());
  const overflow = [document.documentElement, document.body].map(({ style }) => ({
    style,
    value: style.getPropertyValue("overflow"),
    priority: style.getPropertyPriority("overflow"),
  }));

  await probe();

  const opened = visibleOverlays().filter((element) => !before.has(element));
  if (opened.length === 0) return;
  for (const element of opened) {
    element.setAttribute("data-readdy-skip", "1");
    element.style.setProperty("display", "none", "important");
  }
  for (const { style, value, priority } of overflow) {
    style.setProperty("overflow", value, priority);
  }
}

// Record initial & scrolled palette for fixed headers without permanently mutating initial colors.
// Runs after screenshots so visual comparison continues to match the live page.
async function prepareNavigationForImport() {
  const chromeOpts = (globalThis as { __readdyChromeOpts?: { skipChromeCapture?: { navbar?: boolean } } }).__readdyChromeOpts;
  if (chromeOpts?.skipChromeCapture?.navbar) return;

  const isTransparentBg = (bg: string | null | undefined) => !bg || bg === "transparent" || bg === "rgba(0, 0, 0, 0)";
  const sampleHeaderColors = (header: Element) => {
    const headerRect = header.getBoundingClientRect();
    const headerStyle = getComputedStyle(header);
    const links = Array.from(header.querySelectorAll<HTMLElement>("a[href], button")).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !/language|語言|语言|menu|選單|菜单/i.test(el.getAttribute("aria-label") || "");
    });
    const brandCandidate = links.find((a) => {
      const r = a.getBoundingClientRect();
      return Boolean(a.querySelector("img, svg")) || r.left <= headerRect.left + 260;
    }) || links[0];
    const navCandidate = links.find((a) => {
      if (a === brandCandidate || (brandCandidate && brandCandidate.contains(a))) return false;
      const c = getComputedStyle(a);
      return a.matches("a[href]") && isTransparentBg(c.backgroundColor);
    }) || links.find((a) => a !== brandCandidate) || brandCandidate;
    const brandTextEl = brandCandidate?.querySelector("span, strong, h1, div") || brandCandidate;
    const brandColor = brandTextEl ? getComputedStyle(brandTextEl).color : headerStyle.color;
    const text = navCandidate ? getComputedStyle(navCandidate).color : headerStyle.color;
    return { bg: headerStyle.backgroundColor, text, brandColor, shadow: headerStyle.boxShadow, backdrop: headerStyle.backdropFilter };
  };

  const headers = Array.from(document.querySelectorAll("header, nav"));
  const fixedHeaders = headers.filter((header) =>
    ["fixed", "sticky"].includes(getComputedStyle(header).position) && header.getBoundingClientRect().top <= 4
  );
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 350));
  if (fixedHeaders.length && window.scrollY === 0) {
    for (const header of fixedHeaders) {
      header.setAttribute("data-readdy-nav-initial", JSON.stringify(sampleHeaderColors(header)));
    }
    window.scrollTo({ top: 96, behavior: "instant" });
    await settle();
    for (const header of fixedHeaders) {
      header.setAttribute("data-readdy-nav-scrolled", JSON.stringify(sampleHeaderColors(header)));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await settle();
  }

  for (const header of headers.filter((element) => !headers.some((other) => other !== element && other.contains(element)))) {
    const triggers = Array.from(header.querySelectorAll<HTMLButtonElement>("button[aria-expanded='false']"))
      .filter((button) => /language|語言|语言/i.test(button.getAttribute("aria-label") || "") && button.getBoundingClientRect().width > 0);
    for (const button of triggers) {
      button.click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const links = Array.from(button.parentElement?.querySelectorAll<HTMLAnchorElement>("a[data-lang-switch][href], a[hreflang][href]") || [])
        .map((link) => ({
          href: link.href,
          label: link.textContent?.trim() || "",
        }))
        .filter((link) => /^https?:/i.test(link.href) && link.label && link.label.length <= 32);
      if (button.getAttribute("aria-expanded") === "true") button.click();
      if (links.length < 2 || links.length > 5) continue;
      const mappedLinks = links.map(({ href, label }) => {
        let nextHref = href;
        try {
          const parsed = new URL(href, location.href);
          nextHref = parsed.origin === location.origin ? parsed.pathname + parsed.search + parsed.hash : parsed.href;
        } catch { /* keep href */ }
        return {
          href: nextHref,
          label: ({ "繁體中文": "繁體", "简体中文": "简体", "English": "EN" } as Record<string, string>)[label] || label,
        };
      });
      header.setAttribute("data-readdy-lang-links", JSON.stringify(mappedLinks));
      const wrapper = document.createElement("span");
      wrapper.setAttribute("data-readdy-lang-wrapper", "1");
      const style = getComputedStyle(button);
      wrapper.style.cssText = `display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font:${style.font};color:${style.color}`;
      for (const { href, label } of links) {
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.setAttribute("data-lang-switch", "1");
        anchor.setAttribute("aria-label", label);
        anchor.textContent = ({ "繁體中文": "繁體", "简体中文": "简体", "English": "EN" } as Record<string, string>)[label] || label;
        anchor.style.cssText = "color:inherit;text-decoration:none;display:inline-block";
        wrapper.append(anchor);
      }
      button.replaceWith(wrapper);
    }
  }
}

// Detect and extract interactive UI widgets (FAQ accordions, background carousels,
// and mobile hamburger drawers) before captureVisiblePage runs.
async function extractInteractiveWidgets() {
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const safeHref = (raw: string | null): string | undefined => {
    if (!raw) return undefined;
    try {
      const url = new URL(raw, location.href);
      if (/^(https?:|mailto:|tel:)$/.test(url.protocol)) {
        return url.origin === location.origin ? url.pathname + url.search + url.hash : url.href;
      }
    } catch { /* Ignore invalid href. */ }
    return undefined;
  };
  const isVisibleEl = (el: Element): boolean => {
    const css = getComputedStyle(el);
    if (css.display === "none" || css.visibility === "hidden" || css.opacity === "0") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const cleanQuestion = (raw: string): string =>
    raw.replace(/\s+/g, " ").replace(/\s*[+×✕−]\s*$/, "").trim();
  const readQuestionText = (btn: Element): string => {
    const pieces: string[] = [];
    const walk = (node: Node) => {
      if (node instanceof Element) {
        if (node.matches("svg,i,script,style")) return;
        const css = getComputedStyle(node);
        if (css.display === "none" || css.visibility === "hidden") return;
      }
      if (node.nodeType === Node.TEXT_NODE) {
        const txt = (node.textContent || "").trim();
        if (txt && !/^[+×✕−]$/.test(txt)) pieces.push(txt);
        return;
      }
      node.childNodes.forEach(walk);
    };
    walk(btn);
    return cleanQuestion(pieces.join(" "));
  };
  const readAnswerText = (item: Element, btn: Element): { text: string; color?: string; fontSize?: number } => {
    const blocks: string[] = [];
    let color: string | undefined;
    let fontSize: number | undefined;
    const walk = (node: Node) => {
      if (node === btn || btn.contains(node)) return;
      if (node instanceof Element) {
        const css = getComputedStyle(node);
        if (css.display === "none" || css.visibility === "hidden" || css.opacity === "0") return;
        const rect = node.getBoundingClientRect();
        if (rect.height <= 0 || rect.width <= 0) return;
        if (node.matches("p,div,li,span") && node.children.length === 0) {
          const t = (node.textContent || "").replace(/\s+/g, " ").trim();
          if (t) {
            blocks.push(t);
            if (!color) color = css.color;
            if (!fontSize) fontSize = Math.round(Number.parseFloat(css.fontSize) || 14);
          }
          return;
        }
      } else if (node.nodeType === Node.TEXT_NODE) {
        const t = (node.textContent || "").replace(/\s+/g, " ").trim();
        if (t) blocks.push(t);
        return;
      }
      node.childNodes.forEach(walk);
    };
    walk(item);
    return { text: blocks.join("\n\n").trim(), color, fontSize };
  };

  // 1. FAQ / Accordion detection (outside header, nav, footer)
  const containers = Array.from(document.querySelectorAll("div,section,ul,dl")).filter((el) => {
    if (el.closest("header,nav,footer,[data-readdy-widget]")) return false;
    return isVisibleEl(el);
  });
  for (const container of containers) {
    if (container.closest("[data-readdy-widget]") || container.querySelector("[data-readdy-widget]")) continue;
    const items = Array.from(container.children).filter(isVisibleEl);
    if (items.length < 2 || items.length > 30) continue;
    let verticalStack = true;
    for (let i = 0; i < items.length - 1; i++) {
      if (items[i + 1].getBoundingClientRect().top < items[i].getBoundingClientRect().bottom - 8) {
        verticalStack = false;
        break;
      }
    }
    if (!verticalStack) continue;
    const pairs = items.map((item) => {
      const buttons = Array.from(item.querySelectorAll<HTMLElement>("button,[role='button']")).filter((b) =>
        !b.hasAttribute("href") && isVisibleEl(b)
      );
      if (buttons.length !== 1) return null;
      const btn = buttons[0];
      const itemRect = item.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (btnRect.width < itemRect.width * 0.72 || btnRect.height > 140) return null;
      const hasSignal = btn.hasAttribute("aria-expanded") ||
        /[+×✕−]$/.test((btn.textContent || "").trim()) ||
        Boolean(btn.querySelector("svg,i,span"));
      return hasSignal ? { item, btn } : null;
    });
    const matched = pairs.filter((p): p is { item: Element; btn: HTMLElement } => p !== null);
    if (matched.length < 2 || matched.length < Math.ceil(items.length * 0.7)) continue;

    let defaultOpenIndex = -1;
    let questionColor: string | undefined;
    let activeQuestionColor: string | undefined;
    let answerColor: string | undefined;
    let borderColor: string | undefined;
    let fontFamily: string | undefined;
    let questionFontSize: number | undefined;
    let answerFontSize: number | undefined;
    const collected: Array<{ question: string; answer: string }> = [];
    let lastClickedIndex = -1;

    for (let i = 0; i < matched.length; i++) {
      const { item, btn } = matched[i];
      const itemCss = getComputedStyle(item);
      if (!borderColor) {
        if (itemCss.borderBottomWidth !== "0px") borderColor = itemCss.borderBottomColor;
        else if (itemCss.borderTopWidth !== "0px") borderColor = itemCss.borderTopColor;
      }
      const qTarget = btn.querySelector("span,p,h3,h4") || btn;
      const qCss = getComputedStyle(qTarget);
      if (!fontFamily) fontFamily = qCss.fontFamily;
      if (!questionFontSize) questionFontSize = Math.round(Number.parseFloat(qCss.fontSize) || 16);

      const q = readQuestionText(btn);
      let ans = readAnswerText(item, btn);
      const isInitOpen = btn.getAttribute("aria-expanded") === "true" || Boolean(ans.text);
      if (isInitOpen && defaultOpenIndex === -1) {
        defaultOpenIndex = i;
        activeQuestionColor = qCss.color;
      } else if (!isInitOpen && !questionColor) {
        questionColor = qCss.color;
      }
      if (!ans.text) {
        btn.click();
        lastClickedIndex = i;
        await wait(180);
        ans = readAnswerText(item, btn);
      }
      if (ans.color && !answerColor) answerColor = ans.color;
      if (ans.fontSize && !answerFontSize) answerFontSize = ans.fontSize;
      if (q && ans.text) collected.push({ question: q, answer: ans.text });
    }

    if (defaultOpenIndex >= 0 && lastClickedIndex !== defaultOpenIndex) {
      matched[defaultOpenIndex].btn.click();
      await wait(120);
    } else if (defaultOpenIndex === -1 && lastClickedIndex >= 0) {
      const last = matched[lastClickedIndex];
      if (last.btn.getAttribute("aria-expanded") === "true" || readAnswerText(last.item, last.btn).text) {
        last.btn.click();
        await wait(120);
      }
    }

    if (collected.length >= 2) {
      container.setAttribute("data-readdy-widget", JSON.stringify({
        kind: "accordion",
        items: collected,
        defaultOpenIndex,
        allowMultiple: false,
        questionColor,
        activeQuestionColor: activeQuestionColor || questionColor,
        answerColor,
        borderColor,
        fontFamily,
        questionFontSize,
        answerFontSize,
      }));
    }
  }

  // 2. Background Carousel detection (outside header, nav, footer)
  const sections = Array.from(document.querySelectorAll("section,div")).filter((el) => {
    if (el.closest("header,nav,footer,[data-readdy-widget]")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 300 && rect.height >= 240 && isVisibleEl(el);
  });
  const hasForegroundContent = (el: Element, ignoreEl?: Element | null): boolean =>
    Array.from(el.querySelectorAll("h1,h2,h3,h4,p,a,button,input,textarea,select")).some((child) => {
      if (ignoreEl && (ignoreEl === child || ignoreEl.contains(child))) return false;
      if (!isVisibleEl(child)) return false;
      return (child.textContent || "").trim().length >= 2;
    });
  const toHttpsSlideUrl = (raw: string | null | undefined): string | undefined => {
    if (!raw || typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (/^https:\/\//i.test(trimmed)) return trimmed;
    try {
      const resolved = new URL(trimmed, location.href).href;
      return /^https:\/\//i.test(resolved) ? resolved : undefined;
    } catch {
      return undefined;
    }
  };
  const readSlideSrc = (el: Element): string | undefined => {
    if (el instanceof HTMLImageElement) {
      return toHttpsSlideUrl(el.currentSrc || el.src);
    }
    const bg = getComputedStyle(el).backgroundImage;
    const m = bg.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
    return toHttpsSlideUrl(m);
  };
  const findDotGroup = (root: Element): { group: Element; buttons: HTMLButtonElement[] } | null => {
    for (const candidate of Array.from(root.querySelectorAll("div,ul,nav"))) {
      if (candidate.closest("header,nav")) continue;
      const btns = Array.from(candidate.children).filter((c): c is HTMLButtonElement =>
        c instanceof HTMLButtonElement && isVisibleEl(c)
      );
      if (btns.length < 2 || btns.length > 8) continue;
      const allDots = btns.every((b) => {
        const r = b.getBoundingClientRect();
        return r.width <= 48 && r.height <= 24 && !(b.textContent || "").trim() && !b.querySelector("svg");
      });
      if (allDots) return { group: candidate, buttons: btns };
    }
    return null;
  };

  for (const sec of sections) {
    if (sec.closest("[data-readdy-widget]") || sec.querySelector("[data-readdy-widget]")) continue;
    const secRect = sec.getBoundingClientRect();
    // Pattern A: stacked overlapping <img> or background-image elements
    const mediaLayers = Array.from(sec.querySelectorAll("img,div[style*='background-image']")).filter((layer) => {
      const r = layer.getBoundingClientRect();
      return Math.abs(r.width - secRect.width) <= 8 && Math.abs(r.height - secRect.height) <= 8 && Boolean(readSlideSrc(layer));
    });
    const uniqueStacked = Array.from(new Map(
      mediaLayers.map((layer) => [readSlideSrc(layer)!, { layer, src: readSlideSrc(layer)!, hidden: getComputedStyle(layer).opacity === "0" || getComputedStyle(layer).visibility === "hidden" }])
    ).values());
    if (uniqueStacked.length >= 2 && uniqueStacked.some((item) => item.hidden)) {
      const dots = findDotGroup(sec);
      if (dots) dots.group.setAttribute("data-readdy-skip", "1");
      const firstImg = mediaLayers.find((m): m is HTMLImageElement => m instanceof HTMLImageElement);
      const slidePayload = JSON.stringify({
        kind: "carousel",
        slides: uniqueStacked.map((item) => ({ src: item.src })),
        intervalSec: 5,
        autoplay: true,
        showDots: true,
        objectFit: firstImg && getComputedStyle(firstImg).objectFit === "contain" ? "contain" : "cover",
      });
      const candidateParent = mediaLayers[0].parentElement;
      const isDedicatedWrapper = Boolean(
        candidateParent &&
        candidateParent !== sec &&
        mediaLayers.every((m) => candidateParent.contains(m)) &&
        !hasForegroundContent(candidateParent, dots?.group),
      );
      if (isDedicatedWrapper && candidateParent) {
        candidateParent.setAttribute("data-readdy-widget", slidePayload);
      } else {
        const activeMedia =
          mediaLayers.find((m) => {
            const c = getComputedStyle(m);
            return c.opacity !== "0" && c.visibility !== "hidden";
          }) || mediaLayers[0];
        const activeParent = activeMedia.parentElement;
        const activeWrapperOk = Boolean(
          activeParent &&
          activeParent !== sec &&
          !hasForegroundContent(activeParent, dots?.group) &&
          !mediaLayers.some((m) => m !== activeMedia && activeParent.contains(m)),
        );
        const widgetTarget = activeWrapperOk && activeParent ? activeParent : activeMedia;
        widgetTarget.setAttribute("data-readdy-widget", slidePayload);
        for (const m of mediaLayers) {
          if (m === activeMedia) continue;
          const mp = m.parentElement;
          const skipWrapperOk = Boolean(
            mp &&
            mp !== sec &&
            mp !== widgetTarget &&
            !mp.contains(widgetTarget) &&
            !hasForegroundContent(mp, dots?.group),
          );
          (skipWrapperOk && mp ? mp : m).setAttribute("data-readdy-skip", "1");
        }
      }
      continue;
    }

    // Pattern B: single visible cover image + 2..8 indicator dot buttons
    const dots = findDotGroup(sec);
    if (!dots) continue;
    const coverLayer = Array.from(sec.querySelectorAll("img,div")).find((layer) => {
      if (!isVisibleEl(layer) || dots.group.contains(layer)) return false;
      const r = layer.getBoundingClientRect();
      return r.width >= secRect.width * 0.8 && r.height >= 200 && Boolean(readSlideSrc(layer));
    });
    if (!coverLayer || coverLayer === sec || hasForegroundContent(coverLayer, dots.group)) continue;
    const slideUrls: string[] = [];
    const firstUrl = readSlideSrc(coverLayer);
    if (firstUrl) slideUrls.push(firstUrl);
    for (let i = 1; i < dots.buttons.length; i++) {
      dots.buttons[i].click();
      await wait(150);
      const nextUrl = readSlideSrc(coverLayer);
      if (nextUrl && !slideUrls.includes(nextUrl)) slideUrls.push(nextUrl);
    }
    dots.buttons[0].click();
    await wait(100);
    if (slideUrls.length >= 2) {
      dots.group.setAttribute("data-readdy-skip", "1");
      coverLayer.setAttribute("data-readdy-widget", JSON.stringify({
        kind: "carousel",
        slides: slideUrls.map((src) => ({ src })),
        intervalSec: 5,
        autoplay: true,
        showDots: true,
        activeDotColor: getComputedStyle(dots.buttons[0]).backgroundColor,
        dotColor: getComputedStyle(dots.buttons[1]).backgroundColor,
        objectFit: coverLayer instanceof HTMLImageElement && getComputedStyle(coverLayer).objectFit === "contain" ? "contain" : "cover",
      }));
    }
  }

  // --- Shared helpers for Navbar, Footer, Tabs, Marquee & State-Switch ---
  const normText = (s: string | null | undefined) => String(s || "").replace(/\s+/g, " ").trim();
  const isTransparent = (c: string | null | undefined) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
  const markWidgetSkip = (root: HTMLElement) => {
    for (const el of Array.from(root.querySelectorAll("*"))) {
      (el as HTMLElement).setAttribute("data-readdy-skip", "1");
    }
  };
  const isAlreadyWidget = (el: Element | null) =>
    Boolean(el && (el.closest("[data-readdy-widget]") || el.querySelector("[data-readdy-widget]")));
  const chromeOpts = (globalThis as {
    __readdyChromeOpts?: { locale?: string; skipChromeCapture?: { navbar?: boolean; footer?: boolean } };
  }).__readdyChromeOpts || {};
  const chromeLocale = String(chromeOpts.locale || "").trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "default";

  const isEffectivelyVisible = (el: Element, stopAt?: Element | null): boolean => {
    const css = getComputedStyle(el);
    if (css.display === "none" || css.visibility === "hidden" || Number.parseFloat(css.opacity || "1") <= 0.01) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const vpW = document.documentElement.clientWidth || 1440;
    if (r.right <= 0 || r.left >= vpW) return false;
    let cur: Element | null = el.parentElement;
    while (cur && cur !== stopAt && cur !== document.body && cur !== document.documentElement) {
      const pCss = getComputedStyle(cur);
      if (pCss.display === "none" || pCss.visibility === "hidden" || Number.parseFloat(pCss.opacity || "1") <= 0.01) return false;
      const ov = pCss.overflow || "";
      const ovY = pCss.overflowY || "";
      const ovX = pCss.overflowX || "";
      if (ov === "hidden" || ov === "clip" || ovY === "hidden" || ovX === "hidden") {
        const pr = cur.getBoundingClientRect();
        if (pr.width <= 1 || pr.height <= 1) return false;
        if (r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1 || r.right <= pr.left + 1 || r.left >= pr.right - 1) return false;
      }
      cur = cur.parentElement;
    }
    return true;
  };

  const rasterizeIconGlyph = (el: Element): string | undefined => {
    try {
      const before = getComputedStyle(el, "::before");
      const raw = before?.content;
      if (!raw || raw === "none" || raw === "normal") return undefined;
      const glyph = raw.replace(/^['"]|['"]$/g, "");
      if (!glyph || /^\s+$/.test(glyph)) return undefined;
      const bounds = el.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0 || bounds.width > 80 || bounds.height > 80) return undefined;
      const canvas = document.createElement("canvas");
      const w = Math.max(16, Math.min(96, Math.ceil(bounds.width * 2)));
      const h = Math.max(16, Math.min(96, Math.ceil(bounds.height * 2)));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return undefined;
      const fontSize = Math.max(10, (Number.parseFloat(before.fontSize || "") || bounds.height) * 2);
      ctx.font = `${before.fontStyle || "normal"} ${before.fontWeight || "400"} ${fontSize}px ${before.fontFamily || getComputedStyle(el).fontFamily}`;
      ctx.fillStyle = before.color || getComputedStyle(el).color || "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(glyph, w / 2, h / 2);
      const dataUrl = canvas.toDataURL("image/png");
      return dataUrl.length <= 65536 ? dataUrl : undefined;
    } catch {
      return undefined;
    }
  };

  const majorityColor = (colors: string[], fallback: string): string => {
    const counts = new Map<string, number>();
    for (const c of colors) {
      if (!c) continue;
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    let best = fallback;
    let bestCount = -1;
    for (const [c, count] of counts.entries()) {
      if (count > bestCount) {
        best = c;
        bestCount = count;
      }
    }
    return best;
  };

  const normPathname = (rawHref: string | undefined): string => {
    if (!rawHref) return "";
    try {
      const cleaned = rawHref.split("#")[0].split("?")[0].trim();
      if (!cleaned) return "";
      const p = cleaned.startsWith("http") ? new URL(cleaned).pathname : cleaned;
      return p.replace(/\/+$/, "") || "/";
    } catch {
      return "";
    }
  };

  const SVG_NODE_TAGS = new Set([
    "svg", "g", "path", "circle", "rect", "line", "polyline", "polygon",
    "ellipse", "defs", "linearGradient", "radialGradient", "stop", "clipPath",
  ]);
  const serializeSvgTree = (svgEl: Element, depth = 0, budget = { count: 0 }): Record<string, unknown> | null => {
    if (depth > 5 || budget.count >= 30) return null;
    const tag = svgEl.tagName.toLowerCase();
    const matchedTag = SVG_NODE_TAGS.has(svgEl.tagName) ? svgEl.tagName : (SVG_NODE_TAGS.has(tag) ? tag : null);
    if (!matchedTag) return null;
    budget.count++;
    const attrs: Record<string, string | number> = {};
    for (const attrName of [
      "viewBox", "width", "height", "fill", "stroke", "stroke-width", "stroke-linecap",
      "stroke-linejoin", "opacity", "d", "cx", "cy", "r", "rx", "ry", "x", "y",
      "x1", "y1", "x2", "y2", "points", "transform", "offset", "stop-color", "stop-opacity", "id",
    ]) {
      const val = svgEl.getAttribute(attrName);
      if (val !== null && val !== "") attrs[attrName] = val;
    }
    const svgCss = getComputedStyle(svgEl);
    const st: Record<string, string | number> = {};
    if (tag === "svg") {
      const r = svgEl.getBoundingClientRect();
      if (!attrs.width && r.width > 0) st.width = Math.round(r.width) + "px";
      if (!attrs.height && r.height > 0) st.height = Math.round(r.height) + "px";
      st.flexShrink = 0;
      st.display = "block";
    }
    if (svgCss.color) st.color = svgCss.color;
    const kids: Record<string, unknown>[] = [];
    for (const child of Array.from(svgEl.children)) {
      const kid = serializeSvgTree(child, depth + 1, budget);
      if (kid) kids.push(kid);
    }
    return {
      tag: matchedTag,
      ...(Object.keys(attrs).length ? { attrs } : {}),
      ...(Object.keys(st).length ? { style: st } : {}),
      ...(kids.length ? { children: kids } : {}),
    };
  };

  type ChromeCaptureCtx = {
    rootEl: HTMLElement;
    roleFor: (el: Element) => { role?: string; dropdownIndex?: number } | null;
    skipSet: Set<Element>;
    navTextColor?: string;
    activeHrefNorm?: string;
    isRoot?: boolean;
  };

  const captureChromeTree = (
    el: Element,
    ctx: ChromeCaptureCtx,
    parentRect: DOMRect | null = null,
    depth = 0,
    budget = { nodes: 0 },
  ): Record<string, unknown> | null => {
    if (depth > 10 || budget.nodes >= 220) return null;
    if (el.matches("script,style,link,meta,noscript,template")) return null;
    if (ctx.skipSet.has(el)) return null;
    if (el !== ctx.rootEl && !isEffectivelyVisible(el, ctx.rootEl)) return null;

    const tag = el.tagName.toLowerCase();
    if (tag === "svg") {
      budget.nodes++;
      return serializeSvgTree(el);
    }
    if (tag === "i" || (tag === "span" && el.children.length === 0 && !normText(el.textContent))) {
      const glyphUrl = rasterizeIconGlyph(el);
      if (glyphUrl) {
        const r = el.getBoundingClientRect();
        budget.nodes++;
        return {
          tag: "img",
          src: glyphUrl,
          alt: "",
          style: {
            width: Math.max(10, Math.round(r.width)) + "px",
            height: Math.max(10, Math.round(r.height)) + "px",
            objectFit: "contain",
            display: "inline-block",
            flexShrink: 0,
          },
        };
      }
    }

    const css = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const roleInfo = el !== ctx.rootEl ? ctx.roleFor(el) : null;
    const role = roleInfo?.role;

    const childNodes = Array.from(el.childNodes || []);
    const directText = childNodes
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => {
        const raw = n.textContent || "";
        return css.textTransform === "uppercase"
          ? raw.toUpperCase()
          : css.textTransform === "lowercase"
            ? raw.toLowerCase()
            : raw;
      })
      .join("")
      .replace(/[^\S\n]+/g, " ")
      .trim();

    const style: Record<string, string | number> = {};
    if (css.display && css.display !== "block" && css.display !== "inline") style.display = css.display;
    else if (tag === "div" || tag === "header" || tag === "footer" || tag === "nav") style.display = css.display || "block";

    if (css.display?.includes("flex")) {
      if (css.flexDirection && css.flexDirection !== "row") style.flexDirection = css.flexDirection;
      if (css.flexWrap && css.flexWrap !== "nowrap") style.flexWrap = css.flexWrap;
      if (css.alignItems && css.alignItems !== "normal" && css.alignItems !== "stretch") style.alignItems = css.alignItems;
      if (css.justifyContent && css.justifyContent !== "normal" && css.justifyContent !== "flex-start") style.justifyContent = css.justifyContent;
    } else if (css.display?.includes("grid")) {
      if (css.gridTemplateColumns && css.gridTemplateColumns !== "none") style.gridTemplateColumns = css.gridTemplateColumns;
      if (css.alignItems && css.alignItems !== "normal") style.alignItems = css.alignItems;
    }
    if (css.rowGap && css.rowGap !== "normal" && css.rowGap !== "0px") style.rowGap = css.rowGap;
    if (css.columnGap && css.columnGap !== "normal" && css.columnGap !== "0px") style.columnGap = css.columnGap;
    if (!style.rowGap && !style.columnGap && css.gap && css.gap !== "normal" && css.gap !== "0px") style.gap = css.gap;
    if (css.flexGrow && Number.parseFloat(css.flexGrow) > 0) style.flexGrow = Number.parseFloat(css.flexGrow);
    if (css.flexShrink === "0") style.flexShrink = 0;

    for (const [k, prop] of [
      ["paddingTop", css.paddingTop],
      ["paddingRight", css.paddingRight],
      ["paddingBottom", css.paddingBottom],
      ["paddingLeft", css.paddingLeft],
      ["marginTop", css.marginTop],
      ["marginRight", css.marginRight],
      ["marginBottom", css.marginBottom],
      ["marginLeft", css.marginLeft],
    ] as const) {
      if (prop && prop !== "0px" && prop !== "auto") style[k] = prop;
    }

    const rawMaxW = css.maxWidth && css.maxWidth.endsWith("px") ? Number.parseFloat(css.maxWidth) : NaN;
    if (Number.isFinite(rawMaxW) && rawMaxW > 0) {
      style.maxWidth = Math.round(rawMaxW) + "px";
      if (parentRect && rect.width < parentRect.width - 12 && Math.abs((rect.left - parentRect.left) - (parentRect.right - rect.right)) <= 8) {
        style.marginLeft = "auto";
        style.marginRight = "auto";
      }
      style.width = "100%";
    } else if (el === ctx.rootEl || (parentRect && rect.width >= parentRect.width * 0.92 && el.children.length > 0)) {
      style.width = "100%";
    }

    if (!isTransparent(css.backgroundColor)) style.backgroundColor = css.backgroundColor;
    if (css.backgroundImage && css.backgroundImage !== "none" && /(?:gradient\(|^url\(["']?https?:)/i.test(css.backgroundImage)) {
      style.backgroundImage = css.backgroundImage;
    }
    if (css.borderRadius && css.borderRadius !== "0px") style.borderRadius = css.borderRadius;
    for (const [bSide, bWidth, bVal] of [
      ["borderTop", css.borderTopWidth, css.borderTop],
      ["borderRight", css.borderRightWidth, css.borderRight],
      ["borderBottom", css.borderBottomWidth, css.borderBottom],
      ["borderLeft", css.borderLeftWidth, css.borderLeft],
    ] as const) {
      if (bWidth && bWidth !== "0px" && bVal && !/0px\s+none/i.test(bVal)) style[bSide] = bVal;
    }
    if (css.boxShadow && css.boxShadow !== "none") style.boxShadow = css.boxShadow;
    if (css.backdropFilter && css.backdropFilter !== "none") {
      style.backdropFilter = css.backdropFilter;
      style.WebkitBackdropFilter = css.backdropFilter;
    }
    if (css.opacity && css.opacity !== "1") style.opacity = css.opacity;
    if (css.overflow === "hidden" || css.overflow === "clip") style.overflow = css.overflow;

    if (el !== ctx.rootEl && css.position === "absolute") {
      style.position = "absolute";
      if (css.top && css.top !== "auto") style.top = css.top;
      if (css.right && css.right !== "auto") style.right = css.right;
      if (css.bottom && css.bottom !== "auto") style.bottom = css.bottom;
      if (css.left && css.left !== "auto") style.left = css.left;
      if (css.zIndex && css.zIndex !== "auto") style.zIndex = css.zIndex;
    } else if (css.position === "relative") {
      style.position = "relative";
    }
    if (tag === "ul" || tag === "ol") style.listStyle = "none";

    // Typography
    const hasLeafText = Boolean(directText);
    const parentCss = el.parentElement ? getComputedStyle(el.parentElement) : null;
    if (el === ctx.rootEl || hasLeafText || !parentCss || css.color !== parentCss.color) {
      if (role !== "nav-link" && role !== "dropdown-trigger") {
        if (css.color) style.color = css.color;
      } else if (ctx.navTextColor && css.color !== ctx.navTextColor) {
        const href = el.matches("a[href]") ? safeHref(el.getAttribute("href")) : undefined;
        const isActiveNow = Boolean(href && ctx.activeHrefNorm && normPathname(href) === ctx.activeHrefNorm);
        if (!isActiveNow) style.color = css.color;
      }
    }
    if (el === ctx.rootEl || hasLeafText || !parentCss || css.fontFamily !== parentCss.fontFamily) {
      if (css.fontFamily) style.fontFamily = css.fontFamily;
    }
    if (el === ctx.rootEl || hasLeafText || !parentCss || css.fontSize !== parentCss.fontSize) {
      if (css.fontSize) style.fontSize = css.fontSize;
    }
    if (hasLeafText || !parentCss || css.fontWeight !== parentCss.fontWeight) {
      if (css.fontWeight && css.fontWeight !== "400") style.fontWeight = css.fontWeight;
    }
    if (hasLeafText && css.lineHeight && css.lineHeight !== "normal") style.lineHeight = css.lineHeight;
    if (hasLeafText && css.letterSpacing && css.letterSpacing !== "normal" && css.letterSpacing !== "0px") style.letterSpacing = css.letterSpacing;
    if (css.textAlign && css.textAlign !== "start" && css.textAlign !== "left") style.textAlign = css.textAlign;
    if (css.whiteSpace === "nowrap" || css.whiteSpace === "pre" || css.whiteSpace === "pre-line") {
      style.whiteSpace = css.whiteSpace;
    }
    const padVert =
      (Number.parseFloat(css.paddingTop || "0") || 0) +
      (Number.parseFloat(css.paddingBottom || "0") || 0) +
      (Number.parseFloat(css.borderTopWidth || "0") || 0) +
      (Number.parseFloat(css.borderBottomWidth || "0") || 0);
    let insideNavEl = false;
    if (tag === "li") {
      let curP: Element | null = el.parentElement;
      while (curP && curP !== ctx.rootEl) {
        if (curP.tagName?.toLowerCase() === "nav") { insideNavEl = true; break; }
        curP = curP.parentElement;
      }
      if (!insideNavEl && ctx.rootEl.tagName?.toLowerCase() === "nav") insideNavEl = true;
    }
    if (role === "nav-link" || role === "dropdown-trigger" || role === "cta" || insideNavEl) {
      if (tag === "a") style.textDecoration = "none";
      style.whiteSpace = "nowrap";
      style.flexShrink = 0;
    } else if (tag === "a" || tag === "button") {
      const fSize = Number.parseFloat(css.fontSize || "14") || 14;
      if (tag === "a") style.textDecoration = "none";
      if (rect.height - padVert <= fSize * 2.2) {
        style.whiteSpace = "nowrap";
        style.flexShrink = 0;
      }
    }

    if (tag === "img") {
      const img = el as HTMLImageElement;
      const src = img.currentSrc || img.src;
      if (!src) return null;
      if (!style.width && rect.width > 0) style.width = Math.round(rect.width) + "px";
      if (!style.height && rect.height > 0) style.height = Math.round(rect.height) + "px";
      if (css.objectFit) style.objectFit = css.objectFit;
      budget.nodes++;
      return {
        tag: "img",
        src,
        alt: img.alt || "",
        ...(role ? { role } : {}),
        ...(Object.keys(style).length ? { style } : {}),
      };
    }

    budget.nodes++;
    const kids: Record<string, unknown>[] = [];
    const hasMixedChildren = el.children.length > 0 && Boolean(directText);
    if (hasMixedChildren) {
      for (const cn of childNodes) {
        if (cn.nodeType === Node.TEXT_NODE) {
          const raw = cn.textContent || "";
          const transformed = css.textTransform === "uppercase"
            ? raw.toUpperCase()
            : css.textTransform === "lowercase"
              ? raw.toLowerCase()
              : raw;
          const part = transformed.replace(/[^\S\n]+/g, " ").trim();
          if (part) kids.push({ tag: "span", text: part });
        } else if (cn && typeof (cn as Element).tagName === "string") {
          const kid = captureChromeTree(cn as Element, ctx, rect, depth + 1, budget);
          if (kid) kids.push(kid);
        }
      }
    } else {
      for (const child of Array.from(el.children)) {
        const kid = captureChromeTree(child, ctx, rect, depth + 1, budget);
        if (kid) kids.push(kid);
      }
    }

    const isVisualBox = Boolean(
      style.backgroundColor || style.backgroundImage ||
      style.borderTop || style.borderRight || style.borderBottom || style.borderLeft,
    );
    if (kids.length === 0 && !directText) {
      if (!isVisualBox || rect.width <= 0 || rect.height <= 0) return null;
      style.width = Math.max(1, Math.round(rect.width)) + "px";
      style.height = Math.max(1, Math.round(rect.height)) + "px";
      style.flexShrink = 0;
    } else if (isVisualBox && el !== ctx.rootEl && rect.width > 0 && rect.width <= 64 && rect.height > 0 && rect.height <= 64 && !role) {
      // Compact badge / monogram / icon pill keeps its square dimensions
      style.width = Math.round(rect.width) + "px";
      style.height = Math.round(rect.height) + "px";
      style.flexShrink = 0;
    }

    if (el !== ctx.rootEl && !style.height) {
      const explicitMinH = Number.parseFloat(css.minHeight || "0") || 0;
      const padY =
        (Number.parseFloat(css.paddingTop || "0") || 0) +
        (Number.parseFloat(css.paddingBottom || "0") || 0) +
        (Number.parseFloat(css.borderTopWidth || "0") || 0) +
        (Number.parseFloat(css.borderBottomWidth || "0") || 0);
      let contentH = 0;
      const visibleChildRects = Array.from(el.children)
        .filter((c) => {
          if (!isEffectivelyVisible(c, ctx.rootEl)) return false;
          const pos = getComputedStyle(c).position;
          return pos !== "absolute" && pos !== "fixed";
        })
        .map((c) => c.getBoundingClientRect());
      if (visibleChildRects.length > 0) {
        if (css.display?.includes("flex") && css.flexDirection !== "column") {
          contentH = Math.max(...visibleChildRects.map((r) => r.height));
        } else {
          contentH = Math.max(...visibleChildRects.map((r) => r.bottom)) - Math.min(...visibleChildRects.map((r) => r.top));
        }
      } else if (directText) {
        const lh = Number.parseFloat(css.lineHeight || "");
        const fs = Number.parseFloat(css.fontSize || "14") || 14;
        contentH = Number.isFinite(lh) && lh > 0 ? lh : fs * 1.4;
      }
      if (explicitMinH > 0 || (rect.height > contentH + padY + 3 && rect.height <= 400)) {
        style.minHeight = Math.round(Math.max(explicitMinH, rect.height)) + "px";
      }
    }

    const out: Record<string, unknown> = { tag: tag === "button" || tag === "a" || tag === "nav" || tag === "ul" || tag === "li" || tag === "img" || tag === "p" || tag === "span" || tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "small" || tag === "strong" || tag === "em" || tag === "hr" || tag === "br" || tag === "header" || tag === "footer" ? tag : "div" };
    if (role) out.role = role;
    if (typeof roleInfo?.dropdownIndex === "number") out.dropdownIndex = roleInfo.dropdownIndex;
    if (tag === "a") {
      const href = safeHref(el.getAttribute("href"));
      if (href) out.href = href;
      const tgt = el.getAttribute("target");
      if (tgt === "_blank") out.target = "_blank";
    }
    const aria = el.getAttribute("aria-label");
    if (aria) out.ariaLabel = aria;
    if (directText && !hasMixedChildren) out.text = directText;
    if (Object.keys(style).length) out.style = style;
    if (kids.length) out.children = kids;
    return out;
  };

  // 3. Unified Site Navbar detection (<header> or top-level <nav>)
  {
    const vpWidth = document.documentElement.clientWidth || 1440;
    const navRoots = Array.from(document.querySelectorAll("header, nav")).filter((el) => {
      if (el.parentElement?.closest("header, nav") || !isVisibleEl(el) || isAlreadyWidget(el)) return false;
      const r = el.getBoundingClientRect();
      return r.top <= 120 && r.width >= vpWidth * 0.6;
    });

    for (const headerEl of navRoots) {
      const header = headerEl as HTMLElement;
      if (chromeOpts.skipChromeCapture?.navbar) {
        header.setAttribute("data-readdy-widget", JSON.stringify({
          kind: "navbar",
          locale: chromeLocale,
          useSharedPreset: true,
        }));
        markWidgetSkip(header);
        continue;
      }

      const headerRect = header.getBoundingClientRect();
      const headerCss = getComputedStyle(header);
      type NavbarPalette = { bg?: string; text?: string; brandColor?: string; shadow?: string; backdrop?: string };
      let initialPalette: NavbarPalette | null = null;
      let scrolledPalette: NavbarPalette | null = null;
      try {
        const rawInit = header.getAttribute("data-readdy-nav-initial");
        if (rawInit) initialPalette = JSON.parse(rawInit);
      } catch { /* ignore */ }
      try {
        const rawScrolled = header.getAttribute("data-readdy-nav-scrolled");
        if (rawScrolled) scrolledPalette = JSON.parse(rawScrolled);
      } catch { /* ignore */ }

      // Language links
      let langLinks: Array<{ label: string; href: string }> = [];
      try {
        const rawLangs = header.getAttribute("data-readdy-lang-links");
        if (rawLangs) langLinks = JSON.parse(rawLangs);
      } catch { /* ignore */ }
      if (langLinks.length === 0) {
        const seenLang = new Set<string>();
        for (const a of Array.from(header.querySelectorAll<HTMLAnchorElement>("a[data-lang-switch], a[hreflang]"))) {
          const href = safeHref(a.getAttribute("href"));
          const label = normText(a.textContent);
          if (!href || !label || seenLang.has(href + "|" + label)) continue;
          seenLang.add(href + "|" + label);
          langLinks.push({ label, href });
        }
      }

      // Brand detection (first anchor near left edge or carrying logo image)
      const allHeaderLinks = Array.from(header.querySelectorAll<HTMLAnchorElement>("a[href]")).filter((a) => isEffectivelyVisible(a, header));
      const brandAnchor = allHeaderLinks.find((a) => {
        if (a.hasAttribute("data-lang-switch") || a.hasAttribute("hreflang")) return false;
        const r = a.getBoundingClientRect();
        return Boolean(a.querySelector("img, svg")) || r.left <= headerRect.left + 260;
      }) || allHeaderLinks[0];
      const brandImg = brandAnchor?.querySelector<HTMLImageElement>("img");
      const brandLogoSrc = brandImg && /^https:\/\//i.test(brandImg.currentSrc || brandImg.src)
        ? (brandImg.currentSrc || brandImg.src)
        : undefined;
      const brandLogoHeight = brandImg ? Math.round(brandImg.getBoundingClientRect().height || 34) : undefined;
      const brandHref = brandAnchor ? safeHref(brandAnchor.getAttribute("href")) || "/" : "/";

      // Clean brandName & brandSubtitle extraction without gluing monogram badge ("HK" + "HK EVENT SHOW...")
      let brandName = "";
      let brandSubtitle: string | undefined;
      if (brandAnchor) {
        const leafTexts: Array<{ text: string; fontSize: number; isBadge: boolean }> = [];
        for (const nodeEl of Array.from(brandAnchor.querySelectorAll<HTMLElement>("span, strong, div, p, small, h1, h2"))) {
          if (nodeEl.children.length > 0 || !isEffectivelyVisible(nodeEl, header)) continue;
          const txt = normText(nodeEl.textContent);
          if (!txt) continue;
          const nCss = getComputedStyle(nodeEl);
          const nr = nodeEl.getBoundingClientRect();
          const isBadge = txt.length <= 4 && !isTransparent(nCss.backgroundColor) && nr.width <= 64 && nr.height <= 64;
          leafTexts.push({ text: txt, fontSize: Number.parseFloat(nCss.fontSize || "16") || 16, isBadge });
        }
        const nonBadge = leafTexts.filter((t) => !t.isBadge);
        if (nonBadge.length >= 2) {
          brandName = nonBadge[0].text;
          brandSubtitle = nonBadge[1].text;
        } else if (nonBadge.length === 1) {
          brandName = nonBadge[0].text;
        } else {
          const brandSubEl = brandAnchor.querySelector("small, [class*='sub']");
          brandSubtitle = brandSubEl ? normText(brandSubEl.textContent) : undefined;
          const rawBrand = normText(brandAnchor.textContent);
          brandName = brandSubtitle && rawBrand.endsWith(brandSubtitle)
            ? rawBrand.slice(0, rawBrand.length - brandSubtitle.length).trim()
            : rawBrand;
        }
      }
      if (!brandName && brandImg?.alt) brandName = normText(brandImg.alt);
      const brandFontEl = brandAnchor?.querySelector("span, strong, div") || brandAnchor;
      const brandFontCss = brandFontEl ? getComputedStyle(brandFontEl) : headerCss;
      const brandFontFamily = brandFontCss.fontFamily;
      const brandColor = initialPalette?.brandColor || brandFontCss.color;

      // Mobile menu probing (< 1024px)
      let mobileLinks: Array<{ label: string; href: string }> = [];
      let drawerBg: string | undefined;
      let drawerTextColor: string | undefined;
      let ctaLabel: string | undefined;
      let ctaHref: string | undefined;
      let ctaBgColor: string | undefined;
      let ctaTextColor: string | undefined;
      let ctaBorderColor: string | undefined;
      let ctaBorderRadius: number | undefined;
      let secondaryCtaLabel: string | undefined;
      let secondaryCtaHref: string | undefined;
      let menuBtnEl: HTMLElement | undefined;

      const collectNavAnchors = (anchors: HTMLAnchorElement[]) => {
        const seen = new Set<string>();
        const links: Array<{ label: string; href: string }> = [];
        let mobileCtaLabel: string | undefined;
        let mobileCtaHref: string | undefined;
        for (const a of anchors) {
          if (a === brandAnchor || a.hasAttribute("data-lang-switch") || a.hasAttribute("hreflang")) continue;
          const href = safeHref(a.getAttribute("href"));
          const label = normText(a.textContent);
          if (!href || !label || label.length > 32) continue;
          if (a.querySelector("img") && label.length <= 4) continue;
          const aCss = getComputedStyle(a);
          const solidBg = !isTransparent(aCss.backgroundColor) && aCss.borderRadius !== "0px";
          if (solidBg && !mobileCtaLabel) {
            mobileCtaLabel = label;
            mobileCtaHref = href;
            continue;
          }
          const key = href + "|" + label;
          if (seen.has(key)) continue;
          seen.add(key);
          links.push({ label, href });
        }
        return { links, ctaLabel: mobileCtaLabel, ctaHref: mobileCtaHref };
      };

      const findMenuButton = () => Array.from(header.querySelectorAll<HTMLButtonElement>("button")).find((btn) => {
        if (!isEffectivelyVisible(btn, header)) return false;
        const aria = btn.getAttribute("aria-label") || "";
        if (/language|語言|语言/i.test(aria)) return false;
        const r = btn.getBoundingClientRect();
        if (r.width > 64 || r.height > 64) return false;
        const cls = String(btn.className || "");
        return /menu|選單|菜单|導覽|导航/i.test(`${aria} ${cls}`) ||
          Boolean(btn.querySelector("svg,[class*='menu'],i[class*='menu']")) ||
          /[☰≡]/.test(btn.textContent || "");
      });

      if (vpWidth < 1024) {
        menuBtnEl = findMenuButton();
        if (menuBtnEl) {
          menuBtnEl.click();
          await wait(200);
          const dialogContainer = document.querySelector<HTMLElement>("[role='dialog'], aside, div[class*='fixed']");
          if (dialogContainer && isVisibleEl(dialogContainer)) {
            const dCss = getComputedStyle(dialogContainer);
            if (!isTransparent(dCss.backgroundColor)) drawerBg = dCss.backgroundColor;
            drawerTextColor = dCss.color;
          }
          const visibleAnchors = Array.from(document.querySelectorAll<HTMLAnchorElement>(
            "header a[href], nav a[href], [role='dialog'] a[href], aside a[href], div[class*='fixed'] a[href]"
          )).filter((a) => isVisibleEl(a));
          let collected = collectNavAnchors(visibleAnchors);
          menuBtnEl.click();
          await wait(120);
          if (collected.links.length < 2) {
            collected = collectNavAnchors(Array.from(header.querySelectorAll<HTMLAnchorElement>("a[href]")));
          }
          mobileLinks = collected.links;
          if (collected.ctaLabel) {
            ctaLabel = collected.ctaLabel;
            ctaHref = collected.ctaHref;
          }
        }
      }

      // Desktop nav items + dropdowns (>= 1024px)
      const items: Array<{ label: string; href?: string; children?: Array<{ label: string; href: string }> }> = [];
      let navGap = 24;
      let navFontFamily = headerCss.fontFamily;
      let navFontSize = 15;
      let navFontWeight = 500;
      let navTextColor = initialPalette?.text || headerCss.color;
      let activeLinkColor: string | undefined;
      let accentColor = "#b37900";
      let dropdownBg = "#161616";
      let dropdownTextColor = "#ffffff";
      let dropdownRadius = 12;

      const dropdownTriggerIndexMap = new Map<Element, number>();
      const dropdownPanelSet = new Set<Element>();
      const ctaElSet = new Set<Element>();
      const navLinkElSet = new Set<Element>();
      const langWrapperSet = new Set<Element>(
        Array.from(header.querySelectorAll("[data-readdy-lang-wrapper='1']")),
      );

      if (vpWidth >= 1024) {
        const collectHiddenSubLinks = (rootNode: ParentNode) => {
          const seen = new Set<string>();
          const subItems: Array<{ label: string; href: string }> = [];
          for (const anchor of Array.from(rootNode.querySelectorAll("a[href]"))) {
            if (isEffectivelyVisible(anchor, header) || anchor.hasAttribute("data-lang-switch") || anchor.hasAttribute("hreflang")) continue;
            const href = safeHref(anchor.getAttribute("href"));
            const label = normText(anchor.textContent);
            if (!href || !label || label.length > 40) continue;
            const key = href + "|" + label;
            if (seen.has(key)) continue;
            seen.add(key);
            subItems.push({ label, href });
          }
          return subItems;
        };

        const dropdownByTrigger = new Map<HTMLElement, { label: string; children: Array<{ label: string; href: string }> }>();
        const candidates = Array.from(header.querySelectorAll("li, div"))
          .map((el) => el as HTMLElement)
          .filter((el) => isEffectivelyVisible(el, header));
        candidates.sort((a, b) => a.querySelectorAll("*").length - b.querySelectorAll("*").length);

        for (const item of candidates) {
          const trigger = (item.matches("button, a, summary")
            ? item
            : item.querySelector("button, a, summary")) as HTMLElement | null;
          if (!trigger || !isEffectivelyVisible(trigger, header) || dropdownByTrigger.has(trigger)) continue;
          const rect = trigger.getBoundingClientRect();
          const itemRect = item.getBoundingClientRect();
          if (rect.width < 36 || rect.width > 280 || rect.height < 18 || rect.height > 80) continue;
          if (itemRect.width > 360) continue;
          const triggerHint = `${trigger.getAttribute("aria-label") || ""} ${String(trigger.className || "")}`;
          if (/language|語言|语言|hamburger|選單|菜单/i.test(triggerHint)) continue;

          let subItems = collectHiddenSubLinks(item);
          const controlsId = trigger.getAttribute("aria-controls");
          const externalPanel = controlsId ? document.getElementById(controlsId) : null;
          if (subItems.length < 1 && externalPanel) subItems = collectHiddenSubLinks(externalPanel);

          if (subItems.length < 1) {
            const hasPopup = Boolean(
              trigger.getAttribute("aria-haspopup") ||
              trigger.getAttribute("aria-expanded") !== null ||
              trigger.querySelector("svg, i[class*='arrow'], i[class*='down']")
            );
            if (hasPopup) {
              const before = new Set(Array.from(document.querySelectorAll("a[href]")).filter((a) => isEffectivelyVisible(a, header)));
              if (!trigger.matches("a[href]")) {
                trigger.click();
                await wait(160);
              } else {
                item.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
                item.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
                await wait(160);
              }
              const opened = Array.from(document.querySelectorAll("a[href]")).filter((anchor) => {
                if (!isEffectivelyVisible(anchor) || before.has(anchor)) return false;
                const box = anchor.getBoundingClientRect();
                return box.top >= rect.bottom - 8 && box.top < rect.bottom + 420 && Math.abs(box.left - rect.left) < 280;
              });
              const seen = new Set<string>();
              subItems = [];
              for (const anchor of opened) {
                const href = safeHref(anchor.getAttribute("href"));
                const label = normText(anchor.textContent);
                if (!href || !label || label.length > 40 || anchor.hasAttribute("data-lang-switch")) continue;
                const key = href + "|" + label;
                if (seen.has(key)) continue;
                seen.add(key);
                subItems.push({ label, href });
              }
              if (!trigger.matches("a[href]")) {
                trigger.click();
                await wait(80);
                if (trigger.getAttribute("aria-expanded") === "true") trigger.click();
              } else {
                item.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }));
                await wait(80);
              }
            }
          }
          if (subItems.length < 1) continue;
          const label = normText(trigger.textContent).replace(/[▾▼▽⌄˅]\s*$/, "").trim();
          if (!label || label.length > 24) continue;
          dropdownByTrigger.set(trigger, { label, children: subItems });

          const hiddenLink = Array.from(item.querySelectorAll("a[href]")).find((anchor) => !isEffectivelyVisible(anchor, header)) as HTMLElement | undefined;
          const panel = (externalPanel ||
            item.querySelector("ul, [role='menu'], [class*='dropdown'], [class*='submenu']")) as HTMLElement | null;
          if (panel && panel !== item) dropdownPanelSet.add(panel);
          const panelCss = panel ? getComputedStyle(panel) : null;
          const linkCss = hiddenLink ? getComputedStyle(hiddenLink) : null;
          if (panelCss && !isTransparent(panelCss.backgroundColor)) dropdownBg = panelCss.backgroundColor;
          else if (linkCss && !isTransparent(linkCss.backgroundColor)) dropdownBg = linkCss.backgroundColor;
          if (linkCss?.color || panelCss?.color) dropdownTextColor = linkCss?.color || panelCss?.color || dropdownTextColor;
          if (panelCss?.borderRadius) {
            const parsedR = Math.round(Number.parseFloat(panelCss.borderRadius) || 0);
            if (parsedR > 0) dropdownRadius = Math.min(24, parsedR);
          }
        }

        // Collect CTAs (solid/bordered action buttons/links, excluding tiny brand elements)
        const actionCandidates = Array.from(header.querySelectorAll<HTMLElement>("a[href], button")).filter((el) => {
          if (!isEffectivelyVisible(el, header) || el === brandAnchor || dropdownByTrigger.has(el)) return false;
          if (el.hasAttribute("data-lang-switch") || el.hasAttribute("hreflang")) return false;
          if (brandAnchor && brandAnchor.contains(el)) return false;
          const txt = normText(el.textContent);
          if (!txt || txt.length > 24) return false;
          const c = getComputedStyle(el);
          const hasBg = !isTransparent(c.backgroundColor);
          const hasBorder = (Number.parseFloat(c.borderTopWidth) || 0) > 0 && !isTransparent(c.borderTopColor);
          return hasBg || hasBorder;
        });
        for (const actionEl of actionCandidates) {
          const txt = normText(actionEl.textContent);
          const href = actionEl.matches("a[href]") ? safeHref(actionEl.getAttribute("href")) : undefined;
          const c = getComputedStyle(actionEl);
          if (!ctaLabel) {
            ctaLabel = txt;
            ctaHref = href || "/contact";
            if (!isTransparent(c.backgroundColor)) {
              ctaBgColor = c.backgroundColor;
              accentColor = c.backgroundColor;
            }
            ctaTextColor = c.color;
            if ((Number.parseFloat(c.borderTopWidth) || 0) > 0 && !isTransparent(c.borderTopColor)) {
              ctaBorderColor = c.borderTopColor;
            }
            ctaBorderRadius = Math.min(999, Math.round(Number.parseFloat(c.borderRadius) || 8));
            ctaElSet.add(actionEl);
          } else if (!secondaryCtaLabel && txt !== ctaLabel) {
            secondaryCtaLabel = txt;
            secondaryCtaHref = href || "#";
            ctaElSet.add(actionEl);
          }
        }

        // Walk visible nav links & dropdown triggers in DOM order
        const navContainer = (header.querySelector("nav") || header) as HTMLElement;
        const isInDropdownPanel = (el: Element) => Array.from(dropdownPanelSet).some((p) => p.contains(el));
        const navItemsEls = Array.from(navContainer.querySelectorAll<HTMLElement>("a[href], button")).filter((el) => {
          if (!isEffectivelyVisible(el, header) || el === brandAnchor || ctaElSet.has(el)) return false;
          if (brandAnchor && brandAnchor.contains(el)) return false;
          if (el.hasAttribute("data-lang-switch") || el.hasAttribute("hreflang") || el.closest("[data-readdy-lang-wrapper]")) return false;
          if (isInDropdownPanel(el)) return false;
          // Skip topbar phone/email/whatsapp utility links when a dedicated <nav> row doesn't exist
          if (navContainer === header) {
            const href = el.getAttribute("href") || "";
            if (/^(?:tel:|mailto:|https?:\/\/(?:wa\.me|api\.whatsapp\.com))/i.test(href)) return false;
          }
          const r = el.getBoundingClientRect();
          if (r.height > 80 || r.width > 300) return false;
          return true;
        });

        const seenItemKeys = new Set<string>();
        const linkLefts: number[] = [];
        const linkColors: string[] = [];
        const activePathname = normPathname(location.pathname);

        for (const el of navItemsEls) {
          const dd = dropdownByTrigger.get(el);
          if (dd) {
            const key = "dd|" + dd.label;
            if (!seenItemKeys.has(key)) {
              seenItemKeys.add(key);
              const ddIndex = items.length;
              items.push({
                label: dd.label,
                href: el.matches("a[href]") ? safeHref(el.getAttribute("href")) : undefined,
                children: dd.children,
              });
              dropdownTriggerIndexMap.set(el, ddIndex);
              linkLefts.push(el.getBoundingClientRect().left);
              const c = getComputedStyle(el);
              linkColors.push(c.color);
              navFontFamily = c.fontFamily;
              navFontSize = Math.round(Number.parseFloat(c.fontSize) || 15);
              navFontWeight = Number.parseInt(c.fontWeight, 10) || 500;
            }
            continue;
          }
          if (el.matches("a[href]")) {
            const label = normText(el.textContent);
            const href = safeHref(el.getAttribute("href"));
            if (!label || !href || label.length > 32) continue;
            if (langLinks.some((l) => l.label === label && l.href === href)) continue;
            const key = label + "|" + href;
            if (seenItemKeys.has(key)) continue;
            seenItemKeys.add(key);
            items.push({ label, href });
            navLinkElSet.add(el);
            linkLefts.push(el.getBoundingClientRect().left);
            const c = getComputedStyle(el);
            const isCurrentRoute = Boolean(activePathname && normPathname(href) === activePathname);
            if (!isCurrentRoute) {
              linkColors.push(c.color);
              navFontFamily = c.fontFamily;
              navFontSize = Math.round(Number.parseFloat(c.fontSize) || 15);
              navFontWeight = Number.parseInt(c.fontWeight, 10) || 500;
            } else {
              activeLinkColor = c.color;
            }
          }
        }
        if (linkColors.length > 0) {
          navTextColor = majorityColor(linkColors, initialPalette?.text || headerCss.color);
          if (activeLinkColor === navTextColor) activeLinkColor = accentColor;
        }
        const navContainerStyle = getComputedStyle(navContainer);
        const parsedGap = Number.parseFloat(navContainerStyle.columnGap || navContainerStyle.gap || "");
        if (Number.isFinite(parsedGap) && parsedGap > 0 && parsedGap <= 64) {
          navGap = Math.round(parsedGap);
        } else if (linkLefts.length >= 2) {
          navGap = 24;
        }
      } else {
        // Mobile viewport still checks if nav elements match CTA or menuBtn
        const mobileCtaEl = Array.from(header.querySelectorAll<HTMLElement>("a[href], button")).find((el) => {
          if (!isEffectivelyVisible(el, header) || el === brandAnchor || el === menuBtnEl) return false;
          const c = getComputedStyle(el);
          return !isTransparent(c.backgroundColor) && c.borderRadius !== "0px";
        });
        if (mobileCtaEl) ctaElSet.add(mobileCtaEl);
      }

      if (items.length === 0 && mobileLinks.length === 0 && !brandName && !brandLogoSrc && !ctaLabel) continue;

      // Identify topbar row if header has stacked full-width rows (utility topbar above main brand row)
      let topbarEl: HTMLElement | null = null;
      const topRowCandidates = Array.from(header.children).filter((c) => isEffectivelyVisible(c, header)) as HTMLElement[];
      if (topRowCandidates.length >= 2 && brandAnchor && !topRowCandidates[0].contains(brandAnchor)) {
        const firstRect = topRowCandidates[0].getBoundingClientRect();
        const secondRect = topRowCandidates[1].getBoundingClientRect();
        if (secondRect.top >= firstRect.bottom - 4 && firstRect.height <= 64) {
          topbarEl = topRowCandidates[0];
        }
      }
      const desktopNavEl = header.querySelector("nav");

      const capturedTree = captureChromeTree(header, {
        rootEl: header,
        skipSet: dropdownPanelSet,
        navTextColor,
        activeHrefNorm: normPathname(location.pathname),
        roleFor: (el) => {
          if (el === topbarEl) return { role: "topbar" };
          if (el === brandAnchor) return { role: "brand" };
          if (el === desktopNavEl) return { role: "nav" };
          if (dropdownTriggerIndexMap.has(el)) return { role: "dropdown-trigger", dropdownIndex: dropdownTriggerIndexMap.get(el) };
          if (navLinkElSet.has(el)) return { role: "nav-link" };
          if (ctaElSet.has(el)) return { role: "cta" };
          if (langWrapperSet.has(el)) return { role: "lang-switcher" };
          if (el === menuBtnEl) return { role: "mobile-trigger" };
          return null;
        },
      });

      const innerContainer = Array.from(header.children).find((c) => {
        const mw = Number.parseFloat(getComputedStyle(c).maxWidth || "");
        return Number.isFinite(mw) && mw >= 800 && mw <= 1920;
      }) as HTMLElement | undefined;
      const innerCss = innerContainer ? getComputedStyle(innerContainer) : headerCss;
      const maxWidthVal = Number.parseFloat(innerCss.maxWidth || "");
      const maxWidth = Number.isFinite(maxWidthVal) && maxWidthVal >= 800 && maxWidthVal <= 1920
        ? Math.round(maxWidthVal)
        : 1280;
      const padLeft = Math.round(Number.parseFloat(innerCss.paddingLeft || headerCss.paddingLeft || "24") || 24);
      const blurAmount = (filter?: string) => Number(filter?.match(/blur\(([0-9.]+)px\)/i)?.[1] ?? 0);
      const backdropBlur = blurAmount(initialPalette?.backdrop ?? headerCss.backdropFilter);
      const posMode = headerCss.position === "fixed" ? "fixed" : headerCss.position === "sticky" ? "sticky" : "relative";
      const borderColor = (Number.parseFloat(headerCss.borderBottomWidth || "0") || 0) > 0 && !isTransparent(headerCss.borderBottomColor)
        ? headerCss.borderBottomColor
        : "transparent";

      const resolvedInitBg = initialPalette?.bg !== undefined
        ? (isTransparent(initialPalette.bg) ? "transparent" : initialPalette.bg)
        : (!isTransparent(headerCss.backgroundColor) ? headerCss.backgroundColor : "transparent");
      const capturedColorChange = scrolledPalette?.bg && scrolledPalette.bg !== resolvedInitBg && !isTransparent(scrolledPalette.bg);

      const navPayload: Record<string, unknown> = {
        kind: "navbar",
        captureVersion: 3,
        locale: chromeLocale,
        brandName: brandName || undefined,
        brandSubtitle: brandSubtitle || undefined,
        brandLogoSrc,
        brandLogoHeight,
        brandHref,
        brandColor,
        activeLinkColor: activeLinkColor || accentColor,
        items,
        mobileLinks: mobileLinks.length > 0 ? mobileLinks : undefined,
        ctaLabel,
        ctaHref,
        secondaryCtaLabel,
        secondaryCtaHref,
        langLinks: langLinks.length > 0 ? langLinks : undefined,
        showTopBar: Boolean(topbarEl),
        showDropdowns: items.some((it) => Array.isArray(it.children) && it.children.length > 0),
        showMobileMenu: items.length > 0 || mobileLinks.length > 0 || Boolean(menuBtnEl),
        showCta: Boolean(ctaLabel),
        showLangSwitcher: langLinks.length >= 2,
        layoutStyle: "split",
        positionMode: posMode,
        mobileBreakpoint: 1024,
        height: Math.max(48, Math.min(260, Math.round(headerRect.height || 76))),
        maxWidth,
        paddingX: Math.max(8, Math.min(80, padLeft)),
        navGap,
        bgColor: resolvedInitBg,
        scrolledBgColor: capturedColorChange ? scrolledPalette?.bg : undefined,
        textColor: navTextColor,
        scrolledTextColor: scrolledPalette?.text || navTextColor,
        accentColor: ctaBgColor || (activeLinkColor !== navTextColor ? activeLinkColor : undefined) || accentColor,
        borderColor,
        shadow: initialPalette?.shadow && initialPalette.shadow !== "none" ? initialPalette.shadow : "none",
        scrolledShadow: scrolledPalette?.shadow ?? headerCss.boxShadow,
        backdropBlur,
        scrolledBackdropBlur: scrolledPalette?.backdrop === undefined ? undefined : blurAmount(scrolledPalette.backdrop),
        fontFamily: navFontFamily,
        brandFontFamily,
        fontSize: navFontSize,
        fontWeight: navFontWeight,
        ctaBgColor,
        ctaTextColor,
        ctaBorderColor,
        ctaBorderRadius,
        dropdownBg,
        dropdownTextColor,
        dropdownRadius,
        drawerBg,
        drawerTextColor,
      };
      if (capturedTree) {
        if (vpWidth >= 1024) navPayload.desktopTree = capturedTree;
        else if (vpWidth >= 700) navPayload.tabletTree = capturedTree;
        else navPayload.mobileTree = capturedTree;
      }

      header.setAttribute("data-readdy-widget", JSON.stringify(navPayload));
      markWidgetSkip(header);
    }
  }

  // 3b. Unified Site Footer detection (<footer>)
  {
    const vpWidth = document.documentElement.clientWidth || 1440;
    const footers = Array.from(document.querySelectorAll("footer")).filter(
      (el) => !el.parentElement?.closest("footer") && isVisibleEl(el) && !isAlreadyWidget(el),
    );
    for (const footerEl of footers) {
      const footer = footerEl as HTMLElement;
      if (chromeOpts.skipChromeCapture?.footer) {
        footer.setAttribute("data-readdy-widget", JSON.stringify({
          kind: "footer",
          locale: chromeLocale,
          useSharedPreset: true,
        }));
        markWidgetSkip(footer);
        continue;
      }

      const footerCss = getComputedStyle(footer);
      const footerRect = footer.getBoundingClientRect();
      const brandImg = footer.querySelector<HTMLImageElement>("img");
      const brandLogoSrc = brandImg && /^https:\/\//i.test(brandImg.currentSrc || brandImg.src)
        ? (brandImg.currentSrc || brandImg.src)
        : undefined;
      const brandLogoHeight = brandImg ? Math.round(brandImg.getBoundingClientRect().height || 34) : undefined;

      const columns: Array<{ title: string; links: Array<{ label: string; href?: string }> }> = [];
      const claimedAnchors = new Set<HTMLAnchorElement>();
      const headingEls = Array.from(footer.querySelectorAll<HTMLElement>("h2, h3, h4, h5")).filter(isVisibleEl);
      for (const hEl of headingEls) {
        const title = normText(hEl.textContent);
        if (!title || title.length > 48) continue;
        const container = hEl.parentElement;
        if (!container) continue;
        const colAnchors = Array.from(container.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(isVisibleEl);
        const links: Array<{ label: string; href?: string }> = [];
        const seenCol = new Set<string>();
        for (const a of colAnchors) {
          const href = safeHref(a.getAttribute("href"));
          const label = normText(a.textContent);
          if (!label || label.length > 60) continue;
          const key = (href || "") + "|" + label;
          if (seenCol.has(key)) continue;
          seenCol.add(key);
          claimedAnchors.add(a);
          links.push({ label, href });
        }
        if (links.length > 0) columns.push({ title, links });
      }

      const contactLines: Array<{ label: string; href?: string }> = [];
      const seenContact = new Set<string>();
      for (const a of Array.from(footer.querySelectorAll<HTMLAnchorElement>("a[href^='tel:'], a[href^='mailto:']")).filter(isVisibleEl)) {
        const href = safeHref(a.getAttribute("href"));
        const label = normText(a.textContent);
        if (!label || seenContact.has(label)) continue;
        seenContact.add(label);
        claimedAnchors.add(a);
        contactLines.push({ label, href });
      }

      const footerButtons: Array<{ label: string; href?: string; variant?: "primary" | "secondary" }> = [];
      const footerButtonEls = new Set<Element>();
      let ctaBgColor: string | undefined;
      let ctaTextColor: string | undefined;
      for (const btn of Array.from(footer.querySelectorAll<HTMLElement>("a[href], button")).filter(isVisibleEl)) {
        if (footerButtons.length >= 2) break;
        const c = getComputedStyle(btn);
        if (isTransparent(c.backgroundColor) || c.borderRadius === "0px") continue;
        const label = normText(btn.textContent);
        if (!label || label.length > 28) continue;
        const href = btn.matches("a[href]") ? safeHref(btn.getAttribute("href")) : undefined;
        if (!ctaBgColor) {
          ctaBgColor = c.backgroundColor;
          ctaTextColor = c.color;
        }
        footerButtonEls.add(btn);
        if (btn instanceof HTMLAnchorElement) claimedAnchors.add(btn);
        footerButtons.push({ label, href, variant: footerButtons.length === 0 ? "primary" : "secondary" });
      }

      let copyright: string | undefined;
      let bottomBarEl: Element | null = null;
      for (const p of Array.from(footer.querySelectorAll<HTMLElement>("p, span, div")).filter(isVisibleEl)) {
        if (p.children.length > 0) continue;
        const t = normText(p.textContent);
        if (t && /(©|copyright|all rights reserved|版權所有)/i.test(t) && t.length <= 160) {
          copyright = t;
          const borderRow = p.closest("div[class*='border-t'], div[class*='justify-between']");
          bottomBarEl = borderRow && borderRow !== footer ? borderRow : p.parentElement;
          break;
        }
      }

      const firstHeading = headingEls[0];
      const headingCss = firstHeading ? getComputedStyle(firstHeading) : footerCss;
      const firstBrandTextEl = footer.querySelector<HTMLElement>("a span, a strong, strong, b");
      const brandName = (firstBrandTextEl && normText(firstBrandTextEl.textContent)) || brandImg?.alt || undefined;
      const firstPara = Array.from(footer.querySelectorAll<HTMLElement>("p")).find((p) => {
        if (!isVisibleEl(p)) return false;
        const t = normText(p.textContent);
        return t && t !== copyright && t.length >= 12 && t.length <= 240;
      });
      const tagline = firstPara ? normText(firstPara.textContent) : undefined;

      if (columns.length === 0 && contactLines.length === 0 && !brandName && !tagline && !copyright) continue;

      const columnsGridEl = headingEls[0]?.parentElement?.parentElement;
      const brandColEl = firstPara?.parentElement || brandImg?.closest("div");
      const contactColEl = Array.from(footer.querySelectorAll<HTMLAnchorElement>("a[href^='tel:'], a[href^='mailto:']"))[0]?.closest("div");

      const capturedFooterTree = captureChromeTree(footer, {
        rootEl: footer,
        skipSet: new Set(),
        roleFor: (el) => {
          if (el === bottomBarEl) return { role: "bottom-bar" };
          if (footerButtonEls.has(el)) return { role: "cta" };
          if (el === columnsGridEl && el !== footer) return { role: "columns" };
          if (el === contactColEl && el !== footer && el !== columnsGridEl) return { role: "contact" };
          if (el === brandColEl && el !== footer && el !== columnsGridEl) return { role: "brand" };
          return null;
        },
      });

      const innerContainer = Array.from(footer.children).find((c) => {
        const mw = Number.parseFloat(getComputedStyle(c).maxWidth || "");
        return Number.isFinite(mw) && mw >= 800 && mw <= 1920;
      }) as HTMLElement | undefined;
      const innerCss = innerContainer ? getComputedStyle(innerContainer) : footerCss;
      const maxWidthVal = Number.parseFloat(innerCss.maxWidth || "");
      const maxWidth = Number.isFinite(maxWidthVal) && maxWidthVal >= 800 && maxWidthVal <= 1920
        ? Math.round(maxWidthVal)
        : 1280;
      const paddingY = Math.max(20, Math.min(120, Math.round(Number.parseFloat(footerCss.paddingTop || "48") || 48)));
      const paddingX = Math.max(12, Math.min(80, Math.round(Number.parseFloat(footerCss.paddingLeft || "24") || 24)));
      const sampleLink = footer.querySelector<HTMLElement>("a[href]");
      const linkCss = sampleLink ? getComputedStyle(sampleLink) : footerCss;

      const footerPayload: Record<string, unknown> = {
        kind: "footer",
        captureVersion: 3,
        locale: chromeLocale,
        brandName,
        brandLogoSrc,
        brandLogoHeight,
        brandHref: "/",
        tagline,
        contactTitle: contactLines.length > 0 ? "聯絡我們" : undefined,
        contactLines: contactLines.length > 0 ? contactLines : undefined,
        columns: columns.length > 0 ? columns : undefined,
        buttons: footerButtons.length > 0 ? footerButtons : undefined,
        copyright,
        showBrand: Boolean(brandName || brandLogoSrc || tagline),
        showContact: contactLines.length > 0,
        showColumns: columns.length > 0,
        showCta: footerButtons.length > 0,
        showBottomBar: Boolean(copyright),
        bgColor: !isTransparent(footerCss.backgroundColor) ? footerCss.backgroundColor : "#101620",
        textColor: footerCss.color || "#f8f4ee",
        mutedTextColor: linkCss.color || footerCss.color,
        headingColor: headingCss.color || footerCss.color,
        accentColor: ctaBgColor || "#b37900",
        borderColor: "rgba(255, 255, 255, 0.12)",
        ctaBgColor,
        ctaTextColor,
        fontFamily: footerCss.fontFamily,
        headingFontFamily: headingCss.fontFamily || footerCss.fontFamily,
        fontSize: Math.round(Number.parseFloat(footerCss.fontSize || "14") || 14),
        maxWidth,
        paddingY,
        paddingX,
        columnGap: footerRect.width >= 960 ? 32 : 24,
      };
      if (capturedFooterTree) {
        if (vpWidth >= 768) footerPayload.desktopTree = capturedFooterTree;
        else footerPayload.mobileTree = capturedFooterTree;
      }

      footer.setAttribute("data-readdy-widget", JSON.stringify(footerPayload));
      markWidgetSkip(footer);
    }
  }

  // --- Interactive Form Detector (runs before Tabs/State-Switch to claim forms first) ---
  const supportedInputTypes = new Set(["text", "email", "tel", "number", "date", "url", "textarea", "select", "checkbox", "radio"]);
  const submitTextRe = /送出|提交|發送|預約|報價|查詢|訂閱|聯絡|submit|send|book|subscribe|contact|quote|inquire/i;
  const pageMailtoEl = document.querySelector<HTMLAnchorElement>('a[href^="mailto:"]');
  const pageMailto = pageMailtoEl ? (pageMailtoEl.getAttribute("href") || "").replace(/^mailto:/i, "").split("?")[0].trim() : "";

  const formCandidates: HTMLElement[] = [];
  const formSeen = new Set<HTMLElement>();
  for (const formEl of Array.from(document.querySelectorAll("form"))) {
    const htmlForm = formEl as HTMLElement;
    if (isAlreadyWidget(htmlForm) || !isVisibleEl(htmlForm)) continue;
    const rawInputs = Array.from(htmlForm.querySelectorAll("input, textarea, select")).filter((inp) => {
      const t = (inp.getAttribute("type") || "").toLowerCase();
      return t !== "hidden" && t !== "submit" && t !== "button" && t !== "reset" && t !== "file" && isVisibleEl(inp as HTMLElement);
    });
    if (htmlForm.closest("header, nav") && rawInputs.length <= 1) continue;
    formSeen.add(htmlForm);
    formCandidates.push(htmlForm);
  }

  for (const el of Array.from(document.querySelectorAll("div, section"))) {
    const htmlEl = el as HTMLElement;
    if (formSeen.has(htmlEl) || isAlreadyWidget(htmlEl) || htmlEl.closest("form, header, nav")) continue;
    if (htmlEl.querySelector("form")) continue;
    const r = htmlEl.getBoundingClientRect();
    if (r.height < 80 || r.height > window.innerHeight * 1.8 || r.width < 220) continue;
    const rawInputs = Array.from(htmlEl.querySelectorAll("input, textarea, select")).filter((inp) => {
      const t = (inp.getAttribute("type") || "").toLowerCase();
      return t !== "hidden" && t !== "submit" && t !== "button" && t !== "reset" && t !== "file" && isVisibleEl(inp as HTMLElement);
    });
    if (rawInputs.length < 2) continue;
    const hasChildMatchingContainer = Array.from(htmlEl.querySelectorAll("div")).some((child) => {
      if (child === htmlEl) return false;
      const childInputs = Array.from(child.querySelectorAll("input, textarea, select")).filter((inp) => {
        const t = (inp.getAttribute("type") || "").toLowerCase();
        return t !== "hidden" && t !== "submit" && t !== "button" && t !== "reset" && t !== "file" && isVisibleEl(inp as HTMLElement);
      });
      const childBtn = Array.from(child.querySelectorAll("button, input[type='submit']")).find(
        (b) => isVisibleEl(b as HTMLElement) && (b.getAttribute("type") === "submit" || submitTextRe.test(normText(b.textContent || (b as HTMLInputElement).value))),
      );
      return childInputs.length === rawInputs.length && Boolean(childBtn);
    });
    if (hasChildMatchingContainer) continue;
    const submitBtn = Array.from(htmlEl.querySelectorAll("button, input[type='submit']")).find(
      (b) => isVisibleEl(b as HTMLElement) && (b.getAttribute("type") === "submit" || submitTextRe.test(normText(b.textContent || (b as HTMLInputElement).value))),
    );
    if (!submitBtn) continue;
    formSeen.add(htmlEl);
    formCandidates.push(htmlEl);
  }

  const resolveFieldLabel = (inp: HTMLElement, formRoot: HTMLElement): string => {
    const id = inp.getAttribute("id");
    if (id) {
      const escapedId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, "\\$&");
      const explicitLabel = formRoot.querySelector(`label[for="${escapedId}"]`) || document.querySelector(`label[for="${escapedId}"]`);
      if (explicitLabel) {
        const txt = normText(explicitLabel.textContent).replace(/\s*\*\s*$/, "");
        if (txt) return txt;
      }
    }
    const closestLabel = inp.closest("label");
    if (closestLabel) {
      const clone = closestLabel.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("input, textarea, select").forEach((n) => n.remove());
      const txt = normText(clone.textContent).replace(/\s*\*\s*$/, "");
      if (txt) return txt;
    }
    let parent: HTMLElement | null = inp.parentElement;
    for (let step = 0; step < 2 && parent && parent !== formRoot; step++) {
      const lbl = parent.querySelector("label, span, p, div");
      if (lbl && lbl !== inp && !lbl.contains(inp)) {
        const txt = normText(lbl.textContent).replace(/\s*\*\s*$/, "");
        if (txt && txt.length <= 48) return txt;
      }
      parent = parent.parentElement;
    }
    const aria = normText(inp.getAttribute("aria-label"));
    if (aria) return aria;
    return normText(inp.getAttribute("placeholder"));
  };

  for (const formEl of formCandidates) {
    if (isAlreadyWidget(formEl)) continue;
    const controls = Array.from(formEl.querySelectorAll("input, textarea, select")).filter((el) => {
      const t = (el.getAttribute("type") || "").toLowerCase();
      return t !== "hidden" && t !== "submit" && t !== "button" && t !== "reset" && t !== "file" && isVisibleEl(el as HTMLElement);
    }) as HTMLElement[];

    const fields: Array<Record<string, unknown>> = [];
    const fieldRects: DOMRect[] = [];
    const seenRadioNames = new Set<string>();
    let firstStyleEl: HTMLElement | null = null;

    for (let idx = 0; idx < controls.length; idx++) {
      const el = controls[idx];
      const tag = el.tagName.toLowerCase();
      const rawType = tag === "textarea" ? "textarea" : tag === "select" ? "select" : (el.getAttribute("type") || "text").toLowerCase();
      if (rawType === "radio") {
        const rName = el.getAttribute("name") || `radio_${idx}`;
        if (seenRadioNames.has(rName)) continue;
        seenRadioNames.add(rName);
        const group = controls.filter((c) => (c.getAttribute("type") || "").toLowerCase() === "radio" && (c.getAttribute("name") || "") === rName);
        const options = group
          .map((g) => normText(g.closest("label")?.textContent || g.getAttribute("value")))
          .filter(Boolean);
        if (options.length === 0) continue;
        fields.push({
          name: rName,
          label: resolveFieldLabel(el, formEl) || rName,
          type: "radio",
          required: group.some((g) => (g as HTMLInputElement).required || g.getAttribute("aria-required") === "true"),
          options,
        });
        fieldRects.push(el.getBoundingClientRect());
        continue;
      }

      if (!firstStyleEl && rawType !== "checkbox") firstStyleEl = el;
      const mappedType = supportedInputTypes.has(rawType) ? rawType : "text";
      const label = resolveFieldLabel(el, formEl);
      const placeholder = normText(el.getAttribute("placeholder"));
      const rawName = normText(el.getAttribute("name") || el.getAttribute("id") || label || `field_${idx + 1}`);
      const required =
        (el as HTMLInputElement).required ||
        el.getAttribute("aria-required") === "true" ||
        /\*/.test(el.closest("label")?.textContent || el.parentElement?.querySelector("label")?.textContent || "");

      const fieldSpec: Record<string, unknown> = {
        name: rawName,
        type: mappedType,
      };
      if (label) fieldSpec.label = label;
      if (placeholder) fieldSpec.placeholder = placeholder;
      if (required) fieldSpec.required = true;

      if (mappedType === "select") {
        const opts = Array.from(el.querySelectorAll("option"));
        const usableOpts: string[] = [];
        opts.forEach((o, oIdx) => {
          const optText = normText(o.textContent);
          if (oIdx === 0 && (o.disabled || !o.getAttribute("value"))) {
            if (!fieldSpec.placeholder && optText) fieldSpec.placeholder = optText;
          } else if (optText) {
            usableOpts.push(optText);
          }
        });
        fieldSpec.options = usableOpts;
      } else if (mappedType === "textarea") {
        const rowsAttr = parseInt(el.getAttribute("rows") || "4", 10);
        fieldSpec.rows = Number.isFinite(rowsAttr) && rowsAttr >= 2 ? Math.min(10, rowsAttr) : 4;
      }

      fields.push(fieldSpec);
      fieldRects.push(el.getBoundingClientRect());
    }

    const submitButtons = Array.from(formEl.querySelectorAll("button, input[type='submit']")).filter((b) => isVisibleEl(b as HTMLElement)) as HTMLElement[];
    const submitEl =
      submitButtons.find((b) => b.getAttribute("type") === "submit" || submitTextRe.test(normText(b.textContent || (b as HTMLInputElement).value))) ||
      submitButtons[submitButtons.length - 1];
    if (!submitEl) continue;

    const singleLeadOk = fields.length === 1 && (fields[0].type === "email" || fields[0].type === "tel");
    if (fields.length < 2 && !singleLeadOk) continue;

    const formRect = formEl.getBoundingClientRect();
    let isTwoCol = false;
    for (let i = 0; i < fieldRects.length; i++) {
      for (let j = i + 1; j < fieldRects.length; j++) {
        if (Math.abs(fieldRects[i].top - fieldRects[j].top) <= 20 && Math.abs(fieldRects[i].left - fieldRects[j].left) >= 60) {
          isTwoCol = true;
          break;
        }
      }
      if (isTwoCol) break;
    }
    if (isTwoCol) {
      fields.forEach((f, i) => {
        const r = fieldRects[i];
        const isFull =
          f.type === "textarea" ||
          f.type === "checkbox" ||
          f.type === "radio" ||
          (r && formRect.width > 0 && r.width >= formRect.width * 0.72);
        f.span = isFull ? 2 : 1;
      });
    }

    const cssForm = getComputedStyle(formEl);
    const cssInput = firstStyleEl ? getComputedStyle(firstStyleEl) : cssForm;
    const cssBtn = getComputedStyle(submitEl);
    const firstLabelEl = formEl.querySelector("label") as HTMLElement | null;
    const cssLabel = firstLabelEl ? getComputedStyle(firstLabelEl) : cssForm;
    const rawAction = formEl.tagName === "FORM" ? normText(formEl.getAttribute("action")) : "";
    let actionUrl = "";
    let mailtoEmail = pageMailto;
    if (/^mailto:/i.test(rawAction)) {
      mailtoEmail = rawAction.replace(/^mailto:/i, "").split("?")[0].trim() || mailtoEmail;
    } else if (/^https?:\/\//i.test(rawAction) && rawAction !== location.href) {
      actionUrl = rawAction;
    }

    const submitLabel = normText(
      submitEl.tagName === "INPUT" ? (submitEl as HTMLInputElement).value : submitEl.textContent,
    ) || "送出表單";
    const radiusVal = parseFloat(cssInput.borderRadius || cssBtn.borderRadius || "8");

    formEl.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "form",
      fields,
      columns: isTwoCol ? 2 : 1,
      submitLabel,
      successMessage: "感謝您的提交，我們會盡快與您聯絡。",
      actionUrl,
      mailtoEmail,
      bgColor: !isTransparent(cssForm.backgroundColor) ? cssForm.backgroundColor : "transparent",
      inputBgColor: !isTransparent(cssInput.backgroundColor) ? cssInput.backgroundColor : "#ffffff",
      textColor: cssInput.color || cssForm.color || "#2d2725",
      labelColor: cssLabel.color || "#5c534e",
      borderColor:
        parseFloat(cssInput.borderTopWidth || "0") > 0 && !isTransparent(cssInput.borderTopColor)
          ? cssInput.borderTopColor
          : "rgba(45, 39, 37, 0.18)",
      buttonBgColor: !isTransparent(cssBtn.backgroundColor) ? cssBtn.backgroundColor : "#2d2725",
      buttonTextColor: cssBtn.color || "#ffffff",
      borderRadius: Number.isFinite(radiusVal) ? Math.min(32, Math.max(0, Math.round(radiusVal))) : 8,
      fontFamily: cssForm.fontFamily || cssInput.fontFamily,
    }));
    markWidgetSkip(formEl);
  }

  // --- Iframe / Google Maps Embed Detector ---
  const trackerIframeRe = /doubleclick|googletagmanager|recaptcha|hcaptcha|turnstile|stripe\.com|intercom|crisp|tawk|facebook\.com\/tr/i;
  for (const frameEl of Array.from(document.querySelectorAll("iframe"))) {
    const iframe = frameEl as HTMLElement;
    if (isAlreadyWidget(iframe) || iframe.closest("header, nav") || !isVisibleEl(iframe)) continue;
    const ir = iframe.getBoundingClientRect();
    if (ir.width < 120 || ir.height < 100) continue;
    const rawSrc = iframe.getAttribute("src") || iframe.getAttribute("data-src") || "";
    const src = toHttpsSlideUrl(rawSrc);
    if (!src || trackerIframeRe.test(src)) continue;
    const title =
      normText(iframe.getAttribute("title")) ||
      (/google\.com\/maps|maps\.google/i.test(src)
        ? "Google Maps"
        : /youtube|youtu\.be|vimeo/i.test(src)
          ? "Embedded Video"
          : "Interactive Embed");

    const cssFrame = getComputedStyle(iframe);
    const parentEl = iframe.parentElement;
    const singleWrap =
      parentEl &&
      parentEl.children.length === 1 &&
      Math.abs(parentEl.getBoundingClientRect().width - ir.width) <= 16 &&
      Math.abs(parentEl.getBoundingClientRect().height - ir.height) <= 16
        ? parentEl
        : null;
    const cssWrap = singleWrap ? getComputedStyle(singleWrap) : cssFrame;
    const rFrame = parseFloat(cssFrame.borderRadius || "0");
    const rWrap = parseFloat(cssWrap.borderRadius || "0");
    const borderRadius = Number.isFinite(Math.max(rFrame, rWrap))
      ? Math.min(48, Math.max(0, Math.round(Math.max(rFrame, rWrap))))
      : 16;
    const borderColor =
      parseFloat(cssWrap.borderTopWidth || "0") > 0 && !isTransparent(cssWrap.borderTopColor)
        ? cssWrap.borderTopColor
        : parseFloat(cssFrame.borderTopWidth || "0") > 0 && !isTransparent(cssFrame.borderTopColor)
          ? cssFrame.borderTopColor
          : "rgba(45, 39, 37, 0.12)";
    const bgColor = !isTransparent(cssWrap.backgroundColor)
      ? cssWrap.backgroundColor
      : !isTransparent(cssFrame.backgroundColor)
        ? cssFrame.backgroundColor
        : "#f5f0eb";

    iframe.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "embed",
      src,
      title,
      borderRadius,
      borderColor,
      bgColor,
    }));
  }

  const snapshotSafeTree = (
    root: HTMLElement,
    maxDepth = 8,
    budget: { left: number } = { left: 120 },
  ): Array<Record<string, unknown>> => {
    const tagMap: Record<string, string> = {
      h1: "h1", h2: "h2", h3: "h3", h4: "h4",
      p: "p", blockquote: "p",
      ul: "ul", ol: "ul", li: "li",
      a: "a", img: "img",
      span: "span", strong: "span", em: "span", b: "span", i: "span", small: "span", label: "span",
    };

    const visitSafe = (el: Element, depth: number): Record<string, unknown> | null => {
      if (budget.left <= 0 || depth > maxDepth) return null;
      const htmlEl = el as HTMLElement;
      const rawTag = el.tagName.toLowerCase();
      if (rawTag === "script" || rawTag === "style" || rawTag === "noscript" || rawTag === "svg" || rawTag === "button") {
        return null;
      }
      if (!isVisibleEl(htmlEl)) return null;
      budget.left -= 1;

      const css = getComputedStyle(htmlEl);
      const style: Record<string, string | number> = {};
      if (css.display === "flex" || css.display === "inline-flex" || css.display === "grid") {
        style.display = css.display === "inline-flex" ? "flex" : css.display;
        if (css.display !== "grid") {
          style.flexDirection = css.flexDirection;
          if (css.flexWrap && css.flexWrap !== "nowrap") style.flexWrap = css.flexWrap;
        } else if (css.gridTemplateColumns && css.gridTemplateColumns !== "none") {
          const rect = htmlEl.getBoundingClientRect();
          const cols = css.gridTemplateColumns.split(" ").filter(Boolean).length;
          if (cols > 1 && rect.width > 200) {
            style.gridTemplateColumns = `repeat(${Math.min(cols, 4)}, minmax(0, 1fr))`;
          }
        }
        if (css.gap && css.gap !== "normal" && css.gap !== "0px") style.gap = css.gap;
        if (css.alignItems && css.alignItems !== "normal") style.alignItems = css.alignItems;
        if (css.justifyContent && css.justifyContent !== "normal") style.justifyContent = css.justifyContent;
      }
      if (!isTransparent(css.backgroundColor)) style.backgroundColor = css.backgroundColor;
      if (css.padding && css.padding !== "0px") style.padding = css.padding;
      if (css.borderRadius && css.borderRadius !== "0px") style.borderRadius = css.borderRadius;
      if (parseFloat(css.borderTopWidth || "0") > 0 && !isTransparent(css.borderTopColor)) {
        style.border = `${css.borderTopWidth} ${css.borderTopStyle || "solid"} ${css.borderTopColor}`;
      }
      if (css.color) style.color = css.color;
      if (css.fontSize) style.fontSize = css.fontSize;
      if (css.fontWeight && css.fontWeight !== "400") style.fontWeight = css.fontWeight;
      if (css.lineHeight && css.lineHeight !== "normal") style.lineHeight = css.lineHeight;
      if (css.textAlign && css.textAlign !== "start" && css.textAlign !== "left") style.textAlign = css.textAlign;

      if (rawTag === "img") {
        const img = el as HTMLImageElement;
        const src = img.currentSrc || img.getAttribute("src") || "";
        if (!src || src.startsWith("data:image/svg")) return null;
        const rect = img.getBoundingClientRect();
        if (rect.width > 0) style.width = `${Math.round(rect.width)}px`;
        if (rect.height > 0) style.height = `${Math.round(rect.height)}px`;
        if (css.objectFit) style.objectFit = css.objectFit;
        return {
          tag: "img",
          src,
          alt: img.alt || "",
          style,
        };
      }

      const safeTag = tagMap[rawTag] || "div";
      const children: Array<Record<string, unknown>> = [];
      let directText = "";
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = normText(node.textContent);
          if (t) directText = directText ? `${directText} ${t}` : t;
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const childBlock = visitSafe(node as Element, depth + 1);
          if (childBlock) children.push(childBlock);
        }
      }

      if (children.length === 0 && !directText) return null;
      const out: Record<string, unknown> = { tag: safeTag, style };
      if (safeTag === "a") {
        const href = safeHref((el as HTMLAnchorElement).getAttribute("href"));
        if (href) out.href = href;
      }
      if (directText && children.length === 0) {
        out.text = directText;
      } else {
        if (directText) children.unshift({ tag: "span", text: directText });
        if (children.length > 0) out.children = children;
      }
      return out;
    };

    const topBlocks: Array<Record<string, unknown>> = [];
    for (const child of Array.from(root.children)) {
      const b = visitSafe(child, 0);
      if (b) topBlocks.push(b);
    }
    if (topBlocks.length === 0) {
      const single = visitSafe(root, 0);
      if (single) topBlocks.push(single);
    }
    return topBlocks;
  };

  const panelSignature = (el: HTMLElement) => {
    const imgs = Array.from(el.querySelectorAll("img"))
      .map((i) => (i as HTMLImageElement).currentSrc || i.getAttribute("src") || "")
      .join(",");
    return `${normText(el.textContent).slice(0, 600)}||${imgs}`;
  };

  const isTriggerButton = (el: Element): el is HTMLElement => {
    const htmlEl = el as HTMLElement;
    if (htmlEl.closest("[data-readdy-widget]") || htmlEl.getAttribute("data-readdy-skip") === "1") return false;
    const tag = htmlEl.tagName;
    if (tag !== "BUTTON" && htmlEl.getAttribute("role") !== "tab") return false;
    if ((htmlEl as HTMLButtonElement).type === "submit") return false;
    const popup = htmlEl.getAttribute("aria-haspopup");
    if (popup && popup !== "false") return false;
    const controlled = htmlEl.getAttribute("aria-controls");
    if (controlled && document.getElementById(controlled)?.matches('dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]')) {
      return false;
    }
    if (!isVisibleEl(htmlEl)) return false;
    const r = htmlEl.getBoundingClientRect();
    if (r.width < 28 || r.height < 20 || r.height > 96) return false;
    const txt = normText(htmlEl.textContent);
    return txt.length >= 1 && txt.length <= 36;
  };

  // --- 4. Tabs / Category Filter ---
  const findTabsPanel = (bar: HTMLElement, triggers: HTMLElement[]): { root: HTMLElement; panel: HTMLElement } | null => {
    for (const t of triggers) {
      const cid = t.getAttribute("aria-controls");
      if (cid) {
        const controlled = document.getElementById(cid);
        if (controlled && controlled.parentElement) {
          let ancestor: HTMLElement | null = bar.parentElement;
          for (let step = 0; step < 3 && ancestor && ancestor !== document.body; step++) {
            if (ancestor.contains(controlled)) {
              const panelWrap = controlled.parentElement === ancestor ? controlled : controlled.parentElement;
              if (panelWrap) return { root: ancestor, panel: panelWrap };
            }
            ancestor = ancestor.parentElement;
          }
        }
      }
    }
    let cur: HTMLElement | null = bar;
    for (let step = 0; step < 3 && cur && cur.parentElement && cur.parentElement !== document.body; step++) {
      const parent: HTMLElement = cur.parentElement;
      if (parent.closest("header, nav, footer, form")) break;
      const siblings = Array.from(parent.children).filter(
        (c) => c !== cur && isVisibleEl(c as HTMLElement) && c.tagName !== "STYLE" && c.tagName !== "SCRIPT",
      ) as HTMLElement[];
      const candidatePanel = siblings
        .map((s) => ({ el: s, r: s.getBoundingClientRect(), txt: normText(s.textContent) }))
        .filter((x) => x.r.height >= 48 && x.r.width >= 180 && (x.txt.length >= 20 || x.el.querySelector("img")))
        .sort((a, b) => b.r.height * b.r.width - a.r.height * a.r.width)[0];
      if (candidatePanel) {
        return { root: parent, panel: candidatePanel.el };
      }
      cur = parent;
    }
    return null;
  };

  const tabBarCandidates: Array<{ bar: HTMLElement; triggers: HTMLElement[]; vertical: boolean }> = [];
  const seenBars = new Set<HTMLElement>();
  for (const list of Array.from(document.querySelectorAll('[role="tablist"]'))) {
    const bar = list as HTMLElement;
    if (isAlreadyWidget(bar) || bar.closest("header, nav, footer, form")) continue;
    const triggers = Array.from(bar.querySelectorAll('[role="tab"], button')).filter(isTriggerButton);
    if (triggers.length >= 2 && triggers.length <= 12) {
      seenBars.add(bar);
      const r0 = triggers[0].getBoundingClientRect();
      const r1 = triggers[1].getBoundingClientRect();
      tabBarCandidates.push({ bar, triggers, vertical: Math.abs(r1.top - r0.top) > Math.abs(r1.left - r0.left) });
    }
  }
  for (const container of Array.from(document.querySelectorAll("div, section, nav"))) {
    const bar = container as HTMLElement;
    if (seenBars.has(bar) || isAlreadyWidget(bar) || bar.closest("header, nav, footer, form")) continue;
    const directBtns = Array.from(bar.children).filter(isTriggerButton);
    if (directBtns.length < 2 || directBtns.length > 12) continue;
    const rects = directBtns.map((b) => b.getBoundingClientRect());
    const sameRow = rects.every((r) => Math.abs(r.top - rects[0].top) <= 18);
    const sameCol = rects.every((r) => Math.abs(r.left - rects[0].left) <= 24 && r.width >= 100);
    if (!sameRow && !sameCol) continue;
    seenBars.add(bar);
    tabBarCandidates.push({ bar, triggers: directBtns, vertical: sameCol && !sameRow });
  }

  // Paired portrait thumbnails and text labels can control two different panels.
  // Capture the whole case switcher before the single-panel Tabs detector claims it.
  const caseImageSrc = (image: HTMLImageElement): string | undefined => {
    const raw = image.currentSrc || image.getAttribute("src");
    if (!raw) return undefined;
    try {
      const url = new URL(raw, location.href);
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
    } catch {
      return undefined;
    }
  };
  for (const { bar, triggers } of tabBarCandidates) {
    if (triggers.length > 8 || isAlreadyWidget(bar)) continue;
    let detail = bar;
    for (let depth = 0; depth < 4 && detail.parentElement && detail.parentElement !== document.body; depth++) {
      const root = detail.parentElement;
      if (isAlreadyWidget(root) || root.closest("header, nav, footer, form")) break;
      const height = root.getBoundingClientRect().height;
      if (height > window.innerHeight * 2.2) break;
      const media = Array.from(root.children).find((branch) => branch !== detail && branch.querySelector("button img")) as HTMLElement | undefined;
      if (!media) {
        detail = root;
        continue;
      }
      const thumbnails = Array.from(media.querySelectorAll<HTMLButtonElement>("button")).filter((button) =>
        button.type !== "submit" && !button.getAttribute("aria-haspopup") && isVisibleEl(button) && button.querySelector("img")
      );
      if (thumbnails.length !== triggers.length || !thumbnails.every((button) => button.parentElement === thumbnails[0].parentElement)) break;
      const thumbBar = thumbnails[0].parentElement!;
      const thumbnailSources = thumbnails.map((button) => caseImageSrc(button.querySelector("img")!));
      if (thumbnailSources.some((src) => !src) || new Set(thumbnailSources).size !== triggers.length) break;
      const readPortrait = () => {
        const images = Array.from(media.querySelectorAll("img"))
          .filter((image) => !thumbBar.contains(image) && isVisibleEl(image))
          .map((image) => ({ image, size: image.getBoundingClientRect() }))
          .filter(({ size }) => size.width >= 120 && size.height >= 100)
          .sort((a, b) => b.size.width * b.size.height - a.size.width * a.size.height);
        const primary = images[0];
        if (!primary) return null;
        const src = caseImageSrc(primary.image);
        if (!src) return null;
        return { src, alt: primary.image.alt || "", aspectRatio: primary.size.width / primary.size.height };
      };
      if (detail === bar || !readPortrait()) break;
      const startUrl = location.href;
      const states: Array<{ label: string; blocks: Array<Record<string, unknown>>; portrait: { src: string; alt: string; aspectRatio: number; caption: string }; thumbnailSrc?: string }> = [];
      const portraits = new Set<string>();
      const details = new Set<string>();
      const original = triggers.find((button) => button.getAttribute("aria-pressed") === "true" || button.getAttribute("aria-selected") === "true") || triggers[0];
      let colors: Record<string, string> = {};
      try {
        for (let i = 0; i < triggers.length; i++) {
          triggers[i].click();
          await wait(140);
          if (location.href !== startUrl) break;
          const portrait = readPortrait();
          const label = normText(triggers[i].textContent);
          const signature = panelSignature(detail);
          const blocks = snapshotSafeTree(detail);
          if (!portrait || !blocks.length || portraits.has(portrait.src) || details.has(signature)) break;
          const mediaText = normText(media.textContent);
          const caption = mediaText.toLowerCase().startsWith(label.toLowerCase()) ? mediaText.slice(label.length).trim() : mediaText;
          const thumbnailSrc = thumbnailSources[i];
          if (i === 0) {
            const active = getComputedStyle(triggers[0]);
            const inactive = getComputedStyle(triggers[1]);
            colors = { activeTriggerBg: active.backgroundColor, activeTriggerTextColor: active.color, triggerBg: inactive.backgroundColor, triggerTextColor: inactive.color, fontFamily: active.fontFamily };
          }
          portraits.add(portrait.src);
          details.add(signature);
          states.push({ label, blocks, portrait: { ...portrait, caption }, thumbnailSrc });
        }
        if (states.length !== triggers.length) break;
        // Confirm each thumbnail selects the same portrait and details as its text label.
        const detailSignatures = Array.from(details);
        let pairedThumbnails = 0;
        for (let i = 0; i < thumbnails.length; i++) {
          thumbnails[i].click();
          await wait(140);
          if (location.href !== startUrl || readPortrait()?.src !== states[i].portrait.src ||
            panelSignature(detail) !== detailSignatures[i]) break;
          pairedThumbnails++;
        }
        if (pairedThumbnails !== states.length) break;
      } finally {
        if (location.href === startUrl) {
          original.click();
          await wait(120);
        }
      }
      const css = getComputedStyle(root);
      root.setAttribute("data-readdy-widget", JSON.stringify({ kind: "state-switch", states, bgColor: css.backgroundColor, ...colors }));
      markWidgetSkip(root);
      break;
    }
  }

  for (const cand of tabBarCandidates) {
    if (isAlreadyWidget(cand.bar)) continue;
    const resolved = findTabsPanel(cand.bar, cand.triggers);
    if (!resolved || isAlreadyWidget(resolved.root)) continue;
    const rootRect = resolved.root.getBoundingClientRect();
    if (rootRect.height > window.innerHeight * 2.2) continue;

    const startUrl = location.href;
    const sig0 = panelSignature(resolved.panel);
    cand.triggers[1].click();
    await wait(160);
    if (location.href !== startUrl) continue;
    const sig1 = panelSignature(resolved.panel);
    if (sig1 === sig0) {
      cand.triggers[0].click();
      await wait(120);
      continue;
    }

    cand.triggers[0].click();
    await wait(140);
    const cssActive = getComputedStyle(cand.triggers[0]);
    const cssInactive = getComputedStyle(cand.triggers[1]);
    const cssPanel = getComputedStyle(resolved.panel);
    const cssBar = getComputedStyle(cand.bar);

    const tabs: Array<{ label: string; blocks: Array<Record<string, unknown>> }> = [];
    for (let i = 0; i < cand.triggers.length; i++) {
      if (i > 0) {
        cand.triggers[i].click();
        await wait(140);
        if (location.href !== startUrl) break;
      }
      tabs.push({
        label: normText(cand.triggers[i].textContent) || `Tab ${i + 1}`,
        blocks: snapshotSafeTree(resolved.panel),
      });
    }
    cand.triggers[0].click();
    await wait(120);
    if (tabs.length < 2) continue;

    resolved.root.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "tabs",
      tabs,
      layout: cand.vertical ? "vertical" : "horizontal",
      align: cssBar.justifyContent === "center" ? "center" : "left",
      tabBg: !isTransparent(cssInactive.backgroundColor) ? cssInactive.backgroundColor : "transparent",
      activeTabBg: !isTransparent(cssActive.backgroundColor) ? cssActive.backgroundColor : "#2d2725",
      tabTextColor: cssInactive.color || "#5c534e",
      activeTabTextColor: cssActive.color || "#ffffff",
      borderColor: !isTransparent(cssInactive.borderTopColor) ? cssInactive.borderTopColor : "rgba(45, 39, 37, 0.14)",
      panelBg: !isTransparent(cssPanel.backgroundColor) ? cssPanel.backgroundColor : "transparent",
      fontFamily: cssActive.fontFamily || getComputedStyle(resolved.root).fontFamily,
    }));
    markWidgetSkip(resolved.root);
  }

  // --- 5. Infinite Marquee / Ticker ---
  const marqueeTargets = new Set<HTMLElement>();
  if (typeof document.getAnimations === "function") {
    for (const anim of document.getAnimations()) {
      const effect = anim.effect as KeyframeEffect | null;
      const timing = effect?.getTiming?.();
      if (!timing || timing.iterations !== Infinity) continue;
      const target = effect?.target as HTMLElement | null;
      if (!target || isAlreadyWidget(target)) continue;
      const animName = (anim as CSSAnimation).animationName || "";
      const cls = `${target.className || ""} ${target.parentElement?.className || ""}`;
      if (/marquee|ticker|scroll|slide|loop/i.test(animName) || /marquee|ticker/i.test(cls)) {
        marqueeTargets.add(target);
      }
    }
  }
  for (const el of Array.from(document.querySelectorAll('[class*="marquee" i], [class*="ticker" i]'))) {
    const htmlEl = el as HTMLElement;
    if (!isAlreadyWidget(htmlEl) && htmlEl.scrollWidth > htmlEl.clientWidth * 1.4 && htmlEl.children.length >= 2) {
      marqueeTargets.add(htmlEl);
    }
  }

  for (const target of marqueeTargets) {
    if (isAlreadyWidget(target)) continue;
    // Choose the outer viewport wrapper if target is the scrolling inner track
    const parent = target.parentElement;
    const isTrack = parent && getComputedStyle(parent).overflowX === "hidden" && target.scrollWidth > parent.clientWidth * 1.3;
    const rootEl = isTrack ? parent : target;
    const trackEl = isTrack ? target : (Array.from(target.children).find((c) => c.children.length >= 4) as HTMLElement | undefined) || target;
    if (isAlreadyWidget(rootEl) || rootEl.closest("header, nav, footer")) continue;

    // Flatten immediate strip items
    let rawItems = Array.from(trackEl.children) as HTMLElement[];
    if (rawItems.length === 2 && rawItems[0].children.length >= 3 && rawItems[1].children.length >= 3) {
      rawItems = Array.from(rawItems[0].children) as HTMLElement[];
    }
    const items: Array<Record<string, unknown>> = [];
    const seenKeys = new Set<string>();
    let maxImgHeight = 0;

    for (const raw of rawItems) {
      const img = raw.tagName === "IMG" ? (raw as HTMLImageElement) : (raw.querySelector("img") as HTMLImageElement | null);
      const imgSrc = img ? (img.currentSrc || img.getAttribute("src") || "") : "";
      if (img) {
        const ir = img.getBoundingClientRect();
        if (ir.height > maxImgHeight) maxImgHeight = ir.height;
      }
      const txt = normText(raw.textContent);
      const key = `${imgSrc}|${txt}`;
      if ((!imgSrc && !txt) || seenKeys.has(key)) continue;
      seenKeys.add(key);
      const a = raw.tagName === "A" ? (raw as HTMLAnchorElement) : (raw.querySelector("a") as HTMLAnchorElement | null);
      const href = a ? safeHref(a.getAttribute("href")) : undefined;
      const item: Record<string, unknown> = {};
      if (txt) item.text = txt;
      if (imgSrc && !imgSrc.startsWith("data:image/svg")) item.imageSrc = imgSrc;
      if (href) item.href = href;
      if (item.text || item.imageSrc) items.push(item);
    }

    if (items.length < 3) continue;
    const cssTrack = getComputedStyle(trackEl);
    const cssRoot = getComputedStyle(rootEl);
    const gapVal = parseFloat(cssTrack.columnGap || cssTrack.gap || "36");
    let speedSec = 28;
    let direction: "left" | "right" = "left";
    const durMs = parseFloat(cssTrack.animationDuration || "0") * 1000;
    if (durMs >= 4000) speedSec = Math.min(120, Math.max(8, Math.round(durMs / 1000)));
    if (cssTrack.animationDirection === "reverse") direction = "right";

    rootEl.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "marquee",
      items,
      speedSec,
      gap: Number.isFinite(gapVal) && gapVal > 0 ? Math.round(gapVal) : 36,
      direction,
      pauseOnHover: true,
      bgColor: !isTransparent(cssRoot.backgroundColor) ? cssRoot.backgroundColor : "transparent",
      textColor: cssRoot.color || "#2d2725",
      borderColor: parseFloat(cssRoot.borderTopWidth || "0") > 0 && !isTransparent(cssRoot.borderTopColor) ? cssRoot.borderTopColor : "transparent",
      fontFamily: cssRoot.fontFamily,
      itemHeight: maxImgHeight > 16 ? Math.min(120, Math.max(20, Math.round(maxImgHeight))) : 40,
    }));
    markWidgetSkip(rootEl);
  }

  // --- 5b. Horizontal Card Slider ---
  const infiniteAnimTargets = new Set<Element>();
  if (typeof document.getAnimations === "function") {
    for (const anim of document.getAnimations()) {
      const eff = anim.effect as KeyframeEffect | null;
      if (eff?.getTiming?.()?.iterations === Infinity && eff.target) {
        infiniteAnimTargets.add(eff.target);
      }
    }
  }

  for (const el of Array.from(document.querySelectorAll("div, ul"))) {
    const track = el as HTMLElement;
    if (isAlreadyWidget(track) || track.closest("header, nav, footer, form")) continue;
    if (infiniteAnimTargets.has(track)) continue;
    const cssTrack = getComputedStyle(track);
    const isScrollableRow =
      cssTrack.overflowX === "auto" ||
      cssTrack.overflowX === "scroll" ||
      (cssTrack.display.includes("flex") && cssTrack.flexDirection === "row");
    if (!isScrollableRow || track.scrollWidth <= track.clientWidth + 80) continue;

    const cardEls = Array.from(track.children).filter((c) => {
      if (!(c instanceof HTMLElement) || !isVisibleEl(c)) return false;
      const r = c.getBoundingClientRect();
      return r.width >= 160 && r.height >= 160;
    }) as HTMLElement[];
    if (cardEls.length < 3 || cardEls.length > 24) continue;

    const r0 = cardEls[0].getBoundingClientRect();
    const r1 = cardEls[1].getBoundingClientRect();
    if (Math.abs(r1.top - r0.top) > 24 || r1.left <= r0.left + 80) continue;

    // Look for prev/next arrow button group in ancestor containers
    let arrowGroup: HTMLElement | null = null;
    let arrowBg = "rgba(255, 255, 255, 0.08)";
    let arrowColor = "#ffffff";
    let arrowBorderColor = "rgba(255, 255, 255, 0.16)";
    const secScope = track.closest("section") || document.body;
    let ancestor: HTMLElement | null = track.parentElement;
    for (let step = 0; step < 3 && ancestor && ancestor !== document.body; step++) {
      const btnContainers = Array.from(ancestor.querySelectorAll("div")).filter((d) => !track.contains(d));
      for (const bc of btnContainers) {
        const directBtns = Array.from(bc.children).filter(
          (b): b is HTMLButtonElement => b instanceof HTMLButtonElement && isVisibleEl(b),
        );
        if (directBtns.length !== 2) continue;
        const looksLikeArrows = directBtns.every((b) => {
          const br = b.getBoundingClientRect();
          if (br.width > 64 || br.height > 64 || br.width < 20 || br.height < 20) return false;
          const t = normText(b.textContent);
          const aria = b.getAttribute("aria-label") || "";
          return (
            Boolean(b.querySelector("svg")) ||
            /^[<>‹›←→]$/.test(t) ||
            /prev|next|left|right|上|下|左|右/i.test(aria)
          );
        });
        if (looksLikeArrows) {
          arrowGroup = bc as HTMLElement;
          const ac = getComputedStyle(directBtns[1]);
          if (!isTransparent(ac.backgroundColor)) arrowBg = ac.backgroundColor;
          if (ac.color) arrowColor = ac.color;
          if (parseFloat(ac.borderTopWidth || "0") > 0 && !isTransparent(ac.borderTopColor)) {
            arrowBorderColor = ac.borderTopColor;
          }
          break;
        }
      }
      if (arrowGroup || ancestor === secScope) break;
      ancestor = ancestor.parentElement;
    }
    if (arrowGroup) arrowGroup.setAttribute("data-readdy-skip", "1");

    const cards: Array<Record<string, unknown>> = [];
    let firstMediaW = 0;
    let firstMediaH = 0;
    let accentColor = "#c83846";

    for (const card of cardEls) {
      const cr = card.getBoundingClientRect();
      const cardHref =
        card.tagName === "A"
          ? safeHref(card.getAttribute("href"))
          : safeHref(card.querySelector("a[href]")?.getAttribute("href") ?? null);

      const coverImg = Array.from(card.querySelectorAll("img")).find((img) => {
        if (!isVisibleEl(img)) return false;
        const ir = img.getBoundingClientRect();
        return ir.width >= cr.width * 0.5 && ir.height >= cr.height * 0.4;
      });
      const coverSrc = coverImg ? toHttpsSlideUrl(coverImg.currentSrc || coverImg.src) : readSlideSrc(card);

      if (coverSrc) {
        if (!firstMediaW) {
          firstMediaW = Math.round(cr.width);
          firstMediaH = Math.round(cr.height);
        }
        const badgeCandidates = Array.from(card.querySelectorAll("span, div, p"))
          .filter((el) => {
            if (el === card || el.children.length > 0 || !isVisibleEl(el as HTMLElement)) return false;
            const er = el.getBoundingClientRect();
            const t = normText(el.textContent);
            return t.length >= 1 && t.length <= 20 && er.height <= 42 && er.top - cr.top <= cr.height * 0.38;
          })
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

        const badgeLeftEl = badgeCandidates[0];
        const badgeRightEl = badgeCandidates.length > 1 ? badgeCandidates[badgeCandidates.length - 1] : undefined;
        const badgeRightBg = badgeRightEl ? getComputedStyle(badgeRightEl).backgroundColor : "";
        if (badgeRightBg && !isTransparent(badgeRightBg)) accentColor = badgeRightBg;

        const textCandidates = Array.from(card.querySelectorAll("h1, h2, h3, h4, p, span, div, a"))
          .filter((el) => {
            if (el === badgeLeftEl || el === badgeRightEl || el.children.length > 0 || !isVisibleEl(el as HTMLElement)) return false;
            const er = el.getBoundingClientRect();
            const t = normText(el.textContent);
            return t.length >= 2 && er.top - cr.top >= cr.height * 0.45;
          });
        const ctaEl = textCandidates.find((el) => /查看|了解|↗|→|view|more/i.test(normText(el.textContent)));
        const titleEl =
          textCandidates.find((el) => el !== ctaEl && /^H[1-4]$/.test(el.tagName)) ||
          textCandidates
            .filter((el) => el !== ctaEl)
            .sort((a, b) => parseFloat(getComputedStyle(b).fontSize || "0") - parseFloat(getComputedStyle(a).fontSize || "0"))[0];
        const subEl = textCandidates.find((el) => el !== titleEl && el !== ctaEl);

        cards.push({
          kind: "media",
          imageSrc: coverSrc,
          ...(badgeLeftEl ? { badgeLeft: normText(badgeLeftEl.textContent) } : {}),
          ...(badgeRightEl ? { badgeRight: normText(badgeRightEl.textContent) } : {}),
          ...(badgeRightBg && !isTransparent(badgeRightBg) ? { badgeRightBg } : {}),
          ...(titleEl ? { title: normText(titleEl.textContent) } : {}),
          ...(subEl ? { subtitle: normText(subEl.textContent) } : {}),
          ...(ctaEl ? { ctaLabel: normText(ctaEl.textContent) } : {}),
          ...(cardHref ? { href: cardHref } : {}),
        });
      } else {
        const cssCard = getComputedStyle(card);
        const textLines = Array.from(card.querySelectorAll("h1, h2, h3, h4, p, span, a, div"))
          .filter((el) => el.children.length === 0 && isVisibleEl(el as HTMLElement) && normText(el.textContent).length >= 2)
          .map((el) => ({
            text: normText(el.textContent),
            size: parseFloat(getComputedStyle(el).fontSize || "14"),
            color: getComputedStyle(el).color,
          }));
        const iconDot = Array.from(card.querySelectorAll("div, span")).find((el) => {
          const er = el.getBoundingClientRect();
          const ec = getComputedStyle(el);
          return er.width >= 24 && er.width <= 64 && Math.abs(er.width - er.height) <= 6 && !isTransparent(ec.backgroundColor);
        });
        const cardAccent = iconDot ? getComputedStyle(iconDot).backgroundColor : accentColor;

        if (textLines.length >= 1 && textLines.length <= 5) {
          const sortedBySize = textLines.slice().sort((a, b) => b.size - a.size);
          const primary = sortedBySize[0];
          const secondary = textLines.find((t) => t.text !== primary.text);
          cards.push({
            kind: "cta",
            title: primary.text,
            ...(secondary ? { ctaLabel: secondary.text, mutedColor: secondary.color } : {}),
            textColor: primary.color || cssCard.color || "#ffffff",
            cardBg: !isTransparent(cssCard.backgroundColor) ? cssCard.backgroundColor : "#1a1514",
            borderColor:
              parseFloat(cssCard.borderTopWidth || "0") > 0 && !isTransparent(cssCard.borderTopColor)
                ? cssCard.borderTopColor
                : "rgba(255, 255, 255, 0.14)",
            accentColor: cardAccent,
            ...(cardHref ? { href: cardHref } : {}),
          });
        } else {
          cards.push({
            kind: "custom",
            blocks: snapshotSafeTree(card),
            cardBg: !isTransparent(cssCard.backgroundColor) ? cssCard.backgroundColor : "#1a1514",
            borderColor:
              parseFloat(cssCard.borderTopWidth || "0") > 0 && !isTransparent(cssCard.borderTopColor)
                ? cssCard.borderTopColor
                : "rgba(255, 255, 255, 0.14)",
            ...(cardHref ? { href: cardHref } : {}),
          });
        }
      }
    }

    if (cards.length < 3) continue;
    const cssCard0 = getComputedStyle(cardEls[0]);
    const gapPx = parseFloat(cssTrack.columnGap || cssTrack.gap || "20");
    const radiusPx = parseFloat(cssCard0.borderRadius || "16");

    track.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "card-slider",
      cards,
      cardWidth: firstMediaW || Math.round(r0.width),
      cardHeight: firstMediaH || Math.round(r0.height),
      gap: Number.isFinite(gapPx) && gapPx > 0 ? Math.round(gapPx) : 20,
      borderRadius: Number.isFinite(radiusPx) && radiusPx > 0 ? Math.min(40, Math.round(radiusPx)) : 16,
      showArrows: true,
      arrowBg,
      arrowColor,
      arrowBorderColor,
      accentColor,
      fontFamily: cssTrack.fontFamily || cssCard0.fontFamily,
    }));
    markWidgetSkip(track);
  }

  // --- 6. Generic Catch-All State Switcher ---
  for (const box of Array.from(document.querySelectorAll("section, div"))) {
    const container = box as HTMLElement;
    if (isAlreadyWidget(container) || container.closest("header, nav, footer, form")) continue;
    const rect = container.getBoundingClientRect();
    if (rect.height < 100 || rect.height > window.innerHeight * 1.6 || rect.width < 220) continue;

    // Find a small direct/nested button trigger group inside this container
    const btns = Array.from(container.querySelectorAll("button")).filter(isTriggerButton);
    if (btns.length < 2 || btns.length > 8) continue;
    const firstParent = btns[0].parentElement;
    if (!firstParent || !btns.every((b) => b.parentElement === firstParent)) continue;

    // Pick a sibling content element under container (outside the trigger bar)
    const triggerWrap = firstParent.parentElement === container ? firstParent : firstParent;
    const contentEl = Array.from(container.children).find(
      (c) =>
        c !== triggerWrap &&
        !c.contains(firstParent) &&
        isVisibleEl(c as HTMLElement) &&
        c.getBoundingClientRect().height >= 48 &&
        (normText(c.textContent).length >= 16 || Boolean(c.querySelector("img"))),
    ) as HTMLElement | undefined;
    if (!contentEl) continue;

    const startUrl = location.href;
    const sig0 = panelSignature(contentEl);
    btns[1].click();
    await wait(160);
    if (location.href !== startUrl) continue;
    if (panelSignature(contentEl) === sig0) {
      btns[0].click();
      await wait(120);
      continue;
    }

    btns[0].click();
    await wait(140);
    const cssActive = getComputedStyle(btns[0]);
    const cssInactive = getComputedStyle(btns[1]);
    const cssContainer = getComputedStyle(container);

    const states: Array<{ label: string; blocks: Array<Record<string, unknown>> }> = [];
    for (let i = 0; i < btns.length; i++) {
      if (i > 0) {
        btns[i].click();
        await wait(140);
        if (location.href !== startUrl) break;
      }
      states.push({
        label: normText(btns[i].textContent) || `Option ${i + 1}`,
        blocks: snapshotSafeTree(contentEl),
      });
    }
    btns[0].click();
    await wait(120);
    if (states.length < 2) continue;

    container.setAttribute("data-readdy-widget", JSON.stringify({
      kind: "state-switch",
      states,
      triggerBg: !isTransparent(cssInactive.backgroundColor) ? cssInactive.backgroundColor : "transparent",
      activeTriggerBg: !isTransparent(cssActive.backgroundColor) ? cssActive.backgroundColor : "#2d2725",
      triggerTextColor: cssInactive.color || "#5c534e",
      activeTriggerTextColor: cssActive.color || "#ffffff",
      borderColor: !isTransparent(cssInactive.borderTopColor) ? cssInactive.borderTopColor : "rgba(45, 39, 37, 0.14)",
      bgColor: !isTransparent(cssContainer.backgroundColor) ? cssContainer.backgroundColor : "transparent",
      fontFamily: cssActive.fontFamily || cssContainer.fontFamily,
    }));
    markWidgetSkip(container);
  }
}

export type RenderedPage = {
  url: string;
  images: { desktop: string; tablet: string; phone: string };
  scenes: { desktop: unknown[]; tablet: unknown[]; phone: unknown[] };
  geometry: Record<CaptureDevice, PageLayout>;
  limitations: string[];
};

function visitRenderedImageRefs(value: unknown, visit: (src: string, replace: (url: string) => void) => void): void {
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === "string" && ["src", "backgroundImage", "brandLogoSrc", "thumbnailSrc"].includes(key)) {
      visit(entry, (url) => { record[key] = url; });
    } else if (entry && typeof entry === "object") {
      visitRenderedImageRefs(entry, visit);
    }
  }
}

// Use the source page's connection and referrer to preserve same-origin Readdy WebP assets.
async function captureSourceWebpAssets(scenes: unknown[], visitRefs: typeof visitRenderedImageRefs): Promise<void> {
  const refs = new Map<string, Array<(url: string) => void>>();
  visitRefs(scenes, (src, replace) => {
    let url: URL;
    try { url = new URL(src); } catch { return; }
    if (url.origin !== location.origin || url.protocol !== "https:" || url.username || url.password ||
      !/^\/ai\/img_res\/[^/]+\.webp$/i.test(url.pathname)) return;
    const existing = refs.get(src);
    if (existing) existing.push(replace);
    else refs.set(src, [replace]);
  });
  const maxEncodedSize = 1024 * 1024;
  let remaining = 4 * maxEncodedSize;
  const deadline = AbortSignal.timeout(3000);
  for (const [src, replace] of refs) {
    if (remaining <= 0 || deadline.aborted) break;
    try {
      const signal = AbortSignal.any([deadline, AbortSignal.timeout(1500)]);
      const response = await fetch(src, { mode: "same-origin", credentials: "omit", redirect: "error", signal });
      if (!response.ok || !response.body) continue;
      const reader = response.body.getReader();
      const maxBytes = Math.floor(Math.min(maxEncodedSize, remaining) * 3 / 4);
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
      if (!size || size > maxBytes) continue;
      const binary = chunks.map((chunk) => Array.from(chunk, (byte) => String.fromCharCode(byte)).join("")).join("");
      if (!binary.startsWith("RIFF") || binary.slice(8, 12) !== "WEBP") continue;
      const encoded = btoa(binary);
      remaining -= encoded.length;
      for (const set of replace) set("data:image/webp;base64," + encoded);
    } catch { /* Keep the original URL when the captured copy cannot be read. */ }
  }
}

export async function publishCapturedImages(
  scenes: RenderedPage["scenes"],
  publish: (name: string, bytes: Uint8Array<ArrayBuffer>, contentType: "image/png" | "image/webp") => Promise<string>,
): Promise<void> {
  const images = new Map<string, Array<(url: string) => void>>();
  visitRenderedImageRefs(scenes, (src, replace) => {
    const isPng = src.startsWith("data:image/png;base64,") && src.length <= 65536;
    const isWebp = src.startsWith("data:image/webp;base64,") && src.length <= 1024 * 1024 + 32;
    if (!isPng && !isWebp) return;
    const existing = images.get(src);
    if (existing) existing.push(replace);
    else images.set(src, [replace]);
  });
  const entries = Array.from(images.entries());
  for (let start = 0; start < entries.length; start += 8) {
    const batch = await Promise.allSettled(entries.slice(start, start + 8).map(async ([data, targets], index) => {
      const extension = data.startsWith("data:image/webp;") ? "webp" : "png";
      const bytes = Uint8Array.from(atob(data.slice(data.indexOf(",") + 1)), (char) => char.charCodeAt(0));
      const url = await publish(`visual-${start + index}.${extension}`, bytes, `image/${extension}`);
      targets.forEach((target) => target(url));
    }));
    const failed = batch.find((item) => item.status === "rejected");
    if (failed) throw failed.reason;
  }
}

export function extractSharedChromeFromScenes(scenes: RenderedPage["scenes"]): {
  navbar?: Record<string, unknown>;
  footer?: Record<string, unknown>;
} {
  let navbar: Record<string, unknown> | undefined;
  let footer: Record<string, unknown> | undefined;
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const rec = node as { type?: string; widget?: Record<string, unknown>; children?: unknown[] };
    if (rec.type === "widget" && rec.widget && typeof rec.widget === "object" && !rec.widget.useSharedPreset) {
      if (rec.widget.kind === "navbar" && !navbar) navbar = { ...rec.widget };
      else if (rec.widget.kind === "footer" && !footer) footer = { ...rec.widget };
    }
    for (const child of rec.children || []) visit(child);
  };
  for (const device of ["desktop", "tablet", "phone"] as const) {
    for (const block of scenes[device] || []) visit(block);
  }
  return { navbar, footer };
}

function hasChromeRole(tree: unknown, targetRole: string): boolean {
  if (!tree || typeof tree !== "object") return false;
  const node = tree as { role?: string; children?: unknown[] };
  if (node.role === targetRole) return true;
  return Array.isArray(node.children) && node.children.some((c) => hasChromeRole(c, targetRole));
}

function mergeNavbarAcrossViewports(scenes: RenderedPage["scenes"]): void {
  const navNodes: Array<{ device: string; node: { widget?: Record<string, unknown> } }> = [];
  const visit = (device: string, node: unknown) => {
    if (!node || typeof node !== "object") return;
    const rec = node as { type?: string; widget?: Record<string, unknown>; children?: unknown[] };
    if (rec.type === "widget" && rec.widget?.kind === "navbar" && !rec.widget.useSharedPreset) {
      navNodes.push({ device, node: rec });
    }
    for (const child of rec.children || []) visit(device, child);
  };
  for (const device of ["desktop", "tablet", "phone"] as const) {
    for (const block of scenes[device] || []) visit(device, block);
  }
  if (navNodes.length <= 1) return;
  const desktopSpec = navNodes.find((n) => n.device === "desktop")?.node.widget || navNodes[0].node.widget || {};
  const tabletSpec = navNodes.find((n) => n.device === "tablet")?.node.widget;
  const phoneSpec = navNodes.find((n) => n.device === "phone")?.node.widget;
  const tabletTree = tabletSpec?.tabletTree || tabletSpec?.desktopTree;
  const mobileTree = phoneSpec?.mobileTree || phoneSpec?.desktopTree;
  const tabletHasMobileMenu = Boolean(
    hasChromeRole(tabletTree, "mobile-trigger") ||
    (!hasChromeRole(tabletTree, "nav") && mobileTree),
  );
  const merged: Record<string, unknown> = {
    ...desktopSpec,
    captureVersion: 3,
    desktopTree: desktopSpec.desktopTree,
    ...(tabletTree ? { tabletTree } : {}),
    ...(mobileTree ? { mobileTree } : {}),
    mobileBreakpoint: tabletHasMobileMenu ? 1024 : 768,
    mobileLinks: phoneSpec?.mobileLinks || tabletSpec?.mobileLinks || desktopSpec.mobileLinks,
    drawerBg: phoneSpec?.drawerBg || tabletSpec?.drawerBg || desktopSpec.drawerBg,
    drawerTextColor: phoneSpec?.drawerTextColor || tabletSpec?.drawerTextColor || desktopSpec.drawerTextColor,
    ctaLabel: desktopSpec.ctaLabel || phoneSpec?.ctaLabel || tabletSpec?.ctaLabel,
    ctaHref: desktopSpec.ctaHref || phoneSpec?.ctaHref || tabletSpec?.ctaHref,
    brandName: desktopSpec.brandName || phoneSpec?.brandName || tabletSpec?.brandName,
    brandLogoSrc: desktopSpec.brandLogoSrc || phoneSpec?.brandLogoSrc || tabletSpec?.brandLogoSrc,
    showMobileMenu: Boolean(desktopSpec.showMobileMenu || phoneSpec?.showMobileMenu || (Array.isArray(phoneSpec?.mobileLinks) && phoneSpec.mobileLinks.length > 0)),
  };
  for (const entry of navNodes) {
    entry.node.widget = { ...merged };
  }
}

function mergeFooterAcrossViewports(scenes: RenderedPage["scenes"]): void {
  const footerNodes: Array<{ device: string; node: { widget?: Record<string, unknown> } }> = [];
  const visit = (device: string, node: unknown) => {
    if (!node || typeof node !== "object") return;
    const rec = node as { type?: string; widget?: Record<string, unknown>; children?: unknown[] };
    if (rec.type === "widget" && rec.widget?.kind === "footer" && !rec.widget.useSharedPreset) {
      footerNodes.push({ device, node: rec });
    }
    for (const child of rec.children || []) visit(device, child);
  };
  for (const device of ["desktop", "tablet", "phone"] as const) {
    for (const block of scenes[device] || []) visit(device, block);
  }
  if (footerNodes.length <= 1) return;
  const desktopSpec = footerNodes.find((n) => n.device === "desktop")?.node.widget || footerNodes[0].node.widget || {};
  const phoneSpec = footerNodes.find((n) => n.device === "phone")?.node.widget;
  const mobileTree = phoneSpec?.mobileTree || phoneSpec?.desktopTree;
  const merged: Record<string, unknown> = {
    ...desktopSpec,
    captureVersion: 3,
    desktopTree: desktopSpec.desktopTree,
    ...(mobileTree ? { mobileTree } : {}),
  };
  for (const entry of footerNodes) {
    entry.node.widget = { ...merged };
  }
}

export function resolveRenderUrl(origin: string, route: string): URL {
  const base = new URL(origin);
  if (base.protocol !== "https:" || base.username || base.password || base.port ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(base.hostname) ||
    /(?:^|\.)(?:localhost|local|internal|test|invalid)$|^\d+(?:\.\d+){3}$/i.test(base.hostname)) {
    throw new Error("來源網站必須使用公開 HTTPS 網址");
  }
  if (route.split("/").some((part) => part.startsWith(":") || part === "*")) {
    throw new Error("這個路徑還帶有動態 id（例如 :slug）。請重新分析專案，每個實際 id 會展開成獨立頁面後再轉換。");
  }
  if (!route.startsWith("/") || route.startsWith("//") || route.includes("\\")) {
    throw new Error("請選擇已指定實際路徑的頁面");
  }
  const url = new URL(route, base.origin);
  if (url.origin !== base.origin || url.search || url.hash) throw new Error("來源路徑必須是不含查詢參數的站內路徑");
  return url;
}

export function formatBrowserlessError(raw: string): string {
  let msg = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
    if (typeof parsed?.error === "string" && parsed.error.trim()) {
      msg = parsed.error;
    } else if (typeof parsed?.message === "string" && parsed.message.trim()) {
      msg = parsed.message;
    }
  } catch {
    // raw is plain text
  }
  const firstLine = msg.split(/\r?\n/)[0] || msg;
  const cleaned = firstLine
    .replace(/\s+at\s+\S+\s+\(http:\/\/0\.0\.0\.0:3000\/function\/.*$/i, "")
    .replace(/\s*default\s+\(http:\/\/0\.0\.0\.0:3000\/function\/.*$/i, "")
    .replace(/\s*\(requestId:\s*[^)]+\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 200);
}

function isRetryableCaptureError(status: number, detail: string): boolean {
  if (status === 408 || status === 429 || status >= 500) return true;
  if (status === 400) {
    if (/HTTP 40[134]\b|Source route redirected|Page exceeds capture height|No visible sections/i.test(detail)) {
      return false;
    }
    return /Source page unavailable|timeout|timed out|Target closed|Execution context was destroyed/i.test(detail);
  }
  return false;
}

export async function captureRenderedPage(
  url: URL,
  desktopWidth: number,
  token: string,
  request: typeof fetch = fetch,
  screenshotsOnly = false,
  retryDelayMs = 1200,
  chromeOpts?: { locale?: string; skipChromeCapture?: { navbar?: boolean; footer?: boolean } },
): Promise<RenderedPage> {
  const endpoint = new URL("https://production-sfo.browserless.io/function");
  endpoint.searchParams.set("token", token);
  endpoint.searchParams.set("timeout", "65000");
  const code = `export default async ({ page, context }) => {
    const capture = ${captureVisiblePage.toString()};
    const measure = ${measurePageLayout.toString()};
    const images = {}, scenes = {}, geometry = {}, limitations = new Set();
    let unwrappedIds = null;
    await page.setRequestInterception(true);
    page.on("request", request => {
      const url = new URL(request.url());
      const allowed = url.protocol === "data:" || url.protocol === "blob:" ||
        (url.protocol === "https:" && /^[a-z0-9-]+(?:\\.[a-z0-9-]+)+$/i.test(url.hostname)
        && !/(?:^|\\.)(?:localhost|local|internal|test|invalid)$|^\\d+(?:\\.\\d+){3}$/i.test(url.hostname)
        && !url.port && (!request.isNavigationRequest() || request.frame() !== page.mainFrame()
          || url.hostname === new URL(context.url).hostname));
      return allowed ? request.continue() : request.abort();
    });
    for (const [device, width] of Object.entries(context.widths)) {
      await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
      let response = null;
      let lastGotoError = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          response = await page.goto(context.url, { waitUntil: "networkidle2", timeout: 17000 });
          lastGotoError = null;
        } catch (err) {
          response = null;
          lastGotoError = err;
        }
        const status = response
          ? (typeof response.status === "function" ? response.status() : (response.ok() ? 200 : 0))
          : 0;
        if (response && response.ok()) break;
        const retryableStatus = status === 0 || status === 408 || status === 429 || status >= 500;
        if (attempt < 2 && (lastGotoError || retryableStatus)) {
          await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
          continue;
        }
        const reason = lastGotoError
          ? (lastGotoError instanceof Error ? lastGotoError.message : String(lastGotoError))
          : "HTTP " + (status || "no-response");
        throw new Error("Source page unavailable (" + device + ": " + reason + ")");
      }
      const expectedPath = new URL(context.url).pathname.replace(/\\/$/, "");
      if (new URL(page.url()).pathname.replace(/\\/$/, "") !== expectedPath) throw new Error("Source route redirected");
      await page.evaluate(async () => {
        await Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 2500))]);
        document.querySelectorAll("img[loading=lazy]").forEach(img => { img.loading = "eager"; });
        await Promise.race([Promise.allSettled([...document.images].map(img => img.decode())), new Promise(resolve => setTimeout(resolve, 2500))]);
        document.getAnimations().forEach(animation => {
          const timing = animation.effect && animation.effect.getComputedTiming ? animation.effect.getComputedTiming() : null;
          const target = animation.effect && animation.effect.target ? animation.effect.target : null;
          if (target instanceof Element && !target.hasAttribute("data-readdy-appear") && timing && Number.isFinite(timing.endTime)) {
            const name = String(animation.animationName || "");
            if (/fade|rise|slide|up|appear|enter/i.test(name)) {
              const delaySec = Math.max(0, Math.round((Number(timing.delay || 0) / 1000) * 100) / 100);
              const y = /up|rise|slide/i.test(name) ? "18px" : "0px";
              target.setAttribute("data-readdy-appear", JSON.stringify({ opacity: 0, y, delay: delaySec }));
            }
          }
          if (timing && Number.isFinite(timing.endTime)) animation.finish();
        });
        document.querySelectorAll("[class*='animate-fade']").forEach(el => {
          if (el.hasAttribute("data-readdy-appear")) return;
          const cls = String(el.className || "");
          const y = /fade-in-up|rise|delay/i.test(cls) ? "18px" : "0px";
          const delay = /delay-3/.test(cls) ? 0.45 : /delay-2/.test(cls) ? 0.3 : /delay-1/.test(cls) ? 0.15 : 0;
          el.setAttribute("data-readdy-appear", JSON.stringify({ opacity: 0, y, delay }));
        });
      });
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      if (height > 30000) throw new Error("Page exceeds capture height (" + device + ": " + height + "px)");
      if (!context.screenshotsOnly) {
        await page.evaluate(async function prepareImportReveals() {
          const discardOverlays = ${discardProbeOverlays.toString()};
          const prepareReveals = ${prepareScrollReveals.toString()};
          await discardOverlays(prepareReveals);
        });
      }
      await page.evaluate(() => {
        globalThis.fitCapturedImage = ${fitCapturedImage.toString()};
        globalThis.splitCssLayers = ${splitCssLayers.toString()};
        globalThis.mergePaintedText = ${mergePaintedText.toString()};
        globalThis.readPaintedTextLines = ${readPaintedTextLines.toString()};
        globalThis.applyPaintedTextCase = ${applyPaintedTextCase.toString()};
        globalThis.inferContainerStackLayout = ${inferContainerStackLayout.toString()};
      });
      geometry[device] = await page.evaluate(measure, context.measurementVersion);
      images[device] = await page.screenshot({ type: "jpeg", encoding: "base64", quality: 65, fullPage: true });
      if (!context.screenshotsOnly) {
        if (context.chromeOpts) {
          await page.evaluate((opts) => { globalThis.__readdyChromeOpts = opts; }, context.chromeOpts);
        }
        await page.evaluate(async function prepareImportWidgets() {
          const discardOverlays = ${discardProbeOverlays.toString()};
          const prepareNavigation = ${prepareNavigationForImport.toString()};
          const extractWidgets = ${extractInteractiveWidgets.toString()};
          await discardOverlays(async () => {
            await prepareNavigation();
            await extractWidgets();
          });
        });
        const result = await page.evaluate(capture, unwrappedIds);
        if (!result.scenes.length) throw new Error("No visible sections");
        const mirroredScenes = await page.evaluate(async function mirrorCapturedWebp(scenes) {
          const visitRefs = ${visitRenderedImageRefs.toString()};
          const mirror = ${captureSourceWebpAssets.toString()};
          await mirror(scenes, visitRefs);
          return scenes;
        }, result.scenes);
        if (unwrappedIds === null && Array.isArray(result.unwrapped)) unwrappedIds = result.unwrapped;
        scenes[device] = mirroredScenes || result.scenes;
        result.limitations.forEach(item => limitations.add(item));
      }
    }
    return { url: page.url(), images, scenes, geometry, limitations: [...limitations] };
  };`;
  const body = JSON.stringify({
    code,
    context: {
      url: url.href,
      widths: { desktop: desktopWidth, ...VIEWPORTS },
      screenshotsOnly,
      measurementVersion: LAYOUT_MEASUREMENT_VERSION,
      ...(chromeOpts ? { chromeOpts } : {}),
    },
  });
  let res: Response | null = null;
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await request(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(70000),
      });
      if (res.ok) {
        lastError = null;
        break;
      }
      const rawDetail = await res.text().catch(() => "");
      const cleanDetail = formatBrowserlessError(rawDetail);
      lastError = new Error(`無法擷取來源畫面（${cleanDetail || `HTTP ${res.status}`}）`);
      if (attempt === 0 && isRetryableCaptureError(res.status, cleanDetail || rawDetail)) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        continue;
      }
      throw lastError;
    } catch (err) {
      if (err === lastError) throw err;
      const msg: string = err instanceof Error ? err.message : String(err);
      lastError = new Error(`無法擷取來源畫面（${formatBrowserlessError(msg) || msg}）`);
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        continue;
      }
      throw lastError;
    }
  }
  if (!res || !res.ok) {
    throw lastError ?? new Error("無法擷取來源畫面");
  }
  const result = await res.json() as RenderedPage;
  if (!result || !Array.isArray(result.limitations) || !CAPTURE_DEVICES.every((key) => {
    return (screenshotsOnly || (Array.isArray(result.scenes?.[key]) && result.scenes[key].length > 0)) &&
      typeof result.images?.[key] === "string" && !!result.images[key] &&
      result.geometry?.[key]?.version === LAYOUT_MEASUREMENT_VERSION &&
      Array.isArray(result.geometry[key].regions) && result.geometry[key].regions.length > 0;
  })) throw new Error("來源畫面擷取結果不完整");
  if (!screenshotsOnly) {
    mergeNavbarAcrossViewports(result.scenes);
    mergeFooterAcrossViewports(result.scenes);
  }
  return { ...result, url: url.href };
}

export { captureVisiblePage, discardProbeOverlays, extractInteractiveWidgets, measurePageLayout, mergeFooterAcrossViewports, mergeNavbarAcrossViewports, prepareNavigationForImport, prepareScrollReveals };
