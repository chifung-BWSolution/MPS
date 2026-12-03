/**
 * xAI Grok Imagine 生圖（社媒配圖 primary）。
 *
 * 文件：https://docs.x.ai/developers/model-capabilities/images/generation
 * 預設 model：grok-imagine-image-2.0（可用 XAI_IMAGE_MODEL 覆寫）
 * 認證：XAI_IMAGE_API_KEY 或 XAI_API_KEY（server-side secret）
 * 端點：XAI_IMAGE_ENDPOINT（預設 https://api.x.ai/v1/images/generations）
 *
 * 這個 provider 是逐張 API 計費，不是 consumer Grok 訂閱額度。
 */

const DEFAULT_ENDPOINT = "https://api.x.ai/v1/images/generations";
const DEFAULT_MODEL = "grok-imagine-image-2.0";

export interface XaiImageBytes {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  /** 寫入 content_assets.license_info，方便日後審計用了哪個模型 */
  provider: string;
}

export interface XaiImageOptions {
  aspectRatio?: string;
  /** 1k | 1.5k | 2k；預設 1k（文章圖片寬度約 820px，1k 已足夠） */
  resolution?: string;
  /** low | medium | auto；預設 medium */
  quality?: string;
  timeoutMs?: number;
}

function env(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name)?.trim();
    if (value) return value;
  }
  return "";
}

function apiKey(): string {
  return env("XAI_IMAGE_API_KEY", "XAI_API_KEY");
}

export function xaiImageConfigured(): boolean {
  return Boolean(apiKey());
}

function xaiImageModels(): string[] {
  const preferred = (Deno.env.get("XAI_IMAGE_MODEL") || "").trim();
  return [...new Set([preferred, DEFAULT_MODEL, "grok-imagine-image"].filter(Boolean))];
}

function xaiImageEndpoint(): string {
  return env("XAI_IMAGE_ENDPOINT") || DEFAULT_ENDPOINT;
}

function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes[0] !== 0x89) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function readJpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    const size = view.getUint16(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    offset += 2 + size;
  }
  return null;
}

/** xAI 回傳不一定帶尺寸；解析不到時用比例＋解析度推一個合理值。 */
function expectedSize(aspectRatio: string, resolution: string): { width: number; height: number } {
  const base = resolution === "2k" ? 2048 : resolution === "1.5k" ? 1536 : 1024;
  const [wRaw, hRaw] = (aspectRatio || "1:1").split(":").map(Number);
  const w = Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 1;
  const h = Number.isFinite(hRaw) && hRaw > 0 ? hRaw : 1;
  if (w >= h) return { width: base, height: Math.max(1, Math.round((base * h) / w)) };
  return { width: Math.max(1, Math.round((base * w) / h)), height: base };
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  return "png";
}

export async function generateXaiImage(
  prompt: string,
  options: XaiImageOptions = {},
): Promise<XaiImageBytes> {
  const key = apiKey();
  if (!key) throw new Error("xAI 生圖未設定（缺少 XAI_API_KEY）");

  const aspectRatio = options.aspectRatio || "1:1";
  const resolution = options.resolution || "1k";
  const quality = options.quality || "medium";
  const models = xaiImageModels();
  const deadline = Date.now() + (options.timeoutMs ?? 35_000);
  let lastError: Error | null = null;

  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining < 4_000) break;
    const controller = new AbortController();
    const perModelMs = Math.min(remaining, 20_000);
    const timer = setTimeout(() => controller.abort(), perModelMs);
    try {
      const response = await fetch(xaiImageEndpoint(), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          prompt,
          n: 1,
          aspect_ratio: aspectRatio,
          resolution,
          quality,
          response_format: "b64_json",
        }),
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({})) as {
        error?: { message?: string };
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      if (!response.ok) {
        const message =
          payload?.error?.message || `xAI 生圖失敗（HTTP ${response.status}）`;
        if (response.status === 404 || /not found|does not exist|model/i.test(message)) {
          lastError = new Error(message);
          continue;
        }
        throw new Error(message);
      }
      const item = Array.isArray(payload?.data) ? payload.data[0] : null;
      let bytes: Uint8Array | null = null;
      let mimeType = "image/png";

      if (typeof item?.b64_json === "string" && item.b64_json) {
        const binary = atob(item.b64_json);
        bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) {
          bytes[index] = binary.charCodeAt(index);
        }
      } else if (typeof item?.url === "string" && item.url) {
        const downloaded = await fetch(item.url, { signal: controller.signal });
        if (!downloaded.ok) throw new Error("xAI 圖片下載失敗");
        mimeType = downloaded.headers.get("content-type") || "image/png";
        bytes = new Uint8Array(await downloaded.arrayBuffer());
      }

      if (!bytes || bytes.byteLength === 0) throw new Error("xAI 沒有回傳圖片");

      const parsed =
        mimeType.includes("jpeg") ? readJpegSize(bytes) : readPngSize(bytes);
      const fallback = expectedSize(aspectRatio, resolution);
      return {
        bytes,
        mimeType,
        width: parsed?.width || fallback.width,
        height: parsed?.height || fallback.height,
        provider: `xAI ${model}`,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        lastError = new Error("xAI 生圖逾時");
        continue;
      }
      if (error instanceof Error && /not found|does not exist|model/i.test(error.message)) {
        lastError = error;
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error("xAI 生圖失敗");
}

export { extensionFor };
