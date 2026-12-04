#!/usr/bin/env node
/**
 * 領域、文案截斷、配圖狀態、最近文章解析。不連網、不寫資料庫。
 * 用法：node scripts/content-domain-selftest.mjs
 */

import assert from 'node:assert/strict';
import {
  CONTENT_DOMAINS,
  editorialProfileAfterShallowAnalysis,
  fetchRecentArticleList,
  inferDomainsFromText,
  mergeStyleDistillRequest,
  intersectDomains,
  mediaHasFailure,
  normalizeContentDomains,
  parseBeauty100ArticleList,
  parseEditorialProfile,
  parseMediaManifest,
  parseSiteStyleProfile,
  parseWordPressArticleList,
  reconcileMediaSlots,
  truncateCopyPreview,
} from '../src/lib/contentDomains.ts';

let passed = 0;

function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`ok  ${name}`);
    });
}

await test('領域只有美妝與時尚', () => {
  assert.deepEqual(CONTENT_DOMAINS.map((item) => item.id), ['beauty', 'fashion']);
  assert.deepEqual(normalizeContentDomains(['tech', 'fashion', 'beauty', 'fashion']), ['beauty', 'fashion']);
  assert.deepEqual(normalizeContentDomains('beauty'), []);
});

await test('關鍵字推斷與交集', () => {
  assert.deepEqual(inferDomainsFromText('今季穿搭與時裝週'), ['fashion']);
  assert.deepEqual(inferDomainsFromText('粉底同護膚 routine'), ['beauty']);
  assert.deepEqual(inferDomainsFromText('美妝穿搭一起看'), ['beauty', 'fashion']);
  assert.deepEqual(intersectDomains(['fashion', 'beauty'], ['fashion']), ['fashion']);
  assert.deepEqual(intersectDomains(['beauty'], []), []);
});

await test('文案超過 96 字必以省略號結尾', () => {
  const short = '未超過的短文案';
  assert.equal(truncateCopyPreview(short), short);
  const long = '美'.repeat(120);
  const preview = truncateCopyPreview(long);
  assert.equal(preview.endsWith('…'), true);
  assert.ok(preview.length <= 96);
  assert.notEqual(preview, long);
});

await test('空槽不顯示失敗，失敗槽才顯示', () => {
  const empty = parseMediaManifest(null);
  assert.equal(mediaHasFailure(empty), false);
  assert.equal(empty.slots.length, 3);
  const failed = parseMediaManifest({
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'failed', asset_id: null, error: '模型錯誤' },
      { id: 'inline-1', role: 'inline', alt: '文內配圖 1', status: 'empty', asset_id: null, error: null },
    ],
  });
  assert.equal(mediaHasFailure(failed), true);
  assert.equal(failed.slots[2].id, 'inline-2');
});

await test('4–6 張配圖：manifest 保留 3–5 個內文圖槽位', () => {
  const five = parseMediaManifest({
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'ok', asset_id: 'a0' },
      ...[1, 2, 3, 4, 5].map((n) => ({
        id: `inline-${n}`, role: 'inline', alt: `文內配圖 ${n}`, status: 'empty', asset_id: null, error: null,
      })),
    ],
  });
  assert.equal(five.slots.length, 6);
  assert.equal(five.slots[5].id, 'inline-5');
  // 超過上限（inline-6）會被截走；不足兩個內文圖會補齊
  const over = parseMediaManifest({
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'empty', asset_id: null },
      ...[1, 2, 3, 4, 5, 6].map((n) => ({
        id: `inline-${n}`, role: 'inline', alt: `文內配圖 ${n}`, status: 'empty', asset_id: null, error: null,
      })),
    ],
  });
  assert.equal(over.slots.filter((slot) => slot.role === 'inline').length, 5);
});

await test('reconcileMediaSlots：補新槽、保已生成、丟未完成孤兒', () => {
  const manifest = parseMediaManifest({
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'ok', asset_id: 'a-cover' },
      { id: 'inline-1', role: 'inline', alt: '舊小節', status: 'ok', asset_id: 'a-1' },
      { id: 'inline-2', role: 'inline', alt: '文內配圖 2', status: 'failed', asset_id: null, error: 'x' },
      { id: 'inline-9', role: 'inline', alt: '孤兒已完成', status: 'ok', asset_id: 'a-9' },
      { id: 'inline-8', role: 'inline', alt: '孤兒未完成', status: 'empty', asset_id: null, error: null },
    ],
  });
  const plans = [
    { slotId: 'cover', alt: '新標題' },
    { slotId: 'inline-1', alt: '小節一' },
    { slotId: 'inline-2', alt: '小節二' },
    { slotId: 'inline-3', alt: '小節三' },
  ];
  const next = reconcileMediaSlots(manifest, plans);
  const ids = next.slots.map((slot) => slot.id);
  // 計畫內 4 個槽位 + 計畫外已完成的 inline-9；inline-8（未完成、計畫外）被丟棄
  assert.deepEqual(ids, ['cover', 'inline-1', 'inline-2', 'inline-3', 'inline-9']);
  // 已生成的狀態不被重置；佔位 alt 換成計畫 alt，自訂 alt 保留
  assert.equal(next.slots[0].status, 'ok');
  assert.equal(next.slots[0].alt, '新標題');
  assert.equal(next.slots[1].alt, '舊小節');
  assert.equal(next.slots[2].status, 'failed');
  assert.equal(next.slots[3].status, 'empty');
  assert.equal(next.slots[3].alt, '小節三');
});

