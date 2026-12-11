import type { ToolsCenterLifecycleStatus } from '../components/tools-center/toolsCenterCatalogMeta';

/**
 * 工具中心主畫面篩選列的純邏輯。
 *
 * 生命週期狀態（互斥單選）與 AI 能力（獨立開關）是兩個維度，
 * 這裡一律用 AND 交集；排序只在 UI 提供，不改變集合。
 */

export type ToolsCenterStatusFilter = 'all' | ToolsCenterLifecycleStatus;
export type ToolsCenterSort = 'default' | 'newest' | 'name';

export interface ToolsCenterStatusOption {
  value: ToolsCenterStatusFilter;
  label: string;
}

export const TOOLS_CENTER_STATUS_OPTIONS: readonly ToolsCenterStatusOption[] = [
  { value: 'all', label: '全部狀態' },
  { value: 'live', label: '已上線' },
  { value: 'new', label: '新上架' },
  { value: 'demo', label: 'Demo' },
];

export interface ToolsCenterSortOption {
  value: ToolsCenterSort;
  label: string;
}

export const TOOLS_CENTER_SORT_OPTIONS: readonly ToolsCenterSortOption[] = [
  { value: 'default', label: '預設排序' },
  { value: 'newest', label: '最新上架' },
  { value: 'name', label: '名稱 A–Z' },
];

/** 排序選單只在工具數超過這個值時才出現（設計書 §4.2）。 */
export const TOOLS_CENTER_SORT_THRESHOLD = 12;

export interface FilterableTool {
  id: string;
  label: string;
  meta: {
    subtitle: string;
    description: string;
    status: ToolsCenterLifecycleStatus;
    ai: boolean;
    updatedAt: string;
  };
}

export interface ToolsCenterFilterState {
  /** 已去空白並轉小寫的關鍵字。 */
  query: string;
  status: ToolsCenterStatusFilter;
  aiOnly: boolean;
}

export const EMPTY_FILTERS: ToolsCenterFilterState = { query: '', status: 'all', aiOnly: false };

export function matchesFilters(
  tool: FilterableTool,
  filters: ToolsCenterFilterState,
  /** 額外可被關鍵字命中的文字，例如所屬分類的名稱與說明。 */
  extraText = '',
): boolean {
  if (filters.status !== 'all' && tool.meta.status !== filters.status) return false;
  if (filters.aiOnly && !tool.meta.ai) return false;
  if (!filters.query) return true;
  return [tool.label, tool.meta.subtitle, tool.meta.description, extraText]
    .join(' ')
    .toLowerCase()
    .includes(filters.query);
}

export function sortTools<T extends FilterableTool>(tools: readonly T[], sort: ToolsCenterSort): T[] {
  if (sort === 'default') return [...tools];
  const sorted = [...tools];
  if (sort === 'newest') {
    sorted.sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt));
    return sorted;
  }
  sorted.sort((a, b) => a.label.localeCompare(b.label, 'zh-Hant'));
  return sorted;
}

export function filterTools<T extends FilterableTool>(
  tools: readonly T[],
  filters: ToolsCenterFilterState,
  sort: ToolsCenterSort = 'default',
  extraText = '',
): T[] {
  return sortTools(
    tools.filter((tool) => matchesFilters(tool, filters, extraText)),
    sort,
  );
}

/** 狀態膠囊上的數字：依目前場景計算，不受已選篩選條件影響。 */
export function countByStatus(tools: readonly FilterableTool[]): Record<ToolsCenterStatusFilter, number> {
  const counts: Record<ToolsCenterStatusFilter, number> = { all: tools.length, live: 0, new: 0, demo: 0 };
  for (const tool of tools) counts[tool.meta.status] += 1;
  return counts;
}

export function isFilterActive(filters: ToolsCenterFilterState): boolean {
  return filters.status !== 'all' || filters.aiOnly || filters.query !== '';
}

export function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase();
}
