import { linearSlope, type Ga4WebsiteTrafficSummary } from './ga4WebsiteListTraffic';
import type { ProjectCategoryType } from '../components/ui/project-category-badge';
import type { WebsiteProfileFull } from '../types/app';

export type WebsiteListSortKey =
  | 'name'
  | 'type'
  | 'category'
  | 'level'
  | 'platform'
  | 'company'
  | 'brand'
  | 'status'
  | 'traffic'
  | 'trend'
  | 'cost'
  | 'hours';

export type WebsiteListSortDir = 'asc' | 'desc';

export type WebsiteListSortContext = {
  trafficByWebsiteId: Map<string, Pick<Ga4WebsiteTrafficSummary, 'currentUsers' | 'dailyUsers'>>;
  hostingCostByWebsiteId: Map<string, { costUsd: number; linkedCount: number }>;
  projectCategoryOf: (site: WebsiteProfileFull) => {
    category: ProjectCategoryType;
    clientName?: string;
  };
};

const DESC_SORT_KEYS: ReadonlySet<WebsiteListSortKey> = new Set([
  'level',
  'traffic',
  'trend',
  'cost',
  'hours',
]);

const PROFILE_TYPE_LABEL: Record<string, string> = {
  website: '網站',
  system: '系統',
};

const CATEGORY_LABEL: Record<ProjectCategoryType, string> = {
  internal: '內部',
  client: '客戶',
  unknown: '未關聯項目',
};

const STATUS_LABEL: Record<string, string> = {
  development: '開發中',
  live: '已上線',
  maintenance: '維護中',
  archived: '已封存',
};

function compareText(a: string, b: string): number {
  return a.localeCompare(b, 'zh-Hant', { sensitivity: 'base', numeric: true });
}

function isEmptySortValue(value: string | number | null): boolean {
  return value == null || value === '';
}

export function defaultWebsiteListSortDir(key: WebsiteListSortKey): WebsiteListSortDir {
  return DESC_SORT_KEYS.has(key) ? 'desc' : 'asc';
}

export function nextWebsiteListSort(
  currentKey: WebsiteListSortKey,
  currentDir: WebsiteListSortDir,
  clickedKey: WebsiteListSortKey,
): { key: WebsiteListSortKey; dir: WebsiteListSortDir } {
  if (clickedKey === currentKey) {
    return { key: currentKey, dir: currentDir === 'asc' ? 'desc' : 'asc' };
  }
  return { key: clickedKey, dir: defaultWebsiteListSortDir(clickedKey) };
}

export function getWebsiteListSortValue(
  site: WebsiteProfileFull,
  key: WebsiteListSortKey,
  context: WebsiteListSortContext,
): string | number | null {
  switch (key) {
    case 'name':
      return site.websiteName?.trim() || site.domainUrl?.trim() || null;
    case 'type':
      return PROFILE_TYPE_LABEL[site.profileType || 'website'] || site.profileType || null;
    case 'category': {
      const { category, clientName } = context.projectCategoryOf(site);
      const label = CATEGORY_LABEL[category] || category;
      return clientName ? `${label} ${clientName}` : label;
    }
    case 'level':
      return site.level ?? null;
    case 'platform':
      return site.platform?.trim() || null;
    case 'company':
      return site.company?.trim() || null;
    case 'brand':
      return site.brand?.trim() || null;
    case 'status':
      return STATUS_LABEL[site.status] || site.status || null;
    case 'traffic': {
      const summary = context.trafficByWebsiteId.get(site.id);
      return summary ? summary.currentUsers : null;
    }
    case 'trend': {
      const summary = context.trafficByWebsiteId.get(site.id);
      if (!summary || !summary.dailyUsers.some((value) => value > 0)) return null;
      return linearSlope(summary.dailyUsers);
    }
    case 'cost': {
      const summary = context.hostingCostByWebsiteId.get(site.id);
      if (!summary || summary.linkedCount === 0) return null;
      return summary.costUsd;
    }
    case 'hours':
      return Number.isFinite(site.totalHours) ? site.totalHours : null;
  }
}

export function compareWebsiteListValues(
  a: string | number | null,
  b: string | number | null,
  dir: WebsiteListSortDir,
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const cmp =
    typeof a === 'number' && typeof b === 'number' ? a - b : compareText(String(a), String(b));
  return dir === 'asc' ? cmp : -cmp;
}

export function sortWebsiteList(
  sites: WebsiteProfileFull[],
  key: WebsiteListSortKey,
  dir: WebsiteListSortDir,
  context: WebsiteListSortContext,
): WebsiteProfileFull[] {
  return [...sites].sort((a, b) => {
    const cmp = compareWebsiteListValues(
      getWebsiteListSortValue(a, key, context),
      getWebsiteListSortValue(b, key, context),
      dir,
    );
    if (cmp !== 0) return cmp;
    const nameCmp = compareText(a.websiteName || '', b.websiteName || '');
    if (nameCmp !== 0) return nameCmp;
    return compareText(a.id, b.id);
  });
}
