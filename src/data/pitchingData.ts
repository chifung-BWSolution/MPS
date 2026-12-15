/**
 * Pitching Records Data & Types
 */

import type { MediaPublication } from '@/lib/mediaPublications';
import type { ProjectSla } from '@/lib/projectSla';
import type { ServicePeriods } from '@/lib/servicePeriods';

export type PitchingStatus = 'initial' | 'following_up' | 'confirmed' | 'closed';

export type PitchingProjectType = 'bwl_event' | 'bwt_web' | 'bwt_system' | 'bwg_gift';

export const PITCHING_PROJECT_TYPE_OPTIONS: { id: PitchingProjectType; label: string }[] = [
  { id: 'bwl_event', label: 'BWL 活動報價' },
  { id: 'bwt_web', label: 'BWT-網頁' },
  { id: 'bwt_system', label: 'BWT-系統' },
  { id: 'bwg_gift', label: 'BWG-禮品' },
];

export interface PitchingFollowUp {
  id: string;
  date: string;
  content: string;
  result: string;
  createdBy: string;
}

/** Expense line item on Pitching budget tab. */
export interface PitchingExpenseItem {
  id: string;
  name: string;
  amount: number;
  currency: string;
  notes?: string;
  /** 報價帶入為 quote；舊資料沒有此欄時當作手動。 */
  source?: 'manual' | 'quote';
  quote_ref?: string;
}

/** 提案項目明細的來源：PM 手動輸入，或由 AI 助手生成。 */
export type PitchingQuoteItemSource = 'manual' | 'ai_assistant';

/** 報價種類：活動報價（event_quotes）與開發報價（web_quotes）。 */
export type PitchingQuoteKind = 'event' | 'web';

/**
 * 提案項目明細（quotation_client_project.quote_items）。
 * 開報價單時折算成報價單 items：price = quantity × unit_price。
 */
export interface PitchingQuoteItem {
  name: string;
  description?: string;
  /** 項目分類，開報價單時對應報價單 items[].category。 */
  category?: string;
  quantity: number;
  unit?: string;
  unit_price: number;
  source: PitchingQuoteItemSource;
}

/**
 * 提案項目明細守衛：接受 jsonb 陣列或 JSON 字串，任何形狀錯誤都回落到安全值。
 * 缺 name 的項目直接丟棄；數量與單價非有限數字時當 0。
 */
export function parseQuoteItems(raw: unknown): PitchingQuoteItem[] {
  if (raw == null) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  } else {
    return [];
  }

  const items: PitchingQuoteItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name) continue;
    const quantity = Number(row.quantity);
    const unitPrice = Number(row.unit_price);
    const description = typeof row.description === 'string' ? row.description : undefined;
    const unit = typeof row.unit === 'string' ? row.unit : undefined;
    const category = typeof row.category === 'string' ? row.category : undefined;
    items.push({
      name,
      ...(description?.trim() ? { description } : {}),
      ...(category?.trim() ? { category } : {}),
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
      ...(unit?.trim() ? { unit } : {}),
      unit_price: Number.isFinite(unitPrice) && unitPrice > 0 ? unitPrice : 0,
      source: row.source === 'ai_assistant' ? 'ai_assistant' : 'manual',
    });
  }
  return items;
}

/** 單項小計，四捨五入到整數（報價單金額一律整數）。 */
export function quoteItemSubtotal(item: Pick<PitchingQuoteItem, 'quantity' | 'unit_price'>): number {
  return Math.round(item.quantity * item.unit_price);
}

/**
 * 人工鎖定欄位守衛：接受 jsonb 陣列或 JSON 字串，只留非空字串並去重。
 */
export function parseUserEditedFields(raw: unknown): string[] {
  if (raw == null) return [];
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  } else {
    return [];
  }
  const seen = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (key) seen.add(key);
  }
  return [...seen];
}

/** 把新欄位併入既有人工鎖定清單。 */
export function withUserEditedFields(
  existing: readonly string[] | null | undefined,
  added: readonly string[],
): string[] {
  const next = new Set((existing ?? []).filter(Boolean));
  for (const key of added) {
    const trimmed = key.trim();
    if (trimmed) next.add(trimmed);
  }
  return [...next];
}

