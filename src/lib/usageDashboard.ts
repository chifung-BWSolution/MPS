export const USAGE_PERIODS = ['7d', '30d', 'month'] as const;
export const USAGE_CURRENCIES = ['HKD', 'USD'] as const;
export const USD_TO_HKD = 7.8;

export type UsagePeriod = (typeof USAGE_PERIODS)[number];
export type UsageCurrency = (typeof USAGE_CURRENCIES)[number];

export type UsagePlatform = 'Vercel' | 'Supabase' | 'Resend';

export type UsageCostKind = 'billed' | 'estimated';

export interface UsageRange {
  id: UsagePeriod;
  label: string;
  from: string;
  to: string;
  days: number;
  hours: number;
  dates: string[];
}

export interface UsageServiceCost {
  name: string;
  costUsd: number;
  quantity?: number;
  unit?: string;
  category?: string;
}

export interface UsageMetricPoint {
  name: string;
  quantity: number;
  unit: string;
}

export interface UsageTrendPoint {
  date: string;
  vercelUsd: number;
  supabaseEstimatedUsd: number;
  resendEstimatedUsd: number;
  vercelUsage: UsageMetricPoint[];
  supabaseUsage: UsageMetricPoint[];
  resendUsage: UsageMetricPoint[];
}

export type UsageChartMetric = 'cost' | 'usage';

export interface UsageProjectRow {
  id: string;
  name: string;
  platform: UsagePlatform;
  region: string;
  costUsd: number;
  costKind: UsageCostKind;
  share: number;
  usageLabel: string;
  detail: string;
}

export interface UsageDashboardData {
  generatedAt: string;
  period: Pick<UsageRange, 'id' | 'label' | 'from' | 'to'>;
  totals: {
    vercelUsd: number;
    supabaseEstimatedUsd: number;
    resendEstimatedUsd: number;
    combinedUsd: number;
    projectCount: number;
  };
  trend: UsageTrendPoint[];
  vercelBreakdown: UsageServiceCost[];
  supabaseBreakdown: UsageServiceCost[];
  resendBreakdown: UsageServiceCost[];
  projects: UsageProjectRow[];
  warnings: string[];
}

export interface FocusCharge {
  BilledCost?: number | string | null;
  ChargePeriodStart?: string | null;
  ServiceName?: string | null;
  ServiceCategory?: string | null;
  ConsumedQuantity?: number | string | null;
  ConsumedUnit?: string | null;
  RegionId?: string | null;
  RegionName?: string | null;
  Tags?: unknown;
}

export interface AddonPrice {
  amount?: number | string | null;
  interval?: string | null;
  description?: string | null;
}

export interface SelectedAddon {
  type?: string | null;
  variant?: {
    name?: string | null;
    price?: AddonPrice | null;
  } | null;
}

export interface ApiCountPoint {
  timestamp?: string | null;
  total_auth_requests?: number | null;
  total_realtime_requests?: number | null;
  total_rest_requests?: number | null;
  total_storage_requests?: number | null;
}

export interface SupabaseDailyApiCounts {
  auth: number;
  rest: number;
  realtime: number;
  storage: number;
}

const ADDON_LABELS: Record<string, string> = {
  compute_instance: 'Compute',
  custom_domain: 'Custom Domain',
  pitr: 'PITR',
  ipv4: 'IPv4',
  auth_mfa_phone: 'Phone MFA',
  auth_mfa_web_authn: 'WebAuthn MFA',
  log_drain: 'Log Drain',
  etl_pipeline: 'Pipelines',
};

export function isUsagePeriod(value: unknown): value is UsagePeriod {
  return value === '7d' || value === '30d' || value === 'month';
}

export function formatHongKongDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addIsoDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function resolveUsageRange(period: UsagePeriod, now = new Date()): UsageRange {
  const today = formatHongKongDate(now);
  const fromDate = period === '7d'
    ? addIsoDate(today, -6)
    : period === '30d'
      ? addIsoDate(today, -29)
      : `${today.slice(0, 8)}01`;
  const toDate = addIsoDate(today, 1);
  const from = new Date(`${fromDate}T00:00:00+08:00`);
  const to = new Date(`${toDate}T00:00:00+08:00`);
  const hours = (to.getTime() - from.getTime()) / 3_600_000;
  const dates: string[] = [];
  for (let cursor = fromDate; cursor <= today; cursor = addIsoDate(cursor, 1)) dates.push(cursor);
  return {
    id: period,
    label: period === '7d' ? '近 7 天' : period === '30d' ? '近 30 天' : '本月',
    from: from.toISOString(),
    to: to.toISOString(),
    days: dates.length,
    hours,
    dates,
  };
}

export function money(value: unknown): number {
  const amount = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

export function convertUsd(amountUsd: number, currency: UsageCurrency): number {
  return currency === 'HKD' ? amountUsd * USD_TO_HKD : amountUsd;
}

export function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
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

export function parseFocusCharges(body: string): FocusCharge[] {
  const charges: FocusCharge[] = [];
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      charges.push(JSON.parse(trimmed) as FocusCharge);
    } catch {
      // A truncated final line is ignored by the caller via the returned length.
    }
  }
  return charges;
}

