import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildUsageDashboard,
  convertUsd,
  dailyApiCounts,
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
import {
  allocateResendDayCost,
  buildResendWarehouseSnapshot,
  RESEND_UNATTRIBUTED_ID,
  resendCycleForDate,
} from '../src/lib/resendUsageEstimate.ts';
import { parseHostingProvider } from '../src/lib/hostingUsageWarehouse.ts';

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
    ServiceCategory: 'Compute',
    ConsumedQuantity: '42',
    ConsumedUnit: 'Minutes',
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
assert.equal(dailyApiCounts([
  { timestamp: '2026-12-22T16:00:00.000Z', total_rest_requests: 10, total_auth_requests: 2 },
  { timestamp: '2026-12-23T16:00:00.000Z', total_storage_requests: 3, total_realtime_requests: 1 },
])['2026-12-23']?.rest, 10);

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
    apiCountsByDate: {
      '2026-12-23': { auth: 2, rest: 10, realtime: 1, storage: 3 },
    },
  }],
});
assert.equal(snapshot.projects.some((row) => row.id === 'vercel:unattributed'), true);
assert.equal(snapshot.dailyCosts.find((row) => row.hostingProjectId === 'vercel:prj_1' && row.costDate === '2026-12-21')?.costUsd, 1.25);
assert.equal(snapshot.dailyCosts.find((row) => row.hostingProjectId === 'vercel:prj_1' && row.costDate === '2026-12-21')?.services[0]?.quantity, 42);
assert.equal(snapshot.dailyCosts.find((row) => row.hostingProjectId === 'vercel:prj_1' && row.costDate === '2026-12-21')?.services[0]?.unit, 'Minutes');
assert.equal(
  snapshot.dailyCosts.find((row) => row.hostingProjectId === 'supabase:kwcevjcmdjadhrygjyfp' && row.costDate === '2026-12-23')?.services.some((service) => service.name === 'Compute' && service.quantity === 24),
  true,
);
assert.equal(
  snapshot.dailyCosts.find((row) => row.hostingProjectId === 'supabase:kwcevjcmdjadhrygjyfp' && row.costDate === '2026-12-23')?.services.some((service) => service.name === 'REST' && service.quantity === 10),
  true,
);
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
assert.equal(warehouseDashboard.trend.find((point) => point.date === '12-21')?.vercelUsage[0]?.name, 'Build CPU Minutes');
assert.equal(warehouseDashboard.trend.find((point) => point.date === '12-21')?.vercelUsage[0]?.quantity, 42);
assert.equal(warehouseDashboard.trend.find((point) => point.date === '12-23')?.supabaseUsage.some((row) => row.name === 'Compute' && row.unit === '小時'), true);
assert.equal(warehouseDashboard.trend.find((point) => point.date === '12-23')?.supabaseUsage.some((row) => row.name === 'REST' && row.quantity === 10), true);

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
assert.equal(parseHostingProvider('resend'), 'resend');
assert.equal(parseHostingProvider('supabase'), 'supabase');
assert.equal(parseHostingProvider('other'), 'vercel');

const cycle = resendCycleForDate('2026-12-24', '2027-01-07T00:00:00+08:00');
assert.equal(cycle.start, '2026-12-07');
assert.equal(cycle.end, '2027-01-07');
assert.equal(cycle.days, 31);

const allocated = allocateResendDayCost({
  date: '2026-12-24',
  resetsAt: '2027-01-07T00:00:00+08:00',
  domains: [
    { domainId: 'dom_a', transactionalSent: 75, marketingSent: 10 },
    { domainId: 'dom_b', transactionalSent: 25, marketingSent: 30 },
  ],
});
assert.equal(allocated.accountTransactionalSent, 100);
assert.equal(allocated.accountMarketingSent, 40);
assert.equal(allocated.rows[0].costUsd, Number(((20 / 31) * 0.75 + (40 / 31) * 0.25).toFixed(4)));
assert.equal(allocated.unattributedUsd, 0);

const emptyDay = allocateResendDayCost({
  date: '2026-12-24',
  resetsAt: '2027-01-07T00:00:00+08:00',
  domains: [
    { domainId: 'dom_a', transactionalSent: 0, marketingSent: 0 },
  ],
});
assert.equal(emptyDay.rows[0].costUsd, 0);
assert.equal(emptyDay.unattributedUsd, Number(((20 / 31) + (40 / 31)).toFixed(4)));

const resendRange = resolveHostingSyncRange(now, 7);
const resendSnapshot = buildResendWarehouseSnapshot({
  range: resendRange,
  domains: [
    { id: 'dom_a', name: 'example.com', region: 'us-east-1' },
    { id: 'dom_b', name: 'mail.example.com', region: 'us-east-1' },
  ],
  usage: [
    { domainId: 'dom_a', domainName: 'example.com', date: '2026-12-23', transactionalSent: 75, marketingSent: 10, receivedCount: 2 },
    { domainId: 'dom_b', domainName: 'mail.example.com', date: '2026-12-23', transactionalSent: 25, marketingSent: 30, receivedCount: 0 },
  ],
  account: {
    monthlyUsed: 140,
    monthlyLimit: 50000,
    monthlySent: 140,
    monthlyReceived: 2,
    resetsAt: '2027-01-07T00:00:00+08:00',
    contactsUsed: 12,
    contactsLimit: 5000,
  },
});
assert.equal(resendSnapshot.projects.some((row) => row.id === 'resend:dom_a' && row.provider === 'resend'), true);
assert.equal(resendSnapshot.dailyCosts.find((row) => row.hostingProjectId === 'resend:dom_a' && row.costDate === '2026-12-23')?.transactionalSent, 75);
assert.equal(resendSnapshot.projects.some((row) => row.id === RESEND_UNATTRIBUTED_ID), true);

