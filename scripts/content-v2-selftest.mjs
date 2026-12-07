#!/usr/bin/env node
/**
 * 社媒自動化營運 V2 · 核心不變量自測（純函式，不開瀏覽器、不連 DB）
 *
 * 直接以 Node type stripping 載入 src/lib/*.ts。
 * 用法：node scripts/content-v2-selftest.mjs
 *
 * 覆蓋設計書 §2.3 五條不變量與契約中的純函式：
 *   1. 主站單一固定標籤：mergeEffectiveGroupTags 永遠鎖定第一、自動去重
 *   2. 分組自訂標籤清洗：sanitizeGroupTags / validateGroupTags / recommendGroupTags
 *   3. 錯峰排期：computeGroupScheduledAt >= 主文時間
 *   4. 工作台狀態口徑與計數：articleBucket / tabCounts / summary
 *   5. 標籤正規化與顏色映射穩定
 */

import assert from 'node:assert/strict';
import { test, group, report } from './_selftest-harness.mjs';

const tags = await import('../src/lib/contentTags.ts');
const promotion = await import('../src/lib/contentSocialPromotion.ts');
const workbench = await import('../src/lib/contentWorkbench.ts');

// ============================================================
// 1. 標籤正規化
// ============================================================
group('標籤正規化');

test('normalizeTagLabel：去 #/全形空白/長度上限', () => {
  assert.equal(tags.normalizeTagLabel('  #成分實測 '), '成分實測');
  assert.equal(tags.normalizeTagLabel('＃零成本習慣'), '零成本習慣');
  assert.equal(tags.normalizeTagLabel('   '), '');
  assert.equal(tags.normalizeTagLabel(null), '');
  assert.equal([...tags.normalizeTagLabel('一二三四五六七八九十一二三四五六七八九十多余')].length <= 20, true);
});

test('normalizeTagList：去重（大小寫不敏感）保留第一個寫法', () => {
  assert.deepEqual(tags.normalizeTagList(['美妝', '美妝', 'Beauty', 'beauty', '']), ['美妝', 'Beauty']);
});

test('parseTagInput：逗號／頓號／#／換行分隔', () => {
  assert.deepEqual(tags.parseTagInput('成分實測,專櫃平替、#零成本習慣\n省錢生活'), [
    '成分實測',
    '專櫃平替',
    '零成本習慣',
    '省錢生活',
  ]);
});

// ============================================================
// 2. 不變量 3：分組標籤 = 鎖定主站標籤 + 可擴展分組標籤
// ============================================================
group('不變量 3：分組標籤鎖定');

test('mergeEffectiveGroupTags：主站標籤強制第一且不可被覆蓋', () => {
  const merged = tags.mergeEffectiveGroupTags('美妝', ['零成本習慣', '美妝', '香港女生日常']);
  assert.equal(merged.primaryTag, '美妝');
  assert.deepEqual(merged.groupTags, ['零成本習慣', '香港女生日常']);
  assert.deepEqual(merged.effectiveTags, ['美妝', '零成本習慣', '香港女生日常']);
});

test('mergeEffectiveGroupTags：主站標籤為空時不憑空生成', () => {
  const merged = tags.mergeEffectiveGroupTags(null, ['成分實測']);
  assert.equal(merged.primaryTag, '');
  assert.deepEqual(merged.effectiveTags, ['成分實測']);
});

test('mergeEffectiveGroupTags：大小寫不同視為重複', () => {
  const merged = tags.mergeEffectiveGroupTags('Beauty', ['beauty', '成分實測']);
  assert.deepEqual(merged.groupTags, ['成分實測']);
});

test('sanitizeGroupTags：剔除主站標籤、空字串與重複，上限 8 個', () => {
  const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'];
  const cleaned = tags.sanitizeGroupTags('美妝', ['美妝', '', '成分實測', '成分實測', ...many]);
  assert.equal(cleaned.includes('美妝'), false);
  assert.equal(new Set(cleaned).size, cleaned.length);
  assert.equal(cleaned.length <= tags.CONTENT_GROUP_TAGS_MAX, true);
});

