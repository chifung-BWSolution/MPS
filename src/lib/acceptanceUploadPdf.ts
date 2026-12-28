/**
 * 驗收單上傳工具的純邏輯：檔案驗證、多圖合併 A4 PDF 的尺寸計算與 jsPDF 合成。
 * 僅在瀏覽器端使用 canvas / jsPDF；尺寸計算函數可被 Node 測試直接 import。
 */
import { QUOTATION_DOC_MAX_SIZE_BYTES, QUOTATION_DOC_MAX_SIZE_MB } from './quotationDocs.ts';

export const ACCEPTANCE_UPLOAD_MAX_IMAGES = 10;
export const ACCEPTANCE_UPLOAD_MAX_IMAGE_DIMENSION = 2400;
export const ACCEPTANCE_UPLOAD_ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp';
export const A4_MM = { width: 210, height: 297, margin: 6 } as const;

export type AcceptanceUploadFileKind = 'pdf' | 'image';

export type UploadCandidate = Pick<File, 'name' | 'type' | 'size'>;

function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec((name || '').trim());
  return match ? match[1].toLowerCase() : '';
}

/** 只接受 PDF 或 JPG／JPEG／PNG／WebP 圖片（以副檔名優先，MIME 後備）。 */
export function acceptanceUploadFileKind(file: Pick<File, 'name' | 'type'>): AcceptanceUploadFileKind | null {
  const ext = extensionOf(file.name);
  const mime = (file.type || '').toLowerCase();
  if (ext === 'pdf' || (!ext && mime === 'application/pdf')) return 'pdf';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'image';
  if (!ext && ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) return 'image';
  return null;
}

/**
 * 驗證一次要上傳的檔案：
 * - 單檔 PDF（≤ 50MB）；或 1–10 張圖片（每張 ≤ 50MB）。
 * - 不允許 PDF 與圖片混合，也不允許一次多檔 PDF。
 */
export function validateAcceptanceUploadFiles(files: readonly UploadCandidate[]): string | null {
  if (!files || files.length === 0) return '請選擇要上傳的驗收單檔案';
  const kinds = files.map((file) => acceptanceUploadFileKind(file));
  if (kinds.some((kind) => kind === null)) {
    return '只支援單一 PDF，或 JPG、PNG、WebP 圖片';
  }
  const pdfCount = kinds.filter((kind) => kind === 'pdf').length;
  const imageCount = kinds.filter((kind) => kind === 'image').length;
  if (pdfCount > 0 && (pdfCount > 1 || imageCount > 0)) {
    return 'PDF 請單獨上傳，不可與圖片或其他 PDF 混合';
  }
  if (imageCount > ACCEPTANCE_UPLOAD_MAX_IMAGES) {
    return `圖片最多 ${ACCEPTANCE_UPLOAD_MAX_IMAGES} 張`;
  }
  for (const file of files) {
    if (!(file.size > 0)) return `檔案是空的：${file.name}`;
    if (file.size > QUOTATION_DOC_MAX_SIZE_BYTES) {
      return `檔案不可超過 ${QUOTATION_DOC_MAX_SIZE_MB}MB：${file.name}`;
    }
  }
  return null;
}

/** 是否需要在瀏覽器端把圖片合併成 PDF。 */
export function needsImagePdfMerge(files: readonly UploadCandidate[]): boolean {
  return files.length > 0 && files.every((file) => acceptanceUploadFileKind(file) === 'image');
}

/** 合併後 PDF 檔名：單張沿用原檔名主體，多張加「合併 N 頁」。 */
export function mergedAcceptancePdfName(files: readonly UploadCandidate[]): string {
  const first = (files[0]?.name || '驗收單簽回件').replace(/\.[^.]+$/, '').trim() || '驗收單簽回件';
  return files.length > 1 ? `${first}-合併${files.length}頁.pdf` : `${first}.pdf`;
}

