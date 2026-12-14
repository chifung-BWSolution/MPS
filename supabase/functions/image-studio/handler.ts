/**
 * 工具中心 · AI 圖片精修台 Edge Function 的請求編排。
 *
 * 這個檔不 import Deno 遠端模組，Node 契約測試可以直接載入。
 * 登入由 index.ts 呼叫 requireActor() 後交給 decideAccess。
 *
 * 模型鏈固定 Magnific → Gemini → Grok：
 *   - 預設先打 Magnific；使用者也可以在介面上指定先打哪一家。
 *   - 只有「這家不能付／不能用」（欠費、金鑰、頻率、模型沒開）才往下換，
 *     逾時、5xx、參數錯誤照實回報，不把別家的結果假裝成這家做的。
 *   - 沒有對應端點的家不進鏈（例如 Magnific 接不了只翻轉不擴圖的構圖）。
 */

import {
  buildImageStudioInstruction,
  buildProviderChain,
  isFallbackWorthy,
  isImageStudioMode,
  normalizeParams,
  resolveAspectRatio,
  type ImageProvider,
  type ImageProviderPreference,
  type ImageStudioMode,
  type StudioRatio,
} from "../../../src/lib/imageStudio.ts";

export const IMAGE_STUDIO_FEATURE = "image-studio";
/** 單張輸入圖上限（解碼後位元組）。 */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 90_000;
const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"];

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export interface AccessActor {
  kind: "user" | "service";
  authUserId: string | null;
}

export interface AccessDecision {
  ok: true;
}

export interface AccessRejection {
  ok: false;
  status: number;
  code: string;
  error: string;
}

export function decideAccess(input: {
  token: string;
  anonKey: string;
  actor: AccessActor | null;
  actorRejected: boolean;
}): AccessDecision | AccessRejection {
  if (!input.token) return { ok: false, status: 401, code: "invalid_session", error: "需要登入" };
  if (input.anonKey && input.token === input.anonKey) {
    return { ok: false, status: 401, code: "invalid_session", error: "需要登入，不接受 anon key" };
  }
  if (input.actorRejected || !input.actor) {
    return { ok: false, status: 401, code: "invalid_session", error: "登入已失效" };
  }
  if (input.actor.kind === "user" && !input.actor.authUserId) {
    return { ok: false, status: 401, code: "invalid_session", error: "需要登入" };
  }
  return { ok: true };
}

export interface StudioInputImage {
  base64: string;
  mimeType: string;
}

export interface StudioRequest {
  mode: ImageStudioMode;
  prompt: string;
  ratio: StudioRatio;
  preference: ImageProviderPreference;
  params: ReturnType<typeof normalizeParams>;
  main: StudioInputImage;
  overlay: StudioInputImage | null;
  /** 純黑白遮罩（Magnific 的 inpainting 要的是遮罩本身）。 */
  mask: StudioInputImage | null;
  reference: StudioInputImage | null;
}

export interface ProviderImageBytes {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  provider: string;
}

export interface ProviderRunInput {
  provider: ImageProvider;
  mode: ImageStudioMode;
  instruction: string;
  params: ReturnType<typeof normalizeParams>;
  aspectRatio: string;
  preserveAspect: boolean;
  main: { bytes: Uint8Array; mimeType: string; base64: string };
  overlay: { bytes: Uint8Array; mimeType: string; base64: string } | null;
  mask: { bytes: Uint8Array; mimeType: string; base64: string } | null;
  reference: { bytes: Uint8Array; mimeType: string; base64: string } | null;
  /** 只吃網址的供應商（Grok）用這個；其他家直接吃 base64。 */
  imageUrl: string | null;
  timeoutMs: number;
}

export interface ProviderAttempt {
  provider: ImageProvider;
  ok: boolean;
  code?: string;
  message?: string;
  elapsedMs: number;
}

export interface ImageStudioDeps {
  authorize: (request: Request) => Promise<AccessDecision | AccessRejection>;
  /** 這台伺服器目前有哪幾家的金鑰。 */
  configured: () => Partial<Record<ImageProvider, boolean>>;
  run: (input: ProviderRunInput) => Promise<ProviderImageBytes>;
  /** 需要公開網址的供應商，把 base64 上傳後換一條有時效的連結。 */
  signImage?: (base64: string, mimeType: string) => Promise<string>;
}

export interface RequestParseOk {
  ok: true;
  value: StudioRequest;
}

