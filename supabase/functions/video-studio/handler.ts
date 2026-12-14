/**
 * 工具中心 · AI 影片工坊（Edge Function `video-studio`）的請求編排。
 *
 * 這個檔刻意不 import Deno 遠端模組：Node 契約測試可以直接載入，
 * 真正的網路、Storage、登入驗證由 index.ts 注入（跟 image-studio 同一個套路）。
 *
 * 模型鏈固定 magnific → gemini → grok：
 *   - 前端選的是「先試哪家」，不是「只准哪家」。
 *   - 只有「這家帳戶不能用」才往下跳：金鑰缺失、401、402（欠費）、403（方案不含）、429。
 *   - 逾時、5xx、參數錯誤不降級，直接回報，避免把故障藏起來。
 */

import {
  VIDEO_PROVIDER_LABEL,
  VIDEO_STUDIO_TOOLS,
  VIDEO_STUDIO_TOOL_BY_ID,
  buildCreateRequest,
  buildPollRequest,
  fallbackReason,
  normalizeVideoParams,
  parseCreateRequest,
  parseCreateResponse,
  parseMediaTicketRequest,
  parsePollRequest,
  parsePollResponse,
  planProviderChain,
  providerConfigured,
  type ProviderEnv,
  type ProviderHttpRequest,
  type VideoCreateRequest,
  type VideoMediaRef,
  type VideoProvider,
  type VideoToolDef,
} from "../../../src/lib/videoStudio.ts";

export const VIDEO_STUDIO_FEATURE = "video-studio";
export const MEDIA_BUCKET = "video-studio-source";
/** 模型 create／poll 的單次逾時；客戶端要等它先收尾。 */
export const DEFAULT_TIMEOUT_MS = 120_000;
/** 素材簽名連結有效期：模型排隊＋抓檔通常幾分鐘內完成，6 小時足夠。 */
export const MEDIA_URL_TTL_SECONDS = 6 * 60 * 60;
export const MAX_INLINE_VIDEO_BYTES = 80 * 1024 * 1024;
/** 鏡像成品的大小上限：再大就別把整段影片塞進記憶體，直接回上游連結。 */
const MIRROR_MAX_BYTES = 48 * 1024 * 1024;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export interface AccessActor {
  kind: "user" | "service";
  authUserId: string | null;
}

export type AccessDecision =
  | { ok: true; service?: boolean }
  | { ok: false; status: number; code: string; error: string };

export interface FetchJsonResult {
  status: number;
  body: unknown;
}

export interface VideoStudioDeps {
  authorize: (request: Request) => Promise<AccessDecision>;
  env: ProviderEnv;
  /** 覆寫「這家設定了沒」，測試用；不給就看 env 有沒有金鑰。 */
  configured?: (provider: VideoProvider) => boolean;
  fetchJson: (request: ProviderHttpRequest, timeoutMs: number) => Promise<FetchJsonResult>;
  /** 把 bucket 內的路徑簽成模型抓得到的公開連結。 */
  signMedia: (path: string) => Promise<string>;
  /** 建一個只供上傳的簽名票，回傳 storage 上傳用的 token。 */
  createUploadTicket: (path: string) => Promise<{ path: string; token: string }>;
  /** Gemini 行內回傳的影片位元組要落地成可播放的連結。 */
  storeVideo: (bytes: Uint8Array, mimeType: string) => Promise<string>;
  /** Gemini 吃行內 base64，要先自己把簽名連結的內容抓下來。 */
  fetchBase64: (url: string, maxBytes: number) => Promise<{ base64: string; mimeType: string }>;
  /** 健檢用：目前環境有哪些 Gemini 金鑰候選（名稱→值），只給 service_role 看。 */
  geminiKeyCandidates?: () => Array<{ name: string; key: string }>;
}

function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fail(status: number, code: string, error: string, details?: unknown): Response {
  return jsonResponse(status, { ok: false, code, error, ...(details === undefined ? {} : { details }) });
}