/** 限制圖片最長邊，避免 10 張手機原圖令 PDF 過大。 */
export function calculateScaledImageSize(
  width: number,
  height: number,
  maxDimension: number = ACCEPTANCE_UPLOAD_MAX_IMAGE_DIMENSION,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 1, height: 1 };
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * 計算圖片放在直向 A4 頁面內的等比置中位置（mm）：完整顯示、不變形、不裁切。
 */
export function calculateA4ImageRect(
  imageWidth: number,
  imageHeight: number,
  pageWidth: number = A4_MM.width,
  pageHeight: number = A4_MM.height,
  margin: number = A4_MM.margin,
): { x: number; y: number; width: number; height: number } {
  const safeWidth = imageWidth > 0 ? imageWidth : 1;
  const safeHeight = imageHeight > 0 ? imageHeight : 1;
  const availableWidth = Math.max(1, pageWidth - margin * 2);
  const availableHeight = Math.max(1, pageHeight - margin * 2);
  const scale = Math.min(availableWidth / safeWidth, availableHeight / safeHeight);
  const width = safeWidth * scale;
  const height = safeHeight * scale;
  return {
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  };
}

interface LoadedImage {
  image: HTMLImageElement;
  objectUrl: string;
}

async function loadImageFile(file: File): Promise<LoadedImage> {
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = 'async';
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`無法讀取圖片：${file.name}`));
      image.src = objectUrl;
    });
    if (typeof image.decode === 'function') {
      try {
        await image.decode();
      } catch {
        // 部分瀏覽器 onload 後 decode 仍可能拒絕；已載入完成即可繼續。
      }
    }
    return { image, objectUrl };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function imageToJpegDataUrl(image: HTMLImageElement, maxDimension: number): { dataUrl: string; width: number; height: number } {
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  const scaled = calculateScaledImageSize(naturalWidth, naturalHeight, maxDimension);
  const canvas = document.createElement('canvas');
  canvas.width = scaled.width;
  canvas.height = scaled.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('瀏覽器不支援圖片處理');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, scaled.width, scaled.height);
  context.drawImage(image, 0, 0, scaled.width, scaled.height);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    width: scaled.width,
    height: scaled.height,
  };
}

/**
 * 把 1–10 張實拍圖片依使用者排序，等比置中合成單一多頁直向 A4 PDF。
 * 每張圖片一頁；頁面內保留 6mm 邊距，透明 PNG 先鋪白底再轉 JPEG。
 */
export async function mergeAcceptanceImagesToPdf(files: readonly File[]): Promise<File> {
  const validation = validateAcceptanceUploadFiles(files);
  if (validation) throw new Error(validation);
  if (!files.every((file) => acceptanceUploadFileKind(file) === 'image')) {
    throw new Error('只有圖片需要合併 PDF');
  }
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  for (let index = 0; index < files.length; index += 1) {
    const loaded = await loadImageFile(files[index]);
    try {
      const converted = imageToJpegDataUrl(loaded.image, ACCEPTANCE_UPLOAD_MAX_IMAGE_DIMENSION);
      const rect = calculateA4ImageRect(converted.width, converted.height);
      if (index > 0) pdf.addPage('a4', 'portrait');
      pdf.addImage(converted.dataUrl, 'JPEG', rect.x, rect.y, rect.width, rect.height, undefined, 'FAST');
    } finally {
      URL.revokeObjectURL(loaded.objectUrl);
    }
  }
  const blob = pdf.output('blob');
  if (blob.size > QUOTATION_DOC_MAX_SIZE_BYTES) {
    throw new Error(`合併後的 PDF 超過 ${QUOTATION_DOC_MAX_SIZE_MB}MB，請減少圖片或降低解析度後重試`);
  }
  return new File([blob], mergedAcceptancePdfName(files), {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
}

/** 上傳前準備：PDF 原樣回傳；圖片（單張或多張）一律合成多頁 A4 PDF。 */
export async function prepareAcceptanceUploadFile(files: readonly File[]): Promise<File> {
  const validation = validateAcceptanceUploadFiles(files);
  if (validation) throw new Error(validation);
  if (needsImagePdfMerge(files)) return mergeAcceptanceImagesToPdf(files);
  return files[0];
}
