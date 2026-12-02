/**
 * Threads 公開 RSS 解析（RSSHub `/threads/:user`，與 Instagram 帳號同一類實例）。
 * 不發請求。貼文代碼在 `https://www.threads.com/t/{code}`。
 */

export interface ThreadsPost {
  code: string;
  caption: string;
  author: string | null;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string;
}

/** RSS 會把 HTML 再轉義一次，`&amp;amp;` 必須解到 `&`，否則 CDN 簽名失效。 */
export function decodeXml(raw: string): string {
  let text = String(raw ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  for (let pass = 0; pass < 4; pass += 1) {
    const next = text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
    if (next === text) break;
    text = next;
  }
  return text.trim();
}

function mediaFromDescription(description: string): string | null {
  const poster = /<video\b[^>]*\bposter="([^"]+)"/i.exec(description)?.[1] ?? null;
  const image = /<img\b[^>]*\bsrc="([^"]+)"/i.exec(description)?.[1] ?? null;
  const raw = poster || image;
  if (!raw) return null;
  const decoded = decodeXml(raw);
  return decoded || null;
}

function pickTag(itemXml: string, tag: string): string {
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(itemXml);
  return decodeXml(match?.[1] ?? '');
}

export function parseThreadsFeed(xml: string, limit: number): ThreadsPost[] {
  const posts: ThreadsPost[] = [];
  const seen = new Set<string>();
  const cap = Math.max(1, limit);

  for (const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    if (posts.length >= cap) break;
    const item = match[1];
    const link = pickTag(item, 'link');
    const code =
      /threads\.com\/t\/([\w-]{5,})/i.exec(link)?.[1] ??
      /threads\.com\/@[\w.]+\/post\/([\w-]{5,})/i.exec(link)?.[1] ??
      '';
    if (!code || seen.has(code)) continue;
    seen.add(code);

    const title = pickTag(item, 'title');
    const author = /^@([\w.]{1,30})/.exec(title)?.[1] ?? null;
    const caption = title.replace(/^@[\w.]{1,30}:\s*/, '').trim();
    const description = pickTag(item, 'description');
    const image = mediaFromDescription(description);
    const published = pickTag(item, 'pubDate');
    const publishedMs = Date.parse(published);

    posts.push({
      code,
      caption: caption || title,
      author,
      publishedAt: Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : null,
      thumbnailUrl: image,
      url: `https://www.threads.com/t/${code}`,
    });
  }

  return posts;
}

export interface ThreadsSearchPost {
  code: string;
  caption: string;
  author: string | null;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string;
  likes: number;
  comments: number;
  commentsKnown: boolean;
}

function decodeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw.replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/\\"/g, '"');
  }
}

/**
 * 登出渲染頁才可能有讚數。整頁沒有 `like_count`，或某則貼文對不到讚數，就不產出那一則。
 * 不准把缺少的讚數寫成 0。
 */
export function parseThreadsSearchHtml(html: string, limit: number): ThreadsSearchPost[] {
  if (!html || !html.includes('"like_count":')) return [];
  const posts: ThreadsSearchPost[] = [];
  const seen = new Set<string>();
  const cap = Math.max(1, limit);

  for (const match of html.matchAll(/"code":"([\w-]{8,15})"/g)) {
    if (posts.length >= cap) break;
    const code = match[1];
    if (seen.has(code)) continue;
    const at = match.index ?? 0;
    const window = html.slice(Math.max(0, at - 600), at + 2800);
    const likesMatch = /"like_count":(\d+)/.exec(window);
    if (!likesMatch) continue;
    seen.add(code);

    const commentsMatch = /"direct_reply_count":(\d+)/.exec(window);
    const captionMatch = /"caption":\{"text":"((?:\\.|[^"\\])*)"/.exec(window);
    const authorMatch = /"username":"([\w.]{1,30})"/.exec(window);
    const takenMatch = /"taken_at":(\d{10})/.exec(window);
    const imageMatch = /"url":"(https:[^"]+)"/.exec(window);
    let thumbnailUrl: string | null = null;
    if (imageMatch) {
      const decoded = decodeJsonString(imageMatch[1]);
      if (decoded.startsWith('https://')) thumbnailUrl = decoded;
    }
    const takenSec = takenMatch ? Number(takenMatch[1]) : Number.NaN;

    posts.push({
      code,
      caption: captionMatch ? decodeJsonString(captionMatch[1]) : '',
      author: authorMatch?.[1] ?? null,
      publishedAt: Number.isFinite(takenSec) ? new Date(takenSec * 1000).toISOString() : null,
      thumbnailUrl,
      url: `https://www.threads.com/t/${code}`,
      likes: Number(likesMatch[1]),
      comments: commentsMatch ? Number(commentsMatch[1]) : 0,
      commentsKnown: Boolean(commentsMatch),
    });
  }

  return posts;
}
