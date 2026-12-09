import { PAGE, paginate } from '@/lib/webQuotePdfLayout';
import { canvasToBmpBlob } from '@/lib/canvasBmp';

async function loadCapture() {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ]);
  return { html2canvas, jsPDF };
}

/**
 * BWT 開發報價 PDF（與原版一致）
 *
 * 每頁：頁首 logo 列 → 分隔線 → 內文 slice → 頁尾「BW Solution Limited | Quotation No.」＋頁碼。
 */
export async function exportWebQuotePdf(
  el: HTMLElement,
  filename: string,
  footer = 'BW Solution Limited',
): Promise<void> {
  const added = !el.classList.contains('quote-pdf-mode');
  el.classList.add('quote-pdf-mode');
  try {
    // PDF 不含未填提示；先隱藏再量度分頁，避免提示佔位造成斷頁
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const blob = await exportWebQuotePdfClean(el, footer);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  } finally {
    if (added) el.classList.remove('quote-pdf-mode');
  }
}

async function exportWebQuotePdfClean(el: HTMLElement, footer: string): Promise<Blob> {
  const layout = paginate(el);
  const scale = 2;
  const { html2canvas, jsPDF } = await loadCapture();
  const source = await html2canvas(el, {
    scale,
    useCORS: true,
    backgroundColor: '#ffffff',
  });

  const pdf = new jsPDF('p', 'mm', 'a4');
  const pageCount = layout.breaks.length - 1;

  for (let index = 0; index < pageCount; index += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE.W * scale;
    canvas.height = PAGE.H * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器不支援 PDF 生成');

    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 頁首（與第一頁相同的 logo 列）
    ctx.drawImage(
      source,
      0,
      layout.hTop * scale,
      canvas.width,
      layout.hH * scale,
      0,
      PAGE.TOP * scale,
      canvas.width,
      layout.hH * scale,
    );
    // 頁首分隔線
    ctx.fillStyle = '#d6d3d1';
    ctx.fillRect(
      56 * scale,
      (PAGE.TOP + layout.hH + PAGE.GAP / 2) * scale,
      (PAGE.W - 112) * scale,
      scale,
    );

    // 內文 slice
    const start = layout.breaks[index];
    const height = layout.breaks[index + 1] - start;
    ctx.drawImage(
      source,
      0,
      (layout.bTop + start) * scale,
      canvas.width,
      height * scale,
      0,
      layout.bodyTop * scale,
      canvas.width,
      height * scale,
    );

    // 頁尾
    const footerY = PAGE.H - PAGE.BOTTOM + 22;
    ctx.fillStyle = '#d6d3d1';
    ctx.fillRect(56 * scale, footerY * scale, (PAGE.W - 112) * scale, scale);
    ctx.fillStyle = '#78716c';
    ctx.font = `${10 * scale}px Arial, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(footer, 56 * scale, (footerY + 18) * scale);
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${index + 1} / ${pageCount}`, (PAGE.W - 56) * scale, (footerY + 18) * scale);

    if (index > 0) pdf.addPage();
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, 210, 297);
  }

  return pdf.output('blob');
}

export async function webQuotePdfBlob(el: HTMLElement, footer = 'BW Solution Limited'): Promise<Blob> {
  const added = !el.classList.contains('quote-pdf-mode');
  el.classList.add('quote-pdf-mode');
  try {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    return await exportWebQuotePdfClean(el, footer);
  } finally {
    if (added) el.classList.remove('quote-pdf-mode');
  }
}

/** 匯出整份報價預覽為 PNG／JPG（隱藏未填提示） */
export async function exportWebQuoteImage(
  el: HTMLElement,
  filename: string,
  format: 'png' | 'jpg' | 'bmp',
): Promise<void> {
  await waitForWebQuoteImages(el);
  const added = !el.classList.contains('quote-pdf-mode');
  el.classList.add('quote-pdf-mode');
  try {
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const { html2canvas } = await loadCapture();
    const canvas = await html2canvas(el, {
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
    if (added) el.classList.remove('quote-pdf-mode');
  }
}

/** 等圖片完成載入（logo／印章）；個別圖片卡住時最多等 timeoutMs */
export async function waitForWebQuoteImages(root: HTMLElement, timeoutMs = 8_000): Promise<void> {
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
  const timer = new Promise<void>((resolve) => {
    window.setTimeout(resolve, Math.max(0, timeoutMs));
  });
  await Promise.race([allLoaded, timer]);
}
