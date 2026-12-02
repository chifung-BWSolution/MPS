import type { HotspotItemDraft } from '../../../../src/lib/hotspotRadar.ts';
import { parseYouTubeSearchHtml } from '../../../../src/lib/hotspotYoutube.ts';
import { HotspotProviderError } from './types.ts';

/**
 * YouTube 公開搜尋。普通 HTTP，不經 Browserless，不帶登入 cookie。
 * 指標是觀看數。沒有觀看數字的影片不會入榜。
 */

const TIMEOUT_MS = 12_000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export async function fetchYouTubeTopic(query: string, limit: number): Promise<HotspotItemDraft[]> {
  const url = new URL('https://www.youtube.com/results');
  url.searchParams.set('search_query', query);
  url.searchParams.set('hl', 'zh-Hant');
  url.searchParams.set('gl', 'HK');

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html',
        'accept-language': 'zh-Hant,zh;q=0.9,en;q=0.4',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new HotspotProviderError('provider_unavailable', `YouTube 搜尋連線失敗：${message}`, 502, true);
  }

  if (!response.ok) {
    throw new HotspotProviderError(
      response.status === 429 ? 'provider_rate_limited' : 'provider_unavailable',
      `YouTube 搜尋回應 ${response.status}`,
      response.status === 429 ? 429 : 502,
      true,
    );
  }

  const html = await response.text();
  if (!html.includes('ytInitialData') && !html.includes('videoRenderer')) {
    throw new HotspotProviderError('provider_unavailable', 'YouTube 搜尋頁沒有公開結果', 502, true);
  }

  const videos = parseYouTubeSearchHtml(html, limit);
  if (videos.length === 0) {
    throw new HotspotProviderError(
      'provider_unavailable',
      `YouTube「${query}」沒有可讀的觀看數，這次不上熱榜`,
      502,
      true,
    );
  }
  return videos.map((video) => ({
    platform: 'youtube',
    source_kind: 'hashtag',
    external_id: video.id,
    url: video.url,
    media_type: 'video',
    caption: video.title || null,
    thumbnail_url: video.thumbnailUrl,
    author_handle: null,
    author_name: video.author,
    author_followers: null,
    posted_at: video.postedAt,
    likes: 0,
    comments: 0,
    plays: video.views,
    ad_started_at: null,
    ad_active_days: null,
    ad_status: null,
    raw: {
      provider: 'youtube_search',
      query,
      engagement_available: true,
      engagement_metric: 'views',
    },
  }));
}
