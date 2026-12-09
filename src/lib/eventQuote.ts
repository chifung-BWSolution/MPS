import type {
  EventCurrency,
  EventDiscountType,
  EventQuote,
  EventQuoteItem,
  EventQuoteRow,
} from '@/types/eventQuote';

export const CURRENCIES: Record<EventCurrency, string> = {
  HKD: 'HK$',
  CNY: '￥',
};

export const fmt = (n: number | string | null | undefined): string =>
  `HK$ ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

export const fmtC = (
  cur: EventCurrency | string | null | undefined,
  n: number | string | null | undefined,
): string =>
  `${CURRENCIES[(cur as EventCurrency) || 'HKD'] || 'HK$'} ${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

export interface EventQuoteTotals {
  subtotal: number;
  discount: number;
  total: number;
  hasDiscount: boolean;
}

export function calcTotals(q: Pick<EventQuote, 'items' | 'discount_enabled' | 'discount_type' | 'discount_value'>): EventQuoteTotals {
  const subtotal = (q.items || []).reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  let discount = 0;
  if (q.discount_enabled && Number(q.discount_value) > 0) {
    discount =
      q.discount_type === 'amount'
        ? Number(q.discount_value)
        : (subtotal * Number(q.discount_value)) / 100;
  }
  return { subtotal, discount, total: Math.max(0, subtotal - discount), hasDiscount: discount > 0 };
}

export const PAYEES: Record<string, string> = {
  'BW Solution Limited':
    'HSBC 匯豐銀行 747-216752-001 (轉數快 識別碼: 114625023)',
  'Branding Works Limited':
    '付款資料 Payment Information:\nBank: 香港上海匯豐銀行 HSBC\nAccount Name: Branding Works Limited\nBank Account: 747 - 050466 – 001\nFPS ID#: 163-805-443',
};

export const TERM_DEFAULTS = {
  terms_text:
    '以上服務將因應雙方報價簽署及收到第一期費用後開始進行。\n此報價內所有服務為期1日，服務有效期由收到服務費後起計。\n如簽署報價後，客方取消服務，所有已繳付之訂金或服務費將不獲退還。',
  weather_text:
    '活動舉行前三日前改期可以postpone無另收費\n活動舉行前兩日前要另加20% charge for 改期\n活動舉行前一日及當天要另加50% charge for 改期\n出發前 2hrs 黑雨 / 8 號改期無另收費',
  payee_company: 'BW Solution Limited',
  payee_bank: 'HSBC 匯豐銀行 747-216752-001 (轉數快 識別碼: 114625023)',
} as const;

/** fill any empty term field with its default text */
export function withTermDefaults(q: EventQuote): EventQuote {
  const result = { ...q };
  (Object.keys(TERM_DEFAULTS) as Array<keyof typeof TERM_DEFAULTS>).forEach((key) => {
    if (!result[key] || !String(result[key]).trim()) {
      result[key] = TERM_DEFAULTS[key];
    }
  });
  return result;
}

function todayText(): string {
  const now = new Date();
  return `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
}

export function emptyQuote(): EventQuote {
  return {
    customer_name: '',
    phone: '',
    quote_date: todayText(),
    pm: '',
    title: '',
    event_date: '',
    event_time: '',
    event_venue: '',
    attendees: '',
    overview: '',
    items: [],
    optional_items: [],
    discount_enabled: false,
    discount_type: 'percent',
    discount_value: 0,
    note: '',
    installments: 2,
    payment_1: 70,
    payment_2: 30,
    appendix_image_ids: [],
    currency: 'HKD',
    doc_type: 'quotation',
    terms_text: TERM_DEFAULTS.terms_text,
    weather_text: TERM_DEFAULTS.weather_text,
    payee_company: TERM_DEFAULTS.payee_company,
    payee_bank: TERM_DEFAULTS.payee_bank,
    payment_method: '',
    show_stamp: false,
  };
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeEventQuoteItem(raw: unknown): EventQuoteItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  return {
    category: asString(row.category),
    name: asString(row.name),
    description: asString(row.description),
    price: asNumber(row.price),
    ...(row.cost === undefined || row.cost === null || row.cost === ''
      ? {}
      : { cost: asNumber(row.cost) }),
  };
}

function normalizeItems(raw: unknown): EventQuoteItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(normalizeEventQuoteItem)
    .filter((item): item is EventQuoteItem => item !== null);
}

/** jsonb 型別守衛：任何欄位缺失或型別錯誤都會回落到安全預設 */
export function normalizeEventQuote(raw: unknown): EventQuote {
  const base = emptyQuote();
  if (!raw || typeof raw !== 'object') return base;
  const row = raw as Record<string, unknown>;

  const discountType: EventDiscountType =
    row.discount_type === 'amount' ? 'amount' : 'percent';
  const currency: EventCurrency = row.currency === 'CNY' ? 'CNY' : 'HKD';
  const installments: 1 | 2 = Number(row.installments) === 1 ? 1 : 2;
  const appendix = Array.isArray(row.appendix_image_ids)
    ? row.appendix_image_ids.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    id: typeof row.id === 'string' && row.id ? row.id : undefined,
    customer_name: asString(row.customer_name),
    phone: asString(row.phone),
    quote_date: asString(row.quote_date, base.quote_date),
    pm: asString(row.pm, base.pm),
    title: asString(row.title),
    event_date: asString(row.event_date),
    event_time: asString(row.event_time),
    event_venue: asString(row.event_venue),
    attendees: asString(row.attendees),
    overview: asString(row.overview),
    items: normalizeItems(row.items),
    optional_items: normalizeItems(row.optional_items),
    discount_enabled: row.discount_enabled === true,
    discount_type: discountType,
    discount_value: Math.max(0, asNumber(row.discount_value)),
    note: asString(row.note),
    installments,
    payment_1: asNumber(row.payment_1, base.payment_1),
    payment_2: installments === 1 ? 0 : asNumber(row.payment_2, base.payment_2),
    appendix_image_ids: appendix,
    currency,
    doc_type:
      row.doc_type === 'invoice'
        ? 'invoice'
        : row.doc_type === 'receipt'
          ? 'receipt'
          : 'quotation',
    terms_text: asString(row.terms_text, base.terms_text),
    weather_text: asString(row.weather_text, base.weather_text),
    payee_company: asString(row.payee_company, base.payee_company),
    payee_bank: asString(row.payee_bank, base.payee_bank),
    payment_method: asString(row.payment_method),
    show_stamp: row.show_stamp === true,
    status: typeof row.status === 'string' ? row.status : undefined,
    version: Number(row.version) || undefined,
    supersedes_id: typeof row.supersedes_id === 'string' ? row.supersedes_id : null,
    project_id: typeof row.project_id === 'string' ? row.project_id : null,
    invoice_no: typeof row.invoice_no === 'string' ? row.invoice_no : null,
    receipt_no: typeof row.receipt_no === 'string' ? row.receipt_no : null,
    invoice_trigger: typeof row.invoice_trigger === 'string' ? row.invoice_trigger : 'on_completed',
    declined_reason: typeof row.declined_reason === 'string' ? row.declined_reason : null,
    quote_no: typeof row.quote_no === 'string' ? row.quote_no : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

/** 列表列 → 完整草稿（列上欄位優先，因為它們是索引／搜尋依據） */
export function eventQuoteFromRow(row: EventQuoteRow): EventQuote {
  const payload =
    row.payload && typeof row.payload === 'object'
      ? (row.payload as Record<string, unknown>)
      : {};
  const quote = normalizeEventQuote({
    ...payload,
    id: row.id,
    customer_name: row.customer_name ?? payload.customer_name,
    phone: row.phone ?? payload.phone,
    quote_date: row.quote_date ?? payload.quote_date,
    pm: row.pm ?? payload.pm,
    title: row.title ?? payload.title,
    event_date: row.event_date ?? payload.event_date,
    event_venue: row.event_venue ?? payload.event_venue,
    currency: row.currency ?? payload.currency,
    status: row.status ?? payload.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
  return {
    ...quote,
    version: Number(row.version) || 1,
    supersedes_id: row.supersedes_id ?? null,
    project_id: row.project_id ?? null,
    invoice_no: row.invoice_no ?? null,
    receipt_no: row.receipt_no ?? null,
    invoice_trigger: row.invoice_trigger || 'on_completed',
    declined_reason: row.declined_reason ?? null,
    quote_no: row.quote_no ?? null,
  };
}

/** 完整草稿 → 資料列（拆出列表欄位，其餘全部入 payload） */
export function eventQuoteToRow(q: EventQuote) {
  const {
    id: _id,
    created_at: _createdAt,
    updated_at: _updatedAt,
    status,
    version,
    supersedes_id,
    project_id,
    invoice_no,
    receipt_no,
    invoice_trigger,
    declined_reason,
    quote_no,
    customer_name,
    phone,
    quote_date,
    pm,
    title,
    event_date,
    event_venue,
    currency,
    ...payload
  } = q;

  return {
    customer_name: customer_name || '',
    phone: phone || '',
    quote_date: quote_date || '',
    pm: pm || '',
    title: title || '',
    event_date: event_date || '',
    event_venue: event_venue || '',
    currency: currency === 'CNY' ? 'CNY' : 'HKD',
    payload,
    status: status || 'draft',
    version: version || 1,
    supersedes_id: supersedes_id || null,
    project_id: project_id || null,
    invoice_no: invoice_no || null,
    receipt_no: receipt_no || null,
    invoice_trigger: invoice_trigger || 'on_completed',
    declined_reason: declined_reason || null,
    quote_no: quote_no || null,
  };
}
