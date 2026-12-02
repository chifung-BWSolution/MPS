import {
  formatTranslatedCaption,
  parseGoogleTranslate,
  shouldTranslateCaption,
} from '../../../src/lib/hotspotTranslate.ts';

const TRANSLATE_TIMEOUT_MS = 8_000;
const MAX_CHARS = 1_800;

async function translateOne(text: string): Promise<string | null> {
  const source = text.trim().slice(0, MAX_CHARS);
  if (!shouldTranslateCaption(source)) return null;
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'auto');
  url.searchParams.set('tl', 'zh-TW');
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', source);
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TRANSLATE_TIMEOUT_MS),
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    if (!response.ok) return null;
    const parsed = parseGoogleTranslate(await response.json());
    if (!parsed) return null;
    return formatTranslatedCaption(parsed.language, parsed.text);
  } catch {
    return null;
  }
}

async function mapPool<T>(items: readonly T[], size: number, run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      if (item !== undefined) await run(item);
    }
  }));
}

/**
 * 把外語正文翻譯後放進 `caption_translated`，原文留在 `caption`。
 *
 * 計劃書 §三要求「採集後保留原文，譯文另存」：判讀與數字核對一定要對回原文，
 * 若把譯文覆寫進 caption，之後就再也無法核對原文的句子與數字。
 */
export async function translateCaptions<
  T extends { caption: string | null; caption_translated?: string | null },
>(drafts: readonly T[]): Promise<T[]> {
  const next = drafts.map((draft) => ({ ...draft }));
  await mapPool(next, 4, async (draft) => {
    if (!draft.caption || draft.caption_translated) return;
    const translated = await translateOne(draft.caption);
    if (translated) draft.caption_translated = translated;
  });
  return next;
}

export async function translateCaptionTexts(texts: readonly string[]): Promise<(string | null)[]> {
  const results: (string | null)[] = texts.map(() => null);
  await mapPool(texts.map((text, index) => ({ text, index })), 4, async ({ text, index }) => {
    results[index] = await translateOne(text);
  });
  return results;
}
