/**
 * 社媒自動化營運 · 品牌組推廣連結與每日生成上限（純函式）
 *
 * 這支同時被 React、Deno Edge Function 與 Node 自測載入，
 * 因此不得 import 任何瀏覽器、Node 或 Deno API。
 *
 * 推廣連結流程：
 *   1. 營運人員在「編輯組」填入 http(s) 連結
 *   2. content-social: analyze_promotion 抓落地頁 → Gemini 產生 promotion_plan
 *   3. 之後每組生成文章／社媒文案時，把 plan 與連結一起帶入
 */

export const SOCIAL_PROMOTION_URL_MAX = 500;
export const SOCIAL_DAILY_GENERATION_MAX = 100;
export const SOCIAL_PROMOTION_ANALYSIS_TTL_MS = 30 * 60 * 1000;

export type SocialPromotionPlacement = 'lead' | 'body' | 'cta' | 'related';

export interface SocialPromotionPlan {
  /** 一兩句說明這個落地頁是甚麼 */
  summary: string;
  /** 主角產品／服務／優惠 */
  offer: string;
  /** 適合的讀者 */
  audience: string;
  /** 建議錨文字（文章內可點擊的字） */
  anchor_text: string;
  /** 寫進文章的角度 */
  angle: string;
  /** 3–5 個必須出現的重點 */
  key_points: string[];
  /** 建議插入位置 */
  suggested_placement: SocialPromotionPlacement;
  /** 不應該寫的內容（療效／保證／競品等） */
  avoid: string[];
}

export const SOCIAL_PROMOTION_PLACEMENT_LABEL: Readonly<Record<SocialPromotionPlacement, string>> = {
  lead: '開頭引入',
  body: '正文段落',
  cta: '文末行動呼籲',
  related: '延伸閱讀',
};

export type SocialPromotionStatus = 'none' | 'pending' | 'ready' | 'failed';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = trimmed(item).replace(/\s+/g, ' ');
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(text.slice(0, 200));
    if (output.length >= limit) break;
  }
  return output;
}

/**
 * 正規化推廣連結。
 * - 空白 → null
 * - 沒寫 scheme 時自動補 https://
 * - 只接受 http(s)；其他（javascript:、data:、mailto:）一律 null
 */
export function normalizePromotionUrl(value: unknown): string | null {
  let raw = trimmed(value);
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString().slice(0, SOCIAL_PROMOTION_URL_MAX);
  } catch {
    return null;
  }
}

export function isValidPromotionUrl(value: unknown): boolean {
  return normalizePromotionUrl(value) !== null;
}

/** 0 = 不限；其餘取整並夾在 0–100。 */
export function normalizeDailyGenerationLimit(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(SOCIAL_DAILY_GENERATION_MAX, Math.max(0, Math.trunc(parsed)));
}

export function dailyGenerationLimitLabel(value: unknown): string {
  const limit = normalizeDailyGenerationLimit(value);
  return limit === 0 ? '不限' : `每日 ${limit} 篇`;
}

