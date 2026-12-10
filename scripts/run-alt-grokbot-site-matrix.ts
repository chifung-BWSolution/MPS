/**
 * ALT 助手 × GrokBot 自動填入：76 站點「可填入性」矩陣測試（不呼叫 AI、不寫入任何站點）。
 *
 * 目的：用站點主檔 + 2026-12-07 平台盤點的真實平台，逐站模擬一次 ALT run，
 * 驗證 GrokBot 路由、編輯器 URL 與阻斷原因。預設 0 Token、0 credit。
 *
 * 執行：
 *   node scripts/run-alt-grokbot-site-matrix.ts
 *   node scripts/run-alt-grokbot-site-matrix.ts --probe   # 另外即時抓 8 個代表站首頁（仍是 0 Token）
 */

import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  inferAltFillPlatform,
  resolveAltFillTarget,
  resolveGrokbotEditorUrl,
  resolveGrokbotFillRoute,
} from '../src/lib/altFillTargets.ts';
import { detectPlatformFromHtml } from '../src/lib/altDiagnostics.ts';

const ROOT = resolve(import.meta.dirname, '..');
const AUDIT = resolve(ROOT, 'docs/ALT-Pilot-站點平台盤點-2026-12-07.md');
const PROBE = process.argv.includes('--probe');

type Class = 'ready' | 'fallback' | 'no_cms' | 'blocked' | 'broken_metadata';

interface SiteCase {
  id: string;
  name: string;
  masterPlatform: string;
  measured: string;
  finalUrl: string;
  publicUrl: string;
  notes: string;
  platform: 'shopify' | 'framer' | 'readdy' | 'unknown';
  shopDomain: string;
  framerProjectId: string;
  framerSiteId: string;
  liveOk: boolean;
  livePlatform: string;
}

interface Row extends SiteCase {
  platformInferred: string;
  editorUrl: string;
  editorKind: string;
  exact: boolean;
  routeCloud: boolean;
  routeNoCloud: boolean;
  routeReason: string;
  classification: Class;
  blocker: string;
}

function loadPublicUrls(): Map<string, string> {
  const map = new Map<string, string>();
  const source = readFileSync(resolve(ROOT, 'src/data/websiteData.ts'), 'utf8');
  const blocks = source.split(/\r?\n\s*\{\r?\n/);
  for (const block of blocks) {
    const id = /\bid:\s*'(ws\d+)'/.exec(block)?.[1];
    const domain = /\bdomainUrl:\s*'([^']+)'/.exec(block)?.[1];
    if (id && domain) map.set(id, domain);
  }
  return map;
}

const OVERRIDES: Record<string, Partial<Pick<SiteCase, 'platform' | 'shopDomain' | 'framerProjectId'>>> = {
  // 2026-12-09 實測：公開 HTML 的 Shopify.shop 可直接抽到店域名。
  ws7: { shopDomain: 'office-works-360.myshopify.com' },
  // 2026-12-09 實測已恢復：Shopify storefront 可直接讀到店域名。
  ws24: { platform: 'shopify', shopDomain: 'brandingworks-clinic-com.myshopify.com' },
  // 2026-12-09 實測已恢復為 Framer，但公開 HTML 只有 site id，沒有 project id。
  ws21: { platform: 'framer' },
};

function loadLiveProbe(): Map<string, { ok: boolean; platform: string }> {
  const map = new Map<string, { ok: boolean; platform: string }>();
  try {
    const rows = JSON.parse(
      readFileSync(resolve(ROOT, 'backups/alt-grokbot-live-probe-all.json'), 'utf8'),
    ) as Array<{ id: string; ok: boolean; platform: string }>;
    for (const row of rows) map.set(row.id, { ok: row.ok, platform: row.platform });
  } catch {
    // 未有實測檔時只用 2026-12-07 盤點
  }
  return map;
}

