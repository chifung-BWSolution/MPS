export interface KolWorkflowRow {
  primary_category?: string | null;
  lifecycle_status?: string | null;
}

export type KolPrimaryCategory = 'food' | 'beauty' | 'both' | 'other';
export type KolLifecycleStatus = 'unprocessed' | 'shortlist' | 'meeting' | 'cooperated' | 'star';
export type KolWorkflowView =
  | 'all'
  | 'food'
  | 'beauty'
  | 'new-beauty'
  | 'shortlist'
  | 'meeting'
  | 'cooperated'
  | 'star';

export const LIFECYCLE_LABELS: Record<KolLifecycleStatus, string> = {
  unprocessed: '未處理',
  shortlist: '候選',
  meeting: '約見中',
  cooperated: '已合作',
  star: '星級',
};

export const CATEGORY_LABELS: Record<KolPrimaryCategory, string> = {
  food: '美食',
  beauty: '美容',
  both: '美食+美容',
  other: '其他',
};

/** Card/detail badge: use DB category, contextual label when both food+beauty. */
export function categoryBadgeLabel(
  primaryCategory: string | null | undefined,
  workflowView?: KolWorkflowView
): string {
  const cat = (primaryCategory || 'other') as KolPrimaryCategory;
  if (cat === 'both') {
    if (workflowView === 'beauty') return '美容';
    if (workflowView === 'food') return '美食';
    return CATEGORY_LABELS.both;
  }
  return CATEGORY_LABELS[cat] ?? CATEGORY_LABELS.other;
}

// ---------------------------------------------------------------------
// 現代版面的「全部KOL」藥丸篩選
// ---------------------------------------------------------------------
//
// 側欄不再有 美食／美容／新美容 三個入口；改成一個「全部KOL」＋三組藥丸，
// 每組只表達一個維度（類型／來源／狀態），組內多選＝OR、跨組＝AND。
// 舊的四個 workflowView 保留給「經典」版面，行為完全不變。

/** 藥丸可選的類型；空選＝不限。'both' 的人會同時落在美食與美容之下。 */
export const KOL_PILL_CATEGORY_OPTIONS: KolPrimaryCategory[] = ['food', 'beauty', 'other'];

/** 藥丸可選的生命週期狀態；空選＝不限。 */
export const KOL_PILL_STATUS_OPTIONS: KolLifecycleStatus[] = [
  'unprocessed',
  'shortlist',
  'meeting',
  'cooperated',
  'star',
];

export interface KolPillFilters {
  /** 空陣列 = 不限類型（多選，組內 OR）。 */
  categories: KolPrimaryCategory[];
  /** true = 只看新美容（source_system = beauty18）。 */
  newBeautyOnly: boolean;
  /** 空陣列 = 不限狀態（多選，組內 OR）；預設只看未處理。 */
  statuses: KolLifecycleStatus[];
}

/** 進入現代「全部KOL」的預設：不限類型、不限來源、只看未處理。 */
export const DEFAULT_KOL_PILL_FILTERS: KolPillFilters = {
  categories: [],
  newBeautyOnly: false,
  statuses: ['unprocessed'],
};

/** 現代「全部KOL」的頁頭說明：含新美容，且預設只顯示未處理。 */
export const MODERN_ALL_VIEW_DESCRIPTION =
  '全量 KOL 資料庫，含新美容（beauty18）申請；預設只顯示未處理，可點藥丸放寬。';

export const NEW_BEAUTY_SOURCE_LABEL = '新美容';

/**
 * 藥丸篩選的比對。與 `matchesWorkflowView` 的分別：這裡不綁定視圖語意，
 * 三個維度各自獨立，而且「全部」真的是全部（含新美容）。
 */
export function matchesKolPillFilters(
  row: KolWorkflowRowWithSource,
  filters: KolPillFilters
): boolean {
  const cat = (row.primary_category || 'other') as KolPrimaryCategory;
  const status = (row.lifecycle_status || 'unprocessed') as KolLifecycleStatus;

  if (filters.categories.length > 0) {
    const hit = filters.categories.some((selected) => {
      if (selected === cat) return true;
      // 「美食+美容」的人同時算美食也算美容，沿用舊分類頁的歸類方式。
      if (cat === 'both' && (selected === 'food' || selected === 'beauty')) return true;
      return false;
    });
    if (!hit) return false;
  }

  if (filters.newBeautyOnly && row.source_system !== 'beauty18') return false;

  if (filters.statuses.length > 0 && !filters.statuses.includes(status)) {
    return false;
  }

  return true;
}

export const VIEW_META: Record<
  KolWorkflowView,
  { title: string; description: string }
> = {
  all: {
    title: '全部KOL',
    description: '全量 KOL 資料庫，含所有分類與狀態。',
  },
  food: {
    title: '美食KOL',
    description: '來自 Foodies／表單的美食類 KOL，狀態為未處理。',
  },
  beauty: {
    title: '美容KOL',
    description: '美麗事件 Beauty 類 KOL，狀態為未處理。',
  },
  'new-beauty': {
    title: '新美容KOL',
    description: 'Blog 主題或專長含 Beauty 的申請 KOL，狀態為未處理。',
  },
  shortlist: {
    title: '候選名單',
    description: '待篩選的潛在合作對象，可持續瀏覽與操作。',
  },
  meeting: {
    title: '預約見面',
    description: '正在安排或已安排見面的 KOL。',
  },
  cooperated: {
    title: '已合作 KOL',
    description: '記錄與 KOL 的合作項目、內容、平台與日期。',
  },
  star: {
    title: '星級藝人',
    description: '經評分認可、可跨團隊使用的 KOL。',
  },
};

