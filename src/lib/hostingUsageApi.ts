import { supabase } from '@/lib/supabase';
import { resolveUsageRange, type UsageDashboardData, type UsagePeriod } from '@/lib/usageDashboard';
import {
  buildUsageDashboardFromWarehouse,
  isHostingSyncStale,
  isUnattributedHostingProject,
  parseHostingProvider,
  sumLinkedHostingCost,
  type HostingDailyCostRecord,
  type HostingProjectRecord,
} from '@/lib/hostingUsageWarehouse';

const PAGE_SIZE = 1000;

export class HostingUsageError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

type ProjectRow = {
  id: string;
  provider: string;
  external_id: string;
  name: string;
  region: string | null;
  cost_kind: string;
  api_requests_7d: number | string | null;
  detail: string | null;
  is_active: boolean | null;
};

type DailyRow = {
  hosting_project_id: string;
  cost_date: string;
  cost_usd: number | string | null;
  cost_kind: string;
  services: unknown;
  transactional_sent?: number | string | null;
  marketing_sent?: number | string | null;
  received_count?: number | string | null;
};

type LinkRow = {
  website_profile_id: string;
  hosting_project_id: string;
  link_source: string | null;
};

async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await fetchPage(offset, offset + PAGE_SIZE - 1);
    if (error) throw new HostingUsageError('load_failed', error.message);
    const page = data || [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return rows;
}

function mapProject(row: ProjectRow): HostingProjectRecord {
  return {
    id: row.id,
    provider: parseHostingProvider(row.provider),
    externalId: row.external_id,
    name: row.name,
    region: row.region || '',
    costKind: row.cost_kind === 'estimated' ? 'estimated' : 'billed',
    apiRequests7d: Number(row.api_requests_7d) || 0,
    detail: row.detail || '',
    isActive: row.is_active !== false,
  };
}

function mapDaily(row: DailyRow): HostingDailyCostRecord {
  return {
    hostingProjectId: row.hosting_project_id,
    costDate: String(row.cost_date).slice(0, 10),
    costUsd: Number(row.cost_usd) || 0,
    costKind: row.cost_kind === 'estimated' ? 'estimated' : 'billed',
    services: Array.isArray(row.services) ? row.services as HostingDailyCostRecord['services'] : [],
    transactionalSent: Number(row.transactional_sent) || 0,
    marketingSent: Number(row.marketing_sent) || 0,
    receivedCount: Number(row.received_count) || 0,
  };
}

export async function fetchHostingProjects(): Promise<HostingProjectRecord[]> {
  const rows = await fetchAllPages<ProjectRow>((from, to) =>
    supabase
      .from('hosting_projects')
      .select('id,provider,external_id,name,region,cost_kind,api_requests_7d,detail,is_active')
      .eq('is_active', true)
      .order('id', { ascending: true })
      .range(from, to),
  );
  return rows.map(mapProject).filter((row) => !isUnattributedHostingProject(row.id));
}

export async function fetchWebsiteHostingLinks(websiteId?: string): Promise<LinkRow[]> {
  return fetchAllPages<LinkRow>((from, to) => {
    let query = supabase
      .from('webandsystem_hosting_projects')
      .select('website_profile_id,hosting_project_id,link_source')
      .order('website_profile_id', { ascending: true })
      .order('hosting_project_id', { ascending: true })
      .range(from, to);
    if (websiteId) query = query.eq('website_profile_id', websiteId);
    return query;
  });
}