/** 項目明細合計。 */
export function quoteItemsTotal(items: readonly PitchingQuoteItem[]): number {
  return items.reduce((sum, item) => sum + quoteItemSubtotal(item), 0);
}


export interface PitchingRecord {
  id: string;
  pitchingId: string;
  clientName: string;
  clientId?: string;
  displayName: string;
  /** Resolved from quotation_client_list via client_id (not stored on the project row). */
  companyNameEn?: string;
  /** Resolved from quotation_client_list via client_id (not stored on the project row). */
  companyNameZh?: string;
  inquiryDate: string;
  /** Contract signed date (簽約日期). */
  signedDate?: string;
  /** Project handover / delivery date (交付日期). */
  handoverDate?: string;
  /** Contract period start (合約開始日期). */
  contractStartDate?: string;
  /** Contract period end (合約結束日期). */
  contractEndDate?: string;
  /**
   * Named period ranges for 系統開發管理 (可修改期 / 測試期 / 保養期 and future keys).
   * Stored as quotation_client_project.service_periods.
   */
  servicePeriods?: ServicePeriods;
  description?: string;
  /** quotation_project_types.id */
  projectTypeId?: string;
  /** 活動時間，自由文字（例：18:00 - 22:30）；對應報價單 event_time。 */
  eventTime?: string;
  /** 活動地點／場地；對應報價單 event_venue。 */
  eventVenue?: string;
  /** 預計參與人數；對應報價單 attendees。 */
  estimatedPax?: number;
  /** 提案項目明細（含 AI 助手生成）；開報價單時預載入報價單項目表。 */
  quoteItems?: PitchingQuoteItem[];
  /**
   * 主要報價（Primary Quote）：Pitching 頂部財務卡片只同步這一筆。
   * kind + id 一起有值或一起為 undefined，undefined 代表未指定、前端回落最新一筆。
   */
  primaryQuoteKind?: PitchingQuoteKind;
  primaryQuoteId?: string;
  /** 人工編輯過的欄位名；AI 自動填表預設跳過這些欄位。 */
  userEditedFields?: string[];
  /** AI 自動填入但尚未人工確認的欄位名。 */
  aiSuggestedFields?: string[];
  asanaLink?: string;
  /**
   * 媒體發佈 links for BWL client projects.
   * Stored as quotation_client_project.media_publications.
   */
  mediaPublications?: MediaPublication[];
  /** Optional FK to webandsystem_list.id (client website / system). */
  webandsystemListId?: string;
  webandsystemName?: string;
  webandsystemDomainUrl?: string;
  asanaTaskGid?: string;
  asanaProjectGid?: string;
  asanaProjectName?: string;
  assignedPm: string;
  assignedPmName: string;
  /** UUID FK to staffs.id — canonical main PM. */
  mainPmId?: string;
  /** Resolved from staffs.display_name via main_pm_id. */
  mainPmName?: string;
  status: PitchingStatus;
  notes?: string;
  followUps: PitchingFollowUp[];
  linkedQuotationId?: string;
  linkedQuotationNumber?: string;
  lastFollowUpDate?: string;
  estimatedIncome?: number;
  estimatedExpenses?: PitchingExpenseItem[];
  /** Service level agreement JSON stored on quotation_client_project.sla */
  sla?: ProjectSla;
  createdAt: string;
  updatedAt: string;
  /** @deprecated legacy field */
  topic?: string;
  requirementSummary?: string;
  estimatedBudgetMin?: number;
  estimatedBudgetMax?: number;
  currency?: string;
  pitchDate?: string;
  nextAction?: string;
}

export const pitchingStatusConfig: Record<PitchingStatus, { label: string; color: string; bgColor: string }> = {
  initial: { label: '初步提案', color: 'text-blue-700', bgColor: 'bg-blue-50' },
  following_up: { label: '跟進中', color: 'text-amber-700', bgColor: 'bg-amber-50' },
  confirmed: { label: '確認項目', color: 'text-teal-700', bgColor: 'bg-teal-50' },
  closed: { label: '已結案', color: 'text-slate-600', bgColor: 'bg-slate-100' },
};

