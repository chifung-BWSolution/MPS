import {
  DEFAULT_AD_UNIT_PRICE_USD_PER_1000,
  DEFAULT_UNIT_PRICE_USD_PER_1000,
  type HotspotItemDraft,
  type HotspotKind,
  type HotspotPlatform,
} from '../../../../src/lib/hotspotRadar.ts';
import { createApifyProvider } from './apify.ts';
import { createIgRssProvider } from './ig-rss.ts';
import { browserlessConfigured, fetchMetaAds } from './meta-ads.ts';
import { fetchThreadsAccount } from './threads.ts';
import { HotspotProviderError, type HotspotProvider } from './types.ts';

/**
 * 只抓 Instagram、Facebook、Threads。
 *
 * 對標帳號：Instagram 公開 RSS。同一個 handle 會再試 Threads 時間線
 *   （RSSHub /threads/:user，GitHub DIYgod/RSSHub）。明確的 Threads 目標只抓 Threads。
 * Hashtag：Instagram，且只有已設定 Apify hashtag actor（每月重置的免費額度）才抓。
 *   Threads 公開來源沒有標籤頁。
 * 廣告：Facebook Meta 廣告庫。Browserless 月額度優先，每輪最多 4 個關鍵字；
 *   沒有 token 時改走已設定的 Apify 廣告 actor。
 */

const BROWSERLESS_PER_RUN = 4;

function envValue(name: string): string {
  return (Deno.env.get(name) ?? '').trim();
}

function envPrice(name: string, fallback: number): number {
  const raw = envValue(name);
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function apifyReady(actorEnv: string): boolean {
  return Boolean(envValue('HOTSPOT_APIFY_TOKEN') && envValue(actorEnv));
}

export function createFreeProvider(): HotspotProvider {
  const instagram = createIgRssProvider();
  let browserlessCalls = 0;
  const hashtagViaApify = apifyReady('HOTSPOT_APIFY_ACTOR_HASHTAG');
  const adsViaApify = apifyReady('HOTSPOT_APIFY_ACTOR_ADS') && !browserlessConfigured();

  return {
    name: 'free',
    maxConcurrency: 3,

    supports(): boolean {
      return true;
    },

    async fetchAccount(handle: string, limit: number, platform?: HotspotPlatform): Promise<HotspotItemDraft[]> {
      if (platform === 'threads') return fetchThreadsAccount(handle, limit);

      const [igResult, threadsResult] = await Promise.allSettled([
        instagram.fetchAccount(handle, limit),
        fetchThreadsAccount(handle, limit),
      ]);
      const items = [
        ...(igResult.status === 'fulfilled' ? igResult.value : []),
        ...(threadsResult.status === 'fulfilled' ? threadsResult.value : []),
      ];
      if (items.length > 0) return items;
      if (igResult.status === 'rejected') throw igResult.reason;
      throw threadsResult.status === 'rejected'
        ? threadsResult.reason
        : new HotspotProviderError('provider_unavailable', `沒有抓到 @${handle}`, 502, true);
    },

    async fetchHashtag(tag: string, limit: number): Promise<HotspotItemDraft[]> {
      if (!hashtagViaApify) {
        throw new HotspotProviderError(
          'provider_not_configured',
          'Hashtag 只抓 Instagram，需要 HOTSPOT_APIFY_TOKEN 與 HOTSPOT_APIFY_ACTOR_HASHTAG（Apify 每月 US$5 免費額度）。Threads 公開 RSS 沒有標籤頁。',
          503,
          true,
        );
      }
      return createApifyProvider().fetchHashtag(tag, limit);
    },

    async fetchAds(keyword: string, limit: number): Promise<HotspotItemDraft[]> {
      if (browserlessConfigured()) {
        if (browserlessCalls >= BROWSERLESS_PER_RUN) {
          throw new HotspotProviderError(
            'provider_rate_limited',
            `本輪 Browserless 已抓 ${BROWSERLESS_PER_RUN} 個廣告關鍵字，其餘留到下一輪以保護月額度`,
            429,
            true,
          );
        }
        browserlessCalls += 1;
        return fetchMetaAds(keyword, limit);
      }

      if (adsViaApify) return createApifyProvider().fetchAds(keyword, limit);

      throw new HotspotProviderError(
        'provider_not_configured',
        '廣告只抓 Facebook 廣告庫：需要 BROWSERLESS_TOKEN（Browserless 月額度）或 HOTSPOT_APIFY_ACTOR_ADS（Apify 每月 US$5 免費額度）',
        503,
        true,
      );
    },

    unitPricePer1000(kind: HotspotKind): number {
      if (kind === 'hashtag' && hashtagViaApify) {
        return envPrice('HOTSPOT_UNIT_PRICE_USD_PER_1000', DEFAULT_UNIT_PRICE_USD_PER_1000);
      }
      if (kind === 'ad_keyword' && adsViaApify) {
        return envPrice('HOTSPOT_UNIT_PRICE_ADS_USD_PER_1000', DEFAULT_AD_UNIT_PRICE_USD_PER_1000);
      }
      return 0;
    },
  };
}
