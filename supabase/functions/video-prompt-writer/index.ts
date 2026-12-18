import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { bearerToken, requireActor, SUPABASE_ANON_KEY } from "../_shared/contentAuth.ts";
import { callDeepSeekText, callGeminiText, callGrokText, ContentLlmError } from "../_shared/contentLlm.ts";
import { opencodeApiKey } from "../_shared/opencode.ts";
import { LATEST_GEMINI_MODEL, LATEST_GROK_MODEL, resolveGeminiModel, resolveGrokModel } from "../../../src/lib/llmProviderOrder.ts";
import {
  decideAccess,
  handleVideoPromptRequest,
  PromptModelError,
  type AccessActor,
  type LlmCall,
  type LlmRaw,
} from "./handler.ts";

/**
 * 工具中心 · 分鏡提示詞／聲演提示詞
 *
 * verify_jwt = false，因為 SPA 的 access token 是 ES256，gateway 仍用 HS256。
 * 這裡一定呼叫 requireActor()。anon key 不能冒充登入，也不會呼叫模型。
 * 只生成提示詞，不呼叫外部影片或配音服務，不寫內容資料表。
 */

const DEFAULT_GEMINI_MODEL = LATEST_GEMINI_MODEL;
const DEFAULT_GROK_MODEL = LATEST_GROK_MODEL;

function toPromptError(error: unknown): PromptModelError {
  if (error instanceof PromptModelError) return error;
  if (error instanceof ContentLlmError) {
    if (error.code === "truncated") return new PromptModelError("truncated", error.message);
    if (error.code === "rate_limited") return new PromptModelError("rate_limited", error.message);
    if (error.code === "billing_required") return new PromptModelError("billing_required", error.message);
    if (error.code === "auth_invalid") return new PromptModelError("auth_invalid", error.message);
    if (error.code === "timeout") return new PromptModelError("timeout", error.message);
    if (error.code === "bad_json") return new PromptModelError("bad_json", error.message);
    if (error.code === "llm_not_configured") return new PromptModelError("not_configured", error.message);
    return new PromptModelError("upstream_error", error.message);
  }
  const message = error instanceof Error ? error.message : "AI 呼叫失敗";
  return new PromptModelError("upstream_error", message);
}

/** 帳務／金鑰錯誤的供應商冷卻 10 分鐘，避免每次請求都白打一次必敗的呼叫。 */
const PROVIDER_COOLDOWN_MS = 10 * 60_000;
const providerCooldownUntil = new Map<string, number>();

function isCoolingDown(provider: string): boolean {
  const until = providerCooldownUntil.get(provider) ?? 0;
  if (until <= Date.now()) {
    providerCooldownUntil.delete(provider);
    return false;
  }
  return true;
}

function markProviderUnavailable(provider: string): void {
  providerCooldownUntil.set(provider, Date.now() + PROVIDER_COOLDOWN_MS);
}

async function callModel(call: LlmCall): Promise<LlmRaw> {
  const geminiModel = resolveGeminiModel(DEFAULT_GEMINI_MODEL);
  const shared = {
    prompt: call.userPrompt,
    systemPrompt: call.systemPrompt,
    timeoutMs: call.timeoutMs,
    temperature: call.temperature,
    maxOutputTokens: call.maxOutputTokens,
    usageFeature: call.feature,
    usageOperation: call.operation,
    rejectTruncation: true,
  };
  try {
    const result = call.provider === "grok"
      ? await callGrokText({ ...shared, model: resolveGrokModel(DEFAULT_GROK_MODEL) })
      : call.provider === "gemini"
      ? await callGeminiText({ ...shared, model: geminiModel })
      : await callDeepSeekText(shared);
    return {
      rawText: result.rawText,
      finishReason: result.finishReason,
      model: result.model,
    };
  } catch (error) {
    throw toPromptError(error);
  }
}

Deno.serve((req: Request) => handleVideoPromptRequest(req, {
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
    grok: Boolean((Deno.env.get("XAI_API_KEY") || Deno.env.get("GROK_API_KEY") || "").trim()),
    gemini: Boolean(
      (Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GEMINI_SOCIAL_API_KEY") || "").trim(),
    ),
    deepseek: Boolean(opencodeApiKey()),
  }),
  isCoolingDown,
  markProviderUnavailable,
  callModel,
}));
