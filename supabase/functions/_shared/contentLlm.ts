import { fetchWithAiUsage } from "./ai-usage.ts";
import { geminiApiKeys, geminiAuthOrBillingFailure } from "./geminiKeys.ts";
import { extractGeminiUsage } from "./readdy-llm-usage.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  callOpencodeCompletion,
  OpencodeError,
  opencodeApiKey,
  opencodeModel,
} from "./opencode.ts";
import {
  DEFAULT_CONTENT_MODEL,
  estimateLlmCostUsd,
} from "../../../src/lib/contentFormat.ts";
import {
  articleLengthShortfall,
  buildGenerationPrompt,
  isValidGeneratedArticle,
  parseGeneratedArticle,
  type ParseGeneratedOptions,
} from "../../../src/lib/contentGenerate.ts";
import type {
  ContentBrief,
  ContentGeneratedArticle,
  ContentLlmResult,
} from "../../../src/lib/contentTypes.ts";
import { resolveGeminiModel, resolveGrokModel, TEXT_LLM_ORDER } from "../../../src/lib/llmProviderOrder.ts";

/**
 * Gemini 封裝（PRD §7.4、M2-02）
 *
 * 要求：
 *   - 強制 JSON 輸出（responseMimeType = application/json）
 *   - timeout 120 秒（AbortController）
 *   - 回傳 token 用量，讓 worker 寫 content_llm_usage
 *   - 失敗拋可辨識錯誤（rate limit / timeout / bad_json / upstream）
 */

const ENV_API_KEY = "GEMINI_API_KEY";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_TIMEOUT_MS = 120_000;

export type ContentLlmErrorCode =
  | "llm_not_configured"
  | "rate_limited"
  | "billing_required"
  | "auth_invalid"
  | "timeout"
  | "bad_json"
  | "truncated"
  | "upstream_error";

export class ContentLlmError extends Error {
  readonly code: ContentLlmErrorCode;
  readonly retryable: boolean;
  readonly retryAfterMs: number | null;

  constructor(
    code: ContentLlmErrorCode,
    message: string,
    options: { retryable?: boolean; retryAfterMs?: number | null } = {},
  ) {
    super(message);
    this.name = "ContentLlmError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

function grokApiKey(): string {
  return (Deno.env.get("XAI_API_KEY") || Deno.env.get("GROK_API_KEY") || "").trim();
}

export function llmConfigured(): boolean {
  return Boolean(grokApiKey() || (Deno.env.get(ENV_API_KEY) || "").trim());
}

export function defaultModel(): string {
  return resolveGeminiModel((Deno.env.get("GEMINI_MODEL") || "").trim() || DEFAULT_CONTENT_MODEL);
}

/** Gemini inline_data part（base64，不經 Files API） */
export interface GeminiInlineFile {
  mimeType: string;
  /** base64 編碼內容 */
  data: string;
}

export interface GeminiJsonOptions {
  prompt: string;
  model?: string;
  timeoutMs?: number;
  temperature?: number;
  maxOutputTokens?: number;
  /** 期待 JSON 陣列時設為 true；預設要求物件 */
  expectArray?: boolean;
  /** 額外的多模態輸入（PDF / 圖片），以 inline_data 附加在文字 prompt 之後 */
  files?: GeminiInlineFile[];
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string; status?: string };
}

function extractText(response: GeminiResponse): string {
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text || "").join("").trim();
}

/** 解析模型輸出；容忍 ```json 圍欄與前後空白 */
export function parseJsonResponse(raw: string): unknown {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new ContentLlmError("bad_json", "模型沒有回傳內容");
  }
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    // 有時模型會在 JSON 前後加一句話：抓第一個 { 到最後一個 }
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new ContentLlmError("bad_json", "模型輸出不是合法 JSON", { retryable: true });
  }
}

