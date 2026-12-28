/**
 * 「即將到期支出」／「應付未付」的 hash query 狀態。
 *
 * 篩選條件寫進網址（`#finance/due-soon?q=...&ptype=...&window=...`）有兩個目的：
 * 1. 供應商快速跳轉的 `returnTo` 能原封不動帶回原本的搜尋、項目類型與到期範圍。
 * 2. 重新整理、分享連結或上一頁都能回到同一組篩選。
 *
 * 只使用型別 import（Node 執行測試時會被抹除），讓這支 lib 可以獨立驗證。
 */

import type {
  DueSoonSortKey,
  DueSoonWindow,
  FinanceLedgerSortDir,
  LedgerDueFilter,
  PayableSortKey,
} from './financeLedgers';

export const DUE_SOON_HASH_PATH = 'finance/due-soon';
export const PAYABLES_HASH_PATH = 'finance/payables';

/** 與 `FINANCE_PROJECT_TYPE_OPTIONS` 的 key 保持一致。 */
export const FINANCE_PROJECT_TYPE_KEYS = [
  'bwg_gift',
  'bwl_brand',
  'bwl_event',
  'bwt_system',
  'bwt_web',
] as const;
export type FinanceProjectTypeFilter = 'all' | (typeof FINANCE_PROJECT_TYPE_KEYS)[number];

/** 與 `EXPENSE_PAYMENT_STATUSES` 保持一致。 */
export const EXPENSE_STATUS_FILTER_VALUES = ['Pending Check', 'Paid', 'Not Paid'] as const;

const DUE_SOON_WINDOW_VALUES: readonly DueSoonWindow[] = ['overdue', '7', '30', 'all'];
const LEDGER_DUE_FILTER_VALUES: readonly LedgerDueFilter[] = ['all', 'overdue', 'not_overdue'];
const DUE_SOON_SORT_VALUES: readonly DueSoonSortKey[] = [
  'dueDate',
  'remainingDays',
  'projectName',
  'projectCode',
  'typeLabel',
  'supplierLabel',
  'billedAmount',
  'paymentAmount',
  'outstanding',
  'paymentStatus',
  'remarks',
];
const SORT_DIR_VALUES: readonly FinanceLedgerSortDir[] = ['asc', 'desc'];

export type DueSoonQuery = {
  /** 搜尋關鍵字（項目、供應商、備註…）。 */
  q: string;
  /** 項目類型篩選（`all` 表示全部）。 */
  ptype: FinanceProjectTypeFilter;
  window: DueSoonWindow;
  sort: DueSoonSortKey;
  dir: FinanceLedgerSortDir;
};

export type PayablesQuery = {
  q: string;
  ptype: FinanceProjectTypeFilter;
  /** 付款狀態；`all` 表示全部。 */
  status: 'all' | (typeof EXPENSE_STATUS_FILTER_VALUES)[number];
  due: LedgerDueFilter;
  sort: PayableSortKey;
  dir: FinanceLedgerSortDir;
};

export const DEFAULT_DUE_SOON_QUERY: DueSoonQuery = {
  q: '',
  ptype: 'all',
  window: '30',
  sort: 'dueDate',
  dir: 'asc',
};

export const DEFAULT_PAYABLES_QUERY: PayablesQuery = {
  q: '',
  ptype: 'all',
  status: 'all',
  due: 'all',
  sort: 'dueDate',
  dir: 'asc',
};

function oneOf<T extends string>(raw: string | null | undefined, values: readonly T[], fallback: T): T {
  const value = raw?.trim();
  if (!value) return fallback;
  return (values as readonly string[]).includes(value) ? (value as T) : fallback;
}

function projectTypeValue(raw: string | null | undefined): FinanceProjectTypeFilter {
  return oneOf<FinanceProjectTypeFilter>(raw, ['all', ...FINANCE_PROJECT_TYPE_KEYS], 'all');
}

export function parseDueSoonQuery(params: URLSearchParams): DueSoonQuery {
  return {
    q: params.get('q')?.trim() ?? '',
    ptype: projectTypeValue(params.get('ptype')),
    window: oneOf(params.get('window'), DUE_SOON_WINDOW_VALUES, DEFAULT_DUE_SOON_QUERY.window),
    sort: oneOf(params.get('sort'), DUE_SOON_SORT_VALUES, DEFAULT_DUE_SOON_QUERY.sort),
    dir: oneOf(params.get('dir'), SORT_DIR_VALUES, DEFAULT_DUE_SOON_QUERY.dir),
  };
}

export function parsePayablesQuery(params: URLSearchParams): PayablesQuery {
  return {
    q: params.get('q')?.trim() ?? '',
    ptype: projectTypeValue(params.get('ptype')),
    status: oneOf(params.get('status'), ['all', ...EXPENSE_STATUS_FILTER_VALUES], DEFAULT_PAYABLES_QUERY.status),
    due: oneOf(params.get('due'), LEDGER_DUE_FILTER_VALUES, DEFAULT_PAYABLES_QUERY.due),
    sort: oneOf(params.get('sort'), DUE_SOON_SORT_VALUES, DEFAULT_PAYABLES_QUERY.sort),
    dir: oneOf(params.get('dir'), SORT_DIR_VALUES, DEFAULT_PAYABLES_QUERY.dir),
  };
}

