/**
 * 快速報價插件共用規則（狀態、白名單 DTO、收支同步、通知信）。
 * 這個檔只依賴純函式，Edge Function 與頁面共用同一份，避免客戶端與服務端各算各的。
 */

import { HKD_PER_UNIT, roundMoney, toHkd, type SystemCurrency } from './currency.ts';

export const QUOTE_KINDS = ['event', 'web', 'acceptance'] as const;
export type QuoteKind = (typeof QUOTE_KINDS)[number];

export const QUOTE_STATUSES = [
  'draft',
  'sent',
  'declined',
  'revision',
  'customer_signed',
  'completed',
  'voided',
  'superseded',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  draft: '草稿',
  sent: '已發送',
  declined: '已拒絕',
  revision: '待修改',
  customer_signed: '客戶已簽署',
  completed: '雙方已簽署',
  voided: '已作廢',
  superseded: '已取代',
};

export const QUOTE_MARGIN_WARN_PERCENT = 30;
export const QUOTE_MARGIN_HEALTHY_PERCENT = 40;
export const SIGNATURE_MAX_BYTES = 5 * 1024 * 1024;
export const QUOTE_SHARE_DAYS = 14;
export const SIGNED_CONTRACT_DOC_TYPE_ID = '577a9f77-008d-45b2-90da-40c467fdc3d5';
export const QUOTE_SYNC_META_ID = 'quote-sync-meta';
export const QUOTE_INCOME_ADJUSTMENT_ID = 'quote-income-adjustment';
export const LINK_EXPIRED_TEXT = '報價單已過期，請聯繫專員更新';
export const LINK_REVOKED_TEXT = '此連結已失效';
export const LINK_VOID_TEXT = '此報價單已作廢，請聯繫專員';
export const SIGNATURE_PDPO_NOTICE = '簽署將記錄時間與 IP 地址，僅用於文件存證，保存 7 年。';
export const DECLINE_REASONS = ['預算超出', '項目需調整', '檔期變更', '其他'] as const;
export const SUPERSEDED_DOC_PREFIX = '歷史版本（已取代）';

export type QuoteMarginTone = 'low' | 'mid' | 'high';

export function quoteMarginTone(percent: number): QuoteMarginTone {
  if (!Number.isFinite(percent)) return 'mid';
  if (percent < QUOTE_MARGIN_WARN_PERCENT) return 'low';
  if (percent >= QUOTE_MARGIN_HEALTHY_PERCENT) return 'high';
  return 'mid';
}

export function isQuoteKind(value: unknown): value is QuoteKind {
  return value === 'event' || value === 'web' || value === 'acceptance';
}

export function isQuoteStatus(value: unknown): value is QuoteStatus {
  return typeof value === 'string' && (QUOTE_STATUSES as readonly string[]).includes(value);
}

export function normalizeQuoteStatus(value: unknown): QuoteStatus {
  return isQuoteStatus(value) ? value : 'draft';
}

export function isPayloadLocked(status: QuoteStatus): boolean {
  return status !== 'draft';
}

export function countsTowardQuoteRevenue(status: QuoteStatus): boolean {
  return status === 'customer_signed' || status === 'completed';
}

export function canCreateQuoteVersion(status: QuoteStatus): boolean {
  return status !== 'draft' && status !== 'superseded';
}

export function invoiceUnlocked(status: QuoteStatus, trigger: string | null | undefined): boolean {
  if (status === 'completed') return true;
  return status === 'customer_signed' && trigger === 'on_customer_signed';
}

export function quoteCurrencyToSystem(currency: string | null | undefined): SystemCurrency {
  return currency === 'CNY' ? 'RMB' : 'HKD';
}

export function quoteFxSnapshot(): { CNY: number } {
  return { CNY: HKD_PER_UNIT.RMB };
}

export function formatQuoteDocNo(kind: 'invoice' | 'receipt', yearMonth: string, seq: number): string {
  const prefix = kind === 'invoice' ? 'INV' : 'REC';
  const safeSeq = Math.max(1, Math.floor(seq));
  return `${prefix}-${yearMonth}-${String(safeSeq).padStart(4, '0')}`;
}

