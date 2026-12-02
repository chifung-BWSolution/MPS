import type { HotspotItemDraft } from '../../../../src/lib/hotspotRadar.ts';
import { parseThreadsSearchHtml } from '../../../../src/lib/hotspotThreads.ts';
import { HotspotProviderError } from './types.ts';

/**
 * Threads 公開搜尋。Browserless 以登出狀態打開頁面，不注入任何帳號 cookie。
 * 渲染結果沒有 like_count 或對不到貼文代碼時，不入榜。
 */

const BROWSERLESS_HOST = 'https://production-sfo.browserless.io/content';
const TIMEOUT_MS = 25_000;

function browserlessToken(): string {
  return (Deno.env.get('BROWSERLESS_TOKEN') ?? '').trim();
}

export function threadsSearchConfigured(): boolean {
  return browserlessToken().length > 0;
}

export async function fetchThreadsTopic(query: string, limit: number): Promise<HotspotItemDraft[]> {
  const token = browserlessToken();
  if (!token) {
    throw new HotspotProviderError(
      'provider_not_configured',
      'Threads 話題需要 BROWSERLESS_TOKEN 渲染公開搜尋頁。沒有讚數就不上榜，也不使用登入 cookie。',
      503,
      true,
    );
  }

  const pageUrl = `https://www.threads.com/search?q=${encodeURIComponent(query)}&serp_type=default`;
  const endpoint = new URL(BROWSERLESS_HOST);
  endpoint.searchParams.set('token', token);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: pageUrl,
        gotoOptions: { waitUntil: 'networkidle2', timeout: 20_000 },
        waitForTimeout: 1500,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HotspotProviderError('provider_unavailable', `Threads 公開搜尋連線失敗：${message}`, 502, true);
  }

  if (!response.ok) {
    const authFailed = response.status === 401 || response.status === 403;
    const limited = response.status === 429;
    throw new HotspotProviderError(
      authFailed ? 'provider_auth_failed' : limited ? 'provider_rate_limited' : 'provider_unavailable',
      `Threads 公開搜尋回應 ${response.status}`,
      authFailed ? response.status : limited ? 429 : 502,
      !authFailed,
    );
  }

  const html = await response.text();
  const posts = parseThreadsSearchHtml(html, limit);
  if (posts.length === 0) {
    throw new HotspotProviderError(
      'provider_unavailable',
      `Threads「${query}」的公開頁沒有讚數，這次不上熱榜`,
      502,
      true,
    );
  }

  return posts.map((post) => ({
    platform: 'threads',
    source_kind: 'hashtag',
    external_id: post.code,
    url: post.url,
    media_type: post.thumbnailUrl ? 'image' : 'unknown',
    caption: post.caption || null,
    thumbnail_url: post.thumbnailUrl,
    author_handle: post.author,
    author_name: null,
    author_followers: null,
    posted_at: post.publishedAt,
    likes: post.likes,
    comments: post.commentsKnown ? post.comments : 0,
    plays: null,
    ad_started_at: null,
    ad_active_days: null,
    ad_status: null,
    raw: {
      provider: 'threads_search',
      likes_source: 'threads_search',
      query,
      engagement_available: true,
      comments_available: post.commentsKnown,
    },
  }));
}