function providerIsConfigured(deps: VideoStudioDeps, provider: VideoProvider): boolean {
  return deps.configured ? deps.configured(provider) : providerConfigured(provider, deps.env);
}

function readMessage(status: number, body: unknown): string {
  const shape = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  // Google 的錯誤在 error.message，Magnific 在 message，Grok 也可能直接把物件放 error。
  const nested = typeof shape.error === "object" && shape.error ? (shape.error as Record<string, unknown>).message : undefined;
  const candidate = nested ?? shape.message ?? (typeof shape.error === "string" ? shape.error : undefined) ?? shape.detail;
  if (typeof candidate === "string" && candidate) return candidate.slice(0, 300);
  return `上游回應 ${status}`;
}

/** Gemini 金鑰有多把時逐一試：401 換下一把，其他錯誤照回。 */
function geminiKeys(deps: VideoStudioDeps): string[] {
  const fromCandidates = (deps.geminiKeyCandidates?.() ?? []).map((item) => item.key).filter(Boolean);
  if (fromCandidates.length > 0) return Array.from(new Set(fromCandidates));
  return deps.env.geminiKey ? [deps.env.geminiKey] : [];
}

async function callGemini(
  deps: VideoStudioDeps,
  build: (key: string) => ProviderHttpRequest | { error: string },
  timeoutMs: number,
): Promise<{ built?: ProviderHttpRequest; response?: FetchJsonResult; failure?: { reason: string; fatal: boolean; status: number } }> {
  const keys = geminiKeys(deps);
  if (keys.length === 0) {
    return { failure: { reason: "Gemini 金鑰未設定", fatal: true, status: 503 } };
  }
  let last: FetchJsonResult | null = null;
  for (const key of keys) {
    const built = build(key);
    if ("error" in built) return { failure: { reason: built.error, fatal: true, status: 400 } };
    let response: FetchJsonResult;
    try {
      response = await deps.fetchJson(built, timeoutMs);
    } catch (error) {
      return {
        failure: {
          reason: `Gemini 連線失敗：${error instanceof Error ? error.message : "網路錯誤"}`,
          fatal: true,
          status: 504,
        },
      };
    }
    if (response.status === 401) {
      last = response;
      continue;
    }
    return { built, response };
  }
  return {
    built: undefined,
    response: last ?? undefined,
    failure: { reason: `Gemini：${readMessage(last?.status ?? 401, last?.body)}`, fatal: false, status: 401 },
  };
}

/** 404／422 這種「這家解不了這個請求」也視為換家可解，但原因要照寫。 */
function isProviderUnavailable(status: number): boolean {
  return status === 401 || status === 402 || status === 403 || status === 429;
}

async function resolveMedia(
  deps: VideoStudioDeps,
  media: VideoMediaRef[],
): Promise<{ image?: { url: string; base64?: string; mimeType?: string }; video?: { url: string }; audio?: { url: string } }> {
  const resolved: { image?: { url: string; base64?: string; mimeType?: string }; video?: { url: string }; audio?: { url: string } } = {};
  for (const item of media) {
    const url = await deps.signMedia(item.path);
    if (item.kind === "video") resolved.video = { url };
    else if (item.kind === "audio") resolved.audio = { url };
    else resolved.image = { url, mimeType: item.mimeType };
  }
  return resolved;
}

interface AttemptLog {
  provider: VideoProvider;
  reason: string;
}

export interface CreateOutcome {
  provider: VideoProvider;
  taskId: string;
  toolId: string;
  /** 前一兩家為什麼被跳過；前端要照實標示「已自動降級」。 */
  fallbacks: AttemptLog[];
  /** gemini 有時同步就生成完，直接把影片帶回去，省一次輪詢。 */
  inlineVideo?: { url: string };
}

