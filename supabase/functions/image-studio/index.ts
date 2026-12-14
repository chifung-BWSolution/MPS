import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { bearerToken, requireActor, serviceClient, SUPABASE_ANON_KEY } from "../_shared/contentAuth.ts";
import { editGeminiImage, geminiImageConfigured } from "../_shared/contentGeminiImage.ts";
import { grokConfigured, runGrokImageEdit } from "../_shared/grokImage.ts";
import {
  magnificConfigured,
  magnificLightStyle,
  magnificOptimize,
  magnificScale,
  runMagnificImage,
} from "../_shared/magnificImage.ts";
import {
  decideAccess,
  handleImageStudioRequest,
  type AccessActor,
  type ProviderImageBytes,
  type ProviderRunInput,
} from "./handler.ts";

/**
 * 工具中心 · AI 圖片精修台
 *
 * verify_jwt = false，因為 SPA 的 access token 是 ES256，gateway 仍用 HS256；
 * 這裡一定呼叫 requireActor()，anon key 不能冒充登入，也不會呼叫模型。
 *
 * 模型鏈固定 Magnific → Gemini → Grok（可在介面上指定先打哪一家）：
 *   MAGNIFIC_API_KEY（或 FREEPIC_API_KEY／FREEPIK_API_KEY）
 *   GEMINI_IMAGE_API_KEY → GEMINI_SOCIAL_API_KEY → GEMINI_API_KEY
 *   XAI_IMAGE_API_KEY → XAI_API_KEY
 */
const MEDIA_BUCKET = "image-studio-source";
const MEDIA_URL_TTL_SECONDS = 6 * 60 * 60;

let bucketReady: Promise<void> | null = null;

async function ensureBucket(): Promise<void> {
  if (bucketReady) return bucketReady;
  bucketReady = (async () => {
    const admin = serviceClient();
    const { error } = await admin.storage.getBucket(MEDIA_BUCKET);
    if (!error) return;
    const created = await admin.storage.createBucket(MEDIA_BUCKET, { public: false });
    if (created.error && !/already exists/i.test(created.error.message || "")) {
      throw new Error(created.error.message);
    }
  })();
  bucketReady.catch(() => {
    bucketReady = null;
  });
  return bucketReady;
}

