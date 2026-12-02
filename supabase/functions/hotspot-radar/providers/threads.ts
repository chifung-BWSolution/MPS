import type { HotspotItemDraft } from '../../../../src/lib/hotspotRadar.ts';
import { parseThreadsFeed } from '../../../../src/lib/hotspotThreads.ts';
import { HotspotProviderError } from './types.ts';

/**
 * Threads 帳號時間線。
 *
 * 做法來自 RSSHub 的 `/threads/:user`（GitHub：DIYgod/RSSHub lib/routes/threads）。
 * 直接抓 threads.com 只有空殼；公共實例會把時間線編成 RSS。
 * RSS 沒有讚數。Facebook 專頁這條路會 504，不在這裡抓。
 */

const THREADS_BASE = 'https://rsshub.ktachibana.party';
const THREADS_BACKUP_BASE = 'https://rsshub.rssforever.com';
const PRIMARY_TIMEOUT_MS = 9_000;
const BACKUP_TIMEOUT_MS = 6_000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function baseUrl(): string {
  return (Deno.env.get('HOTSPOT_IG_RSS_BASE') || THREADS_BASE).replace(/\/+$/, '');
}

export async function fetchThreadsAccount(handle: string, limit: number): Promise<HotspotItemDraft[]> {
  const primary = baseUrl();
  try {
    return await readThreadsFeed(primary, handle, limit, PRIMARY_TIMEOUT_MS);
  } catch {
    const backup = primary === THREADS_BASE ? THREADS_BACKUP_BASE : THREADS_BASE;
    return readThreadsFeed(backup, handle, limit, BACKUP_TIMEOUT_MS);
  }
}

export async function fetchThreadsBackupAccount(handle: string, limit: number): Promise<HotspotItemDraft[]> {
  const controller = new AbortController();
  try {
    return await Promise.any([THREADS_BASE, THREADS_BACKUP_BASE].map((base) =>
      readThreadsFeed(base, handle, limit, BACKUP_TIMEOUT_MS, controller.signal),
    ));
  } finally {
    controller.abort();
  }
}

async function readThreadsFeed(
  base: string,
  handle: string,
  limit: number,
  timeoutMs: number,
  cancel?: AbortSignal,
): Promise<HotspotItemDraft[]> {
  const url = `${base}/threads/${encodeURIComponent(handle)}`;
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml,application/xml,text/xml' },
      redirect: 'follow',
      signal: cancel ? AbortSignal.any([timeout, cancel]) : timeout,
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
