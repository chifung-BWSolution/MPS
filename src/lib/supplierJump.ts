/**
 * 供應商快速跳轉：支出頁表格／工具列 → 供應商及藝人裡的供應商管理或供應商類型。
 *
 * 由「即將到期支出」「應付未付」跳到供應商頁時，會用 hash query 帶上：
 * - `name` / `type`：要定位的供應商名稱／供應商類型名稱。
 * - `from`：來源頁（due-soon / payables / marketing），決定返回按鈕文案與預設返回路徑。
 * - `returnTo`：URL 編碼後的完整來源 hash（含原本的搜尋與篩選條件）。
 *
 * 這個檔案刻意不使用任何執行期 import，讓 `node scripts/run-supplier-quick-jump-test.ts`
 * 可以直接載入驗證（型別仍可用 import type）。
 */

export const SUPPLIER_JUMP_FROM_VALUES = ['due-soon', 'payables', 'marketing'] as const;
export type SupplierJumpFrom = (typeof SUPPLIER_JUMP_FROM_VALUES)[number];

export const SUPPLIER_JUMP_TARGETS = ['suppliers', 'supplier-types'] as const;
export type SupplierJumpTarget = (typeof SUPPLIER_JUMP_TARGETS)[number];

export const SUPPLIER_JUMP_QUERY_KEYS = ['name', 'type', 'from', 'returnTo'] as const;

export type SupplierJumpContext = {
  /** 來源頁；未知或未帶時為 null。 */
  from: SupplierJumpFrom | null;
  /** 要定位的供應商名稱。 */
  name: string | null;
  /** 要定位的供應商類型名稱。 */
  type: string | null;
  /** 已校驗的站內 hash（含 `#`），供返回按鈕使用。 */
  returnTo: string;
  /** 來源頁名稱，例如「即將到期支出」。 */
  returnLabel: string;
  /** 只有帶了 from 或 returnTo 才顯示返回列，避免一般瀏覽被橫幅干擾。 */
  hasReturn: boolean;
};

type SourceMeta = { label: string; returnTo: string };

const SOURCE_META: Record<SupplierJumpFrom, SourceMeta> = {
  'due-soon': { label: '即將到期支出', returnTo: '#finance/due-soon' },
  payables: { label: '應付未付', returnTo: '#finance/payables' },
  marketing: { label: '市場項目', returnTo: '#quotation/pitching' },
};

/** returnTo 缺失或格式不符時的預設返回位置。 */
export const SUPPLIER_JUMP_FALLBACK_RETURN_TO = '#finance/due-soon';

const RETURN_PATH_LABELS: Record<string, string> = {
  'finance/due-soon': '即將到期支出',
  'finance/payables': '應付未付',
  'talent/suppliers': '供應商管理',
  'talent/supplier-types': '供應商類型',
  'finance/suppliers': '供應商管理',
  'finance/supplier-types': '供應商類型',
  'quotation/pitching': '市場項目',
  'quotation/projects': '市場項目',
  'system-dev/pitching': '開發項目',
  'system-dev/projects': '開發項目',
};

/** 只允許回到站內已存在的模塊層級路徑，避免被外部或奇怪 hash 帶走。 */
const RETURN_MODULES = new Set(['finance', 'marketing', 'quotation', 'system-dev']);

/** 二級路徑格式：小寫英數與連字號，長度不拘。 */
const SUB_PATH_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** 返回路徑不可再夾帶跳轉參數，否則會出現來回跳轉的迴圈。 */
const BLOCKED_RETURN_KEYS = new Set<string>(SUPPLIER_JUMP_QUERY_KEYS);

const MAX_RETURN_TO_LENGTH = 512;

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function isSupplierJumpFrom(value: string | null | undefined): value is SupplierJumpFrom {
  return Boolean(value) && (SUPPLIER_JUMP_FROM_VALUES as readonly string[]).includes(value as string);
}

