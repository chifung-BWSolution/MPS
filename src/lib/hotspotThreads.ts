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

/** Only use counters in the same JSON object as the post code. */
export function parseThreadsSearchHtml(html: string, limit: number): ThreadsSearchPost[] {
  if (!html.includes('"like_count"')) return [];
  const payloads = html.trimStart().startsWith('<')
    ? Array.from(html.matchAll(/<script\b[^>]*\btype=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi), match => match[1])
    : [html];
  const posts: ThreadsSearchPost[] = [];
  const seen = new Set<string>();
  for (const payload of payloads) {
    let root: unknown;
    try { root = JSON.parse(payload); } catch { continue; }
    const queue = [root];
    while (queue.length && posts.length < Math.max(1, limit)) {
      const value = queue.pop();
      if (!value || typeof value !== 'object') continue;
      const row = value as Record<string, unknown>;
      for (const child of Object.values(row).reverse()) {
        if (child && typeof child === 'object') queue.push(child);
      }
      const code = row.code;
      if (typeof code !== 'string' || !/^[\w-]{8,15}$/.test(code) || seen.has(code)) continue;
      if (typeof row.like_count !== 'number' || !Number.isSafeInteger(row.like_count) || row.like_count < 0) continue;
      const caption = (row.caption as { text?: unknown } | null)?.text;
      const author = (row.user as { username?: unknown } | null)?.username ?? row.username;
      const commentsKnown = typeof row.direct_reply_count === 'number' && Number.isSafeInteger(row.direct_reply_count) && row.direct_reply_count >= 0;
      const timestamp = typeof row.taken_at === 'number' && row.taken_at > 0 && row.taken_at < 1e11 ? row.taken_at * 1000 : null;
      seen.add(code);
      posts.push({ code, caption: typeof caption === 'string' ? caption : '',
        author: typeof author === 'string' ? author : null,
        publishedAt: timestamp === null ? null : new Date(timestamp).toISOString(),
        thumbnailUrl: typeof row.url === 'string' && row.url.startsWith('https://') ? row.url : null,
        url: 'https://www.threads.com/t/' + code, likes: row.like_count,
        comments: commentsKnown ? Number(row.direct_reply_count) : 0, commentsKnown });
    }
  }
  return posts;
}