export function projectTypeSlugForQuote(kind: QuoteKind, webType?: string | null): 'bwl_event' | 'bwt_web' | 'bwt_system' {
  if (kind === 'event') return 'bwl_event';
  if (webType === 'framer' || webType === 'shopify') return 'bwt_web';
  return 'bwt_system';
}

export function stampedQuoteFileName(kind: QuoteKind, customer: string, project: string): string {
  const prefix = kind === 'event' ? 'BWLQuote' : kind === 'acceptance' ? 'BWTAcceptance' : 'BWTQuote';
  const clean = (value: string) => value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim() || 'untitled';
  return `${prefix}-${clean(customer)}-${clean(project)} (stamped).pdf`;
}

export function markSupersededFileName(fileName: string): string {
  if (fileName.startsWith(SUPERSEDED_DOC_PREFIX)) return fileName;
  return `${SUPERSEDED_DOC_PREFIX} ${fileName}`;
}

/** 簽署主體：用收款公司全名對照，不再用正則掃公司名。 */
export function resolveEventStampKind(company: string | null | undefined): 'branding' | 'bw' {
  return company?.trim().toLowerCase() === 'branding works limited' ? 'branding' : 'bw';
}

export const BWT_STAMP_SRC = '/images/quotes/bw-web-stamp.png';

export type PublicEventItem = {
  category: string;
  name: string;
  description: string;
  price: number;
  spec_note?: string;
};

export type PublicWebItem = {
  title: string;
  bullets: string;
  price: number;
  spec_note?: string;
};

export type PublicSignature = {
  side: 'customer' | 'company';
  signer_name: string;
  signer_title: string;
  method: string;
  signed_at: string;
  image_url: string;
};

export type PublicComment = {
  id: string;
  author_side: 'customer' | 'staff';
  author_name: string;
  body: string;
  item_ref: string | null;
  created_at: string;
};

export type PublicAppendix = {
  id: string;
  name: string;
  category_id: string | null;
  category_name: string;
  storage_path: string;
};

/** 項目驗收單對客白名單。`show_amount = false` 時完全不含 price / total 等金額欄位。 */
export type PublicAcceptanceItem = {
  title: string;
  bullets: string;
  spec_note?: string;
  accepted: boolean;
  acceptance_note?: string;
  price?: number;
};

export type PublicAcceptanceDto = {
  show_amount: boolean;
  no: string;
  title: string;
  provider_name: string;
  client: string;
  client_company: string;
  contact_person: string;
  contact: string;
  pm: string;
  source_quote_no: string;
  project_type: string;
  platform_desc: string;
  delivery_date: string;
  warranty_start_date: string;
  warranty_months: number;
  free_months: number;
  years: number;
  pay_monthly: string;
  monthly_desc: string;
  /** 是否設有月費方案（只揭露有／無，不洩漏月費金額）。 */
  has_monthly_plan: boolean;
  brief: string;
  delivery: string;
  acceptance_statement: string;
  signed_method: 'online' | 'offline_upload';
  signed_upload_doc_id: string | null;
  total?: number;
  discount_type?: 'percent' | 'amount';
  discount_value?: number;
  monthly?: number;
  free_value?: number;
  show_final_payment?: boolean;
  final_percent?: number;
  final_amount?: number;
  pay_final?: string;
  items: PublicAcceptanceItem[];
};

