/**
 * 社媒文案改寫、主站連結與素材清理的純函式檢查。
 * 用法：node scripts/run-social-copy-test.ts
 */
import assert from 'node:assert/strict';
import {
  applyMainSiteLinks,
  sameHeadline,
  stripHttpUrls,
} from '../src/lib/contentSocialGenerate.ts';
import {
  appendPromotionLinkToCopy,
  ensurePromotionLinkInMarkdown,
  promotionPromptLines,
} from '../src/lib/contentSocialPromotion.ts';
import {
  detachAssetFromManifest,
  detachAssetFromMarkdown,
  isPurgeableSocialAsset,
  publishedArticleReferencesAsset,
  SOCIAL_ASSET_TTL_MS,
} from '../src/lib/contentSocialAssets.ts';
import { emptyMediaManifest } from '../src/lib/contentDomains.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-04T00:00:00.000Z');
const original = '愛馬仕纏香水、彩妝後也要推保養品？ 財務長直指「這個」時間點';

assert.equal(sameHeadline(original, original), true);
assert.equal(sameHeadline(original, `${original} 自由財經`), true);
assert.equal(sameHeadline(original, '彩妝完成後，保養品要不要立刻接上'), false);
assert.equal(stripHttpUrls('看這篇 https://news.google.com/rss/articles/abc 就好'), '看這篇 就好');

const linked = applyMainSiteLinks(
  '重點在於保養順序。\n來源：https://news.google.com/rss/articles/abc',
  [
    'https://beauty100.example/articles/hermes/',
    'https://beauty100.example/articles/hermes',
    'notaurl',
  ],
);
assert.equal(linked.includes('news.google.com'), false);
assert.equal(linked.includes('https://beauty100.example/articles/hermes/'), true);
assert.equal(linked.split('https://beauty100.example/articles/hermes').length - 1, 1);
assert.equal(applyMainSiteLinks('還沒有主站連結 https://news.google.com/x', []), '還沒有主站連結');

// 推廣連結不能被清掉；原文沒有時要補上
const promoted = applyMainSiteLinks(
  '重點在於保養順序。\n推廣：https://promo.example/landing\n來源：https://news.google.com/x',
  ['https://beauty100.example/articles/hermes'],
  ['https://promo.example/landing'],
);
assert.equal(promoted.includes('promo.example/landing'), true);
assert.equal(promoted.includes('news.google.com'), false);
assert.equal(promoted.includes('beauty100.example/articles/hermes'), true);
assert.equal(promoted.split('promo.example/landing').length - 1, 1);
assert.equal(
  applyMainSiteLinks('沒有連結', [], ['https://promo.example/landing']).includes('promo.example/landing'),
  true,
);

const promotionContext = {
  url: 'https://promo.example/landing',
  plan: {
    summary: '敏感肌保養',
    offer: '舒緩精華',
    audience: '敏感肌',
    anchor_text: '敏感肌舒緩精華',
    angle: '季節轉換',
    key_points: ['無酒精'],
    suggested_placement: 'cta' as const,
    avoid: ['保證根治'],
  },
};
const articleWithLink = ensurePromotionLinkInMarkdown('## 一\n\n第一段\n\n## 二\n\n第二段', promotionContext);
assert.equal(articleWithLink.includes('https://promo.example/landing'), true);
assert.equal(articleWithLink.includes('敏感肌舒緩精華'), true);
assert.equal(ensurePromotionLinkInMarkdown(articleWithLink, promotionContext), articleWithLink);

const copyWithLink = appendPromotionLinkToCopy('保養重點', promotionContext);
assert.equal(copyWithLink.includes('https://promo.example/landing'), true);
assert.equal(appendPromotionLinkToCopy(copyWithLink, promotionContext), copyWithLink);
assert.equal(promotionPromptLines(promotionContext).some((line) => line.includes('https://promo.example/landing')), true);

const young = new Date(now - 10 * DAY).toISOString();
const old = new Date(now - SOCIAL_ASSET_TTL_MS - DAY).toISOString();
assert.equal(isPurgeableSocialAsset({
  storagePath: 'social/post/cover.jpg',
  source: 'ai_generated',
  createdAt: old,
  now,
  referencedByPublishedArticle: false,
}), true);
assert.equal(isPurgeableSocialAsset({
  storagePath: 'social/post/cover.jpg',
  source: 'ai_generated',
  createdAt: young,
  now,
  referencedByPublishedArticle: false,
}), false);
assert.equal(isPurgeableSocialAsset({
  storagePath: 'social/post/cover.jpg',
  source: 'ai_generated',
  createdAt: old,
  now,
  referencedByPublishedArticle: true,
}), false);
assert.equal(isPurgeableSocialAsset({
  storagePath: 'sites/ws/covers/a.svg',
  source: 'vector',
  createdAt: old,
  now,
  referencedByPublishedArticle: false,
}), false);
assert.equal(isPurgeableSocialAsset({
  storagePath: 'social/post/upload.png',
  source: 'upload',
  createdAt: old,
  now,
  referencedByPublishedArticle: false,
}), false);

assert.equal(publishedArticleReferencesAsset({
  status: 'published',
  coverAssetId: 'asset-1',
  imageAssetIds: [],
  assetId: 'asset-1',
}), true);
assert.equal(publishedArticleReferencesAsset({
  status: 'pending_review',
  coverAssetId: 'asset-1',
  imageAssetIds: ['asset-1'],
  assetId: 'asset-1',
}), false);

const markdown = '前文\n\n![封面](mps-asset:cover:11111111-1111-1111-1111-111111111111)\n\n後文';
assert.equal(
  detachAssetFromMarkdown(markdown, '11111111-1111-1111-1111-111111111111').includes('mps-asset'),
  false,
);
const manifest = emptyMediaManifest();
manifest.slots[0] = { ...manifest.slots[0], status: 'ok', asset_id: 'asset-1' };
const cleared = detachAssetFromManifest(manifest, 'asset-1');
assert.equal(cleared.slots[0].asset_id, null);
assert.equal(cleared.slots[0].status, 'empty');

console.log('social copy checks passed');
