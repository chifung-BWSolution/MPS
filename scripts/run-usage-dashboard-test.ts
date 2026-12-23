import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildUsageDashboard,
  convertUsd,
  estimateAddonCost,
  parseFocusCharges,
  resolveUsageRange,
  sumApiCounts,
  USD_TO_HKD,
} from '../src/lib/usageDashboard.ts';
import {
  buildHostingWarehouseSnapshot,
  buildUsageDashboardFromWarehouse,
  isHostingSyncStale,
  resolveHostingSyncRange,
  sumLinkedHostingCost,
} from '../src/lib/hostingUsageWarehouse.ts';
import { matchHostingProjectsToWebsites } from '../src/lib/hostingProjectLinks.ts';

const now = new Date('2026-12-23T08:00:00+08:00');
const week = resolveUsageRange('7d', now);
assert.equal(week.label, '近 7 天');
assert.equal(week.days, 7);
assert.equal(week.dates[0], '2026-12-17');
assert.equal(week.dates.at(-1), '2026-12-23');
assert.equal(week.hours, 168);
assert.equal(USD_TO_HKD, 7.8);
assert.equal(convertUsd(1, 'USD'), 1);
assert.equal(convertUsd(1, 'HKD'), 7.8);
assert.equal(convertUsd(2.5, 'HKD'), 19.5);

const month = resolveUsageRange('month', now);
assert.equal(month.dates[0], '2026-12-01');
assert.equal(month.days, 23);

const charges = parseFocusCharges([
  JSON.stringify({
    BilledCost: '1.25',
    ChargePeriodStart: '2026-12-21T08:00:00.000Z',
    ServiceName: 'Build CPU Minutes',
    RegionId: 'iad1',
    Tags: { ProjectId: 'prj_1', ProjectName: 'ft_mps_marketing-project-system' },
  }),
  JSON.stringify({
    BilledCost: 4.5,
    ChargePeriodStart: '2026-12-22T08:00:00.000Z',
    ServiceName: 'Pro',
    Tags: {},
  }),
  'not-json',
].join('\n'));
assert.equal(charges.length, 2);

const estimate = estimateAddonCost([
  { type: 'compute_instance', variant: { name: 'Micro', price: { amount: 0.01344, interval: 'hourly' } } },
  { type: 'custom_domain', variant: { name: 'Custom Domain', price: { amount: 10, interval: 'monthly' } } },
], 168, 7);
assert.equal(estimate.detail, 'Micro');
assert.equal(estimate.costUsd, 4.5912);

assert.equal(sumApiCounts([
  { total_auth_requests: 2, total_rest_requests: 10, total_realtime_requests: 1, total_storage_requests: 3 },
]), 16);

const dashboard = buildUsageDashboard({
  range: week,
  generatedAt: '2026-12-23T08:00:00.000Z',
  vercelProjects: [{ id: 'prj_1', name: 'ft_mps_marketing-project-system' }],
  charges,
  supabaseProjects: [{
    ref: 'kwcevjcmdjadhrygjyfp',
    name: 'FT - MPS - Marketing Project System',
    region: 'ap-south-1',
    addons: [{ type: 'compute_instance', variant: { name: 'Micro', price: { amount: 0.01344, interval: 'hourly' } } }],
    apiRequests7d: 404046,
  }],
});

assert.equal(dashboard.totals.vercelUsd, 5.75);
assert.equal(dashboard.totals.supabaseEstimatedUsd, Number((0.01344 * 168).toFixed(4)));
assert.equal(dashboard.projects[0].name, '團隊方案與未分攤費用');
assert.equal(dashboard.projects.some((row) => row.platform === 'Supabase' && row.usageLabel.includes('404,046')), true);
assert.equal(dashboard.trend.find((point) => point.date === '12-21')?.vercelUsd, 1.25);
assert.equal(dashboard.vercelBreakdown[0].name, 'Pro');

const syncRange = resolveHostingSyncRange(now, 7);
assert.equal(syncRange.dates.length, 7);
const snapshot = buildHostingWarehouseSnapshot({
  range: syncRange,
  vercelProjects: [{ id: 'prj_1', name: 'ft_mps_marketing-project-system' }],
  charges,
  supabaseProjects: [{
    ref: 'kwcevjcmdjadhrygjyfp',
    name: 'FT - MPS - Marketing Project System',
    region: 'ap-south-1',
    addons: [{ type: 'compute_instance', variant: { name: 'Micro', price: { amount: 0.01344, interval: 'hourly' } } }],
    apiRequests7d: 404046,
  }],
});
assert.equal(snapshot.projects.some((row) => row.id === 'vercel:unattributed'), true);
assert.equal(snapshot.dailyCosts.find((row) => row.hostingProjectId === 'vercel:prj_1' && row.costDate === '2026-12-21')?.costUsd, 1.25);
assert.equal(
  snapshot.dailyCosts.find((row) => row.hostingProjectId === 'supabase:kwcevjcmdjadhrygjyfp' && row.costDate === '2026-12-23')?.costUsd,
  Number((0.01344 * 24).toFixed(4)),
);

