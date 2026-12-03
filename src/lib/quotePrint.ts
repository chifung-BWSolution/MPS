/**
 * 打印報價：把預覽 DOM 複製到一個乾淨的新視窗，
 * 保留網站樣式與圖片，並用 quote-pdf-mode 隱藏未填提示。
 */
export function printQuoteElement(root: HTMLElement): void {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.classList.add('quote-pdf-mode');
  clone.style.boxShadow = 'none';

  const styles = Array.from(
    document.querySelectorAll('link[rel="stylesheet"], style'),
  )
    .map((node) => node.outerHTML)
    .join('\n');

  const win = window.open('', '_blank', 'width=900,height=1200');
  if (!win) {
    throw new Error('瀏覽器阻止了打印視窗，請允許彈出視窗後再試');
  }
  win.opener = null;

  const baseHref = new URL(import.meta.env.BASE_URL || '/', window.location.origin).href;
  win.document.open();
  win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <base href="${baseHref}" />
    ${styles}
    <style>
      @page { size: A4; margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      .quote-missing-tape { background-image: none !important; border: none !important; padding: 0 !important; }
      .quote-missing-pattern { display: none !important; }
      .quote-missing-label { background: transparent !important; border: none !important; padding: 0 !important; }
      [data-missing-tape="empty"] { display: none !important; }
      [data-missing-row="true"] { display: none !important; }
    </style>
  </head>
  <body>${clone.outerHTML}</body>
</html>`);
  win.document.close();

  const images = Array.from(win.document.images);
  const imagesReady = Promise.all(
    images.map((image) =>
      image.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            image.addEventListener('load', () => resolve(), { once: true });
            image.addEventListener('error', () => resolve(), { once: true });
          }),
    ),
  );
  const links = Array.from(win.document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
  const stylesReady = Promise.all(
    links.map((link) =>
      link.sheet
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            link.addEventListener('load', () => resolve(), { once: true });
            link.addEventListener('error', () => resolve(), { once: true });
          }),
    ),
  );
  const timeout = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 5_000);
  });

  void Promise.race([Promise.all([imagesReady, stylesReady]), timeout]).then(() => {
    window.setTimeout(() => {
      win.focus();
      win.print();
    }, 200);
  });
  win.onafterprint = () => win.close();
}