function parseAudit(): SiteCase[] {
  const lines = readFileSync(AUDIT, 'utf8').split(/\r?\n/);
  const publicUrls = loadPublicUrls();
  const live = loadLiveProbe();
  const sites: SiteCase[] = [];
  for (const line of lines) {
    if (!/^\|\s*ws\d+\s*\|/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const [id, name, masterPlatform, measured, finalUrl, notes = ''] = cells;
    let platform: SiteCase['platform'] = 'unknown';
    let shopDomain = '';
    let framerProjectId = '';
    let framerSiteId = '';

    if (/^Shopify/i.test(measured)) {
      platform = 'shopify';
      const shop = /commerce:\s*([a-z0-9.-]+\.myshopify\.com)/i.exec(finalUrl);
      shopDomain = shop?.[1] || '';
    } else if (/^Framer/i.test(measured)) {
      platform = 'framer';
      // 盤點文件寫的 `framer: <id>` 與公開 HTML 的 framerusercontent.com/sites/<id> 完全一致，
      // 那是 site id，不是 Framer project id；不可拿來組 /projects/<id> 編輯器連結。
      framerSiteId = /framer:\s*([A-Za-z0-9]{6,64})/i.exec(finalUrl)?.[1] || '';
    } else if (/^Readdy/i.test(measured)) {
      platform = 'readdy';
    }

    const override = OVERRIDES[id] || {};
    platform = override.platform || platform;
    shopDomain = override.shopDomain || shopDomain;
    framerProjectId = override.framerProjectId || framerProjectId;

    const probe = live.get(id);
    sites.push({
      id,
      name,
      masterPlatform,
      measured,
      finalUrl,
      publicUrl: publicUrls.get(id) || (platform === 'shopify' && shopDomain ? `https://${shopDomain}/` : ''),
      notes,
      platform,
      shopDomain,
      framerProjectId,
      framerSiteId,
      liveOk: probe?.ok ?? false,
      livePlatform: probe?.platform ?? 'unknown',
    });
  }
  return sites;
}

function statusBlocker(site: SiteCase): string {
  if (/已關閉/.test(site.measured)) return 'Shopify store 已關閉（404 store unavailable）';
  if (/劫持/.test(site.measured)) return '域名被劫持轉到不相關網站';
  if (/不可達/.test(site.measured) && !site.liveOk) return '站點不可達（DNS／TLS／timeout）';
  return '';
}

function classify(site: SiteCase, editorUrl: string, editorKind: string): { classification: Class; blocker: string } {
  const blocked = statusBlocker(site);
  if (blocked) return { classification: 'blocked', blocker: blocked };

  const isEditor =
    /\/admin(?:\/|$)/.test(editorUrl) ||
    /framer\.com\/projects/.test(editorUrl) ||
    /\/wp-admin\//.test(editorUrl) ||
    /webflow\.com\/dashboard/.test(editorUrl) ||
    /readdy\.ai/.test(editorUrl);

  if (isEditor) {
    if (site.platform === 'shopify' && !site.shopDomain) {
      return { classification: 'fallback', blocker: 'Shopify 店域名未確認，只開 /admin 首頁（需人手搜圖）' };
    }
    if (site.platform === 'framer') {
      return {
        classification: 'fallback',
        blocker: `Framer 只有 site id（${site.framerSiteId || '未知'}），不是 project id；需在 alt_site_targets 設定真實 project id 才能 deep link`,
      };
    }
    if (site.platform === 'readdy') {
      return { classification: 'fallback', blocker: '只開 readdy.ai 首頁；需人手／GrokBot 選到對應專案' };
    }
    return { classification: 'ready', blocker: '' };
  }

  if (editorKind === 'public_page') {
    return { classification: 'no_cms', blocker: '沒有可寫 ALT 的 CMS 編輯器（靜態／SPA／自建站），GrokBot 只能開公開頁' };
  }
  return { classification: 'broken_metadata', blocker: '解析不到編輯器 URL' };
}

function simulate(site: SiteCase): Row {
  const pageUrl = site.publicUrl || site.finalUrl;
  const run = {
    id: `run-${site.id}`,
    site_id: site.id,
    site_target_id: `target-${site.id}`,
    page_url: pageUrl,
    page_host: (() => {
      try {
        return new URL(pageUrl).hostname;
      } catch {
        return '';
      }
    })(),
    platform: site.platform,
    platform_meta:
      site.platform === 'shopify' && site.shopDomain
        ? { shopify_shop_domain: site.shopDomain, framer_site_id: '', canonical_url: pageUrl, evidence: ['matrix-fixture'] }
        : site.platform === 'framer' && site.framerProjectId
          ? { shopify_shop_domain: '', framer_site_id: site.framerProjectId, canonical_url: pageUrl, evidence: ['matrix-fixture'] }
          : null,
  };
  const siteTarget = {
    id: `target-${site.id}`,
    site_id: site.id,
    canonical_url: pageUrl,
    platform: site.platform,
    allowed_hosts: run.page_host ? [run.page_host] : [],
    shopify_shop_domain: site.shopDomain || null,
    framer_project_id: site.framerProjectId || null,
    framer_project_url: null,
    sync_enabled: true,
    notes: null,
  };

  const platformInferred = inferAltFillPlatform({
    siteTarget,
    runMeta: run.platform_meta,
    runPlatform: site.platform,
  });
  const base = {
    platform: platformInferred,
    pageUrl,
    siteTarget,
    runMeta: run.platform_meta,
    suggestion: null,
    syncItem: null,
  };
  const target = resolveAltFillTarget(base);
  const editorUrl = resolveGrokbotEditorUrl({ ...base, manualPublishUrl: null });
  const route = resolveGrokbotFillRoute({
    platform: platformInferred,
    framerProjectConfigured: Boolean(site.framerProjectId),
    framerConnected: false,
    shopifyShopConfigured: Boolean(site.shopDomain),
    shopifyCredentialConnected: false,
    workerOnline: false,
  });
  const routeNoCloud = route.route; // 目前決策函式與雲端開關無關
  const { classification, blocker } = classify(site, editorUrl, target.kind);

  return {
    ...site,
    platformInferred,
    editorUrl,
    editorKind: target.kind,
    exact: target.exact,
    routeCloud: route.route === 'grok_bot_cloud',
    routeNoCloud: routeNoCloud === 'grok_bot_cloud',
    routeReason: route.reason,
    classification,
    blocker,
  };
}

async function probe(url: string): Promise<{ ok: boolean; status: number; platform: string; evidence: string[]; error: string; ms: number }> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; MPS-ALT-matrix/1.0)' },
    });
    const html = (await response.text()).slice(0, 500_000);
    const detected = detectPlatformFromHtml(html, url);
    return { ok: response.ok, status: response.status, platform: detected.platform, evidence: detected.evidence, error: '', ms: Date.now() - started };
  } catch (error) {
    return { ok: false, status: 0, platform: 'unknown', evidence: [], error: error instanceof Error ? error.message : String(error), ms: Date.now() - started };
  }
}

