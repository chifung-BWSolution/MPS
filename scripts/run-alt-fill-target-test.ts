import assert from 'node:assert/strict';
import {
  emptyAltPlatformMeta,
  extractPlatformMeta,
  normalizeAltPlatformMeta,
  normalizeFramerProjectId,
  normalizeShopifyShopDomain,
} from '../src/lib/altPlatformMeta.ts';
import {
  buildAltCopyText,
  buildAltHandoffTsv,
  framerEditorNodeUrl,
  inferAltFillPlatform,
  resolveAltFillTarget,
  resolveGrokbotEditorUrl,
  siteTargetForRun,
  type AltFillHandoffItem,
} from '../src/lib/altFillTargets.ts';
import type {
  AltRunRow,
  AltSiteTargetRow,
  AltSuggestionRow,
  AltSyncItemRow,
} from '../src/lib/altTypes.ts';

function suggestion(patch: Partial<AltSuggestionRow> = {}): AltSuggestionRow {
  return {
    id: 's1',
    run_id: 'r1',
    image_url: 'https://cdn.shopify.com/s/files/1/a.jpg',
    image_host: 'cdn.shopify.com',
    filename: 'a.jpg',
    decorative: false,
    final_alt: null,
    suggested_alt: '香港辦公室設計示範案例',
    external_object_id: '',
    mapping_method: '',
    ...patch,
  } as AltSuggestionRow;
}

function shopifyTarget(patch: Partial<AltSiteTargetRow> = {}): AltSiteTargetRow {
  return {
    id: 't1',
    site_id: 'ws1',
    canonical_url: 'https://www.bwteam.com/',
    allowed_hosts: ['bwteam.com'],
    platform: 'shopify',
    framer_project_id: '',
    framer_project_url: '',
    shopify_shop_domain: 'bwteam.myshopify.com',
    sync_enabled: false,
    framer_publish_enabled: false,
    notes: '',
    created_at: '',
    updated_at: '',
    ...patch,
  };
}

function framerTarget(patch: Partial<AltSiteTargetRow> = {}): AltSiteTargetRow {
  return shopifyTarget({
    platform: 'framer',
    shopify_shop_domain: '',
    framer_project_id: '5CQGO9JikGSjOCRugZFa5m',
    ...patch,
  });
}

// ---------------------------------------------------------------------------
// 平台中繼資料
// ---------------------------------------------------------------------------

{
  const meta = extractPlatformMeta(
    '<html><head><link rel="canonical" href="https://www.bwteam.com/"></head>' +
      '<body><script>Shopify.shop = "bwteam.myshopify.com";</script></body></html>',
    'https://www.bwteam.com/',
  );
  assert.equal(meta.shopify_shop_domain, 'bwteam.myshopify.com');
  assert.equal(meta.framer_site_id, '');
  assert.equal(meta.canonical_url, 'https://www.bwteam.com/');
  assert.ok(meta.evidence.includes('Shopify.shop'));
}

{
  const meta = extractPlatformMeta(
    '<meta name="framer-search-index" content="https://framerusercontent.com/sites/5CQGO9JikGSjOCRugZFa5m/searchIndex.json">',
    'https://artdimensions.asia/',
  );
  assert.equal(meta.framer_site_id, '5CQGO9JikGSjOCRugZFa5m');
  assert.equal(meta.shopify_shop_domain, '');
}

{
  const meta = extractPlatformMeta('<html><head><title>No platform</title></head></html>', 'https://example.com/');
  assert.deepEqual(meta, {
    shopify_shop_domain: '',
    framer_site_id: '',
    canonical_url: 'https://example.com/',
    evidence: ['canonical URL'],
  });
}

