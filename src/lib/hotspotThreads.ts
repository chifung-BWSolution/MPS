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

function decodeXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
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
    const image = /<img[^>]+src="([^"]+)"/i.exec(description)?.[1] ?? null;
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
