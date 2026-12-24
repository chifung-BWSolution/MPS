import {
  addIsoDate,
  estimateAddonCost,
  formatHongKongDate,
  money,
  resolveUsageRange,
  roundUsd,
  type FocusCharge,
  type SelectedAddon,
  type UsageCostKind,
  type UsageDashboardData,
  type UsagePeriod,
  type UsagePlatform,
  type UsageRange,
  type UsageServiceCost,
} from './usageDashboard.ts';

export const HOSTING_SYNC_DAYS = 90;
export const HOSTING_SYNC_STALE_MS = 6 * 60 * 60 * 1000;
export const VERCEL_UNATTRIBUTED_ID = 'vercel:unattributed';

export type HostingProvider = 'vercel' | 'supabase';

export interface HostingProjectRecord {
  id: string;
  provider: HostingProvider;
  externalId: string;
  name: string;
  region: string;
  costKind: UsageCostKind;
  apiRequests7d: number;
  detail: string;
  isActive: boolean;
}

export interface HostingDailyCostRecord {
  hostingProjectId: string;
  costDate: string;
  costUsd: number;
  costKind: UsageCostKind;
  services: UsageServiceCost[];
}

export interface HostingWarehouseSnapshot {
  projects: HostingProjectRecord[];
  dailyCosts: HostingDailyCostRecord[];
}

export interface HostingSyncRange {
  fromDate: string;
  toDate: string;
  from: string;
  to: string;
  dates: string[];
}

export function resolveHostingSyncRange(now = new Date(), days = HOSTING_SYNC_DAYS): HostingSyncRange {
  const today = formatHongKongDate(now);
  const fromDate = addIsoDate(today, -(days - 1));
  const toDate = addIsoDate(today, 1);
  const dates: string[] = [];
  for (let cursor = fromDate; cursor <= today; cursor = addIsoDate(cursor, 1)) dates.push(cursor);
  return {
    fromDate,
    toDate: today,
    from: new Date(`${fromDate}T00:00:00+08:00`).toISOString(),
    to: new Date(`${toDate}T00:00:00+08:00`).toISOString(),
    dates,
  };
}

export function isHostingSyncStale(lastSuccessAt: string | null | undefined, now = new Date()): boolean {
  if (!lastSuccessAt) return true;
  const then = Date.parse(lastSuccessAt);
  if (!Number.isFinite(then)) return true;
  return now.getTime() - then >= HOSTING_SYNC_STALE_MS;
}

function chargeDate(value: string | null | undefined): string {
  return String(value || '').slice(0, 10);
}

function projectTag(tags: unknown): { id: string; name: string } | null {
  let value = tags;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const name = String(record.ProjectName || record.projectName || '').trim();
  const id = String(record.ProjectId || record.projectId || '').trim();
  if (!name && !id) return null;
  return { id, name: name || id };
}

function mergeService(target: Map<string, number>, name: string, cost: number) {
  if (!name || cost <= 0) return;
  target.set(name, (target.get(name) || 0) + cost);
}

function rankedServices(source: Map<string, number>): UsageServiceCost[] {
  return [...source.entries()]
    .map(([name, costUsd]) => ({ name, costUsd: roundUsd(costUsd) }))
    .filter((row) => row.costUsd > 0)
    .sort((a, b) => b.costUsd - a.costUsd);
}

function platformOf(provider: HostingProvider): UsagePlatform {
  return provider === 'supabase' ? 'Supabase' : 'Vercel';
}