export const PITCHING_STATUS_OPTIONS: PitchingStatus[] = [
  'initial',
  'following_up',
  'confirmed',
  'closed',
];

/** Pitching list status filter — confirmed lives on /projects, not /pitching. */
export const PITCHING_LIST_STATUS_OPTIONS: Exclude<PitchingStatus, 'confirmed'>[] = [
  'initial',
  'following_up',
  'closed',
];

export type PitchingStatusFilter = 'all' | (typeof PITCHING_LIST_STATUS_OPTIONS)[number];

export const DEFAULT_PITCHING_STATUS_FILTER: PitchingStatusFilter = 'all';

export function isPitchingStatusFilter(value: string): value is PitchingStatusFilter {
  return value === 'all' || (PITCHING_LIST_STATUS_OPTIONS as readonly string[]).includes(value);
}

export function matchesPitchingStatusFilter(
  status: PitchingStatus,
  statusFilter: PitchingStatusFilter,
): boolean {
  if (statusFilter === 'all') return true;
  return status === statusFilter;
}

/** Project pages list confirmed and closed rows from the same table as Pitching. */
export function isProjectPageRecord(
  record: Pick<PitchingRecord, 'status'>,
): boolean {
  return record.status === 'confirmed' || record.status === 'closed';
}

/** Project list 項目狀態: 已確認 is the default. */
export type ProjectPageStatusFilter = 'all' | 'confirmed' | 'closed';

export const DEFAULT_PROJECT_PAGE_STATUS_FILTER: ProjectPageStatusFilter = 'confirmed';

export function isProjectPageStatusFilter(value: string): value is ProjectPageStatusFilter {
  return value === 'all' || value === 'confirmed' || value === 'closed';
}

/** 所有狀態 is confirmed or closed. Other values match that status only. */
export function matchesProjectPageStatusFilter(
  status: PitchingStatus,
  statusFilter: ProjectPageStatusFilter,
): boolean {
  if (status !== 'confirmed' && status !== 'closed') return false;
  if (statusFilter === 'all') return true;
  return status === statusFilter;
}

/** Days from enquiry date until follow-up deadline (45-day window). */
export const PITCHING_FOLLOW_UP_DAYS = 45;

/** Normalize a DB / form date to YYYY-MM-DD, or undefined when empty. */
export function optionalIsoDate(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const iso = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : undefined;
}

