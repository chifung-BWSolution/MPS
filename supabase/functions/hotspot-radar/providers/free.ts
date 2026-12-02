import {
  type HotspotItemDraft,
  type HotspotKind,
  type HotspotPlatform,
} from '../../../../src/lib/hotspotRadar.ts';
import { createIgRssProvider } from './ig-rss.ts';
import { browserlessConfigured, fetchMetaAds } from './meta-ads.ts';
import { fetchThreadsTopic, threadsSearchConfigured } from './threads-search.ts';
import { fetchThreadsAccount } from './threads.ts';
import { fetchYouTubeTopic } from './youtube.ts';
import { HotspotProviderError, type HotspotProvider } from './types.ts';

/**
 * 免登入公開來源。不讀 cookie，也不把 Apify 當熱榜數據源。
 *
 * 話題：youtube:#詞 走公開搜尋（觀看數）；threads:#詞 走登出渲染，沒有讚數不上榜。
 * 純 Instagram 標籤沒有免登入互動數，不抓、不排名。
 * 對標帳號：Instagram／Threads 公開 RSS，只作最新文案。
 * 廣告：Facebook 廣告庫公開頁，依投放天數，不把缺少的讚數當分數。
 * Browserless 每輪最多 4 次，廣告與 Threads 話題共用。
 */

/**
 * Browserless 每輪最多幾次公開頁渲染。
 *
 * 計劃書 §二 的容量算例是每日 6 次、31 日 186 units；每日 3 次掃描
 * （09:00／14:00／19:00）＝每輪 2 次。需要更多時用環境變數調整，
 * 不要直接改大常數（會破壞免費容量預算）。
 */
const BROWSERLESS_PER_RUN = (() => {
  const raw = Number(Deno.env.get('HOTSPOT_BROWSERLESS_PER_RUN') ?? '2');
  if (!Number.isFinite(raw)) return 2;
  return Math.min(Math.max(Math.floor(raw), 1), 10);
})();

export function createFreeProvider(): HotspotProvider {
  const instagram = createIgRssProvider();
  let browserlessCalls = 0;

  function takeBrowserlessSlot(label: string): void {
    if (browserlessCalls >= BROWSERLESS_PER_RUN) {
      throw new HotspotProviderError(
        'provider_rate_limited',
        `本輪公開頁渲染已用完 ${BROWSERLESS_PER_RUN} 次，${label}留到下一輪`,
        429,
        true,
      );
    }
    browserlessCalls += 1;
  }

  return {
    name: 'free',
    maxConcurrency: 3,

    supports(): boolean {
      return true;
    },

    async fetchAccount(handle: string, limit: number, platform?: HotspotPlatform): Promise<HotspotItemDraft[]> {
      if (platform === 'facebook') {
        throw new HotspotProviderError(
          'provider_not_configured',
          'FB 公開專頁自然帖需要 Apify 專頁 actor；免費路由沒有登出可讀的專頁內容（來源尚未接入）',
          503,
          true,
        );
      }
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

    async fetchHashtag(tag: string, limit: number, platform?: HotspotPlatform): Promise<HotspotItemDraft[]> {
      if (platform === 'youtube') return fetchYouTubeTopic(tag, limit);
      if (platform === 'threads') {
        if (!threadsSearchConfigured()) {
          throw new HotspotProviderError(
            'provider_not_configured',
            'Threads 話題需要 BROWSERLESS_TOKEN 渲染公開搜尋頁。沒有讚數就不上榜。',
            503,
            true,
          );
        }
        takeBrowserlessSlot('Threads 話題');
        return fetchThreadsTopic(tag, limit);
      }
      throw new HotspotProviderError(
        'provider_not_configured',
        'Instagram 標籤沒有免登入的互動數，不進入熱榜。話題請用 youtube:#關鍵字 或 threads:#關鍵字。',
        503,
        true,
      );
    },

    async fetchAds(keyword: string, limit: number): Promise<HotspotItemDraft[]> {
      if (!browserlessConfigured()) {
        throw new HotspotProviderError(
          'provider_not_configured',
          '廣告只抓 Facebook 公開廣告庫，需要 BROWSERLESS_TOKEN。不使用登入 cookie。',
          503,
          true,
        );
      }
      takeBrowserlessSlot('廣告關鍵字');
      return fetchMetaAds(keyword, limit);
    },

    unitPricePer1000(_kind: HotspotKind): number {
      return 0;
    },
  };
}
