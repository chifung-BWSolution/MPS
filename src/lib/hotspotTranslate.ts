/**
 * 熱點正文翻譯（免金鑰 Google 翻譯的回應解析）。
 * 不含網絡請求，方便測試；實際抓取在 Edge Function。
 */

const LANGUAGE_NAMES: Record<string, string> = {
  en: '英語',
  ja: '日語',
  ko: '韓語',
  fr: '法語',
  de: '德語',
  es: '西班牙語',
  pt: '葡萄牙語',
  it: '義大利語',
  ru: '俄語',
  ar: '阿拉伯語',
  th: '泰語',
  vi: '越南語',
  id: '印尼語',
  ms: '馬來語',
  hi: '印地語',
  tr: '土耳其語',
  nl: '荷蘭語',
  pl: '波蘭語',
  uk: '烏克蘭語',
  sv: '瑞典語',
  da: '丹麥語',
  fi: '芬蘭語',
  no: '挪威語',
  he: '希伯來語',
  fa: '波斯語',
  tl: '菲律賓語',
  el: '希臘語',
};

const TRANSLATED_PREFIX = '（翻譯自：';

export function languageName(code: string): string {
  const normalized = code.trim().toLowerCase().replace('_', '-');
  if (normalized === 'zh' || normalized.startsWith('zh-')) return '中文';
  const base = normalized.split('-')[0] ?? normalized;
  return LANGUAGE_NAMES[base] ?? LANGUAGE_NAMES[normalized] ?? '外語';
}

export function isChineseLanguage(code: string): boolean {
  const normalized = code.trim().toLowerCase().replace('_', '-');
  return normalized === 'zh' || normalized.startsWith('zh-');
}

/** 中文、已翻譯、或沒有可翻譯文字時不送翻譯。 */
export function shouldTranslateCaption(text: string | null | undefined): boolean {
  const value = (text ?? '').trim();
  if (!value || value.startsWith(TRANSLATED_PREFIX)) return false;
  const han = value.match(/\p{Script=Han}/gu)?.length ?? 0;
  const foreign = value.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0590-\u06FF\u0E00-\u0E7F\u3040-\u30FF\uAC00-\uD7AF]/gu)?.length ?? 0;
  if (foreign === 0) return false;
  return han < foreign;
}

export function formatTranslatedCaption(language: string, text: string): string {
  return `${TRANSLATED_PREFIX}${languageName(language)}）${text.trim()}`;
}

/** Google `translate_a/single` 的 JSON。偵測到中文時回 null，呼叫端保留原文。 */
export function parseGoogleTranslate(payload: unknown): { text: string; language: string } | null {
  if (!Array.isArray(payload)) return null;
  const language = typeof payload[2] === 'string' ? payload[2] : '';
  if (!language || isChineseLanguage(language)) return null;
  const chunks = Array.isArray(payload[0]) ? payload[0] : [];
  const text = chunks
    .map((chunk) => (Array.isArray(chunk) && typeof chunk[0] === 'string' ? chunk[0] : ''))
    .join('')
    .trim();
  if (!text) return null;
  return { text, language };
}
