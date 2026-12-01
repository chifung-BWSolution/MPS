export type BoxRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
};

export type FlowChildBox = BoxRect & {
  centered?: boolean;
};

export type ContainerStyleSnapshot = {
  display: string;
  flexDirection?: string;
  flexWrap?: string;
  justifyContent?: string;
  alignItems?: string;
  gridTemplateColumns?: string;
  rowGap?: string;
  columnGap?: string;
  gap?: string;
  padding?: string;
  paddingTop?: string;
  paddingRight?: string;
  paddingBottom?: string;
  paddingLeft?: string;
  borderWidth?: string;
  borderTopWidth?: string;
  borderRightWidth?: string;
  borderBottomWidth?: string;
  borderLeftWidth?: string;
};

export type InferredContainerLayout = {
  mode: "stack" | "grid";
  direction?: "horizontal" | "vertical";
  columns?: number;
  gap?: string;
  padding?: string;
  align?: "start" | "center" | "end";
  justify?: "start" | "center" | "end" | "space-between";
};

// Keep every helper self-contained inside this function so captureRenderedPage
// can serialize it via Function.prototype.toString() into Browserless page.evaluate.
export function inferContainerStackLayout(
  containerBox: BoxRect,
  css: ContainerStyleSnapshot,
  flowChildren: FlowChildBox[],
  hasMixedTextAndElements: boolean,
): InferredContainerLayout | null {
  if (hasMixedTextAndElements || flowChildren.length === 0) return null;
  const display = String(css.display || "").trim().toLowerCase();
  if (!display || display === "inline" || display === "contents" || display.startsWith("table")) return null;
  if (css.flexDirection === "row-reverse" || css.flexDirection === "column-reverse") return null;

  const px = (value?: string): number | undefined => {
    if (!value) return undefined;
    const trimmed = String(value).trim();
    if (!trimmed || trimmed === "normal" || trimmed === "none" || trimmed === "auto") return undefined;
    if (!trimmed.endsWith("px")) return undefined;
    const n = Number.parseFloat(trimmed);
    return Number.isFinite(n) ? n : undefined;
  };
  const round1 = (value: number): number => Math.round(value * 10) / 10;
  const parseQuad = (
    top?: string,
    right?: string,
    bottom?: string,
    left?: string,
    shorthand?: string,
  ): [number, number, number, number] => {
    const t = px(top);
    const r = px(right);
    const b = px(bottom);
    const l = px(left);
    if (t !== undefined || r !== undefined || b !== undefined || l !== undefined) {
      return [t ?? 0, r ?? 0, b ?? 0, l ?? 0];
    }
    const parts = String(shorthand || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return [0, 0, 0, 0];
    const nums = parts.map((part) => px(part) ?? 0);
    if (nums.length === 1) return [nums[0], nums[0], nums[0], nums[0]];
    if (nums.length === 2) return [nums[0], nums[1], nums[0], nums[1]];
    if (nums.length === 3) return [nums[0], nums[1], nums[2], nums[1]];
    return [nums[0], nums[1], nums[2], nums[3]];
  };
  const formatPadding = (t: number, r: number, b: number, l: number): string | undefined => {
    const ct = Math.max(0, t);
    const cr = Math.max(0, r);
    const cb = Math.max(0, b);
    const cl = Math.max(0, l);
    if (ct <= 0.5 && cr <= 0.5 && cb <= 0.5 && cl <= 0.5) return undefined;
    return `${round1(ct)}px ${round1(cr)}px ${round1(cb)}px ${round1(cl)}px`;
  };
  const overlaps = (a: FlowChildBox, b: FlowChildBox): boolean =>
    !(a.right <= b.left + 2 || b.right <= a.left + 2 || a.bottom <= b.top + 2 || b.bottom <= a.top + 2);

  for (let i = 0; i < flowChildren.length; i++) {
    const child = flowChildren[i];
    if (
      child.left < containerBox.left - 4 ||
      child.right > containerBox.right + 4 ||
      child.top < containerBox.top - 4
    ) {
      return null;
    }
    for (let j = i + 1; j < flowChildren.length; j++) {
      if (overlaps(child, flowChildren[j])) return null;
    }
  }

  const [padTop, padRight, padBottom, padLeft] = parseQuad(
    css.paddingTop,
    css.paddingRight,
    css.paddingBottom,
    css.paddingLeft,
    css.padding,
  );
  const [borderTop, borderRight, borderBottom, borderLeft] = parseQuad(
    css.borderTopWidth,
    css.borderRightWidth,
    css.borderBottomWidth,
    css.borderLeftWidth,
    css.borderWidth,
  );

  const isSingleRow = (): boolean => {
    for (let i = 0; i < flowChildren.length - 1; i++) {
      if (flowChildren[i + 1].left < flowChildren[i].right - 2) return false;
    }
    const minBottom = Math.min(...flowChildren.map((child) => child.bottom));
    const maxTop = Math.max(...flowChildren.map((child) => child.top));
    return minBottom >= maxTop - 2;
  };

  const measureGaps = (axis: "row" | "column"): { avg: number; spread: number } => {
    if (flowChildren.length <= 1) return { avg: 0, spread: 0 };
    const gaps: number[] = [];
    for (let i = 0; i < flowChildren.length - 1; i++) {
      const raw = axis === "row"
        ? flowChildren[i + 1].left - flowChildren[i].right
        : flowChildren[i + 1].top - flowChildren[i].bottom;
      gaps.push(Math.max(0, raw));
    }
    const sum = gaps.reduce((acc, g) => acc + g, 0);
    return {
      avg: sum / gaps.length,
      spread: Math.max(...gaps) - Math.min(...gaps),
    };
  };

  const inferRowVerticalAlign = (): "start" | "center" | "end" => {
    const cTop = containerBox.top + borderTop + padTop;
    const cBottom = containerBox.bottom - borderBottom - padBottom;
    const cHeight = cBottom - cTop;
    let sawCenter = false;
    let sawEnd = false;
    for (const child of flowChildren) {
      if (child.height >= cHeight - 8) continue;
      const topDist = child.top - cTop;
      const bottomDist = cBottom - child.bottom;
      if (Math.abs(topDist - bottomDist) <= 4) sawCenter = true;
      else if (Math.abs(bottomDist) <= 4 && Math.abs(topDist) > 4) sawEnd = true;
      else return "start";
    }
    if (sawCenter && !sawEnd) return "center";
    if (sawEnd && !sawCenter) return "end";
    return "start";
  };

  let forceVerticalBlock = false;

  if (display === "grid" || display === "inline-grid") {
    const rawTracks = String(css.gridTemplateColumns || "").trim().split(/\s+/).filter(Boolean);
    const tracks: number[] = [];
    for (const token of rawTracks) {
      const n = px(token);
      if (n === undefined || n <= 0) return null;
      tracks.push(n);
    }
    const columns = tracks.length;
    if (columns === 0 || columns > 12) return null;

    if (columns === 1) {
      forceVerticalBlock = true;
    } else {
      const maxTrack = Math.max(...tracks);
      const minTrack = Math.min(...tracks);
      if (maxTrack / minTrack > 1.15) {
        if (flowChildren.length <= columns && isSingleRow()) {
          const { avg, spread } = measureGaps("row");
          if (spread > 10) return null;
          const gap = avg >= 0.5 ? `${round1(avg)}px` : undefined;
          return {
            mode: "stack",
            direction: "horizontal",
            align: inferRowVerticalAlign(),
            justify: "start",
            gap,
            padding: formatPadding(padTop, padRight, padBottom, padLeft),
          };
        }
        return null;
      }

      if (flowChildren.some((child) => child.width > maxTrack * 1.15)) return null;

      const gapParts = String(css.gap || "").trim().split(/\s+/).filter(Boolean);
      const rGap = px(css.rowGap) ?? px(gapParts[0]) ?? 0;
      const cGap = px(css.columnGap) ?? px(gapParts[1] ?? gapParts[0]) ?? 0;
      if (flowChildren.length > columns && Math.abs(rGap - cGap) > 16) return null;
      const gapVal = cGap || rGap;
      const gap = gapVal >= 0.5 ? `${round1(gapVal)}px` : undefined;
      return {
        mode: "grid",
        columns,
        gap,
        padding: formatPadding(padTop, padRight, padBottom, padLeft),
      };
    }
  }

  if (!forceVerticalBlock && (display === "flex" || display === "inline-flex")) {
    const dir = String(css.flexDirection || "row").trim().toLowerCase();
    const isRow = dir === "row";
    const isCol = dir === "column";
    if (!isRow && !isCol) return null;

    if (isRow) {
      if (!isSingleRow()) return null;
    } else {
      for (let i = 0; i < flowChildren.length - 1; i++) {
        if (flowChildren[i + 1].top < flowChildren[i].bottom - 2) return null;
      }
    }

    const rawJustify = String(css.justifyContent || "flex-start").trim().toLowerCase();
    let justify: InferredContainerLayout["justify"] = "start";
    if (rawJustify === "space-between") justify = "space-between";
    else if (rawJustify === "center") justify = "center";
    else if (rawJustify === "flex-end" || rawJustify === "end" || rawJustify === "right") justify = "end";
    else if (rawJustify === "space-around" || rawJustify === "space-evenly") {
      if (flowChildren.length >= 2) return null;
      justify = "center";
    }

    const rawAlign = String(css.alignItems || "stretch").trim().toLowerCase();
    let align: InferredContainerLayout["align"] = rawAlign === "center"
      ? "center"
      : rawAlign === "flex-end" || rawAlign === "end" || (isRow && (rawAlign === "baseline" || rawAlign === "last baseline"))
        ? "end"
        : "start";
    if (isCol && (rawAlign === "stretch" || rawAlign === "normal" || !rawAlign) && flowChildren.every((child) => child.centered)) {
      align = "center";
    }

    let gap: string | undefined;
    if (justify !== "space-between" && flowChildren.length > 1) {
      const { avg, spread } = measureGaps(isRow ? "row" : "column");
      if (spread > 10) return null;
      if (avg >= 0.5) gap = `${round1(avg)}px`;
    }

    let effTop = padTop;
    let effBottom = padBottom;
    if (isCol && justify === "start") {
      effTop = Math.max(padTop, flowChildren[0].top - containerBox.top - borderTop);
      effBottom = Math.max(padBottom, containerBox.bottom - borderBottom - flowChildren[flowChildren.length - 1].bottom);
    }

    return {
      mode: "stack",
      direction: isRow ? "horizontal" : "vertical",
      align,
      justify,
      gap,
      padding: formatPadding(effTop, padRight, effBottom, padLeft),
    };
  }

  if (forceVerticalBlock || display === "block" || display === "flow-root" || display === "list-item") {
    let strictlyVertical = true;
    for (let i = 0; i < flowChildren.length - 1; i++) {
      if (flowChildren[i + 1].top < flowChildren[i].bottom - 2) {
        strictlyVertical = false;
        break;
      }
    }

    if (!strictlyVertical) {
      if (isSingleRow()) {
        const { avg, spread } = measureGaps("row");
        if (spread > 10) return null;
        return {
          mode: "stack",
          direction: "horizontal",
          align: inferRowVerticalAlign(),
          justify: "start",
          gap: avg >= 0.5 ? `${round1(avg)}px` : undefined,
          padding: formatPadding(padTop, padRight, padBottom, padLeft),
        };
      }
      return null;
    }

    const contentLeft = containerBox.left + borderLeft + padLeft;
    const contentRight = containerBox.right - borderRight - padRight;
    const contentWidth = contentRight - contentLeft;
    let agreedAlign: "start" | "center" | "end" | null = null;
    for (const child of flowChildren) {
      if (child.width >= contentWidth - 8) {
        if (child.centered) {
          if (agreedAlign && agreedAlign !== "center") return null;
          agreedAlign = "center";
        }
        continue;
      }
      const leftDist = child.left - contentLeft;
      const rightDist = contentRight - child.right;
      let childAlign: "start" | "center" | "end";
      if (Math.abs(leftDist) <= 4) childAlign = "start";
      else if (Math.abs(leftDist - rightDist) <= 4) childAlign = "center";
      else if (Math.abs(rightDist) <= 4) childAlign = "end";
      else return null;
      if (agreedAlign && agreedAlign !== childAlign) return null;
      agreedAlign = childAlign;
    }

    const { avg, spread } = measureGaps("column");
    if (flowChildren.length >= 3 && spread > 12) return null;
    const gap = avg >= 0.5 ? `${round1(avg)}px` : undefined;

    const effTop = Math.max(padTop, flowChildren[0].top - containerBox.top - borderTop);
    const effBottom = Math.max(padBottom, containerBox.bottom - borderBottom - flowChildren[flowChildren.length - 1].bottom);

    return {
      mode: "stack",
      direction: "vertical",
      align: agreedAlign || "start",
      justify: "start",
      gap,
      padding: formatPadding(effTop, padRight, effBottom, padLeft),
    };
  }

  return null;
}