/** 從 LLM 回傳的 JSON 解析成固定形狀；缺欄位用安全預設，完全不合法回 null。 */
export function parseSocialPromotionPlan(value: unknown): SocialPromotionPlan | null {
  const source = typeof value === 'string' ? extractJsonObject(value) : value;
  if (!isRecord(source)) return null;

  const summary = trimmed(source.summary).replace(/\s+/g, ' ').slice(0, 600);
  const offer = trimmed(source.offer).replace(/\s+/g, ' ').slice(0, 300);
  const audience = trimmed(source.audience).replace(/\s+/g, ' ').slice(0, 300);
  const anchorText = trimmed(source.anchor_text ?? source.anchorText).replace(/\s+/g, ' ').slice(0, 80);
  const angle = trimmed(source.angle).replace(/\s+/g, ' ').slice(0, 600);
  const placementRaw = trimmed(source.suggested_placement ?? source.suggestedPlacement);
  const placement: SocialPromotionPlacement =
    placementRaw === 'lead' || placementRaw === 'body' || placementRaw === 'cta' || placementRaw === 'related'
      ? placementRaw
      : 'cta';
  const keyPoints = stringList(source.key_points ?? source.keyPoints, 6);
  const avoid = stringList(source.avoid, 6);

  if (!summary && !offer && !anchorText && !angle && keyPoints.length === 0) return null;

  return {
    summary,
    offer,
    audience,
    anchor_text: anchorText || '了解詳情',
    angle,
    key_points: keyPoints,
    suggested_placement: placement,
    avoid,
  };
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** 從 LLM 原始文字抽出 JSON（允許 ```json 圍欄或前後說明）。 */
export function extractJsonObject(text: string): unknown {
  const raw = (text || '').trim();
  if (!raw) return null;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const candidate = fenced ? fenced[1] : raw;
  const direct = safeJson(candidate.trim());
  if (direct) return direct;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return safeJson(candidate.slice(start, end + 1));
}

export function promotionStatus(group: {
  promotion_url?: string | null;
  promotion_plan?: unknown;
  promotion_analysis_error?: string | null;
}): SocialPromotionStatus {
  if (!trimmed(group.promotion_url)) return 'none';
  if (trimmed(group.promotion_analysis_error)) return 'failed';
  if (group.promotion_plan) return 'ready';
  return 'pending';
}

export function promotionPlanSummary(plan: SocialPromotionPlan | null | undefined): string | null {
  if (!plan) return null;
  const text = (plan.summary || plan.angle || plan.offer || '').trim();
  return text ? text.slice(0, 160) : null;
}

export function promotionAnchorText(
  plan: SocialPromotionPlan | null | undefined,
  fallback = '了解詳情',
): string {
  return (plan?.anchor_text || fallback).trim().slice(0, 80) || fallback;
}

export function promotionPlacementLabel(
  plan: SocialPromotionPlan | null | undefined,
): string | null {
  return plan ? SOCIAL_PROMOTION_PLACEMENT_LABEL[plan.suggested_placement] ?? null : null;
}

// ============================================================
// 注入文章／文案（純函式；保證「以後的文章都帶連結」）
// ============================================================

export interface PromotionContext {
  url: string;
  plan?: SocialPromotionPlan | null;
}

function includesUrl(text: string, url: string): boolean {
  if (!text || !url) return false;
  const normalize = (value: string) => value.trim().replace(/\/+$/, '').toLowerCase();
  return text.toLowerCase().includes(normalize(url));
}

/** 給 LLM 的推廣連結指示；沒有 plan 時只講「自然帶入一次」。 */
export function promotionPromptLines(context: PromotionContext | null | undefined): string[] {
  if (!context?.url) return [];
  const plan = context.plan ?? null;
  const anchor = promotionAnchorText(plan);
  const lines = [
    '## 推廣連結（必須自然帶入一次）',
    `- 連結：${context.url}`,
    `- 錨文字：${anchor}`,
    `- 只出現一次；不要放在標題，不要重複張貼同一條連結。`,
  ];
  if (plan?.angle) lines.push(`- 切入角度：${plan.angle}`);
  if (plan?.audience) lines.push(`- 適合讀者：${plan.audience}`);
  if (plan?.suggested_placement) {
    lines.push(`- 建議位置：${SOCIAL_PROMOTION_PLACEMENT_LABEL[plan.suggested_placement]}`);
  }
  if (plan?.key_points?.length) {
    lines.push(`- 必須提到：${plan.key_points.slice(0, 5).join('；')}`);
  }
  if (plan?.avoid?.length) {
    lines.push(`- 不要寫：${plan.avoid.slice(0, 5).join('；')}`);
  }
  lines.push('- 不要虛構價格、優惠、療效、名人或醫學聲稱；只寫落地頁有的事實。');
  return lines;
}

function insertAfterFirstParagraph(bodyMd: string, block: string): string {
  const parts = bodyMd.split(/\n{2,}/);
  if (parts.length <= 1) return `${bodyMd.trim()}\n\n${block}`;
  return `${parts[0]}\n\n${block}\n\n${parts.slice(1).join('\n\n')}`;
}

function insertBeforeLastParagraph(bodyMd: string, block: string): string {
  const parts = bodyMd.split(/\n{2,}/).filter((part) => part.trim());
  if (parts.length <= 1) return `${bodyMd.trim()}\n\n${block}`;
  const last = parts.pop() as string;
  return `${parts.join('\n\n')}\n\n${block}\n\n${last}`;
}

/**
 * 保證網站文章正文帶有推廣連結。
 * 已有同一條 URL → 原樣返回；否則按 plan 的建議位置插入 Markdown 連結。
 */
export function ensurePromotionLinkInMarkdown(
  bodyMd: string,
  context: PromotionContext | null | undefined,
): string {
  const body = (bodyMd || '').trim();
  if (!context?.url || includesUrl(body, context.url)) return body;
  const plan = context.plan ?? null;
  const anchor = promotionAnchorText(plan);
  const placement = plan?.suggested_placement ?? 'cta';
  const link = `[${anchor}](${context.url})`;
  const cta = `想了解更多，可以參考${link}。`;

  if (placement === 'lead') return insertAfterFirstParagraph(body, `延伸了解：${link}`);
  if (placement === 'body') return insertBeforeLastParagraph(body, `相關資訊：${link}`);
  if (placement === 'related') return `${body}\n\n## 延伸閱讀\n\n${cta}`;
  return `${body}\n\n${cta}`;
}