export function buildHostingWarehouseSnapshot(input: {
  range: HostingSyncRange;
  vercelProjects: Array<{ id: string; name: string }>;
  charges: FocusCharge[];
  supabaseProjects: Array<{
    ref: string;
    name: string;
    region: string;
    addons: SelectedAddon[];
    apiRequests7d: number;
  }>;
}): HostingWarehouseSnapshot {
  const projects = new Map<string, HostingProjectRecord>();
  const daily = new Map<string, HostingDailyCostRecord>();
  const regionCost = new Map<string, Map<string, number>>();

  const ensureDaily = (
    hostingProjectId: string,
    costDate: string,
    costKind: UsageCostKind,
  ): HostingDailyCostRecord => {
    const key = `${hostingProjectId}|${costDate}`;
    const existing = daily.get(key);
    if (existing) return existing;
    const created: HostingDailyCostRecord = {
      hostingProjectId,
      costDate,
      costUsd: 0,
      costKind,
      services: [],
    };
    daily.set(key, created);
    return created;
  };

  for (const project of input.vercelProjects) {
    const id = `vercel:${project.id || project.name}`;
    projects.set(id, {
      id,
      provider: 'vercel',
      externalId: project.id || project.name,
      name: project.name,
      region: '',
      costKind: 'billed',
      apiRequests7d: 0,
      detail: '',
      isActive: true,
    });
  }

  projects.set(VERCEL_UNATTRIBUTED_ID, {
    id: VERCEL_UNATTRIBUTED_ID,
    provider: 'vercel',
    externalId: 'unattributed',
    name: '團隊方案與未分攤費用',
    region: '',
    costKind: 'billed',
    apiRequests7d: 0,
    detail: '沒有 Project 標籤的帳單',
    isActive: true,
  });

  for (const charge of input.charges) {
    const cost = money(charge.BilledCost);
    if (cost === 0) continue;
    const tag = projectTag(charge.Tags);
    const id = tag ? `vercel:${tag.id || tag.name}` : VERCEL_UNATTRIBUTED_ID;
    let project = projects.get(id);
    if (!project) {
      project = {
        id,
        provider: 'vercel',
        externalId: tag?.id || tag?.name || 'unknown',
        name: tag?.name || tag?.id || 'Vercel project',
        region: '',
        costKind: 'billed',
        apiRequests7d: 0,
        detail: '',
        isActive: true,
      };
      projects.set(id, project);
    } else if (tag?.name && project.name === (tag.id || tag.name)) {
      project.name = tag.name;
    }
    const date = chargeDate(charge.ChargePeriodStart);
    if (!date || !input.range.dates.includes(date)) continue;
    const row = ensureDaily(id, date, 'billed');
    row.costUsd += cost;
    const services = new Map(row.services.map((item) => [item.name, item.costUsd]));
    mergeService(services, String(charge.ServiceName || '其他'), cost);
    row.services = rankedServices(services);
    const region = String(charge.RegionName || charge.RegionId || '').trim();
    if (region) {
      const regions = regionCost.get(id) || new Map<string, number>();
      regions.set(region, (regions.get(region) || 0) + cost);
      regionCost.set(id, regions);
    }
  }

  for (const [id, regions] of regionCost) {
    const project = projects.get(id);
    if (!project) continue;
    let best = '';
    let bestCost = 0;
    for (const [region, cost] of regions) {
      if (cost > bestCost) {
        best = region;
        bestCost = cost;
      }
    }
    project.region = best;
  }

  const unattributedHasCost = input.range.dates.some((date) => (daily.get(`${VERCEL_UNATTRIBUTED_ID}|${date}`)?.costUsd || 0) !== 0);
  if (!unattributedHasCost) projects.delete(VERCEL_UNATTRIBUTED_ID);

  for (const project of input.supabaseProjects) {
    const id = `supabase:${project.ref}`;
    const dayEstimate = estimateAddonCost(project.addons, 24, 1);
    projects.set(id, {
      id,
      provider: 'supabase',
      externalId: project.ref,
      name: project.name,
      region: project.region,
      costKind: 'estimated',
      apiRequests7d: project.apiRequests7d,
      detail: dayEstimate.detail,
      isActive: true,
    });
    for (const date of input.range.dates) {
      daily.set(`${id}|${date}`, {
        hostingProjectId: id,
        costDate: date,
        costUsd: dayEstimate.costUsd,
        costKind: 'estimated',
        services: dayEstimate.lines,
      });
    }
  }

  return {
    projects: [...projects.values()],
    dailyCosts: [...daily.values()].map((row) => ({
      ...row,
      costUsd: roundUsd(row.costUsd),
    })),
  };
}

