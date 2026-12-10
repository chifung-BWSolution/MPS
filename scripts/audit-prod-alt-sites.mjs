/**
 * Production ALT site audit (read-only, 0 tokens).
 * Reads backups/alt-prod-20261209/{webandsystem_list,alt_site_targets}.json and probes each
 * website profile homepage to detect platform, Shopify shop domain, Readdy project id and
 * Framer site id. Then classifies fill readiness using the real alt_site_targets rows.
 *
 * Run: node scripts/audit-prod-alt-sites.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const sites = read('backups/alt-prod-20261209/webandsystem_list.json').filter((row) => row.profile_type === 'website');
const targets = read('backups/alt-prod-20261209/alt_site_targets.json');

const hostOf = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

const targetByHost = new Map();
for (const target of targets) {
  const host = hostOf(target.canonical_url);
  if (host) targetByHost.set(host, target);
}
const targetBySite = new Map(targets.map((target) => [target.site_id, target]));

async function probe(row) {
  const host = hostOf(row.domain_url);
  const url = host ? `https://${host}/` : '';
  const base = {
    id: row.id,
    name: row.website_name,
    host,
    url,
    ok: false,
    status: 0,
    platform: 'unknown',
    shopDomain: '',
    readdyProjectId: '',
    framerSiteId: '',
    finalHost: '',
    error: '',
    ms: 0,
  };
  if (!url) return { ...base, error: 'no domain' };
  const started = Date.now();
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; MPS-ALT-prod-audit/1.0)' },
    });
    const html = (await response.text()).slice(0, 600_000);
    const shopDomain = /Shopify\.shop\s*=\s*["']([^"']+)/.exec(html)?.[1] || '';
    const readdyProjectId = /project-id=["']([0-9a-f-]{36})["']/i.exec(html)?.[1] || '';
    const framerSiteId = /framerusercontent\.com\/sites\/([A-Za-z0-9]+)/.exec(html)?.[1] || '';
    let platform = 'unknown';
    // Project-id > Shopify.shop > Framer site > Webflow > WordPress. Shopify stores often
    // contain stray WordPress strings; do not let a later heuristic overwrite a stronger signal.
    if (readdyProjectId) platform = 'readdy';
    else if (shopDomain || /cdn\.shopify\.com|shopify-section|Shopify\.theme/.test(html)) platform = 'shopify';
    else if (framerSiteId || /data-framer-|framerusercontent\.com/.test(html)) platform = 'framer';
    else if (/webflow\.(com|io)|data-wf-page|assets\.website-files\.com/.test(html)) platform = 'webflow';
    else if (/\/wp-content\/|\/wp-includes\/|wp-json/.test(html)) platform = 'wordpress';
    return {
      ...base,
      ok: response.ok,
      status: response.status,
      platform,
      shopDomain,
      readdyProjectId,
      framerSiteId,
      finalHost: hostOf(response.url),
      ms: Date.now() - started,
    };
  } catch (error) {
    const cause = error?.cause?.code ? ` (${error.cause.code})` : '';
    return { ...base, error: `${error.message}${cause}`, ms: Date.now() - started };
  }
}

const results = [];
let cursor = 0;
await Promise.all(Array.from({ length: 5 }, async () => {
  while (cursor < sites.length) {
    const index = cursor++;
    results[index] = await probe(sites[index]);
  }
}));

const classified = results.map((result) => {
  const target = targetBySite.get(result.id) || targetByHost.get(result.host) || null;
  const targetProject = target?.framer_project_id || '';
  const targetShop = target?.shopify_shop_domain || '';
  const shopDomain = result.shopDomain || targetShop;
  const platform = result.platform;
  let status = 'unknown';
  let blocker = '';
  if (!result.ok) {
    status = 'blocked';
    blocker = result.status ? `HTTP ${result.status}` : result.error;
  } else if (platform === 'shopify') {
    if (shopDomain) status = 'ready';
    else {
      status = 'fallback';
      blocker = 'Shopify shop domain not found';
    }
  } else if (platform === 'framer') {
    if (targetProject) status = 'ready';
    else {
      status = 'fallback';
      blocker = 'No Framer project id in alt_site_targets';
    }
  } else if (platform === 'readdy') {
    if (result.readdyProjectId) status = 'fallback';
    else status = 'fallback';
    blocker = 'Readdy project id found; editor URL not wired';
  } else {
    status = 'no_cms';
    blocker = 'No CMS ALT field detected';
  }
  return { ...result, targetSiteId: target?.site_id || null, targetPlatform: target?.platform || null, targetProject, shopDomain, status, blocker };
});

const counts = classified.reduce((acc, row) => {
  acc[row.status] = (acc[row.status] || 0) + 1;
  return acc;
}, {});
const platforms = classified.reduce((acc, row) => {
  acc[row.platform] = (acc[row.platform] || 0) + 1;
  return acc;
}, {});

writeFileSync('backups/alt-prod-20261209/prod-site-audit.json', `${JSON.stringify({ generatedAt: new Date().toISOString(), counts, platforms, sites: classified }, null, 2)}\n`);
console.log(`production website profiles: ${classified.length}`);
console.log('platforms', platforms);
console.log('status', counts);
for (const row of classified.filter((item) => item.status !== 'ready')) {
  console.log(`${row.status.padEnd(9)} ${row.id.padEnd(20)} ${row.platform.padEnd(8)} ${row.host.padEnd(32)} ${row.blocker}`);
}
