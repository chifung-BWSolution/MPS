import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { requireActor, serviceClient, SUPABASE_URL } from "../_shared/contentAuth.ts";
import { DEFAULT_PROVIDER_ENV, type ProviderEnv, type ProviderHttpRequest } from "../../../src/lib/videoStudio.ts";
import {
  MEDIA_BUCKET,
  MEDIA_URL_TTL_SECONDS,
  handleVideoStudioRequest,
  type AccessDecision,
  type FetchJsonResult,
  type VideoStudioDeps,
} from "./handler.ts";

/**
 * 工具中心 · AI 影片工坊
 *
 * verify_jwt = false（SPA 的 access token 是 ES256，gateway 仍用 HS256），
 * 但每個 POST 都會呼叫 requireActor() 驗登入，anon key 冒充不了。
 *
 * 模型鏈：Magnific（Freepik 母公司 API）→ Gemini → Grok，欠費／未設定才降級。
 * 金鑰全部留在 Supabase secrets：
 *   MAGNIFIC_API_KEY（或 FREEPIC_API_KEY）
 *   GEMINI_API_KEY
 *   XAI_API_KEY（或 GROK_API_KEY）
 * 模型與 base URL 都可以用環境變數覆寫，改模型不必改程式。
 */

function env(name: string): string {
  try {
    return (Deno.env.get(name) || "").trim();
  } catch {
    return "";
  }
}

function providerEnv(): ProviderEnv {
  return {
    ...DEFAULT_PROVIDER_ENV,
    magnificBaseUrl: env("MAGNIFIC_BASE_URL") || DEFAULT_PROVIDER_ENV.magnificBaseUrl,
    magnificKey: env("MAGNIFIC_API_KEY") || env("FREEPIC_API_KEY") || env("FREEPIK_API_KEY"),
    magnificTextModel: env("MAGNIFIC_TEXT_MODEL") || DEFAULT_PROVIDER_ENV.magnificTextModel,
    magnificTextPollModel: env("MAGNIFIC_TEXT_POLL_MODEL") || DEFAULT_PROVIDER_ENV.magnificTextPollModel,
    magnificImageModel: env("MAGNIFIC_IMAGE_MODEL") || DEFAULT_PROVIDER_ENV.magnificImageModel,
    magnificEditModel: env("MAGNIFIC_EDIT_MODEL") || DEFAULT_PROVIDER_ENV.magnificEditModel,
    geminiBaseUrl: env("GEMINI_BASE_URL") || DEFAULT_PROVIDER_ENV.geminiBaseUrl,
    // 專用金鑰優先；實際呼叫時 handler 會把三把候選逐一試過（401 換下一把）
    geminiKey: env("GEMINI_VIDEO_API_KEY") || env("GEMINI_API_KEY") || env("GEMINI_SOCIAL_API_KEY"),
    geminiModel: env("GEMINI_VIDEO_MODEL") || DEFAULT_PROVIDER_ENV.geminiModel,
    grokBaseUrl: env("GROK_BASE_URL") || env("XAI_BASE_URL") || DEFAULT_PROVIDER_ENV.grokBaseUrl,
    grokKey: env("XAI_API_KEY") || env("GROK_API_KEY"),
    grokModel: env("GROK_VIDEO_MODEL") || DEFAULT_PROVIDER_ENV.grokModel,
  };
}

async function fetchJson(request: ProviderHttpRequest, timeoutMs: number): Promise<FetchJsonResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.method === "POST" && request.body !== undefined ? JSON.stringify(request.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: text.slice(0, 300) };
    }
    // 有些上游只回空 JSON 或非 JSON，原文比「上游回應 401」有用得多。
    if (text && (body === null || (typeof body === "object" && Object.keys(body as object).length === 0))) {
      body = { message: text.slice(0, 300) };
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

/** bucket 第一次用到才建，避免必須先跑 migration。 */
let bucketReady: Promise<void> | null = null;
function ensureBucket(): Promise<void> {
  if (bucketReady) return bucketReady;
  bucketReady = (async () => {
    const admin = serviceClient();
    const { error } = await admin.storage.getBucket(MEDIA_BUCKET);
    if (!error) return;
    const created = await admin.storage.createBucket(MEDIA_BUCKET, { public: false });
    // 別的地方先建好了就不算錯。
    if (created.error && !/already exists/i.test(created.error.message || "")) {
      throw new Error(created.error.message);
    }
  })();
  bucketReady.catch(() => {
    bucketReady = null;
  });
  return bucketReady;
}

async function signedUrl(path: string, seconds: number): Promise<string> {
  await ensureBucket();
  const admin = serviceClient();
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, seconds);
  if (error || !data?.signedUrl) throw new Error(error?.message || "無法產生素材連結");
  return data.signedUrl;
}

const deps: VideoStudioDeps = {
  authorize: async (request: Request): Promise<AccessDecision> => {
    try {
      const result = await requireActor(request);
      if (result.response || !result.actor) {
        return { ok: false, status: 401, code: "invalid_session", error: "需要登入" };
      }
      return { ok: true, service: result.actor.kind === "service" };
    } catch {
      return { ok: false, status: 500, code: "identity_lookup_failed", error: "無法驗證登入" };
    }
  },
  env: providerEnv(),
  fetchJson,
  signMedia: (path) => signedUrl(path, MEDIA_URL_TTL_SECONDS),
  createUploadTicket: async (path) => {
    await ensureBucket();
    const admin = serviceClient();
    const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
    if (error || !data?.token) throw new Error(error?.message || "無法建立上傳票");
    return { path: data.path || path, token: data.token };
  },
  storeVideo: async (bytes, mimeType) => {
    await ensureBucket();
    const admin = serviceClient();
    const extension = /quicktime/.test(mimeType) ? "mov" : /webm/.test(mimeType) ? "webm" : "mp4";
    const path = `outputs/${new Date().toISOString().slice(0, 10)}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const { error } = await admin.storage.from(MEDIA_BUCKET).upload(path, bytes, {
      contentType: mimeType || "video/mp4",
      upsert: true,
    });
    if (error) throw new Error(error.message);
    return signedUrl(path, Math.max(MEDIA_URL_TTL_SECONDS, 24 * 60 * 60));
  },
  fetchBase64: async (url, maxBytes) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`抓取素材失敗（${response.status}）`);
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error("素材超過單次上限");
    const mimeType = response.headers.get("content-type")?.split(";")[0] || "image/jpeg";
    return { base64: base64FromBytes(buffer), mimeType };
  },
  geminiKeyCandidates: () => [
    { name: "GEMINI_VIDEO_API_KEY", key: env("GEMINI_VIDEO_API_KEY") },
    { name: "GEMINI_API_KEY", key: env("GEMINI_API_KEY") },
    { name: "GEMINI_SOCIAL_API_KEY", key: env("GEMINI_SOCIAL_API_KEY") },
    { name: "GEMINI_IMAGE_API_KEY", key: env("GEMINI_IMAGE_API_KEY") },
  ].filter((item) => item.key),
};

if (!SUPABASE_URL) {
  console.warn("video-studio: 缺少 SUPABASE_URL，Storage 相關功能會失敗");
}

Deno.serve((req: Request) => handleVideoStudioRequest(req, deps));