/** 拆解 `#module/sub?query`，回傳不含前導 `#`/`/` 的路徑與查詢參數。 */
export function splitAppHash(hash: string | null | undefined): {
  path: string;
  params: URLSearchParams;
} {
  const raw = String(hash ?? '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  const path = (queryIndex === -1 ? raw : raw.slice(0, queryIndex)).replace(/^\/+/, '');
  const params =
    queryIndex === -1 ? new URLSearchParams() : new URLSearchParams(raw.slice(queryIndex + 1));
  return { path, params };
}

/** 把 hash 拆成 AppLink 需要的 module / subModule / query。 */
export function splitAppHashTarget(hash: string | null | undefined): {
  module: string;
  subModule: string;
  query: string;
} {
  const { path, params } = splitAppHash(hash);
  const [module = '', subModule = ''] = path.split('/');
  return { module, subModule, query: params.toString() };
}

/**
 * 校驗 returnTo：只接受站內模塊路徑（例如 `#finance/due-soon?q=...`）。
 * 任何缺失、外部網址或夾帶跳轉參數的值都會退回 from 指定的預設頁。
 */
export function sanitizeReturnTo(
  raw: string | null | undefined,
  from: SupplierJumpFrom | null = null,
): string {
  const fallback = from ? SOURCE_META[from].returnTo : SUPPLIER_JUMP_FALLBACK_RETURN_TO;
  const value = text(raw);
  if (!value || value.length > MAX_RETURN_TO_LENGTH) return fallback;

  const { path, params } = splitAppHash(value);
  const segments = path.split('/');
  if (segments.length !== 2) return fallback;
  const [module, subModule] = segments;
  if (!RETURN_MODULES.has(module) || !SUB_PATH_PATTERN.test(subModule)) return fallback;

  const cleaned = new URLSearchParams();
  for (const [key, paramValue] of params) {
    if (BLOCKED_RETURN_KEYS.has(key)) return fallback;
    if (!paramValue.trim()) continue;
    cleaned.set(key, paramValue);
  }
  const query = cleaned.toString();
  const canonical = `#${module}/${subModule}`;
  return query ? `${canonical}?${query}` : canonical;
}

/** 來源頁顯示名稱；沒有 from 時，改由 returnTo 的路徑推斷。 */
export function supplierReturnLabel(input: {
  from?: SupplierJumpFrom | null;
  returnTo?: string | null;
}): string {
  if (input.from) return SOURCE_META[input.from].label;
  const { path } = splitAppHash(input.returnTo ?? '');
  return RETURN_PATH_LABELS[path] ?? '上一頁';
}

/** 組出供應商頁的 hash query（未編碼前的字串，交給 URLSearchParams 編碼）。 */
export function buildSupplierJumpQuery(input: {
  name?: string | null;
  type?: string | null;
  from?: SupplierJumpFrom | null;
  returnTo?: string | null;
}): string {
  const params = new URLSearchParams();
  const name = text(input.name);
  if (name) params.set('name', name);
  const type = text(input.type);
  if (type) params.set('type', type);
  if (input.from) params.set('from', input.from);
  const returnTo = text(input.returnTo);
  if (returnTo) params.set('returnTo', sanitizeReturnTo(returnTo, input.from ?? null));
  return params.toString();
}

/** 供應商頁所在模組。舊書籤 `#finance/suppliers` 會由路由轉到這裡。 */
const SUPPLIER_PAGE_MODULE = 'talent';

/** 供應商頁 hash，例如 `talent/suppliers?name=...&from=due-soon&returnTo=%23finance%2Fdue-soon`。 */
export function buildSupplierJumpHash(
  input: {
    name?: string | null;
    type?: string | null;
    from?: SupplierJumpFrom | null;
    returnTo?: string | null;
  } & { target: SupplierJumpTarget },
): string {
  const query = buildSupplierJumpQuery(input);
  const path = `${SUPPLIER_PAGE_MODULE}/${input.target}`;
  return query ? `${path}?${query}` : path;
}

function isSupplierPagePath(path: string): boolean {
  return (
    path === 'talent/suppliers' ||
    path === 'talent/supplier-types' ||
    path === 'finance/suppliers' ||
    path === 'finance/supplier-types'
  );
}

/**
 * 讀取供應商頁面上的跳轉上下文。
 * 在 `#talent/suppliers`、`#talent/supplier-types`（以及轉址前的舊會計財務網址）
 * 且帶有任一相關參數時才回傳。一般進入供應商頁面不會出現返回列。
 */
export function parseSupplierJumpContext(
  hash: string = globalThis.window?.location?.hash ?? '',
): SupplierJumpContext | null {
  const { path, params } = splitAppHash(hash);
  if (!isSupplierPagePath(path)) return null;

  const name = text(params.get('name'));
  const type = text(params.get('type'));
  const fromRaw = text(params.get('from'));
  const from = isSupplierJumpFrom(fromRaw) ? fromRaw : null;
  const returnToRaw = text(params.get('returnTo'));
  if (!name && !type && !from && !returnToRaw) return null;

  const returnTo = sanitizeReturnTo(returnToRaw, from);
  return {
    from,
    name,
    type,
    returnTo,
    returnLabel: supplierReturnLabel({ from, returnTo }),
    hasReturn: Boolean(from || returnToRaw),
  };
}
