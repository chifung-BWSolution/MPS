const MAX_BYTES = 500 * 1024;
const MAX_EDGE = 2400;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('圖片讀取失敗'));
    img.src = URL.createObjectURL(file);
  });
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('圖片壓縮失敗'))),
      'image/jpeg',
      quality,
    );
  });
}

/**
 * 上傳前壓縮：最長邊 ≤2400px、輸出 ≤500KB（與原版相同）。
 * 小於 500KB 的檔案原樣回傳。
 */
export async function compressImage(file: File): Promise<File> {
  if (file.size <= MAX_BYTES) return file;

  const img = await loadImage(file);
  let scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
  let quality = 0.85;
  let blob: Blob | null = null;

  try {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('瀏覽器不支援圖片壓縮');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      blob = await toBlob(canvas, quality);
      if (blob.size <= MAX_BYTES) break;
      if (quality > 0.55) quality -= 0.1;
      else scale *= 0.8;
    }
  } finally {
    URL.revokeObjectURL(img.src);
  }

  if (!blob) throw new Error('圖片壓縮失敗');
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', {
    type: 'image/jpeg',
  });
}

/** 讀取圖片實際尺寸（上傳時寫入 DB，方便圖庫排版） */
export function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = URL.createObjectURL(file);
  });
}