export async function callGeminiJson<T = unknown>(
  options: GeminiJsonOptions,
): Promise<ContentLlmResult<T>> {
  const keys = geminiApiKeys();
  if (keys.length === 0) {
    throw new ContentLlmError(
      "llm_not_configured",
      `缺少 ${ENV_API_KEY}，無法生成內容`,
    );
  }

  const model = resolveGeminiModel(options.model || defaultModel());
  const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  // Gemini REST 用 snake_case 的 inline_data；文字 part 一律排在最前。
  const parts: Array<Record<string, unknown>> = [{ text: options.prompt }];
  for (const file of options.files || []) {
    if (!file.mimeType || !file.data) continue;
    parts.push({ inline_data: { mime_type: file.mimeType, data: file.data } });
  }

  const requestBody = JSON.stringify({
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: options.temperature ?? 0.7,
      maxOutputTokens: options.maxOutputTokens ?? 8_192,
      responseMimeType: "application/json",
      ...(options.expectArray ? { responseSchema: undefined } : {}),
    },
    safetySettings: [],
  });

  let response: Response | null = null;
  try {
    for (let index = 0; index < keys.length; index += 1) {
      response = await fetchWithAiUsage(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": keys[index],
        },
        body: requestBody,
        signal: controller.signal,
      }, { feature: "content-automation", operation: "generate_article", provider: "gemini", model });
      if (geminiAuthOrBillingFailure(response.status) && index < keys.length - 1) {
        console.warn(`[content-llm] Gemini HTTP ${response.status}，改試下一把 API key`);
        await response.body?.cancel();
        continue;
      }
      break;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ContentLlmError("timeout", `Gemini 呼叫逾時（${timeoutMs}ms）`, {
        retryable: true,
      });
    }
    throw new ContentLlmError(
      "upstream_error",
      `Gemini 連線失敗：${error instanceof Error ? error.message : String(error)}`,
      { retryable: true },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response) {
    throw new ContentLlmError("llm_not_configured", `缺少 ${ENV_API_KEY}，無法生成內容`);
  }

  const payload = (await response.json().catch(() => ({}))) as GeminiResponse;

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after") || 0);
    throw new ContentLlmError("rate_limited", "Gemini 免費額度或速率上限（429）", {
      retryable: true,
      retryAfterMs: retryAfter > 0 ? retryAfter * 1000 : 60_000,
    });
  }

  if (response.status === 402) {
    throw new ContentLlmError(
      "billing_required",
      "Gemini 預付額度已用盡（402）；請充值或更換 API key，重試無效",
      { retryable: false },
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContentLlmError(
      "auth_invalid",
      `Gemini API key 無效或無權限（${response.status}）`,
      { retryable: false },
    );
  }

  if (!response.ok) {
    throw new ContentLlmError(
      "upstream_error",
      payload?.error?.message || `Gemini 回應 ${response.status}`,
      { retryable: response.status >= 500 },
    );
  }

  const text = extractText(payload);
  const data = parseJsonResponse(text) as T;
  const usage = extractGeminiUsage(payload);
  const tokensIn = usage.tokensIn;
  const tokensOut = usage.tokensOut;

  return {
    data,
    usage: {
      model,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      cost_usd: estimateLlmCostUsd(model, tokensIn, tokensOut),
    },
    latencyMs: Date.now() - startedAt,
  };
}

export interface GenerateArticleLlmOptions {
  brief: ContentBrief;
  model?: string;
  parseOptions: ParseGeneratedOptions;
  timeoutMs?: number;
  /** 解析失敗時再試一次（PRD §9.2.3 步驟 4） */
  attempts?: number;
}

export interface GenerateArticleLlmResult {
  generated: ContentGeneratedArticle;
  usage: ContentLlmResult<unknown>["usage"];
  latencyMs: number;
  attempts: number;
}

const GROK_ENDPOINT = "https://api.x.ai/v1/chat/completions";

