/**
 * 影片提示詞 Edge Function 的請求編排。
 * 這個檔不 import Deno 遠端模組，Node 契約測試可以直接載入。
 * 登入由 index.ts 呼叫 requireActor() 後交給 decideAccess。
 */
import { TEXT_LLM_ORDER } from "../../../src/lib/llmProviderOrder.ts";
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

export const VIDEO_PROMPT_FEATURE = "video-prompt-writer";
export const TOTAL_BUDGET_MS = 110_000;
const MIN_CALL_MS = 8_000;
const MAX_CALL_MS = 50_000;
const MAX_OUTPUT_TOKENS = 8_192;

const NO_REPAIR = new Set([
  "rate_limited",
  "timeout",
  "upstream_error",
  "truncated",
  "not_configured",
  "invalid_input",
]);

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
  provider: "grok" | "gemini";
  systemPrompt: string;
  userPrompt: string;
  timeoutMs: number;
  maxOutputTokens: number;
  temperature: number;
  feature: string;
  operation: "shots" | "vo";
}

export interface LlmRaw {
  rawText: string;
  finishReason: string | null;
  model: string;
}

export class PromptModelError extends Error {
  readonly code: "rate_limited" | "timeout" | "upstream_error" | "truncated" | "not_configured" | "bad_json";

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
  configured: () => { grok: boolean; gemini: boolean };
  callModel: (call: LlmCall) => Promise<LlmRaw>;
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
  if (operation !== "shots" && operation !== "vo") {
    return fail(400, "invalid_input", "operation 必須是 shots 或 vo。");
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

async function runJob(options: {
  operation: "shots" | "vo";
  input: VideoPromptInput | VoPromptInput;
  deps: VideoPromptDeps;
  now: () => number;
  isoNow: () => string;
  startedAt: number;
  deadline: number;
}): Promise<Response> {
  const configured = options.deps.configured();
  const providers = TEXT_LLM_ORDER.filter((provider) => configured[provider]);
  if (providers.length === 0) {
    return fail(503, "llm_not_configured", "系統未設定 AI，請聯絡管理員。");
  }

  const messages = options.operation === "shots"
    ? buildVideoPromptMessages(options.input as VideoPromptInput)
    : buildVoPromptMessages(options.input as VoPromptInput);
  const failures: Failure[] = [];

  for (const provider of providers) {
    let userPrompt = messages.user;
    let repaired = false;
    while (true) {
      const remaining = options.deadline - options.now();
      if (remaining < MIN_CALL_MS) {
        failures.push({ code: "timeout", message: "生成時間不足，請重試。" });
        break;
      }
      const timeoutMs = Math.min(MAX_CALL_MS, Math.max(MIN_CALL_MS, remaining - 1_000));
      let raw: LlmRaw;
      try {
        raw = await options.deps.callModel({
          provider,
          systemPrompt: messages.system,
          userPrompt,
          timeoutMs,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          temperature: 0.2,
          feature: VIDEO_PROMPT_FEATURE,
          operation: options.operation,
        });
      } catch (error) {
        const failure = readFailure(error);
        if (canRepair(failure.code) && !repaired) {
          repaired = true;
          userPrompt = repairPrompt(options.operation, messages.user, failure.message);
          continue;
        }
        failures.push(failure);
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
        const result = options.operation === "shots"
          ? compileVideoPromptFromRaw(options.input as VideoPromptInput, raw.rawText, meta as VideoPromptMeta)
          : compileVoPromptFromRaw(options.input as VoPromptInput, raw.rawText, meta as VoPromptMeta);
        console.log(JSON.stringify({
          event: "video_prompt.generate",
          operation: options.operation,
          provider,
          model: raw.model,
          latencyMs: meta.latencyMs,
          warnings: result.warnings.length,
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

function repairPrompt(operation: "shots" | "vo", userPrompt: string, message: string): string {
  return operation === "shots"
    ? buildVideoRepairUserPrompt(userPrompt, message)
    : buildVoRepairUserPrompt(userPrompt, message);
}

function canRepair(code: string): boolean {
  return !NO_REPAIR.has(code);
}

function readFailure(error: unknown): Failure {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "upstream_error";
  const message = error instanceof Error ? error.message : "AI 呼叫失敗";
  if (error instanceof VideoPromptError || error instanceof VoPromptError || error instanceof PromptModelError) {
    return { code, message };
  }
  return { code, message };
}

function failureResponse(failures: Failure[]): Response {
  const detail = failures.map((failure) => failure.message).filter(Boolean).join("；").slice(0, 400) || "AI 暫時無法使用";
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
      failure.code === "duplicate_segment"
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
