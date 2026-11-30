/**
 * Meta 廣告庫 HTML 解析（純函式）。
 *
 * Browserless 渲染後的頁面通常把廣告嵌在 JSON 裡（ad_archive_id）。
 * 沒有 JSON 時退回畫面上的 "Library ID" 文字。挑戰頁（幾十字節）回空陣列。
 */

export interface ParsedAd {
  id: string;
  pageName: string | null;
  body: string | null;
  imageUrl: string | null;
  /** YYYY-MM-DD */
  startedOn: string | null;
  active: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export function metaAdLibraryUrl(keyword: string, country = 'HK'): string {
  const params = new URLSearchParams({
    active_status: 'active',
    ad_type: 'all',
    country,
    q: keyword,
    search_type: 'keyword_unordered',
    media_type: 'all',
  });
  return `https://www.facebook.com/ads/library/?${params.toString()}`;
}

export function activeDaysFromDate(startedOn: string, now = Date.now()): number {
  const start = Date.parse(`${startedOn}T00:00:00.000Z`);
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((now - start) / 86_400_000));
}

function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
}

function dateFromUnix(value: string): string | null {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 1_000_000_000) return null;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function dateFromEnglish(text: string): string | null {
  const match = text.match(/\b([A-Za-z]{3,9})\s+(\d{1,2}),\s+(\d{4})\b/);
  if (!match) return null;
  const month = MONTHS[match[1].slice(0, 3).toLowerCase()];
  if (month === undefined) return null;
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (day < 1 || day > 31 || year < 2000) return null;
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

function pickJsonString(window: string, key: string): string | null {
  const match = new RegExp(`"${key}":"((?:\\\\.|[^"\\\\])*)"`).exec(window);
  if (!match) return null;
  const text = unescapeJsonString(match[1]).trim();
  return text || null;
}

function httpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function adFromWindow(id: string, window: string): ParsedAd {
  const started =
    dateFromUnix(/"start_date":(\d+)/.exec(window)?.[1] ?? '') ??
    dateFromEnglish(window);
  const activeFlag = /"is_active":(true|false)/.exec(window)?.[1];
  return {
    id,
    pageName: pickJsonString(window, 'page_name'),
    body: pickJsonString(window, 'text') ?? pickJsonString(window, 'body'),
    imageUrl: httpUrl(pickJsonString(window, 'original_image_url') ?? pickJsonString(window, 'resized_image_url')),
    startedOn: started,
    active: activeFlag !== 'false',
  };
}

/** 挑戰頁或空殼回 []，呼叫端決定要不要當失敗。 */
export function parseAdLibraryHtml(html: string, limit = 20): ParsedAd[] {
  if (!html || html.length < 500 || /executeChallenge|Just a moment/i.test(html.slice(0, 800))) {
    return [];
  }

  const ads: ParsedAd[] = [];
  const seen = new Set<string>();
  const cap = Math.max(1, limit);
  const jsonIds = html.matchAll(/"ad_archive_id":"(\d+)"/g);

  for (const match of jsonIds) {
    if (ads.length >= cap) break;
    const id = match[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const window = html.slice(match.index ?? 0, (match.index ?? 0) + 4500);
    ads.push(adFromWindow(id, window));
  }

  if (ads.length > 0) return ads;

  const textIds = html.matchAll(/Library ID:?\s*(\d{8,})/gi);
  for (const match of textIds) {
    if (ads.length >= cap) break;
    const id = match[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const window = html.slice(match.index ?? 0, (match.index ?? 0) + 800);
    ads.push({
      id,
      pageName: null,
      body: null,
      imageUrl: null,
      startedOn: dateFromEnglish(window),
      active: true,
    });
  }

  return ads;
}
