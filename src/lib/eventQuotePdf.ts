import type { jsPDF } from 'jspdf';
import { canvasToBmpBlob } from '@/lib/canvasBmp';

type Capture = typeof import('html2canvas').default;

async function loadCapture(): Promise<{ html2canvas: Capture; jsPDF: typeof import('jspdf').jsPDF }> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ]);
  return { html2canvas, jsPDF };
}

/**
 * BWL 活動報價 PDF：A4 分頁引擎（與原版一致）
 *
 * - 依 `[data-block]` 的 bottom 找分頁點，避免把一行／一段切半
 * - 續頁重畫表頭；表格跨頁時補表頭與外框線
 * - html2canvas 固定 scale 2，座標換算以本體寬度（794px）為基準
 */

const snap = (html2canvas: Capture, el: HTMLElement): Promise<HTMLCanvasElement> =>
  html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });

export async function exportQuotePdf(root: HTMLElement, filename: string): Promise<void> {
  const pdf = await buildQuotePdf(root);
  pdf.save(filename);
}

export async function eventQuotePdfBlob(root: HTMLElement): Promise<Blob> {
  const pdf = await buildQuotePdf(root);
  return pdf.output('blob');
}

/** 匯出整份報價預覽為 PNG／JPG（隱藏未填提示） */
export async function exportQuoteImage(
  root: HTMLElement,
  filename: string,
  format: 'png' | 'jpg' | 'bmp',
): Promise<void> {
  await waitForPreviewImages(root);
  const { html2canvas } = await loadCapture();
  const added = !root.classList.contains('quote-pdf-mode');
  root.classList.add('quote-pdf-mode');
  try {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const canvas = await html2canvas(root, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff',
    });
    const blob =
      format === 'bmp'
        ? await canvasToBmpBlob(canvas)
        : await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, format === 'png' ? 'image/png' : 'image/jpeg', 0.95),
          );
    if (!blob) throw new Error('圖片生成失敗');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  } finally {
    if (added) root.classList.remove('quote-pdf-mode');
  }
}

function requireElement<T extends Element>(root: HTMLElement, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`報價預覽缺少必要區塊：${selector}`);
  return el;
}

export async function buildQuotePdf(
  root: HTMLElement,
  options: { hideMissingMarks?: boolean } = {},
): Promise<jsPDF> {
  const hideMissingMarks = options.hideMissingMarks ?? true;
  const added = hideMissingMarks && !root.classList.contains('quote-pdf-mode');
  if (added) root.classList.add('quote-pdf-mode');
  try {
    if (added) {
      // 讓 CSS 隱藏未填提示後重新排版，再量度與截圖
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    }
    return await buildQuotePdfClean(root);
  } finally {
    if (added) root.classList.remove('quote-pdf-mode');
  }
}

