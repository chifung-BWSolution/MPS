import type { HotspotItemDraft } from '../../../../src/lib/hotspotRadar.ts';
import { parseThreadsFeed } from '../../../../src/lib/hotspotThreads.ts';
import { HotspotProviderError } from './types.ts';

/**
 * Threads 帳號時間線。
 *
 * 做法來自 RSSHub 的 `/threads/:user`（GitHub：DIYgod/RSSHub lib/routes/threads）。
 * 直接抓 threads.com 只有空殼；同一個已驗證的公共實例會把時間線編成 RSS。
 * RSS 沒有讚數。Facebook 專頁這條路會 504，不在這裡抓。
 */

const DEFAULT_BASE = 'https://rsshub.liumingye.cn';
const TIMEOUT_MS = 12_000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function baseUrl(): string {
  return (Deno.env.get('HOTSPOT_IG_RSS_BASE') || DEFAULT_BASE).replace(/\/+$/, '');
}

export async function fetchThreadsAccount(handle: string, limit: number): Promise<HotspotItemDraft[]> {
  const url = `${baseUrl()}/threads/${encodeURIComponent(handle)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml,application/xml,text/xml' },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HotspotProviderError('provider_unavailable', `Threads RSS 連線失敗：${message}`, 502, true);
  }

  if (response.status === 404 || response.status === 503) {
    throw new HotspotProviderError(
      'provider_unavailable',
      `Threads 帳號 @${handle} 沒有公開時間線（不存在或這輪被實例拒絕）`,
      502,
      true,
    );
  }
  if (!response.ok) {
    throw new HotspotProviderError(
      response.status === 429 ? 'provider_rate_limited' : 'provider_unavailable',
      `Threads RSS 回應 ${response.status}`,
      response.status === 429 ? 429 : 502,
      true,
    );
  }

  const xml = await response.text();
  const posts = parseThreadsFeed(xml, limit);
  if (posts.length === 0) {
    throw new HotspotProviderError('provider_unavailable', `Threads @${handle} 這次沒有貼文`, 502, true);
  }

  return posts.map((post) => ({
    platform: 'threads',
    source_kind: 'account',
    external_id: post.code,
    url: post.url,
    media_type: 'image',
    caption: post.caption || null,
    thumbnail_url: post.thumbnailUrl,
    author_handle: post.author ?? handle,
    author_name: null,
    author_followers: null,
    posted_at: post.publishedAt,
    likes: 0,
    comments: 0,
    plays: null,
    ad_started_at: null,
    ad_active_days: null,
    ad_status: null,
    raw: {
      provider: 'threads_rss',
      feed: url,
      engagement_available: false,
    },
  }));
}