async function callGrokJson(
  prompt: string,
  timeoutMs: number,
): Promise<ContentLlmResult<Record<string, unknown>>> {
  const apiKey = grokApiKey();
  const model = resolveGrokModel((Deno.env.get("GROK_MODEL") || "").trim());
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchWithAiUsage(GROK_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.65,
        messages: [
          { role: "system", content: "只輸出合法 JSON，不要 Markdown。" },
          { role: "user", content: prompt },
        ],
      }),
      signal: controller.signal,
    }, {
      feature: "content-automation",
      operation: "generate_article",
      provider: "grok",
      model,
    });
    const raw = await response.text().catch(() => "");
    if (!response.ok) {
      const code: ContentLlmErrorCode = response.status === 402
        ? "billing_required"
        : response.status === 401 || response.status === 403
        ? "auth_invalid"
        : response.status === 429
        ? "rate_limited"
        : "upstream_error";
      throw new ContentLlmError(
        code,
        `Grok 回應 ${response.status}：${raw.slice(0, 180)}`,
        { retryable: response.status === 429 || response.status >= 500 },
      );
    }
    const payload = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = payload.choices?.[0]?.message?.content?.trim() || "";
    const data = parseJsonResponse(text) as Record<string, unknown>;
    const tokensIn = Number(payload.usage?.prompt_tokens) || 0;
    const tokensOut = Number(payload.usage?.completion_tokens) || 0;
    return {
      data,
      usage: {
        model,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cost_usd: estimateLlmCostUsd(model, tokensIn, tokensOut),
      },
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ContentLlmError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ContentLlmError("timeout", "Grok 逾時", { retryable: true });
    }
    throw new ContentLlmError(
      "upstream_error",
      error instanceof Error ? error.message : "Grok 失敗",
      { retryable: true },
    );
  } finally {
    clearTimeout(timer);
  }
}

/** 生成文章：Grok → Gemini。前一個失敗（含欠費）就試下一個。 */
export async function generateArticleWithLlm(
  options: GenerateArticleLlmOptions,
): Promise<GenerateArticleLlmResult> {
  const prompt = buildGenerationPrompt(options.brief);
  const budgetMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();
  const errors: string[] = [];
  const geminiModel = resolveGeminiModel(options.model || defaultModel());

  const steps = TEXT_LLM_ORDER.filter((provider) => {
    if (provider === "grok") return Boolean(grokApiKey());
    return Boolean((Deno.env.get(ENV_API_KEY) || "").trim());
  });

  if (steps.length === 0) {
    throw new ContentLlmError("llm_not_configured", "未設定 Grok 或 Gemini", {
      retryable: false,
    });
  }

  for (const provider of steps) {
    let tried = 0;
    // 字數明顯不足時，下一次嘗試在 prompt 尾追加擴寫提示（跨 provider 保留）
    let lengthHint = "";
    while (tried < 2) {
      tried += 1;
      const remaining = budgetMs - (Date.now() - startedAt);
      if (remaining < 8_000) break;
      // 欠費的 Grok 盡快失敗，把剩餘時間留給 Gemini。
      // Grok 4.5 是 reasoning model：實測同一篇 800–1200 字文章要 30 秒以上。
      // 舊的 8 秒上限會讓它每次都在出文前被自己中止。
      const timeoutMs = provider === "gemini"
        ? Math.min(45_000, remaining)
        : Math.min(60_000, remaining);
      const attemptPrompt = lengthHint ? `${prompt}\n\n${lengthHint}` : prompt;
      try {
        const result = provider === "grok"
          ? await callGrokJson(attemptPrompt, timeoutMs)
          : await callGeminiJson<Record<string, unknown>>({
            prompt: attemptPrompt,
            model: geminiModel,
            timeoutMs,
            temperature: 0.65,
          });
        const generated = parseGeneratedArticle(result.data, options.parseOptions);
        if (!isValidGeneratedArticle(generated)) {
          throw new ContentLlmError("bad_json", `${provider} 內容不足`, { retryable: true });
        }
        // 字數明顯不足（< 下限 75%）：帶擴寫提示重試一次；仍短則收稿，
        // 由下游 SEO QA 硬檢查把關（會存成 draft 等人工處理）。
        const shortfall = articleLengthShortfall(generated, options.brief);
        if (shortfall > 0 && tried < 2) {
          lengthHint = `上次正文明顯太短，未達 ${options.brief.wordCountMin} 字下限。請按篇幅結構（小節數 × 每節段數 × 每段字數）擴寫到 ${options.brief.wordCountMin}–${options.brief.wordCountMax} 字，每個小節補具體細節與可執行建議，不要重複句子湊字數。`;
          continue;
        }
        if (shortfall > 0) {
          console.warn(`[content-llm] ${provider} 重試後仍偏短（欠約 ${shortfall} 字），照收交 QA`);
        }
        return {
          generated,
          usage: result.usage,
          latencyMs: Date.now() - startedAt,
          attempts: tried,
        };
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
        const badJson = error instanceof ContentLlmError && error.code === "bad_json";
        if (!badJson) break;
      }
    }
  }

  throw new ContentLlmError(
    "upstream_error",
    errors.join("；").slice(0, 400) || "文章生成失敗",
    { retryable: true },
  );
}