export type PublicQuoteDto = {
  kind: QuoteKind;
  status: QuoteStatus;
  version: number;
  quote_no: string;
  expires_at: string | null;
  currency: 'HKD' | 'CNY';
  doc_type: 'quotation' | 'invoice' | 'receipt';
  invoice_no: string | null;
  receipt_no: string | null;
  title: string;
  customer_name: string;
  quote_date: string;
  pm: string;
  event: {
    phone: string;
    event_date: string;
    event_time: string;
    event_venue: string;
    attendees: string;
    overview: string;
    note: string;
    installments: 1 | 2;
    payment_1: number;
    payment_2: number;
    terms_text: string;
    weather_text: string;
    payee_company: string;
    payee_bank: string;
    payment_method: string;
    discount_enabled: boolean;
    discount_type: 'percent' | 'amount';
    discount_value: number;
    show_stamp: boolean;
    items: PublicEventItem[];
    optional_items: PublicEventItem[];
  } | null;
  web: {
    type: string;
    contact: string;
    brief: string;
    monthly: number;
    free_months: number;
    years: number;
    monthly_desc: string;
    delivery: string;
    plan_intro: string;
    dev_desc: string;
    pay_deposit: string;
    pay_final: string;
    pay_monthly: string;
    terms: string;
    discount_type: 'percent' | 'amount';
    discount_value: number;
    show_monthly_total: boolean;
    prepay_months: number | '';
    stamp: boolean;
    items: PublicWebItem[];
  } | null;
  /** 項目驗收單（kind = 'acceptance'）；其他類型為 null。 */
  acceptance: PublicAcceptanceDto | null;
  appendix: PublicAppendix[];
  signatures: PublicSignature[];
  comments: PublicComment[];
  pdf_url: string | null;
  pdf_sha256: string | null;
  /** 已開立發票／收據後，對應文件的留檔 PDF（簽名短時連結）。 */
  invoice_pdf_url: string | null;
  receipt_pdf_url: string | null;
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function publicEventItem(raw: unknown): PublicEventItem | null {
  const row = asRecord(raw);
  const name = asString(row.name).trim();
  if (!name && !asString(row.description).trim()) return null;
  const item: PublicEventItem = {
    category: asString(row.category),
    name,
    description: asString(row.description),
    price: asNumber(row.price),
  };
  const spec = asString(row.spec_note).trim();
  if (spec) item.spec_note = spec;
  return item;
}

function publicWebItem(raw: unknown): PublicWebItem | null {
  const row = asRecord(raw);
  const title = asString(row.title).trim();
  if (!title && !asString(row.bullets).trim()) return null;
  const item: PublicWebItem = {
    title,
    bullets: asString(row.bullets),
    price: Math.max(0, asNumber(row.price)),
  };
  const spec = asString(row.spec_note).trim();
  if (spec) item.spec_note = spec;
  return item;
}

function publicItems<T>(raw: unknown, map: (item: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(map).filter((item): item is T => item !== null);
}

export function discountedSubtotal(
  subtotal: number,
  type: string | null | undefined,
  value: number,
  enabled = true,
): number {
  if (!enabled || !(value > 0)) return subtotal;
  const discount = type === 'amount' ? value : (subtotal * value) / 100;
  return Math.max(0, subtotal - discount);
}

/**
 * 白名單逐欄組裝。呼叫端傳入的 payload 可以含成本，這裡不會把它抄出去。
 */
export function buildPublicQuoteDto(input: {
  kind: QuoteKind;
  status: unknown;
  version: unknown;
  quoteNo: unknown;
  expiresAt: string | null;
  currency: unknown;
  invoiceNo: string | null;
  receiptNo: string | null;
  payload: unknown;
  list?: {
    customerName?: string | null;
    title?: string | null;
    quoteDate?: string | null;
    pm?: string | null;
    phone?: string | null;
    total?: number | null;
    monthly?: number | null;
    no?: string | null;
    client?: string | null;
  };
  appendix?: PublicAppendix[];
  signatures?: PublicSignature[];
  comments?: PublicComment[];
  pdfUrl?: string | null;
  pdfSha256?: string | null;
  invoicePdfUrl?: string | null;
  receiptPdfUrl?: string | null;
  signedMethod?: string | null;
  signedUploadDocId?: string | null;
}): PublicQuoteDto {
  const payload = asRecord(input.payload);
  const status = normalizeQuoteStatus(input.status);
  const currency = input.currency === 'CNY' || payload.currency === 'CNY' ? 'CNY' : 'HKD';
  const docRaw = payload.doc_type ?? asRecord(payload.form).doc_type;
  const docType = docRaw === 'invoice' || docRaw === 'receipt' ? docRaw : 'quotation';
  const version = Math.max(1, Math.floor(asNumber(input.version) || 1));
  const base = {
    kind: input.kind,
    status,
    version,
    quote_no: asString(input.quoteNo || input.list?.no),
    expires_at: input.expiresAt,
    currency,
    doc_type: docType,
    invoice_no: input.invoiceNo,
    receipt_no: input.receiptNo,
    title: '',
    customer_name: '',
    quote_date: '',
    pm: asString(input.list?.pm || payload.pm || asRecord(payload.form).pm),
    event: null,
    web: null,
    acceptance: null,
    appendix: input.appendix || [],
    signatures: input.signatures || [],
    comments: input.comments || [],
    pdf_url: input.pdfUrl || null,
    pdf_sha256: input.pdfSha256 || null,
    invoice_pdf_url: input.invoicePdfUrl || null,
    receipt_pdf_url: input.receiptPdfUrl || null,
  } satisfies PublicQuoteDto;

  if (input.kind === 'event') {
    const items = publicItems(payload.items, publicEventItem);
    base.title = asString(input.list?.title ?? payload.title);
    base.customer_name = asString(input.list?.customerName ?? payload.customer_name);
    base.quote_date = asString(input.list?.quoteDate ?? payload.quote_date);
    base.pm = asString(input.list?.pm ?? payload.pm);
    base.event = {
      phone: asString(input.list?.phone ?? payload.phone),
      event_date: asString(payload.event_date),
      event_time: asString(payload.event_time),
      event_venue: asString(payload.event_venue),
      attendees: asString(payload.attendees),
      overview: asString(payload.overview),
      note: asString(payload.note),
      installments: Number(payload.installments) === 1 ? 1 : 2,
      payment_1: asNumber(payload.payment_1),
      payment_2: asNumber(payload.payment_2),
      terms_text: asString(payload.terms_text),
      weather_text: asString(payload.weather_text),
      payee_company: asString(payload.payee_company),
      payee_bank: asString(payload.payee_bank),
      payment_method: asString(payload.payment_method),
      discount_enabled: payload.discount_enabled === true,
      discount_type: payload.discount_type === 'amount' ? 'amount' : 'percent',
      discount_value: Math.max(0, asNumber(payload.discount_value)),
      show_stamp: payload.show_stamp === true || status === 'completed',
      items,
      optional_items: publicItems(payload.optional_items, publicEventItem),
    };
    return base;
  }

  if (input.kind === 'acceptance') {
    const showAmount = payload.showAmount === true || payload.show_amount === true;
    const deliveryDate = asString(payload.deliveryDate ?? payload.delivery_date);
    const providerName = asString(payload.providerName).trim() || 'BW Solution Limited';
    const rawCompany = asString(payload.clientCompany).trim();
    const contactPerson = asString(payload.contactPerson).trim();
    const company = rawCompany || asString(payload.client || input.list?.customerName || input.list?.client).trim();
    const clientDisplay = contactPerson && company ? `${company} - ${contactPerson}` : company || contactPerson;
    const projectType = asString(payload.projectType || 'custom').trim() || 'custom';
    const monthlyValue = Math.max(0, asNumber(payload.monthly));
    const freeMonths = Math.max(0, Math.floor(asNumber(payload.freeMonths)));
    const hasMonthlyPlan = monthlyValue > 0;
    const warrantyMonths = payload.warrantyMonths === undefined || payload.warrantyMonths === null
      ? 1
      : Math.max(0, Math.floor(asNumber(payload.warrantyMonths)));
    const yearsRaw = Math.floor(asNumber(payload.years));
    const years = hasMonthlyPlan ? (yearsRaw >= 1 ? yearsRaw : 3) : Math.max(0, yearsRaw);
    const payMonthly = asString(payload.payMonthly).trim() || '每年預繳';
    const monthlyDesc = asString(payload.monthlyDesc);
    const showFinalPayment = payload.showFinalPayment !== false;
    const finalPercentRaw = asNumber(payload.finalPercent, 30);
    const finalPercent = finalPercentRaw >= 1 && finalPercentRaw <= 100 ? finalPercentRaw : 30;
    const finalOverride = Math.max(0, asNumber(payload.finalAmountOverride));
    const totalValue = Math.max(0, asNumber(payload.total));
    const finalAmount = finalOverride > 0 ? finalOverride : Math.round((totalValue * finalPercent) / 100);
    base.title = asString(payload.title);
    base.customer_name = clientDisplay;
    base.quote_date = deliveryDate;
    base.quote_no = asString(input.quoteNo || input.list?.no || payload.no);
    base.pm = asString(payload.pm || input.list?.pm);
    const items: PublicAcceptanceItem[] = publicItems(payload.items, (raw) => {
      const row = asRecord(raw);
      const title = asString(row.title).trim();
      const bullets = asString(row.bullets);
      if (!title && !bullets.trim()) return null;
      const spec = asString(row.spec_note).trim();
      const note = asString(row.acceptance_note).trim();
      const item: PublicAcceptanceItem = {
        title,
        bullets,
        accepted: row.accepted !== false,
      };
      if (spec) item.spec_note = spec;
      if (note) item.acceptance_note = note;
      // 金額欄位只存在於 show_amount = true 的白名單分支。
      if (showAmount) item.price = Math.max(0, asNumber(row.price));
      return item;
    });
    const acceptance: PublicAcceptanceDto = {
      show_amount: showAmount,
      no: base.quote_no,
      title: base.title,
      provider_name: providerName,
      client: clientDisplay,
      client_company: company,
      contact_person: contactPerson,
      contact: asString(payload.contact),
      pm: base.pm,
      source_quote_no: asString(payload.sourceQuoteNo ?? payload.source_quote_no),
      project_type: projectType,
      platform_desc: asString(payload.platformDesc),
      delivery_date: deliveryDate,
      warranty_start_date: asString(payload.warrantyStartDate ?? payload.warranty_start_date),
      warranty_months: warrantyMonths,
      free_months: freeMonths,
      years,
      pay_monthly: payMonthly,
      monthly_desc: monthlyDesc,
      has_monthly_plan: hasMonthlyPlan,
      brief: asString(payload.brief),
      delivery: asString(payload.delivery),
      acceptance_statement: asString(payload.acceptanceStatement),
      signed_method: input.signedMethod === 'offline_upload' ? 'offline_upload' : 'online',
      signed_upload_doc_id: asString(input.signedUploadDocId).trim() || null,
      items,
    };
    if (showAmount) {
      acceptance.total = totalValue;
      acceptance.discount_type = payload.discountType === 'amount' ? 'amount' : 'percent';
      acceptance.discount_value = Math.max(0, asNumber(payload.discountValue));
      acceptance.monthly = monthlyValue;
      acceptance.free_value = freeMonths * monthlyValue;
      acceptance.show_final_payment = showFinalPayment;
      acceptance.final_percent = finalPercent;
      acceptance.final_amount = finalAmount;
      acceptance.pay_final = asString(payload.payFinal);
    }
    base.acceptance = acceptance;
    return base;
  }

  const form = asRecord(payload.form);
  const items = publicItems(payload.items, publicWebItem);
  base.title = asString(form.title);
  base.customer_name = asString(input.list?.client ?? form.client ?? payload.client);
  base.quote_date = asString(input.list?.quoteDate ?? form.date ?? payload.quote_date);
  base.quote_no = asString(input.quoteNo || input.list?.no || form.no);
  base.pm = asString(form.pm || input.list?.pm);
  const prepay = form.prepayMonths;
  base.web = {
    type: asString(form.type || 'custom'),
    contact: asString(form.contact),
    brief: asString(form.brief),
    monthly: asNumber(input.list?.monthly ?? form.monthly),
    free_months: asNumber(form.freeMonths),
    years: asNumber(form.years),
    monthly_desc: asString(form.monthlyDesc),
    delivery: asString(form.delivery),
    plan_intro: asString(form.planIntro),
    dev_desc: asString(form.devDesc),
    pay_deposit: asString(form.payDeposit),
    pay_final: asString(form.payFinal),
    pay_monthly: asString(form.payMonthly),
    terms: asString(form.terms),
    discount_type: form.discountType === 'amount' ? 'amount' : 'percent',
    discount_value: Math.max(0, asNumber(form.discountValue)),
    show_monthly_total: form.showMonthlyTotal === true,
    prepay_months: prepay === '' || prepay == null ? '' : Math.max(0, asNumber(prepay)),
    stamp: form.stamp === true || status === 'completed',
    items,
  };
  return base;
}

export function publicDtoHasInternalFields(value: unknown): boolean {
  const blocked = ['cost', 'internal_note', 'estimated_cost', 'profit', 'margin'];
  const seen: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (blocked.includes(key)) seen.push(key);
      walk(child);
    }
  };
  walk(value);
  return seen.length > 0;
}