const warehouseDashboard = buildUsageDashboardFromWarehouse({
  range: week,
  generatedAt: '2026-12-23T08:00:00.000Z',
  projects: snapshot.projects,
  dailyCosts: snapshot.dailyCosts,
});
assert.equal(warehouseDashboard.totals.vercelUsd, 5.75);
assert.equal(warehouseDashboard.trend.find((point) => point.date === '12-21')?.vercelUsd, 1.25);

const thirty = resolveUsageRange('30d', now);
const linked = sumLinkedHostingCost({
  websiteId: 'ws1',
  links: [
    { websiteProfileId: 'ws1', hostingProjectId: 'vercel:prj_1' },
    { websiteProfileId: 'ws1', hostingProjectId: 'supabase:kwcevjcmdjadhrygjyfp' },
    { websiteProfileId: 'ws2', hostingProjectId: 'vercel:prj_1' },
  ],
  dailyCosts: snapshot.dailyCosts,
  dates: thirty.dates,
});
assert.equal(linked.linkedCount, 2);
assert.equal(linked.shared, true);
assert.equal(linked.costUsd > 1.25, true);

assert.equal(isHostingSyncStale(null, now), true);
assert.equal(isHostingSyncStale('2026-12-23T03:00:00+08:00', now), false);
assert.equal(isHostingSyncStale('2026-12-22T20:00:00+08:00', now), true);

const matches = matchHostingProjectsToWebsites(
  [
    { id: 'vercel:prj_1', name: 'ft_mps_marketing-project-system' },
    { id: 'supabase:kwcevjcmdjadhrygjyfp', name: 'MPS' },
    { id: 'vercel:unattributed', name: '團隊方案與未分攤費用' },
    { id: 'vercel:shared', name: 'shared-portal' },
  ],
  [
    { id: 'ws_mps', websiteName: 'MPS', domainUrl: 'mps.example.com' },
    { id: 'ws_a', websiteName: 'Alpha', domainUrl: 'shared-portal.com' },
    { id: 'ws_b', websiteName: 'Beta', domainUrl: 'shared-portal.net' },
  ],
);
assert.equal(matches.matched.some((row) => row.hostingProjectId === 'supabase:kwcevjcmdjadhrygjyfp' && row.websiteProfileId === 'ws_mps'), true);
assert.equal(matches.unmatched.some((row) => row.id === 'vercel:prj_1'), true);
assert.equal(matches.ambiguous.some((row) => row.hostingProjectId === 'vercel:shared'), true);
assert.equal(matches.matched.some((row) => row.hostingProjectId === 'vercel:unattributed'), false);

const appContext = readFileSync(new URL('../src/context/AppContext.tsx', import.meta.url), 'utf8');
assert.match(appContext, /id: 'usage', label: '用量管理'/);
assert.doesNotMatch(appContext, /id: 'usage', label: '用量管理', section: '站點與數據', adminOnly: true/);
const websiteModule = readFileSync(new URL('../src/components/website/WebsiteModule.tsx', import.meta.url), 'utf8');
assert.match(websiteModule, /subModule === 'usage'/);
assert.match(websiteModule, /<UsageManagementPage \/>/);
assert.match(websiteModule, /近30天費用/);
assert.match(websiteModule, /<WebsiteUsageTab websiteId=\{site.id\} \/>/);
const usagePage = readFileSync(new URL('../src/components/website/UsageManagementPage.tsx', import.meta.url), 'utf8');
assert.match(usagePage, /useState<UsageCurrency>\('HKD'\)/);
assert.match(usagePage, /\['HKD', 'USD'\]/);
assert.doesNotMatch(usagePage, /canAccessSettings/);
const formModal = readFileSync(new URL('../src/components/website/WebsiteFormModal.tsx', import.meta.url), 'utf8');
assert.match(formModal, /託管專案/);
assert.match(formModal, /HostingProjectMultiSelect/);

console.log('usage dashboard checks passed');
