/**
 * 文字模型順序。前一個失敗（包含帳戶欠費）就試下一個。
 * Grok → Gemini。
 */
export const TEXT_LLM_ORDER = ['grok', 'gemini'] as const;

export type TextLlmProvider = (typeof TEXT_LLM_ORDER)[number];

/** 目前文字生成用的最新一般型號。影像、影片、Live 不走這兩個常數。 */
export const LATEST_GROK_MODEL = 'grok-4.7';
export const LATEST_GEMINI_MODEL = 'gemini-4-hydrogen';

/** Gemini 4 裡的日常型號。API 沒有名為 gemini-4 的代號。 */
export const GEMINI_4_MODEL = LATEST_GEMINI_MODEL;

/** 尚未呼叫過時顯示的具體型號。各工具可再傳入自己的設定值。 */
export const DEFAULT_CONNECTED_MODELS: Record<TextLlmProvider, string> = {
  grok: LATEST_GROK_MODEL,
  gemini: LATEST_GEMINI_MODEL,
};

const STALE_GROK_TEXT_MODELS = new Set([
  'grok-2',
  'grok-3',
  'grok-3-mini',
  'grok-4',
  'grok-4.1',
  'grok-4.3',
  'grok-4.5',
]);

function isSpecializedGemini(model: string): boolean {
  return model.includes('image')
    || model.includes('omni')
    || model.includes('live')
    || model.includes('tts')
    || model.includes('video');
}

/**
 * 空值與 Gemini 1–3 文字型號改走 Gemini 4 Hydrogen。
 * Gemini 4 與之後的型號、以及測試用的自訂 id，保持原樣。
 * 生圖、影片、Live 不在這裡改。
 */
export function resolveGeminiModel(model: string | null | undefined): string {
  const value = (model || '').trim();
  if (!value) return LATEST_GEMINI_MODEL;
  const id = value.toLowerCase();
  if (!id.startsWith('gemini-') || isSpecializedGemini(id)) return value;
  if (/^gemini-[123](\.|-|$)/.test(id)) return LATEST_GEMINI_MODEL;
  return value;
}

/**
 * 空值與較舊的 Grok 文字型號改走 Grok 4.7。
 * 尚未收錄的新型號（例如之後的 grok-4.8）保持原樣，避免把更新的設定降回去。
 */
export function resolveGrokModel(model: string | null | undefined): string {
  const value = (model || '').trim();
  if (!value) return LATEST_GROK_MODEL;
  const id = value.toLowerCase();
  if (id.startsWith('grok-4.20') || STALE_GROK_TEXT_MODELS.has(id)) return LATEST_GROK_MODEL;
  return value;
}

export function modelProviderId(model: string): TextLlmProvider | null {
  const value = model.trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith('grok')) return 'grok';
  if (value.startsWith('gemini')) return 'gemini';
  return null;
}

/**
 * 已接入模型都列出。只有最近一次成功的那個是正常色，
 * 沒跑過、或最近一次沒走到它，都是灰色。
 */
export function connectedModelMenu(
  points: { model: string; createdAt: string }[],
  models: Partial<Record<TextLlmProvider, string>> = {},
): {
  items: { id: TextLlmProvider; label: string; muted: boolean }[];
} {
  const ordered = points
    .map((point, index) => ({ model: point.model.trim(), createdAt: point.createdAt, index }))
    .filter((point) => point.model.length > 0)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.index - b.index);
  const seen = new Map<TextLlmProvider, string>();
  for (const point of ordered) {
    const id = modelProviderId(point.model);
    if (id) seen.set(id, point.model);
  }
  const latest = ordered[ordered.length - 1];
  const active = latest ? modelProviderId(latest.model) : null;
  const names = { ...DEFAULT_CONNECTED_MODELS, ...models };

  return {
    items: TEXT_LLM_ORDER.map((id) => ({
      id,
      label: seen.get(id) || names[id],
      muted: id !== active,
    })),
  };
}