export async function saveWebsiteHostingLinks(websiteId: string, hostingProjectIds: string[]): Promise<void> {
  const next = [...new Set(hostingProjectIds.filter(Boolean))];
  const existing = await fetchWebsiteHostingLinks(websiteId);
  const existingIds = new Set(existing.map((row) => row.hosting_project_id));
  const nextIds = new Set(next);
  const toDelete = existing.filter((row) => !nextIds.has(row.hosting_project_id)).map((row) => row.hosting_project_id);
  const toInsert = next.filter((id) => !existingIds.has(id));

  if (toDelete.length > 0) {
    const { error } = await supabase
      .from('webandsystem_hosting_projects')
      .delete()
      .eq('website_profile_id', websiteId)
      .in('hosting_project_id', toDelete);
    if (error) throw new HostingUsageError('save_failed', error.message);
  }
  if (toInsert.length > 0) {
    const { error } = await supabase.from('webandsystem_hosting_projects').insert(
      toInsert.map((hostingProjectId) => ({
        website_profile_id: websiteId,
        hosting_project_id: hostingProjectId,
        link_source: 'manual',
      })),
    );
    if (error) throw new HostingUsageError('save_failed', error.message);
  }
}

export async function fetchLastSuccessfulHostingSync(): Promise<{ finishedAt: string | null; warnings: string[] }> {
  const { data, error } = await supabase
    .from('hosting_sync_runs')
    .select('finished_at,warnings,status')
    .eq('status', 'success')
    .order('finished_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new HostingUsageError('load_failed', error.message);
  return {
    finishedAt: data?.finished_at || null,
    warnings: Array.isArray(data?.warnings) ? data.warnings.map(String) : [],
  };
}

export async function fetchUsageDashboardFromWarehouse(period: UsagePeriod): Promise<UsageDashboardData> {
  const range = resolveUsageRange(period);
  const [projects, dailyCosts, lastSync] = await Promise.all([
    fetchAllPages<ProjectRow>((from, to) =>
      supabase
        .from('hosting_projects')
        .select('id,provider,external_id,name,region,cost_kind,api_requests_7d,detail,is_active')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    fetchAllPages<DailyRow>((from, to) =>
      supabase
        .from('hosting_project_daily_costs')
        .select('hosting_project_id,cost_date,cost_usd,cost_kind,services,transactional_sent,marketing_sent,received_count')
        .gte('cost_date', range.dates[0])
        .lte('cost_date', range.dates[range.dates.length - 1])
        .order('hosting_project_id', { ascending: true })
        .order('cost_date', { ascending: true })
        .range(from, to),
    ),
    fetchLastSuccessfulHostingSync(),
  ]);
  const warnings = [...lastSync.warnings];
  if (!lastSync.finishedAt) warnings.push('尚未同步託管用量。請先執行同步。');
  return buildUsageDashboardFromWarehouse({
    range,
    generatedAt: lastSync.finishedAt || new Date().toISOString(),
    projects: projects.map(mapProject),
    dailyCosts: dailyCosts.map(mapDaily),
    warnings,
  });
}

export async function fetchWebsiteHostingUsage(websiteId: string, period: UsagePeriod) {
  const dashboard = await fetchUsageDashboardFromWarehouse(period);
  const links = await fetchWebsiteHostingLinks();
  const linkedIds = new Set(
    links.filter((row) => row.website_profile_id === websiteId).map((row) => row.hosting_project_id),
  );
  const projects = dashboard.projects.filter((row) => linkedIds.has(row.id));
  const range = resolveUsageRange(period);
  const dailyCosts = await fetchAllPages<DailyRow>((from, to) =>
    supabase
      .from('hosting_project_daily_costs')
      .select('hosting_project_id,cost_date,cost_usd,cost_kind,services,transactional_sent,marketing_sent,received_count')
      .gte('cost_date', range.dates[0])
      .lte('cost_date', range.dates[range.dates.length - 1])
      .order('hosting_project_id', { ascending: true })
      .order('cost_date', { ascending: true })
      .range(from, to),
  );
  const mappedDaily = dailyCosts.map(mapDaily);
  const summary = sumLinkedHostingCost({
    websiteId,
    links: links.map((row) => ({
      websiteProfileId: row.website_profile_id,
      hostingProjectId: row.hosting_project_id,
    })),
    dailyCosts: mappedDaily,
    dates: range.dates,
  });
  const vercel = new Map<string, number>();
  const supabaseCosts = new Map<string, number>();
  const resendCosts = new Map<string, number>();
  for (const row of mappedDaily) {
    if (!linkedIds.has(row.hostingProjectId) || !range.dates.includes(row.costDate)) continue;
    const project = projects.find((item) => item.id === row.hostingProjectId);
    if (project?.platform === 'Supabase') supabaseCosts.set(row.costDate, (supabaseCosts.get(row.costDate) || 0) + row.costUsd);
    else if (project?.platform === 'Resend') resendCosts.set(row.costDate, (resendCosts.get(row.costDate) || 0) + row.costUsd);
    else vercel.set(row.costDate, (vercel.get(row.costDate) || 0) + row.costUsd);
  }
  return {
    dashboard,
    projects,
    summary,
    range,
    trend: range.dates.map((date) => ({
      date: date.slice(5),
      vercelUsd: vercel.get(date) || 0,
      supabaseEstimatedUsd: supabaseCosts.get(date) || 0,
      resendEstimatedUsd: resendCosts.get(date) || 0,
    })),
  };
}

export async function fetchWebsiteListHostingCosts() {
  const range = resolveUsageRange('30d');
  const [links, dailyCosts] = await Promise.all([
    fetchWebsiteHostingLinks(),
    fetchAllPages<DailyRow>((from, to) =>
      supabase
        .from('hosting_project_daily_costs')
        .select('hosting_project_id,cost_date,cost_usd,cost_kind,services,transactional_sent,marketing_sent,received_count')
        .gte('cost_date', range.dates[0])
        .lte('cost_date', range.dates[range.dates.length - 1])
        .order('hosting_project_id', { ascending: true })
        .order('cost_date', { ascending: true })
        .range(from, to),
    ),
  ]);
  const mappedLinks = links.map((row) => ({
    websiteProfileId: row.website_profile_id,
    hostingProjectId: row.hosting_project_id,
  }));
  const mappedDaily = dailyCosts.map(mapDaily);
  const websiteIds = [...new Set(mappedLinks.map((row) => row.websiteProfileId))];
  const byWebsiteId = new Map<string, { costUsd: number; linkedCount: number; shared: boolean }>();
  for (const websiteId of websiteIds) {
    byWebsiteId.set(websiteId, sumLinkedHostingCost({
      websiteId,
      links: mappedLinks,
      dailyCosts: mappedDaily,
      dates: range.dates,
    }));
  }
  return byWebsiteId;
}

async function invokeSync(trigger: 'manual' | 'stale') {
  const { data, error } = await supabase.functions.invoke('sync-hosting-usage', {
    body: { trigger, backfillLinks: true },
  });
  if (error) {
    const context = (error as { context?: Response }).context;
    if (context) {
      try {
        const payload = await context.json() as { error?: string; code?: string };
        if (payload?.error) throw new HostingUsageError(payload.code || 'sync_failed', payload.error);
      } catch (cause) {
        if (cause instanceof HostingUsageError) throw cause;
      }
    }
    const message = error.message || '無法同步用量';
    if (/404|not found/i.test(message)) {
      throw new HostingUsageError('not_deployed', '用量同步服務尚未部署（sync-hosting-usage）');
    }
    throw new HostingUsageError('network_error', message);
  }
  const payload = data as { ok?: boolean; error?: string; code?: string } | null;
  if (payload && payload.ok === false) {
    throw new HostingUsageError(payload.code || 'sync_failed', payload.error || '無法同步用量');
  }
  return data;
}

export async function syncHostingUsageNow() {
  return invokeSync('manual');
}

export async function syncHostingUsageIfStale() {
  const last = await fetchLastSuccessfulHostingSync();
  if (!isHostingSyncStale(last.finishedAt)) return { synced: false, last };
  await invokeSync('stale');
  return { synced: true, last: await fetchLastSuccessfulHostingSync() };
}