export function estimateAddonCost(addons: SelectedAddon[], hours: number, days: number): {
  costUsd: number;
  lines: UsageServiceCost[];
  detail: string;
} {
  const lines: UsageServiceCost[] = [];
  let detail = '';
  for (const addon of addons) {
    const type = String(addon.type || '');
    const amount = money(addon.variant?.price?.amount);
    const interval = String(addon.variant?.price?.interval || '');
    const costUsd = interval === 'hourly'
      ? amount * hours
      : interval === 'monthly'
        ? amount * (days / 30)
        : 0;
    if (costUsd <= 0) continue;
    lines.push({
      name: ADDON_LABELS[type] || addon.variant?.name || type || 'Add-on',
      costUsd: roundUsd(costUsd),
    });
    if (type === 'compute_instance' && addon.variant?.name) detail = addon.variant.name;
  }
  return {
    costUsd: roundUsd(lines.reduce((sum, line) => sum + line.costUsd, 0)),
    lines,
    detail,
  };
}

export function sumApiCounts(points: ApiCountPoint[]): number {
  return points.reduce((sum, point) => (
    sum
    + money(point.total_auth_requests)
    + money(point.total_realtime_requests)
    + money(point.total_rest_requests)
    + money(point.total_storage_requests)
  ), 0);
}

export function apiCountDate(timestamp: string | null | undefined): string {
  const value = String(timestamp || '').trim();
  if (!value) return '';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value.slice(0, 10);
  return formatHongKongDate(new Date(parsed));
}

export function dailyApiCounts(points: ApiCountPoint[]): Record<string, SupabaseDailyApiCounts> {
  const byDate: Record<string, SupabaseDailyApiCounts> = {};
  for (const point of points) {
    const date = apiCountDate(point.timestamp);
    if (!date) continue;
    const current = byDate[date] || { auth: 0, rest: 0, realtime: 0, storage: 0 };
    current.auth += money(point.total_auth_requests);
    current.rest += money(point.total_rest_requests);
    current.realtime += money(point.total_realtime_requests);
    current.storage += money(point.total_storage_requests);
    byDate[date] = current;
  }
  return byDate;
}

export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000;
}

export function mergeUsageMetric(
  target: Map<string, UsageMetricPoint>,
  name: string,
  quantity: number,
  unit: string,
) {
  if (!name || quantity <= 0) return;
  const current = target.get(name);
  if (!current) {
    target.set(name, { name, quantity: roundQuantity(quantity), unit });
    return;
  }
  if (current.unit && unit && current.unit !== unit) return;
  current.quantity = roundQuantity(current.quantity + quantity);
  if (!current.unit && unit) current.unit = unit;
}

