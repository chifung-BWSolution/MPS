/**
 * 影片提示詞 Edge Function 的請求編排。
 * 這個檔不 import Deno 遠端模組，Node 契約測試可以直接載入。
 * 登入由 index.ts 呼叫 requireActor() 後交給 decideAccess。
 */
import {
  VideoPromptError,
  buildVideoPromptMessages,
  buildVideoRepairUserPrompt,
  compileVideoPromptFromRaw,
  isTruncatedFinishReason,
  validateVideoInput,
  type VideoPromptInput,
  type VideoPromptMeta,
} from "../../../src/lib/videoPrompt.ts";
import {
  VoPromptError,
  buildVoPromptMessages,
  buildVoRepairUserPrompt,
  compileVoPromptFromRaw,
  validateVoInput,
  type VoPromptInput,
  type VoPromptMeta,
} from "../../../src/lib/voPrompt.ts";
import {
  StoryboardError,
  buildStoryboardPromptMessages,
  buildStoryboardRepairUserPrompt,
  buildStoryboardShotRewriteMessages,
  buildStoryboardShotRewriteRepairPrompt,
  compileStoryboardFromRaw,
  compileStoryboardShotRewriteFromRaw,
  validateStoryboardInput,
  validateStoryboardShotRewriteInput,
  type StoryboardInput,
  type StoryboardMeta,
  type StoryboardShotRewriteInput,
} from "../../../src/lib/storyboardPrompt.ts";

export const VIDEO_PROMPT_FEATURE = "video-prompt-writer";
/**
 * Grok 優先：第一棒固定 75 秒，確保長分鏡不會被自己的 50 秒上限切斷。
 * Grok 實測 44–47 秒（含一次修復），DeepSeek（reasoning model）實測 40–55 秒。
 * 總預算 140 秒仍在 Edge 牆鐘 150 秒內，且留夠時間讓 DeepSeek 接手。
 */
export const TOTAL_BUDGET_MS = 140_000;
const MIN_CALL_MS = 8_000;
/** 供應商瞬時 5xx 後，剩餘時間仍有這麼多才值得原地再打一次。 */
const UPSTREAM_RETRY_MIN_MS = 20_000;
/** 每個供應商的單次上限。DeepSeek 是 reasoning model，需要比 Gemini 更長時間。 */
const PROVIDER_TIMEOUT_MS: Record<"deepseek" | "grok" | "gemini", number> = {
  grok: 75_000,
  deepseek: 85_000,
  gemini: 50_000,
};
/** DeepSeek 的 reasoning tokens 也算在 max_tokens 內；8k 會讓長分鏡沒有正文。 */
const MAX_OUTPUT_TOKENS = 16_384;
const REWRITE_OUTPUT_TOKENS = 4_096;

type PromptOperation = "shots" | "vo" | "storyboard" | "storyboard_shot_rewrite";

const NO_REPAIR = new Set([
  "rate_limited",
  "billing_required",
  "auth_invalid",
  "timeout",
  "upstream_error",
  "truncated",
  "not_configured",
  "invalid_input",
]);

/** 三個影片工具共用同一條備援鏈：Grok → DeepSeek（OpenCode Go）→ Gemini。 */
export const PROMPT_PROVIDER_ORDER = ["grok", "deepseek", "gemini"] as const;

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
  if (!input.token) {
    return { ok: false, status: 401, code: "invalid_session", error: "需要登入" };
  }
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

export interface LlmCall {
  provider: "grok" | "gemini" | "deepseek";
  systemPrompt: string;
  userPrompt: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
  feature: string;
  operation: PromptOperation;
}

export interface LlmRaw {
  rawText: string;
  finishReason: string | null;
  model: string;
}

export class PromptModelError extends Error {
  readonly code:
    | "rate_limited"
    | "billing_required"
    | "auth_invalid"
    | "timeout"
    | "upstream_error"
    | "truncated"
    | "not_configured"
    | "bad_json";

  constructor(
    code: PromptModelError["code"],
    message: string,
  ) {
    super(message);
    this.name = "PromptModelError";
    this.code = code;
  }
}

