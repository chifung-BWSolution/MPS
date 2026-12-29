/**
 * 報價簽署台 · 純資料規則
 *
 * 只做三件事：把兩張報價表正規化成同一個 `QuoteInboxRow`、按「下一步誰動作」分組、
 * 解析深連結參數。狀態語義一律沿用 `lib/quoteEsign.ts`，不在這裡另寫一套判斷。
 *
 * 這個檔沒有任何 React／supabase 依賴，方便直接餵給 node 測試。
 */

import {
  isQuoteKind,
  normalizeQuoteStatus,
  syncLineFromStoredQuote,
  type QuoteKind,
  type QuoteStatus,
} from './quoteEsign.ts';

export const INBOX_GROUPS = [
  {
    id: 'stamp',
    label: '待補章',
    hint: '客戶已簽署，等公司補章後回傳。',
  },
  {
    id: 'revision',
    label: '客戶要求修改',
    hint: '客戶拒絕或要求修改，確認後建立新版本。',
  },
  {
    id: 'overdue',
    label: '已逾期',
    hint: '分享連結已過期，延期或建立新版本。',
  },
  {
    id: 'awaiting_customer',
    label: '待客戶簽',
    hint: '已發出，等客戶開啟及簽署。',
  },
  {
    id: 'to_send',
    label: '待發送',
    hint: '草稿或連結已撤銷，需要新的客戶連結。',
  },
  {
    id: 'to_invoice',
    label: '待轉發票',
    hint: '雙方已簽署，尚未取發票號。',
  },
] as const;

export type InboxGroupId = (typeof INBOX_GROUPS)[number]['id'];

const GROUP_ORDER: InboxGroupId[] = INBOX_GROUPS.map((group) => group.id);

export interface QuoteShareInfo {
  token: string;
  expiresAt: string;
  viewCount: number;
  customerEmail: string | null;
}

export interface QuoteInboxRow {
  kind: QuoteKind;
  id: string;
  customerName: string;
  title: string;
  status: QuoteStatus;
  version: number;
  quoteNo: string;
  amount: number;
  monthly: number;
  currency: 'HKD' | 'CNY';
  projectId: string | null;
  invoiceNo: string | null;
  receiptNo: string | null;
  quoteDate: string;
  updatedAt: string;
  unreadComments: number;
  share: QuoteShareInfo | null;
}

/** event_quotes 的最小讀取形狀；缺欄位時可為 undefined。 */
export interface QuoteInboxEventRow {
  id: string;
  customer_name?: string | null;
  title?: string | null;
  quote_date?: string | null;
  currency?: string | null;
  payload?: unknown;
  status?: string | null;
  version?: number | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  quote_no?: string | null;
  declined_reason?: string | null;
  updated_at?: string | null;
}

/** web_quotes 的最小讀取形狀；缺欄位時可為 undefined。 */
export interface QuoteInboxWebRow {
  id: string;
  no?: string | null;
  client?: string | null;
  type?: string | null;
  total?: number | string | null;
  monthly?: number | string | null;
  quote_date?: string | null;
  payload?: unknown;
  status?: string | null;
  version?: number | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  declined_reason?: string | null;
  updated_at?: string | null;
}

/** project_acceptances 的最小讀取形狀。 */
export interface QuoteInboxAcceptanceRow {
  id: string;
  acceptance_no?: string | null;
  client?: string | null;
  title?: string | null;
  delivery_date?: string | null;
  show_amount?: boolean | null;
  payload?: unknown;
  status?: string | null;
  version?: number | null;
  project_id?: string | null;
  declined_reason?: string | null;
  updated_at?: string | null;
}

export interface QuoteShareRow {
  quote_kind: string;
  quote_id: string;
  token: string;
  expires_at: string;
  revoked_at?: string | null;
  view_count?: number | null;
  customer_email?: string | null;
  created_at?: string | null;
}

