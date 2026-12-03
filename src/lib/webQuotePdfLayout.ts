/**
 * BWT A4 分頁引擎（與原版一致）
 *
 * A4 在 96dpi 下為 794 × 1123 CSS px。
 * 量度報價元素後，找出不會切斷 p / tr / h1 / [data-pdf-block] 的分頁點。
 */

export const PAGE = { W: 794, H: 1123, TOP: 36, GAP: 22, BOTTOM: 60 };

export interface PaginationLayout {
  hTop: number;
  hH: number;
  bTop: number;
  bodyTop: number;
  breaks: number[];
}

function requireChild(root: Element, selector: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`報價預覽缺少必要區塊：${selector}`);
  return el;
}

export function paginate(el: HTMLElement): PaginationLayout {
  const rootRect = el.getBoundingClientRect();
  const header = requireChild(el, '[data-pdf-header]');
  const body = requireChild(el, '[data-pdf-body]');

  const headerRect = header.getBoundingClientRect();
  const bodyRect = body.getBoundingClientRect();
  const hTop = headerRect.top - rootRect.top;
  const hH = headerRect.height;
  const bTop = bodyRect.top - rootRect.top;
  const bH = bodyRect.height;

  const bodyTop = PAGE.TOP + hH + PAGE.GAP;
  const avail = PAGE.H - bodyTop - PAGE.BOTTOM;
  if (!(avail > 0) || !(bH > 0)) {
    return { hTop, hH, bTop, bodyTop, breaks: [0, Math.max(1, bH)] };
  }

  const candidates = new Set<number>([bH]);
  body.querySelectorAll('p, tr, h1, [data-pdf-block]').forEach((node) => {
    candidates.add(node.getBoundingClientRect().bottom - bodyRect.top);
  });
  body.querySelectorAll('h2, [data-pdf-block]').forEach((node) => {
    candidates.add(node.getBoundingClientRect().top - bodyRect.top - 4);
  });

  const ranges = [...body.querySelectorAll('p, tr, [data-pdf-block]')].map((node) => {
    const rect = node.getBoundingClientRect();
    return [rect.top - bodyRect.top, rect.bottom - bodyRect.top] as const;
  });

  const sorted = [...candidates]
    .map(Math.ceil)
    .filter((y) => !ranges.some(([top, bottom]) => y > top + 1 && y < bottom - 1))
    .sort((a, b) => a - b);

  const breaks = [0];
  let start = 0;
  while (start < bH - 1) {
    const fit = sorted.filter((y) => y > start + 1 && y <= start + avail);
    const end = fit.length ? fit[fit.length - 1] : Math.min(start + avail, bH);
    if (!(end > start)) {
      breaks.push(bH);
      break;
    }
    breaks.push(end);
    start = end;
  }

  return { hTop, hH, bTop, bodyTop, breaks };
}