/** Local calendar YYYY-MM-DD (browser / host timezone, not UTC). */
export function localTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Signed calendar-day difference (`to - from`) for YYYY-MM-DD dates. */
export function calendarDaysBetween(fromIso: string, toIso: string): number | null {
  const from = optionalIsoDate(fromIso);
  const to = optionalIsoDate(toIso);
  if (!from || !to) return null;
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/**
 * Days left in the 45-day follow-up window: `45 - (asOf - 查詢日期)`.
 * Future inquiry dates yield more than 45. Status is ignored — only a missing
 * or invalid inquiry date returns null (shown as —).
 */
export function calcRemainingDays(
  inquiryDate: string,
  _status?: PitchingStatus,
  asOfDate: string = localTodayIso(),
): number | null {
  const elapsed = calendarDaysBetween(inquiryDate, asOfDate);
  if (elapsed == null) return null;
  return PITCHING_FOLLOW_UP_DAYS - elapsed;
}

/** Label when the 45-day follow-up window has elapsed. */
export const PITCHING_EXPIRED_LABEL = '未中標';

/** Display remaining days, or 未中標 after the 45-day window. */
export function formatPitchingRemainingDays(days: number | null): string {
  if (days == null) return '—';
  if (days <= 0) return PITCHING_EXPIRED_LABEL;
  return `${days} 天`;
}

export type PitchingRemainingDaysTone = 'empty' | 'grey' | 'green' | 'yellow' | 'orange' | 'red';

export const pitchingRemainingDaysToneClass: Record<PitchingRemainingDaysTone, string> = {
  empty: 'text-muted-foreground',
  grey: 'text-slate-400',
  green: 'text-emerald-600 font-medium',
  yellow: 'text-yellow-600 font-medium',
  orange: 'text-orange-600 font-medium',
  red: 'text-rose-600 font-medium',
};

/**
 * 剩餘天數 color: 1-7 green, 8-14 yellow, 15-28 orange, 29-45 red,
 * 未中標 grey. Day 14 stays yellow; orange starts at 15.
 */
export function pitchingRemainingDaysTone(days: number | null): PitchingRemainingDaysTone {
  if (days == null) return 'empty';
  if (days <= 0) return 'grey';
  if (days <= 7) return 'green';
  if (days <= 14) return 'yellow';
  if (days <= 28) return 'orange';
  return 'red';
}

export function isPitchingFollowUpExpired(
  inquiryDate: string,
  asOfDate: string = localTodayIso(),
): boolean {
  const days = calcRemainingDays(inquiryDate, undefined, asOfDate);
  return days != null && days <= 0;
}

/** Pitching / Asana-pending 狀態 filter. */
export type PitchingDealFilter = 'all' | 'hide_failed' | 'show_failed';

export const DEFAULT_PITCHING_DEAL_FILTER: PitchingDealFilter = 'hide_failed';

export function isPitchingDealFilter(value: string): value is PitchingDealFilter {
  return value === 'all' || value === 'hide_failed' || value === 'show_failed';
}

export function isFailedDeal(
  status: PitchingStatus,
  inquiryDate: string,
  asOfDate?: string,
): boolean {
  if (status !== 'initial' && status !== 'closed') return false;
  return isPitchingFollowUpExpired(inquiryDate, asOfDate);
}

/**
 * 全部狀態: hide confirmed.
 * 隱藏未能成交: hide confirmed and hide expired initial/closed.
 * 顯示未能成交: only expired initial/closed.
 */
export function matchesPitchingDealFilter(
  status: PitchingStatus,
  inquiryDate: string,
  dealFilter: PitchingDealFilter,
  asOfDate?: string,
): boolean {
  const expired = isPitchingFollowUpExpired(inquiryDate, asOfDate);
  if (dealFilter === 'show_failed') {
    return (status === 'initial' || status === 'closed') && expired;
  }
  if (status === 'confirmed') return false;
  if (dealFilter === 'hide_failed' && (status === 'initial' || status === 'closed') && expired) {
    return false;
  }
  return true;
}

export type PitchingListCardCounts = {
  total: number;
  initial: number;
  followingUp: number;
  failed: number;
};

/**
 * /pitching metric cards.
 * `visible` is the current list (search, type, status, and the 未能成交 dropdown).
 * `dealScope` is that list before the 未能成交 dropdown, so 未中標 can apply 顯示未能成交.
 */
export function pitchingListCardCounts(
  visible: ReadonlyArray<Pick<PitchingRecord, 'status'>>,
  dealScope: ReadonlyArray<Pick<PitchingRecord, 'status' | 'inquiryDate'>>,
  asOfDate?: string,
): PitchingListCardCounts {
  return {
    total: visible.length,
    initial: visible.filter((row) => row.status === 'initial').length,
    followingUp: visible.filter((row) => row.status === 'following_up').length,
    failed: dealScope.filter((row) =>
      matchesPitchingDealFilter(row.status, row.inquiryDate, 'show_failed', asOfDate),
    ).length,
  };
}

/** Confirmed-project timeline vs 簽約日期 / 交付日期. */
export type ClientProjectProgress = 'pending' | 'in_progress' | 'completed';

export const clientProjectProgressConfig: Record<
  ClientProjectProgress,
  { label: string; color: string; bgColor: string }
> = {
  pending: { label: '待開始', color: 'text-amber-700', bgColor: 'bg-amber-50' },
  in_progress: { label: '進行中', color: 'text-blue-700', bgColor: 'bg-blue-50' },
  completed: { label: '已完成', color: 'text-emerald-700', bgColor: 'bg-emerald-50' },
};

/**
 * Progress for a confirmed client project:
 * - current < start (簽約日期): 待開始
 * - start <= current <= handover: 進行中
 * - handover < current: 已完成
 * Missing or invalid dates return null (shown as —).
 */
export function calcClientProjectProgress(
  startDate: string | undefined,
  handoverDate: string | undefined,
  asOfDate: string = localTodayIso(),
): ClientProjectProgress | null {
  const start = optionalIsoDate(startDate);
  const handover = optionalIsoDate(handoverDate);
  const today = optionalIsoDate(asOfDate);
  if (!start || !handover || !today) return null;
  if (today < start) return 'pending';
  if (today > handover) return 'completed';
  return 'in_progress';
}

/**
 * 項目進度 column on /projects.
 * Only confirmed rows use 簽約日期 / 交付日期. Other statuses are not a progress bucket.
 */
export function clientProjectColumnProgress(
  status: PitchingStatus,
  startDate: string | undefined,
  handoverDate: string | undefined,
  asOfDate?: string,
): ClientProjectProgress | null {
  if (status !== 'confirmed') return null;
  return calcClientProjectProgress(startDate, handoverDate, asOfDate);
}

export type ProjectListCardCounts = {
  total: number;
  pending: number;
  inProgress: number;
  completed: number;
};

/** /projects metric cards, counted from the current list with 項目進度 column logic. */
export function projectListCardCounts(
  visible: ReadonlyArray<Pick<PitchingRecord, 'status' | 'signedDate' | 'handoverDate'>>,
  asOfDate?: string,
): ProjectListCardCounts {
  const counts: ProjectListCardCounts = {
    total: visible.length,
    pending: 0,
    inProgress: 0,
    completed: 0,
  };
  for (const row of visible) {
    const progress = clientProjectColumnProgress(row.status, row.signedDate, row.handoverDate, asOfDate);
    if (progress === 'pending') counts.pending += 1;
    else if (progress === 'in_progress') counts.inProgress += 1;
    else if (progress === 'completed') counts.completed += 1;
  }
  return counts;
}

export type ClientProjectProgressFilter = 'all' | ClientProjectProgress;

export const DEFAULT_CLIENT_PROJECT_PROGRESS_FILTER: ClientProjectProgressFilter = 'all';

export function isClientProjectProgressFilter(value: string): value is ClientProjectProgressFilter {
  return value === 'all' || value === 'pending' || value === 'in_progress' || value === 'completed';
}

export function matchesClientProjectProgressFilter(
  startDate: string | undefined,
  handoverDate: string | undefined,
  progressFilter: ClientProjectProgressFilter,
  asOfDate?: string,
): boolean {
  if (progressFilter === 'all') return true;
  return calcClientProjectProgress(startDate, handoverDate, asOfDate) === progressFilter;
}

export function formatMainPmName(record: Pick<PitchingRecord, 'mainPmName'>): string {
  return record.mainPmName?.trim() || '—';
}

export function formatRelatedClientName(record: Pick<PitchingRecord, 'clientName'>): string {
  const name = record.clientName?.trim();
  return !name || name === '—' ? '—' : name;
}

/** Stored customer label, or empty when the project has no customer. */
export function storedPitchingClientName(clientName: string | undefined): string {
  const name = clientName?.trim();
  return !name || name === '—' ? '' : name;
}

export type PitchingClientOptionRef = {
  value: string;
  label: string;
};

/**
 * Customer picker value for a client project / pitching row.
 * Only a real `client_id` that exists in 客戶列表 counts. Name-only matches are
 * ignored — leftover `client_name` / backfilled FKs often copy the project title
 * and would otherwise look like a selected customer.
 */
export function resolvePitchingFormClient(
  record: Pick<PitchingRecord, 'clientId' | 'clientName'>,
  clientOptions: PitchingClientOptionRef[],
): { clientId: string; clientName: string } {
  const clientId = record.clientId?.trim() ?? '';
  const storedName = storedPitchingClientName(record.clientName);
  if (!clientId || !storedName) {
    return { clientId: '', clientName: '' };
  }
  const matched = clientOptions.find((c) => c.value === clientId);
  if (!matched) {
    return { clientId: '', clientName: '' };
  }
  return { clientId: matched.value, clientName: matched.label };
}

let projectTypeLabelOverrides: { id: string; label: string }[] = [];
let projectTypeWebsiteRefs = new Set<string>(['bwt_web', 'bwt_system']);

/** Labels from quotation_project_types, used when the lookup table has loaded. */
export function setProjectTypeLabelOverrides(options: { id: string; label: string }[]) {
  projectTypeLabelOverrides = options;
}

export function setProjectTypeWebsiteRefs(refs: readonly string[]) {
  projectTypeWebsiteRefs = new Set(refs.length ? refs : ['bwt_web', 'bwt_system']);
}

function projectTypeRefs(value: string | readonly string[] | null | undefined): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  const single = String(value).trim();
  return single ? [single] : [];
}