test('validateGroupTags：超過上限回錯誤、超長標籤自動截斷', () => {
  const ok = tags.validateGroupTags('美妝', ['成分實測']);
  assert.equal(ok.ok, true);
  const tooMany = tags.validateGroupTags(
    '美妝',
    Array.from({ length: 9 }, (_, index) => `切角${index + 1}`),
  );
  assert.equal(tooMany.ok, false);
  assert.ok(tooMany.error);
  const long = tags.validateGroupTags('美妝', ['x'.repeat(30)]);
  assert.equal(long.ok, true);
  assert.equal([...long.tags[0]].length, tags.CONTENT_TAG_LABEL_MAX);
});

test('recommendGroupTags：排除已使用與主站標籤', () => {
  const recommended = tags.recommendGroupTags('美妝', ['成分實測'], {
    dictionary: ['美妝', '成分實測', '專櫃平替', '零成本習慣'],
    limit: 5,
  });
  assert.deepEqual(recommended, ['專櫃平替', '零成本習慣']);
});

test('describeEffectiveTags / buildTagAngleInstruction 可讀', () => {
  assert.equal(tags.describeEffectiveTags('美妝', ['成分實測']), '美妝 + 成分實測');
  const instruction = tags.buildTagAngleInstruction('美妝', ['成分實測'], 'Beauty100');
  assert.ok(instruction.includes('美妝'));
  assert.ok(instruction.includes('成分實測'));
  assert.ok(instruction.includes('Beauty100'));
});

test('tagColorToken：字典色彩優先，未知標籤仍回合法色票', () => {
  const dict = [{ label: '美妝', color_token: 'rose' }];
  assert.equal(tags.tagColorToken('美妝', dict), 'rose');
  const fallback = tags.tagColorToken('全新標籤');
  assert.ok(
    ['teal', 'rose', 'indigo', 'amber', 'slate', 'emerald'].includes(fallback),
    `未知標籤應回合法色票，得到 ${fallback}`,
  );
});

// ============================================================
// 3. 錯峰排期與分流上限
// ============================================================
group('錯峰排期');

test('computeGroupScheduledAt：主文時間 + 延遲，且不早於主文', () => {
  const base = '2026-12-08T10:00:00.000Z';
  assert.equal(promotion.computeGroupScheduledAt(base, 0), '2026-12-08T10:00:00.000Z');
  assert.equal(promotion.computeGroupScheduledAt(base, 120), '2026-12-08T12:00:00.000Z');
  assert.equal(promotion.computeGroupScheduledAt(base, -60), '2026-12-08T10:00:00.000Z');
  assert.equal(promotion.computeGroupScheduledAt(null, 30), null);
  assert.equal(promotion.computeGroupScheduledAt('not-a-date', 30), null);
});

test('normalizeDelayMinutes / distributionLimit 邊界', () => {
  assert.equal(promotion.normalizeDelayMinutes(-5), 0);
  assert.equal(promotion.normalizeDelayMinutes(99999), 1440);
  assert.equal(promotion.normalizeDistributionLimit(999), 100);
  assert.equal(promotion.normalizeDistributionLimit('2'), 2);
  assert.equal(promotion.normalizeDistributionLimit('bad'), 0);
  assert.equal(promotion.distributionLimitLabel(0), '跟隨主站全部');
  assert.equal(promotion.distributionLimitLabel(2), '每日最多 2 篇');
});

// ============================================================
// 4. 工作台狀態口徑
// ============================================================
group('工作台狀態口徑');

test('articleBucket：待審／待發／異常／完成', () => {
  assert.equal(workbench.articleBucket('pending_review'), 'review');
  assert.equal(workbench.articleBucket('changes_requested'), 'review');
  assert.equal(workbench.articleBucket('scheduled'), 'publish');
  assert.equal(workbench.articleBucket('publishing'), 'publish');
  assert.equal(workbench.articleBucket('publish_failed'), 'issue');
  assert.equal(workbench.articleBucket('verify_failed'), 'issue');
  assert.equal(workbench.articleBucket('published'), 'done');
  assert.equal(workbench.articleBucket('cancelled'), 'done');
});

test('tabCounts：四顆頁籤數字不得重複相加', () => {
  const counts = { review: 5, publish: 2, issues: 1, overdue48h: 3 };
  assert.deepEqual(workbench.tabCounts(counts), { review: 5, publish: 2, issues: 1, all: 8 });
  assert.deepEqual(workbench.tabCounts(null), { review: 0, publish: 0, issues: 0, all: 0 });
});