const sites = parseAudit();
const rows = sites.map(simulate);

const counts = {
  total: rows.length,
  ready: rows.filter((row) => row.classification === 'ready').length,
  fallback: rows.filter((row) => row.classification === 'fallback').length,
  no_cms: rows.filter((row) => row.classification === 'no_cms').length,
  blocked: rows.filter((row) => row.classification === 'blocked').length,
  broken_metadata: rows.filter((row) => row.classification === 'broken_metadata').length,
  cloudRoute: rows.filter((row) => row.routeCloud).length,
};

const platformCounts = rows.reduce<Record<string, number>>((acc, row) => {
  acc[row.platform] = (acc[row.platform] || 0) + 1;
  return acc;
}, {});

const probeIds = ['ws2', 'ws31', 'ws15', 'ws74', 'ws68', 'ws9', 'ws47', 'ws21'];
const probes = PROBE
  ? await Promise.all(
      probeIds.map(async (id) => {
        const row = rows.find((site) => site.id === id);
        const result = row ? await probe(row.finalUrl) : null;
        return { id, url: row?.finalUrl || '', ...(result || {}) };
      }),
    )
  : [];

const report = { generatedAt: new Date().toISOString(), counts, platformCounts, probe: probes, rows };

mkdirSync(resolve(ROOT, 'backups'), { recursive: true });
writeFileSync(resolve(ROOT, 'backups/alt-grokbot-site-matrix.json'), `${JSON.stringify(report, null, 2)}\n`);

const pad = (value: string, width: number) => value + ' '.repeat(Math.max(0, width - [...value].length));
console.log('ALT × GrokBot 76 站可填入性矩陣（0 Token / 0 credit）');
console.log(`站點總數 ${counts.total}｜ready ${counts.ready}｜fallback ${counts.fallback}｜no_cms ${counts.no_cms}｜blocked ${counts.blocked}｜broken ${counts.broken_metadata}`);
console.log(`平台分佈 ${Object.entries(platformCounts).map(([key, value]) => `${key}:${value}`).join(' ')}｜雲端路由 ${counts.cloudRoute}/${counts.total}`);
console.log('');
for (const row of rows) {
  const flag = row.classification === 'ready' ? 'OK ' : row.classification === 'fallback' ? 'FB ' : row.classification === 'blocked' ? 'XX ' : row.classification === 'no_cms' ? 'NC ' : '?? ';
  console.log(`${flag}${pad(row.id, 5)} ${pad(row.platform, 8)} ${pad(row.classification, 15)} ${row.editorUrl.slice(0, 96)}${row.blocker ? `  ← ${row.blocker}` : ''}`);
}

if (PROBE) {
  console.log('\n即時首頁探測（read-only，0 Token）：');
  for (const item of probes) {
    console.log(
      `${item.id} ${item.ok ? 'HTTP ' + item.status : 'FAIL'} ${item.platform || 'unknown'} ${item.ms}ms ${item.evidence?.join(',') || ''} ${item.error || ''}`,
    );
  }
}