await test('蒸餾風格：parseSiteStyleProfile 防禦式解析與夾限', () => {
  assert.equal(parseSiteStyleProfile(null), null);
  assert.equal(parseSiteStyleProfile('x'), null);
  assert.equal(parseSiteStyleProfile({}), null); // 無風格卡也無目標字數 → 視為未蒸餾
  const style = parseSiteStyleProfile({
    styleCard: '實測切入',
    length: { targetMinChars: 1800, targetMaxChars: 1200 }, // max < min 會被修正
    images: { perArticleMin: 2, perArticleMax: 99, charsPerImage: 10 },
  });
  assert.ok(style);
  assert.equal(style.length.targetMaxChars, 1800);
  assert.equal(style.images.perArticleMin, 4);  // 夾到 4–6
  assert.equal(style.images.perArticleMax, 6);
  assert.equal(style.images.charsPerImage, 120); // 夾到下限
  // editorial_profile 帶 style 時保留；淺分析重跑不見 style 欄位 → null
  const profile = parseEditorialProfile({ summary: 's', style: { styleCard: '卡', length: { targetMinChars: 100, targetMaxChars: 200 } } });
  assert.ok(profile.style);
  assert.equal(parseEditorialProfile({ summary: 's' }).style, null);
});

await test('深度蒸餾要求只接受 pending，淺分析不得清掉 style 或要求', () => {
  const request = {
    status: 'pending',
    requestedAt: '2026-12-04T06:00:00.000Z',
    source: 'site_onboarding',
  };
  const merged = mergeStyleDistillRequest({
    summary: '舊摘要',
    style: { styleCard: '卡', length: { targetMinChars: 1600, targetMaxChars: 3000 } },
  }, request);
  assert.equal(merged.summary, '舊摘要');
  assert.equal(merged.style.styleCard, '卡');
  assert.equal(merged.styleDistillRequest.status, 'pending');
  const parsed = parseEditorialProfile(merged);
  assert.equal(parsed.style.styleCard, '卡');
  assert.equal(parsed.styleDistillRequest.source, 'site_onboarding');
  assert.equal(parseEditorialProfile({
    styleDistillRequest: { status: 'done', requestedAt: '2026-12-04T06:00:00.000Z', source: 'manual' },
  }).styleDistillRequest, null);
  const current = parseEditorialProfile(merged);
  const next = editorialProfileAfterShallowAnalysis(current, {
    summary: '新摘要',
    preferences: '',
    sampleTitles: [],
    analyzedAt: '2026-12-04T07:00:00.000Z',
    articlesRead: 2,
    articlesAvailable: true,
    domainSource: 'llm',
    note: null,
  });
  assert.equal(next.summary, '新摘要');
  assert.equal(next.style.styleCard, '卡');
  assert.equal(next.styleDistillRequest.requestedAt, request.requestedAt);
});

await test('Beauty100 與 WordPress 文章列表可解析', async () => {
  const beauty = parseBeauty100ArticleList([
    { title: '  春日底妝  ', excerpt: '<p>輕薄服貼</p>', content: '忽略' },
    { title: '', excerpt: '', content: '' },
  ]);
  assert.equal(beauty.length, 1);
  assert.equal(beauty[0].title, '春日底妝');
  assert.equal(beauty[0].excerpt, '輕薄服貼');

  const wordpress = parseWordPressArticleList([
    { title: { rendered: '秋冬穿搭' }, excerpt: { rendered: '<p>大衣 &amp; 圍巾</p>' }, content: { rendered: '' } },
  ]);
  assert.equal(wordpress[0].title, '秋冬穿搭');
  assert.equal(wordpress[0].excerpt, '大衣 & 圍巾');

  const fetched = await fetchRecentArticleList({
    kind: 'beauty100',
    url: 'https://example.test/articles',
    fetchImpl: async () => new Response(JSON.stringify([{ title: '護膚步驟', excerpt: '晚間' }]), { status: 200 }),
  });
  assert.equal(fetched[0].title, '護膚步驟');
});

console.log(`\n${passed} passed`);