export function buildUsageDashboardFromWarehouse(input: {
  range: UsageRange;
  generatedAt: string;
  projects: HostingProjectRecord[];
  dailyCosts: HostingDailyCostRecord[];
  warnings?: string[];
}): UsageDashboardData {
  const dateSet = new Set(input.range.dates);
  const costsByProject = new Map<string, number>();
  const vercelServices = new Map<string, number>();
  const supabaseServices = new Map<string, number>();
  const dailyVercel = new Map<string, number>();
  const dailySupabase = new Map<string, number>();

  for (const row of input.dailyCosts) {
    if (!dateSet.has(row.costDate)) continue;
    costsByProject.set(row.hostingProjectId, (costsByProject.get(row.hostingProjectId) || 0) + row.costUsd);
    const project = input.projects.find((item) => item.id === row.hostingProjectId);
    const targetServices = project?.provider === 'supabase' ? supabaseServices : vercelServices;
    const targetDaily = project?.provider === 'supabase' ? dailySupabase : dailyVercel;
    targetDaily.set(row.costDate, (targetDaily.get(row.costDate) || 0) + row.costUsd);
    for (const service of row.services) mergeService(targetServices, service.name, service.costUsd);
  }

  const rows = input.projects
    .filter((project) => project.isActive || (costsByProject.get(project.id) || 0) !== 0)
    .map((project) => {
      const costUsd = roundUsd(costsByProject.get(project.id) || 0);
      return {
        id: project.id,
        name: project.name,
        platform: platformOf(project.provider),
        region: project.region,
        costUsd,
        costKind: project.costKind,
        share: 0,
        usageLabel: project.provider === 'supabase'
          ? `${Math.round(project.apiRequests7d).toLocaleString('en-US')} API 請求（近 7 日）`
          : '—',
        detail: project.detail,
      };
    })
    .filter((row) => row.platform === 'Supabase' || row.costUsd !== 0 || row.id !== VERCEL_UNATTRIBUTED_ID)
    .sort((a, b) => b.costUsd - a.costUsd || a.name.localeCompare(b.name));

  const vercelUsd = roundUsd(rows.filter((row) => row.platform === 'Vercel').reduce((sum, row) => sum + row.costUsd, 0));
  const supabaseEstimatedUsd = roundUsd(rows.filter((row) => row.platform === 'Supabase').reduce((sum, row) => sum + row.costUsd, 0));
  const combinedUsd = roundUsd(vercelUsd + supabaseEstimatedUsd);
  for (const row of rows) row.share = combinedUsd > 0 ? row.costUsd / combinedUsd : 0;

  return {
    generatedAt: input.generatedAt,
    period: {
      id: input.range.id,
      label: input.range.label,
      from: input.range.from,
      to: input.range.to,
    },
    totals: {
      vercelUsd,
      supabaseEstimatedUsd,
      combinedUsd,
      projectCount: rows.filter((row) => row.id !== VERCEL_UNATTRIBUTED_ID).length,
    },
    trend: input.range.dates.map((date) => ({
      date: date.slice(5),
      vercelUsd: roundUsd(dailyVercel.get(date) || 0),
      supabaseEstimatedUsd: roundUsd(dailySupabase.get(date) || 0),
    })),
    vercelBreakdown: rankedServices(vercelServices),
    supabaseBreakdown: rankedServices(supabaseServices),
    projects: rows,
    warnings: input.warnings || [],
  };
}

export function sumLinkedHostingCost(input: {
  websiteId: string;
  links: Array<{ websiteProfileId: string; hostingProjectId: string }>;
  dailyCosts: HostingDailyCostRecord[];
  dates: string[];
}): { costUsd: number; linkedCount: number; shared: boolean } {
  const projectIds = input.links
    .filter((link) => link.websiteProfileId === input.websiteId)
    .map((link) => link.hostingProjectId);
  if (projectIds.length === 0) return { costUsd: 0, linkedCount: 0, shared: false };
  const dateSet = new Set(input.dates);
  const idSet = new Set(projectIds);
  const costUsd = roundUsd(input.dailyCosts
    .filter((row) => idSet.has(row.hostingProjectId) && dateSet.has(row.costDate))
    .reduce((sum, row) => sum + row.costUsd, 0));
  const shared = projectIds.some((projectId) => (
    input.links.filter((link) => link.hostingProjectId === projectId).length > 1
  ));
  return { costUsd, linkedCount: projectIds.length, shared };
}

export function usageRangeDates(period: UsagePeriod, now = new Date()): UsageRange {
  return resolveUsageRange(period, now);
}