async function createOne(
  deps: VideoStudioDeps,
  request: VideoCreateRequest,
  tool: VideoToolDef,
  provider: VideoProvider,
): Promise<{ ok: true; taskId: string; inlineVideo?: { url: string } } | { ok: false; fatal: boolean; reason: string; status: number }> {
  const media = await resolveMedia(deps, request.media);

  if (provider === "gemini" && media.image) {
    try {
      const inline = await deps.fetchBase64(media.image.url, 12 * 1024 * 1024);
      media.image.base64 = inline.base64;
      media.image.mimeType = inline.mimeType || media.image.mimeType;
    } catch {
      return { ok: false, fatal: true, reason: "參考圖抓取失敗，請重新上傳", status: 502 };
    }
  }

  const built = buildCreateRequest({
    provider,
    tool,
    prompt: request.prompt,
    params: request.params,
    env: deps.env,
    media,
  });
  if ("error" in built) {
    return { ok: false, fatal: true, reason: built.error, status: 400 };
  }

  let response: FetchJsonResult;
  if (provider === "gemini") {
    // Gemini 金鑰可能不只一把（GEMINI_API_KEY／SOCIAL／IMAGE），401 就換下一把
    const attempt = await callGemini(
      deps,
      (key) =>
        buildCreateRequest({
          provider,
          tool,
          prompt: request.prompt,
          params: request.params,
          env: { ...deps.env, geminiKey: key },
          media,
        }),
      DEFAULT_TIMEOUT_MS,
    );
    if (attempt.failure) {
      return { ok: false, fatal: attempt.failure.fatal, reason: attempt.failure.reason, status: attempt.failure.status };
    }
    response = attempt.response as FetchJsonResult;
  } else {
    try {
      response = await deps.fetchJson(built, DEFAULT_TIMEOUT_MS);
    } catch (error) {
      const message = error instanceof Error ? error.message : "網路錯誤";
      return { ok: false, fatal: true, reason: `${VIDEO_PROVIDER_LABEL[provider]} 連線失敗：${message}`, status: 504 };
    }
  }

  if (response.status < 200 || response.status >= 300) {
    const reason = `${VIDEO_PROVIDER_LABEL[provider]}：${readMessage(response.status, response.body)}`;
    return { ok: false, fatal: !isProviderUnavailable(response.status), reason, status: response.status };
  }

  // Gemini 可能同步完成：直接看看有沒有影片，不用等輪詢。
  if (provider === "gemini") {
    const parsedInline = parsePollResponse("gemini", response.body);
    if (parsedInline.status === "done" && parsedInline.inlineVideo) {
      const bytes = base64ToBytes(parsedInline.inlineVideo.base64);
      if (bytes && bytes.length <= MAX_INLINE_VIDEO_BYTES) {
        const url = await deps.storeVideo(bytes, parsedInline.inlineVideo.mimeType);
        return { ok: true, taskId: "", inlineVideo: { url } };
      }
    }
  }

  const parsed = parseCreateResponse(provider, response.body);
  if (!parsed.ok) {
    return { ok: false, fatal: true, reason: `${VIDEO_PROVIDER_LABEL[provider]}：${parsed.error}`, status: 502 };
  }
  return { ok: true, taskId: parsed.value.taskId };
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

export async function runCreate(deps: VideoStudioDeps, request: VideoCreateRequest): Promise<CreateOutcome | { error: Response }> {
  const tool = VIDEO_STUDIO_TOOL_BY_ID[request.toolId];
  const chain = planProviderChain({
    kind: tool.kind,
    preferred: request.provider,
    configured: Object.fromEntries(
      (["magnific", "gemini", "grok"] as VideoProvider[]).map((provider) => [provider, providerIsConfigured(deps, provider)]),
    ),
  });

  if (chain.length === 0) {
    return {
      error: fail(503, "not_configured", `「${tool.zhName}」目前沒有已設定的模型供應商，請先補金鑰（MAGNIFIC_API_KEY／GEMINI_API_KEY／XAI_API_KEY）`),
    };
  }

  const fallbacks: AttemptLog[] = [];
  for (const provider of chain) {
    const attempt = await createOne(deps, request, tool, provider);
    if (attempt.ok) {
      return { provider, taskId: attempt.taskId, toolId: request.toolId, fallbacks, inlineVideo: attempt.inlineVideo };
    }
    if (attempt.fatal) {
      const code = attempt.status === 400 ? "invalid_input" : attempt.status === 504 ? "timeout" : "upstream_error";
      return { error: fail(attempt.status >= 400 && attempt.status < 600 ? attempt.status : 502, code, attempt.reason, { provider, fallbacks }) };
    }
    fallbacks.push({ provider, reason: attempt.reason });
  }

  return {
    error: fail(503, "all_providers_failed", "可用的模型供應商都失敗了", { fallbacks }),
  };
}

export interface PollOutcome {
  provider: VideoProvider;
  status: "pending" | "done" | "failed";
  videoUrl?: string;
  message?: string;
  progress?: number;
}

export async function runPoll(
  deps: VideoStudioDeps,
  input: { toolId: string; provider: VideoProvider; taskId: string },
): Promise<{ ok: true; value: PollOutcome } | { ok: false; response: Response }> {
  const tool = VIDEO_STUDIO_TOOL_BY_ID[input.toolId];
  const request = buildPollRequest({
    provider: input.provider,
    kind: tool.kind,
    taskId: input.taskId,
    env: deps.env,
  });
  if (!request) {
    return { ok: false, response: fail(400, "invalid_input", `「${tool.zhName}」沒有對應的輪詢端點`) };
  }

  let response: FetchJsonResult;
  if (input.provider === "gemini") {
    const attempt = await callGemini(
      deps,
      (key) => {
        const next = buildPollRequest({
          provider: "gemini",
          kind: tool.kind,
          taskId: input.taskId,
          env: { ...deps.env, geminiKey: key },
        });
        return next ?? { error: "Gemini 沒有對應的輪詢端點" };
      },
      30_000,
    );
    if (attempt.failure || !attempt.response) {
      return {
        ok: false,
        response: fail(
          attempt.failure?.status === 401 ? 401 : 504,
          attempt.failure?.status === 401 ? "provider_unavailable" : "timeout",
          attempt.failure?.reason ?? "輪詢失敗",
        ),
      };
    }
    response = attempt.response;
  } else {
    try {
      response = await deps.fetchJson(request, 30_000);
    } catch (error) {
      return {
        ok: false,
        response: fail(504, "timeout", `${VIDEO_PROVIDER_LABEL[input.provider]} 輪詢逾時：${error instanceof Error ? error.message : "網路錯誤"}`),
      };
    }
  }

  if (response.status < 200 || response.status >= 300) {
    const reason = readMessage(response.status, response.body);
    const fallback = fallbackReason({ status: response.status });
    return {
      ok: false,
      response: fail(
        response.status >= 400 && response.status < 600 ? response.status : 502,
        fallback ? "provider_unavailable" : "upstream_error",
        `${VIDEO_PROVIDER_LABEL[input.provider]}：${reason}`,
      ),
    };
  }

  const parsed = parsePollResponse(input.provider, response.body);
  if (parsed.status === "done" && parsed.inlineVideo) {
    const bytes = base64ToBytes(parsed.inlineVideo.base64);
    if (!bytes || bytes.length > MAX_INLINE_VIDEO_BYTES) {
      return { ok: false, response: fail(502, "upstream_error", "模型回傳的影片太大或編碼不正確") };
    }
    const url = await deps.storeVideo(bytes, parsed.inlineVideo.mimeType);
    return { ok: true, value: { provider: input.provider, status: "done", videoUrl: url } };
  }

  // 上游給的成品連結通常很短命（Magnific CDN 約 30 分鐘），鏡像一份到自家 bucket 再簽 24 小時。
  if (parsed.status === "done" && parsed.videoUrl) {
    const mirrored = await mirrorVideo(deps, parsed.videoUrl);
    return {
      ok: true,
      value: {
        provider: input.provider,
        status: "done",
        videoUrl: mirrored ?? parsed.videoUrl,
      },
    };
  }

  return {
    ok: true,
    value: {
      provider: input.provider,
      status: parsed.status,
      videoUrl: parsed.videoUrl,
      message: parsed.message,
      progress: parsed.progress,
    },
  };
}

/** 把上游成品抓回自家 Storage；失敗就算了，回上游連結仍能看。 */
async function mirrorVideo(deps: VideoStudioDeps, url: string): Promise<string | null> {
  try {
    const inline = await deps.fetchBase64(url, MIRROR_MAX_BYTES);
    const bytes = base64ToBytes(inline.base64);
    if (!bytes || bytes.length === 0) return null;
    return await deps.storeVideo(bytes, inline.mimeType || "video/mp4");
  } catch {
    return null;
  }
}

export function statusPayload(deps: VideoStudioDeps): unknown {
  return {
    ok: true,
    feature: VIDEO_STUDIO_FEATURE,
    providers: (["magnific", "gemini", "grok"] as VideoProvider[]).map((provider) => ({
      id: provider,
      label: VIDEO_PROVIDER_LABEL[provider],
      configured: providerIsConfigured(deps, provider),
    })),
    tools: VIDEO_STUDIO_TOOLS.map((tool) => ({ id: tool.id, kind: tool.kind })),
  };
}

/** 從 Gemini（models[].name）或 xAI（data[].id）的模型清單抽出型號。 */
function listModelIds(body: unknown): string[] {
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const rows = Array.isArray(data.models) ? data.models : Array.isArray(data.data) ? data.data : [];
  return rows
    .map((row) => {
      const item = row as Record<string, unknown>;
      const value = item.name ?? item.id;
      return typeof value === "string" ? value.replace(/^models\//, "") : "";
    })
    .filter(Boolean);
}

function sanitizeFileName(name: string): string {
  const base = name.replace(/[^\w.\-]+/g, "-").replace(/-+/g, "-").slice(-80);
  return base || "media";
}

export function mediaPathFor(input: { kind: string; name: string; mimeType: string }): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const random = Math.random().toString(36).slice(2, 10);
  const safeName = sanitizeFileName(input.name);
  const extension = (safeName.split(".").pop() || input.mimeType.split("/").pop() || "bin").toLowerCase().slice(0, 8);
  const clean = extension.replace(/[^a-z0-9]/g, "") || "bin";
  return `${stamp}/${input.kind}-${random}.${clean}`;
}

export async function handleVideoStudioRequest(req: Request, deps: VideoStudioDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method === "GET") {
    return jsonResponse(200, statusPayload(deps));
  }

  if (req.method !== "POST") {
    return fail(405, "method_not_allowed", "只接受 POST");
  }

  const access = await deps.authorize(req);
  if (!access.ok) {
    return fail(access.status, access.code, access.error);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, "invalid_input", "請求不是合法 JSON");
  }

  const action = (raw as { action?: unknown })?.action;

  // 只有 service_role 可以呼叫的健檢：確認各家的金鑰與端點現在通不通。
  if (action === "diagnose") {
    if (!access.service) return fail(403, "forbidden", "只有 service_role 可以跑健檢");
    const probes: Array<{ provider: string; request: ProviderHttpRequest }> = [];
    const candidates = deps.geminiKeyCandidates?.() ?? [];
    const geminiKeys = candidates.length > 0
      ? candidates
      : providerIsConfigured(deps, "gemini")
        ? [{ name: "GEMINI_API_KEY", key: deps.env.geminiKey }]
        : [];
    for (const candidate of geminiKeys) {
      probes.push({
        provider: `gemini:${candidate.name}`,
        request: {
          url: `${deps.env.geminiBaseUrl}/v1beta/models?pageSize=1`,
          method: "GET",
          headers: { "x-goog-api-key": candidate.key },
        },
      });
      probes.push({
        provider: `gemini:${candidate.name}:${deps.env.geminiModel}`,
        request: {
          url: `${deps.env.geminiBaseUrl}/v1beta/models/${encodeURIComponent(deps.env.geminiModel)}`,
          method: "GET",
          headers: { "x-goog-api-key": candidate.key },
        },
      });
    }
    if (providerIsConfigured(deps, "grok")) {
      probes.push({
        provider: "grok:models",
        request: {
          url: `${deps.env.grokBaseUrl}/v1/models`,
          method: "GET",
          headers: { Authorization: `Bearer ${deps.env.grokKey}` },
        },
      });
      probes.push({
        provider: `grok:${deps.env.grokModel}`,
        request: {
          url: `${deps.env.grokBaseUrl}/v1/models/${encodeURIComponent(deps.env.grokModel)}`,
          method: "GET",
          headers: { Authorization: `Bearer ${deps.env.grokKey}` },
        },
      });
    }
    const results = [];
    for (const probe of probes) {
      try {
        const response = await deps.fetchJson(probe.request, 30_000);
        results.push({
          provider: probe.provider,
          status: response.status,
          message: response.status < 300 ? "ok" : readMessage(response.status, response.body),
          // 列出模型 id 方便對照實際可用的型號（不含任何憑證）
          models: response.status < 300 ? listModelIds(response.body).slice(0, 40) : undefined,
        });
      } catch (error) {
        results.push({
          provider: probe.provider,
          status: 0,
          message: error instanceof Error ? error.message : "連線失敗",
        });
      }
    }
    return jsonResponse(200, { ok: true, probes: results, geminiModel: deps.env.geminiModel, grokModel: deps.env.grokModel });
  }

  if (action === "media-ticket") {
    const parsed = parseMediaTicketRequest(raw);
    if (!parsed.ok) return fail(400, parsed.code, parsed.error);
    const path = mediaPathFor(parsed.value);
    const ticket = await deps.createUploadTicket(path);
    return jsonResponse(200, {
      ok: true,
      bucket: MEDIA_BUCKET,
      path: ticket.path,
      token: ticket.token,
      maxBytes: 200 * 1024 * 1024,
    });
  }

  if (action === "create") {
    const parsed = parseCreateRequest(raw);
    if (!parsed.ok) return fail(400, parsed.code, parsed.error);
    const outcome = await runCreate(deps, parsed.value);
    if ("error" in outcome) return outcome.error;
    return jsonResponse(200, {
      ok: true,
      provider: outcome.provider,
      taskId: outcome.taskId,
      toolId: outcome.toolId,
      fallbacks: outcome.fallbacks,
      inlineVideoUrl: outcome.inlineVideo?.url ?? null,
    });
  }

  if (action === "poll") {
    const parsed = parsePollRequest(raw);
    if (!parsed.ok) return fail(400, parsed.code, parsed.error);
    const outcome = await runPoll(deps, parsed.value);
    if (!outcome.ok) return outcome.response;
    return jsonResponse(200, { ok: true, ...outcome.value });
  }

  return fail(400, "invalid_input", "不認識這個操作");
}

/** 給前端顯示用：把工具定義縮成卡片需要的欄位（不含函式）。 */
export function toolSummaries() {
  return VIDEO_STUDIO_TOOLS.map((tool) => ({
    id: tool.id,
    name: tool.name,
    zhName: tool.zhName,
    tag: tool.tag,
    description: tool.description,
    kind: tool.kind,
    requires: tool.requires,
    action: tool.action,
    note: tool.note,
  }));
}

export { normalizeVideoParams };
