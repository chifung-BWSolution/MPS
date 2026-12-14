/**
 * 工具中心 · AI 圖片精修台 → Supabase Edge Function `image-studio`。
 *
 * 前端負責：把來源圖縮到 2048px 內再上傳、把塗抹遮罩合成成一張圖、
 * 把回傳的 base64 變回可顯示／可下載的 blob。
 * 生圖與改圖全部在後端走 Gemini，前端沒有、也不應該有 API key。
 */

import { supabase } from '@/lib/supabase';
import { CHROMA_KEY_HEX } from '@/lib/imageStudio';
import { isChromaKeyUsable, keyOutChroma } from '@/lib/chromaKey';
import {
  IMAGE_PROVIDERS,
  type ImageProvider,
  type ImageStudioMode,
  type ImageStudioParams,
  type StudioRatio,
} from '@/lib/imageStudio';

export type ImageStudioServiceStatus = 'ready' | 'missing' | 'unconfigured' | 'unknown';

export interface ImageStudioServiceInfo {
  status: ImageStudioServiceStatus;
  /** 伺服器上哪幾家有金鑰；沒列到的按 false 處理。 */
  configured: Partial<Record<ImageProvider, boolean>>;
}

export interface StudioImagePayload {
  base64: string;
  mimeType: string;
}

export interface ImageStudioRequest {
  mode: ImageStudioMode;
  prompt: string;
  ratio: StudioRatio;
  params: ImageStudioParams;
  main: StudioImagePayload;
  mainMeta: { width: number; height: number };
  overlay?: StudioImagePayload;
  mask?: StudioImagePayload;
  reference?: StudioImagePayload;
}

export interface ImageStudioResult {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
  provider: string;
  providerId: ImageProvider | null;
  /** 這次試過哪幾家（含被跳過的失敗原因），用來顯示「已從 Magnific 降級」。 */
  attempts: Array<{ provider: ImageProvider; ok: boolean; code?: string; message?: string; elapsedMs: number }>;
  elapsedMs: number;
}

export class ImageStudioError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ImageStudioError';
    this.code = code;
  }
}

/** 送進模型前的最長邊；再大只是浪費上傳時間，模型也不會吐更大的圖。 */
export const MAX_SOURCE_EDGE = 2048;
/** Edge 內部預算 90 秒，客戶端要等它先收尾。 */
const CLIENT_TIMEOUT_MS = 120_000;

export function isNonRetryableStudioError(code: string): boolean {
  return code === 'not_configured' || code === 'model_unavailable' || code === 'invalid_input';
}

/**
 * 把內部錯誤碼翻成使用者看得懂的句子。
 * 供應商名稱、金鑰、額度、上游原文一律留在 console，不放到畫面上。
 */
export function describeStudioError(code: string, fallbackMessage?: string): string {
  switch (code) {
    case 'not_deployed':
    case 'not_configured':
    case 'model_unavailable':
    case 'all_providers_failed':
      return '生成服務暫時不可用，請稍後再試或聯絡管理員。';
    case 'insufficient_credits':
      return '目前額度不足，請聯絡管理員。';
    case 'rate_limited':
      return '請求太頻繁，請稍後再試。';
    case 'timeout':
      return '處理逾時，請重試；圖片較大時可以降低倍率。';
    case 'blocked':
      return '這張圖被安全檢查攔下，請換一張或調整指令。';
    case 'aborted':
      return '已取消。';
    case 'invalid_input':
      return fallbackMessage || '輸入不正確，請檢查後再試。';
    case 'invalid_session':
      return '登入已失效，請重新整理後再登入。';
    default:
      return '生成失敗，請重試。';
  }
}

function functionUrl(): string {
  const base = import.meta.env.VITE_SUPABASE_URL || '';
  return `${base}/functions/v1/image-studio`;
}

export async function checkImageStudioService(): Promise<ImageStudioServiceInfo> {
  const empty: Partial<Record<ImageProvider, boolean>> = {};
  if (!import.meta.env.VITE_SUPABASE_URL) return { status: 'unknown', configured: empty };
  try {
    const response = await fetch(functionUrl(), { method: 'GET', cache: 'no-store' });
    if (response.status === 404) return { status: 'missing', configured: empty };
    if (!response.ok) return { status: 'unknown', configured: empty };
    const payload = (await response.json().catch(() => null)) as
      | { configured?: Partial<Record<ImageProvider, boolean>> }
      | null;
    const configured = payload?.configured ?? {};
    const anyConfigured = IMAGE_PROVIDERS.some((provider) => configured[provider] === true);
    return { status: anyConfigured ? 'ready' : 'unconfigured', configured };
  } catch {
    return { status: 'unknown', configured: empty };
  }
}

