/**
 * xAI Grok Imagine 的改圖端點（第三順位備援）。
 *
 * 文件：POST https://api.x.ai/v1/images/edits
 *   body: { model, prompt, image: { url, type: "image_url" } }
 * 它只吃圖片網址，所以呼叫端要先上傳拿到簽名連結（見 index.ts 的 signMedia）。
 * 沒有 mask 參數：局部精修要把塗抹區域合成進同一張圖再送，指令裡講清楚只改那一塊。
 */

const DEFAULT_BASE_URL = "https://api.x.ai";

import { readImageSize } from "./imageBytes.ts";
/**
 * 模型鏈。xAI 對「這個團隊沒有權限」跟「模型不存在」回同一個訊息，
 * 所以只有這兩種錯會往後試下一個；其他錯誤照實拋。
 */
const DEFAULT_MODELS = ["grok-imagine-image-2.0", "grok-imagine-image", "grok-2-image"];

export function grokImageModels(): string[] {
  const override = (Deno.env.get("XAI_IMAGE_MODEL") || "").trim();
  return [...new Set([override, ...DEFAULT_MODELS].filter(Boolean))];
}

export type GrokImageErrorCode =
  | "auth_invalid"
  | "insufficient_credits"
  | "rate_limited"
  | "not_configured"
  | "model_unavailable"
  | "blocked"
  | "timeout"
  | "upstream_error";

export class GrokImageError extends Error {
  readonly code: GrokImageErrorCode;

  constructor(code: GrokImageErrorCode, message: string) {
    super(message);
    this.name = "GrokImageError";
    this.code = code;
  }
}

export interface GrokImageResult {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  provider: string;
}

export function grokApiKey(): string {
  const env = (key: string) => (Deno.env.get(key) || "").trim();
  return env("XAI_IMAGE_API_KEY") || env("XAI_API_KEY") || env("GROK_API_KEY");
}

export function grokConfigured(): boolean {
  return Boolean(grokApiKey());
}

function classify(status: number, message: string): GrokImageError {
  const text = message || "";
  if (/does not exist|not have access|no access|not available to/i.test(text)) {
    return new GrokImageError("model_unavailable", text || "Grok 沒有這個模型的權限");
  }
  if (/credit|balance|payment|quota|insufficient/i.test(text)) {
    return new GrokImageError("insufficient_credits", text || "Grok 額度不足");
  }
  if (status === 401 || status === 403) return new GrokImageError("auth_invalid", text || "Grok 金鑰無效");
  if (status === 402) return new GrokImageError("insufficient_credits", text || "Grok 額度不足（402）");
  if (status === 429) return new GrokImageError("rate_limited", text || "Grok 頻率受限");
  if (status === 404) return new GrokImageError("model_unavailable", text || "Grok 模型不存在");
  if (status === 422) return new GrokImageError("blocked", text || "Grok 拒絕這張圖");
  return new GrokImageError("upstream_error", text || `Grok 呼叫失敗（HTTP ${status}）`);
}

export async function runGrokImageEdit(input: {
  prompt: string;
  imageUrl: string;
  timeoutMs?: number;
}): Promise<GrokImageResult> {
  const key = grokApiKey();
  if (!key) throw new GrokImageError("not_configured", "缺少 XAI_API_KEY");

  const baseUrl = (Deno.env.get("XAI_IMAGE_BASE_URL") || Deno.env.get("XAI_BASE_URL") || DEFAULT_BASE_URL).replace(/\/$/, "");
  const models = grokImageModels();
  let lastError: unknown = null;

  for (const model of models) {
    try {
      return await requestEdit(baseUrl, key, model, input);
    } catch (error) {
      lastError = error;
      const code = (error as { code?: string }).code;
      if (code === "model_unavailable") continue;
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new GrokImageError("model_unavailable", "Grok 沒有可用的圖片模型");
}

async function requestEdit(
  baseUrl: string,
  key: string,
  model: string,
  input: { prompt: string; imageUrl: string; timeoutMs?: number },
): Promise<GrokImageResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 90_000);

  try {
    const response = await fetch(`${baseUrl}/v1/images/edits`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        prompt: input.prompt,
        image: { url: input.imageUrl, type: "image_url" },
      }),
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => ({}))) as {
      data?: Array<{ url?: string; b64_json?: string; mime_type?: string }>;
      error?: { message?: string } | string;
    };
    if (!response.ok) {
      const message = typeof payload.error === "string" ? payload.error : payload.error?.message || "";
      throw classify(response.status, message);
    }

    const first = payload.data?.[0];
    if (!first) throw new GrokImageError("upstream_error", "Grok 沒有回傳圖片");

    if (first.b64_json) {
      const binary = atob(first.b64_json);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      const mimeType = first.mime_type || "image/png";
      const size = readImageSize(bytes);
      return {
        bytes,
        mimeType,
        width: size?.width || 0,
        height: size?.height || 0,
        provider: `Grok ${model}`,
      };
    }

    if (!first.url) throw new GrokImageError("upstream_error", "Grok 回傳的圖片沒有網址");
    const image = await fetch(first.url);
    if (!image.ok) throw new GrokImageError("upstream_error", `取回 Grok 結果失敗（${image.status}）`);
    const bytes = new Uint8Array(await image.arrayBuffer());
    const mimeType = image.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    const size = readImageSize(bytes);
    return { bytes, mimeType, width: size?.width || 0, height: size?.height || 0, provider: `Grok ${model}` };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new GrokImageError("timeout", "Grok 回應逾時");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
