import { fetchWithAiUsage } from "../_shared/ai-usage.ts";
import { resolveGeminiModel } from "../../../src/lib/llmProviderOrder.ts";
import { fetchImageBytes } from "./guard.ts";
/**
 * ALT Pilot · LLM provider（Grok → Gemini）
 *
 * 三者都收圖片 base64，回傳純文字 JSON。Provider 只負責呼叫與用量，
 * JSON 解析與品質規則在 index.ts / altPrompt.ts。
 */

export class AltProviderError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'AltProviderError';
    this.code = code;
    this.status = status;
  }
}

export interface VisionRequest {
  system: string;
  user: string;
  mimeType: string;
  base64: string;
  model: string;
  fallbackModel: string;
}

export interface BatchVisionRequest {
  system: string;
  user: string;
  imageUrls: string[];
  model: string;
  fallbackModel: string;
  /** 看圖抽短詞時用 350，避免批次合成的 1800 上限。 */
  maxTokens?: number;
}

export interface ProviderResult {
  text: string;
  provider: 'grokbot' | 'gemini' | 'grok' | 'deepseek';
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_GROK_MODEL = 'grok-4.5';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-v4.1-flash';
const DEFAULT_OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/v1';
const MAX_OUTPUT_TOKENS = 700;
// Gemini 4 的思考 token 也算進 maxOutputTokens。700 會在正文出來前用完，回傳空白且 finishReason=MAX_TOKENS。
const GEMINI_MAX_OUTPUT_TOKENS = 8192;
// DeepSeek 會先產生 reasoning_content；max_tokens 太小會讓 content 為空。
const DEEPSEEK_MAX_OUTPUT_TOKENS = 2000;

const GEMINI_PRICING: Record<string, { input: number; output: number }> = {
  'gemini-4-hydrogen': { input: 1.5, output: 7.5 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
};

function asNumber(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
}

function estimateGeminiCost(model: string, tokensIn: number, tokensOut: number): number {
  const pricing = GEMINI_PRICING[model] || GEMINI_PRICING[DEFAULT_GEMINI_MODEL];
  return (tokensIn / 1_000_000) * pricing.input + (tokensOut / 1_000_000) * pricing.output;
}

function pickProviderModel(
  prefix: 'gemini' | 'grok' | 'deepseek',
  requested: string,
  fallback: string,
  defaultModel: string,
): string {
  const matcher = new RegExp(`^${prefix}`, 'i');
  if (matcher.test(requested.trim())) return requested.trim();
  if (matcher.test(fallback.trim())) return fallback.trim();
  return defaultModel;
}

function geminiModel(request: VisionRequest): string {
  const envModel = (Deno.env.get('GEMINI_MODEL') || '').trim();
  return resolveGeminiModel(
    envModel || pickProviderModel('gemini', request.model, request.fallbackModel, DEFAULT_GEMINI_MODEL),
  );
}

function resolveAltGrokModel(model: string): string {
  const value = model.trim();
  if (!value || value.toLowerCase() === 'grok-4.7') return DEFAULT_GROK_MODEL;
  return value;
}

function grokModel(request: VisionRequest): string {
  const envModel = (Deno.env.get('GROK_MODEL') || '').trim();
  return resolveAltGrokModel(
    envModel || pickProviderModel('grok', request.model, request.fallbackModel, DEFAULT_GROK_MODEL),
  );
}

function deepseekModel(request: VisionRequest): string {
  const envModel = (Deno.env.get('OPENCODE_GO_MODEL') || '').trim();
  return (
    envModel ||
    pickProviderModel('deepseek', request.model, request.fallbackModel, DEFAULT_DEEPSEEK_MODEL)
  );
}

async function callGemini(request: VisionRequest): Promise<ProviderResult> {
  const apiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  if (!apiKey) throw new AltProviderError('provider_not_configured', 'GEMINI_API_KEY 未設定', 503);

  const model = geminiModel(request);
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let response: Response;
  try {
    response = await fetchWithAiUsage(endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(60_000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: request.system }] },
        contents: [
          {
            role: 'user',
            parts: [
              { text: request.user },
              { inline_data: { mime_type: request.mimeType, data: request.base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    }, { feature: "alt-pilot", operation: "alt_generate", provider: "gemini", model });
  } catch (error) {
    throw new AltProviderError(
      'provider_error',
      `Gemini 連線失敗：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AltProviderError(
      'provider_error',
      `Gemini (${model}) HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
      response.status,
    );
  }

  const payload = await response.json().catch(() => null) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
    promptFeedback?: { blockReason?: string };
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  } | null;

  if (payload?.promptFeedback?.blockReason) {
    throw new AltProviderError(
      'provider_blocked',
      `Gemini 拒絕生成（${payload.promptFeedback.blockReason}）`,
      422,
    );
  }

  const text = (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || '')
    .join('')
    .trim();
  if (!text) {
    throw new AltProviderError(
      'provider_empty',
      `Gemini (${model}) 回傳空白${payload?.candidates?.[0]?.finishReason ? `（${payload.candidates[0].finishReason}）` : ''}`,
    );
  }

  const tokensIn = asNumber(payload?.usageMetadata?.promptTokenCount);
  const tokensOut = asNumber(payload?.usageMetadata?.candidatesTokenCount);

  return {
    text,
    provider: 'gemini',
    model,
    tokensIn,
    tokensOut,
    costUsd: estimateGeminiCost(model, tokensIn, tokensOut),
  };
}

async function callGrok(request: VisionRequest): Promise<ProviderResult> {
  const apiKey = (Deno.env.get('XAI_API_KEY') || Deno.env.get('GROK_API_KEY') || '').trim();
  if (!apiKey) throw new AltProviderError('provider_not_configured', 'XAI_API_KEY 未設定', 503);

  const model = grokModel(request);
  let response: Response;
  try {
    response = await fetchWithAiUsage('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        reasoning_effort: 'low',
        max_tokens: MAX_OUTPUT_TOKENS,
        messages: [
          { role: 'system', content: request.system },
          {
            role: 'user',
            content: [
              { type: 'text', text: request.user },
              {
                type: 'image_url',
                image_url: {
                  url: `data:${request.mimeType};base64,${request.base64}`,
                },
              },
            ],
          },
        ],
      }),
    }, { feature: "alt-pilot", operation: "alt_generate", provider: "grok", model });
  } catch (error) {
    throw new AltProviderError(
      'provider_error',
      `Grok 連線失敗：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AltProviderError(
      'provider_error',
      `Grok (${model}) HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
      response.status,
    );
  }