{
  assert.equal(normalizeShopifyShopDomain('https://bwteam.myshopify.com/admin'), 'bwteam.myshopify.com');
  assert.equal(normalizeShopifyShopDomain('bwteam.myshopify.com'), 'bwteam.myshopify.com');
  assert.equal(normalizeShopifyShopDomain('javascript:alert(1)'), '');
  assert.equal(normalizeFramerProjectId('https://framer.com/projects/Demo--5CQGO9JikGSjOCRugZFa5m-1BR5X'), '5CQGO9JikGSjOCRugZFa5m');
  assert.equal(normalizeFramerProjectId('5CQGO9JikGSjOCRugZFa5m'), '5CQGO9JikGSjOCRugZFa5m');
  assert.equal(normalizeFramerProjectId('not a project'), '');
  assert.deepEqual(normalizeAltPlatformMeta(null), emptyAltPlatformMeta());
  assert.deepEqual(
    normalizeAltPlatformMeta({
      shopify_shop_domain: 'javascript:alert(1)',
      framer_site_id: 'x',
      canonical_url: 'data:text/html,hi',
      evidence: ['ok', 1, 'x'.repeat(200)],
    }),
    { shopify_shop_domain: '', framer_site_id: '', canonical_url: '', evidence: ['ok'] },
  );
}

// ---------------------------------------------------------------------------
// 跳轉目標
// ---------------------------------------------------------------------------

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'https://www.bwteam.com/blog/office-design',
    siteTarget: shopifyTarget(),
    runMeta: null,
    suggestion: suggestion({ external_object_id: '123456789', mapping_method: 'shopify_article_body' }),
  });
  assert.equal(result.kind, 'shopify_admin');
  assert.equal(result.url, 'https://bwteam.myshopify.com/admin/articles/123456789');
  assert.equal(result.exact, true);
}

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'https://www.bwteam.com/pages/about',
    siteTarget: shopifyTarget(),
    runMeta: null,
    suggestion: suggestion({ external_object_id: 'gid://shopify/Page/987654321', mapping_method: 'shopify_page_body' }),
  });
  assert.equal(result.url, 'https://bwteam.myshopify.com/admin/pages/987654321');
  assert.equal(result.exact, true);
}

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'https://www.bwteam.com/',
    siteTarget: shopifyTarget(),
    runMeta: null,
    suggestion: suggestion({ external_object_id: 'file-gid', mapping_method: 'shopify_file' }),
  });
  assert.equal(result.url, 'https://bwteam.myshopify.com/admin/settings/files');
  assert.equal(result.exact, false);
}

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'https://www.bwteam.com/',
    siteTarget: shopifyTarget({ shopify_shop_domain: '' }),
    runMeta: null,
    suggestion: suggestion(),
  });
  assert.equal(result.kind, 'public_page');
  assert.equal(result.url, 'https://www.bwteam.com/');
  assert.match(result.reason, /shop domain/);
}

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'https://www.bwteam.com/',
    siteTarget: null,
    runMeta: { ...emptyAltPlatformMeta(), shopify_shop_domain: 'bwteam.myshopify.com' },
    suggestion: suggestion(),
  });
  assert.equal(result.url, 'https://bwteam.myshopify.com/admin');
  assert.equal(result.exact, false);
}

{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget({ framer_project_url: 'https://framer.com/projects/Demo--5CQGO9JikGSjOCRugZFa5m' }),
    runMeta: null,
    syncItem: {
      external_object_type: 'FramerNode',
      external_object_id: 'node-1',
      mapping_method: 'framer_node_background_image',
    } as AltSyncItemRow,
  });
  assert.equal(result.kind, 'framer_editor');
  assert.equal(result.url, 'https://framer.com/projects/Demo--5CQGO9JikGSjOCRugZFa5m?node=node-1');
  assert.equal(result.exact, true);
}

{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget(),
    runMeta: null,
    suggestion: suggestion(),
  });
  assert.equal(result.url, 'https://framer.com/projects/5CQGO9JikGSjOCRugZFa5m');
  assert.equal(result.exact, false);
}

