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

import { readImageSize } from "./imageBytes.ts";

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
  /**
   * 改圖時保留輸入圖比例：只送圖片、不送 imageConfig，
   * 否則模型會按指定比例重新構圖，把原圖裁掉一角。
   */
  preserveAspect?: boolean;
}

const DEFAULT_MODELS = [
  "gemini-3.1-flash-image",
  "gemini-3-pro-image",
  "gemini-2.5-flash-image",
];

/** 丟給模型的輸入圖（改圖／風格參考／遮罩合成都用這個）。 */
export interface GeminiImageInput {
  bytes: Uint8Array;
  mimeType: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(offset, offset + chunk)) as unknown as number[],
    );
  }
  return btoa(binary);
}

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
  images: GeminiImageInput[] = [],
  preserveAspect = false,
): Promise<GeminiImageBytes> {
  const requestParts: Array<Record<string, unknown>> = images.map((image) => ({
    inlineData: { mimeType: image.mimeType, data: toBase64(image.bytes) },
  }));
  requestParts.push({ text: prompt });

  const response = await fetch(
    `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey(),
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: requestParts }],
        generationConfig: {
          responseModalities: ["IMAGE"],
          ...(preserveAspect ? {} : { imageConfig: { aspectRatio } }),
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
  const parsed = readImageSize(bytes);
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
  return runGeminiImage(prompt, [], options);
}

/**
 * 以現有圖片為輸入做改圖（去背、局部重繪、打光、風格、人像、擴圖）。
 * 模型鏈與金鑰跟生成共用，只是 parts 多了 inlineData 圖片。
 */
export async function editGeminiImage(
  prompt: string,
  images: GeminiImageInput[],
  options: GeminiImageOptions = {},
): Promise<GeminiImageBytes> {
  if (!images.length) throw new Error("改圖最少要有一張輸入圖片");
  return runGeminiImage(prompt, images, options);
}

async function runGeminiImage(
  prompt: string,
  images: GeminiImageInput[],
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
        return await requestGeminiImage(
          model,
          prompt,
          aspectRatio,
          timeoutMs,
          controller.signal,
          images,
          options.preserveAspect === true,
        );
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