export type BudgetExpense = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  notes?: string;
  source?: 'manual' | 'quote';
  quote_ref?: string;
};

export type QuoteSyncLine = {
  id: string;
  kind: QuoteKind;
  status: QuoteStatus;
  version: number;
  currency: 'HKD' | 'CNY';
  quoteNo: string;
  oneOff: number;
  monthly: number;
  years: number;
  items: { name: string; cost: number }[];
};

export function isQuoteSyncMeta(item: { id?: string; quote_ref?: string | null }): boolean {
  return item.id === QUOTE_SYNC_META_ID || item.quote_ref === 'meta';
}

export function isRecurringQuoteIncomeNote(item: { notes?: string | null; quote_ref?: string | null }): boolean {
  if (item.notes === 'recurring') return true;
  return typeof item.quote_ref === 'string' && item.quote_ref.endsWith(':monthly');
}

function costItems(raw: unknown, nameKey: 'name' | 'title'): { name: string; cost: number }[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    const row = asRecord(item);
    return { name: asString(row[nameKey]), cost: Math.max(0, asNumber(row.cost)) };
  });
}

export function syncLineFromStoredQuote(row: {
  id: string;
  kind: QuoteKind;
  status: unknown;
  version: unknown;
  currency?: string | null;
  quote_no?: string | null;
  no?: string | null;
  total?: number | string | null;
  monthly?: number | string | null;
  payload: unknown;
}): QuoteSyncLine {
  const payload = asRecord(row.payload);
  const status = normalizeQuoteStatus(row.status);
  const version = Math.max(1, Math.floor(asNumber(row.version) || 1));
  if (row.kind === 'acceptance') {
    // 驗收單是獨立文件，永遠不計入 Pitching 財務彙總。
    return {
      id: row.id,
      kind: 'acceptance',
      status,
      version,
      currency: 'HKD',
      quoteNo: asString(row.quote_no || row.no),
      oneOff: 0,
      monthly: 0,
      years: 0,
      items: [],
    };
  }
  if (row.kind === 'event') {
    const items = costItems(payload.items, 'name');
    const subtotal = publicItems(payload.items, publicEventItem).reduce((sum, item) => sum + item.price, 0);
    return {
      id: row.id,
      kind: 'event',
      status,
      version,
      currency: row.currency === 'CNY' || payload.currency === 'CNY' ? 'CNY' : 'HKD',
      quoteNo: asString(row.quote_no),
      oneOff: discountedSubtotal(
        subtotal,
        asString(payload.discount_type),
        asNumber(payload.discount_value),
        payload.discount_enabled === true,
      ),
      monthly: 0,
      years: 0,
      items,
    };
  }
  const form = asRecord(payload.form);
  const priced = publicItems(payload.items, publicWebItem);
  const subtotal = priced.reduce((sum, item) => sum + item.price, 0);
  const computed = discountedSubtotal(subtotal, asString(form.discountType), asNumber(form.discountValue), true);
  const storedTotal = asNumber(row.total);
  return {
    id: row.id,
    kind: 'web',
    status,
    version,
    currency: 'HKD',
    quoteNo: asString(row.no || form.no),
    oneOff: Math.max(0, storedTotal || computed),
    monthly: asNumber(row.monthly ?? form.monthly),
    years: Math.max(0, asNumber(form.years)),
    items: costItems(payload.items, 'title'),
  };
}