// image asset id 不是 node id，不可拿去當 ?node=。
{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget(),
    runMeta: null,
    syncItem: {
      external_object_type: 'FramerImageAsset',
      external_object_id: 'asset-1',
      mapping_method: 'framer_image_asset',
    } as AltSyncItemRow,
  });
  assert.equal(result.url, 'https://framer.com/projects/5CQGO9JikGSjOCRugZFa5m');
  assert.equal(result.exact, false);
}

{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget({ framer_project_id: '', framer_project_url: '' }),
    runMeta: null,
  });
  assert.equal(result.kind, 'public_page');
  assert.equal(result.url, 'https://artdimensions.asia/');
}

// 非 framer.com 的 project URL 不可直接當導航目標；退回 project id。
{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget({ framer_project_url: 'https://evil.example/projects/x' }),
    runMeta: null,
  });
  assert.equal(result.url, 'https://framer.com/projects/5CQGO9JikGSjOCRugZFa5m');
}

{
  const result = resolveAltFillTarget({
    platform: 'readdy',
    pageUrl: 'https://cafebbc.com/',
    siteTarget: null,
    runMeta: null,
  });
  assert.equal(result.kind, 'public_page');
  assert.equal(result.url, 'https://cafebbc.com/');
}

{
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'wordpress', pageUrl: 'https://www.bwdesign.com.hk/blog/a', siteTarget: null, runMeta: null }),
    'https://www.bwdesign.com.hk/wp-admin/upload.php?mode=list',
  );
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'webflow', pageUrl: 'https://cafebbc.com/about', siteTarget: null, runMeta: null }),
    'https://webflow.com/dashboard',
  );
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'readdy', pageUrl: 'https://cafebbc.com/', siteTarget: null, runMeta: null }),
    'https://readdy.ai/',
  );
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'framer', pageUrl: 'https://artdimensions.asia/', siteTarget: null, runMeta: null }),
    'https://framer.com/projects',
  );
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'shopify', pageUrl: 'https://www.bwteam.com/', siteTarget: null, runMeta: null }),
    'https://www.bwteam.com/admin',
  );
  assert.equal(
    resolveGrokbotEditorUrl({
      platform: 'beauty100',
      pageUrl: 'https://beauty100.example/',
      siteTarget: null,
      runMeta: null,
      manualPublishUrl: 'https://editor.example/admin',
    }),
    'https://editor.example/admin',
  );
  assert.equal(
    resolveGrokbotEditorUrl({
      platform: 'next_custom',
      pageUrl: 'https://studio.example/work',
      siteTarget: { notes: 'https://studio.example/cms' } as AltSiteTargetRow,
      runMeta: null,
    }),
    'https://studio.example/cms',
  );
  assert.equal(
    resolveGrokbotEditorUrl({ platform: 'manual', pageUrl: 'https://studio.example/work', siteTarget: null, runMeta: null }),
    'https://studio.example/work',
  );
}

{
  const result = resolveAltFillTarget({
    platform: 'shopify',
    pageUrl: 'javascript:alert(1)',
    siteTarget: shopifyTarget({ shopify_shop_domain: '' }),
    runMeta: null,
  });
  assert.equal(result.kind, 'unsupported');
  assert.equal(result.url, '');
}

// 不能讓 Framer 專案的既有 query 被 ?node= 蓋掉。
{
  const result = resolveAltFillTarget({
    platform: 'framer',
    pageUrl: 'https://artdimensions.asia/',
    siteTarget: framerTarget({ framer_project_url: 'https://framer.com/projects/Demo--5CQGO9JikGSjOCRugZFa5m?foo=bar' }),
    runMeta: null,
    syncItem: {
      external_object_type: 'FramerNode',
      external_object_id: 'node-1',
    } as AltSyncItemRow,
  });
  const url = new URL(result.url);
  assert.equal(url.searchParams.get('foo'), 'bar');
  assert.equal(url.searchParams.get('node'), 'node-1');
}

// ---------------------------------------------------------------------------
// 平台推斷
// ---------------------------------------------------------------------------