/** 領域判定、文章方向等短 JSON。全部模型都失敗時回 null，不讓站點接入中斷。 */
export async function askTextLlmJson(
  prompt: string,
  timeoutMs: number,
  onSuccess?: (model: string) => void,
): Promise<Record<string, unknown> | null> {
  const budgetMs = Math.max(8_000, timeoutMs);
  const startedAt = Date.now();
  const steps = TEXT_LLM_ORDER.filter((provider) => {
    if (provider === "grok") return Boolean(grokApiKey());
    return Boolean((Deno.env.get(ENV_API_KEY) || "").trim());
  });
  for (const provider of steps) {
    const remaining = budgetMs - (Date.now() - startedAt);
    if (remaining < 6_000) break;
    // Grok 要先思考再出 JSON，12 秒不足以完成一次短 JSON；給它 45 秒。
    const attemptMs = Math.min(provider === "gemini" ? 20_000 : 45_000, remaining);
    try {
      const result = provider === "grok"
        ? await callGrokJson(prompt, attemptMs)
        : await callGeminiJson<Record<string, unknown>>({
          prompt,
          timeoutMs: attemptMs,
          temperature: 0.2,
        });
      if (result.data && typeof result.data === "object" && !Array.isArray(result.data)) {
        onSuccess?.(result.usage.model);
        return result.data;
      }
    } catch (error) {
      console.warn(`[content-llm] ${provider} JSON 失敗：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return null;
}

/**
 * 通用文字 JSON 呼叫。既有 callGeminiJson／callGrokJson 維持原狀。
 * rejectTruncation 為 true 時，MAX_TOKENS／finish_reason=length 直接失敗，
 * 不解析、也不補括號。
 */
export interface TextGenerationOptions {
  prompt: string;
  systemPrompt?: string;
  model?: string;
  timeoutMs?: number;
  temperature?: number;
  maxOutputTokens?: number;
  usageFeature: string;
  usageOperation: string;
  rejectTruncation?: boolean;
  /** 預設要求 JSON。譯文這類長文改回 false，避免模型為了塞進 JSON 而截斷。 */
  json?: boolean;
  /** gemini-4-hydrogen 預設會思考；長文翻譯要把預算留給正文。 */
  thinkingBudget?: number;
}

export interface TextGenerationResult {
  rawText: string;
  finishReason: string | null;
  model: string;
  usage: ContentLlmResult<unknown>["usage"];
  latencyMs: number;
}

export function isTruncatedFinishReason(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const token = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return token === "MAX_TOKENS" || token === "LENGTH" || token === "MAX_OUTPUT_TOKENS";
}

function usageFromCounts(model: string, tokensIn: number, tokensOut: number) {
  return {
    model,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: estimateLlmCostUsd(model, tokensIn, tokensOut),
  };
}

function assertNotTruncated(finishReason: string | null, rejectTruncation: boolean | undefined): void {
  if (rejectTruncation && isTruncatedFinishReason(finishReason)) {
    throw new ContentLlmError(
      "truncated",
      "模型輸出因長度上限被截斷，不能補上括號當作成功。",
      { retryable: false },
    );
  }
}

export async function callGrokText(options: TextGenerationOptions): Promise<TextGenerationResult> {
  const apiKey = grokApiKey();
  if (!apiKey) {
    throw new ContentLlmError("llm_not_configured", "缺少 XAI_API_KEY 或 GROK_API_KEY", { retryable: false });
  }
  const model = resolveGrokModel(options.model || (Deno.env.get("GROK_MODEL") || "").trim());
  const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchWithAiUsage(GROK_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: options.temperature ?? 0.2,
        ...(options.maxOutputTokens ? { max_tokens: options.maxOutputTokens } : {}),
        messages: [
          { role: "system", content: options.systemPrompt || "只輸出合法 JSON，不要 Markdown。" },
          { role: "user", content: options.prompt },
        ],
      }),
      signal: controller.signal,
    }, {
      feature: options.usageFeature,
      operation: options.usageOperation,
      provider: "grok",
      model,
    });
    const raw = await response.text().catch(() => "");
    if (response.status === 402) {
      throw new ContentLlmError("billing_required", "Grok 預付額度已用盡（402）", { retryable: false });
    }
    if (response.status === 401 || response.status === 403) {
      throw new ContentLlmError("auth_invalid", `Grok API key 無效或無權限（${response.status}）`, { retryable: false });
    }
    if (response.status === 429) {
      throw new ContentLlmError("rate_limited", "Grok 額度或速率上限（429）", { retryable: true });
    }
    if (!response.ok) {
      throw new ContentLlmError(
        "upstream_error",
        `Grok 回應 ${response.status}：${raw.slice(0, 180)}`,
        { retryable: response.status >= 500 },
      );
    }
    let payload: {
      choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    try {
      payload = JSON.parse(raw) as typeof payload;
    } catch {
      throw new ContentLlmError("upstream_error", "Grok 回傳的不是 JSON", { retryable: true });
    }
    const finishReason = payload.choices?.[0]?.finish_reason ?? null;
    assertNotTruncated(finishReason, options.rejectTruncation);
    const text = payload.choices?.[0]?.message?.content?.trim() || "";
    if (!text) throw new ContentLlmError("bad_json", "Grok 回傳空白內容", { retryable: true });
    return {
      rawText: text,
      finishReason,
      model,
      usage: usageFromCounts(
        model,
        Number(payload.usage?.prompt_tokens) || 0,
        Number(payload.usage?.completion_tokens) || 0,
      ),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ContentLlmError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ContentLlmError("timeout", "Grok 逾時", { retryable: true });
    }
    throw new ContentLlmError(
      "upstream_error",
      error instanceof Error ? error.message : "Grok 失敗",
      { retryable: true },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function callGeminiText(options: TextGenerationOptions): Promise<TextGenerationResult> {
  const keys = geminiApiKeys();
  if (keys.length === 0) {
    throw new ContentLlmError("llm_not_configured", `缺少 ${ENV_API_KEY}`, { retryable: false });
  }
  const model = resolveGeminiModel(options.model || defaultModel());
  const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const systemPrompt = (options.systemPrompt || "").trim();
  const body = JSON.stringify({
    ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
    contents: [{ role: "user", parts: [{ text: options.prompt }] }],
    generationConfig: {
      temperature: options.temperature ?? 0.2,
      maxOutputTokens: options.maxOutputTokens ?? 8_192,
      ...(options.json === false ? {} : { responseMimeType: "application/json" }),
      ...(typeof options.thinkingBudget === "number"
        ? { thinkingConfig: { thinkingBudget: options.thinkingBudget } }
        : {}),
    },
    safetySettings: [],
  });
  const send = (key: string) => fetchWithAiUsage(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
    },
    body,
    signal: controller.signal,
  }, {
    feature: options.usageFeature,
    operation: options.usageOperation,
    provider: "gemini",
    model,
  });
  try {
    let response = await send(keys[0]);
    for (let index = 1; index < keys.length; index += 1) {
      if (!geminiAuthOrBillingFailure(response.status)) break;
      console.warn(`[content-llm] Gemini HTTP ${response.status}，改試下一把 API key`);
      await response.body?.cancel();
      response = await send(keys[index]);
    }
    const raw = await response.text().catch(() => "");
    // 402 是預付額度用盡：Google 明確要求不要重試，必須充值或換 key。
    if (response.status === 402) {
      throw new ContentLlmError(
        "billing_required",
        "Gemini 預付額度已用盡（402）；請充值或更換 API key，重試無效",
        { retryable: false },
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ContentLlmError(
        "auth_invalid",
        `Gemini API key 無效或無權限（${response.status}）；請更新 GEMINI_API_KEY`,
        { retryable: false },
      );
    }
    if (response.status === 429) {
      throw new ContentLlmError("rate_limited", "Gemini 額度或速率上限（429）", { retryable: true });
    }
    if (!response.ok) {
      throw new ContentLlmError(
        "upstream_error",
        `Gemini 回應 ${response.status}：${raw.slice(0, 180)}`,
        { retryable: response.status >= 500 },
      );
    }
    let payload: GeminiResponse & { candidates?: Array<{ finishReason?: string; content?: { parts?: { text?: string }[] } }> };
    try {
      payload = JSON.parse(raw) as typeof payload;
    } catch {
      throw new ContentLlmError("upstream_error", "Gemini 回傳的不是 JSON", { retryable: true });
    }
    const finishReason = payload.candidates?.[0]?.finishReason ?? null;
    assertNotTruncated(finishReason, options.rejectTruncation);
    const text = extractText(payload);
    if (!text) throw new ContentLlmError("bad_json", "Gemini 回傳空白內容", { retryable: true });
    const counted = extractGeminiUsage(payload);
    const tokensIn = counted.tokensIn;
    const tokensOut = counted.tokensOut;
    return {
      rawText: text,
      finishReason,
      model,
      usage: usageFromCounts(model, tokensIn, tokensOut),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ContentLlmError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ContentLlmError("timeout", `Gemini 呼叫逾時（${timeoutMs}ms）`, { retryable: true });
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new ContentLlmError("timeout", `Gemini 呼叫逾時（${timeoutMs}ms）`, { retryable: true });
    }
    throw new ContentLlmError(
      "upstream_error",
      `Gemini 連線失敗：${error instanceof Error ? error.message : String(error)}`,
      { retryable: true },
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * DeepSeek（OpenCode Go）文字 JSON 呼叫：第三棒備援。
 * 走 OpenAI 相容端點，只支援 json_object，沒有 responseSchema。
 */
export async function callDeepSeekText(options: TextGenerationOptions): Promise<TextGenerationResult> {
  const apiKey = opencodeApiKey();
  if (!apiKey) {
    throw new ContentLlmError("llm_not_configured", "缺少 OPENCODE_GO_API_KEY", { retryable: false });
  }
  const model = options.model || opencodeModel();
  const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const startedAt = Date.now();
  try {
    const result = await callOpencodeCompletion({
      system: options.systemPrompt || "只輸出合法 JSON，不要 Markdown。",
      prompt: options.prompt,
      model,
      apiKey,
      timeoutMs,
      maxTokens: options.maxOutputTokens ?? 8_192,
      temperature: options.temperature ?? 0.2,
      usage: { feature: options.usageFeature, operation: options.usageOperation },
    });
    assertNotTruncated(result.finishReason, options.rejectTruncation);
    if (!result.text) {
      throw new ContentLlmError("bad_json", "DeepSeek 回傳空白內容", { retryable: true });
    }
    return {
      rawText: result.text,
      finishReason: result.finishReason,
      model,
      usage: usageFromCounts(model, result.tokensIn, result.tokensOut),
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    if (error instanceof ContentLlmError) throw error;
    if (error instanceof OpencodeError) {
      if (error.kind === "billing_required") {
        throw new ContentLlmError("billing_required", error.message, { retryable: false });
      }
      if (error.kind === "rate_limited") {
        throw new ContentLlmError("rate_limited", error.message, { retryable: true });
      }
      if (error.kind === "timeout") {
        throw new ContentLlmError("timeout", error.message, { retryable: true });
      }
      throw new ContentLlmError("upstream_error", error.message, { retryable: true });
    }
    throw new ContentLlmError(
      "upstream_error",
      `DeepSeek 連線失敗：${error instanceof Error ? error.message : String(error)}`,
      { retryable: true },
    );
  }
}