export function syncQuoteBudget(input: {
  currentIncome: number | null;
  expenses: BudgetExpense[];
  quotes: QuoteSyncLine[];
}): {
  estimatedIncome: number;
  estimatedExpenses: BudgetExpense[];
  quoteIncomeHkd: number;
  fx: { CNY: number };
} {
  const fx = quoteFxSnapshot();
  const active = input.quotes.filter((quote) => quote.kind !== 'acceptance' && countsTowardQuoteRevenue(quote.status));
  let quoteIncome = 0;
  const quoteExpenses: BudgetExpense[] = [];

  for (const quote of active) {
    const currency = quoteCurrencyToSystem(quote.currency);
    const oneOffHkd = toHkd(quote.oneOff, currency);
    quoteIncome += oneOffHkd;
    quote.items.forEach((item, index) => {
      if (!(item.cost > 0)) return;
      quoteExpenses.push({
        id: `quote-cost-${quote.kind}-${quote.id}-${index}`,
        name: item.name || '報價成本',
        amount: toHkd(item.cost, currency),
        currency: 'HKD',
        source: 'quote',
        quote_ref: `${quote.kind}:${quote.id}:v${quote.version}:${index}`,
        ...(quote.currency === 'CNY' ? { notes: `fx:CNY@${fx.CNY}` } : {}),
      });
    });
    if (quote.monthly > 0) {
      const monthlyHkd = toHkd(quote.monthly, currency);
      const years = quote.years > 0 ? quote.years : 1;
      quoteExpenses.push({
        id: `quote-monthly-${quote.kind}-${quote.id}`,
        name: `月費 HKD ${monthlyHkd}／月 × 合約 ${years} 年`,
        amount: monthlyHkd,
        currency: 'HKD',
        source: 'quote',
        quote_ref: `${quote.kind}:${quote.id}:v${quote.version}:monthly`,
        notes: 'recurring',
      });
    }
  }

  quoteIncome = roundMoney(quoteIncome);
  const manual = input.expenses.filter(
    (item) =>
      (item.source || 'manual') !== 'quote' &&
      !isQuoteSyncMeta(item) &&
      item.id !== QUOTE_INCOME_ADJUSTMENT_ID,
  );
  const meta = input.expenses.find((item) => isQuoteSyncMeta(item));
  let previousQuoteIncome: number | null = null;
  if (meta?.notes) {
    try {
      const parsed = JSON.parse(meta.notes) as { quoteIncomeHkd?: unknown };
      const value = Number(parsed.quoteIncomeHkd);
      previousQuoteIncome = Number.isFinite(value) ? value : null;
    } catch {
      previousQuoteIncome = null;
    }
  }
  let delta = 0;
  if (previousQuoteIncome == null) {
    if (input.currentIncome != null && input.currentIncome !== 0) {
      delta = roundMoney(input.currentIncome - quoteIncome);
    }
  } else if (input.currentIncome != null) {
    delta = roundMoney(input.currentIncome - previousQuoteIncome);
  }
  const adjustment: BudgetExpense[] =
    delta === 0
      ? []
      : [
          {
            id: QUOTE_INCOME_ADJUSTMENT_ID,
            name: '手動收入調整',
            amount: 0,
            currency: 'HKD',
            source: 'manual',
            notes: `保留手動預計收入差額 HKD ${delta}`,
          },
        ];
  const nextMeta: BudgetExpense = {
    id: QUOTE_SYNC_META_ID,
    name: '報價同步紀錄',
    amount: 0,
    currency: 'HKD',
    source: 'quote',
    quote_ref: 'meta',
    notes: JSON.stringify({ quoteIncomeHkd: quoteIncome, fx }),
  };
  return {
    estimatedIncome: roundMoney(quoteIncome + delta),
    estimatedExpenses: [...manual, ...adjustment, ...quoteExpenses, nextMeta],
    quoteIncomeHkd: quoteIncome,
    fx,
  };
}

