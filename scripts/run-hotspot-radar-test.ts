/**
 * 熱點雷達 · 純函式與接線自測
 *
 * 用法：node scripts/run-hotspot-radar-test.ts（或 npm run hotspot:test）
 * 不引入測試框架，與 scripts/run-seo-radar-test.ts 同一風格。
 *
 * 開發中途可只跑純函式：HOTSPOT_SKIP_WIRING=1 node scripts/run-hotspot-radar-test.ts
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HOTSPOT_AD_LONG_RUNNING_DAYS,
  HOTSPOT_MEDIAN_MIN_SAMPLE,
  HOTSPOT_SORT_KEYS,
  budgetPercent,
  budgetState,
  buildItemPayload,
  classifyInstagramMediaType,
  classifyProviderStatus,
  compareBySort,
  computeItemComputed,
  computeMedian,
  computeRelativeHeat,
  computeTargetsRemaining,
  engagementOf,
  estimateCostUsd,
  hongKongMonthKey,
  instagramPermalinkFromOEmbedHtml,
  isHotItem,
  itemsForKind,
  mapProviderItem,
  monthSpend,
  normalizeAdKeyword,
  normalizeHandle,
  normalizeHashtag,
  asHotspotPlatform,
  itemEngagement,
  normalizeTarget,
  parseLooseDate,
  parseThreadsAccount,
  planBudget,
  platformForKind,
  relativeHeatLayer,
  safeExternalUrl,
  sortHotspotItems,
  unitPriceForKind,
  type HotspotBudgetPrices,
  type HotspotKind,
  type HotspotSortableItem,
} from '../src/lib/hotspotRadar.ts';
import {
  HOTSPOT_PAGE_SIZE,
  boardDomainOptions,
  boardSlugsForDomain,
  feedItemVisible,
  feedOrFilter,
  hotspotFeedOrder,
  isRankView,
  sanitizeHotspotFilters,
  sortByFeedRank,
  viewVerdict,
} from '../src/lib/hotspotFeed.ts';
import {
  HOTSPOT_BOARD_SEEDS,
  HOTSPOT_GATE_VERSION,
  HOTSPOT_PROVIDER_QUOTAS,
  HOTSPOT_VERDICT_LABEL,
  backoffUntil,
  boardCategoryPath,
  buildMaterialCard,
  captionHash,
  captionSubstance,
  classifyFailure,
  classifyRunOutcome,
  coerceGateRows,
  compareEditorial,
  contentFingerprint,
  effectiveVerdict,
  engagementDisplay,
  extractQuantities,
  fallbackGateResult,
  findRepostOrigin,
  inEditorialToday,
  isBackfilledPost,
  isSameRepost,
  migrateLegacyHotspotFilters,
  normalizeBoardGateBatch,
  normalizeBoardGateResults,
  normalizeGateBatch,
  normalizeGateResult,
  observationVelocity,
  planQuotaReservation,
  quantityAppears,
  quotaDaysRemaining,
  sortByEditorialRank,
  summarizeCoverage,
  textSimilarity,
  validateBoardConfig,
} from '../src/lib/hotspotEditorial.ts';
import { activeDaysFromDate, parseAdLibraryHtml } from '../src/lib/hotspotAds.ts';
import { mapItems } from '../supabase/functions/hotspot-radar/providers/types.ts';
import { parseThreadsFeed, parseThreadsSearchHtml } from '../src/lib/hotspotThreads.ts';
import { instagramCounters } from '../supabase/functions/hotspot-radar/public-likes.ts';
import { parseRelativePostedAt, parseViewCount, parseYouTubeSearchHtml } from '../src/lib/hotspotYoutube.ts';
import {
  formatTranslatedCaption,
  parseGoogleTranslate,
  shouldTranslateCaption,
} from '../src/lib/hotspotTranslate.ts';

let passed = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (error) {
    console.log(`  ✗ ${name}`);
    throw error;
  }
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_WIRING = process.env.HOTSPOT_SKIP_WIRING === '1';

function read(relativePath: string): string {
  return readFileSync(join(root, relativePath), 'utf8');
}

// ============================================================
// 1. 監測目標正規化
// ============================================================
console.log('\n1. 監測目標正規化');

check('@handle → 去掉 @，保留原大小寫', () => {
  assert.equal(normalizeHandle('@BW_Design'), 'BW_Design');
});

check('instagram 個人頁 URL → handle', () => {
  assert.equal(normalizeHandle('https://www.instagram.com/bw.design/?hl=zh-hk'), 'bw.design');
});

check('空值／含空白 → 不合法', () => {
  assert.equal(normalizeHandle('   '), '');
  assert.equal(normalizeHandle('bad handle'), '');
  assert.equal(normalizeHandle(null), '');
});

check('超長 handle（31 字）→ 不合法', () => {
  assert.equal(normalizeHandle('a'.repeat(31)), '');
  assert.equal(normalizeHandle('a'.repeat(30)), 'a'.repeat(30));
});

check('#hashtag → 去掉 #', () => {
  assert.equal(normalizeHashtag('#網頁設計'), '網頁設計');
});

check('hashtag 探索頁 URL → hashtag', () => {
  assert.equal(normalizeHashtag('instagram.com/explore/tags/foodhk/'), 'foodhk');
});

check('hashtag 去掉內部空白；超長／純符號 → 不合法', () => {
  assert.equal(normalizeHashtag('# 網 頁 設 計'), '網頁設計');
  assert.equal(normalizeHashtag('#'), '');
  assert.equal(normalizeHashtag('#a'.repeat(0) + 'x'.repeat(51)), '');
});

check('廣告關鍵字：NFKC＋壓縮空白＋長度 2–80', () => {
  assert.equal(normalizeAdKeyword('  室內   設計  '), '室內 設計');
  assert.equal(normalizeAdKeyword('a'), '');
  assert.equal(normalizeAdKeyword('！？'), '');
  assert.equal(normalizeAdKeyword('x'.repeat(81)), '');
});

check('Threads 網址算對標帳號，純 @handle 仍是 Instagram', () => {
  const target = normalizeTarget('account', 'https://www.threads.com/@sephorahk');
  assert.equal(target.valid, true);
  assert.equal(target.platform, 'threads');
  assert.equal(target.value, 'sephorahk');
  assert.equal(target.value_normalized, 'sephorahk');
  assert.equal(parseThreadsAccount('threads:@hkwatsons')?.value, 'hkwatsons');
  assert.equal(parseThreadsAccount('@brand_hk'), null);
  assert.equal(normalizeTarget('account', '@brand_hk').platform, 'instagram');
  assert.equal(asHotspotPlatform('threads'), 'threads');
  assert.equal(asHotspotPlatform('youtube'), 'youtube');
  assert.equal(asHotspotPlatform('tiktok'), 'instagram');
});

check('熱度只計讚與留言；觀看榜用播放數', () => {
  assert.equal(itemEngagement({ likes: 3, comments: 1 }), 4);
  assert.equal(itemEngagement({
    likes: 0,
    comments: 0,
    plays: 14027,
    raw: { engagement_metric: 'views', engagement_available: true },
  }), 14027);
});

check('normalizeTarget：account／hashtag 走 Instagram，廣告走 Facebook', () => {
  assert.equal(platformForKind('account'), 'instagram');
  assert.equal(platformForKind('hashtag'), 'instagram');
  assert.equal(platformForKind('ad_keyword'), 'facebook');
  assert.equal(normalizeTarget('account', '@abc').platform, 'instagram');
  assert.equal(normalizeTarget('ad_keyword', 'abc').platform, 'facebook');
  const youtube = normalizeTarget('hashtag', 'youtube:#護膚');
  assert.equal(youtube.valid, true);
  assert.equal(youtube.platform, 'youtube');
  assert.equal(youtube.value, '護膚');
  const threadsTopic = normalizeTarget('hashtag', 'threads:#glass skin');
  assert.equal(threadsTopic.platform, 'threads');
  assert.equal(threadsTopic.value, 'glass skin');
  assert.equal(normalizeTarget('hashtag', '#護膚').platform, 'instagram');
});

check('normalizeTarget：Facebook 公開專頁（計劃書 §二）', () => {
  const page = normalizeTarget('account', 'https://www.facebook.com/zao.hk');
  assert.equal(page.valid, true);
  assert.equal(page.platform, 'facebook');
  assert.equal(page.value, 'https://www.facebook.com/zao.hk');
  assert.equal(page.value_normalized, 'https://www.facebook.com/zao.hk');

  const prefixed = normalizeTarget('account', 'facebook:zao.hk');
  assert.equal(prefixed.platform, 'facebook');
  assert.equal(prefixed.value, 'https://www.facebook.com/zao.hk');
  assert.equal(normalizeTarget('account', 'facebook:@zao.hk').platform, 'facebook');

  const profile = normalizeTarget('account', 'https://www.facebook.com/profile.php?id=123456789');
  assert.equal(profile.platform, 'facebook');
  assert.equal(profile.value, 'https://www.facebook.com/profile.php?id=123456789');

  // 廣告庫／群組／搜尋不是專頁，不可當自然帖目標
  for (const bad of [
    'https://www.facebook.com/ads/library/?id=123',
    'https://www.facebook.com/groups/beautyhk',
    'https://www.facebook.com/search/top?q=beauty',
    'https://www.facebook.com/watch/?v=123',
  ]) {
    assert.equal(normalizeTarget('account', bad).valid, false, bad);
  }
  // 純 handle 仍然是 Instagram，不會被誤判成 FB
  assert.equal(normalizeTarget('account', '@brand_hk').platform, 'instagram');
  assert.equal(normalizeTarget('account', 'brand_hk').platform, 'instagram');
});

check('normalizeTarget：唯一鍵用小寫，顯示保留原樣', () => {
  const target = normalizeTarget('account', '@BW_Design');
  assert.equal(target.valid, true);
  assert.equal(target.value, 'BW_Design');
  assert.equal(target.value_normalized, 'bw_design');
  assert.equal(normalizeTarget('account', '').valid, false);
  assert.equal(normalizeTarget('account', '').reason, 'handle_invalid');
});

check('外語才翻譯，中文與已翻譯正文略過', () => {
  assert.equal(shouldTranslateCaption('New cushion foundation'), true);
  assert.equal(shouldTranslateCaption('新氣墊粉底來了'), false);
  assert.equal(shouldTranslateCaption('（翻譯自：英語）新氣墊粉底來了'), false);
  assert.equal(shouldTranslateCaption(''), false);
});

check('Google 翻譯結果組成「翻譯自」前綴', () => {
  const parsed = parseGoogleTranslate([[['新氣墊粉底來了', 'New cushion foundation']], null, 'en']);
  assert.deepEqual(parsed, { text: '新氣墊粉底來了', language: 'en' });
  assert.equal(formatTranslatedCaption('en', '新氣墊粉底來了'), '（翻譯自：英語）新氣墊粉底來了');
  assert.equal(parseGoogleTranslate([[['原文']], null, 'zh-CN']), null);
});

check('Threads RSS 抽出貼文代碼、作者與時間', () => {
  const xml = `<item><title>@sephorahk: 最後機會</title><link>https://www.threads.com/t/DgWA2_ZjTFB</link><pubDate>Sun, 29 Nov 2026 16:02:11 GMT</pubDate><description>&lt;img src="https://cdn.example/a.jpg"&gt;</description></item>`;
  const posts = parseThreadsFeed(xml, 5);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].code, 'DgWA2_ZjTFB');
  assert.equal(posts[0].author, 'sephorahk');
  assert.equal(posts[0].caption, '最後機會');
  assert.equal(posts[0].publishedAt, '2026-11-29T16:02:11.000Z');
  assert.equal(posts[0].thumbnailUrl, 'https://cdn.example/a.jpg');
  const doubled = `<item><title>@sephorahk: 封面</title><link>https://www.threads.com/t/DgWA2_ZjTFB</link><description>&lt;video poster="https://cdn.example/v.jpg?a=1&amp;amp;b=2"&gt;&lt;/video&gt;</description></item>`;
  const withPoster = parseThreadsFeed(doubled, 5);
  assert.equal(withPoster[0].thumbnailUrl, 'https://cdn.example/v.jpg?a=1&b=2');
  assert.equal(parseThreadsSearchHtml('<html>login</html>', 5).length, 0);
  const searchHtml = '{"code":"DgWA2ZjTFB","like_count":18,"caption":{"text":"熱貼"},"username":"sephorahk","taken_at":1764547200,"url":"https:\\/\\/cdn.example\\/a.jpg?x=1\\u0026y=2"}';
  const found = parseThreadsSearchHtml(searchHtml, 5);
  assert.equal(found.length, 1);
  assert.equal(found[0].likes, 18);
  assert.equal(found[0].caption, '熱貼');
  assert.equal(found[0].thumbnailUrl, 'https://cdn.example/a.jpg?x=1&y=2');
});

check('只記可對回同一原帖的實測互動數', () => {
  const meta = '<meta property="og:url" content="https://www.instagram.com/brand/p/ABCD12345/">' +
    '<meta property="og:description" content="1,234 likes, 0 comments - brand on Monday">';
  assert.deepEqual(instagramCounters(meta, 'ABCD12345'), { likes: 1234, comments: 0 });
  assert.equal(instagramCounters(meta, 'OTHER12345'), null);
  assert.equal(instagramCounters(meta.replace('1,234', '1.2K'), 'ABCD12345'), null);
  assert.equal(instagramCounters('<html>log in</html>', 'ABCD12345'), null);
  const posts = parseThreadsSearchHtml('[{"code":"AAAA12345"},{"code":"BBBB12345","like_count":5}]', 5);
  assert.deepEqual(posts.map(post => post.code), ['BBBB12345']);
});

check('YouTube 公開搜尋抽出觀看數與穩定縮圖', () => {
  const now = Date.parse('2026-12-01T06:00:00.000Z');
  assert.equal(parseViewCount('收看次數：14,027 次'), 14027);
  assert.equal(parseViewCount('1.2M views'), 1_200_000);
  assert.equal(parseViewCount('3.5萬次收看'), 35000);
  assert.equal(parseRelativePostedAt('11 小時前', now), new Date(now - 11 * 3_600_000).toISOString());
  const html = '"videoRenderer":{"videoId":"FVcsEOVqohI","title":{"runs":[{"text":"玻璃肌"}]},"longBylineText":{"runs":[{"text":"James Welsh"}]},"publishedTimeText":{"simpleText":"11 小時前"},"viewCountText":{"simpleText":"收看次數：14,027 次"}';
  const videos = parseYouTubeSearchHtml(html, 5, now);
  assert.equal(videos.length, 1);
  assert.equal(videos[0].views, 14027);
  assert.equal(videos[0].thumbnailUrl, 'https://i.ytimg.com/vi/FVcsEOVqohI/hqdefault.jpg');
  assert.equal(videos[0].author, 'James Welsh');
  assert.equal(parseYouTubeSearchHtml('"videoRenderer":{"videoId":"FVcsEOVqohI","title":{"runs":[{"text":"沒有觀看"}]}}', 5).length, 0);
});

check('廣告庫 HTML 抽出 Library ID、文案與開始日', () => {
  const html = 'x'.repeat(600) + '{"ad_archive_id":"2318708861943315","page_name":"ZAO HK","snapshot":{"body":{"text":"天然粉底棒"},"images":[{"original_image_url":"https://scontent.xx.fbcdn.net/a.jpg"}]},"start_date":1767225600,"is_active":true}';
  const ads = parseAdLibraryHtml(html, 5);
  assert.equal(ads.length, 1);
  assert.equal(ads[0].id, '2318708861943315');
  assert.equal(ads[0].pageName, 'ZAO HK');
  assert.equal(ads[0].body, '天然粉底棒');
  assert.equal(ads[0].startedOn, '2026-01-01');
  assert.equal(activeDaysFromDate('2026-01-01', Date.parse('2026-01-11T00:00:00.000Z')), 10);
  assert.deepEqual(parseAdLibraryHtml('<html>executeChallenge</html>'), []);
});

// ============================================================
// 2. 中位數、互動與相對熱度
// ============================================================
console.log('\n2. 中位數、互動與相對熱度');

check('computeMedian：空陣列回 0', () => {
  assert.equal(computeMedian([]), 0);
});

check('computeMedian：奇數取中間', () => {
  assert.equal(computeMedian([3, 1, 2]), 2);
});

check('computeMedian：偶數取中間兩數平均', () => {
  assert.equal(computeMedian([1, 2, 3, 4]), 2.5);
});

check('computeMedian：忽略非有限值', () => {
  assert.equal(computeMedian([10, Number.NaN, 5]), 7.5);
});

check('engagementOf：讚＋留言，負數與非數字當 0', () => {
  assert.equal(engagementOf(10, 5), 15);
  assert.equal(engagementOf(-3, 'abc'), 0);
  assert.equal(engagementOf('7', 3), 10);
});

check('computeRelativeHeat：正常回倍數（2 位小數）', () => {
  assert.deepEqual(computeRelativeHeat(1000, 500, 10), { relative_heat: 2, low_sample: false });
  assert.deepEqual(computeRelativeHeat(100, 300, 10), { relative_heat: 0.33, low_sample: false });
});

check('computeRelativeHeat：樣本 <5 → NULL 且 low_sample', () => {
  assert.deepEqual(computeRelativeHeat(1000, 500, HOTSPOT_MEDIAN_MIN_SAMPLE - 1), {
    relative_heat: null,
    low_sample: true,
  });
});

check('computeRelativeHeat：中位數 0 → NULL 但不是 low_sample', () => {
  assert.deepEqual(computeRelativeHeat(100, 0, 10), { relative_heat: null, low_sample: false });
});

check('computeItemComputed：帳號類才算 median 與相對熱度', () => {
  const account = computeItemComputed({ source_kind: 'account', likes: 120, comments: 30 }, 500, 12);
  assert.equal(account.engagement, 150);
  assert.equal(account.account_median_engagement, 500);
  assert.equal(account.relative_heat, 0.3);
  assert.equal(account.sample_size, 12);
  assert.equal(account.low_sample, false);

  const hashtag = computeItemComputed({ source_kind: 'hashtag', likes: 120, comments: 30 }, 500, 12);
  assert.equal(hashtag.account_median_engagement, null);
  assert.equal(hashtag.relative_heat, null);
  assert.equal(hashtag.sample_size, 0);
  assert.equal(hashtag.low_sample, false);

  const instagram = computeItemComputed({
    source_kind: 'account',
    platform: 'instagram',
    likes: 120,
    comments: 30,
    raw: { engagement_available: false },
  }, 500, 12);
  assert.equal(instagram.relative_heat, null);
  assert.equal(instagram.engagement, 150);

  const youtube = computeItemComputed({
    source_kind: 'hashtag',
    platform: 'youtube',
    likes: 0,
    comments: 0,
    plays: 1000,
    raw: { engagement_metric: 'views', engagement_available: true },
  }, 500, 12);
  assert.equal(youtube.engagement, 1000);
  assert.equal(youtube.relative_heat, 2);
});

check('computeItemComputed：帳號樣本不足 → low_sample', () => {
  const computed = computeItemComputed({ source_kind: 'account', likes: 10, comments: 0 }, 100, 3);
  assert.equal(computed.relative_heat, null);
  assert.equal(computed.low_sample, true);
});

// ============================================================
// 3. 排序（五種，全序）
// ============================================================
console.log('\n3. 排序');

const sortFixtures: HotspotSortableItem[] = [
  { id: 'a', source_kind: 'hashtag', engagement: 100, relative_heat: null, posted_at: '2026-11-01T00:00:00.000Z', ad_active_days: null },
  { id: 'b', source_kind: 'account', engagement: 900, relative_heat: null, posted_at: '2026-11-02T00:00:00.000Z', ad_active_days: null },
  { id: 'c', source_kind: 'account', engagement: 50, relative_heat: 3.2, posted_at: '2026-10-01T00:00:00.000Z', ad_active_days: null },
  { id: 'd', source_kind: 'hashtag', engagement: 80, relative_heat: 2.1, posted_at: '2026-10-05T00:00:00.000Z', ad_active_days: null },
  { id: 'e', source_kind: 'account', engagement: 70, relative_heat: 1.6, posted_at: '2026-10-06T00:00:00.000Z', ad_active_days: null },
  { id: 'f', source_kind: 'ad_keyword', engagement: 0, relative_heat: null, posted_at: '2026-10-07T00:00:00.000Z', ad_active_days: 30 },
  { id: 'g', source_kind: 'ad_keyword', engagement: 0, relative_heat: null, posted_at: '2026-10-08T00:00:00.000Z', ad_active_days: 12 },
];

function idsFor(sort: Parameters<typeof sortHotspotItems>[1]): string {
  return sortHotspotItems(sortFixtures, sort)
    .map((item) => item.id)
    .join(',');
}

check('相對熱度分層邊界：3 / 2 / 1.5 / NULL', () => {
  assert.equal(relativeHeatLayer(3), 0);
  assert.equal(relativeHeatLayer(2.99), 1);
  assert.equal(relativeHeatLayer(2), 1);
  assert.equal(relativeHeatLayer(1.5), 2);
  assert.equal(relativeHeatLayer(1.49), 3);
  assert.equal(relativeHeatLayer(null), 3);
});

check('綜合：先分層，層內自然內容先於廣告', () => {
  assert.equal(idsFor('composite'), 'c,d,e,b,a,f,g');
});

check('絕對互動：互動 desc', () => {
  assert.equal(idsFor('engagement'), 'b,a,d,e,c,g,f');
});

check('相對熱度：NULL 排最後', () => {
  assert.equal(idsFor('relative'), 'c,d,e,a,b,f,g');
});

check('最新：posted_at desc，NULL 最後', () => {
  assert.equal(idsFor('newest'), 'b,a,g,f,e,d,c');
});

check('廣告投放天數：天數 desc，非廣告排最後', () => {
  assert.equal(idsFor('ad_days'), 'f,g,b,a,d,e,c');
});

check('同分時以 id 決勝（全序，不亂跳）', () => {
  const tie: HotspotSortableItem[] = [
    { id: 'z', source_kind: 'hashtag', engagement: 5, relative_heat: null, posted_at: null, ad_active_days: null },
    { id: 'a', source_kind: 'hashtag', engagement: 5, relative_heat: null, posted_at: null, ad_active_days: null },
  ];
  assert.equal(sortHotspotItems(tie, 'engagement').map((item) => item.id).join(','), 'a,z');
  assert.equal(sortHotspotItems(tie, 'newest').map((item) => item.id).join(','), 'a,z');
});

check('compareBySort 直接呼叫與 sortHotspotItems 一致', () => {
  const sorted = sortHotspotItems(sortFixtures, 'composite');
  for (let index = 0; index < sorted.length - 1; index += 1) {
    assert.ok(compareBySort(sorted[index], sorted[index + 1], 'composite') <= 0);
  }
});

check('sortHotspotItems 不改動原陣列', () => {
  const before = sortFixtures.map((item) => item.id).join(',');
  const copy = [...sortFixtures];
  sortHotspotItems(sortFixtures, 'newest');
  assert.equal(sortFixtures.map((item) => item.id).join(','), before);
  assert.notEqual(copy.map((item) => item.id).join(','), 'c,d,e,b,a,f,g');
});

check('HOTSPOT_SORT_KEYS 五種齊全', () => {
  assert.equal(HOTSPOT_SORT_KEYS.length, 5);
  assert.deepEqual([...HOTSPOT_SORT_KEYS], ['composite', 'engagement', 'relative', 'newest', 'ad_days']);
});

check('熱榜排序鍵與 sortHotspotItems 全序一致（選了平台即進入熱榜模式）', () => {
  const extra: HotspotSortableItem[] = [
    ...sortFixtures,
    { id: 'h', source_kind: 'ad_keyword', engagement: 10, relative_heat: 4, posted_at: '2026-09-01T00:00:00.000Z', ad_active_days: null },
    { id: 'i', source_kind: 'account', engagement: 70, relative_heat: 1.6, posted_at: null, ad_active_days: null },
  ];
  for (const sort of HOTSPOT_SORT_KEYS) {
    const filters = sanitizeHotspotFilters({ platform: 'threads', sort, days: 30 });
    assert.equal(isRankView(filters), true, `平台已選，${sort} 應走熱榜排序`);
    assert.equal(
      sortByFeedRank(extra, filters).map((item) => item.id).join(','),
      sortHotspotItems(extra, sort).map((item) => item.id).join(','),
      sort,
    );
  }
  const tie: HotspotSortableItem[] = [
    { id: 'z', source_kind: 'hashtag', engagement: 5, relative_heat: null, posted_at: null, ad_active_days: null },
    { id: 'a', source_kind: 'hashtag', engagement: 5, relative_heat: null, posted_at: null, ad_active_days: null },
  ];
  for (const sort of HOTSPOT_SORT_KEYS) {
    const filters = sanitizeHotspotFilters({ platform: 'threads', sort, days: 30 });
    assert.equal(
      sortByFeedRank(tie, filters).map((item) => item.id).join(','),
      sortHotspotItems(tie, sort).map((item) => item.id).join(','),
      sort,
    );
  }
});

check('編輯台排序：可開稿 → 待補 → 排除，同層按原始發布時間新到舊', () => {
  const filters = sanitizeHotspotFilters({});
  assert.equal(isRankView(filters), false, '預設應該是編輯台視圖');
  const items = [
    { id: 'a', verdict: 'excluded' as const, first_posted_at: '2026-11-27T00:00:00.000Z' },
    { id: 'b', verdict: 'publishable' as const, first_posted_at: '2026-11-25T00:00:00.000Z' },
    { id: 'c', verdict: 'needs_evidence' as const, first_posted_at: '2026-11-26T00:00:00.000Z' },
    { id: 'd', verdict: 'publishable' as const, first_posted_at: '2026-11-26T00:00:00.000Z', reviewed_verdict: 'excluded' as const },
  ];
  assert.equal(sortByEditorialRank(items).map((item) => item.id).join(','), 'b,c,a,d');
  assert.equal(compareEditorial(items[0], items[1]) > 0, true);
});

check('人工更正優先於規則結論（effectiveVerdict）', () => {
  assert.equal(effectiveVerdict({ verdict: 'needs_evidence' }), 'needs_evidence');
  assert.equal(effectiveVerdict({ verdict: 'needs_evidence', reviewed_verdict: 'publishable' }), 'publishable');
  assert.equal(effectiveVerdict({}), 'needs_evidence');
});

check('相對熱度的第二鍵在 NULL 時不比互動；排序鍵欄位正確', () => {
  const filters = sanitizeHotspotFilters({ platform: 'threads', sort: 'relative' });
  const relative = hotspotFeedOrder(filters).map((order) => order.column);
  assert.deepEqual(relative, ['relative_heat', 'relative_tie', 'id']);
  const newest = sanitizeHotspotFilters({ platform: 'threads', sort: 'newest' });
  const nullable = hotspotFeedOrder(newest).find((order) => order.column === 'posted_at');
  assert.equal(nullable?.nullsFirst, false);
});

check('今日可開稿：時間窗看判讀或原始發布；爆款條件另組 AND', () => {
  const now = Date.parse('2026-11-27T00:00:00.000Z');
  const plain = feedOrFilter({ view: 'today', days: 30, onlyHot: false }, now);
  assert.equal(plain, null);
  assert.equal(feedOrFilter({ view: 'today', days: 7, onlyHot: true }, now), null);
  // 待補／排除／未判讀不設時間窗（要能翻查舊的錯收與錯殺）
  assert.equal(feedOrFilter({ view: 'needs_evidence', days: 7, onlyHot: false }, now), null);
  assert.equal(feedOrFilter({ view: 'excluded', days: 7, onlyHot: false }, now), null);
  assert.equal(feedOrFilter({ view: 'ungated', days: 7, onlyHot: false }, now), null);
});

check('列表可見性：今日/近期用時間窗，待補不設窗，收藏只看收藏', () => {
  const now = Date.parse('2026-11-27T00:00:00.000Z');
  const today = sanitizeHotspotFilters({ view: 'today' });
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: '2026-11-26T12:00:00.000Z', rising_evidence: { first_at: '2026-11-26T12:00:00.000Z' }, verdict: 'publishable', favorite: null },
      today,
      now,
    ),
    true,
  );
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: '2026-11-20T12:00:00.000Z', verdict: 'publishable', favorite: null },
      today,
      now,
    ),
    false,
  );

  const needs = sanitizeHotspotFilters({ view: 'needs_evidence' });
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, gate_version: HOTSPOT_GATE_VERSION, verdict: 'needs_evidence', favorite: null },
      needs,
      now,
    ),
    true,
  );
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, verdict: 'publishable', favorite: null },
      needs,
      now,
    ),
    false,
  );
  // 未判讀項目的預設 verdict 也是 needs_evidence，但不可算進「待補」
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, gate_version: null, verdict: 'needs_evidence', favorite: null },
      needs,
      now,
    ),
    false,
  );

  const ungated = sanitizeHotspotFilters({ view: 'ungated' });
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, gate_version: null, verdict: 'needs_evidence', favorite: null },
      ungated,
      now,
    ),
    true,
  );
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, gate_version: HOTSPOT_GATE_VERSION, verdict: 'needs_evidence', favorite: null },
      ungated,
      now,
    ),
    false,
  );

  const library = sanitizeHotspotFilters({ view: 'library', onlyUnfavorited: true });
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, favorite: { id: 'f' } },
      library,
      now,
    ),
    true,
  );
  assert.equal(
    feedItemVisible(
      { source_kind: 'account', platform: 'instagram', media_type: 'reel', posted_at: null, favorite: null },
      library,
      now,
    ),
    false,
  );
});

check('篩選正規化：壞值回到今日可開稿，不讓首頁變空白', () => {
  assert.equal(sanitizeHotspotFilters({ days: 15 as 7, sort: 'nope' as 'newest' }).days, 1);
  assert.equal(sanitizeHotspotFilters({ days: 15 as 7, sort: 'nope' as 'newest' }).sort, 'composite');
  assert.equal(sanitizeHotspotFilters({ view: 'nope' as 'today' }).view, 'today');
  assert.equal(sanitizeHotspotFilters({ board: '<script>' }).board, 'all');
  assert.equal(sanitizeHotspotFilters({ platform: 'threads' }).platform, 'threads');
  assert.equal(sanitizeHotspotFilters({ platform: 'youtube' }).platform, 'youtube');
  assert.equal(sanitizeHotspotFilters({ platform: 'tiktok' as 'threads' }).platform, 'all');
  assert.equal(sanitizeHotspotFilters({ platform: 'instagram', onlyHot: true, sort: 'engagement' }).onlyHot, false);
  assert.equal(sanitizeHotspotFilters({ platform: 'instagram', sort: 'engagement' }).sort, 'newest');
  assert.equal(sanitizeHotspotFilters({ platform: 'facebook' }).sort, 'ad_days');
  assert.equal(HOTSPOT_PAGE_SIZE, 30);
});

check('舊版 YouTube 24 小時榜偏好 → 回到今日可開稿，平台篩選保留', () => {
  const legacy = migrateLegacyHotspotFilters({ source: 'hashtag', platform: 'youtube', days: 1, media: 'all', sort: 'composite' });
  assert.equal(legacy.migrated, true);
  assert.equal(legacy.retainedPlatform, 'youtube');
  assert.ok(legacy.note.includes('今日可開稿'));
  const clean = migrateLegacyHotspotFilters(null);
  assert.equal(clean.migrated, false);
  const ordinary = migrateLegacyHotspotFilters({ platform: 'threads', days: 30, sort: 'newest' });
  assert.equal(ordinary.migrated, false);
  assert.equal(ordinary.retainedPlatform, 'threads');
});

check('領域（榜單）篩選包含子榜單', () => {
  const domainBoards = [
    { slug: 'furniture', name: '家具', parent_slug: null, active: true },
    { slug: 'furniture-small-space', name: '小戶型家具', parent_slug: 'furniture', active: true },
    { slug: 'furniture-dining-table', name: '伸縮餐桌', parent_slug: 'furniture-small-space', active: true },
    { slug: 'beauty', name: '美妝', parent_slug: null, active: true },
  ];
  assert.deepEqual(boardSlugsForDomain(domainBoards, 'furniture').sort(), [
    'furniture',
    'furniture-dining-table',
    'furniture-small-space',
  ]);
  assert.deepEqual(boardSlugsForDomain(domainBoards, 'beauty'), ['beauty']);
  assert.deepEqual(boardSlugsForDomain(domainBoards, 'all'), []);
  const options = boardDomainOptions(domainBoards);
  assert.equal(options.length, 5);
  assert.equal(options[0].slug, 'all');
  assert.equal(
    options.find((option) => option.slug === 'furniture-dining-table')?.label,
    '家具 › 小戶型家具 › 伸縮餐桌',
  );
  // 子榜單可以直接選，試跑「小戶型伸縮餐桌」不用先改資料
  assert.equal(
    boardSlugsForDomain(domainBoards, 'furniture-dining-table').join(','),
    'furniture-dining-table',
  );
  const inactive = boardDomainOptions([
    ...domainBoards,
    { slug: 'retired', name: '停用榜', parent_slug: null, active: false },
  ]);
  assert.equal(inactive.some((option) => option.slug === 'retired'), false);
  assert.equal(viewVerdict('today'), 'publishable');
  assert.equal(viewVerdict('needs_evidence'), 'needs_evidence');
  assert.equal(viewVerdict('ungated'), null);
});

// ============================================================
// 4. 預算、月花費與護門
// ============================================================
console.log('\n4. 預算、月花費與護門');

const PRICES: HotspotBudgetPrices = { standardUsd: 1.75, adsUsd: 0.7 };

function kinds(count: number, kind: HotspotKind): HotspotKind[] {
  return Array.from({ length: count }, () => kind);
}

check('itemsForKind：受類型上限與設定上限共同限制', () => {
  assert.equal(itemsForKind('account', 50), 12);
  assert.equal(itemsForKind('hashtag', 50), 20);
  assert.equal(itemsForKind('ad_keyword', 50), 20);
  assert.equal(itemsForKind('account', 5), 5);
  assert.equal(itemsForKind('account', 0), 12);
  assert.equal(itemsForKind('hashtag', 0), 20);
});

check('單價按類型分開：廣告比 IG 便宜', () => {
  assert.equal(unitPriceForKind('account', PRICES), 1.75);
  assert.equal(unitPriceForKind('hashtag', PRICES), 1.75);
  assert.equal(unitPriceForKind('ad_keyword', PRICES), 0.7);
});

check('estimateCostUsd：每 1,000 筆換算，4 位小數', () => {
  assert.equal(estimateCostUsd(1000, 1.75), 1.75);
  assert.equal(estimateCostUsd(20, 1.75), 0.035);
  assert.equal(estimateCostUsd(0, 1.75), 0);
});

check('planBudget：剩餘預算不足時逐個累加裁剪', () => {
  const plan = planBudget({
    kinds: kinds(40, 'hashtag'),
    itemsPerTarget: 20,
    spentUsd: 0,
    budgetUsd: 1,
    prices: PRICES,
  });
  assert.equal(plan.allowed, 28);
  assert.equal(plan.trimmed, 12);
  assert.equal(plan.blocked, false);
  assert.equal(plan.estimatedUsd, 0.98);
});

check('planBudget：已達上限 → blocked，不允許任何目標', () => {
  const plan = planBudget({
    kinds: kinds(3, 'account'),
    itemsPerTarget: 20,
    spentUsd: 5,
    budgetUsd: 5,
    prices: PRICES,
  });
  assert.equal(plan.allowed, 0);
  assert.equal(plan.blocked, true);
  assert.equal(plan.trimmed, 3);
});

check('planBudget：上限 0 → blocked', () => {
  const plan = planBudget({ kinds: kinds(1, 'account'), itemsPerTarget: 20, spentUsd: 0, budgetUsd: 0, prices: PRICES });
  assert.equal(plan.blocked, true);
});

check('planBudget：沒有候選目標 → 不 blocked', () => {
  const plan = planBudget({ kinds: [], itemsPerTarget: 20, spentUsd: 99, budgetUsd: 1, prices: PRICES });
  assert.equal(plan.allowed, 0);
  assert.equal(plan.blocked, false);
});

check('planBudget：三類混合時按各自單價計算', () => {
  const plan = planBudget({
    kinds: ['account', 'hashtag', 'ad_keyword'],
    itemsPerTarget: 20,
    spentUsd: 0,
    budgetUsd: 1,
    prices: PRICES,
  });
  assert.equal(plan.allowed, 3);
  assert.equal(plan.estimatedUsd, 0.07);
});

check('monthSpend：以香港時區切月（不是 UTC）', () => {
  const runs = [
    { started_at: '2026-10-31T16:30:00.000Z', cost_usd: 2 },
    { started_at: '2026-10-31T15:00:00.000Z', cost_usd: 3 },
    { started_at: '2026-11-15T00:00:00.000Z', cost_usd: 1.5 },
  ];
  assert.equal(monthSpend(runs, new Date('2026-11-20T00:00:00.000Z')), 3.5);
  assert.equal(hongKongMonthKey('2026-10-31T16:30:00.000Z'), '2026-11');
  assert.equal(hongKongMonthKey('2026-10-31T15:00:00.000Z'), '2026-10');
  assert.equal(hongKongMonthKey('not-a-date'), '');
});

check('budgetState / budgetPercent：80% 黃、100% 紅', () => {
  assert.equal(budgetState(0, 40), 'ok');
  assert.equal(budgetState(31.9, 40), 'ok');
  assert.equal(budgetState(32, 40), 'warn');
  assert.equal(budgetState(39.9, 40), 'warn');
  assert.equal(budgetState(40, 40), 'block');
  assert.equal(budgetState(45, 40), 'block');
  assert.equal(budgetPercent(32, 40), 80);
  assert.equal(budgetPercent(0, 40), 0);
});

check('budgetState：上限 0 且已有花費視為超支', () => {
  assert.equal(budgetState(0, 0), 'ok');
  assert.equal(budgetState(0.01, 0), 'block');
});

check('computeTargetsRemaining：指定目標與全站語義不同', () => {
  assert.equal(computeTargetsRemaining({ scope: 'all', totalActive: 30, selected: 10, fetched: 10 }), 20);
  assert.equal(computeTargetsRemaining({ scope: 'selected', totalActive: 30, selected: 10, fetched: 10 }), 0);
  assert.equal(computeTargetsRemaining({ scope: 'selected', totalActive: 30, selected: 10, fetched: 3 }), 7);
  assert.equal(computeTargetsRemaining({ scope: 'all', totalActive: 3, selected: 0, fetched: 5 }), 0);
});

// ============================================================
// 5. Provider payload 映射（容錯）
// ============================================================
console.log('\n5. Provider payload 映射');

check('IG 一列：id / likes / 秒級 timestamp / owner / reel', () => {
  const draft = mapProviderItem(
    { id: 'ABC123', likes: 12, comments: 3, timestamp: 1600000000, ownerUsername: 'brand', mediaType: 'reel' },
    { kind: 'account', now: new Date('2026-11-01T00:00:00.000Z') },
  );
  assert.ok(draft);
  assert.equal(draft.external_id, 'ABC123');
  assert.equal(draft.url, 'https://www.instagram.com/p/ABC123/');
  assert.equal(draft.likes, 12);
  assert.equal(draft.comments, 3);
  assert.equal(draft.plays, null);
  assert.equal(draft.media_type, 'reel');
  assert.equal(draft.author_handle, 'brand');
  assert.equal(draft.posted_at, '2020-09-13T12:26:40.000Z');
  assert.equal(draft.source_kind, 'account');
});

check('IG 媒體類型：官方 /reel/ 優先於影片封面 CDN', () => {
  const reelHtml =
    '<blockquote data-instgrm-permalink="https://www.instagram.com/reel/DgNORD7zXEI/?utm_source=ig_embed&amp;utm_campaign=loading"></blockquote>';
  assert.equal(
    instagramPermalinkFromOEmbedHtml(reelHtml),
    'https://www.instagram.com/reel/DgNORD7zXEI/?utm_source=ig_embed&utm_campaign=loading',
  );
  assert.equal(
    classifyInstagramMediaType({
      permalink: instagramPermalinkFromOEmbedHtml(reelHtml),
      thumbnailUrl: 'https://cdn.example/v/t51.82787-15/cover.jpg',
    }),
    'reel',
  );
  assert.equal(
    classifyInstagramMediaType({
      permalink: 'https://www.instagram.com/tv/ABCDE12345/',
      thumbnailUrl: 'https://cdn.example/v/t39.30808-6/cover.jpg',
    }),
    'video',
  );
});

check('IG 媒體類型：/p/ 加 t51 封面是影片，t39 封面是圖文，沒有訊號也不回 unknown', () => {
  assert.equal(
    classifyInstagramMediaType({
      permalink: 'https://www.instagram.com/p/DgJ1INhkx6j/',
      thumbnailUrl: 'https://cdn.example/v/t51.82787-15/cover.jpg',
    }),
    'video',
  );
  assert.equal(
    classifyInstagramMediaType({
      permalink: 'https://www.instagram.com/p/DgJ1INhkx6j/',
      thumbnailUrl: 'https://cdn.example/v/t51.71878-15/cover.jpg',
    }),
    'video',
  );
  assert.equal(
    classifyInstagramMediaType({
      permalink: 'https://www.instagram.com/p/DgOSfOaEuGk/',
      thumbnailUrl: 'https://cdn.example/v/t39.30808-6/photo.jpg',
    }),
    'image',
  );
  assert.equal(
    classifyInstagramMediaType({
      thumbnailUrl: 'https://cdn.example/v/t51.2885-15/avatar.jpg',
    }),
    'image',
  );
  assert.equal(classifyInstagramMediaType({}), 'image');
  assert.equal(instagramPermalinkFromOEmbedHtml(''), '');
});

check('供應商 productType=feed 不能蓋掉後面的 Image／Video／Sidecar', () => {
  const image = mapProviderItem(
    { id: 'abcde12345', productType: 'feed', type: 'Image' },
    { kind: 'account' },
  );
  const video = mapProviderItem(
    { id: 'abcde12345', productType: 'feed', type: 'Video' },
    { kind: 'account' },
  );
  const reel = mapProviderItem(
    { id: 'abcde12345', productType: 'clips', type: 'Video' },
    { kind: 'account' },
  );
  const carousel = mapProviderItem(
    { id: 'abcde12345', productType: 'carousel_container', type: 'Image' },
    { kind: 'account' },
  );
  const igtv = mapProviderItem({ id: 'abcde12345', productType: 'igtv' }, { kind: 'account' });
  const flagOnly = mapProviderItem({ id: 'abcde12345', is_video: true }, { kind: 'account' });
  assert.equal(image?.media_type, 'image');
  assert.equal(video?.media_type, 'video');
  assert.equal(reel?.media_type, 'reel');
  assert.equal(carousel?.media_type, 'carousel');
  assert.equal(igtv?.media_type, 'video');
  assert.equal(flagOnly?.media_type, 'video');
});

check('容錯別名：shortcode / like_count / comments_count', () => {
  const draft = mapProviderItem(
    { shortcode: 'xyz789', like_count: 5, comments_count: 2, taken_at: '2026-10-01T00:00:00.000Z' },
    { kind: 'hashtag' },
  );
  assert.ok(draft);
  assert.equal(draft.external_id, 'xyz789');
  assert.equal(draft.likes, 5);
  assert.equal(draft.comments, 2);
  assert.ok(draft.url.includes('xyz789'));
});

check('數字字串 likes 可解析；缺 plays 回 null', () => {
  const draft = mapProviderItem({ id: 'abcde12345', likes: '7', comments: '1', videoPlayCount: null }, { kind: 'account' });
  assert.ok(draft);
  assert.equal(draft.likes, 7);
  assert.equal(draft.comments, 1);
  assert.equal(draft.plays, null);
});

check('廣告：沒有讚／留言 → 0；有投放起始日與狀態', () => {
  const draft = mapProviderItem(
    { adArchiveId: '987654321', startDate: '2026-10-01', isActive: true, adText: '秋季優惠' },
    { kind: 'ad_keyword', now: new Date('2026-11-01T00:00:00.000Z') },
  );
  assert.ok(draft);
  assert.equal(draft.platform, 'facebook');
  assert.equal(draft.media_type, 'ad');
  assert.equal(draft.ad_started_at, '2026-10-01');
  assert.equal(draft.ad_active_days, 31);
  assert.equal(draft.ad_status, 'active');
  assert.equal(draft.likes, 0);
  assert.equal(draft.comments, 0);
  assert.ok(draft.url.includes('ads/library'));
  assert.equal(draft.caption, '秋季優惠');
});

check('缺 id → null（不入庫）', () => {
  assert.equal(mapProviderItem({ likes: 1 }, { kind: 'account' }), null);
  assert.equal(mapProviderItem(null, { kind: 'account' }), null);
  assert.equal(mapProviderItem('not-an-object', { kind: 'account' }), null);
});

check('非法日期 → posted_at null，不拋錯', () => {
  const draft = mapProviderItem({ id: 'abcde12345', timestamp: 'not-a-date' }, { kind: 'account' });
  assert.ok(draft);
  assert.equal(draft.posted_at, null);
  assert.equal(parseLooseDate('not-a-date'), null);
});

check('parseLooseDate：毫秒與秒都吃；無時區字串一律當 UTC', () => {
  assert.equal(parseLooseDate(1600000000000), '2020-09-13T12:26:40.000Z');
  assert.equal(parseLooseDate('1600000000'), '2020-09-13T12:26:40.000Z');
  // 無時區 → 當 UTC（不隨執行環境的時區改變）
  assert.equal(parseLooseDate('2026-10-01 08:00:00'), '2026-10-01T08:00:00.000Z');
  assert.equal(parseLooseDate('2026-10-01T08:00:00'), '2026-10-01T08:00:00.000Z');
  // 有時區 → 保留原意
  assert.equal(parseLooseDate('2026-10-01T08:00:00+08:00'), '2026-10-01T00:00:00.000Z');
});

check('classifyProviderStatus：401/403 不可重試、429 可重試', () => {
  assert.equal(classifyProviderStatus(401).code, 'provider_auth_failed');
  assert.equal(classifyProviderStatus(401).retryable, false);
  assert.equal(classifyProviderStatus(403).code, 'provider_auth_failed');
  assert.equal(classifyProviderStatus(429).code, 'provider_rate_limited');
  assert.equal(classifyProviderStatus(429).retryable, true);
  assert.equal(classifyProviderStatus(500).code, 'provider_unavailable');
});

check('URL scheme 白名單：javascript:/data: 丟棄並退回原帖網址', () => {
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeExternalUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(safeExternalUrl('http://example.com'), 'http://example.com/');
  assert.equal(safeExternalUrl('example.com/p/x'), null);
  assert.equal(safeExternalUrl(''), null);

  const draft = mapProviderItem({ id: 'abcde12345', url: 'javascript:alert(1)' }, { kind: 'account' });
  assert.ok(draft);
  assert.equal(draft.url, 'https://www.instagram.com/p/abcde12345/');
});

// ============================================================
// 6. 爆款標記與寫庫 payload 契約（互動門檻已移除）
// ============================================================
console.log('\n6. 爆款標記與 payload 契約');

check('FB 專頁 payload：message／time／postId 映射成自然帖（不是廣告庫網址）', () => {
  const drafts = mapItems(
    [{
      postId: '123_456789',
      message: '新品到店，六色可選',
      time: '2026-12-01T08:00:00.000Z',
      permalink_url: 'https://www.facebook.com/zao.hk/posts/123',
      reactions: 42,
      comments: 3,
    }],
    'account',
    5,
    'facebook',
  );
  assert.equal(drafts.length, 1);
  const draft = drafts[0];
  assert.equal(draft.platform, 'facebook');
  assert.equal(draft.external_id, '123_456789');
  assert.equal(draft.caption, '新品到店，六色可選');
  assert.equal(draft.posted_at, '2026-12-01T08:00:00.000Z');
  assert.equal(draft.url, 'https://www.facebook.com/zao.hk/posts/123');
  assert.equal(draft.likes, 42);
  assert.equal(draft.comments, 3);

  const fallback = mapItems([{ id: '123456789' }], 'account', 5, 'facebook');
  assert.equal(fallback[0]?.url, 'https://www.facebook.com/123456789');
  // 預設（IG）不會被 FB 專頁映射影響
  const ig = mapItems([{ id: 'abcde12345' }], 'account', 5);
  assert.equal(ig[0]?.platform, 'instagram');
  assert.equal(ig[0]?.url, 'https://www.instagram.com/p/abcde12345/');
});

check('FB 專頁來源分工：免費路由回「未接入」、Apify 有專頁 actor', () => {
  const free = read('supabase/functions/hotspot-radar/providers/free.ts');
  assert.ok(free.includes('FB 公開專頁自然帖需要 Apify 專頁 actor'));
  const apify = read('supabase/functions/hotspot-radar/providers/apify.ts');
  assert.ok(apify.includes('HOTSPOT_APIFY_ACTOR_PAGE'));
  assert.ok(apify.includes('startUrls'));
  assert.ok(apify.includes("fetchKind('account', config.actors.page"));
  // 切到 Apify 不會讓 Threads／YouTube 話題或 Threads 帳號停擺
  assert.ok(apify.includes("if (platform === 'threads') return fetchThreadsAccount"));
  assert.ok(apify.includes("if (platform === 'youtube') return fetchYouTubeTopic"));
  assert.ok(apify.includes("if (platform === 'threads') return fetchThreadsTopic"));
});

check('isHotItem：自然內容看相對熱度 ≥2×；廣告看投放 ≥21 天（已無互動門檻）', () => {
  assert.equal(isHotItem({ source_kind: 'account', relative_heat: 2 }), true);
  assert.equal(isHotItem({ source_kind: 'account', relative_heat: 1.99 }), false);
  assert.equal(isHotItem({ source_kind: 'account', relative_heat: null }), false);
  assert.equal(isHotItem({ source_kind: 'ad_keyword', ad_active_days: 21 }), true);
  assert.equal(isHotItem({ source_kind: 'ad_keyword', ad_active_days: 20 }), false);
  assert.equal(isHotItem({ source_kind: 'account', platform: 'instagram', relative_heat: 4 }), false);
  assert.equal(isHotItem({ source_kind: 'hashtag', platform: 'youtube', relative_heat: 2 }), true);
});

const sampleDraft = mapProviderItem(
  { id: 'abcde12345', likes: 10, comments: 2, timestamp: 1600000000, ownerUsername: 'brand' },
  { kind: 'account' },
);

check('buildItemPayload：欄位齊全且不含資料庫預設時間欄位', () => {
  assert.ok(sampleDraft);
  const computed = computeItemComputed(sampleDraft, 8, 10);
  const payload = buildItemPayload(sampleDraft, computed, 'target-1', new Date('2026-11-01T00:00:00.000Z'));
  const keys = Object.keys(payload).sort();
  assert.deepEqual(keys, [
    'account_median_engagement',
    'ad_active_days',
    'ad_started_at',
    'ad_status',
    'author_followers',
    'author_handle',
    'author_name',
    'backfilled',
    'caption',
    'caption_translated',
    'comments',
    'content_fingerprint',
    'engagement',
    'external_id',
    'first_posted_at',
    'last_seen_at',
    'likes',
    'low_sample',
    'media_type',
    'origin_item_id',
    'platform',
    'plays',
    'posted_at',
    'raw',
    'relative_heat',
    'repost_count',
    'sample_size',
    'source_kind',
    'target_id',
    'thumbnail_url',
    'url',
  ]);
  assert.equal(payload.first_seen_at, undefined);
  assert.equal(payload.captured_at, undefined);
  assert.equal(payload.status, undefined);
  assert.equal(payload.favorite, undefined);
  assert.equal(payload.last_seen_at, '2026-11-01T00:00:00.000Z');
});

check('buildItemPayload：同一則內容 upsert 不會帶入收藏欄位', () => {
  assert.ok(sampleDraft);
  const payload = buildItemPayload(sampleDraft, computeItemComputed(sampleDraft, 8, 10), null);
  for (const forbidden of ['status', 'note', 'favorite', 'favorited', 'first_seen_at', 'captured_at']) {
    assert.equal(Object.prototype.hasOwnProperty.call(payload, forbidden), false, forbidden);
  }
});

// ============================================================
// 7. 出卡品質關卡（計劃書 §三：三項檢查＋對抗案例）
// ============================================================
console.log('\n7. 出卡品質關卡');

const GATE_NOW = new Date('2026-12-02T04:00:00.000Z');

function gateItem(overrides: Partial<Parameters<typeof normalizeGateResult>[0]> = {}) {
  return {
    id: 'item-1',
    platform: 'instagram' as const,
    url: 'https://www.instagram.com/p/DgWmrLaE9sW/',
    caption: '全新粉底液登場！共 6 個色號，香港售價 HK$320，Sephora 香港有試色。',
    posted_at: '2026-12-01T10:00:00.000Z',
    first_seen_at: '2026-12-02T01:00:00.000Z',
    media_type: 'image',
    author_handle: 'brand_hk',
    board_slug: null,
    ...overrides,
  };
}

function publishableRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    verdict: 'publishable',
    reason: '有具體產品、香港售價與試色渠道',
    subject: '粉底液',
    reader_question: '哪個色號適合香港潮濕天氣？',
    draft_title: '6 色粉底液登港 $320 試色攻略',
    verified_points: [
      { point: '香港售價 HK$320', evidence: '香港售價 HK$320' },
      { point: '共 6 個色號', evidence: '共 6 個色號' },
    ],
    outline: [
      { heading: '為甚麼這支粉底值得寫', points: ['香港售價與色號'] },
      { heading: '6 個色號怎樣揀', points: ['按膚色分類'] },
      { heading: '哪裡試色', points: ['Sephora 香港'] },
    ],
    open_questions: [],
    evidence: [{ label: '原帖', url: 'https://www.instagram.com/p/DgWmrLaE9sW/', kind: 'original' }],
    board_slug: 'beauty',
    ...overrides,
  };
}

check('文案實質性：純表情／只有 hashtag 不算內容，有數字才算', () => {
  assert.equal(captionSubstance('😍😍😍😍').substantial, false);
  assert.equal(captionSubstance('#必買 #粉底 #遮瑕').substantial, false);
  assert.equal(captionSubstance('').substantial, false);
  assert.equal(captionSubstance('$199').substantial, true);
  assert.equal(
    captionSubstance('全新粉底液登港，六個色號，附香港試色渠道').substantial,
    true,
  );
});

check('數字抽取：價格、尺寸、日期都抽得到，且能對回原文', () => {
  const caption = '餐桌由 80 cm 延伸至 140 cm，售價 HK$1,280，3 月 14 日發售。';
  const quantities = extractQuantities(caption);
  const keys = quantities.map((row) => `${row.unit}:${row.key}`).sort();
  assert.ok(keys.includes('cm:80'));
  assert.ok(keys.includes('cm:140'));
  assert.ok(keys.includes('currency:1280'));
  assert.ok(keys.includes('date:03-14'));
  const width = quantities.find((row) => row.unit === 'cm' && row.key === '80');
  assert.ok(width);
  assert.equal(quantityAppears(caption, width as never), true);
  assert.equal(quantityAppears(caption, { raw: '120 cm', key: '120', unit: 'cm' }), false);
});

check('可開稿：有原文引用的要點、三段骨架、數字對得上', () => {
  const result = normalizeGateResult(gateItem(), publishableRow(), {
    boards: [{ slug: 'beauty', name: '美妝', parent_slug: null }],
    now: GATE_NOW,
  });
  assert.equal(result.verdict, 'publishable');
  assert.equal(result.subject, '粉底液');
  assert.equal(result.board_slug, 'beauty');
  assert.ok(result.verified_points.length >= 1);
  assert.ok(result.evidence.some((row) => row.url === 'https://www.instagram.com/p/DgWmrLaE9sW/'));
  assert.equal(result.gate_version, HOTSPOT_GATE_VERSION);
});

check('來源標籤或未讀取的圖片位置都不能單獨通過出卡檢查', () => {
  const ctx = { boards: [{ slug: 'beauty', name: '美妝', parent_slug: null }], now: GATE_NOW };
  assert.equal(normalizeGateResult(gateItem({ board_slug: 'beauty' }),
    publishableRow({ board_slug: null }), ctx).verdict, 'needs_evidence');
  assert.equal(normalizeGateResult(gateItem(), publishableRow({
    verified_points: [{ point: '新品香港上市', evidence: '圖片第 1 張' }],
  }), ctx).verdict, 'needs_evidence');
});

check('品牌玩笑：模型判排除就排除，並保留原因', () => {
  const result = normalizeGateResult(
    gateItem({ caption: '今日個粉底色號笑死，呢個世界真有呢種色。' }),
    publishableRow({
      verdict: 'excluded',
      reason: '只是品牌玩笑，沒有產品變化或可回答的讀者問題',
      draft_title: '',
    }),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'excluded');
  assert.ok(result.reason.includes('玩笑'));
});

check('純表情貼文：即使模型說可開稿，規則仍判排除', () => {
  const result = normalizeGateResult(
    gateItem({ caption: '😍😍😍' }),
    publishableRow({ draft_title: '這條粉底很好用' }),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'excluded');
  assert.ok(result.reason.includes('可核對字'));
});

check('摘要錯配：要點引文對不上原文 → 待補並列待查', () => {
  const result = normalizeGateResult(
    gateItem(),
    publishableRow({
      verified_points: [{ point: '售價 $199', evidence: '原帖寫售價 $199' }],
    }),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'needs_evidence');
  assert.ok(result.open_questions.some((question) => question.includes('要點未能對回原文')));
});

check('擬題數字對不上原文 → 待補', () => {
  const result = normalizeGateResult(
    gateItem(),
    publishableRow({ draft_title: '粉底液 $299 登港' }),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'needs_evidence');
  assert.ok(result.reason.includes('數字'));
});

check('沒有發布時間 → 即使有齊材料也只能待補', () => {
  const result = normalizeGateResult(
    gateItem({ posted_at: null }),
    publishableRow(),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'needs_evidence');
  assert.ok(result.reason.includes('發布時間'));
});

check('骨架少於三段 → 待補', () => {
  const result = normalizeGateResult(
    gateItem(),
    publishableRow({ outline: [{ heading: '一', points: [] }, { heading: '二', points: [] }] }),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'needs_evidence');
  assert.ok(result.reason.includes('骨架'));
});

check('沒有具體對象或讀者問題 → 待補（作者與關鍵字不足以通過）', () => {
  const noSubject = normalizeGateResult(
    gateItem(),
    publishableRow({ subject: '', reader_question: '' }),
    { now: GATE_NOW },
  );
  assert.equal(noSubject.verdict, 'needs_evidence');
  assert.ok(noSubject.reason.includes('具體對象') || noSubject.reason.includes('讀者'));
});

check('原帖網址不合法 → 待補，不會把摘要當證據', () => {
  const result = normalizeGateResult(
    gateItem({ url: 'javascript:alert(1)' }),
    publishableRow(),
    { now: GATE_NOW },
  );
  assert.equal(result.verdict, 'needs_evidence');
  assert.ok(result.reason.includes('網址'));
  assert.equal(result.evidence.some((row) => row.url.startsWith('javascript:')), false);
});

check('缺漏或壞掉的模型輸出 → 待補，不會假裝可開稿', () => {
  const missing = normalizeGateResult(gateItem(), null, { now: GATE_NOW });
  assert.equal(missing.verdict, 'needs_evidence');
  assert.ok(missing.open_questions.length > 0);
  const batch = normalizeGateBatch([gateItem()], [{ id: 'other', verdict: 'publishable' }], { now: GATE_NOW });
  assert.equal(batch.get('item-1')?.verdict, 'needs_evidence');
});

check('模型輸出的三種形狀都能解析（陣列／items／以 id 為 key）', () => {
  assert.equal(coerceGateRows([{ id: 'a' }]).length, 1);
  assert.equal(coerceGateRows({ items: [{ id: 'a' }, { id: 'b' }] }).length, 2);
  const keyed = coerceGateRows({ 'item-1': { verdict: 'excluded', reason: 'x' } }) as Record<string, unknown>[];
  assert.equal(keyed[0]?.id, 'item-1');
  assert.equal(coerceGateRows(null).length, 0);
});

check('同源轉載：文案指紋相同或高度相似才算同一則', () => {
  const caption = 'ZAO 天然粉底棒新品上市，六色選擇，香港售價 HK$320，立即到門市試色。';
  const repost = 'ZAO 天然粉底棒新品上市！六色選擇，香港售價 HK$320，立即到門市試色～';
  const other = '冬季手袋系列登場，三種材質，香港售價 HK$1,280。';
  const a = contentFingerprint(caption);
  const b = contentFingerprint(repost);
  const c = contentFingerprint(other);
  assert.equal(a, contentFingerprint(`${caption} #新品 #粉底`), 'hashtag 不影響指紋');
  assert.equal(isSameRepost(a, b), true);
  assert.equal(isSameRepost(a, c), false);
  assert.ok(textSimilarity(a, b) >= 0.82);
  assert.equal(contentFingerprint('短句'), '', '太短的文案不做指紋');

  const origin = findRepostOrigin(
    [
      { id: 'later', content_fingerprint: b, posted_at: '2026-12-02T03:00:00.000Z' },
      { id: 'first', content_fingerprint: a, posted_at: '2026-12-01T03:00:00.000Z' },
    ],
    a,
  );
  assert.equal(origin?.id, 'first', '原始發布取最早時間');
  assert.equal(findRepostOrigin([], a), null);
  assert.equal(findRepostOrigin([{ id: 'x', content_fingerprint: a }], ''), null);
});

check('補收：貼文比發現時間早 7 日以上', () => {
  assert.equal(isBackfilledPost('2026-09-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z'), true);
  assert.equal(isBackfilledPost('2026-11-30T00:00:00.000Z', '2026-12-02T00:00:00.000Z'), false);
  assert.equal(isBackfilledPost(null, '2026-12-02T00:00:00.000Z'), false);
  assert.equal(isBackfilledPost('2026-09-01T00:00:00.000Z', null), false);
});

check('互動呈現：未提供就寫未提供，不用 0 假裝', () => {
  assert.equal(
    engagementDisplay({ source_kind: 'account', platform: 'instagram', raw: { engagement_available: false } }).label,
    '未提供',
  );
  assert.equal(
    engagementDisplay({ source_kind: 'ad_keyword', platform: 'facebook', likes: 0, comments: 0 }).label,
    '未提供',
  );
  assert.equal(
    engagementDisplay({ source_kind: 'hashtag', platform: 'youtube', plays: 236452, raw: { engagement_metric: 'views' } }).label,
    '23.6 萬 次觀看',
  );
  assert.equal(
    engagementDisplay({ source_kind: 'account', platform: 'threads', likes: 1200, comments: 34 }).label,
    '1,200 讚 · 34 留言',
  );
  assert.equal(
    engagementDisplay({ source_kind: 'account', platform: 'threads', likes: 1200, raw: { comments_available: false } }).label,
    '1,200 讚',
  );
});

check('日內增速：要兩次可比觀測，間隔太短或互動回退都不算', () => {
  const velocity = observationVelocity([
    { observed_at: '2026-12-02T00:00:00.000Z', engagement: 100 },
    { observed_at: '2026-12-02T02:00:00.000Z', engagement: 130 },
  ]);
  assert.equal(velocity?.per_hour, 15);
  assert.equal(velocity?.delta, 30);
  assert.equal(
    observationVelocity([
      { observed_at: '2026-12-02T00:00:00.000Z', engagement: 100 },
      { observed_at: '2026-12-02T00:05:00.000Z', engagement: 110 },
    ]),
    null,
  );
  assert.equal(
    observationVelocity([
      { observed_at: '2026-12-02T00:00:00.000Z', engagement: 900 },
      { observed_at: '2026-12-02T02:00:00.000Z', engagement: 800 },
    ]),
    null,
  );
  assert.equal(observationVelocity([{ observed_at: '2026-12-02T00:00:00.000Z', engagement: 10 }]), null);
});

check('平台覆蓋：全成功、部分成功、覆蓋不足三態', () => {
  const full = summarizeCoverage({
    attempts: [
      { targetId: 't1', platform: 'threads', ok: true },
      { targetId: 't2', platform: 'threads', ok: true },
    ],
  });
  assert.equal(full[0].state, 'full');

  const partial = summarizeCoverage({
    attempts: [
      { targetId: 't1', platform: 'threads', ok: true },
      { targetId: 't2', platform: 'threads', ok: false, failureKind: 'timeout' },
    ],
    uncovered: { threads: 1 },
  });
  assert.equal(partial[0].state, 'partial');
  assert.equal(partial[0].failed, 1);
  assert.equal(partial[0].uncovered, 1);
  assert.ok(partial[0].reasons.some((reason) => reason.includes('超時')));

  const insufficient = summarizeCoverage({
    attempts: [
      { targetId: 't1', platform: 'instagram', ok: false, failureKind: 'auth' },
      { targetId: 't2', platform: 'instagram', ok: false, failureKind: 'auth' },
    ],
  });
  assert.equal(insufficient[0].state, 'insufficient');
});

check('任務結果：全數失敗不可顯示成功（09:00 回歸案例）', () => {
  const allFailed = classifyRunOutcome({
    attempted: 6,
    succeeded: 0,
    failed: 6,
    uncovered: 0,
    failureKinds: ['auth', 'timeout'],
  });
  assert.equal(allFailed.status, 'error');
  assert.ok(allFailed.summary.includes('全數失敗'));

  const success = classifyRunOutcome({ attempted: 6, succeeded: 6, failed: 0, uncovered: 0 });
  assert.equal(success.status, 'success');

  const partial = classifyRunOutcome({ attempted: 6, succeeded: 5, failed: 1, uncovered: 0, failureKinds: ['empty'] });
  assert.equal(partial.status, 'partial');
  assert.ok(partial.summary.includes('失敗 1'));

  const timeout = classifyRunOutcome({ attempted: 6, succeeded: 2, failed: 0, uncovered: 4, timeBudgetExhausted: true });
  assert.equal(timeout.status, 'partial');
  assert.equal(timeout.timeBudgetExhausted, true);

  const noTopics = classifyRunOutcome({ attempted: 6, succeeded: 6, failed: 0, uncovered: 0, publishableNew: 0 });
  assert.equal(noTopics.status, 'success');
  assert.equal(noTopics.completeWithoutTopics, true);
  assert.ok(noTopics.summary.includes('沒有合格新題'));

  // 掃描沒有跑判讀時，不可以自稱「沒有合格新題」
  const scanOnly = classifyRunOutcome({ attempted: 6, succeeded: 6, failed: 0, uncovered: 0 });
  assert.equal(scanOnly.completeWithoutTopics, false);

  const noTargets = classifyRunOutcome({ attempted: 0, succeeded: 0, failed: 0, uncovered: 0 });
  assert.equal(noTargets.status, 'success');
  assert.equal(noTargets.completeWithoutTopics, false);
});

check('失敗原因分類：auth／rate_limit／timeout／not_found／unsupported', () => {
  assert.equal(classifyFailure('401 Unauthorized'), 'auth');
  assert.equal(classifyFailure('provider_auth_failed'), 'auth');
  assert.equal(classifyFailure('429 Too Many Requests'), 'rate_limit');
  assert.equal(classifyFailure('AbortError: timeout'), 'timeout');
  assert.equal(classifyFailure('404 not found'), 'not_found');
  assert.equal(classifyFailure('unsupported_source:hashtag'), 'unsupported');
  assert.equal(classifyFailure('provider_not_configured'), 'unsupported');
  assert.equal(classifyFailure('Instagram 標籤沒有免登入的互動數，不進入熱榜。'), 'unsupported');
  assert.equal(classifyFailure('沒有抓到 @brand'), 'empty');
  assert.equal(classifyFailure('boom'), 'unknown');
});

check('失敗退避：15 分鐘起，最多 6 小時；成功歸零', () => {
  const base = new Date('2026-12-02T00:00:00.000Z');
  assert.equal(backoffUntil(0, base).delay_ms, 0);
  assert.equal(backoffUntil(1, base).delay_ms, 15 * 60_000);
  assert.equal(backoffUntil(2, base).delay_ms, 30 * 60_000);
  assert.equal(backoffUntil(3, base).delay_ms, 60 * 60_000);
  assert.equal(backoffUntil(9, base).delay_ms, 6 * 3_600_000);
});

check('免費容量：按餘下日數預留，不能用光基本掃描的量', () => {
  assert.equal(quotaDaysRemaining(new Date(2026, 11, 2), 1), 30);
  assert.equal(quotaDaysRemaining(new Date(2026, 11, 31), 1), 1);
  const browserless = HOTSPOT_PROVIDER_QUOTAS.find((plan) => plan.id === 'browserless');
  assert.ok(browserless);
  const okPlan = planQuotaReservation(browserless, 186, new Date(2026, 11, 2));
  assert.equal(okPlan.reserved, 180);
  assert.equal(okPlan.available, 634);
  assert.equal(okPlan.blocked, false);
  const blocked = planQuotaReservation(browserless, 850, new Date(2026, 11, 2));
  assert.equal(blocked.available, 0);
  assert.equal(blocked.blocked, true);
  const serp = planQuotaReservation(
    HOTSPOT_PROVIDER_QUOTAS.find((plan) => plan.id === 'serpapi') as never,
    93,
    new Date(2026, 11, 2),
  );
  assert.equal(serp.reserved, 90);
  assert.equal(serp.available, 67);
});

check('榜單六項配置：缺一項就不能儲存', () => {
  assert.deepEqual(HOTSPOT_BOARD_SEEDS.map((board) => board.slug), ['beauty', 'fashion']);
  const seed = HOTSPOT_BOARD_SEEDS[0];
  assert.ok(seed);
  const valid = validateBoardConfig(seed as never);
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.missing, []);

  const noQuestion = validateBoardConfig({ ...seed, reader_question: '   ' } as never);
  assert.equal(noQuestion.ok, false);
  assert.ok(noQuestion.missing.includes('讀者問題'));

  const emptyLists = validateBoardConfig({
    ...seed,
    search_terms: [],
    seed_sources: [],
    facts_to_verify: [],
    positive_samples: [],
    negative_samples: [],
  } as never);
  assert.equal(emptyLists.ok, false);
  assert.ok(emptyLists.missing.includes('搜尋詞與本地別名'));
  assert.ok(emptyLists.missing.includes('種子來源'));
  assert.ok(emptyLists.missing.includes('需要辨認的事實'));
  assert.ok(emptyLists.missing.includes('正樣本'));
  assert.ok(emptyLists.missing.includes('反樣本'));
});

check('分類路徑：家具 → 小戶型家具 → 伸縮餐桌', () => {
  assert.deepEqual(
    boardCategoryPath([
      { slug: 'furniture', name: '家具', parent_slug: null },
      { slug: 'small', name: '小戶型家具', parent_slug: 'furniture' },
      { slug: 'table', name: '伸縮餐桌', parent_slug: 'small' },
    ], 'table'),
    ['家具', '小戶型家具', '伸縮餐桌'],
  );
  assert.deepEqual(boardCategoryPath(HOTSPOT_BOARD_SEEDS, 'beauty'), ['美妝']);
  assert.deepEqual(boardCategoryPath(HOTSPOT_BOARD_SEEDS, null), []);
  assert.deepEqual(boardCategoryPath(HOTSPOT_BOARD_SEEDS, 'nope'), []);
});

check('素材卡：可開稿材料齊全，待查與轉載照實列出', () => {
  const text = buildMaterialCard({
    ...gateItem(),
    id: 'item-1',
    verdict: 'publishable',
    verdict_reason: '有具體產品與售價',
    subject: '粉底液',
    reader_question: '哪個色號適合香港潮濕天氣？',
    draft_title: '6 色粉底液登港 $320 試色攻略',
    verified_points: [{ point: '香港售價 HK$320', evidence: '香港售價 HK$320' }],
    outline: [
      { heading: '為甚麼值得寫', points: ['售價與色號'] },
      { heading: '色號怎樣揀', points: ['按膚色'] },
      { heading: '哪裡試色', points: ['Sephora 香港'] },
    ],
    open_questions: ['未提供官方成分表'],
    evidence: [{ label: '原帖', url: 'https://www.instagram.com/p/DgWmrLaE9sW/', kind: 'original' }],
    repost_count: 3,
    backfilled: true,
    first_posted_at: '2026-11-20T00:00:00.000Z',
    gate_at: '2026-12-02T03:00:00.000Z',
    first_seen_at: '2026-12-02T01:00:00.000Z',
  });
  for (const fragment of [
    '【可開稿】6 色粉底液登港 $320 試色攻略',
    '讀者問題：',
    '已核實要點：',
    '文章骨架：',
    '證據：',
    '待查事項：',
    '同源轉載：3 個來源',
    '補收：',
    '原帖：https://www.instagram.com/p/DgWmrLaE9sW/',
  ]) {
    assert.ok(text.includes(fragment), `素材卡缺少「${fragment}」`);
  }
  assert.equal(HOTSPOT_VERDICT_LABEL.needs_evidence, '待補');
});

check('文案版本雜湊：內容不變（含 hashtag／空白差異）就不重判', () => {
  assert.equal(captionHash('全新粉底 $199'), captionHash('全新粉底  $199 #新品'));
  assert.notEqual(captionHash('全新粉底 $199'), captionHash('全新粉底 $299'));
  assert.equal(captionHash(null), captionHash(''));
});

check('每日選題須有 24 小時內的升溫證據', () => {
  const now = new Date('2026-12-02T04:00:00.000Z');
  assert.equal(inEditorialToday({ rising_evidence: { first_at: '2026-12-02T03:00:00Z' } }, now), true);
  assert.equal(inEditorialToday({ rising_evidence: { first_at: '2026-11-30T20:00:00Z' } }, now), false);
  assert.equal(inEditorialToday({}, now), false);
});

check('同帖跨榜：每個榜各自判讀，主榜取最高結論', () => {
  const boards = [
    { slug: 'beauty', name: '美妝', parent_slug: null },
    { slug: 'fashion', name: '時尚', parent_slug: null },
  ];
  const outcome = normalizeBoardGateResults(
    gateItem(),
    {
      ...publishableRow(),
      board_slug: 'beauty',
      board_judgments: [
        {
          board_slug: 'beauty',
          verdict: 'publishable',
          reason: '有色號、香港售價與試色渠道',
          subject: '粉底液',
          reader_question: '哪個色號適合香港潮濕天氣？',
          draft_title: '6 色粉底液登港 $320 試色攻略',
          verified_points: [{ point: '香港售價 HK$320', evidence: '香港售價 HK$320' }],
          outline: [
            { heading: '為甚麼值得寫', points: [] },
            { heading: '色號怎樣揀', points: [] },
            { heading: '哪裡試色', points: [] },
          ],
          open_questions: [],
        },
        {
          board_slug: 'fashion',
          verdict: 'needs_evidence',
          reason: '只有美妝資訊，沒有穿搭角度',
          subject: '',
          reader_question: '',
          draft_title: '',
          verified_points: [],
          outline: [],
          open_questions: ['需要同系列穿搭示範'],
        },
        { board_slug: 'not-a-board', verdict: 'publishable', reason: '來亂的' },
      ],
    },
    { boards, now: GATE_NOW },
  );
  assert.equal(outcome.perBoard.length, 2, '未知榜單要被丟棄');
  assert.equal(outcome.primary.board_slug, 'beauty');
  assert.equal(outcome.primary.verdict, 'publishable');
  const fashion = outcome.perBoard.find((row) => row.board_slug === 'fashion');
  assert.equal(fashion?.result.verdict, 'needs_evidence');
  assert.ok((fashion?.result.reason ?? '').includes('穿搭'));
  const beauty = outcome.perBoard.find((row) => row.board_slug === 'beauty');
  assert.equal(beauty?.result.draft_title, '6 色粉底液登港 $320 試色攻略');
});

check('同帖跨榜：模型只回單一結果時，歸到它的榜', () => {
  const outcome = normalizeBoardGateResults(gateItem(), publishableRow(), {
    boards: [{ slug: 'beauty', name: '美妝', parent_slug: null }],
    now: GATE_NOW,
  });
  assert.equal(outcome.perBoard.length, 1);
  assert.equal(outcome.perBoard[0].board_slug, 'beauty');
  assert.equal(outcome.primary.verdict, 'publishable');
});

check('同帖跨榜：批量解析保留每個榜的結果', () => {
  const batch = normalizeBoardGateBatch(
    [gateItem()],
    {
      items: [{
        ...publishableRow(),
        board_judgments: [{ ...publishableRow(), board_slug: 'beauty' }],
      }],
    },
    { boards: [{ slug: 'beauty', name: '美妝', parent_slug: null }], now: GATE_NOW },
  );
  assert.equal(batch.get('item-1')?.perBoard.length, 1);
  assert.equal(batch.get('item-1')?.primary.board_slug, 'beauty');
});

check('fallback 判讀結果：一定是待補且留下原帖證據', () => {
  const result = fallbackGateResult(gateItem(), '模型沒有回應', GATE_NOW);
  assert.equal(result.verdict, 'needs_evidence');
  assert.equal(result.gate_version, HOTSPOT_GATE_VERSION);
  assert.equal(result.evidence[0]?.kind, 'original');
});

// ============================================================
// 8. 接線斷言（讀檔；檔案齊全後才會跑）
// ============================================================
if (!SKIP_WIRING) {
  console.log('\n8. 接線斷言');

  const appContext = read('src/context/AppContext.tsx');

  check('菜單分組：seo-radar 在廣告助手；hotspot-radar、crosspost 在市場營銷', () => {
    assert.ok(
      appContext.includes("id: 'seo-radar', label: 'SEO 雷達', section: '廣告助手'"),
      'seo-radar 必須在廣告助手',
    );
    assert.ok(
      appContext.includes("id: 'hotspot-radar', label: '熱點雷達', section: '市場營銷'"),
      'hotspot-radar 必須在市場營銷',
    );
    assert.ok(
      appContext.includes("id: 'crosspost', label: 'AI跨平台一稿多發', section: '市場營銷'"),
      'crosspost 必須在市場營銷',
    );
    assert.ok(appContext.includes("label: '熱點雷達'"));
  });

  check('ToolsCenterModule：import＋早退＋getTitle case', () => {
    const router = read('src/components/tools-center/ToolsCenterModule.tsx');
    assert.ok(router.includes("from './hotspot-radar/HotspotRadarTool'"));
    assert.ok(router.includes("subModule === 'hotspot-radar'"));
    assert.ok(router.includes('<HotspotRadarTool'));
    assert.ok(router.includes("case 'hotspot-radar'"));
  });

  check('舊社媒分頁已改名「內容熱點」，且路由 key 未動', () => {
    const nav = read('src/lib/contentNavigation.ts');
    const subNav = read('src/components/tools-center/content/social/SocialSubNav.tsx');
    assert.equal(nav.includes("label: '熱點雷達'"), false);
    assert.equal(subNav.includes("label: '熱點雷達'"), false);
    assert.ok(nav.includes("label: '內容熱點'"));
    assert.ok(nav.includes("page: 'radar'"));
  });

  check('config.toml 有 hotspot-radar 區塊且 verify_jwt = false', () => {
    const config = read('supabase/config.toml');
    const sectionIndex = config.indexOf('[functions.hotspot-radar]');
    assert.ok(sectionIndex > 0, '缺少 [functions.hotspot-radar]');
    const section = config.slice(sectionIndex, config.indexOf('[functions.', sectionIndex + 1) > 0 ? config.indexOf('[functions.', sectionIndex + 1) : undefined);
    assert.ok(section.includes('verify_jwt = false'));
  });

  check('IG RSS 使用 feed 線索分類，貼文入庫不需要額外 oEmbed 查詢', () => {
    const source = read('supabase/functions/hotspot-radar/providers/ig-rss.ts');
    assert.ok(source.includes('classifyInstagramMediaType'));
    assert.ok(source.includes('permalink: post.url'));
    assert.equal(source.includes('lookupIgMedia'), false);
    assert.equal(source.includes('media_type: "unknown"'), false);
    assert.equal(source.includes("media_type: 'unknown'"), false);
  });

  check('新抓到的候選在待篩選排前面，即使原帖發布較早', () => {
    const filters = sanitizeHotspotFilters({ view: 'ungated' });
    assert.deepEqual(hotspotFeedOrder(filters).map((order) => order.column), ['first_seen_at', 'id']);
    const items = [
      { id: 'a', posted_at: '2026-12-01', first_seen_at: '2026-12-01', source_kind: 'account' as const, engagement: 0 },
      { id: 'b', posted_at: '2026-11-30', first_seen_at: '2026-12-02', source_kind: 'account' as const, engagement: 0 },
    ];
    assert.deepEqual(sortByFeedRank(items, filters).map((item) => item.id), ['b', 'a']);
  });

  check('package.json 有 hotspot:test script', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
    assert.equal(pkg.scripts?.['hotspot:test'], 'node scripts/run-hotspot-radar-test.ts');
  });

  check('新檔案齊全', () => {
    const files = [
      'src/types/hotspotRadar.ts',
      'src/lib/hotspotRadar.ts',
      'src/lib/hotspotEditorial.ts',
      'src/hooks/useHotspotRadar.ts',
      'src/components/tools-center/hotspot-radar/HotspotRadarTool.tsx',
      'src/components/tools-center/hotspot-radar/HotspotCard.tsx',
      'src/components/tools-center/hotspot-radar/HotspotFilterBar.tsx',
      'src/components/tools-center/hotspot-radar/HotspotTargetsPanel.tsx',
      'src/components/tools-center/hotspot-radar/HotspotBoardDialog.tsx',
      'src/components/tools-center/hotspot-radar/HotspotSourceStatus.tsx',
      'src/components/tools-center/hotspot-radar/HotspotEmptyState.tsx',
      'supabase/functions/hotspot-radar/index.ts',
      'supabase/functions/hotspot-radar/gate.ts',
      'supabase/functions/hotspot-radar/boards.ts',
      'supabase/functions/hotspot-radar/translate.ts',
      'supabase/functions/hotspot-radar/targets.ts',
      'supabase/functions/hotspot-radar/persist.ts',
      'supabase/functions/hotspot-radar/providers/types.ts',
      'supabase/functions/hotspot-radar/providers/apify.ts',
      'supabase/functions/hotspot-radar/providers/ig-rss.ts',
      'supabase/functions/hotspot-radar/providers/threads.ts',
      'supabase/functions/hotspot-radar/providers/threads-search.ts',
      'supabase/functions/hotspot-radar/providers/youtube.ts',
      'src/lib/hotspotYoutube.ts',
      'supabase/migrations/20261201160000_hotspot_public_boards.sql',
      'supabase/migrations/20261202120000_hotspot_editorial_v2.sql',
      'supabase/migrations/20261202121000_hotspot_radar_scan_windows.sql',
      'supabase/migrations/20261202122000_hotspot_item_boards.sql',
      'supabase/migrations/20261202123000_hotspot_radar_gate_cron.sql',
      'src/lib/hotspotThreads.ts',
      'supabase/functions/hotspot-radar/providers/meta-ads.ts',
      'supabase/functions/hotspot-radar/providers/free.ts',
      'supabase/functions/hotspot-radar/providers/mock.ts',
      'supabase/functions/hotspot-radar/providers/index.ts',
      'supabase/migrations/20261126150000_hotspot_radar.sql',
      'supabase/migrations/20261126151000_hotspot_radar_daily_cron.sql',
      'supabase/migrations/20261126152000_hotspot_radar_controls.sql',
      'supabase/migrations/20261127183000_hotspot_radar_cron_cadence.sql',
      'supabase/migrations/20261127220000_hotspot_feed.sql',
      'supabase/migrations/20261130150000_hotspot_threads_accounts.sql',
      'src/lib/hotspotFeed.ts',
      'scripts/rollback-hotspot-radar.sql',
    ];
    for (const file of files) {
      assert.ok(existsSync(join(root, file)), `缺少 ${file}`);
    }
  });

  check('純函式層不得 import React／supabase／瀏覽器 API／@ alias', () => {
    const lib = read('src/lib/hotspotRadar.ts');
    // 只檢查真正的 import／全域用法；註解提到這些字不算違規
    for (const forbidden of [
      "from 'react'",
      'from "react"',
      "from '@/",
      '@supabase',
      'window.',
      'document.',
      'localStorage',
    ]) {
      assert.equal(lib.includes(forbidden), false, `src/lib/hotspotRadar.ts 不應包含 ${forbidden}`);
    }
  });

  check('前端不得直接 fetch／使用 service role', () => {
    const hook = read('src/hooks/useHotspotRadar.ts');
    assert.equal(hook.includes('fetch('), false);
    assert.equal(hook.includes('SERVICE_ROLE'), false);
    assert.ok(hook.includes('invokeContentFunction'));
  });

  check('列表第一頁走 hotspot_feed，不等設定接口', () => {
    const hook = read('src/hooks/useHotspotRadar.ts');
    const feed = read('supabase/migrations/20261202120000_hotspot_editorial_v2.sql');
    assert.ok(hook.includes("'hotspot_feed'"));
    assert.ok(hook.includes("'hotspot_board_feed'"));
    assert.ok(hook.includes('feedView(filters)'));
    assert.ok(hook.includes('loadChrome'));
    assert.equal(hook.includes('ITEM_LIMIT'), false);
    assert.equal(hook.includes('.limit(500)'), false);
    assert.equal(HOTSPOT_PAGE_SIZE, 30);
    assert.ok(feed.includes('security_invoker = true'));
    assert.ok(feed.includes('WHEN i.relative_heat >= 3 THEN 0'));
    assert.ok(feed.includes('WHEN i.relative_heat >= 2 THEN 1'));
    assert.ok(feed.includes('WHEN i.relative_heat >= 1.5 THEN 2'));
    assert.ok(feed.includes("WHEN i.source_kind = 'ad_keyword' THEN COALESCE(i.ad_active_days, 0)"));
    assert.ok(feed.includes('WHEN i.relative_heat IS NULL THEN 0'));
    assert.ok(feed.includes('i.effective_verdict'));
    assert.ok(feed.includes('verdict_layer'));
    assert.ok(feed.includes('GRANT SELECT ON public.hotspot_feed TO authenticated, service_role'));
  });

  check('Edge Function 自行驗 JWT，不信任前端權限', () => {
    const entry = read('supabase/functions/hotspot-radar/index.ts');
    assert.ok(entry.includes('requireActor'));
    assert.ok(entry.includes('requireAction'));
    assert.ok(entry.includes('requireServiceRole'));
    assert.ok(entry.includes('resolveProvider'));
  });

  check('公開榜不讀登入 cookie', () => {
    const youtube = read('supabase/functions/hotspot-radar/providers/youtube.ts');
    const threadsSearch = read('supabase/functions/hotspot-radar/providers/threads-search.ts');
    const free = read('supabase/functions/hotspot-radar/providers/free.ts');
    for (const source of [youtube, threadsSearch, free]) {
      assert.equal(source.includes('sessionid'), false);
      assert.equal(source.includes('INSTAGRAM_COOKIE'), false);
    }
    assert.ok(youtube.includes('i.ytimg.com') === false);
    assert.ok(read('src/lib/hotspotYoutube.ts').includes('i.ytimg.com'));
    assert.ok(free.includes('fetchYouTubeTopic'));
    assert.ok(free.includes('不進入熱榜'));
  });

  check('付款類外部呼叫只在 provider 層（entry 不得直接 fetch 供應商）', () => {
    const entry = read('supabase/functions/hotspot-radar/index.ts');
    assert.equal(entry.includes('api.apify.com'), false);
    const apify = read('supabase/functions/hotspot-radar/providers/apify.ts');
    assert.ok(apify.includes('api.apify.com'));
  });

  // ==========================================================
  // 9. DB 契約（migration ↔ 前端欄位清單 ↔ 寫庫 payload）
  // ==========================================================
  console.log('\n9. DB 契約');

  const migration = read('supabase/migrations/20261126150000_hotspot_radar.sql');
  const v2Migration = read('supabase/migrations/20261202120000_hotspot_editorial_v2.sql');

  function tableColumns(sql: string, table: string): string[] {
    const match = sql.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`, 'i'));
    assert.ok(match, `migration 找不到 ${table}`);
    const columns: string[] = [];
    for (const line of match[1].split('\n')) {
      const column = line.match(/^  ([a-z][a-z0-9_]*) /);
      if (column) columns.push(column[1]);
    }
    return columns;
  }

  /** 基準 migration 的欄位＋v2 migration 以 ALTER TABLE ADD COLUMN 追加的欄位 */
  function addedColumns(table: string): string[] {
    const columns: string[] = [];
    const pattern = new RegExp(
      `ALTER TABLE public\\.${table}\\s+ADD COLUMN IF NOT EXISTS ([a-z][a-z0-9_]*)`,
      'gi',
    );
    for (const match of v2Migration.matchAll(pattern)) columns.push(match[1]);
    return columns;
  }

  function allColumns(table: string): string[] {
    return [...tableColumns(migration, table), ...addedColumns(table)];
  }

  function allItemColumns(): string[] {
    return allColumns('hotspot_items');
  }

  /** view 的輸出欄位（用來驗證 ITEM_COLUMNS 內只存在於 view 的欄位） */
  function viewColumns(): string[] {
    const start = v2Migration.indexOf('CREATE VIEW public.hotspot_feed');
    const end = v2Migration.indexOf('FROM public.hotspot_items', start);
    assert.ok(start > 0 && end > start, '找不到 hotspot_feed 的欄位清單');
    const body = v2Migration.slice(start, end);
    const columns: string[] = [];
    for (const line of body.split('\n')) {
      const match = line.match(/^\s+(?:[a-z][a-z0-9_]*\.)?([a-z][a-z0-9_]*)(?:\s+AS\s+([a-z][a-z0-9_]*))?,?\s*$/i);
      if (match) columns.push(match[2] ?? match[1]);
    }
    return columns;
  }

  check('migration 五張表齊全且欄位數正確', () => {
    assert.equal(tableColumns(migration, 'hotspot_targets').length, 14);
    assert.equal(tableColumns(migration, 'hotspot_items').length, 28);
    assert.equal(tableColumns(migration, 'hotspot_favorites').length, 7);
    assert.equal(tableColumns(migration, 'hotspot_runs').length, 12);
    assert.equal(tableColumns(migration, 'hotspot_settings').length, 7);
  });

  check('寫庫 payload 的每個欄位都存在於 migration（含 v2 追加欄位）', () => {
    assert.ok(sampleDraft);
    const payload = buildItemPayload(sampleDraft, computeItemComputed(sampleDraft, 8, 10), null);
    const columns = allItemColumns();
    for (const key of Object.keys(payload)) {
      assert.ok(columns.includes(key), `payload 欄位 ${key} 不在 hotspot_items`);
    }
  });

  check('前端 ITEM_COLUMNS 與 migration／view 一一對應', () => {
    const hook = read('src/hooks/useHotspotRadar.ts');
    const match = hook.match(/const ITEM_COLUMNS =\s*'([^']+)'/);
    assert.ok(match, '找不到 ITEM_COLUMNS');
    const columns = [...allItemColumns(), ...viewColumns()];
    for (const column of match[1].split(',').map((item) => item.trim()).filter(Boolean)) {
      assert.ok(columns.includes(column), `ITEM_COLUMNS 的 ${column} 不在 hotspot_items／hotspot_feed`);
    }
  });

  check('前端欄位常數與 migration 對應（targets／runs／boards）', () => {
    const hook = read('src/hooks/useHotspotRadar.ts');
    const constant = (name: string): string => {
      const match = hook.match(new RegExp(`const ${name} =\\s*\\n?\\s*'([^']+)'`));
      assert.ok(match, `找不到 ${name}`);
      return match[1];
    };

    const targetColumns = allColumns('hotspot_targets');
    for (const column of constant('TARGET_COLUMNS').split(',').map((item) => item.trim()).filter(Boolean)) {
      assert.ok(targetColumns.includes(column), `TARGET_COLUMNS 的 ${column} 不在 hotspot_targets`);
    }

    const runColumns = allColumns('hotspot_runs');
    for (const column of constant('RUN_COLUMNS').split(',').map((item) => item.trim()).filter(Boolean)) {
      assert.ok(runColumns.includes(column), `RUN_COLUMNS 的 ${column} 不在 hotspot_runs`);
    }

    const boardColumns = tableColumns(v2Migration, 'hotspot_boards');
    for (const column of constant('BOARD_COLUMNS').split(',').map((item) => item.trim()).filter(Boolean)) {
      assert.ok(boardColumns.includes(column), `BOARD_COLUMNS 的 ${column} 不在 hotspot_boards`);
    }
  });

  check('同帖跨榜：榜單判讀表、榜單 view 與主 view 欄位一致', () => {
    const boardMigration = read('supabase/migrations/20261202122000_hotspot_item_boards.sql');
    const table = tableColumns(boardMigration, 'hotspot_item_boards');
    for (const column of [
      'id',
      'item_id',
      'board_id',
      'verdict',
      'verdict_reason',
      'subject',
      'reader_question',
      'draft_title',
      'verified_points',
      'outline',
      'open_questions',
      'gate_version',
      'gated_at',
      'is_primary',
      'created_at',
      'updated_at',
    ]) {
      assert.ok(table.includes(column), `hotspot_item_boards 缺少 ${column}`);
    }
    assert.ok(boardMigration.includes('hotspot_item_boards_unique UNIQUE (item_id, board_id)'));
    assert.ok(/ENABLE ROW LEVEL SECURITY/i.test(boardMigration));
    assert.equal((boardMigration.match(/CREATE POLICY/gi) ?? []).length, 1);
    assert.equal(/FOR (INSERT|UPDATE|DELETE)/i.test(boardMigration), false);
    assert.ok(boardMigration.includes('GRANT SELECT ON public.hotspot_item_boards TO authenticated'));

    const viewColumnSet = (sql: string, view: string): string[] => {
      const start = sql.indexOf(`CREATE VIEW public.${view}`);
      assert.ok(start >= 0, `找不到 ${view}`);
      const end = sql.indexOf('\nFROM public.', start);
      assert.ok(end > start, `${view} 找不到 FROM`);
      const body = sql.slice(start, end);
      const select = body.slice(body.indexOf('SELECT'));
      const columns = new Set<string>();
      const keywords = new Set(['case', 'when', 'then', 'else', 'end', 'select']);
      for (const match of select.matchAll(/\bAS\s+([a-z][a-z0-9_]*)/gi)) {
        if (!keywords.has(match[1].toLowerCase())) columns.add(match[1]);
      }
      for (const line of select.split('\n')) {
        const match = line.match(/^\s+(?:[a-z][a-z0-9_]*\.)?([a-z][a-z0-9_]*),?\s*$/i);
        if (!match || keywords.has(match[1].toLowerCase())) continue;
        columns.add(match[1]);
      }
      return [...columns].sort();
    };

    const feedColumns = viewColumnSet(v2Migration, 'hotspot_feed');
    const boardColumns = viewColumnSet(boardMigration, 'hotspot_board_feed');
    assert.deepEqual(
      boardColumns,
      feedColumns,
      '榜單 view 的欄位名必須與 hotspot_feed 完全一致，前端才能只換 view 名',
    );

    // 欄位引用守門：view 引用的欄位一定要真的存在，避免部署時才 42703
    const feedBody = v2Migration.slice(
      v2Migration.indexOf('CREATE VIEW public.hotspot_feed'),
      v2Migration.indexOf('\nFROM public.hotspot_items', v2Migration.indexOf('CREATE VIEW public.hotspot_feed')),
    );
    for (const match of feedBody.matchAll(/\bi\.([a-z][a-z0-9_]*)/gi)) {
      assert.ok(allItemColumns().includes(match[1]), `hotspot_feed 引用了不存在的欄位 i.${match[1]}`);
    }
    const boardBody = boardMigration.slice(
      boardMigration.indexOf('CREATE VIEW public.hotspot_board_feed'),
      boardMigration.indexOf('\nFROM public.hotspot_feed', boardMigration.indexOf('CREATE VIEW public.hotspot_board_feed')),
    );
    for (const match of boardBody.matchAll(/\bf\.([a-z][a-z0-9_]*)/gi)) {
      assert.ok(feedColumns.includes(match[1]), `hotspot_board_feed 引用了 hotspot_feed 沒有的欄位 f.${match[1]}`);
    }
    for (const match of boardBody.matchAll(/\bib\.([a-z][a-z0-9_]*)/gi)) {
      assert.ok(table.includes(match[1]), `hotspot_board_feed 引用了 hotspot_item_boards 沒有的欄位 ib.${match[1]}`);
    }

    assert.ok(boardMigration.includes('COALESCE(ib.verdict, f.verdict) AS verdict'));
    assert.ok(boardMigration.includes('JOIN public.hotspot_item_boards ib ON ib.item_id = f.id'));
    assert.ok(boardMigration.includes('WHERE b.active'));
    assert.ok(boardMigration.includes('security_invoker = true'));
    assert.ok(boardMigration.includes('GRANT SELECT ON public.hotspot_board_feed TO authenticated, service_role'));
  });

  check('同帖跨榜：前端選了領域就切到榜單 view', () => {
    const hook = read('src/hooks/useHotspotRadar.ts');
    assert.ok(hook.includes("'hotspot_board_feed'"));
    assert.ok(hook.includes('feedView(filters)'));
    assert.ok(hook.includes(".in('board_slug', slugs)"));
  });

  check('v2 migration：判讀欄位、榜單表、轉載關係、觀測、覆蓋欄位齊全', () => {
    const columns = allItemColumns();
    for (const column of [
      'board_id',
      'verdict',
      'verdict_reason',
      'reviewed_verdict',
      'review_note',
      'reviewed_by',
      'reviewed_at',
      'subject',
      'reader_question',
      'draft_title',
      'verified_points',
      'outline',
      'open_questions',
      'evidence',
      'gate_version',
      'gate_at',
      'gate_caption_hash',
      'content_fingerprint',
      'origin_item_id',
      'repost_count',
      'first_posted_at',
      'backfilled',
      'caption_translated',
      'effective_verdict',
    ]) {
      assert.ok(columns.includes(column), `hotspot_items 缺少 ${column}`);
    }
    assert.ok(v2Migration.includes('CREATE TABLE IF NOT EXISTS public.hotspot_boards'));
    assert.ok(v2Migration.includes('CREATE TABLE IF NOT EXISTS public.hotspot_item_sources'));
    assert.ok(v2Migration.includes('CREATE TABLE IF NOT EXISTS public.hotspot_observations'));
    assert.ok(v2Migration.includes('hotspot_item_sources_unique UNIQUE (platform, external_id)'));
    assert.ok(v2Migration.includes('hotspot_observations_unique UNIQUE (item_id, observed_at)'));
    assert.ok(v2Migration.includes('targets_attempted'));
    assert.ok(v2Migration.includes('targets_failed'));
    assert.ok(v2Migration.includes('uncovered_targets'));
    assert.ok(v2Migration.includes('failure_summary'));
    assert.ok(v2Migration.includes('failure_count'));
    assert.ok(v2Migration.includes('next_retry_at'));
    assert.ok(v2Migration.includes('last_error_kind'));
    assert.ok(v2Migration.includes("CHECK (status IN ('running', 'success', 'partial', 'error'))"));
  });

  check('榜單種子資料與 HOTSPOT_BOARD_SEEDS 一致（六項配置逐項比對）', () => {
    const readerQuestions = read('supabase/migrations/20261202131000_hotspot_board_reader_questions.sql');
    for (const seed of HOTSPOT_BOARD_SEEDS) {
      assert.ok(readerQuestions.includes("SET reader_question = '" + seed.reader_question + "'"));
      for (const value of [
        seed.slug,
        seed.name,
        ...seed.search_terms,
        ...seed.seed_sources,
        ...seed.facts_to_verify,
        ...seed.positive_samples,
        ...seed.negative_samples,
      ]) {
        assert.ok(v2Migration.includes(value), `migration 種子缺少「${value}」`);
      }
      if (seed.parent_slug) {
        assert.ok(
          v2Migration.includes(`'${seed.slug}', '${seed.name}', '${seed.parent_slug}'`),
          `${seed.slug} 的父分類不一致`,
        );
      }
    }
  });

  check('v2 migration 只為自己的表開 RLS，且沒有寫入 policy', () => {
    for (const table of ['hotspot_boards', 'hotspot_item_sources', 'hotspot_observations']) {
      assert.ok(
        new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`, 'i').test(v2Migration),
        `${table} 未開啟 RLS`,
      );
    }
    assert.equal((v2Migration.match(/CREATE POLICY/gi) ?? []).length, 3);
    assert.equal(/FOR (INSERT|UPDATE|DELETE)/i.test(v2Migration), false);
    assert.ok(v2Migration.includes('GRANT SELECT ON public.hotspot_boards       TO authenticated'));
    assert.ok(v2Migration.includes('GRANT ALL    ON public.hotspot_boards       TO service_role'));
  });

  check('列表與判讀都排除已合併的轉載列', () => {
    assert.ok(v2Migration.includes('WHERE i.origin_item_id IS NULL'));
    const gateSource = read('supabase/functions/hotspot-radar/gate.ts');
    assert.ok(gateSource.includes(".is('origin_item_id', null)"));
    const entry = read('supabase/functions/hotspot-radar/index.ts');
    assert.ok(entry.includes('quota_reserved'));
    assert.ok(entry.includes('planQuotaReservation'));
  });

  check('v2 migration 沒有破壞性語句（只重建自己的 view 與約束）', () => {
    assert.equal(/\btruncate\b/i.test(v2Migration), false);
    assert.equal(/\bdelete\s+from\b/i.test(v2Migration), false);
    assert.equal(/\balter\s+type\b/i.test(v2Migration), false);
    assert.equal(/\bdrop\s+(table|index|function|policy|column)\b/i.test(v2Migration), false);
    assert.ok(v2Migration.includes('DROP VIEW IF EXISTS public.hotspot_feed'));
  });

  check('migration 沒有破壞性語句', () => {
    for (const sql of [
      migration,
      read('supabase/migrations/20261126151000_hotspot_radar_daily_cron.sql'),
      read('supabase/migrations/20261126152000_hotspot_radar_controls.sql'),
      read('supabase/migrations/20261127183000_hotspot_radar_cron_cadence.sql'),
      read('supabase/migrations/20261127220000_hotspot_feed.sql'),
    ]) {
      assert.equal(/\bdrop\s+(table|index|function|policy|column)\b/i.test(sql), false);
      assert.equal(/\btruncate\b/i.test(sql), false);
      assert.equal(/\bdelete\s+from\b/i.test(sql), false);
      assert.equal(/\balter\s+type\b/i.test(sql), false);
    }
  });

  check('cron：jobname／排程／URL 替換目標正確', () => {
    const cron = read('supabase/migrations/20261126151000_hotspot_radar_daily_cron.sql');
    assert.ok(cron.includes("'hotspot-radar-daily'"));
    assert.ok(cron.includes("'45 23 * * *'"));
    assert.ok(cron.includes('functions/v1/hotspot-radar'));
    assert.ok(cron.includes('RAISE NOTICE'));
  });

  check('排程：掃描 09:00／14:00／19:00，判讀另設 09:10／14:10／19:10', () => {
    const windows = read('supabase/migrations/20261202121000_hotspot_radar_scan_windows.sql');
    assert.ok(windows.includes("'0 1,6,11 * * *'"), '09:00/14:00/19:00 HKT 對應 1/6/11 UTC');
    assert.ok(windows.includes("cron.unschedule('hotspot-radar-daytime')"));
    assert.ok(windows.includes("jobname = 'hotspot-radar-daily'"));

    const gateCron = read('supabase/migrations/20261202123000_hotspot_radar_gate_cron.sql');
    assert.ok(gateCron.includes("'10 1,6,11 * * *'"), '判讀排在每次掃描後 10 分鐘');
    assert.ok(gateCron.includes('hotspot-radar-gate'));
    assert.ok(gateCron.includes('{"action":"regate","limit":12}'));
    assert.ok(gateCron.includes('body pattern not found'));
    // 開關同時切兩條 job
    assert.ok(gateCron.includes("j.jobname IN ('hotspot-radar-daily', 'hotspot-radar-gate')"));
    assert.ok(gateCron.includes('CREATE OR REPLACE FUNCTION public.hotspot_radar_daily_status'));
    assert.ok(gateCron.includes('CREATE OR REPLACE FUNCTION public.hotspot_radar_set_daily'));

    const tool = read('src/components/tools-center/hotspot-radar/HotspotRadarTool.tsx');
    assert.equal(tool.includes('每日深夜'), false);
    assert.ok(tool.includes('上次抓取'));
    assert.ok(tool.includes('每日自動抓取'));
  });

  check('開關 RPC：SECURITY DEFINER 且只授 service_role', () => {
    const controls = read('supabase/migrations/20261126152000_hotspot_radar_controls.sql');
    assert.ok(controls.includes('SECURITY DEFINER'));
    assert.ok(controls.includes('hotspot_radar_set_daily'));
    assert.ok(controls.includes('hotspot_radar_daily_status'));
    assert.ok(controls.includes('GRANT EXECUTE') && controls.includes('TO service_role'));
    assert.ok(controls.includes('REVOKE ALL'));
  });

  check('RLS：五張表開啟、恰五條 policy 且都是 SELECT', () => {
    const tables = ['hotspot_targets', 'hotspot_items', 'hotspot_favorites', 'hotspot_runs', 'hotspot_settings'];
    for (const table of tables) {
      assert.ok(
        new RegExp(`alter table public\\.${table}\\s+enable row level security`, 'i').test(migration),
        `${table} 未開啟 RLS`,
      );
    }
    assert.equal((migration.match(/create policy/gi) ?? []).length, 5);
    assert.equal((migration.match(/for select to authenticated/gi) ?? []).length, 5);
    assert.equal(/for (insert|update|delete)/i.test(migration), false);
  });
}

console.log(`\n全部通過：${passed} 項`);