export interface VideoPromptDeps {
  authorize: (req: Request) => Promise<AccessDecision | AccessRejection>;
  configured: () => { grok: boolean; gemini: boolean; deepseek?: boolean };
  callModel: (call: LlmCall) => Promise<LlmRaw>;
  /** 最近回帳務／金鑰錯誤的供應商先跳過，避免每次請求都白打一次必敗的呼叫。 */
  isCoolingDown?: (provider: LlmCall["provider"]) => boolean;
  markProviderUnavailable?: (provider: LlmCall["provider"], code: string) => void;
  now?: () => number;
  isoNow?: () => string;
  budgetMs?: number;
}

interface Failure {
  code: string;
  message: string;
}

export async function handleVideoPromptRequest(req: Request, deps: VideoPromptDeps): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return fail(405, "method_not_allowed", "只接受 POST");
  }

  let decision: AccessDecision | AccessRejection;
  try {
    decision = await deps.authorize(req);
  } catch {
    return fail(500, "identity_lookup_failed", "無法驗證登入");
  }
  if (!decision.ok) return fail(decision.status, decision.code, decision.error);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, "invalid_input", "請用 JSON 提交。");
  }
  const record = asRecord(body);
  if (!record) return fail(400, "invalid_input", "請用 JSON 物件提交。");
  const operation = record.operation;
  if (
    operation !== "shots" &&
    operation !== "vo" &&
    operation !== "storyboard" &&
    operation !== "storyboard_shot_rewrite"
  ) {
    return fail(400, "invalid_input", "operation 必須是 storyboard、storyboard_shot_rewrite、shots 或 vo。");
  }

  const now = deps.now ?? Date.now;
  const isoNow = deps.isoNow ?? (() => new Date().toISOString());
  const startedAt = now();
  const deadline = startedAt + (deps.budgetMs ?? TOTAL_BUDGET_MS);

  if (operation === "shots") {
    const validated = validateVideoInput(record.input);
    if (!validated.ok || !validated.input) {
      return fail(400, "invalid_input", validated.issues[0]?.message || "輸入不正確");
    }
    return runJob({
      operation,
      input: validated.input,
      deps,
      now,
      isoNow,
      startedAt,
      deadline,
    });
  }

  if (operation === "vo") {
    const validated = validateVoInput(record.input);
    if (!validated.ok || !validated.input) {
      return fail(400, "invalid_input", validated.issues[0]?.message || "輸入不正確");
    }
    return runJob({
      operation,
      input: validated.input,
      deps,
      now,
      isoNow,
      startedAt,
      deadline,
    });
  }

  if (operation === "storyboard") {
    const validated = validateStoryboardInput(record.input);
    if (!validated.ok || !validated.input) {
      return fail(400, "invalid_input", validated.issues[0]?.message || "輸入不正確");
    }
    return runJob({
      operation,
      input: validated.input,
      deps,
      now,
      isoNow,
      startedAt,
      deadline,
    });
  }

  const rewritten = validateStoryboardShotRewriteInput(record.input);
  if (!rewritten.ok || !rewritten.input) {
    return fail(400, "invalid_input", rewritten.issues[0]?.message || "輸入不正確");
  }
  return runJob({
    operation,
    input: rewritten.input,
    deps,
    now,
    isoNow,
    startedAt,
    deadline,
  });
}