export interface RequestParseFail {
  ok: false;
  code: string;
  message: string;
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function decodeBase64(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    if (binary.length > MAX_IMAGE_BYTES) return null;
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function readImage(raw: unknown): StudioInputImage | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as { base64?: unknown; mimeType?: unknown };
  if (typeof candidate.base64 !== "string" || !candidate.base64) return null;
  const mimeType = typeof candidate.mimeType === "string" ? candidate.mimeType.toLowerCase() : "";
  if (!ALLOWED_MIME.includes(mimeType)) return null;
  return { base64: candidate.base64, mimeType };
}

/** 客戶端送進來的東西一律當作不可信，這裡洗一次。 */
export function parseImageStudioRequest(raw: unknown): RequestParseOk | RequestParseFail {
  if (!raw || typeof raw !== "object") {
    return { ok: false, code: "invalid_input", message: "缺少請求內容" };
  }
  const body = raw as Record<string, unknown>;
  if (!isImageStudioMode(body.mode)) {
    return { ok: false, code: "invalid_input", message: "不支援的精修模式" };
  }
  const main = readImage(body.main);
  if (!main) {
    return { ok: false, code: "invalid_input", message: "缺少圖片或格式不支援（PNG / JPG / WebP）" };
  }
  const overlay = readImage(body.overlay);
  const mask = readImage(body.mask);
  const reference = readImage(body.reference);
  if (body.overlay && !overlay) {
    return { ok: false, code: "invalid_input", message: "塗抹遮罩圖格式不正確" };
  }
  if (body.mask && !mask) {
    return { ok: false, code: "invalid_input", message: "遮罩圖格式不正確" };
  }
  if (body.reference && !reference) {
    return { ok: false, code: "invalid_input", message: "參考圖格式不正確" };
  }

  const params = normalizeParams(body.params);
  const ratioRaw = typeof body.ratio === "string" ? (body.ratio as StudioRatio) : params.ratio;
  const ratio: StudioRatio = ["auto", "3:2", "16:9", "2:3", "1:1", "9:16"].includes(ratioRaw)
    ? ratioRaw
    : "auto";

  return {
    ok: true,
    value: {
      mode: body.mode,
      prompt: typeof body.prompt === "string" ? body.prompt.slice(0, 2000) : "",
      ratio,
      preference: params.provider,
      params: { ...params, ratio },
      main,
      overlay,
      mask,
      reference,
    },
  };
}

export interface PreparedCall {
  instruction: string;
  aspectRatio: string;
  preserveAspect: boolean;
}

/** 把驗證過的請求翻成一次呼叫需要的指令與比例。 */
export function prepareCall(
  request: StudioRequest,
  mainMeta: { width: number; height: number },
): PreparedCall | { error: string } {
  const mainBytes = decodeBase64(request.main.base64);
  if (!mainBytes) return { error: "圖片太大或編碼不正確（單張上限 8MB）" };
  if (request.overlay && !decodeBase64(request.overlay.base64)) return { error: "塗抹遮罩圖太大" };
  if (request.mask && !decodeBase64(request.mask.base64)) return { error: "遮罩圖太大" };
  if (request.reference && !decodeBase64(request.reference.base64)) return { error: "參考圖太大或編碼不正確" };

  return {
    instruction: buildImageStudioInstruction({
      mode: request.mode,
      prompt: request.prompt,
      params: request.params,
      hasReference: Boolean(request.reference),
      hasMaskOverlay: Boolean(request.overlay && request.mode === "edit"),
    }),
    aspectRatio: resolveAspectRatio(request.ratio, mainMeta.width, mainMeta.height),
    preserveAspect: request.ratio === "auto",
  };
}

function errorCodeOf(error: unknown): string {
  const candidate = error as { code?: unknown };
  return typeof candidate?.code === "string" ? candidate.code : "upstream_error";
}

const STATUS_BY_CODE: Record<string, number> = {
  insufficient_credits: 402,
  auth_invalid: 401,
  rate_limited: 429,
  not_configured: 503,
  model_unavailable: 503,
  blocked: 422,
  timeout: 504,
  invalid_input: 400,
};

export async function handleImageStudioRequest(
  req: Request,
  deps: ImageStudioDeps,
): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method === "GET") {
    return jsonResponse(200, {
      ok: true,
      feature: IMAGE_STUDIO_FEATURE,
      configured: deps.configured(),
      chain: ["magnific", "gemini", "grok"],
    });
  }

  if (req.method !== "POST") {
    return jsonResponse(405, { ok: false, code: "method_not_allowed", error: "只接受 POST" });
  }

  const access = await deps.authorize(req);
  if (!access.ok) {
    return jsonResponse(access.status, { ok: false, code: access.code, error: access.error });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonResponse(400, { ok: false, code: "invalid_input", error: "請求不是合法 JSON" });
  }

  const parsed = parseImageStudioRequest(raw);
  if (!parsed.ok) {
    return jsonResponse(400, { ok: false, code: parsed.code, error: parsed.message });
  }

  const body = raw as { mainMeta?: { width?: unknown; height?: unknown } };
  const mainMeta = {
    width: Number(body.mainMeta?.width) || 0,
    height: Number(body.mainMeta?.height) || 0,
  };
  const prepared = prepareCall(parsed.value, mainMeta);
  if ("error" in prepared) {
    return jsonResponse(400, { ok: false, code: "invalid_input", error: prepared.error });
  }

  const configured = deps.configured();
  const chain = buildProviderChain({
    mode: parsed.value.mode,
    params: parsed.value.params,
    preference: parsed.value.preference,
    configured,
    hasReference: Boolean(parsed.value.reference),
  });

  if (chain.length === 0) {
    return jsonResponse(503, {
      ok: false,
      code: "not_configured",
      error: "這個模式目前沒有可用的模型供應商，請先補金鑰（MAGNIFIC_API_KEY／GEMINI_API_KEY／XAI_API_KEY）",
      configured,
    });
  }

  const mainBytes = decodeBase64(parsed.value.main.base64);
  const overlayBytes = parsed.value.overlay ? decodeBase64(parsed.value.overlay.base64) : null;
  const maskBytes = parsed.value.mask ? decodeBase64(parsed.value.mask.base64) : null;
  const referenceBytes = parsed.value.reference ? decodeBase64(parsed.value.reference.base64) : null;
  if (!mainBytes) {
    return jsonResponse(400, { ok: false, code: "invalid_input", error: "圖片解碼失敗" });
  }

  const startedAt = Date.now();
  const attempts: ProviderAttempt[] = [];

  for (const provider of chain) {
    const attemptStart = Date.now();
    try {
      let imageUrl: string | null = null;
      if (provider === "grok") {
        if (!deps.signImage) {
          attempts.push({ provider, ok: false, code: "not_configured", message: "沒有素材連結服務", elapsedMs: 0 });
          continue;
        }
        // Grok 只吃一張圖：局部精修時送「塗抹合成圖」，模型才看得到要改哪一塊。
        const source = parsed.value.mode === "edit" && parsed.value.overlay
          ? parsed.value.overlay
          : parsed.value.main;
        imageUrl = await deps.signImage(source.base64, source.mimeType);
      }

      const result = await deps.run({
        provider,
        mode: parsed.value.mode,
        instruction: prepared.instruction,
        params: parsed.value.params,
        aspectRatio: prepared.aspectRatio,
        preserveAspect: prepared.preserveAspect,
        main: { bytes: mainBytes, mimeType: parsed.value.main.mimeType, base64: parsed.value.main.base64 },
        overlay: overlayBytes && parsed.value.overlay
          ? { bytes: overlayBytes, mimeType: parsed.value.overlay.mimeType, base64: parsed.value.overlay.base64 }
          : null,
        mask: maskBytes && parsed.value.mask
          ? { bytes: maskBytes, mimeType: parsed.value.mask.mimeType, base64: parsed.value.mask.base64 }
          : null,
        reference: referenceBytes && parsed.value.reference
          ? { bytes: referenceBytes, mimeType: parsed.value.reference.mimeType, base64: parsed.value.reference.base64 }
          : null,
        imageUrl,
        timeoutMs: DEFAULT_TIMEOUT_MS,
      });

      attempts.push({ provider, ok: true, elapsedMs: Date.now() - attemptStart });
      let binary = "";
      const chunk = 0x8000;
      for (let offset = 0; offset < result.bytes.length; offset += chunk) {
        binary += String.fromCharCode.apply(
          null,
          Array.from(result.bytes.subarray(offset, offset + chunk)) as unknown as number[],
        );
      }
      return jsonResponse(200, {
        ok: true,
        mode: parsed.value.mode,
        image: {
          base64: btoa(binary),
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
        },
        provider: result.provider,
        providerId: provider,
        attempts,
        elapsedMs: Date.now() - startedAt,
      });
    } catch (error) {
      const code = errorCodeOf(error);
      const message = error instanceof Error ? error.message : "生成失敗";
      attempts.push({ provider, ok: false, code, message, elapsedMs: Date.now() - attemptStart });
      if (isFallbackWorthy(code)) continue;
      return jsonResponse(STATUS_BY_CODE[code] ?? 502, {
        ok: false,
        code,
        error: message,
        providerId: provider,
        attempts,
      });
    }
  }

  const summary = attempts
    .map((attempt) => `${attempt.provider}: ${attempt.message || "不可用"}`)
    .join("；");
  return jsonResponse(402, {
    ok: false,
    code: "all_providers_failed",
    error: `所有模型都不可用（${summary}）`,
    attempts,
  });
}
