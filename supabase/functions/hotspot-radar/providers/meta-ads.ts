import { activeDaysFromDate, metaAdLibraryUrl, parseAdLibraryHtml } from '../../../../src/lib/hotspotAds.ts';
import type { HotspotItemDraft } from '../../../../src/lib/hotspotRadar.ts';
import { HotspotProviderError } from './types.ts';

/**
 * Meta 廣告庫。
 *
 * 匿名直連會被挑戰頁擋下（實測 403）。用專案既有的 Browserless
 * （production-sfo，額度隨方案每月刷新）渲染公開廣告庫頁，再抽出
 * Library ID、廣告主、文案、素材與開始日。每次呼叫一頁，呼叫端負責限流。
 */

const BROWSERLESS_HOST = 'https://production-sfo.browserless.io/content';
const TIMEOUT_MS = 25_000;

function browserlessToken(): string {
  return (Deno.env.get('BROWSERLESS_TOKEN') ?? '').trim();
}

function adCountry(): string {
  const country = (Deno.env.get('HOTSPOT_AD_COUNTRY') ?? 'HK').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : 'HK';
}

export function browserlessConfigured(): boolean {
  return browserlessToken().length > 0;
}

export async function fetchMetaAds(keyword: string, limit: number): Promise<HotspotItemDraft[]> {
  const token = browserlessToken();
  if (!token) {
    throw new HotspotProviderError(
      'provider_not_configured',
      '廣告來源未設定：需要 BROWSERLESS_TOKEN 渲染公開廣告庫。不使用登入 cookie。',
      503,
      true,
    );
  }

  const pageUrl = metaAdLibraryUrl(keyword, adCountry());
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
    throw new HotspotProviderError('provider_unavailable', `Browserless 連線失敗：${message}`, 502, true);
  }

  if (!response.ok) {
    const authFailed = response.status === 401 || response.status === 403;
    const limited = response.status === 429;
    throw new HotspotProviderError(
      authFailed ? 'provider_auth_failed' : limited ? 'provider_rate_limited' : 'provider_unavailable',
      `Browserless 回應 ${response.status}（廣告庫這輪先跳過，避免把月額度打光）`,
      authFailed ? response.status : limited ? 429 : 502,
      !authFailed,
    );
  }

  const html = await response.text();
  const ads = parseAdLibraryHtml(html, limit);
  if (ads.length === 0) {
    throw new HotspotProviderError(
      'provider_unavailable',
      `Meta 廣告庫沒有解析到「${keyword}」的廣告（可能是挑戰頁或這個關鍵字目前沒有投放）`,
      502,
      true,
    );
  }

  const now = Date.now();
  return ads.map((ad) => ({
    platform: 'facebook',
    source_kind: 'ad_keyword',
    external_id: ad.id,
    url: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(ad.id)}`,
    media_type: 'ad',
    caption: ad.body,
    thumbnail_url: ad.imageUrl,
    author_handle: null,
    author_name: ad.pageName,
    author_followers: null,
    posted_at: ad.startedOn ? `${ad.startedOn}T00:00:00.000Z` : null,
    likes: 0,
    comments: 0,
    plays: null,
    ad_started_at: ad.startedOn,
    ad_active_days: ad.startedOn ? activeDaysFromDate(ad.startedOn, now) : null,
    ad_status: ad.active ? 'active' : 'inactive',
    raw: {
      provider: 'meta_ads',
      country: adCountry(),
      engagement_available: false,
    },
  }));
}
