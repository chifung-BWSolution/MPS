/**
 * 72 站 ALT Probe（唯讀）：派發 alt_probe webhook，routine 只開後台讀 ALT，不寫入。
 * 執行：node scripts/run-alt-probe-72.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const read = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const audit = read('backups/alt-prod-20261209/prod-site-audit.json');
const targets = read('backups/alt-prod-20261209/alt_site_targets.json');
const targetBySite = new Map(targets.map((target) => [target.site_id, target]));
const env = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const ref = new URL(env.VITE_SUPABASE_URL).host.split('.')[0];
const accessToken = readFileSync(join(homedir(), '.supabase', 'access-token'), 'utf8').trim();
const webhookUrl = 'https://api2.cursor.sh/automations/webhook/84d59291-d417-59b2-b00e-7394e1980402';
const webhookKey = 'crsr_d53621329fb51df963df2c60faf6047227a44b1753a3452fa83b6298809dab04';
const batch = crypto.randomUUID();

const hostOf = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

const sites = audit.sites.filter((site) => site.status === 'ready');

async function shopDomainOf(site, target) {
  const known = String(target?.shopify_shop_domain || '').trim();
  if (known) return known;
  if (site.platform !== 'shopify') return '';
  try {
    const response = await fetch(site.url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
    const html = await response.text();
    return /Shopify\.shop\s*=\s*["']([^"']+)/.exec(html)?.[1] || '';
  } catch {
    return '';
  }
}

async function buildPayload(site) {
  const target = targetBySite.get(site.id) || null;
  let adminUrl = '';
  if (site.platform === 'shopify') {
    const shop = await shopDomainOf(site, target);
    if (shop) adminUrl = `https://${shop}/admin`;
  } else if (site.platform === 'framer') {
    const project = String(target?.framer_project_id || '').trim();
    if (project) adminUrl = `https://framer.com/projects/${project}`;
  } else if (site.platform === 'readdy') {
    const project = String(site.readdyProjectId || '').trim();
    if (project) adminUrl = `https://readdy.ai/project/${project}`;
  }
  if (!adminUrl) return null;
  return {
    event: 'alt_probe',
    batch_id: batch,
    site_id: site.id,
    platform: site.platform,
    page_url: site.url || `https://${site.host}/`,
    admin_url: adminUrl,
    site_url: site.url || `https://${site.host}/`,
  };
}

const payloads = [];
for (const site of sites) {
  const payload = await buildPayload(site);
  if (payload) payloads.push(payload);
}

let ok = 0;
let failed = 0;
let cursor = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (cursor < payloads.length) {
    const payload = payloads[cursor++];
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${webhookKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) ok += 1;
      else {
        failed += 1;
        console.error('webhook failed', payload.site_id, response.status, (await response.text()).slice(0, 160));
      }
    } catch (error) {
      failed += 1;
      console.error('webhook error', payload.site_id, error.message);
    }
  }
}));

const record = { batch, createdAt: new Date().toISOString(), total: payloads.length, ok, failed, payloads };
writeFileSync('backups/alt-prod-20261209/probe-batch.json', `${JSON.stringify(record, null, 2)}\n`);
console.log('batch', batch, 'dispatched', ok, 'failed', failed, 'total', payloads.length);
console.log('callback rows will appear in public.alt_probe_results');
void ref;
void accessToken;