async function runJob(options: {
  operation: PromptOperation;
  input: VideoPromptInput | VoPromptInput | StoryboardInput | StoryboardShotRewriteInput;
  deps: VideoPromptDeps;
  now: () => number;
  isoNow: () => string;
  startedAt: number;
  deadline: number;
}): Promise<Response> {
  const configured = options.deps.configured();
  const available = PROMPT_PROVIDER_ORDER.filter((provider) => configured[provider]);
  if (available.length === 0) {
    return fail(503, "llm_not_configured", "系統未設定 AI，請聯絡管理員。");
  }
  const providers = available.filter((provider) => !options.deps.isCoolingDown?.(provider));
  if (providers.length === 0) {
    return fail(503, "llm_unavailable", "AI 供應商暫時不可用（金鑰或額度問題），請稍後再試。");
  }

  const messages = messagesFor(options.operation, options.input);
  const failures: Failure[] = [];
  const maxOutputTokens = options.operation === "storyboard_shot_rewrite" ? REWRITE_OUTPUT_TOKENS : MAX_OUTPUT_TOKENS;
  const temperature = options.operation === "storyboard" ? 0.4 : 0.2;

  for (const provider of providers) {
    let userPrompt = messages.user;
    let repaired = false;
    let retriedUpstream = false;
    while (true) {
      const remaining = options.deadline - options.now();
      if (remaining < MIN_CALL_MS) {
        failures.push({ code: "timeout", message: "生成時間不足，請重試。" });
        break;
      }
      const timeoutMs = Math.min(
        PROVIDER_TIMEOUT_MS[provider],
        Math.max(MIN_CALL_MS, remaining - 1_000),
      );
      let raw: LlmRaw;
      try {
        raw = await options.deps.callModel({
          provider,
          systemPrompt: messages.system,
          userPrompt,
          timeoutMs,
          maxOutputTokens,
          temperature,
          feature: VIDEO_PROMPT_FEATURE,
          operation: options.operation,
        });
      } catch (error) {
        const failure = readFailure(error);
        // xAI 的 500「Internal error during token generation」是瞬時故障：同一個 prompt
        // 立刻再打一次多數會成功，比整條請求失敗好；只在時間還夠時做一次。
        if (
          failure.code === "upstream_error" &&
          !retriedUpstream &&
          options.deadline - options.now() >= UPSTREAM_RETRY_MIN_MS
        ) {
          retriedUpstream = true;
          console.warn(JSON.stringify({
            event: "video_prompt.upstream_retry",
            operation: options.operation,
            provider,
            message: failure.message.slice(0, 180),
          }));
          continue;
        }
        if (canRepair(failure.code) && !repaired) {
          repaired = true;
          userPrompt = repairPrompt(options.operation, messages.user, failure.message);
          continue;
        }
        failures.push(failure);
        if (failure.code === "billing_required" || failure.code === "auth_invalid") {
          options.deps.markProviderUnavailable?.(provider, failure.code);
        }
        if (failure.code === "truncated") return failureResponse(failures);
        break;
      }

      try {
        if (isTruncatedFinishReason(raw.finishReason)) {
          throw new VideoPromptError("truncated", "模型輸出被截斷，不能補上括號當作成功。");
        }
        const meta = {
          provider,
          model: raw.model,
          latencyMs: Math.max(0, options.now() - options.startedAt),
          generatedAt: options.isoNow(),
          finishReason: raw.finishReason,
        };
        const compiled = asCompiledObject(compileOperation(options.operation, options.input, raw.rawText, meta));
        const result = options.operation === "storyboard_shot_rewrite"
          ? { ...compiled, ...meta }
          : compiled;
        const warnings = Array.isArray(result.warnings) ? result.warnings.length : 0;
        console.log(JSON.stringify({
          event: "video_prompt.generate",
          operation: options.operation,
          provider,
          model: raw.model,
          latencyMs: meta.latencyMs,
          warnings,
        }));
        return ok(result);
      } catch (error) {
        const failure = readFailure(error);
        if (canRepair(failure.code) && !repaired) {
          repaired = true;
          userPrompt = repairPrompt(options.operation, messages.user, failure.message);
          continue;
        }
        failures.push(failure);
        if (failure.code === "truncated") return failureResponse(failures);
        break;
      }
    }
  }

  console.error(JSON.stringify({
    event: "video_prompt.failure",
    operation: options.operation,
    failures: failures.map((failure) => ({ code: failure.code, message: failure.message.slice(0, 180) })),
  }));
  return failureResponse(failures);
}

function asCompiledObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new StoryboardError("schema", "模型輸出必須是 JSON 物件。");
  }
  return value as Record<string, unknown>;
}