/** 保證社媒文案帶有推廣連結；已有同一條 URL 就不重複。 */
export function appendPromotionLinkToCopy(
  copy: string,
  context: PromotionContext | null | undefined,
): string {
  const text = (copy || '').trim();
  if (!context?.url || includesUrl(text, context.url)) return text;
  const anchor = promotionAnchorText(context.plan);
  return text ? `${text}\n\n${anchor}：${context.url}` : `${anchor}：${context.url}`;
}

/** 文章是否已帶推廣連結（給 QA／稽核用）。 */
export function articleHasPromotionLink(
  bodyMd: string,
  context: PromotionContext | null | undefined,
): boolean {
  return Boolean(context?.url) && includesUrl(bodyMd, context.url);
}


// ============================================================
// V2：分組分流上限與錯峰時間（純函式，前端與 Edge Function 共用）
// ============================================================

export const SOCIAL_DAILY_DISTRIBUTION_MAX = 100;
export const SOCIAL_DELAY_MINUTES_MAX = 1440;

/** 0 = 跟隨主站全部；其餘取整並夾在 0–100。 */
export function normalizeDistributionLimit(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(SOCIAL_DAILY_DISTRIBUTION_MAX, Math.max(0, Math.trunc(parsed)));
}

export function distributionLimitLabel(value: unknown): string {
  const limit = normalizeDistributionLimit(value);
  return limit === 0 ? '跟隨主站全部' : `每日最多 ${limit} 篇`;
}

/** 0–1440 分鐘；非數字回 0。 */
export function normalizeDelayMinutes(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(SOCIAL_DELAY_MINUTES_MAX, Math.max(0, Math.trunc(parsed)));
}

export function delayMinutesLabel(value: unknown): string {
  const minutes = normalizeDelayMinutes(value);
  if (minutes === 0) return '與主文同時';
  if (minutes % 60 === 0) return `+${minutes / 60} 小時`;
  return `+${minutes} 分鐘`;
}

/**
 * 分組排期 = 主文排期 + 錯峰延遲，且保證不早於主文（設計書 §4.1-3）。
 * 主文還沒有排期時回 null（分組先不排，等主文定稿）。
 */
export function computeGroupScheduledAt(
  articleScheduledAt: string | null | undefined,
  delayMinutes: unknown,
): string | null {
  if (!articleScheduledAt) return null;
  const base = new Date(articleScheduledAt).getTime();
  if (!Number.isFinite(base)) return null;
  const delay = normalizeDelayMinutes(delayMinutes);
  return new Date(base + delay * 60_000).toISOString();
}
