#!/usr/bin/env node
/**
 * 領域、文案截斷、配圖狀態、最近文章解析。不連網、不寫資料庫。
 * 用法：node scripts/content-domain-selftest.mjs
 */

import assert from 'node:assert/strict';
import {
  CONTENT_DOMAINS,
  fetchRecentArticleList,
  inferDomainsFromText,
  intersectDomains,
  mediaHasFailure,
  normalizeContentDomains,
  parseBeauty100ArticleList,
  parseMediaManifest,
  parseWordPressArticleList,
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
