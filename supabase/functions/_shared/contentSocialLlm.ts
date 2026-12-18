import { fetchWithAiUsage } from "./ai-usage.ts";
import { geminiApiKeys, geminiAuthOrBillingFailure } from "./geminiKeys.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { sameHeadline, type ComposedLongform } from "../../../src/lib/contentSocialGenerate.ts";
import {
  extractJsonObject,
  parseSocialPromotionPlan,
  promotionPromptLines,
  type PromotionContext,
  type SocialPromotionPlan,
} from "../../../src/lib/contentSocialPromotion.ts";
import {
  articleLengthShortfall,
  buildGenerationPrompt,
  isValidGeneratedArticle,
  parseGeneratedArticle,
} from "../../../src/lib/contentGenerate.ts";
import type { ContentBrief, ContentLlmUsageInfo } from "../../../src/lib/contentTypes.ts";
import {
  buildImagePromptInstruction,
  imagePromptCopiesSource,
  imagePromptCopyGuard,
  type ImagePromptContext,
} from "../../../src/lib/contentImagePlacement.ts";
import { GEMINI_4_MODEL } from "../../../src/lib/llmProviderOrder.ts";

function stripHttpUrls(text: string): string {
  return (text || "")
    .replace(/https?:\/\/[^\s<>"'）】]+/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * 社媒文案 · Gemini 生成封裝
 *
 * 社媒自動化營運只用 Gemini，不走 Grok。
 * 一次呼叫同時產「長文 + 各平台導流」；解析失敗由呼叫端退回模板。
 */

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
/** 社媒產稿固定 Gemini 4 Hydrogen。環境變數裡的其他型號不改變這條路徑。 */
const DEFAULT_MODEL = GEMINI_4_MODEL;
const DEFAULT_TIMEOUT_MS = 60_000;

export class SocialLlmError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "SocialLlmError";
    this.code = code;
  }
}

export function grokConfigured(): boolean {
  return Boolean((Deno.env.get("GEMINI_API_KEY") || "").trim());
}

export function grokModel(): string {
  return DEFAULT_MODEL;
}

// ============================================================
// 推廣連結落地頁分析
// ============================================================

export interface PromotionLandingInput {
  url: string;
  title: string;
  description: string;
  /** 已抽取的正文純文字（呼叫端負責截斷） */
  text: string;
}

export interface PromotionLandingAnalysis {
  plan: SocialPromotionPlan;
  usage: { model: string; tokens_in: number; tokens_out: number };
}

const PROMOTION_SYSTEM_RULES = [
  "你是香港美妝時尚媒體的內容策略師，負責把一個推廣連結自然地放進文章與社媒文案。",
  "只根據提供的落地頁資料判斷，不要虛構療效、價格、優惠、名人或醫學聲稱。",
  "全文使用香港書面語；不要用簡體字、台灣用語或內地網感用語。",
  "不要寫「按此」、「點擊這裡」、「立即購買」這類空泛錨文字；錨文字要具體、4–12 字。",
  "只回傳 JSON，不要 markdown 圍欄，不要解釋。",
].join("\n");

function buildPromotionPrompt(input: PromotionLandingInput): string {
  const pageText = (input.text || "").replace(/\s+/g, " ").trim().slice(0, 6_000);
  return [
    PROMOTION_SYSTEM_RULES,
    "",
    "## 推廣連結",
    input.url,
    "",
    "## 落地頁資料",
    input.title ? `頁面標題：${input.title}` : "頁面標題：（沒有）",
    input.description ? `頁面描述：${input.description}` : "頁面描述：（沒有）",
    "頁面正文：",
    pageText || "（沒有可讀正文，只能按標題與描述判斷）",
    "",
    "## 回傳格式",
    JSON.stringify(
      {
        summary: "一兩句說明這個落地頁是甚麼",
        offer: "主角產品／服務／優惠（沒有就寫空字串）",
        audience: "適合的讀者",
        anchor_text: "建議錨文字，4–12 字",
        angle: "如何自然接進一篇美容／時尚文章，避免硬銷",
        key_points: ["3–5 個只存在於落地頁的重點"],
        suggested_placement: "lead | body | cta | related",
        avoid: ["不應該寫進文章的內容，例如療效保證、競品比較"],
      },
      null,
      2,
    ),
  ].join("\n");
}

/**
 * 分析推廣連結落地頁，產生可重用的插入計畫。
 * 失敗一律丟 SocialLlmError，由 content-social 統一轉成 API 錯誤。
 */
export async function analyzePromotionLandingPage(
  input: PromotionLandingInput,
  timeoutMs = 35_000,
): Promise<PromotionLandingAnalysis> {
  if (!grokConfigured()) {
    throw new SocialLlmError("llm_not_configured", "缺少 GEMINI_API_KEY，無法分析推廣連結");
  }
  const model = grokModel();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const result = await postGemini({
      model,
      prompt: buildPromotionPrompt(input),
      temperature: 0.2,
      maxOutputTokens: 1_200,
      signal: controller.signal,
      operation: "analyze_promotion",
      thinking: false,
    });
    if (!result.ok) {
      throw new SocialLlmError(
        "promotion_llm_failed",
        `推廣連結分析失敗（HTTP ${result.status}）`,
      );
    }
    const parsed = extractJsonObject(result.text);
    const plan = parseSocialPromotionPlan(parsed);
    if (!plan) {
      throw new SocialLlmError("promotion_plan_invalid", "模型回傳的推廣計畫格式不正確");
    }
    return {
      plan,
      usage: { model, tokens_in: result.tokensIn, tokens_out: result.tokensOut },
    };
  } catch (error) {
    if (error instanceof SocialLlmError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new SocialLlmError("promotion_timeout", `推廣連結分析逾時（${timeoutMs}ms）`);
    }
    throw new SocialLlmError(
      "promotion_analysis_failed",
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    clearTimeout(timer);
  }
}

function apiKey(): string {
  // 社媒自動營運專用 key；其他功能的 GEMINI_API_KEY 不受影響。
  return (
    (Deno.env.get("GEMINI_SOCIAL_API_KEY") || "").trim()
    || (Deno.env.get("GEMINI_API_KEY") || "").trim()
  );
}

function socialTextModels(): string[] {
  return [DEFAULT_MODEL];
}

function modelIsBusy(status: number): boolean {
  return status === 404 || status === 429 || status === 500 || status === 503;
}

function resolveSocialModel(override?: string | null): string {
  const raw = (override || "").trim();
  if (raw === DEFAULT_MODEL) return DEFAULT_MODEL;
  return grokModel();
}

async function postGemini(params: {
  model: string;
  prompt: string;
  temperature: number;
  maxOutputTokens: number;
  signal: AbortSignal;
  operation: string;
  /** 部分新模型不接受 thinkingBudget，傳 false 就不要帶這個欄位。 */
  thinking?: boolean;
}): Promise<{ ok: boolean; status: number; text: string; raw: string; tokensIn: number; tokensOut: number }> {
  const keys = geminiApiKeys("social");
  if (keys.length === 0) {
    return { ok: false, status: 0, text: "", raw: "缺少 Gemini API key", tokensIn: 0, tokensOut: 0 };
  }
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: params.prompt }] }],
    generationConfig: {
      temperature: params.temperature,
      maxOutputTokens: params.maxOutputTokens,
      responseMimeType: "application/json",
      ...(params.thinking === false ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
    },
  });
  let last = { ok: false, status: 0, text: "", raw: "", tokensIn: 0, tokensOut: 0 };
  for (let index = 0; index < keys.length; index += 1) {
    const response = await fetchWithAiUsage(
      `${ENDPOINT}/${encodeURIComponent(params.model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": keys[index],
        },
        body,
        signal: params.signal,
      },
      {
        feature: "content-automation",
        operation: params.operation,
        provider: "gemini",
        model: params.model,
      },
    );
    const raw = await response.text();
    let text = "";
    let tokensIn = 0;
    let tokensOut = 0;
    try {
      const payload = JSON.parse(raw) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
        usage_metadata?: { prompt_token_count?: number; candidates_token_count?: number; thoughts_token_count?: number };
      };
      const meta = payload.usageMetadata;
      const snake = payload.usage_metadata;
      text = (payload.candidates?.[0]?.content?.parts ?? []).map((part) => part.text || "").join("").trim();
      tokensIn = Number(meta?.promptTokenCount ?? snake?.prompt_token_count) || 0;
      tokensOut = (Number(meta?.candidatesTokenCount ?? snake?.candidates_token_count) || 0)
        + (Number(meta?.thoughtsTokenCount ?? snake?.thoughts_token_count) || 0);
    } catch {
      text = "";
    }
    last = { ok: response.ok, status: response.status, text, raw, tokensIn, tokensOut };
    if (last.ok || !geminiAuthOrBillingFailure(response.status) || index === keys.length - 1) return last;
    console.warn(`[content-social] Gemini HTTP ${response.status}，改試下一把 API key`);
  }
  return last;
}

export interface SocialLlmInput {
  eventTitle: string;
  eventSummary?: string | null;
  eventUrl?: string | null;
  groupName?: string | null;
  platforms: string[];
  timeoutMs?: number;
  /** 覆寫模型。預設 Gemini 4 Hydrogen；grok 型號會被忽略。 */
  model?: string;
  /** 覆寫輸出上限（推理型模型太大會很慢） */
  maxTokens?: number;
  /**
   * 重新生成（審核工作室「內容重新生成」）。
   * 只有 true 才會在 prompt 加入「換角度、換標題與段落結構」的要求；
   * 初始產稿（create_event）不傳，維持原本 prompt 不變。
   */
  regenerate?: boolean;
  /** 這次重新生成的編輯方向（可選，最多 200 字） */
  direction?: string;
  /** 品牌組推廣連結與落地頁分析計畫 */
  promotion?: PromotionContext | null;
}

export interface SocialLlmResult {
  longform: ComposedLongform;
  /** platform → 導流文案（同平台多帳號共用） */
  copies: Record<string, string>;
  usage: { model: string; tokens_in: number; tokens_out: number };
}

const PLATFORM_RULES: Record<string, string> = {
  instagram: "Instagram：香港書面語，首句點出重點，3–5 個短句，emoji 少而準（✨👉），最後 5 個 hashtag。可在一處使用英文術語。",
  threads: "Threads：香港書面語，兩句內說完，加一條可以回答的問題，1–2 個 hashtag。不要寫成對話。",
  facebook: "Facebook：香港書面語，兩個完整段落，說明文章處理什麼問題，不要放任何網址，2–3 個 hashtag。",
  xiaohongshu: "小紅書：香港書面語，不要簡體，不要「姊妹們」；🔥 開頭，1️⃣2️⃣3️⃣ 分點，5–6 個 hashtag。",
  youtube: "YouTube：香港書面語描述欄，兩段，寫清這一集的重點。",
  other: "其他平台：香港書面語，兩個短段，加 2 個 hashtag。",
};

const HK_WRITTEN_RULES = [
  "全文使用香港書面語。句子要完整，語氣像時尚雜誌編輯部的定稿，不是聊天，也不是口播。",
  "保留粵語地區的用詞和節奏，但不要用口語字：唔、咗、冇、啲、喺、嚟、咁、嗰、乜、點解、我哋、你哋、呢個。書面用「的、是、在、這、先、再、可以、需要」。",
  "不要寫成台灣或內地書面語。避免：軟件寫成軟體、質素寫成品質、網絡寫成網路、短片寫成影片、信息、視頻、質量。",
  "在確實需要的位置加入少量英文業內用詞，例如 base、glow、finish、look、texture，像雜誌正文裡的術語。不要每句都夾英文，不要把整段改成英文，也不要把中文改寫成口號。",
  "品牌名、人名、產品名保持原樣。",
  "標題必須改寫：不可照抄熱點原題，不可只加前綴、括號、標點或新聞來源名。標題與各平台文案都不可整句包含熱點原題。",
  "不要在標題或文案貼上任何網址，也不要寫新聞媒體名稱當作出處。主站連結由系統在文章上線後補上。",
  "標題是讀者看到的新聞標題，不可出現「編輯室」「編輯部」「改寫」等內部字眼；不要自稱編輯部，也不要說明是改寫。",
].join("\n");

/** 模板／模型都不應把內部編輯字眼寫進讀者看到的標題。 */
const META_TITLE_LABEL = /編輯室改寫|編輯部(?:如何看|點睇|觀點)/u;

/**
 * 診斷用：列出 Gemini 可用模型（順便驗證 key 與網路）。
 * 只回傳 id 與耗時，不洩漏任何憑證。
 */
export async function listGrokModels(
  timeoutMs = 20_000,
  keyOverride?: string,
): Promise<{ status: number; elapsed_ms: number; models: string[]; error?: string }> {
  const key = (keyOverride || apiKey()).trim();
  const startedAt = Date.now();
  if (!key) {
    return { status: 0, elapsed_ms: 0, models: [], error: "缺少 GEMINI_API_KEY" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${ENDPOINT}?pageSize=100`, {
      headers: { "x-goog-api-key": key },
      signal: controller.signal,
    });
    const text = await response.text();
    let models: string[] = [];
    try {
      const payload = JSON.parse(text) as { models?: { name?: string }[] };
      models = (payload.models ?? [])
        .map((item) => String(item.name ?? "").replace(/^models\//, ""))
        .filter(Boolean)
        .sort();
    } catch {
      // 讓呼叫端看到原始錯誤
    }
    return {
      status: response.status,
      elapsed_ms: Date.now() - startedAt,
      models,
      ...(response.ok ? {} : { error: text.slice(0, 300) }),
    };
  } catch (error) {
    return {
      status: 0,
      elapsed_ms: Date.now() - startedAt,
      models: [],
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

const IMAGE_NAME = /image|imagen|banana|veo|imagine|flux|aurora/i;

export async function listImageModels(timeoutMs = 20_000): Promise<{
  gemini: { id: string; note: string }[];
  xai: { id: string; note: string }[];
  xai_ids: string[];
  gemini_status: number;
  xai_status: number;
  xai_configured: boolean;
  error?: string;
}> {
  const started = Date.now();
  const remaining = () => timeoutMs - (Date.now() - started);
  const gemini: { id: string; note: string }[] = [];
  let geminiStatus = 0;
  let pageToken = "";
  const geminiKey = apiKey();
  if (geminiKey) {
    for (let page = 0; page < 4 && remaining() > 2_000; page += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining());
      try {
        const url = new URL(ENDPOINT);
        url.searchParams.set("pageSize", "100");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const response = await fetch(url, { headers: { "x-goog-api-key": geminiKey }, signal: controller.signal });
        geminiStatus = response.status;
        const payload = await response.json().catch(() => ({})) as {
          models?: { name?: string; displayName?: string; description?: string; supportedGenerationMethods?: string[] }[];
          nextPageToken?: string;
        };
        for (const item of payload.models ?? []) {
          const id = String(item.name ?? "").replace(/^models\//, "");
          const methods = (item.supportedGenerationMethods ?? []).join(",");
          const note = `${item.displayName || ""} ${item.description || ""} ${methods}`.replace(/\s+/g, " ").trim();
          if (IMAGE_NAME.test(id) || IMAGE_NAME.test(note) || /generateImages|predict/i.test(methods)) {
            gemini.push({ id, note: note.slice(0, 140) });
          }
        }
        pageToken = payload.nextPageToken || "";
        if (!pageToken) break;
      } catch {
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }
  const xaiKey = (Deno.env.get("XAI_API_KEY") || Deno.env.get("GROK_API_KEY") || "").trim();
  const xai: { id: string; note: string }[] = [];
  const xaiIds: string[] = [];
  let xaiStatus = 0;
  if (xaiKey && remaining() > 2_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining());
    try {
      const response = await fetch("https://api.x.ai/v1/models", {
        headers: { Authorization: `Bearer ${xaiKey}` },
        signal: controller.signal,
      });
      xaiStatus = response.status;
      const payload = await response.json().catch(() => ({})) as {
        data?: { id?: string; owned_by?: string }[];
        models?: { id?: string; name?: string }[];
      };
      const rows = payload.data ?? payload.models ?? [];
      for (const item of rows) {
        const id = String(item.id ?? (item as { name?: string }).name ?? "");
        if (!id) continue;
        xaiIds.push(id);
        if (IMAGE_NAME.test(id)) xai.push({ id, note: "" });
      }
    } catch {
      xaiStatus = 0;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    gemini,
    xai,
    xai_ids: xaiIds,
    gemini_status: geminiStatus,
    xai_status: xaiStatus,
    xai_configured: Boolean(xaiKey),
  };
}

function buildPrompt(input: SocialLlmInput): string {
  const platforms = [...new Set(input.platforms.filter(Boolean))];
  const direction = (input.direction || "").replace(/\s+/g, " ").trim().slice(0, 200);
  const copySpec = platforms
    .map((platform) => `  "${platform}": "${PLATFORM_RULES[platform] || PLATFORM_RULES.other}"`)
    .join(",\n");

  return [
    "你是香港美妝時尚媒體的編輯。請用香港書面語為以下熱點寫一篇文章，並為每個平台寫一段導流文案。",
    "",
    "## 熱點",
    `標題：${input.eventTitle}`,
    input.eventSummary ? `摘要：${input.eventSummary}` : "（沒有摘要，請按標題自行判斷重點）",
    input.groupName ? `品牌組：${input.groupName}` : "",
    "",
    ...(input.regenerate
      ? [
          "## 這次是重新生成",
          "請換一個切入角度、標題與段落結構重寫；標題與各平台文案都要和上一版不同，不要沿用上一版的段落標題。",
          direction ? `編輯指定方向：${direction}` : "",
          "",
        ]
      : []),
    "## 語言與標題",
    HK_WRITTEN_RULES,
    "",
    "## 文章要求",
    "- 香港書面語，句子完整、具體，不要口語，也不要台灣或內地用語",
    "- 只有一個 H1（不要在 body_md 內），正文用 Markdown，**5–6 個 H2 小節**",
    "- 每節 3–5 段，每段 60–110 字；總字數 1400–2000 字（低於 1400 字視為不合格，寫足篇幅才可收尾）",
    "- 每個小節各自完整：一個重點、具體細節、可執行建議；不要為湊字數重複同一句話",
    "- 不要在正文插入圖片或圖片佔位符；配圖由系統統一處理",
    "- 具體、可執行；不要編造醫療療效、不要用「最」「保證」「第一」等絕對化宣稱",
    "- 不要輸出 JSON 以外的任何文字",
    "",
    "## 每個平台導流文案的要求",
    copySpec,
    "每個平台 80–180 字，必須自然、可直接貼上；同平台多個帳號會共用同一份，所以不要提到具體帳號名。",
    "",
    ...(input.promotion?.url
      ? [
          ...promotionPromptLines(input.promotion),
          "推廣連結優先於上面的平台規則（包括 Facebook 的『不要放網址』）：每個平台文案都要自然帶一次這個連結。",
          "",
        ]
      : []),
    "## 輸出 JSON（嚴格照這個 schema，不要 markdown 圍欄）",
    JSON.stringify(
      {
        title: "改寫後的香港書面語標題，10–40 字，不可與熱點原題相同，不可出現「編輯室」「編輯部」「改寫」等內部字眼",
        excerpt: "摘要 80–140 字",
        body_md: "## 小節一\\n\\n內容…（共 5–6 個 H2，全篇 1400–2000 字）",
        hashtags: ["3–6 個 hashtag，不含 #"],
        copies: Object.fromEntries(platforms.map((platform) => [platform, "該平台文案"])),
      },
      null,
      2,
    ),
  ]
    .filter((line) => line !== "")
    .join("\n");
}

function extractJson(raw: string): unknown {
  const trimmed = (raw || "").trim();
  if (!trimmed) throw new SocialLlmError("empty", "Gemini 沒有回傳內容");
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new SocialLlmError("bad_json", `Gemini 輸出不是合法 JSON：${candidate.slice(0, 120)}`);
  }
}

/**
 * 判斷兩則新聞的關係（AIHOT 式聚簇的「模型判斷」步驟）。
 *
 * 為什麼不是 Yes/No：實測（AIHOT）二元問法在「同一件事」上拒絕掉近一半真配對；
 * 改成四種關係 + 信心度後，才分得清「同一次發生／直接進展／不同事／綜合稿」。
 *
 * 關係定義與判斷方法移植自 AIHOT `industry/prompts/group-definitions.md`／`group-method.md`。
 */
export const EVENT_RELATIONS = [
  'SAME_OCCURRENCE',
  'SAME_STORY',
  'UNRELATED',
  'ROUNDUP',
] as const;
export type EventRelation = (typeof EVENT_RELATIONS)[number];

/** 只有這兩種關係算「同一件事」；ROUNDUP／UNRELATED 都不合併 */
export const SAME_EVENT_RELATIONS: readonly EventRelation[] = ['SAME_OCCURRENCE', 'SAME_STORY'];
/** 合併需要的信心度（AIHOT 的 TIE_MIN_CONFIDENCE） */
export const SAME_EVENT_MIN_CONFIDENCE = 0.75;

const RELATION_DEFINITIONS = [
  'SAME_OCCURRENCE（同一次發生）：同一個主體在同一時間對同一個具體對象做的同一件事。跨語言轉述、不同媒體的側重、細節多寡，不改變身份。同一場發布、同一判決、同一報告、同一場訪談、同一促銷／同一截止日期的重複宣傳，都算；但同一公司同一天的不同獨立發布要分開判斷。',
  'SAME_STORY（同一事件的不同進展）：不是同一次發生，但圍繞同一個具體發生有直接先後關係：預告與正式發布；發布與之後的上架、評測、實測、榜單、回應、後續披露。兩個各自獨立的新功能或新成績，不能只因為同一產品、同一週期就歸到同一事件。',
  'UNRELATED（不同的事）：不同產品或不同版本的兩次不同發布；同一公司同一天兩件不同事；同一話題的不同研究、不同觀點、不同事故；只是提到同一品牌或產品。教程、用法分享、個人觀點、營銷帖，除非明確針對候選那一次具體發生，否則都是 UNRELATED。',
  'ROUNDUP（綜合稿）：其中一方匯集多個獨立發生，把對方的事件當成多個條目之一（多話題盤點、日報、週報、大會回顧）。綜合稿與其中某個單事件報導不能合併。',
].join('\n');

const RELATION_METHOD = [
  '判斷方法：先看每篇是否實質報導了多個獨立發生，是綜合稿就先判 ROUNDUP；再各自用一句話說清楚「誰、對什麼、做了什麼、何時」，逐對比較。',
  '拿不准 SAME_OCCURRENCE 與 SAME_STORY 時問自己：如果兩篇都是真的，世界上是發生了一件事，還是先後發生了兩件有直接關係的事？',
].join('\n');

export interface EventRelationVerdict {
  relation: EventRelation;
  confidence: number;
  reason: string;
  usage: { model: string; tokens_in: number; tokens_out: number };
}

/**
 * 判斷兩則資料的關係。
 *
 * `pass = 'review'` 是 AIHOT 的「寫入前再讓模型覆核一遍」：用同一個模型、
 * 換一個更嚴格的視角，只決定「是否同一次發生／直接進展」。召回分數不夠高時才呼叫。
 */
export async function judgeEventRelation(input: {
  titleA: string;
  summaryA?: string | null;
  titleB: string;
  summaryB?: string | null;
  pass?: 'first' | 'review';
  model?: string;
  timeoutMs?: number;
}): Promise<EventRelationVerdict | null> {
  const key = apiKey();
  if (!key) return null;

  const model = resolveSocialModel(input.model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 20_000);
  const review = input.pass === 'review';
  const prompt = [
    review
      ? '你是新聞事件的覆核編輯。主編認為以下兩則可能是同一件事，請獨立重讀後再判斷一次。'
      : '你是新聞事件編輯。判斷以下兩則報導的關係：',
    '',
    RELATION_DEFINITIONS,
    '',
    RELATION_METHOD,
    review
      ? '覆核視角：把兩篇各自讀成「一次具體發生」。只有主體、對象、動作都對得上，或後一篇是前一篇的直接進展，才合併；只是同一品牌、同一話題、同一品類，一律 UNRELATED。'
      : '',
    '',
    `A：${input.titleA}`,
    input.summaryA ? `A 摘要：${String(input.summaryA).slice(0, 300)}` : '',
    `B：${input.titleB}`,
    input.summaryB ? `B 摘要：${String(input.summaryB).slice(0, 300)}` : '',
    '',
    '只輸出 JSON：{"relation":"SAME_OCCURRENCE|SAME_STORY|UNRELATED|ROUNDUP","confidence":0到1,"reason":"30 字內理由"}',
  ]
    .filter((line) => line !== '')
    .join('\n');

  try {
    const response = await postGemini({
      model,
      prompt: `你只輸出合法 JSON，不要加任何解釋或 markdown 圍欄。\n\n${prompt}`,
      temperature: 0,
      maxOutputTokens: 1024,
      signal: controller.signal,
      operation: review ? "social_dedupe_review" : "social_dedupe",
    });
    if (!response.ok) return null;
    const parsed = extractJson(response.text) as {
      relation?: unknown;
      confidence?: unknown;
      reason?: unknown;
    };
    const relation = String(parsed.relation ?? '').trim().toUpperCase();
    if (!(EVENT_RELATIONS as readonly string[]).includes(relation)) return null;
    const confidence = Number(parsed.confidence);
    return {
      relation: relation as EventRelation,
      confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0,
      reason: String(parsed.reason ?? '').slice(0, 120),
      usage: {
        model,
        tokens_in: response.tokensIn,
        tokens_out: response.tokensOut,
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 向後相容：舊呼叫端只要 Yes/No，這裡把四種關係收斂成同一個答案 */
export async function judgeSameEvent(input: {
  titleA: string;
  summaryA?: string | null;
  titleB: string;
  summaryB?: string | null;
  model?: string;
  timeoutMs?: number;
}): Promise<{
  same: boolean;
  reason: string;
  usage: { model: string; tokens_in: number; tokens_out: number };
} | null> {
  const verdict = await judgeEventRelation(input);
  if (!verdict) return null;
  return {
    same:
      SAME_EVENT_RELATIONS.includes(verdict.relation) &&
      verdict.confidence >= SAME_EVENT_MIN_CONFIDENCE,
    reason: verdict.reason,
    usage: verdict.usage,
  };
}

export interface SocialTopicScoreInput {
  id: string;
  title: string;
  summary?: string | null;
  heat?: number | null;
  source?: string | null;
}

function topicScoreModels(): string[] {
  return [DEFAULT_MODEL];
}

/**
 * 用 Gemini 為熱點評分（1–100）；只回傳 id → score。
 * 失敗拋 SocialLlmError；呼叫端可退回 heat/created_at 排序，不影響產稿。
 */
export async function scoreSocialTopics(
  events: readonly SocialTopicScoreInput[],
  timeoutMs = 15_000,
): Promise<Map<string, number>> {
  if (!apiKey()) throw new SocialLlmError("not_configured", "缺少社媒 Gemini API key");
  const list = events.slice(0, 20);
  if (list.length === 0) return new Map();

  const prompt = [
    "你是繁體中文（香港）媒體的內容總編。請為以下熱點評分 0–100。",
    "評分考慮：與香港讀者的相關度、新聞價值與時效、標題可發揮度與點擊潛力、品牌安全與事實可核實性。",
    "只回傳 JSON：{\"scores\":[{\"id\":\"...\",\"score\":87}]}；不要 markdown，不要解釋。",
    "熱點：",
    ...list.map((event) =>
      `- id: ${event.id} | 標題：${(event.title || "").slice(0, 200)} | 摘要：${(event.summary || "").slice(0, 160)} | 熱度：${Number(event.heat) || 0} | 來源：${event.source || "manual"}`,
    ),
  ].join("\n");

  const allowed = new Set(list.map((event) => event.id));
  let lastError: SocialLlmError | null = null;

  for (const model of topicScoreModels()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await postGemini({
        model,
        prompt,
        temperature: 0.1,
        maxOutputTokens: 2_000,
        signal: controller.signal,
        operation: "social_topic_score",
        thinking: false,
      });
      if (!response.ok) {
        const error = new SocialLlmError(
          `http_${response.status}`,
          `Gemini 話題評分失敗：${response.raw.slice(0, 160)}`,
        );
        lastError = error;
        if (modelIsBusy(response.status)) continue;
        throw error;
      }
      const payload = extractJson(response.text) as
        | { scores?: unknown }
        | unknown[];
      const rawRows = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as { scores?: unknown }).scores)
          ? ((payload as { scores: unknown[] }).scores)
          : [];
      const scores = new Map<string, number>();
      for (const row of rawRows) {
        if (!row || typeof row !== "object") continue;
        const item = row as { id?: unknown; score?: unknown };
        const id = typeof item.id === "string" ? item.id : "";
        const score = Math.round(Number(item.score));
        if (!allowed.has(id) || !Number.isFinite(score)) continue;
        scores.set(id, Math.max(1, Math.min(100, score)));
      }
      if (scores.size === 0) {
        lastError = new SocialLlmError("invalid_scores", "Gemini 沒有回傳有效話題分數");
        continue;
      }
      return scores;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        lastError = new SocialLlmError("timeout", "Gemini 話題評分逾時");
        continue;
      }
      if (error instanceof SocialLlmError) {
        lastError = error;
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SocialLlmError("score_failed", "Gemini 話題評分失敗");
}

export interface GroupRelevanceProfile {
  id: string;
  name: string;
  primaryTag?: string | null;
  groupTags?: readonly string[];
  includeKeywords?: readonly string[];
  excludeKeywords?: readonly string[];
  angleNote?: string | null;
  exampleUrls?: readonly string[];
}

export interface EventRelevanceInput {
  id: string;
  title: string;
  summary?: string | null;
}

/**
 * 一次為「熱點 × 賬號分組」打相關度。超過 8×4 會拆批，避免回覆被截斷。
 * 回傳 key = `${eventId}\t${groupId}`。
 */
export async function scoreEventsForGroups(
  events: readonly EventRelevanceInput[],
  groups: readonly GroupRelevanceProfile[],
  timeoutMs = 20_000,
): Promise<Map<string, { relevance: number; reason: string }>> {
  if (!apiKey()) throw new SocialLlmError("not_configured", "缺少社媒 Gemini API key");
  // 一次評太多格會把 JSON 截斷，沒回來的格子會被誤當成不相關。拆成小批。
  if (events.length > 8 || groups.length > 4) {
    const scores = new Map<string, { relevance: number; reason: string }>();
    const started = Date.now();
    for (let eventIndex = 0; eventIndex < events.length; eventIndex += 8) {
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 4) {
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining < 3_000) return scores;
        const part = await scoreEventsForGroups(
          events.slice(eventIndex, eventIndex + 8),
          groups.slice(groupIndex, groupIndex + 4),
          remaining,
        );
        for (const [key, value] of part) scores.set(key, value);
      }
    }
    return scores;
  }
  const list = events.slice(0, 8);
  const profiles = groups.slice(0, 4);
  if (list.length === 0 || profiles.length === 0) return new Map();

  const allowedEvents = new Set(list.map((event) => event.id));
  const allowedGroups = new Set(profiles.map((group) => group.id));
  const prompt = [
    "你是繁體中文（香港）媒體的選題編輯。請為每一個「熱點 × 賬號分組」評估相關度 0–100。",
    "只看這個分組的主題畫像（主站標籤、自訂標籤、必含詞、排除詞、受眾切角、範例），不要假設所有分組都是美妝。",
    "品牌不安全、明顯離題、或命中排除詞時，相關度必須低於 40，並在理由說明。",
    "理由用一句繁體中文（香港），30 字以內。",
    "只回傳 JSON：{\"cells\":[{\"event_id\":\"...\",\"group_id\":\"...\",\"relevance\":80,\"reason\":\"...\"}]}",
    "不要 markdown。",
    "分組：",
    ...profiles.map((group) =>
      [
        `- group_id: ${group.id}`,
        `名稱：${group.name}`,
        `主站標籤：${group.primaryTag || "（無）"}`,
        `自訂標籤：${(group.groupTags ?? []).join("、") || "（無）"}`,
        `必含詞：${(group.includeKeywords ?? []).join("、") || "（無）"}`,
        `排除詞：${(group.excludeKeywords ?? []).join("、") || "（無）"}`,
        `受眾切角：${(group.angleNote || "（無）").slice(0, 160)}`,
        `範例：${(group.exampleUrls ?? []).slice(0, 3).join(" ") || "（無）"}`,
      ].join(" | "),
    ),
    "熱點：",
    ...list.map((event) =>
      `- event_id: ${event.id} | 標題：${(event.title || "").slice(0, 180)} | 摘要：${(event.summary || "").slice(0, 180)}`,
    ),
  ].join("\n");

  let lastError: SocialLlmError | null = null;
  for (const model of topicScoreModels()) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await postGemini({
        model,
        prompt,
        temperature: 0.1,
        maxOutputTokens: 4_096,
        signal: controller.signal,
        operation: "social_group_relevance",
        thinking: false,
      });
      if (!response.ok) {
        const error = new SocialLlmError(
          `http_${response.status}`,
          `Gemini 分組相關度評分失敗：${response.raw.slice(0, 160)}`,
        );
        lastError = error;
        if (modelIsBusy(response.status)) continue;
        throw error;
      }
      const payload = extractJson(response.text) as { cells?: unknown } | unknown[];
      const rawRows = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as { cells?: unknown }).cells)
          ? ((payload as { cells: unknown[] }).cells)
          : [];
      const scores = new Map<string, { relevance: number; reason: string }>();
      for (const row of rawRows) {
        if (!row || typeof row !== "object") continue;
        const item = row as {
          event_id?: unknown;
          group_id?: unknown;
          relevance?: unknown;
          reason?: unknown;
        };
        const eventId = typeof item.event_id === "string" ? item.event_id : "";
        const groupId = typeof item.group_id === "string" ? item.group_id : "";
        const relevance = Math.round(Number(item.relevance));
        if (!allowedEvents.has(eventId) || !allowedGroups.has(groupId) || !Number.isFinite(relevance)) {
          continue;
        }
        const reason = typeof item.reason === "string" ? item.reason.trim().slice(0, 80) : "";
        scores.set(`${eventId}\t${groupId}`, {
          relevance: Math.max(0, Math.min(100, relevance)),
          reason,
        });
      }
      if (scores.size === 0) {
        lastError = new SocialLlmError("invalid_scores", "Gemini 沒有回傳有效的分組相關度");
        continue;
      }
      return scores;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        lastError = new SocialLlmError("timeout", "Gemini 分組相關度評分逾時");
        continue;
      }
      if (error instanceof SocialLlmError) {
        lastError = error;
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new SocialLlmError("score_failed", "Gemini 分組相關度評分失敗");
}

/**
 * 用 Gemini 產生一批內容。失敗一律拋 SocialLlmError，由呼叫端 fallback 模板。
 */
export async function composeWithGrok(input: SocialLlmInput): Promise<SocialLlmResult> {
  const key = apiKey();
  if (!key) throw new SocialLlmError("not_configured", "缺少 GEMINI_API_KEY");

  const models = socialTextModels();
  const basePrompt = `你只輸出合法 JSON，不要加任何解釋或 markdown 圍欄。\n\n${buildPrompt(input)}`;
  const budget = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const started = Date.now();
  let lastError: SocialLlmError | null = null;

  for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
    const model = models[modelIndex];
    const remaining = budget - (Date.now() - started);
    if (remaining < 8_000) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 36_000));
    let extra = "";
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await postGemini({
          model,
          prompt: extra ? `${basePrompt}\n\n${extra}` : basePrompt,
          temperature: 0.7,
          maxOutputTokens: Math.max(input.maxTokens ?? 2_400, 8_192),
          signal: controller.signal,
          operation: "social",
          thinking: model === grokModel(),
        });
        if (!response.ok) {
          const error = new SocialLlmError(
            `http_${response.status}`,
            `Gemini 回應 ${response.status}：${response.raw.slice(0, 300)}`,
          );
          if (modelIsBusy(response.status) && modelIndex < models.length - 1) {
            lastError = error;
            break;
          }
          throw error;
        }
        const parsed = extractJson(response.text) as Record<string, unknown>;
        const title = String(parsed.title ?? "").trim();
        const excerpt = String(parsed.excerpt ?? "").trim();
        const body = String(parsed.body_md ?? parsed.body ?? "").trim();
        const hashtags = Array.isArray(parsed.hashtags)
          ? parsed.hashtags.map((tag) => String(tag).replace(/^#/, "").trim()).filter(Boolean)
          : [];
        const rawCopies = (parsed.copies ?? {}) as Record<string, unknown>;
        const copies: Record<string, string> = {};
        for (const platform of input.platforms) {
          if (platform === "framer") continue;
          const value = stripHttpUrls(String(rawCopies[platform] ?? ""));
          if (value) copies[platform] = value;
        }
        const headings = body.match(/^#{2,3}[ \t]*/gm) || [];
        if (!title || !body || headings.length < 3) {
          throw new SocialLlmError("invalid_content", "Gemini 回傳的內容不完整（缺標題或小節不足）");
        }
        if (Object.keys(copies).length === 0) {
          throw new SocialLlmError("invalid_copies", "Gemini 沒有回傳任何平台文案");
        }
        if (META_TITLE_LABEL.test(title)) {
          if (attempt === 1) {
            throw new SocialLlmError("meta_title_label", "標題含內部編輯字眼（編輯室／編輯部／改寫）");
          }
          extra = "標題不可包含「編輯室改寫」「編輯部如何看」等內部字眼；請直接寫成讀者看到的新聞標題，不要自稱編輯部或說明是改寫。";
          continue;
        }
        const copyEcho = Object.values(copies).find((copy) => sameHeadline(copy, input.eventTitle));
        if (sameHeadline(title, input.eventTitle) || copyEcho) {
          if (attempt === 1) {
            throw new SocialLlmError("title_not_rewritten", "標題或平台文案未改寫，仍然貼住熱點原題");
          }
          extra = "上次標題或平台文案與熱點原題太接近。請改寫：換角度、換句式，保留品牌和人名，不可整句包含原題，也不可只加來源名。不要貼任何網址。";
          continue;
        }
        return {
          longform: {
            title,
            excerpt: excerpt || body.replace(/[#*_]/g, "").slice(0, 120),
            body_md: body,
            hashtags,
          },
          copies,
          usage: {
            model,
            tokens_in: response.tokensIn,
            tokens_out: response.tokensOut,
          },
        };
      }
    } catch (error) {
      if (error instanceof SocialLlmError) {
        if ((error.code === "title_not_rewritten" || error.code === "invalid_content") && modelIndex < models.length - 1) {
          lastError = error;
          continue;
        }
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        const timeout = new SocialLlmError("timeout", `Gemini 逾時（${model}）`);
        if (modelIndex < models.length - 1) {
          lastError = timeout;
          continue;
        }
        throw timeout;
      }
      throw new SocialLlmError(
        "network",
        `Gemini 連線失敗：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SocialLlmError("invalid_content", "Gemini 沒有回傳內容");
}

/** 領域、站點方向這類短 JSON。失敗回 null，不改走 Grok。 */
export async function askSocialJson(
  prompt: string,
  timeoutMs = 18_000,
): Promise<Record<string, unknown> | null> {
  if (!apiKey()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await postGemini({
      model: grokModel(),
      prompt,
      temperature: 0.2,
      maxOutputTokens: 1024,
      signal: controller.signal,
      operation: "social_enrich_json",
    });
    if (!response.ok || !response.text) return null;
    const parsed = extractJson(response.text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 社媒命中站點後的站內文章。與社媒產稿同一條 Gemini 路徑：
 * 關閉思考預算，避免 gemini-4-hydrogen 把長文請求耗在思考上。
 */
export async function generateSocialSiteArticle(
  brief: ContentBrief,
  timeoutMs = 55_000,
): Promise<{ generated: ReturnType<typeof parseGeneratedArticle> }> {
  if (!apiKey()) throw new SocialLlmError("not_configured", "缺少 GEMINI_API_KEY");
  const models = socialTextModels();
  const sourceTitle = /^(?:熱點原題|標題)：(.+)$/m.exec(brief.sourceMaterial || "")?.[1]?.trim() || "";
  const socialTitle = /^社媒標題：(.+)$/m.exec(brief.sourceMaterial || "")?.[1]?.trim() || "";
  const basePrompt = `你只輸出合法 JSON，不要加任何解釋或 markdown 圍欄。\n\n${buildGenerationPrompt(brief)}`;
  const started = Date.now();
  let lastError: SocialLlmError | null = null;

  for (let modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
    const model = models[modelIndex];
    const remaining = timeoutMs - (Date.now() - started);
    if (remaining < 8_000) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 40_000));
    let extra = "";
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await postGemini({
          model,
          prompt: extra ? `${basePrompt}\n\n${extra}` : basePrompt,
          temperature: 0.65,
          maxOutputTokens: 8_192,
          signal: controller.signal,
          operation: "social_site_article",
          thinking: model === grokModel(),
        });
        if (!response.ok) {
          const error = new SocialLlmError(
            `http_${response.status}`,
            `Gemini 回應 ${response.status}：${response.raw.slice(0, 300)}`,
          );
          if (modelIsBusy(response.status) && modelIndex < models.length - 1) {
            lastError = error;
            break;
          }
          throw error;
        }
        const generated = parseGeneratedArticle(extractJson(response.text), { brief });
        if (!isValidGeneratedArticle(generated)) {
          throw new SocialLlmError("invalid_content", "Gemini 回傳的站內文章不完整");
        }
        // 收集這一稿的問題：attempt 0 全部合併成一次重試提示；attempt 1
        // 太短照收（交審核把關，總好過站點開天窗），標題問題仍視為失敗。
        const hints: string[] = [];
        const shortfall = articleLengthShortfall(generated, brief);
        if (shortfall > 0) {
          hints.push(
            `上次正文明顯太短，未達 ${brief.wordCountMin} 字下限。請按篇幅結構（小節數 × 每節段數 × 每段字數）擴寫到 ${brief.wordCountMin}–${brief.wordCountMax} 字，每個小節補具體細節與可執行建議，不要重複句子湊字數。`,
          );
        }
        if (META_TITLE_LABEL.test(generated.title)) {
          hints.push("標題不可包含「編輯室改寫」「編輯部如何看」等內部字眼；請直接寫成讀者看到的新聞標題，不要自稱編輯部或說明是改寫。");
        }
        const copied = sameHeadline(generated.title, brief.keyword)
          || (sourceTitle ? sameHeadline(generated.title, sourceTitle) : false)
          || (socialTitle ? sameHeadline(generated.title, socialTitle) : false);
        if (copied) {
          hints.push("上次標題與原題或關鍵字太接近。請改寫標題：換角度、換句式，保留品牌和人名，不可整句相同。");
        }

        if (hints.length === 0) return { generated };
        if (attempt === 0) {
          extra = hints.join("\n");
          continue;
        }
        // 最後一次仍有問題：只對「太短」放行，標題問題照舊視為失敗
        const titleProblem = hints.some((hint) => !hint.startsWith("上次正文明顯太短"));
        if (!titleProblem) {
          console.warn(`[content-social-llm] 站內文章重試後仍偏短（欠約 ${shortfall} 字），照收交審核`);
          return { generated };
        }
        if (META_TITLE_LABEL.test(generated.title)) {
          throw new SocialLlmError("meta_title_label", "站內標題含內部編輯字眼（編輯室／編輯部／改寫）");
        }
        throw new SocialLlmError("title_not_rewritten", "站內標題未改寫，仍然貼住原題");
      }
    } catch (error) {
      if (error instanceof SocialLlmError) {
        if ((error.code === "title_not_rewritten" || error.code === "invalid_content") && modelIndex < models.length - 1) {
          lastError = error;
          continue;
        }
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        const timeout = new SocialLlmError("timeout", `Gemini 逾時（${model}）`);
        if (modelIndex < models.length - 1) {
          lastError = timeout;
          continue;
        }
        throw timeout;
      }
      throw new SocialLlmError(
        "network",
        error instanceof Error ? error.message : "Gemini 失敗",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SocialLlmError("invalid_content", "Gemini 沒有回傳站內文章");
}

/**
 * 社媒配圖提示詞。指示文由 buildImagePromptInstruction 產生：
 *   - 內文圖：near／mid 決定主體與場景，global 是標題加完整正文（含插入點之後）
 *   - 封面：只讀標題與完整正文來提煉全篇主題，不把開頭升成高權重
 *   - 失錨：不呼叫模型
 * visualStyle 是站點 coverStyle 或 inlineStyle；沒有就不套用固定視覺身份。
 * 抄回原文就再問一次，仍抄就失敗。
 */
export async function composeSocialImagePrompt(input: {
  context: ImagePromptContext;
  title?: string;
  direction?: string;
  visualStyle?: string;
  timeoutMs?: number;
}): Promise<string> {
  if (!apiKey()) throw new SocialLlmError("not_configured", "缺少 GEMINI_API_KEY");
  if (input.context.anchor === "missing") {
    throw new SocialLlmError("anchor_missing", "找不到內文圖插入點，不能改用文章開頭");
  }
  const copyCheckSource = imagePromptCopyGuard(input.context);
  const budgetMs = input.timeoutMs ?? 40_000;
  const deadline = Date.now() + budgetMs;
  const models = [DEFAULT_MODEL, DEFAULT_MODEL];
  let lastError: SocialLlmError | null = null;

  for (let attempt = 0; attempt < models.length; attempt += 1) {
    const model = models[attempt];
    // 整體預算，不是每個模型各自 40 秒；避免多模型重試把生圖請求拖過 150 秒。
    const remaining = deadline - Date.now();
    if (remaining < 4_000) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 20_000));
    try {
      const response = await postGemini({
        model,
        prompt: buildImagePromptInstruction({
          context: input.context,
          title: input.title,
          direction: input.direction,
          visualStyle: input.visualStyle,
          retryWithoutCopy: attempt > 0,
        }),
        temperature: attempt === 0 ? 0.4 : 0.2,
        maxOutputTokens: 1024,
        signal: controller.signal,
        operation: "social_image_prompt",
        thinking: model === grokModel(),
      });
      if (!response.ok) {
        const retryable = response.status === 400 || response.status === 404 || response.status === 429 || response.status === 503;
        const error = new SocialLlmError(
          `http_${response.status}`,
          `Gemini 沒有寫出配圖提示詞：${response.raw.slice(0, 180)}`,
        );
        if (retryable && attempt < models.length - 1) {
          lastError = error;
          continue;
        }
        throw error;
      }
      if (!response.text) {
        const error = new SocialLlmError("empty", `Gemini 沒有回傳內容${geminiEmptyReason(response.raw)}`);
        if (attempt < models.length - 1) {
          lastError = error;
          continue;
        }
        throw error;
      }
      const parsed = extractJson(response.text);
      const record = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
      const prompt = typeof record?.prompt === "string" ? record.prompt.replace(/\s+/g, " ").trim() : "";
      if (prompt.length < 20) {
        throw new SocialLlmError("invalid_content", "Gemini 回傳的配圖提示詞不可用");
      }
      if (imagePromptCopiesSource(prompt, copyCheckSource)) {
        lastError = new SocialLlmError("copied_source", "Gemini 把正文寫進了提示詞，請再試一次");
        continue;
      }
      return prompt.slice(0, 800);
    } catch (error) {
      if (error instanceof SocialLlmError) {
        // 空回覆／非法 JSON／提示詞太短都可能只是這次模型不穩；換下一個模型再試。
        if (
          error.code === "copied_source"
          || error.code === "bad_json"
          || error.code === "empty"
          || error.code === "invalid_content"
        ) {
          lastError = error;
          if (attempt < models.length - 1) continue;
        }
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        const error = new SocialLlmError("timeout", "Gemini 寫提示詞逾時");
        if (attempt < models.length - 1) {
          lastError = error;
          continue;
        }
        throw error;
      }
      throw new SocialLlmError("network", error instanceof Error ? error.message : "Gemini 失敗");
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SocialLlmError("copied_source", "Gemini 把正文寫進了提示詞，請再試一次");
}

function geminiEmptyReason(raw: string): string {
  try {
    const payload = JSON.parse(raw) as {
      candidates?: { finishReason?: string }[];
      promptFeedback?: { blockReason?: string };
    };
    const reason = payload.candidates?.[0]?.finishReason || payload.promptFeedback?.blockReason || "";
    return reason ? `（${reason}）` : "";
  } catch {
    return "";
  }
}

// ============================================================
// V2：主站固定標籤分類、站點受眾適配、Stage 2 分組分流文案
//
// 三支都走同一條 Gemini 路徑（postGemini），輸出 JSON，失敗一律安全退回：
//   - classifyEventPrimaryTags：失敗回 []（呼叫端退回全部 active 站）
//   - checkSiteAudienceFit：失敗預設放行（寧可多產一篇交人審，也不要漏稿）
//   - deriveGroupSocialCopies：失敗拋 SocialLlmError（呼叫端 skip 該組，不影響其他組）
// 契約：docs/content-social-v2-api-contract.md §3
// ============================================================

export interface PrimaryTagEventInput {
  title: string;
  summary: string | null;
  url?: string | null;
}

const TAG_CLASSIFY_TIMEOUT_MS = 15_000;
const SITE_FIT_TIMEOUT_MS = 15_000;
/** Stage 2 單次 timeout（契約 §3 要求 45 秒） */
const DERIVE_COPIES_TIMEOUT_MS = 45_000;
/** Stage 2 給模型的主文正文上限：太長只會稀釋切角、拖慢回應。 */
const DERIVE_BODY_LIMIT = 6_000;

function asJsonRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 從模型輸出取出「只允許池內值」的字串陣列（去重、保留順序）。 */
function pickAllowedTags(value: unknown, allowed: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  for (const item of value) {
    const text = typeof item === "string" ? item.trim() : "";
    if (!text || !allowed.has(text) || output.includes(text)) continue;
    output.push(text);
  }
  return output;
}

/**
 * 依熱點標題／摘要，從「主站固定標籤池」挑出 1–2 個最相關的標籤。
 * 沒有 key、標籤池為空或模型失敗都回空陣列，由呼叫端決定退回策略。
 */
export async function classifyEventPrimaryTags(
  event: PrimaryTagEventInput,
  activePrimaryTags: string[],
): Promise<string[]> {
  const pool = [...new Set(activePrimaryTags.map((tag) => (tag || "").trim()).filter(Boolean))];
  if (!apiKey() || pool.length === 0) return [];

  const prompt = [
    "你是香港內容媒體的內容總編。請判斷以下熱點應該歸到哪些「主站固定標籤」。",
    `可選標籤（只能從這裡選，不要發明新標籤）：${pool.join("、")}`,
    "規則：只選最相關的 1–2 個；不確定就不要選；與這些主題都無關就回空陣列。",
    "只輸出 JSON：{\"tags\":[\"美妝\"]}，不要 markdown，不要解釋。",
    "",
    `標題：${(event.title || "").slice(0, 200)}`,
    `摘要：${(event.summary || "").slice(0, 400)}`,
    event.url ? `連結：${event.url.slice(0, 300)}` : "",
  ].filter(Boolean).join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TAG_CLASSIFY_TIMEOUT_MS);
  try {
    const response = await postGemini({
      model: DEFAULT_MODEL,
      prompt,
      temperature: 0.1,
      maxOutputTokens: 512,
      signal: controller.signal,
      operation: "social_tag_classify",
      thinking: false,
    });
    if (!response.ok || !response.text) return [];
    const parsed = extractJson(response.text);
    const record = asJsonRecord(parsed);
    const raw = Array.isArray(parsed) ? parsed : record?.tags;
    return pickAllowedTags(raw, new Set(pool));
  } catch (error) {
    console.warn(
      `[content-social-llm] 主站標籤分類失敗，退回未分類：${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export interface SiteFitEventInput {
  title: string;
  summary: string | null;
}

export interface SiteFitSiteInput {
  name: string;
  primary_tag: string;
  site_fit_rules: string | null;
  audience: string;
  tone: string;
  summary?: string | null;
}

export interface SiteFitResult {
  fit: boolean;
  reason: string;
}

/**
 * 同主標籤多站時的受眾適配判斷（設計書 §3 #8）。
 * 模型或網路失敗一律預設放行：寧可多產一篇給編輯退，也不要默默漏稿。
 */
export async function checkSiteAudienceFit(
  event: SiteFitEventInput,
  site: SiteFitSiteInput,
): Promise<SiteFitResult> {
  const rules = (site.site_fit_rules || "").trim();
  if (!apiKey()) return { fit: true, reason: "缺少模型 key，預設放行" };

  const prompt = [
    "你是香港內容媒體的編輯總監。請判斷以下熱點是否適合發佈到指定主站。",
    "",
    "## 熱點",
    `標題：${(event.title || "").slice(0, 200)}`,
    `摘要：${(event.summary || "").slice(0, 400)}`,
    "",
    "## 主站",
    `站名：${site.name}`,
    `主站固定標籤：${site.primary_tag}`,
    `讀者：${site.audience || "（未設定）"}`,
    `語氣：${site.tone || "（未設定）"}`,
    site.summary ? `站點內容方向：${site.summary.slice(0, 300)}` : "",
    rules ? `受眾適配規則（必須遵守）：${rules.slice(0, 1_000)}` : "（沒有額外適配規則）",
    "",
    "判斷標準：只要題材與該站讀者、內容方向、適配規則有明顯衝突（例如學生暗瘡站收到高價熟齡醫美），就回 fit=false；",
    "只是角度不同但主題仍相關，回 fit=true。",
    "只輸出 JSON：{\"fit\":true,\"reason\":\"一句話說明\"}，不要 markdown，不要解釋。",
  ].filter(Boolean).join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SITE_FIT_TIMEOUT_MS);
  try {
    const response = await postGemini({
      model: DEFAULT_MODEL,
      prompt,
      temperature: 0.1,
      maxOutputTokens: 512,
      signal: controller.signal,
      operation: "social_site_fit",
      thinking: false,
    });
    if (!response.ok || !response.text) {
      return { fit: true, reason: "適配判斷沒有回應，預設放行" };
    }
    const record = asJsonRecord(extractJson(response.text));
    const rawFit = record?.fit;
    const fit = rawFit === true || rawFit === "true";
    const reason = typeof record?.reason === "string" ? record.reason.trim().slice(0, 200) : "";
    return { fit, reason: reason || (fit ? "主題與站點讀者相符" : "主題與站點讀者不符") };
  } catch (error) {
    console.warn(
      `[content-social-llm] 站點受眾適配判斷失敗，預設放行：${error instanceof Error ? error.message : String(error)}`,
    );
    return { fit: true, reason: "適配判斷失敗，預設放行" };
  } finally {
    clearTimeout(timer);
  }
}

/** Stage 2 分組分流文案的輸入（契約 §3）。 */
export interface DeriveGroupSocialCopiesInput {
  article: {
    title: string;
    excerpt: string | null;
    body_md: string;
    primary_tag: string;
  };
  site: { id: string; name: string };
  group: {
    id: string;
    name: string;
    group_tags: string[];
    group_angle_note: string | null;
  };
  promotion: { url: string; plan: SocialPromotionPlan | null } | null;
  /** instagram / threads / facebook / xiaohongshu / youtube */
  platforms: string[];
  eventTitle?: string | null;
  timeoutMs?: number;
}

export interface DeriveGroupSocialCopiesResult {
  /** platform → 文案（含 hashtags，可多段） */
  copies: Record<string, string>;
  usage: ContentLlmUsageInfo | null;
  model: string;
}

/** Stage 2 各平台的原生結構要求（沿用既有平台規則，改寫導流語境）。 */
function derivePlatformRule(platform: string): string {
  const base = PLATFORM_RULES[platform] || PLATFORM_RULES.other;
  return `${base} 這是導流文案：結尾要自然引導讀者回主站看完整文章，但不要自行寫出網址。`;
}

function buildDeriveCopiesPrompt(input: DeriveGroupSocialCopiesInput): string {
  const platforms = [...new Set(input.platforms.filter(Boolean))];
  const body = (input.article.body_md || "").replace(/\r\n/g, "\n").slice(0, DERIVE_BODY_LIMIT);
  const groupTags = input.group.group_tags.length > 0
    ? input.group.group_tags.join("、")
    : "（無額外切角標籤）";
  const copySpec = platforms
    .map((platform) => `  "${platform}": "${derivePlatformRule(platform)}"`)
    .join(",\n");

  return [
    "你是香港美妝時尚媒體的資深社媒編輯。請把以下主站文章，改寫成該分組在各平台的導流文案。",
    "",
    "## 主站文章（唯一母本，長文與配圖都在主站）",
    `標題：${input.article.title}`,
    input.article.excerpt ? `摘要：${input.article.excerpt}` : "",
    input.eventTitle ? `來源熱點：${input.eventTitle}` : "",
    "正文節錄：",
    body,
    "",
    "## 分流設定",
    `所屬主站：${input.site.name}`,
    `主站固定標籤（鎖定，不可改寫語義）：${input.article.primary_tag || "（未設定）"}`,
    `本組名稱：${input.group.name}`,
    `分組自訂標籤（改用這些切角）：${groupTags}`,
    input.group.group_angle_note ? `分組受眾人設／口吻：${input.group.group_angle_note}` : "",
    "",
    "## 語言",
    HK_WRITTEN_RULES,
    "",
    "## 平台清單與原生結構",
    copySpec,
    "",
    "## 差異化要求（最重要）",
    "- 每個平台必須有明顯不同的切入點、開場句與段落結構，不得整段照抄主文，也不得各平台共用同一句開場。",
    "- 以主站固定標籤為底色，套用分組自訂標籤的受眾、語氣與場景改寫；不要偏離主站主題。",
    "- 每則 80–200 字，可直接貼上；不要提到具體帳號名；不要自行寫出任何網址。",
    "- 不要虛構價格、優惠、療效、名人或醫學聲稱。",
    "",
    ...(input.promotion?.url
      ? [
          ...promotionPromptLines(input.promotion),
          "推廣連結只會由系統在文案後統一附上，你不需要也不可以自己寫出連結。",
          "",
        ]
      : []),
    "## 輸出 JSON（嚴格照 schema，不要 markdown 圍欄）",
    JSON.stringify(
      {
        copies: Object.fromEntries(
          platforms.map((platform) => [platform, "該平台的香港書面語導流文案"]),
        ),
      },
      null,
      2,
    ),
  ].filter((line) => line !== "").join("\n");
}

/**
 * Stage 2：主文母本 × 主站固定標籤 × 分組自訂標籤 × 推廣連結
 * → 逐平台差異化導流文案。缺平台時退回摘要（前端仍可渲染），不整體失敗。
 *
 * 失敗（超時／沒 key／非法 JSON）一律拋 SocialLlmError，由呼叫端 skip 該組。
 */
export async function deriveGroupSocialCopies(
  input: DeriveGroupSocialCopiesInput,
): Promise<DeriveGroupSocialCopiesResult> {
  const platforms = [...new Set(input.platforms.filter(Boolean))];
  if (platforms.length === 0) {
    throw new SocialLlmError("no_platform", "這個分組沒有可用的社媒平台");
  }
  if (!apiKey()) {
    throw new SocialLlmError("not_configured", "缺少社媒 Gemini API key，無法改寫分流文案");
  }

  const prompt = buildDeriveCopiesPrompt(input);
  const budget = input.timeoutMs ?? DERIVE_COPIES_TIMEOUT_MS;
  const deadline = Date.now() + budget;
  let lastError: SocialLlmError | null = null;

  // 同一模型最多試兩次（第一次格式不符時補提示重試），整體共用 45 秒預算。
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 5_000) break;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 40_000));
    try {
      const response = await postGemini({
        model: DEFAULT_MODEL,
        prompt,
        temperature: attempt === 0 ? 0.75 : 0.55,
        maxOutputTokens: 3_072,
        signal: controller.signal,
        operation: "social_derive_copies",
        thinking: false,
      });
      if (!response.ok) {
        const error = new SocialLlmError(
          `http_${response.status}`,
          `Gemini 回應 ${response.status}：${response.raw.slice(0, 200)}`,
        );
        if (modelIsBusy(response.status) && attempt === 0) {
          lastError = error;
          continue;
        }
        throw error;
      }
      const record = asJsonRecord(extractJson(response.text));
      const rawCopies = asJsonRecord(record?.copies);
      const copies: Record<string, string> = {};
      for (const platform of platforms) {
        const value = typeof rawCopies?.[platform] === "string"
          ? String(rawCopies[platform]).trim()
          : "";
        // 缺平台 → 摘要退回（契約 §3：不得整體失敗）
        copies[platform] = value
          || (input.article.excerpt || input.article.title || "").trim().slice(0, 160);
      }
      if (Object.values(copies).every((copy) => !copy)) {
        throw new SocialLlmError("invalid_copies", "Gemini 沒有回傳任何平台文案");
      }
      return {
        copies,
        usage: {
          model: DEFAULT_MODEL,
          tokens_in: response.tokensIn,
          tokens_out: response.tokensOut,
          cost_usd: 0,
        },
        model: DEFAULT_MODEL,
      };
    } catch (error) {
      if (error instanceof SocialLlmError) {
        lastError = error;
        if ((error.code === "invalid_copies" || error.code === "bad_json") && attempt === 0) {
          continue;
        }
        throw error;
      }
      if (error instanceof DOMException && error.name === "AbortError") {
        lastError = new SocialLlmError("timeout", "Gemini 改寫分流文案逾時");
        if (attempt === 0) continue;
        throw lastError;
      }
      throw new SocialLlmError(
        "network",
        `Gemini 連線失敗：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new SocialLlmError("derive_failed", "Gemini 沒有回傳分流文案");
}