export function splitDataUrl(value: string): { base64: string; mimeType: string } | null {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(value || '');
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType || 'image/png' });
}

export function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new ImageStudioError('decode_failed', '圖片解碼失敗，請換一張圖'));
    image.src = url;
  });
}

/**
 * 把來源圖縮進 2048px 並轉成 data URL 的 base64。
 * 原本是 PNG / WebP 的保留 PNG（可能有透明），其餘用 JPEG 省頻寬。
 */
export async function encodeSourceImage(
  url: string,
  options: { maxEdge?: number } = {},
): Promise<{ base64: string; mimeType: string; width: number; height: number }> {
  const maxEdge = options.maxEdge ?? MAX_SOURCE_EDGE;
  const image = await loadImageElement(url);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageStudioError('canvas_unavailable', '這個瀏覽器不支援 Canvas 2D');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);

  const keepAlpha = /^data:image\/(png|webp)/.test(url);
  let dataUrl = keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
  // PNG 相片一張可以到十幾 MB，base64 再乘 4/3 就會撞到後端 8MB 上限；
  // 真的太大就退回 JPEG（透明底才需要留 PNG）。
  if (keepAlpha && dataUrl.length > 4_000_000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  }
  const parsed = splitDataUrl(dataUrl);
  if (!parsed) throw new ImageStudioError('encode_failed', '圖片編碼失敗');
  return { base64: parsed.base64, mimeType: parsed.mimeType, width, height };
}

export async function generateImageStudio(
  request: ImageStudioRequest,
  options: { signal?: AbortSignal } = {},
): Promise<ImageStudioResult> {
  const { data, error } = await supabase.functions.invoke('image-studio', {
    body: request,
    signal: options.signal,
  });

  if (error) {
    const message = error.message || '生成失敗';
    if (/404|not found/i.test(message)) {
      throw new ImageStudioError('not_deployed', '生圖服務尚未部署（image-studio）');
    }
    throw new ImageStudioError('network_error', message);
  }

  const payload = data as
    | {
      ok: true;
      image: { base64: string; mimeType: string; width: number; height: number };
      provider?: string;
      providerId?: ImageProvider;
      attempts?: ImageStudioResult['attempts'];
      elapsedMs?: number;
    }
    | { ok: false; code?: string; error?: string }
    | null;

  if (!payload || payload.ok !== true) {
    const failure = payload as { code?: string; error?: string } | null;
    throw new ImageStudioError(failure?.code || 'upstream_error', failure?.error || '生成失敗');
  }

  return {
    base64: payload.image.base64,
    mimeType: payload.image.mimeType,
    width: payload.image.width,
    height: payload.image.height,
    provider: payload.provider || 'Gemini',
    providerId: payload.providerId ?? null,
    attempts: payload.attempts ?? [],
    elapsedMs: payload.elapsedMs ?? 0,
  };
}

/** 把塗抹遮罩畫成半透明色塊，疊在原圖上一起送給模型。 */
export async function composeMaskOverlay(
  sourceUrl: string,
  maskCanvas: HTMLCanvasElement,
): Promise<StudioImagePayload> {
  const image = await loadImageElement(sourceUrl);
  const width = maskCanvas.width;
  const height = maskCanvas.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageStudioError('canvas_unavailable', '這個瀏覽器不支援 Canvas 2D');
  context.drawImage(image, 0, 0, width, height);
  context.drawImage(maskCanvas, 0, 0, width, height);
  const parsed = splitDataUrl(canvas.toDataURL('image/png'));
  if (!parsed) throw new ImageStudioError('encode_failed', '遮罩合成失敗');
  return { base64: parsed.base64, mimeType: 'image/png' };
}