  const payload = await response.json().catch(() => null) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;

  const rawContent = payload?.choices?.[0]?.message?.content;
  const text = Array.isArray(rawContent)
    ? rawContent.map((part) => part.text || '').join('').trim()
    : String(rawContent || '').trim();

  if (!text) throw new AltProviderError('provider_empty', `Grok (${model}) 回傳空白`);

  return {
    text,
    provider: 'grok',
    model,
    tokensIn: asNumber(payload?.usage?.prompt_tokens),
    tokensOut: asNumber(payload?.usage?.completion_tokens),
    costUsd: 0,
  };
}

function estimateDeepSeekCost(model: string, tokensIn: number, tokensOut: number): number {
  // OpenCode Go 的 DeepSeek V4.1 Flash 1017 價格（USD / 1M tokens）。
  const pricing =
    model === 'deepseek-v4.1-flash'
      ? { input: 0.15, output: 0.6 }
      : { input: 0.15, output: 0.6 };
  return (tokensIn / 1_000_000) * pricing.input + (tokensOut / 1_000_000) * pricing.output;
}

async function callDeepSeek(request: VisionRequest): Promise<ProviderResult> {
  const apiKey = (
    Deno.env.get('OPENCODE_GO_API_KEY') ||
    Deno.env.get('OPENCODE_API_KEY') ||
    ''
  ).trim();
  if (!apiKey) {
    throw new AltProviderError(
      'provider_not_configured',
      'OPENCODE_GO_API_KEY 未設定，無法使用 DeepSeek 備援',
      503,
    );
  }

  const model = deepseekModel(request);
  const baseUrl = (
    Deno.env.get('OPENCODE_GO_BASE_URL') || DEFAULT_OPENCODE_GO_BASE_URL
  ).replace(/\/+$/, '');

  let response: Response;
  try {
    response = await fetchWithAiUsage(`${baseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(90_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        // OpenCode Go 需要 session header 才能路由；每次呼叫一個新 session。
        'x-opencode-session': crypto.randomUUID(),
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        reasoning_effort: 'low',
        max_tokens: DEEPSEEK_MAX_OUTPUT_TOKENS,
        stream: false,
        messages: [
          { role: 'system', content: request.system },
          {
            role: 'user',
            content: [
              { type: 'text', text: request.user },
              {
                type: 'image_url',
                image_url: {
                  url: `data:${request.mimeType};base64,${request.base64}`,
                },
              },
            ],
          },
        ],
      }),
    }, { feature: "alt-pilot", operation: "alt_generate", provider: "deepseek", model });
  } catch (error) {
    throw new AltProviderError(
      'provider_error',
      `DeepSeek 連線失敗：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AltProviderError(
      'provider_error',
      `DeepSeek (${model}) HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
      response.status,
    );
  }

  const payload = (await response.json().catch(() => null)) as {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | Array<{ text?: string }>; reasoning_content?: string };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      opencode?: { list_cost?: number };
    };
  } | null;

  const rawContent = payload?.choices?.[0]?.message?.content;
  const text = Array.isArray(rawContent)
    ? rawContent.map((part) => part.text || '').join('').trim()
    : String(rawContent || '').trim();

  if (!text) {
    const finish = payload?.choices?.[0]?.finish_reason || 'unknown';
    throw new AltProviderError(
      'provider_empty',
      `DeepSeek (${model}) 回傳空白（finish_reason=${finish}）`,
    );
  }

  const tokensIn = asNumber(payload?.usage?.prompt_tokens);
  const tokensOut = asNumber(payload?.usage?.completion_tokens);
  const listedCost = asNumber(payload?.usage?.opencode?.list_cost);

  return {
    text,
    provider: 'deepseek',
    model,
    tokensIn,
    tokensOut,
    costUsd: listedCost > 0 ? listedCost : estimateDeepSeekCost(model, tokensIn, tokensOut),
  };
}

/**
 * 預設 Grok → Gemini。帳戶欠費或呼叫失敗就試下一個。
 * `ALT_PROVIDER=gemini` 或設定模型以 gemini 開頭時，才把 Gemini 放在 Grok 前面。
 */
export async function generateVision(request: VisionRequest): Promise<ProviderResult> {
  const geminiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  const grokKey = (Deno.env.get('XAI_API_KEY') || Deno.env.get('GROK_API_KEY') || '').trim();

  if (!geminiKey && !grokKey) {
    throw new AltProviderError(
      'provider_not_configured',
      '未設定 XAI_API_KEY（Grok）或 GEMINI_API_KEY，無法生成 ALT。',
      503,
    );
  }

  const preferred = (Deno.env.get('ALT_PROVIDER') || '').trim().toLowerCase();
  const preferGrok =
    preferred === 'grok' ||
    (preferred !== 'gemini' && /^grok/i.test(request.model.trim()));
  const order: Array<'grok' | 'gemini'> = preferGrok
    ? ['grok', 'gemini']
    : ['gemini', 'grok'];

  const errors: string[] = [];
  for (const provider of order) {
    if (provider === 'grok' && !grokKey) continue;
    if (provider === 'gemini' && !geminiKey) continue;

    try {
      if (provider === 'grok') return await callGrok(request);
      return await callGemini(request);
    } catch (error) {
      const label = provider === 'grok' ? 'Grok' : 'Gemini';
      errors.push(`${label} 失敗：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new AltProviderError(
    'provider_error',
    errors.length > 0 ? errors.join('；') : '沒有可用的 LLM provider',
  );
}

const BATCH_GROK_MAX_TOKENS = 1800;
const GROK_IMAGE_DATA_URL_MAX_BYTES = 350_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function imageHostBlocked(status: number, detail: string): boolean {
  return (status === 400 || status === 403 || status === 422)
    && /image|download|fetch/i.test(detail);
}

async function inlineImageDataUrls(urls: readonly string[]): Promise<string[]> {
  const dataUrls: string[] = [];
  for (const url of urls) {
    if (!/^https:\/\//i.test(url)) continue;
    try {
      const fetched = await fetchImageBytes(url);
      if (fetched.bytes.byteLength > GROK_IMAGE_DATA_URL_MAX_BYTES) continue;
      dataUrls.push(`data:${fetched.mimeType};base64,${bytesToBase64(fetched.bytes)}`);
    } catch (error) {
      console.warn(
        '[alt-pilot] GrokBot image inline skipped:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }
  return dataUrls;
}

async function callGrokBatch(request: BatchVisionRequest): Promise<ProviderResult> {
  const apiKey = (Deno.env.get('XAI_API_KEY') || Deno.env.get('GROK_API_KEY') || '').trim();
  if (!apiKey) throw new AltProviderError('provider_not_configured', 'XAI_API_KEY 未設定', 503);

  const model = resolveAltGrokModel(
    (Deno.env.get('GROK_MODEL') || '').trim() ||
      pickProviderModel('grok', request.model, request.fallbackModel, DEFAULT_GROK_MODEL),
  );

  const validUrls = (request.imageUrls || [])
    .map((url) => String(url || '').trim())
    .filter((url) => /^https:\/\//i.test(url) || /^data:image\//i.test(url))
    .slice(0, 6);

  const sendOnce = async (imageUrlsForCall: readonly string[]): Promise<Response> => {
    const userContent =
      imageUrlsForCall.length > 0
        ? [
            { type: 'text', text: request.user },
            ...imageUrlsForCall.map((url) => ({
              type: 'image_url',
              image_url: { url, detail: 'low' },
            })),
          ]
        : request.user;

    return await fetchWithAiUsage(
      'https://api.x.ai/v1/chat/completions',
      {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          reasoning_effort: 'low',
          max_tokens: request.maxTokens && request.maxTokens > 0 ? request.maxTokens : BATCH_GROK_MAX_TOKENS,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: userContent },
          ],
        }),
      },
      { feature: 'alt-pilot', operation: 'grokbot_batch_generate', provider: 'grok', model },
    );
  };

  let response: Response;
  try {
    response = await sendOnce(validUrls);
    if (!response.ok && validUrls.some((url) => /^https:\/\//i.test(url))) {
      const detail = await response.clone().text().catch(() => '');
      // xAI 抓不到客戶圖片時，改由我們下載後以 data URL 再交給 GrokBot。
      if (imageHostBlocked(response.status, detail)) {
        const inlined = await inlineImageDataUrls(validUrls);
        if (inlined.length > 0) response = await sendOnce(inlined);
      }
    }
  } catch (error) {
    throw new AltProviderError(
      'provider_error',
      `GrokBot 連線失敗：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AltProviderError(
      'provider_error',
      `GrokBot (${model}) HTTP ${response.status}${detail ? `：${detail.slice(0, 200)}` : ''}`,
      response.status,
    );
  }

  const payload = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;

  const rawContent = payload?.choices?.[0]?.message?.content;
  const text = Array.isArray(rawContent)
    ? rawContent.map((part) => part.text || '').join('').trim()
    : String(rawContent || '').trim();

  if (!text) throw new AltProviderError('provider_empty', `GrokBot (${model}) 回傳空白`);

  return {
    text,
    provider: 'grokbot',
    model,
    tokensIn: asNumber(payload?.usage?.prompt_tokens),
    tokensOut: asNumber(payload?.usage?.completion_tokens),
    costUsd: 0,
  };
}

/**
 * GrokBot 批次多圖合成。生成結果只接受 Grok，不改由 Gemini 或 DeepSeek 完成。
 */
export async function generateGrokbotBatch(request: BatchVisionRequest): Promise<ProviderResult> {
  const grokKey = (Deno.env.get('XAI_API_KEY') || Deno.env.get('GROK_API_KEY') || '').trim();
  if (!grokKey) {
    throw new AltProviderError(
      'provider_not_configured',
      '未設定 XAI_API_KEY（GrokBot），無法生成 ALT。',
      503,
    );
  }
  return await callGrokBatch(request);
}

/**
 * Step 1：極輕量看圖抽 2–6 字短種子詞。
 * 圖片 URL 被 xAI 拒絕時，沿用 `callGrokBatch` 的 inline base64 重試。
 */
export async function extractGrokbotVisualSeeds(request: BatchVisionRequest): Promise<ProviderResult> {
  return await generateGrokbotBatch({
    ...request,
    maxTokens: request.maxTokens && request.maxTokens > 0 ? request.maxTokens : 350,
  });
}

function payloadIncludesWebSearchCall(value: unknown, depth = 0): boolean {
  if (depth > 8 || value == null) return false;
  if (Array.isArray(value)) return value.some((item) => payloadIncludesWebSearchCall(item, depth + 1));
  if (typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const type = String(record.type || '');
  if (type === 'web_search_call') return true;
  return Object.entries(record).some(([key, item]) => {
    if (key === 'tools' || key === 'input') return false;
    return payloadIncludesWebSearchCall(item, depth + 1);
  });
}

function collectResponseText(value: unknown, bucket: string[], depth = 0): void {
  if (depth > 8 || value == null) return;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text) bucket.push(text);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectResponseText(item, bucket, depth + 1);
    return;
  }
  if (typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  for (const key of ['text', 'output_text', 'content', 'output', 'message']) {
    if (key in record) collectResponseText(record[key], bucket, depth + 1);
  }
}

function termsFromResponseText(chunks: readonly string[]): string[] {
  const terms: string[] = [];
  const push = (value: string) => {
    const clean = value.replace(/^[\s\-*•\d.、]+/, '').trim();
    if (clean && !terms.includes(clean)) terms.push(clean);
  };
  for (const chunk of chunks) {
    const start = chunk.indexOf('{');
    const end = chunk.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(chunk.slice(start, end + 1)) as { terms?: unknown };
        if (Array.isArray(parsed.terms)) {
          for (const term of parsed.terms) push(String(term || ''));
        }
      } catch {
        // 不是 JSON 時改抓行文字
      }
    }
    if (terms.length > 0) continue;
    for (const line of chunk.split(/\n+/)) push(line);
  }
  return terms.slice(0, 8);
}

/**
 * xAI `/v1/responses` 的 web_search 備援。回應裡沒有 `web_search_call` 就整段丟棄。
 */
function webSearchPrompt(seeds: readonly string[]): string {
  const topics = seeds.map((seed) => `「${seed}」`).join('、');
  return [
    `用一次網路搜尋，找出香港同行網站上與${topics}同類圖片常用的 ALT 詞彙，以及香港買家還會搜尋的商業短詞。`,
    '只准參考香港來源：.hk 網域，或明確以香港市場為主的公司網站。',
    '不要引用英國、美國、澳洲、加拿大、內地或台灣網站，也不要用國際連鎖店、外國品牌或外國零售商（例如 Bunnings、IKEA 全球站、Houzz）的用語。',
    '排除論壇、字典、負面與圖庫詞。只回傳 JSON：{"terms":["短詞"]}',
  ].join('');
}

async function searchViaXaiResponsesOnce(
  query: string,
  model: string,
  apiKey: string,
): Promise<{ terms: string[]; status: number; note: string }> {
  let response: Response;
  try {
    response = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST',
      signal: AbortSignal.timeout(22_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        input: [{
          role: 'user',
          content: query,
        }],
        tools: [{ type: 'web_search' }],
      }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { terms: [], status: 0, note: message.slice(0, 120) };
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    let note = `http_${response.status}`;
    try {
      const parsed = JSON.parse(detail) as { error?: { message?: string } | string };
      const message = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message;
      if (message) note = String(message).replace(/[A-Za-z0-9_\-]{16,}/g, '').slice(0, 140);
    } catch {
      note = `http_${response.status}`;
    }
    return { terms: [], status: response.status, note: `${model}: ${note}` };
  }
  const payload = await response.json().catch(() => null);
  if (!payloadIncludesWebSearchCall(payload)) {
    return { terms: [], status: response.status, note: `${model}: missing_web_search_call` };
  }
  const chunks: string[] = [];
  collectResponseText(payload, chunks);
  return { terms: termsFromResponseText(chunks), status: response.status, note: model };
}

export async function searchViaXaiResponsesWebSearch(
  query: string | readonly string[],
  model = 'grok-4.5',
): Promise<{ terms: string[]; status: number; note: string }> {
  const apiKey = (Deno.env.get('XAI_API_KEY') || Deno.env.get('GROK_API_KEY') || '').trim();
  const seeds = (Array.isArray(query) ? query : [query])
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .slice(0, 3);
  if (!apiKey || seeds.length === 0) return { terms: [], status: 0, note: 'unset' };
  const models = [...new Set([model, 'grok-4.5', 'grok-4.3'].filter(Boolean))];
  let last: { terms: string[]; status: number; note: string } = { terms: [], status: 0, note: 'unset' };
  const prompt = webSearchPrompt(seeds);
  for (const candidate of models) {
    last = await searchViaXaiResponsesOnce(prompt, candidate, apiKey);
    if (last.status !== 404) return last;
  }
  return last;
}