/** 只吃網址的供應商（Grok）用：上傳後換一條有時效的簽名連結。 */
async function signImage(base64: string, mimeType: string): Promise<string> {
  await ensureBucket();
  const admin = serviceClient();
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const extension = /jpeg/.test(mimeType) ? "jpg" : /webp/.test(mimeType) ? "webp" : "png";
  const path = `inputs/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  const { error } = await admin.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: mimeType, upsert: true });
  if (error) throw new Error(error.message);
  const { data, error: signError } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, MEDIA_URL_TTL_SECONDS);
  if (signError || !data?.signedUrl) throw new Error(signError?.message || "無法產生素材連結");
  return data.signedUrl;
}

function toCode(message: string, status?: number): string {
  if (/api key|缺少|not configured/i.test(message)) return "not_configured";
  if (/credit|balance|quota|payment|insufficient/i.test(message)) return "insufficient_credits";
  if (status === 402) return "insufficient_credits";
  if (/quota|429|rate/i.test(message)) return "rate_limited";
  if (status === 401 || status === 403) return "auth_invalid";
  if (/safety|blocked/i.test(message)) return "blocked";
  if (/not found|not supported|unsupported|404|does not exist/i.test(message)) return "model_unavailable";
  if (/逾時|timeout|aborted/i.test(message)) return "timeout";
  return "upstream_error";
}

function fail(code: string, message: string): Error {
  const error = new Error(message) as Error & { code?: string };
  error.code = code;
  return error;
}

async function runGemini(input: ProviderRunInput): Promise<ProviderImageBytes> {
  const images: Array<{ bytes: Uint8Array; mimeType: string }> = [
    { bytes: input.main.bytes, mimeType: input.main.mimeType },
  ];
  if (input.mode === "edit" && input.overlay) {
    images.push({ bytes: input.overlay.bytes, mimeType: input.overlay.mimeType });
  }
  if (input.reference) images.push({ bytes: input.reference.bytes, mimeType: input.reference.mimeType });

  try {
    const result = await editGeminiImage(input.instruction, images, {
      aspectRatio: input.aspectRatio,
      preserveAspect: input.preserveAspect,
      timeoutMs: input.timeoutMs,
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gemini 生成失敗";
    throw fail(toCode(message), message);
  }
}

function expandPixels(params: ProviderRunInput["params"]): { left: number; right: number; top: number; bottom: number } {
  switch (params.outpaint) {
    case "right":
      return { left: 0, right: 512, top: 0, bottom: 0 };
    case "left":
      return { left: 512, right: 0, top: 0, bottom: 0 };
    case "vertical":
      return { left: 0, right: 0, top: 256, bottom: 256 };
    case "all":
      return { left: 256, right: 256, top: 256, bottom: 256 };
    default:
      return { left: 0, right: 0, top: 0, bottom: 0 };
  }
}

async function runMagnific(input: ProviderRunInput): Promise<ProviderImageBytes> {
  const { params, mode, instruction } = input;
  const image = input.main.base64;

  if (mode === "remove-bg") {
    if (params.bgOption === "transparent") {
      throw fail("model_unavailable", "Magnific 這條路拿不到透明通道，透明底要改用 Gemini");
    }
    return runMagnificImage({
      path: "text-to-image/flux-kontext-max",
      label: "Flux Kontext Max",
      timeoutMs: input.timeoutMs,
      // Kontext 的欄位是 input_image，不吃 image；也沒有 rendering_speed。
      body: { prompt: instruction, input_image: image, prompt_upsampling: false },
    });
  }

  if (mode === "edit") {
    if (!input.overlay) throw fail("invalid_input", "局部精修需要塗抹遮罩");
    // Ideogram inpainting 要的是遮罩本身（黑白），不是合成圖；
    // 沒有獨立遮罩時退回用合成圖，效果會差一點但不至於不能用。
    return runMagnificImage({
      path: "ideogram-image-edit",
      label: "Ideogram Inpaint",
      timeoutMs: input.timeoutMs,
      body: {
        image,
        mask: input.mask?.base64 || input.overlay.base64,
        prompt: instruction,
        rendering_speed: "DEFAULT",
        magic_prompt: "AUTO",
      },
    });
  }

  if (mode === "upscale") {
    const shared = {
      image,
      scale_factor: magnificScale(params.scale),
      optimized_for: magnificOptimize(params.optimize),
      prompt: params.upscaleType === "precision" ? undefined : instruction,
    };
    return params.upscaleType === "precision"
      ? runMagnificImage({
        path: "image-upscaler-precision",
        label: "Precision",
        timeoutMs: input.timeoutMs,
        body: shared,
      })
      : runMagnificImage({
        path: "image-upscaler",
        label: "Creative",
        timeoutMs: input.timeoutMs,
        body: {
          ...shared,
          creativity: params.creativity,
          hdr: params.hdr,
          resemblance: params.resemblance,
          fractality: params.fractality,
          engine: "automatic",
        },
      });
  }

  if (mode === "relight") {
    const presetPrompt: Record<string, string> = {
      "warm-window": "soft warm afternoon window light from the upper right, gentle golden rim light",
      "studio-cool": "clean commercial studio softbox lighting, cool neutral balance",
      "golden-sunset": "golden-hour sunset backlight with warm haze",
      "dramatic-neon": "dramatic neon side light with magenta and teal accents",
    };
    return runMagnificImage({
      path: "image-relight",
      label: "Relight",
      timeoutMs: input.timeoutMs,
      body: {
        image,
        prompt: instruction || presetPrompt[params.relightPreset],
        light_transfer_strength: params.lightStrength,
        interpolate_from_original: params.lightInterpolate > 0,
        change_background: false,
        style: magnificLightStyle(params.lightStyle),
        preserve_details: true,
      },
    });
  }

  if (mode === "style") {
    return runMagnificImage({
      path: "image-style-transfer",
      label: "Style Transfer",
      timeoutMs: input.timeoutMs,
      body: {
        image,
        reference_image: input.reference?.base64,
        prompt: instruction,
        style_strength: params.styleStrength,
        structure_strength: params.structureStrength,
        flavor: "faithful",
      },
    });
  }

  if (mode === "skin") {
    return runMagnificImage({
      path: "skin-enhancer/creative",
      label: "Skin Enhancer",
      timeoutMs: input.timeoutMs,
      body: {
        image,
        sharpen: Math.round(params.skinSharpen / 20),
        smart_grain: params.skinGrain ? 2 : 0,
      },
    });
  }

  const pixels = expandPixels(params);
  return runMagnificImage({
    path: "image-expand/flux-pro",
    label: "Flux Pro Expand",
    timeoutMs: input.timeoutMs,
    body: { image, prompt: instruction, ...pixels },
  });
}

async function runProvider(input: ProviderRunInput): Promise<ProviderImageBytes> {
  if (input.provider === "magnific") return runMagnific(input);
  if (input.provider === "gemini") return runGemini(input);
  if (!input.imageUrl) throw fail("not_configured", "Grok 需要可公開讀取的圖片連結");
  try {
    return await runGrokImageEdit({
      prompt: input.instruction,
      imageUrl: input.imageUrl,
      timeoutMs: input.timeoutMs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Grok 生成失敗";
    const code = (error as { code?: string }).code || toCode(message);
    throw fail(code, message);
  }
}

Deno.serve((req: Request) => handleImageStudioRequest(req, {
  authorize: async (request) => {
    let actor: AccessActor | null = null;
    let actorRejected = false;
    try {
      const actorResult = await requireActor(request);
      actor = actorResult.actor
        ? { kind: actorResult.actor.kind, authUserId: actorResult.actor.authUserId }
        : null;
      actorRejected = Boolean(actorResult.response);
    } catch {
      return { ok: false, status: 500, code: "identity_lookup_failed", error: "無法驗證登入" };
    }
    return decideAccess({
      token: bearerToken(request),
      anonKey: SUPABASE_ANON_KEY,
      actor,
      actorRejected,
    });
  },
  configured: () => ({
    magnific: magnificConfigured(),
    gemini: geminiImageConfigured(),
    grok: grokConfigured(),
  }),
  run: runProvider,
  signImage,
}));