export type QuoteMailEvent = 'customer_signed' | 'declined' | 'comment' | 'expiring' | 'completed' | 'voided';

const MAIL_SUBJECT: Record<QuoteMailEvent, string> = {
  customer_signed: '客戶已簽署報價單 {quoteNo}',
  declined: '客戶已拒絕報價單 {quoteNo}',
  comment: '報價單有新留言 {quoteNo}',
  expiring: '報價連結將於 3 天內到期 {quoteNo}',
  completed: '報價單雙方已簽署 {quoteNo}',
  voided: '報價單已作廢 {quoteNo}',
};

export function quoteMailSubject(event: QuoteMailEvent, quoteNo: string): string {
  return MAIL_SUBJECT[event].replace('{quoteNo}', quoteNo || '（未編號）');
}

export function buildQuoteEsignEmail(input: {
  event: QuoteMailEvent;
  quoteNo: string;
  title: string;
  customerName: string;
  linkUrl: string;
  extra?: string;
  /** 驗收單沿用同一套通知信，只把文件稱呼換成「驗收單」。 */
  kind?: QuoteKind;
}): { subject: string; html: string } {
  const docLabel = input.kind === 'acceptance' ? '驗收單' : '報價單';
  const subject = quoteMailSubject(input.event, input.quoteNo).replace(/報價單/g, docLabel);
  const extra = input.extra?.trim() ? `<p style="margin:12px 0;color:#334155;">${escapeHtml(input.extra.trim())}</p>` : '';
  const html = `<div style="font-family:Arial,'PingFang HK',sans-serif;color:#0d1a2d;line-height:1.6;">
<p>${escapeHtml(subject)}</p>
<p>客戶：${escapeHtml(input.customerName || '—')}<br/>標題：${escapeHtml(input.title || '—')}<br/>編號：${escapeHtml(input.quoteNo || '—')}</p>
${extra}
<p>${input.event === 'voided'
    ? `這條${docLabel}連結已經失效。`
    : `<a href="${escapeHtml(input.linkUrl)}">開啟同一條${docLabel}連結</a>`}</p>
<p style="color:#64748b;font-size:12px;">這封信由 MPS ${docLabel}簽署流程自動寄出。</p>
</div>`;
  return { subject, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function addDaysIsoDate(isoDate: string, days: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function quoteToolHash(kind: QuoteKind): string {
  return kind === 'event' ? '#tools-center/quote-event' : '#tools-center/quote-web';
}

/**
 * 歸檔重試時挑出「這個版本完成之後才建立的現行檔案」。
 * 同名舊版 active 文件不算已歸檔；沒有版本時間時退回只看檔名。
 */
export function findActiveArchiveDoc<T extends { id: string; file_name?: string | null; created_at?: string | null }>(
  docs: readonly T[],
  fileName: string,
  sinceIso?: string | null,
): T | null {
  const since = sinceIso ? new Date(sinceIso).getTime() : NaN;
  return (
    docs.find((doc) => {
      if (doc.file_name !== fileName) return false;
      if (!Number.isFinite(since)) return true;
      const created = new Date(doc.created_at || 0).getTime();
      return Number.isFinite(created) && created >= since;
    }) ?? null
  );
}

/** 驗收單只適用於開發項目（system-dev）；BWT 類型 code 亦視為開發項目。 */
export function isSystemDevProjectType(
  type: { section?: string | null; code?: string | null } | null | undefined,
): boolean {
  return type?.section === 'system-dev' || (type?.code || '').toLowerCase().startsWith('bwt_');
}