export function formatProjectTypes(value: string | readonly string[] | null | undefined): string {
  const refs = projectTypeRefs(value);
  if (!refs.length) return '—';
  const options = projectTypeLabelOverrides.length ? projectTypeLabelOverrides : PITCHING_PROJECT_TYPE_OPTIONS;
  return refs
    .map((ref) => options.find((option) => option.id === ref)?.label ?? ref)
    .join('、');
}

/** Website/system picker is only relevant for BWT-網頁 or BWT-系統. */
export function projectTypesNeedWebsiteLink(
  value: string | readonly string[] | null | undefined,
): boolean {
  return projectTypeRefs(value).some((ref) => projectTypeWebsiteRefs.has(ref));
}

/** Filter records by selected project type id/code (or all). */
export function matchesProjectTypeFilter(
  value: string | readonly string[] | null | undefined,
  filter: string,
): boolean {
  if (filter === 'all') return true;
  return projectTypeRefs(value).includes(filter);
}

/** Pitching estimated income / expense amounts are always stored and shown as HKD. */
export const PITCHING_CURRENCY = 'HKD';

export type PitchingCodePrefix = 'BWT-S' | 'BWL-E' | 'BWG-G' | 'BWT-W';

/** Assigned pitching_code shape, e.g. BWT-S26-001. */
export const PITCHING_CODE_PATTERN = /^(BWT-S|BWT-W|BWL-E|BWG-G)\d{2}-\d{3}$/;