export function quoteRowKey(kind: QuoteKind, id: string): string {
  return `${kind}:${id}`;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function asIso(value: unknown): string {
  const text = asText(value);
  if (!text) return '';
  const time = new Date(text).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
}

function asNullableText(value: unknown): string | null {
  const text = asText(value).trim();
  return text ? text : null;
}

function asVersion(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
}

/** event_quotes → QuoteInboxRow。 */
export function inboxRowFromEvent(
  row: QuoteInboxEventRow,
  options: {
    share?: QuoteShareRow | null;
    unread?: number;
  } = {},
): QuoteInboxRow {
  const status = normalizeQuoteStatus(row.status);
  const version = asVersion(row.version);
  const line = syncLineFromStoredQuote({
    id: row.id,
    kind: 'event',
    status,
    version,
    currency: row.currency,
    quote_no: row.quote_no,
    payload: row.payload,
  });
  return {
    kind: 'event',
    id: row.id,
    customerName: asText(row.customer_name),
    title: asText(row.title),
    status,
    version,
    quoteNo: asText(row.quote_no),
    amount: line.oneOff,
    monthly: line.monthly,
    currency: line.currency,
    projectId: asNullableText(row.project_id),
    invoiceNo: asNullableText(row.invoice_no),
    receiptNo: asNullableText(row.receipt_no),
    quoteDate: asText(row.quote_date),
    updatedAt: asIso(row.updated_at),
    unreadComments: Math.max(0, Math.floor(Number(options.unread) || 0)),
    share: shareInfo(options.share),
  };
}

/** web_quotes → QuoteInboxRow。 */
export function inboxRowFromWeb(
  row: QuoteInboxWebRow,
  options: {
    share?: QuoteShareRow | null;
    unread?: number;
  } = {},
): QuoteInboxRow {
  const status = normalizeQuoteStatus(row.status);
  const version = asVersion(row.version);
  const line = syncLineFromStoredQuote({
    id: row.id,
    kind: 'web',
    status,
    version,
    total: row.total,
    monthly: row.monthly,
    payload: row.payload,
  });
  return {
    kind: 'web',
    id: row.id,
    customerName: asText(row.client),
    title: asText((row.payload as { form?: { title?: unknown } } | null)?.form?.title),
    status,
    version,
    quoteNo: asText(row.no),
    amount: line.oneOff,
    monthly: line.monthly,
    currency: line.currency,
    projectId: asNullableText(row.project_id),
    invoiceNo: asNullableText(row.invoice_no),
    receiptNo: asNullableText(row.receipt_no),
    quoteDate: asText(row.quote_date),
    updatedAt: asIso(row.updated_at),
    unreadComments: Math.max(0, Math.floor(Number(options.unread) || 0)),
    share: shareInfo(options.share),
  };
}

/** project_acceptances → QuoteInboxRow。 */
export function inboxRowFromAcceptance(
  row: QuoteInboxAcceptanceRow,
  options: {
    share?: QuoteShareRow | null;
    unread?: number;
  } = {},
): QuoteInboxRow {
  const status = normalizeQuoteStatus(row.status);
  const version = asVersion(row.version);
  const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, unknown>;
  return {
    kind: 'acceptance',
    id: row.id,
    customerName: asText(row.client ?? payload.client),
    title: asText(row.title ?? payload.title),
    status,
    version,
    quoteNo: asText(row.acceptance_no ?? payload.no),
    amount: Math.max(0, Number(payload.total) || 0),
    monthly: Math.max(0, Number(payload.monthly) || 0),
    currency: 'HKD',
    projectId: asNullableText(row.project_id),
    invoiceNo: null,
    receiptNo: null,
    quoteDate: asText(row.delivery_date ?? payload.deliveryDate),
    updatedAt: asIso(row.updated_at),
    unreadComments: Math.max(0, Math.floor(Number(options.unread) || 0)),
    share: shareInfo(options.share),
  };
}

function shareInfo(share: QuoteShareRow | null | undefined): QuoteShareInfo | null {
  if (!share) return null;
  return {
    token: share.token,
    expiresAt: asIso(share.expires_at),
    viewCount: Math.max(0, Math.floor(Number(share.view_count) || 0)),
    customerEmail: asNullableText(share.customer_email),
  };
}

/**
 * 合併兩張報價表。`quote_shares` 取每張報價最新一條「未撤銷」的連結；
 * 未讀數以 `kind:id` 為 key。
 */
export function buildInboxRows(input: {
  events?: QuoteInboxEventRow[];
  webs?: QuoteInboxWebRow[];
  acceptances?: QuoteInboxAcceptanceRow[];
  shares?: QuoteShareRow[];
  unreadCounts?: Record<string, number>;
}): QuoteInboxRow[] {
  const shares = new Map<string, QuoteShareRow>();
  for (const share of input.shares ?? []) {
    if (!isQuoteKind(share.quote_kind)) continue;
    if (share.revoked_at) continue;
    const key = quoteRowKey(share.quote_kind, share.quote_id);
    const previous = shares.get(key);
    if (!previous) {
      shares.set(key, share);
      continue;
    }
    const previousTime = new Date(previous.created_at || 0).getTime();
    const nextTime = new Date(share.created_at || 0).getTime();
    if (!Number.isFinite(previousTime) || nextTime > previousTime) shares.set(key, share);
  }

  const unread = input.unreadCounts ?? {};
  const rows: QuoteInboxRow[] = [];

  for (const event of input.events ?? []) {
    if (!event?.id) continue;
    rows.push(
      inboxRowFromEvent(event, {
        share: shares.get(quoteRowKey('event', event.id)) ?? null,
        unread: unread[quoteRowKey('event', event.id)],
      }),
    );
  }
  for (const web of input.webs ?? []) {
    if (!web?.id) continue;
    rows.push(
      inboxRowFromWeb(web, {
        share: shares.get(quoteRowKey('web', web.id)) ?? null,
        unread: unread[quoteRowKey('web', web.id)],
      }),
    );
  }
  for (const acceptance of input.acceptances ?? []) {
    if (!acceptance?.id) continue;
    rows.push(
      inboxRowFromAcceptance(acceptance, {
        share: shares.get(quoteRowKey('acceptance', acceptance.id)) ?? null,
        unread: unread[quoteRowKey('acceptance', acceptance.id)],
      }),
    );
  }

  return rows.sort((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt));
}

function timeOf(value: string): number {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}

/** 一行只屬於一個待辦分組；不需要內部動作的狀態回傳 null。 */
export function quoteInboxGroup(
  row: Pick<QuoteInboxRow, 'status' | 'invoiceNo' | 'receiptNo' | 'share'> & { kind?: QuoteKind },
  now: number = Date.now(),
): InboxGroupId | null {
  switch (row.status) {
    case 'customer_signed':
      return 'stamp';
    case 'revision':
    case 'declined':
      return 'revision';
    case 'draft':
      return 'to_send';
    case 'sent':
      // 只有「有有效連結」才算待客戶簽；連結撤銷／從未建立時，下一步是重新產生連結。
      if (!row.share) return 'to_send';
      if (row.share.expiresAt) {
        const expires = new Date(row.share.expiresAt).getTime();
        if (Number.isFinite(expires) && expires < now) return 'overdue';
      }
      return 'awaiting_customer';
    case 'completed':
      // 驗收單不開發票／收據；雙方簽署完成即歸檔，不進入待轉發票。
      if (row.kind === 'acceptance') return null;
      if (!row.invoiceNo) return 'to_invoice';
      return null;
    default:
      return null;
  }
}

export interface InboxGroup {
  id: InboxGroupId;
  label: string;
  hint: string;
  rows: QuoteInboxRow[];
}

/** 依固定順序分組；空分組不返回，組內按 updated_at 由新到舊。 */
export function groupInboxRows(
  rows: QuoteInboxRow[],
  now: number = Date.now(),
): InboxGroup[] {
  const buckets = new Map<InboxGroupId, QuoteInboxRow[]>();
  for (const row of rows) {
    const group = quoteInboxGroup(row, now);
    if (!group) continue;
    const bucket = buckets.get(group);
    if (bucket) bucket.push(row);
    else buckets.set(group, [row]);
  }
  return GROUP_ORDER.filter((id) => buckets.has(id)).map((id) => {
    const meta = INBOX_GROUPS.find((group) => group.id === id);
    return {
      id,
      label: meta?.label ?? id,
      hint: meta?.hint ?? '',
      rows: (buckets.get(id) ?? []).sort((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt)),
    };
  });
}

export function countInboxRows(rows: QuoteInboxRow[], now: number = Date.now()): number {
  return rows.reduce((total, row) => (quoteInboxGroup(row, now) ? total + 1 : total), 0);
}

export type QuoteInboxSort = 'updated' | 'quote_date' | 'amount';
export type QuoteInboxProjectFilter = 'all' | 'linked' | 'unlinked';
export type QuoteInboxKindFilter = 'all' | QuoteKind;
export type QuoteInboxStatusFilter = 'all' | QuoteStatus;

export interface QuoteInboxListFilter {
  search?: string;
  kind?: QuoteInboxKindFilter;
  status?: QuoteInboxStatusFilter;
  project?: QuoteInboxProjectFilter;
  from?: string;
  to?: string;
  sort?: QuoteInboxSort;
}

function haystack(row: QuoteInboxRow): string {
  return [row.customerName, row.title, row.quoteNo, row.quoteDate]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function filterInboxRows(
  rows: QuoteInboxRow[],
  filter: QuoteInboxListFilter = {},
): QuoteInboxRow[] {
  const keyword = filter.search?.trim().toLowerCase() ?? '';
  const from = filter.from?.trim() ?? '';
  const to = filter.to?.trim() ?? '';
  const kinds = filter.kind ?? 'all';
  const status = filter.status ?? 'all';
  const project = filter.project ?? 'all';

  const filtered = rows.filter((row) => {
    if (kinds !== 'all' && row.kind !== kinds) return false;
    if (status !== 'all' && row.status !== status) return false;
    if (project === 'linked' && !row.projectId) return false;
    if (project === 'unlinked' && row.projectId) return false;
    if (from && (!row.quoteDate || row.quoteDate < from)) return false;
    if (to && (!row.quoteDate || row.quoteDate > to)) return false;
    if (keyword && !haystack(row).includes(keyword)) return false;
    return true;
  });

  return sortInboxRows(filtered, filter.sort ?? 'updated');
}

export function sortInboxRows(rows: QuoteInboxRow[], sort: QuoteInboxSort): QuoteInboxRow[] {
  const copy = [...rows];
  if (sort === 'amount') {
    return copy.sort((a, b) => b.amount - a.amount);
  }
  if (sort === 'quote_date') {
    return copy.sort((a, b) => (b.quoteDate || '').localeCompare(a.quoteDate || ''));
  }
  return copy.sort((a, b) => timeOf(b.updatedAt) - timeOf(a.updatedAt));
}

export interface QuoteEsignDeepLink {
  open: { kind: QuoteKind; id: string } | null;
  project: string | null;
  /** 由哪個同模組頁面進入簽署台；模組內簽署台的返回鍵用它回到原頁。 */
  returnTo: string | null;
}

/** 報價簽署台可駐留的一級菜單；在市場／開發項目內開啟時不再跳去工具中心。 */
export type QuoteEsignHostModule = 'tools-center' | 'quotation' | 'system-dev';

export function quoteEsignHostModule(moduleId: string | null | undefined): QuoteEsignHostModule {
  return moduleId === 'quotation' || moduleId === 'system-dev' ? moduleId : 'tools-center';
}

/** 只接受目前模組內、非簽署台本身的站內 hash，避免返回鍵被帶去其他模組。 */
function sanitizeQuoteEsignReturnTo(host: QuoteEsignHostModule, raw: unknown): string | null {
  if (host === 'tools-center') return null;
  const value = String(raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .replace(/^\/+/, '');
  if (!value || value.includes('\\') || value.includes('#')) return null;
  const queryIndex = value.indexOf('?');
  const path = queryIndex >= 0 ? value.slice(0, queryIndex) : value;
  const parts = path.split('/');
  if (parts.length < 2 || parts[0] !== host || !parts[1] || parts[1] === 'quote-esign') {
    return null;
  }
  if (parts.some((part) => part === '.' || part === '..')) return null;
  return `#${value}`;
}

/** 目前頁面可作為簽署台返回目標的 hash；工具中心與非同模組頁面回傳 null。 */
export function quoteEsignReturnTo(
  moduleId: string | null | undefined,
  sourceHash: string = globalThis.window?.location?.hash ?? '',
): string | null {
  return sanitizeQuoteEsignReturnTo(quoteEsignHostModule(moduleId), sourceHash);
}

/** 沒有來源頁時，模組內簽署台的返回落點；工具中心沒有返回鍵。 */
export function quoteEsignFallbackHash(moduleId: string | null | undefined): string | null {
  const host = quoteEsignHostModule(moduleId);
  return host === 'tools-center' ? null : `#${host}/overview`;
}

/** 產生目前一級菜單下的報價簽署台 hash path（不含前導 `#`）。 */
export function quoteEsignRoutePath(moduleId: string | null | undefined, query?: string): string {
  const base = `${quoteEsignHostModule(moduleId)}/quote-esign`;
  const clean = (query || '').replace(/^[?#]+/, '').trim();
  return clean ? `${base}?${clean}` : base;
}

/** 產生目前一級菜單下的報價簽署台完整 hash（含前導 `#`）。 */
export function quoteEsignHash(
  moduleId: string | null | undefined,
  open: { kind: QuoteKind; id: string } | null = null,
  project: string | null = null,
  returnTo: string | null = null,
): string {
  const host = quoteEsignHostModule(moduleId);
  const back = host === 'tools-center' ? null : returnTo;
  return `#${quoteEsignRoutePath(moduleId, quoteEsignQuery(open, project, back))}`;
}

/** 解析 `#quotation/quote-esign?open=event:<uuid>&project=<id>&returnTo=<hash>`。 */
export function parseQuoteEsignHash(hash: string): QuoteEsignDeepLink {
  const raw = (hash || '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  const path = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
  const host = quoteEsignHostModule(path.split('/')[0]);
  if (queryIndex < 0) return { open: null, project: null, returnTo: null };
  const params = new URLSearchParams(raw.slice(queryIndex + 1));
  const openRaw = (params.get('open') || '').trim();
  let open: QuoteEsignDeepLink['open'] = null;
  if (openRaw) {
    const separator = openRaw.indexOf(':');
    if (separator > 0) {
      const kind = openRaw.slice(0, separator);
      const id = openRaw.slice(separator + 1).trim();
      if (isQuoteKind(kind) && /^[0-9a-z-]{8,64}$/i.test(id)) open = { kind, id };
    }
  }
  const project = (params.get('project') || '').trim() || null;
  const returnTo = sanitizeQuoteEsignReturnTo(host, params.get('returnTo'));
  return { open, project, returnTo };
}

/** 產生簽署台的 hash query（不含 `?`）。 */
export function quoteEsignQuery(
  open: { kind: QuoteKind; id: string } | null,
  project: string | null,
  returnTo: string | null = null,
): string | undefined {
  const params = new URLSearchParams();
  if (open) params.set('open', `${open.kind}:${open.id}`);
  if (project) params.set('project', project);
  const back = String(returnTo || '').trim();
  if (back) params.set('returnTo', back.startsWith('#') ? back : `#${back}`);
  return params.toString() || undefined;
}

/** 繁體中文相對時間；超過 30 天直接顯示日期。 */
export function quoteRelativeTime(iso: string, now: number = Date.now()): string {
  const time = timeOf(iso);
  if (!time) return '—';
  const diff = Math.max(0, now - time);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '剛剛';
  if (diff < hour) return `${Math.floor(diff / minute)} 分鐘前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小時前`;
  if (diff < 30 * day) return `${Math.floor(diff / day)} 天前`;
  return new Date(time).toLocaleDateString('zh-HK', { year: 'numeric', month: 'numeric', day: 'numeric' });
}