/** 純黑白遮罩：Magnific 的 inpainting 只吃遮罩本身，不是合成圖。 */
export async function composeMaskOnly(maskCanvas: HTMLCanvasElement): Promise<StudioImagePayload> {
  const sourceContext = maskCanvas.getContext('2d');
  if (!sourceContext) throw new ImageStudioError('canvas_unavailable', '這個瀏覽器不支援 Canvas 2D');
  // 一定要讀遮罩自己的像素：畫到黑底之後 alpha 會變成 255，
  // 那樣子每個像素都會被當成「有塗」，整張遮罩會全白。
  const source = sourceContext.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
  const canvas = document.createElement('canvas');
  canvas.width = maskCanvas.width;
  canvas.height = maskCanvas.height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageStudioError('canvas_unavailable', '這個瀏覽器不支援 Canvas 2D');
  const frame = context.createImageData(canvas.width, canvas.height);
  const data = frame.data;
  const sourceData = source.data;
  for (let index = 0; index < data.length; index += 4) {
    const painted = sourceData[index + 3] > 24;
    const value = painted ? 255 : 0;
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
    data[index + 3] = 255;
  }
  context.putImageData(frame, 0, 0);
  const parsed = splitDataUrl(canvas.toDataURL('image/png'));
  if (!parsed) throw new ImageStudioError('encode_failed', '遮罩編碼失敗');
  return { base64: parsed.base64, mimeType: 'image/png' };
}

export { CLIENT_TIMEOUT_MS };

function canvasToBlob(canvas: HTMLCanvasElement, mimeType = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageStudioError('encode_failed', '圖片匯出失敗'))),
      mimeType,
      quality,
    );
  });
}

async function blobToCanvas(blob: Blob): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }> {
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImageElement(url);
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new ImageStudioError('canvas_unavailable', '這個瀏覽器不支援 Canvas 2D');
    context.drawImage(image, 0, 0);
    return { canvas, context };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 透明底：把 Gemini 給的綠幕圖 key 成 alpha PNG。
 * 綠幕不明顯時回傳 clean=false，讓呼叫端提示使用者改用純色底。
 */
export async function applyChromaKey(
  blob: Blob,
  tolerance = 38,
): Promise<{ blob: Blob; clean: boolean; transparentRatio: number }> {
  const { canvas, context } = await blobToCanvas(blob);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  const stats = keyOutChroma(frame.data, canvas.width, canvas.height, {
    keyHex: CHROMA_KEY_HEX,
    tolerance,
    despill: true,
  });
  context.putImageData(frame, 0, 0);
  return {
    blob: await canvasToBlob(canvas, 'image/png'),
    clean: isChromaKeyUsable(stats),
    transparentRatio: stats.transparentRatio,
  };
}

/** 超清放大：模型通常只回 ~1K，這裡補到使用者要的尺寸（分步放大保邊緣）。 */
export async function resizeToTarget(
  blob: Blob,
  target: { width: number; height: number },
): Promise<Blob> {
  const { canvas } = await blobToCanvas(blob);
  let current = canvas;
  let width = canvas.width;
  let height = canvas.height;
  let guard = 0;
  while ((width < target.width || height < target.height) && guard < 4) {
    guard += 1;
    const nextWidth = Math.min(target.width, Math.round(width * 2));
    const nextHeight = Math.min(target.height, Math.round(height * 2));
    if (nextWidth === width && nextHeight === height) break;
    const next = document.createElement('canvas');
    next.width = nextWidth;
    next.height = nextHeight;
    const context = next.getContext('2d');
    if (!context) break;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(current, 0, 0, nextWidth, nextHeight);
    current = next;
    width = nextWidth;
    height = nextHeight;
  }
  return canvasToBlob(current, 'image/png');
}

/** 歷史紀錄用的小圖，避免把整張大圖塞進記憶體。 */
export async function makeThumbnail(blob: Blob, maxEdge = 160): Promise<string> {
  const { canvas } = await blobToCanvas(blob);
  const scale = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height));
  const thumb = document.createElement('canvas');
  thumb.width = Math.max(1, Math.round(canvas.width * scale));
  thumb.height = Math.max(1, Math.round(canvas.height * scale));
  const context = thumb.getContext('2d');
  if (!context) return '';
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, thumb.width, thumb.height);
  return thumb.toDataURL('image/jpeg', 0.7);
}

/** 複製到剪貼簿；Safari 舊版沒有 ClipboardItem 時丟出可讀錯誤。 */
export async function copyBlobToClipboard(blob: Blob): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new ImageStudioError('clipboard_unsupported', '這個瀏覽器不支援複製圖片');
  }
  const type = blob.type || 'image/png';
  await navigator.clipboard.write([new ClipboardItem({ [type]: blob })]);
}