test('packageDistributionSummary：stale 優先、待審、待發', () => {
  const base = {
    article_id: 'a',
    origin: 'hotspot',
    site: {
      id: 's',
      name: 'Beauty100',
      primary_tag: '美妝',
      primary_tag_color: 'teal',
      channel_mode: 'auto',
      channel_label: '官網自動發佈',
      daily_article_limit: 3,
      bound_group_count: 2,
    },
    title: 't',
    excerpt: '',
    cover_url: null,
    cover_generating: false,
    status: 'pending_review',
    scheduled_publish_at: null,
    live_url: null,
    rejection_reason: null,
    is_overdue_48h: false,
    event: null,
    keyword: null,
    distributions: [],
    created_at: '',
    updated_at: '',
  };
  const dist = (patch) => ({
    post_id: 'p',
    group_id: 'g',
    group_name: '美妝組',
    locked_tag: '美妝',
    group_tags: [],
    status: 'pending_review',
    is_stale: false,
    scheduled_at: null,
    rejection_reason: null,
    platforms: [],
    ...patch,
  });
  assert.equal(workbench.packageDistributionSummary({ ...base, distributions: [dist({})] }), '1 組待審');
  assert.equal(
    workbench.packageDistributionSummary({ ...base, distributions: [dist({ is_stale: true })] }),
    '1 組待同步',
  );
  assert.equal(
    workbench.packageDistributionSummary({ ...base, distributions: [dist({ status: 'scheduled' })] }),
    '1 組待發',
  );
  assert.equal(workbench.packageDistributionSummary(base), '尚未派發社媒分組');
});

test('distributionProgress：跨平台加總', () => {
  const progress = workbench.distributionProgress({
    post_id: 'p',
    group_id: 'g',
    group_name: 'g',
    locked_tag: '美妝',
    group_tags: [],
    status: 'scheduled',
    is_stale: false,
    scheduled_at: null,
    rejection_reason: null,
    platforms: [
      { platform: 'instagram', done: 2, total: 3, failed: 0 },
      { platform: 'threads', done: 1, total: 1, failed: 0 },
    ],
  });
  assert.deepEqual(progress, { done: 3, total: 4, failed: 0 });
});

test('isPackageReviewable / isPackagePublishable', () => {
  assert.equal(workbench.isPackageReviewable({ status: 'pending_review' }), true);
  assert.equal(workbench.isPackageReviewable({ status: 'published' }), false);
  assert.equal(workbench.isPackagePublishable({ status: 'scheduled' }), true);
  assert.equal(workbench.isPackagePublishable({ status: 'pending_review' }), false);
});

test('articleStatusText 與 distributionStatusText 都有白話文案', () => {
  assert.equal(workbench.articleStatusText('pending_review'), '待審核');
  assert.equal(workbench.articleStatusText('changes_requested'), '需修改');
  assert.equal(workbench.distributionStatusText('pending_review'), '待審');
  assert.equal(workbench.distributionStatusText('failed'), '失敗');
});

// ============================================================
// 5. 主站挑選（不再硬編碼 Beauty100／學生暗瘡）
// ============================================================
group('主站挑選');

const primarySites = await import('../src/lib/contentPrimarySites.ts');

test('listGeneratablePrimarySites：任何 active + primary_tag 站點都入選', () => {
  const sites = [
    { website_profile_id: 'a', website_name: 'Beauty100', status: 'active', primary_tag: '美妝' },
    { website_profile_id: 'b', website_name: '新站', status: 'active', primary_tag: '生活' },
    { website_profile_id: 'c', website_name: '未分類', status: 'active', primary_tag: null },
    { website_profile_id: 'd', website_name: '已封存', status: 'archived', primary_tag: '美妝' },
  ];
  const list = primarySites.listGeneratablePrimarySites(sites);
  assert.deepEqual(list.map((site) => site.id), ['a', 'b']);
  assert.equal(list[1].primary_tag, '生活');
});

test('isGeneratablePrimarySite：archived 或空白主標籤不可生成', () => {
  assert.equal(primarySites.isGeneratablePrimarySite({ status: 'active', primary_tag: '美妝' }), true);
  assert.equal(primarySites.isGeneratablePrimarySite({ status: 'archived', primary_tag: '美妝' }), false);
  assert.equal(primarySites.isGeneratablePrimarySite({ status: 'active', primary_tag: '  ' }), false);
});

report();