export interface KolWorkflowRowWithSource extends KolWorkflowRow {
  source_system?: string | null;
}

/** Blog 主題或專長是否含 beauty（不分大小寫，含美麗／美容） */
export function rowHasBeautyKeyword(row: {
  blog_themes?: string[] | null;
  specialty?: string | null;
}): boolean {
  const pattern = /beauty|美麗|美容/i;
  const themes = row.blog_themes || [];
  if (themes.some((t) => pattern.test(t))) return true;
  return Boolean(row.specialty && pattern.test(row.specialty));
}

function rowHasFoodKeyword(row: {
  blog_themes?: string[] | null;
  specialty?: string | null;
}): boolean {
  const themes = row.blog_themes || [];
  if (themes.some((t) => /food|美食/i.test(t))) return true;
  return Boolean(row.specialty && /food|美食/i.test(row.specialty));
}

/** 依 Blog 主題／專長推導 primary_category */
export function resolvePrimaryCategoryFromThemes(row: {
  blog_themes?: string[] | null;
  specialty?: string | null;
}): KolPrimaryCategory {
  const hasBeauty = rowHasBeautyKeyword(row);
  const hasFood = rowHasFoodKeyword(row);
  if (hasFood && hasBeauty) return 'both';
  if (hasBeauty) return 'beauty';
  if (hasFood) return 'food';
  return 'other';
}

/** KOL 申請批核寫入 kol_profile 時的 source_system */
export function resolveSourceSystemFromApply(row: {
  blog_themes?: string[] | null;
  specialty?: string | null;
}): 'beauty18' | 'emailmeform' {
  return rowHasBeautyKeyword(row) ? 'beauty18' : 'emailmeform';
}

export function matchesWorkflowView(row: KolWorkflowRowWithSource, view: KolWorkflowView): boolean {
  const cat = (row.primary_category || 'other') as KolPrimaryCategory;
  const status = (row.lifecycle_status || 'unprocessed') as KolLifecycleStatus;
  const source = row.source_system || 'manual';

  const isNewBeauty = source === 'beauty18';

  switch (view) {
    case 'all':
      return !isNewBeauty;
    case 'food':
      return status === 'unprocessed' && (cat === 'food' || cat === 'both') && !isNewBeauty;
    case 'beauty':
      return status === 'unprocessed' && (cat === 'beauty' || cat === 'both') && !isNewBeauty;
    case 'new-beauty':
      return status === 'unprocessed' && isNewBeauty;
    case 'shortlist':
      return status === 'shortlist';
    case 'meeting':
      return status === 'meeting';
    case 'cooperated':
      return status === 'cooperated';
    case 'star':
      return status === 'star';
    default:
      return true;
  }
}

export type WorkflowAction =
  | { kind: 'shortlist' }
  | { kind: 'meeting' }
  | { kind: 'cooperated' }
  | { kind: 'star' }
  | { kind: 'back_shortlist' }
  | { kind: 'back_unprocessed' };

export const WORKFLOW_ACTION_LABELS: Record<WorkflowAction['kind'], string> = {
  shortlist: '加入候選',
  meeting: '安排約見',
  cooperated: '標記已合作',
  star: '升級星級',
  back_shortlist: '退回候選',
  back_unprocessed: '退回未處理',
};

export interface KolWorkflowRowFull extends KolWorkflowRow {
  lifecycle_status?: string | null;
  fee_standard?: string | null;
  recognized_at?: string | null;
  recognized_by?: string | null;
  shortlist_at?: string | null;
  meeting_at?: string | null;
  meeting_location?: string | null;
  meeting_notes?: string | null;
  meeting_status?: string | null;
  cooperated_at?: string | null;
}

export function availableWorkflowActions(row: KolWorkflowRowFull): WorkflowAction[] {
  const status = (row.lifecycle_status || 'unprocessed') as KolLifecycleStatus;

  switch (status) {
    case 'unprocessed':
      return [{ kind: 'shortlist' }];
    case 'shortlist':
      return [{ kind: 'meeting' }, { kind: 'cooperated' }, { kind: 'back_unprocessed' }];
    case 'meeting':
      return [
        { kind: 'cooperated' },
        { kind: 'star' },
        { kind: 'back_shortlist' },
      ];
    case 'cooperated':
      return [{ kind: 'star' }, { kind: 'back_shortlist' }];
    case 'star':
      return [{ kind: 'back_shortlist' }];
    default:
      return [];
  }
}

export function buildLifecyclePatch(
  action: WorkflowAction['kind'],
  extras?: { fee_standard?: string; recognized_by?: string }
): Record<string, unknown> {
  const now = new Date().toISOString();

  switch (action) {
    case 'shortlist':
      return { lifecycle_status: 'shortlist', shortlist_at: now };
    case 'meeting':
      return {
        lifecycle_status: 'meeting',
        meeting_status: 'pending',
        meeting_at: null,
      };
    case 'cooperated':
      return {
        lifecycle_status: 'cooperated',
        cooperated_at: now,
        meeting_status: 'completed',
      };
    case 'star':
      return {
        lifecycle_status: 'star',
        recognized_at: now,
        recognized_by: extras?.recognized_by || null,
        fee_standard: extras?.fee_standard || null,
      };
    case 'back_shortlist':
      return { lifecycle_status: 'shortlist' };
    case 'back_unprocessed':
      return { lifecycle_status: 'unprocessed' };
    default:
      return {};
  }
}