export function rankedUsageMetrics(source: Map<string, UsageMetricPoint>): UsageMetricPoint[] {
  return [...source.values()]
    .filter((row) => row.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}

export function usageFromServices(
  services: UsageServiceCost[],
  options?: { fallbackCostUnit?: string; inferComputeHours?: boolean },
): UsageMetricPoint[] {
  const metrics = new Map<string, UsageMetricPoint>();
  const hasQuantity = services.some((service) => money(service.quantity) > 0);
  for (const service of services) {
    const quantity = money(service.quantity);
    if (quantity > 0) {
      mergeUsageMetric(metrics, service.name, quantity, String(service.unit || ''));
      continue;
    }
    if (options?.inferComputeHours && service.name === 'Compute' && service.costUsd > 0) {
      mergeUsageMetric(metrics, 'Compute', 24, '小時');
      continue;
    }
    if (!hasQuantity && options?.fallbackCostUnit && service.costUsd > 0) {
      mergeUsageMetric(metrics, service.name, service.costUsd, options.fallbackCostUnit);
    }
  }
  return rankedUsageMetrics(metrics);
}

interface VercelProjectSeed {
  id: string;
  name: string;
}

interface MutableProject {
  id: string;
  name: string;
  platform: UsagePlatform;
  region: string;
  costUsd: number;
  costKind: UsageCostKind;
  usageLabel: string;
  detail: string;
  regionCost: Map<string, number>;
}

function topRegion(regionCost: Map<string, number>): string {
  let best = '';
  let bestCost = 0;
  for (const [region, cost] of regionCost) {
    if (cost > bestCost) {
      best = region;
      bestCost = cost;
    }
  }
  return best;
}

function mergeService(target: Map<string, number>, name: string, cost: number) {
  if (!name || cost <= 0) return;
  target.set(name, (target.get(name) || 0) + cost);
}

export function buildUsageDashboard(input: {
  range: UsageRange;
  generatedAt: string;
  vercelProjects: VercelProjectSeed[];
  charges: FocusCharge[];
  supabaseProjects: Array<{
    ref: string;
    name: string;
    region: string;
    addons: SelectedAddon[];
    apiRequests7d: number;
  }>;
  warnings?: string[];
}): UsageDashboardData {
  const projects = new Map<string, MutableProject>();
  const vercelServices = new Map<string, number>();
  const supabaseServices = new Map<string, number>();
  const dailyVercel = new Map<string, number>();

  for (const project of input.vercelProjects) {
    projects.set(`vercel:${project.id || project.name}`, {
      id: `vercel:${project.id || project.name}`,
      name: project.name,
      platform: 'Vercel',
      region: '',
      costUsd: 0,
      costKind: 'billed',
      usageLabel: '—',
      detail: '',
      regionCost: new Map(),
    });
  }

  const unassigned: MutableProject = {
    id: 'vercel:unattributed',
    name: '團隊方案與未分攤費用',
    platform: 'Vercel',
    region: '',
    costUsd: 0,
    costKind: 'billed',
    usageLabel: '—',
    detail: '沒有 Project 標籤的帳單',
    regionCost: new Map(),
  };

  for (const charge of input.charges) {
    const cost = money(charge.BilledCost);
    if (cost === 0) continue;
    const tag = projectTag(charge.Tags);
    const key = tag ? `vercel:${tag.id || tag.name}` : unassigned.id;
    let row = key === unassigned.id ? unassigned : projects.get(key);
    if (!row) {
      row = {
        id: key,
        name: tag?.name || tag?.id || 'Vercel project',
        platform: 'Vercel',
        region: '',
        costUsd: 0,
        costKind: 'billed',
        usageLabel: '—',
        detail: '',
        regionCost: new Map(),
      };
      projects.set(key, row);
    } else if (tag?.name && row.name === (tag.id || tag.name)) {
      row.name = tag.name;
    }
    row.costUsd += cost;
    const region = String(charge.RegionName || charge.RegionId || '').trim();
    if (region) row.regionCost.set(region, (row.regionCost.get(region) || 0) + cost);
    mergeService(vercelServices, String(charge.ServiceName || '其他'), cost);
    const date = chargeDate(charge.ChargePeriodStart);
    if (date) dailyVercel.set(date, (dailyVercel.get(date) || 0) + cost);
  }

  if (unassigned.costUsd !== 0) projects.set(unassigned.id, unassigned);

  let supabaseEstimated = 0;
  for (const project of input.supabaseProjects) {
    const estimate = estimateAddonCost(project.addons, input.range.hours, input.range.days);
    supabaseEstimated += estimate.costUsd;
    for (const line of estimate.lines) mergeService(supabaseServices, line.name, line.costUsd);
    projects.set(`supabase:${project.ref}`, {
      id: `supabase:${project.ref}`,
      name: project.name,
      platform: 'Supabase',
      region: project.region,
      costUsd: estimate.costUsd,
      costKind: 'estimated',
      usageLabel: `${Math.round(project.apiRequests7d).toLocaleString('en-US')} API 請求（近 7 日）`,
      detail: estimate.detail,
      regionCost: new Map(),
    });
  }

  const dailySupabase = input.range.dates.length > 0 ? supabaseEstimated / input.range.dates.length : 0;
  const rows = [...projects.values()]
    .map((row) => ({
      id: row.id,
      name: row.name,
      platform: row.platform,
      region: row.region || topRegion(row.regionCost),
      costUsd: roundUsd(row.costUsd),
      costKind: row.costKind,
      share: 0,
      usageLabel: row.usageLabel,
      detail: row.detail,
    }))
    .filter((row) => row.platform === 'Supabase' || row.costUsd !== 0 || row.id !== 'vercel:unattributed')
    .sort((a, b) => b.costUsd - a.costUsd || a.name.localeCompare(b.name));

  const vercelUsd = roundUsd(rows.filter((row) => row.platform === 'Vercel').reduce((sum, row) => sum + row.costUsd, 0));
  const supabaseEstimatedUsd = roundUsd(supabaseEstimated);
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
      resendEstimatedUsd: 0,
      combinedUsd,
      projectCount: rows.filter((row) => row.id !== 'vercel:unattributed').length,
    },
    trend: input.range.dates.map((date) => ({
      date: date.slice(5),
      vercelUsd: roundUsd(dailyVercel.get(date) || 0),
      supabaseEstimatedUsd: roundUsd(dailySupabase),
      resendEstimatedUsd: 0,
      vercelUsage: [],
      supabaseUsage: [],
      resendUsage: [],
    })),
    vercelBreakdown: rankedServices(vercelServices),
    supabaseBreakdown: rankedServices(supabaseServices),
    resendBreakdown: [],
    projects: rows,
    warnings: input.warnings || [],
  };
}

function rankedServices(source: Map<string, number>): UsageServiceCost[] {
  return [...source.entries()]
    .map(([name, costUsd]) => ({ name, costUsd: roundUsd(costUsd) }))
    .filter((row) => row.costUsd > 0)
    .sort((a, b) => b.costUsd - a.costUsd);
}
