/**
 * Gemini 生圖（社媒配圖 primary）。
 *
 * 使用社媒專用 key（GEMINI_SOCIAL_API_KEY），不影響其他功能的 GEMINI_API_KEY。
 * 也可用 GEMINI_IMAGE_API_KEY 單獨指定圖片 key。
 *
 * 預設模型順序：gemini-3.1-flash-image → gemini-3-pro-image → gemini-2.5-flash-image；
 * 可用 GEMINI_IMAGE_MODEL 指定第一個。支援 16:9／3:2 等 imageConfig.aspectRatio。
 */

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiImageBytes {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  /** 寫入 content_assets.license_info */
  provider: string;
}

export interface GeminiImageOptions {
  aspectRatio?: string;
  timeoutMs?: number;
}

const DEFAULT_MODELS = [
  "gemini-3.1-flash-image",
  "gemini-3-pro-image",
  "gemini-2.5-flash-image",
];

function apiKey(): string {
  return (
    (Deno.env.get("GEMINI_IMAGE_API_KEY") || "").trim()
    || (Deno.env.get("GEMINI_SOCIAL_API_KEY") || "").trim()
    || (Deno.env.get("GEMINI_API_KEY") || "").trim()
  );
}

export function geminiImageConfigured(): boolean {
  return Boolean(apiKey());
}

export function geminiImageModels(): string[] {
  const override = (Deno.env.get("GEMINI_IMAGE_MODEL") || "").trim();
  return [...new Set([override, ...DEFAULT_MODELS].filter(Boolean))];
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

function expectedSize(aspectRatio: string): { width: number; height: number } {
  const [wRaw, hRaw] = (aspectRatio || "1:1").split(":").map(Number);
  const w = Number.isFinite(wRaw) && wRaw > 0 ? wRaw : 1;
  const h = Number.isFinite(hRaw) && hRaw > 0 ? hRaw : 1;
  if (w >= h) return { width: 1024, height: Math.max(1, Math.round((1024 * h) / w)) };
  return { width: Math.max(1, Math.round((1024 * w) / h)), height: 1024 };
}

async function requestGeminiImage(
  model: string,
  prompt: string,
  aspectRatio: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<GeminiImageBytes> {
  const response = await fetch(
    `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey(),
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ["IMAGE"],
          imageConfig: { aspectRatio },
        },
      }),
      signal,
    },
  );
  const payload = await response.json().catch(() => ({})) as {
    error?: { message?: string };
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
    }>;
  };
  if (!response.ok) {
    throw new Error(
      payload.error?.message || `Gemini 生圖失敗（HTTP ${response.status}）`,
    );
  }
  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  const inline = parts.find((part) => part.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new Error("Gemini 模型沒有回傳圖片");

  const binary = atob(inline.data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const mimeType = inline.mimeType || "image/png";
  const parsed = mimeType.includes("jpeg") ? readJpegSize(bytes) : readPngSize(bytes);
  const fallback = expectedSize(aspectRatio);
  return {
    bytes,
    mimeType,
    width: parsed?.width || fallback.width,
    height: parsed?.height || fallback.height,
    provider: `Gemini ${model}`,
  };
}

export async function generateGeminiImage(
  prompt: string,
  options: GeminiImageOptions = {},
): Promise<GeminiImageBytes> {
  if (!apiKey()) throw new Error("缺少社媒 Gemini API key（GEMINI_SOCIAL_API_KEY）");
  const aspectRatio = options.aspectRatio || "1:1";
  const timeoutMs = options.timeoutMs ?? 35_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const models = geminiImageModels();
  let lastError: Error | null = null;

  try {
    for (const model of models) {
      try {
        return await requestGeminiImage(model, prompt, aspectRatio, timeoutMs, controller.signal);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        // 模型不存在／不支援時試下一個；其餘錯誤（429／403／安全）直接往外拋，
        // 由 generateSlotImage 決定要不要 fallback Grok／RunningHub。
        if (!/not found|not supported|unsupported|404|does not exist/i.test(lastError.message)) {
          throw lastError;
        }
      }
    }
    throw lastError ?? new Error("Gemini 生圖失敗");
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Gemini 生圖逾時");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export { expectedSize };