/**
 * Prefix from stored project types (source of truth, ignore title):
 * bwt_system → BWT-S, else bwl_event → BWL-E, else bwg_gift → BWG-G, else BWT-W.
 */
export function pitchingCodePrefix(
  types: readonly string[] | null | undefined,
): PitchingCodePrefix {
  const list = types ?? [];
  if (list.includes('bwt_system')) return 'BWT-S';
  if (list.includes('bwl_event')) return 'BWL-E';
  if (list.includes('bwg_gift')) return 'BWG-G';
  return 'BWT-W';
}

/**
 * Two-digit financial year from inquiry date.
 * 1/4/2026–31/3/2027 = 26; 1/4/2027–31/3/2028 = 27.
 */
export function pitchingCodeFinancialYear(inquiryDate: string): number | null {
  const iso = optionalIsoDate(inquiryDate);
  if (!iso) return null;
  const [year, month] = iso.split('-').map(Number);
  if (!year || !month) return null;
  return month >= 4 ? year % 100 : (year - 1) % 100;
}

export function formatPitchingCode(
  prefix: PitchingCodePrefix,
  fy: number,
  seq: number,
): string {
  return `${prefix}${String(fy).padStart(2, '0')}-${String(seq).padStart(3, '0')}`;
}

/** Client options for pitching forms (shared with CRM sample data). */
export const pitchingClientOptions = [
  { id: '1', name: '新創科技有限公司' },
  { id: '2', name: '美酒莊園' },
  { id: '3', name: '綠色生活集團' },
  { id: '4', name: '運動達人' },
  { id: '5', name: '食工坊' },
  { id: '6', name: '設計中心' },
  { id: '7', name: '恒生銀行' },
  { id: '8', name: '太古地產' },
  { id: '9', name: '周大福珠寶' },
  { id: '10', name: '國泰航空' },
];

export const pitchingRecords: PitchingRecord[] = [];