async function buildQuotePdfClean(root: HTMLElement): Promise<jsPDF> {
  const { html2canvas, jsPDF } = await loadCapture();
  const header = requireElement<HTMLElement>(root, '[data-pdf="header"]');
  const footer = requireElement<HTMLElement>(root, '[data-pdf="footer"]');
  const body = requireElement<HTMLElement>(root, '[data-pdf="body"]');
  if (!body.offsetWidth || !body.offsetHeight) {
    throw new Error('報價預覽尚未完成排版，請稍後再試');
  }

  const table = body.querySelector('table');
  const thead = table?.querySelector('thead');

  // 獨立表頭列：以固定欄寬快照，續頁使用
  let thc: HTMLCanvasElement | null = null;
  if (table && thead) {
    const standalone = table.cloneNode(false) as HTMLTableElement;
    standalone.style.width = `${table.offsetWidth}px`;
    standalone.style.tableLayout = 'fixed';
    const headClone = thead.cloneNode(true) as HTMLTableSectionElement;
    const originalThs = thead.querySelectorAll('th');
    headClone.querySelectorAll('th').forEach((cell, index) => {
      (cell as HTMLElement).style.width = `${originalThs[index]?.offsetWidth || 0}px`;
    });
    standalone.appendChild(headClone);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;left:-20000px;top:0;background:#fff';
    wrap.appendChild(standalone);
    body.appendChild(wrap);
    try {
      thc = await snap(html2canvas, standalone);
    } finally {
      wrap.remove();
    }
  }

  const [hc, fc, bc] = await Promise.all([
    snap(html2canvas, header),
    snap(html2canvas, footer),
    snap(html2canvas, body),
  ]);

  const pdf = new jsPDF('p', 'mm', 'a4');
  const W = 210;
  const H = 297;
  const mm = W / body.offsetWidth;
  const headerH = header.offsetHeight * mm;
  const footerH = footer.offsetHeight * mm;
  const avail = (H - headerH - footerH) / mm; // DOM px
  const ratio = bc.height / body.offsetHeight;
  if (!(avail > 0) || !(ratio > 0)) {
    throw new Error('報價內容高度異常，無法分頁');
  }

  const bRect = body.getBoundingClientRect();
  const rel = (r: DOMRect) => ({
    top: r.top - bRect.top,
    bottom: r.bottom - bRect.top,
    left: r.left - bRect.left,
    width: r.width,
  });
  const tb = table ? rel(table.getBoundingClientRect()) : null;
  const th = thead ? rel(thead.getBoundingClientRect()) : null;
  const thH = th ? th.bottom - th.top : 0;

  const bottoms = [...body.querySelectorAll<HTMLElement>('[data-block]')]
    .map((block) => rel(block.getBoundingClientRect()).bottom)
    .sort((a, b) => a - b);
  const total = Math.min(
    body.offsetHeight,
    (bottoms[bottoms.length - 1] || body.offsetHeight) + 4,
  );
  const inTable = (y: number) => Boolean(tb && th && y > th.bottom - 1 && y < tb.bottom - 1);

  let start = 0;
  let page = 0;
  pdf.setLineWidth(1 * mm);

  while (start < total - 1) {
    const repeat = page > 0 && inTable(start);
    let end = Math.min(start + avail - (repeat ? thH : 0), total);
    if (end < total) {
      const fit = bottoms.filter((b) => b > start + 20 && b <= end);
      if (fit.length) end = fit[fit.length - 1];
    }
    if (end <= start) break;

    const sliceHeight = Math.max(1, Math.floor((end - start) * ratio));
    const slice = document.createElement('canvas');
    slice.width = bc.width;
    slice.height = sliceHeight;
    slice.getContext('2d')?.drawImage(bc, 0, -Math.round(start * ratio));

    if (page > 0) pdf.addPage();
    page += 1;

    pdf.addImage(hc, 'PNG', 0, 0, W, headerH);
    let y = headerH;

    if (repeat && thc && tb) {
      // 只保留表頭快照底部 thH px，丟掉上方空白
      const k = thc.width / tb.width;
      const hp = Math.round(thH * k);
      const headerSlice = document.createElement('canvas');
      headerSlice.width = thc.width;
      headerSlice.height = hp;
      headerSlice
        .getContext('2d')
        ?.drawImage(thc, 0, hp - thc.height);
      const headerHeightMm = thH * mm;
      pdf.addImage(
        headerSlice,
        'PNG',
        tb.left * mm,
        y,
        tb.width * mm,
        headerHeightMm,
      );
      pdf.line(tb.left * mm, y, (tb.left + tb.width) * mm, y);
      y += headerHeightMm;
    }

    pdf.addImage(slice, 'JPEG', 0, y, W, (sliceHeight / ratio) * mm, undefined, 'FAST');

    if (repeat && tb) {
      const x1 = tb.left * mm;
      const x2 = (tb.left + tb.width) * mm;
      const tableEnd = y + (Math.min(end, tb.bottom) - start) * mm;
      pdf.line(x1, y, x1, tableEnd);
      pdf.line(x2, y, x2, tableEnd);
    }
    if (end < total && inTable(end) && tb) {
      const lineY = y + (sliceHeight / ratio) * mm;
      pdf.line(tb.left * mm, lineY, (tb.left + tb.width) * mm, lineY);
    }

    pdf.addImage(fc, 'PNG', 0, H - footerH, W, footerH);
    pdf.setFontSize(9);
    pdf.text(`P.${page}`, W - 16, H - footerH / 2 + 1);

    start = end;
  }

  return pdf;
}

/** 等圖片（含印章）完成載入，避免 PDF 出現空框 */
export async function waitForPreviewImages(root: HTMLElement, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const waitOnce = async () => {
    const images = [...root.querySelectorAll('img')];
    const allLoaded = Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            const done = () => {
              img.removeEventListener('load', done);
              img.removeEventListener('error', done);
              resolve();
            };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          }),
      ),
    );
    // 防止個別圖片既不 load 也不 error（例如網絡卡住）令 PDF 永遠等下去
    const timer = new Promise<void>((resolve) => {
      window.setTimeout(resolve, Math.max(0, deadline - Date.now()));
    });
    await Promise.race([allLoaded, timer]);
  };

  await waitOnce();
  // 印章是 canvas 裁切後才 setState 換成 data URL，再等一個 frame
  await new Promise((resolve) => window.setTimeout(resolve, 250));
  await waitOnce();
}
