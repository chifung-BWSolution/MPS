/**
 * Gemini 生圖。只在審核工作室手動觸發時呼叫。
 * 預設模型 gemini-2.5-flash-image，可用 GEMINI_IMAGE_MODEL 覆蓋。
 */

const ENV_API_KEY = "GEMINI_API_KEY";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export interface GeminiImageBytes {
  bytes: Uint8Array;
  mimeType: string;
}

export function geminiImageModel(): string {
  return (Deno.env.get("GEMINI_IMAGE_MODEL") || "").trim() || "gemini-2.5-flash-image";
}

export async function generateGeminiImage(prompt: string, timeoutMs = 45_000): Promise<GeminiImageBytes> {
  const apiKey = (Deno.env.get(ENV_API_KEY) || "").trim();
  if (!apiKey) throw new Error("缺少 GEMINI_API_KEY，無法生成圖片");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(
      `${ENDPOINT}/${encodeURIComponent(geminiImageModel())}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"] },
        }),
        signal: controller.signal,
      },
    );
    const payload = await response.json().catch(() => ({})) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
    };
    if (!response.ok) {
      throw new Error(payload.error?.message || `Gemini 生圖失敗（HTTP ${response.status}）`);
    }
    const parts = payload.candidates?.[0]?.content?.parts ?? [];
    const inline = parts.find((part) => part.inlineData?.data)?.inlineData;
    if (!inline?.data) throw new Error("模型沒有回傳圖片");
    const binary = atob(inline.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const mimeType = inline.mimeType || "image/png";
    return { bytes, mimeType };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("Gemini 生圖逾時");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
