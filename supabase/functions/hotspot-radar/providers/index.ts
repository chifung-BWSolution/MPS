import type { HotspotItemDraft, HotspotKind, HotspotPlatform } from '../../../../src/lib/hotspotRadar.ts';
import { createApifyProvider } from './apify.ts';
import { createFreeProvider } from './free.ts';
import { createMockProvider } from './mock.ts';
import { HotspotProviderError, type HotspotProvider } from './types.ts';

export { HotspotProviderError };
export type { HotspotProvider };

/**
 * 解析要用的供應商：
 *   ig_rss / free  免費路由（Instagram RSS、Threads RSS、Browserless 廣告庫）
 *   apify          付費 actor（需 token）
 *   mock           本機示範
 * 未設定時維持 apify，避免沒有 token 的環境默默改走別的來源。
 */
export function resolveProvider(): HotspotProvider {
  const raw = (Deno.env.get("HOTSPOT_PROVIDER") ?? '').trim().toLowerCase();
  const name = raw || 'apify';

  if (name === 'ig_rss' || name === 'ig-rss' || name === 'free') return createFreeProvider();
  if (name === 'mock') return createMockProvider();
  if (name === 'apify') return createApifyProvider();

  throw new HotspotProviderError(
    'provider_not_configured',
    `不支援的 HOTSPOT_PROVIDER：${name}（可用：ig_rss / free / apify / mock）`,
    503,
    false,
  );
}

/** 依目標類型分派；index.ts 不需要知道 provider 內部細節 */
export async function fetchTargetItems(
  provider: HotspotProvider,
  target: { kind: HotspotKind; value: string; platform?: HotspotPlatform },
  limit: number,
): Promise<HotspotItemDraft[]> {
  if (target.kind === 'account') return provider.fetchAccount(target.value, limit, target.platform);
  if (target.kind === 'hashtag') return provider.fetchHashtag(target.value, limit, target.platform);
  return provider.fetchAds(target.value, limit);
}