function setOrDelete(params: URLSearchParams, key: string, value: string | null): void {
  params.delete(key);
  if (value) params.set(key, value);
}

/** 預設值不寫進網址，讓一般瀏覽維持短網址。 */
export function writeDueSoonQueryParams(params: URLSearchParams, query: DueSoonQuery): void {
  setOrDelete(params, 'q', query.q.trim() || null);
  setOrDelete(params, 'ptype', query.ptype === DEFAULT_DUE_SOON_QUERY.ptype ? null : query.ptype);
  setOrDelete(params, 'window', query.window === DEFAULT_DUE_SOON_QUERY.window ? null : query.window);
  setOrDelete(params, 'sort', query.sort === DEFAULT_DUE_SOON_QUERY.sort ? null : query.sort);
  setOrDelete(params, 'dir', query.dir === DEFAULT_DUE_SOON_QUERY.dir ? null : query.dir);
}

export function writePayablesQueryParams(params: URLSearchParams, query: PayablesQuery): void {
  setOrDelete(params, 'q', query.q.trim() || null);
  setOrDelete(params, 'ptype', query.ptype === DEFAULT_PAYABLES_QUERY.ptype ? null : query.ptype);
  setOrDelete(params, 'status', query.status === DEFAULT_PAYABLES_QUERY.status ? null : query.status);
  setOrDelete(params, 'due', query.due === DEFAULT_PAYABLES_QUERY.due ? null : query.due);
  setOrDelete(params, 'sort', query.sort === DEFAULT_PAYABLES_QUERY.sort ? null : query.sort);
  setOrDelete(params, 'dir', query.dir === DEFAULT_PAYABLES_QUERY.dir ? null : query.dir);
}

/** 不含前導 `#` 的 hash 路徑，可直接交給 `applyLocationHash`。 */
export function dueSoonQueryHash(query: DueSoonQuery): string {
  const params = new URLSearchParams();
  writeDueSoonQueryParams(params, query);
  const qs = params.toString();
  return qs ? `${DUE_SOON_HASH_PATH}?${qs}` : DUE_SOON_HASH_PATH;
}

export function payablesQueryHash(query: PayablesQuery): string {
  const params = new URLSearchParams();
  writePayablesQueryParams(params, query);
  const qs = params.toString();
  return qs ? `${PAYABLES_HASH_PATH}?${qs}` : PAYABLES_HASH_PATH;
}

/** 供供應商跳轉的 `returnTo` 使用，格式與規格書一致（`#finance/due-soon?...`）。 */
export function dueSoonReturnTo(query: DueSoonQuery): string {
  return `#${dueSoonQueryHash(query)}`;
}

export function payablesReturnTo(query: PayablesQuery): string {
  return `#${payablesQueryHash(query)}`;
}

function hashPathAndQuery(hash: string): { path: string; params: URLSearchParams } {
  const raw = String(hash ?? '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  const path = (queryIndex === -1 ? raw : raw.slice(0, queryIndex)).replace(/^\/+/, '');
  const params =
    queryIndex === -1 ? new URLSearchParams() : new URLSearchParams(raw.slice(queryIndex + 1));
  return { path, params };
}

/** 從目前網址讀回篩選條件；路徑不符時回預設值。 */
export function readDueSoonQuery(hash = globalThis.window?.location?.hash ?? ''): DueSoonQuery {
  const { path, params } = hashPathAndQuery(hash);
  if (path !== DUE_SOON_HASH_PATH) return { ...DEFAULT_DUE_SOON_QUERY };
  return parseDueSoonQuery(params);
}

export function readPayablesQuery(hash = globalThis.window?.location?.hash ?? ''): PayablesQuery {
  const { path, params } = hashPathAndQuery(hash);
  if (path !== PAYABLES_HASH_PATH) return { ...DEFAULT_PAYABLES_QUERY };
  return parsePayablesQuery(params);
}

/**
 * 把篩選條件寫回網址。
 * 使用 `replaceState`：不新增瀏覽紀錄，也不會觸發 hashchange 造成 `beginPageNavigation`
 * 取消正在載入的資料。離開本頁後路徑不再是本頁時直接跳過，避免覆寫其他頁的網址。
 */
function replaceQueryHashIfStillOn(path: string, nextHashPath: string): void {
  try {
    const loc = globalThis.window?.location;
    if (!loc) return;
    const current = String(loc.hash ?? '').replace(/^#/, '');
    const currentPath = (current.split('?')[0] ?? '').replace(/^\/+/, '');
    if (currentPath !== path) return;
    const next = `${loc.pathname}${loc.search}#${nextHashPath}`;
    const currentUrl = `${loc.pathname}${loc.search}#${current}`;
    if (next === currentUrl) return;
    const history = globalThis.window?.history;
    if (history?.replaceState) {
      history.replaceState(history.state, '', next);
      return;
    }
    loc.hash = `#${nextHashPath}`;
  } catch {
    /* ignore */
  }
}

export function syncDueSoonQueryHash(query: DueSoonQuery): void {
  replaceQueryHashIfStillOn(DUE_SOON_HASH_PATH, dueSoonQueryHash(query));
}

export function syncPayablesQueryHash(query: PayablesQuery): void {
  replaceQueryHashIfStillOn(PAYABLES_HASH_PATH, payablesQueryHash(query));
}
