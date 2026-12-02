/**
 * YouTube 公開搜尋結果解析。不發請求、不帶 cookie。
 * 縮圖只用不過期的 i.ytimg.com，不用搜尋頁裡帶簽名的 hq720。
 */

export interface YouTubeSearchVideo {
  id: string;
  title: string;
  author: string | null;
  views: number;
  postedAt: string | null;
  thumbnailUrl: string;
  url: string;
}

function decodeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\u0026/g, '&').replace(/\\n/g, '\n').replace(/\\"/g, '"');
  }
}

/** 收看次數／views。認不出數字就回 null，呼叫端不得把它當成 0。 */
export function parseViewCount(text: string): number | null {
  const source = String(text ?? '').trim();
  if (!source) return null;
  if (/^(無|沒有).*(收看|觀看)|no views/i.test(source)) return 0;

  const compact = source.replace(/\s+/g, '');
  const yi = /([\d,.]+)億/.exec(compact);
  if (yi) return Math.round(Number(yi[1].replace(/,/g, '')) * 100_000_000);
  const wan = /([\d,.]+)萬/.exec(compact);
  if (wan) return Math.round(Number(wan[1].replace(/,/g, '')) * 10_000);

  const suffix = /([\d,.]+)\s*([KMB])\b/i.exec(source);
  if (suffix) {
    const base = Number(suffix[1].replace(/,/g, ''));
    const mult = suffix[2].toUpperCase() === 'B' ? 1_000_000_000 : suffix[2].toUpperCase() === 'M' ? 1_000_000 : 1_000;
    if (!Number.isFinite(base)) return null;
    return Math.round(base * mult);
  }

  const digits = /([\d,]{1,})/.exec(compact);
  if (!digits) return null;
  const value = Number(digits[1].replace(/,/g, ''));
  return Number.isFinite(value) ? Math.round(value) : null;
}

const RELATIVE_RULES: ReadonlyArray<readonly [RegExp, number]> = [
  [/(\d+)\s*(?:秒|seconds?)\s*(?:前|ago)/i, 1_000],
  [/(\d+)\s*(?:分鐘|minutes?)\s*(?:前|ago)/i, 60_000],
  [/(\d+)\s*(?:小時|hours?)\s*(?:前|ago)/i, 3_600_000],
  [/(\d+)\s*(?:天|days?)\s*(?:前|ago)/i, 86_400_000],
  [/(\d+)\s*(?:週|周|weeks?)\s*(?:前|ago)/i, 7 * 86_400_000],
  [/(\d+)\s*(?:個月|months?)\s*(?:前|ago)/i, 30 * 86_400_000],
  [/(\d+)\s*(?:年|years?)\s*(?:前|ago)/i, 365 * 86_400_000],
];

/** 搜尋頁只有相對時間。解析不出來就回 null，不猜一個時間。 */
export function parseRelativePostedAt(text: string, now = Date.now()): string | null {
  const source = String(text ?? '').trim();
  if (!source) return null;
  if (/昨天|yesterday/i.test(source)) return new Date(now - 86_400_000).toISOString();
  for (const [pattern, unit] of RELATIVE_RULES) {
    const match = pattern.exec(source);
    if (!match) continue;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount)) return null;
    return new Date(now - amount * unit).toISOString();
  }
  return null;
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/**
 * 只收有觀看數字的 videoRenderer。沒有 viewCountText 的影片略過，避免用 0 排名。
 */
export function parseYouTubeSearchHtml(html: string, limit: number, now = Date.now()): YouTubeSearchVideo[] {
  const videos: YouTubeSearchVideo[] = [];
  const seen = new Set<string>();
  const cap = Math.max(1, limit);
  if (!html) return videos;

  for (const match of html.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"/g)) {
    if (videos.length >= cap) break;
    const id = match[1];
    if (seen.has(id)) continue;
    const window = html.slice(match.index ?? 0, (match.index ?? 0) + 4500);
    const viewsText = /"viewCountText":\{"simpleText":"((?:\\.|[^"\\])*)"/.exec(window)?.[1];
    if (!viewsText) continue;
    const views = parseViewCount(decodeJsonString(viewsText));
    if (views === null) continue;
    seen.add(id);

    const title = /"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])*)"/.exec(window)?.[1];
    const author = /"longBylineText":\{"runs":\[\{"text":"((?:\\.|[^"\\])*)"/.exec(window)?.[1];
    const published = /"publishedTimeText":\{"simpleText":"((?:\\.|[^"\\])*)"/.exec(window)?.[1];

    videos.push({
      id,
      title: title ? decodeJsonString(title) : '',
      author: author ? decodeJsonString(author) : null,
      views,
      postedAt: published ? parseRelativePostedAt(decodeJsonString(published), now) : null,
      thumbnailUrl: youtubeThumbnailUrl(id),
      url: `https://www.youtube.com/watch?v=${id}`,
    });
  }

  return videos;
}