const resendDashboard = buildUsageDashboardFromWarehouse({
  range: week,
  generatedAt: '2026-12-23T08:00:00.000Z',
  projects: [...snapshot.projects, ...resendSnapshot.projects],
  dailyCosts: [...snapshot.dailyCosts, ...resendSnapshot.dailyCosts],
});
assert.equal(resendDashboard.totals.resendEstimatedUsd > 0, true);
assert.equal(resendDashboard.projects.some((row) => row.platform === 'Resend' && row.usageLabel.includes('郵件')), true);
assert.equal((resendDashboard.trend.find((point) => point.date === '12-23')?.resendEstimatedUsd || 0) > 0, true);
assert.equal(resendDashboard.trend.find((point) => point.date === '12-23')?.resendUsage.some((row) => row.name === 'Transactional' && row.quantity === 100), true);
assert.equal(resendDashboard.trend.find((point) => point.date === '12-23')?.resendUsage.some((row) => row.name === 'Marketing' && row.quantity === 40), true);
const resendMatches = matchHostingProjectsToWebsites(
  [
    { id: 'resend:dom_a', name: 'example.com' },
    { id: 'resend:dom_form', name: 'form.example.com' },
    { id: 'resend:dom_mail', name: 'mail.other.com' },
    { id: RESEND_UNATTRIBUTED_ID, name: '未分攤方案費用' },
  ],
  [
    { id: 'ws_ex', websiteName: 'Example', domainUrl: 'https://www.example.com/' },
    { id: 'ws_form', websiteName: 'Example Form', domainUrl: 'form.example.com' },
    { id: 'ws_other', websiteName: 'Other', domainUrl: 'other.com' },
  ],
);
assert.equal(resendMatches.matched.some((row) => row.hostingProjectId === 'resend:dom_a' && row.websiteProfileId === 'ws_ex'), true);
assert.equal(resendMatches.matched.some((row) => row.hostingProjectId === 'resend:dom_form' && row.websiteProfileId === 'ws_form'), true);
assert.equal(resendMatches.matched.some((row) => row.hostingProjectId === 'resend:dom_mail' && row.websiteProfileId === 'ws_other'), true);
assert.equal(resendMatches.matched.some((row) => row.hostingProjectId === RESEND_UNATTRIBUTED_ID), false);
assert.equal(matchHostingProjectsToWebsites(
  [{ id: 'resend:dom_form', name: 'form.example.com' }],
  [{ id: 'ws_ex', websiteName: 'Example', domainUrl: 'example.com' }],
).matched[0]?.websiteProfileId, 'ws_ex');
assert.equal(matchHostingProjectsToWebsites(
  [{ id: 'resend:dom_dup', name: 'shared.com' }],
  [
    { id: 'ws_a', websiteName: 'A', domainUrl: 'shared.com' },
    { id: 'ws_b', websiteName: 'B', domainUrl: 'shared.com' },
  ],
).ambiguous.length, 1);

const appContext = readFileSync(new URL('../src/context/AppContext.tsx', import.meta.url), 'utf8');
assert.match(appContext, /id: 'usage', label: '用量管理'/);
assert.match(appContext, /id: 'super-admin'/);
assert.match(appContext, /module === 'website' && sub === 'usage'/);
assert.doesNotMatch(appContext, /id: 'usage', label: '用量管理', section: '站點與數據'/);
const websiteModule = readFileSync(new URL('../src/components/website/WebsiteModule.tsx', import.meta.url), 'utf8');
const superAdminModule = readFileSync(new URL('../src/components/super-admin/SuperAdminModule.tsx', import.meta.url), 'utf8');
assert.doesNotMatch(websiteModule, /subModule === 'usage'/);
assert.match(superAdminModule, /UsageManagementPage/);
assert.match(websiteModule, /近30天費用/);
assert.match(websiteModule, /<WebsiteUsageTab websiteId=\{site.id\} \/>/);
const usagePage = readFileSync(new URL('../src/components/website/UsageManagementPage.tsx', import.meta.url), 'utf8');
const usageChart = readFileSync(new URL('../src/components/website/UsageDailyChart.tsx', import.meta.url), 'utf8');
const usageTab = readFileSync(new URL('../src/components/website/WebsiteUsageTab.tsx', import.meta.url), 'utf8');
assert.match(usagePage, /useState<UsageCurrency>\('HKD'\)/);
assert.match(usagePage, /UsageDailyChart/);
assert.match(usagePage, /UsagePlatformPills/);
assert.match(usagePage, /resendEstimatedUsd/);
assert.match(usagePage, /\['HKD', 'USD'\]/);
assert.match(usageChart, /\['Resend', 'Resend'\]/);
assert.match(usageChart, /\['cost', '費用'\]/);
assert.match(usageChart, /\['usage', '用量'\]/);
assert.match(usageChart, /selectedPlatform === 'Vercel'/);
assert.match(usageChart, /selectedPlatform === 'Supabase'/);
assert.match(usageChart, /selectedPlatform === 'Resend'/);
assert.match(usageChart, /Transactional/);
assert.match(usageChart, /Marketing/);
assert.match(usageTab, /UsageDailyChart/);
assert.match(usageTab, /UsagePlatformPills/);
assert.match(usageTab, /chartMetric/);
assert.doesNotMatch(usagePage, /canAccessSettings/);
const formModal = readFileSync(new URL('../src/components/website/WebsiteFormModal.tsx', import.meta.url), 'utf8');
assert.match(formModal, /託管專案/);
assert.match(formModal, /HostingProjectMultiSelect/);

console.log('usage dashboard checks passed');