function messagesFor(
  operation: PromptOperation,
  input: VideoPromptInput | VoPromptInput | StoryboardInput | StoryboardShotRewriteInput,
): { system: string; user: string } {
  if (operation === "shots") return buildVideoPromptMessages(input as VideoPromptInput);
  if (operation === "vo") return buildVoPromptMessages(input as VoPromptInput);
  if (operation === "storyboard") return buildStoryboardPromptMessages(input as StoryboardInput);
  return buildStoryboardShotRewriteMessages(input as StoryboardShotRewriteInput);
}

function compileOperation(
  operation: PromptOperation,
  input: VideoPromptInput | VoPromptInput | StoryboardInput | StoryboardShotRewriteInput,
  rawText: string,
  meta: { provider: "grok" | "gemini" | "deepseek"; model: string; latencyMs: number; generatedAt: string; finishReason: string | null },
): unknown {
  if (operation === "shots") {
    return compileVideoPromptFromRaw(input as VideoPromptInput, rawText, meta as VideoPromptMeta);
  }
  if (operation === "vo") {
    return compileVoPromptFromRaw(input as VoPromptInput, rawText, meta as VoPromptMeta);
  }
  if (operation === "storyboard") {
    return compileStoryboardFromRaw(input as StoryboardInput, rawText, meta as StoryboardMeta);
  }
  return compileStoryboardShotRewriteFromRaw(input as StoryboardShotRewriteInput, rawText, meta as StoryboardMeta);
}

function repairPrompt(operation: PromptOperation, userPrompt: string, message: string): string {
  if (operation === "shots") return buildVideoRepairUserPrompt(userPrompt, message);
  if (operation === "vo") return buildVoRepairUserPrompt(userPrompt, message);
  if (operation === "storyboard") return buildStoryboardRepairUserPrompt(userPrompt, message);
  return buildStoryboardShotRewriteRepairPrompt(userPrompt, message);
}

function canRepair(code: string): boolean {
  return !NO_REPAIR.has(code);
}

function readFailure(error: unknown): Failure {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "upstream_error";
  const message = error instanceof Error ? error.message : "AI 呼叫失敗";
  if (
    error instanceof VideoPromptError ||
    error instanceof VoPromptError ||
    error instanceof StoryboardError ||
    error instanceof PromptModelError
  ) {
    return { code, message };
  }
  return { code, message };
}

function failureResponse(failures: Failure[]): Response {
  const detail = failures.map((failure) => failure.message).filter(Boolean).join("；").slice(0, 400) || "AI 暫時無法使用";
  if (
    failures.length > 0 &&
    failures.every((failure) => failure.code === "billing_required" || failure.code === "auth_invalid")
  ) {
    return fail(402, "billing_required", `AI 額度或 API key 已失效，重試無效（${detail}）`);
  }
  if (failures.length > 0 && failures.every((failure) => failure.code === "rate_limited")) {
    return fail(429, "rate_limited", `AI 額度暫時用盡，請稍後再試（${detail}）`);
  }
  if (failures.length > 0 && failures.every((failure) => failure.code === "timeout")) {
    return fail(504, "timeout", `生成逾時，請重試（${detail}）`);
  }
  if (failures.length > 0 && failures.every((failure) => failure.code === "truncated")) {
    return fail(502, "truncated", `模型輸出被截斷，不能補上括號當作成功（${detail}）`);
  }
  if (
    failures.length > 0 &&
    failures.every((failure) =>
      failure.code === "bad_json" ||
      failure.code === "schema" ||
      failure.code === "source_coverage" ||
      failure.code === "source_lock" ||
      failure.code === "duration" ||
      failure.code === "english" ||
      failure.code === "reference" ||
      failure.code === "unknown_tag" ||
      failure.code === "duplicate_tag" ||
      failure.code === "unknown_segment" ||
      failure.code === "duplicate_segment" ||
      failure.code === "jargon" ||
      failure.code === "shot_count"
    )
  ) {
    return fail(502, "bad_json", `AI 輸出無法通過檢查（${detail}）`);
  }
  return fail(502, "upstream_error", `AI 暫時無法使用（${detail}）`);
}

function ok(data: unknown): Response {
  return json(200, { ok: true, data });
}

function fail(status: number, code: string, error: string): Response {
  return json(status, { ok: false, code, error });
}

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}