{
  assert.equal(
    inferAltFillPlatform({ siteTarget: framerTarget(), runMeta: null, runPlatform: 'shopify' }),
    'framer',
  );
  assert.equal(
    inferAltFillPlatform({
      siteTarget: null,
      runMeta: { ...emptyAltPlatformMeta(), shopify_shop_domain: 'bwteam.myshopify.com' },
      runPlatform: 'framer',
    }),
    'shopify',
  );
  assert.equal(
    inferAltFillPlatform({
      siteTarget: null,
      runMeta: { ...emptyAltPlatformMeta(), framer_site_id: '5CQGO9JikGSjOCRugZFa5m' },
      runPlatform: 'shopify',
    }),
    'framer',
  );
  assert.equal(
    inferAltFillPlatform({
      siteTarget: null,
      runMeta: {
        ...emptyAltPlatformMeta(),
        shopify_shop_domain: 'bwteam.myshopify.com',
        framer_site_id: '5CQGO9JikGSjOCRugZFa5m',
      },
      runPlatform: 'framer',
    }),
    'framer',
  );
  assert.equal(
    inferAltFillPlatform({
      siteTarget: null,
      runMeta: {
        ...emptyAltPlatformMeta(),
        shopify_shop_domain: 'bwteam.myshopify.com',
        framer_site_id: '5CQGO9JikGSjOCRugZFa5m',
      },
      runPlatform: 'shopify',
    }),
    'shopify',
  );
  assert.equal(
    inferAltFillPlatform({ siteTarget: null, runMeta: null, runPlatform: 'unknown' }),
    'unknown',
  );
}

// ---------------------------------------------------------------------------
// 站點 target 與 run 的對應
// ---------------------------------------------------------------------------

{
  const target = shopifyTarget();
  const sameSite = { id: 'r1', site_id: 'ws1', page_host: 'www.bwteam.com', page_url: 'https://www.bwteam.com/' } as AltRunRow;
  const otherSite = { id: 'r2', site_id: 'ws2', page_host: 'hkofficedesign.com', page_url: 'https://hkofficedesign.com/' } as AltRunRow;
  assert.equal(siteTargetForRun(target, sameSite)?.id, 't1');
  assert.equal(siteTargetForRun(target, otherSite), null);
  assert.equal(siteTargetForRun(null, sameSite), null);
}

// ---------------------------------------------------------------------------
// Framer node deep link
// ---------------------------------------------------------------------------

assert.equal(
  framerEditorNodeUrl('https://framer.com/projects/LuB8HFpDxNe4kJyi6wPh', 'node-1'),
  'https://framer.com/projects/LuB8HFpDxNe4kJyi6wPh?node=node-1',
);
assert.equal(
  framerEditorNodeUrl('LuB8HFpDxNe4kJyi6wPh', 'node-1'),
  'https://framer.com/projects/LuB8HFpDxNe4kJyi6wPh?node=node-1',
);
assert.equal(framerEditorNodeUrl('https://evil.example/projects/x', 'node-1'), '');
assert.equal(framerEditorNodeUrl('https://framer.com/projects/LuB8HFpDxNe4kJyi6wPh', ''), '');

// ---------------------------------------------------------------------------
// 剪貼簿文字
// ---------------------------------------------------------------------------

assert.equal(buildAltCopyText('  香港辦公室設計  ', false), '香港辦公室設計');
assert.equal(buildAltCopyText('裝飾圖不應被貼上', true), '');
assert.equal(buildAltCopyText(null, false), '');

{
  const items: AltFillHandoffItem[] = [
    {
      id: '1',
      filename: 'a\tb.jpg',
      alt: 'ALT\n一',
      target: {
        kind: 'public_page',
        platform: 'shopify',
        url: 'https://example.com/',
        label: '公開頁面',
        exact: false,
        reason: '',
      },
    },
  ];
  assert.equal(buildAltHandoffTsv(items), 'a b.jpg\tALT 一');
}

console.log('alt fill target tests passed');
