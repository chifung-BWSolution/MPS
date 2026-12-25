/**
 * 開發項目（Project）驗收單 · 純邏輯（無 React／Supabase 依賴）
 *
 * 編號建議、預設文案、payload 正規化守衛、主要報價 / Pitching fallback 同步、
 * 以及入口可見性與檔名規則。IO 在 `useProjectAcceptances.ts`。
 */
import { normalizeQuoteStatus } from './quoteEsign.ts';
import type {
  ProjectAcceptance,
  ProjectAcceptanceForm,
  ProjectAcceptanceItem,
  ProjectAcceptanceRow,
} from '../types/projectAcceptance.ts';

export const DEFAULT_ACCEPTANCE_STATEMENT =
  '茲確認本驗收單所列項目已按雙方確認之報價單內容交付，並經客戶依下列明細完成驗收。' +
  '本驗收單經雙方簽署後，即作為項目交付與驗收完成之憑證；保養期自保養起算日起計算。';

export const DEFAULT_ACCEPTANCE_DELIVERY = [
  '交付內容以本驗收單所列明細為準；本驗收單不構成對原報價範圍以外的新增承諾。',
  '保養期自保養起算日起計，涵蓋交付功能之瑕疵修正；第三方服務費用及新增需求另行報價。',
].join('\n');

export function todayISODate(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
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

function isoDateOnly(value: unknown): string {
  const textValue = asString(value).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(textValue) ? textValue.slice(0, 10) : '';
}

/** 編號建議：ACC + YYMM + 三位序號，取同期最大序號 +1（DB unique 是最後防線）。 */
export function suggestAcceptanceNo(existingNos: readonly string[], date = todayISODate()): string {
  const [year, month] = (date || todayISODate()).split('-');
  const prefix = `ACC-${(year || '').slice(2)}${month || ''}-`;
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  let max = 0;
  for (const no of existingNos) {
    const match = pattern.exec(String(no || '').trim());
    if (!match) continue;
    const sequence = Number(match[1]);
    if (Number.isFinite(sequence) && sequence > max) max = sequence;
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** 計算小計、折扣與合約總額（四捨五入至整數）。 */
export function acceptanceTotals(
  input: Pick<ProjectAcceptanceForm, 'items' | 'discountType' | 'discountValue'>,
): { subtotal: number; discount: number; total: number } {
  const items = Array.isArray(input.items) ? input.items : [];
  const subtotal = items.reduce((sum, item) => sum + Math.max(0, asNumber(item?.price)), 0);
  const rawValue = Math.max(0, asNumber(input.discountValue));
  const discount =
    rawValue > 0
      ? input.discountType === 'amount'
        ? Math.min(subtotal, rawValue)
        : Math.min(subtotal, Math.round((subtotal * rawValue) / 100))
      : 0;
  return { subtotal, discount, total: Math.max(0, subtotal - discount) };
}

export function emptyAcceptanceForm(date = todayISODate(), no = suggestAcceptanceNo([], date)): ProjectAcceptanceForm {
  return {
    no: no || suggestAcceptanceNo([], date),
    title: '',
    client: '',
    contact: '',
    pm: '',
    sourceQuoteNo: '',
    deliveryDate: date,
    warrantyStartDate: date,
    brief: '',
    showAmount: false,
    total: 0,
    discountType: 'percent',
    discountValue: 0,
    monthly: 0,
    payFinal: '',
    delivery: DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: DEFAULT_ACCEPTANCE_STATEMENT,
    stamp: false,
    items: [],
  };
}

export function normalizeAcceptanceItem(raw: unknown): ProjectAcceptanceItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const title = asString(row.title).trim();
  const bullets = asString(row.bullets);
  if (!title && !bullets.trim()) return null;
  const item: ProjectAcceptanceItem = {
    title,
    bullets,
    price: Math.max(0, asNumber(row.price)),
    accepted: row.accepted !== false,
  };
  const spec = asString(row.spec_note).trim();
  if (spec) item.spec_note = spec;
  const note = asString(row.acceptance_note).trim();
  if (note) item.acceptance_note = note;
  return item;
}

/** payload 正規化守衛：壞形狀一律回安全值，永不回傳成本或未知欄位。 */
export function normalizeAcceptanceForm(
  raw: unknown,
  defaults: Partial<ProjectAcceptanceForm> = {},
): ProjectAcceptanceForm {
  const base = { ...emptyAcceptanceForm(), ...defaults };
  const row = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const items = Array.isArray(row.items)
    ? row.items.map(normalizeAcceptanceItem).filter((item): item is ProjectAcceptanceItem => item !== null)
    : base.items;
  const discountType = row.discountType === 'amount' ? 'amount' : row.discountType === 'percent' ? 'percent' : base.discountType;
  const discountValue =
    row.discountValue === undefined || row.discountValue === null || row.discountValue === ''
      ? base.discountValue
      : Math.max(0, asNumber(row.discountValue));
  const normalizedItems = Array.isArray(row.items) ? items : base.items;
  const totalRaw = row.total === undefined || row.total === null || row.total === '' ? NaN : asNumber(row.total);
  const computedTotal = acceptanceTotals({ items: normalizedItems, discountType, discountValue }).total;
  const total = Number.isFinite(totalRaw) && totalRaw >= 0 ? totalRaw : computedTotal;
  const deliveryDate = row.deliveryDate === undefined ? base.deliveryDate : isoDateOnly(row.deliveryDate);
  const warrantyStartDate =
    row.warrantyStartDate === undefined ? base.warrantyStartDate || deliveryDate : isoDateOnly(row.warrantyStartDate);
  return {
    no: asString(row.no).trim() || base.no,
    title: asString(row.title).trim() || base.title,
    client: asString(row.client).trim() || base.client,
    contact: asString(row.contact, base.contact),
    pm: asString(row.pm, base.pm),
    sourceQuoteNo: asString(row.sourceQuoteNo).trim() || base.sourceQuoteNo,
    deliveryDate,
    warrantyStartDate,
    brief: asString(row.brief, base.brief),
    showAmount: row.showAmount === undefined ? base.showAmount === true : row.showAmount === true,
    total,
    discountType,
    discountValue,
    monthly: row.monthly === undefined ? base.monthly : Math.max(0, asNumber(row.monthly)),
    payFinal: asString(row.payFinal, base.payFinal),
    delivery: asString(row.delivery, base.delivery),
    acceptanceStatement: asString(row.acceptanceStatement, base.acceptanceStatement),
    stamp: row.stamp === undefined ? base.stamp === true : row.stamp === true,
    items: normalizedItems,
  };
}

/** Supabase 原始列 → 前端模型。 */
export function normalizeAcceptanceRow(row: ProjectAcceptanceRow): ProjectAcceptance {
  const payload = normalizeAcceptanceForm(row.payload, {
    no: asString(row.acceptance_no),
    title: asString(row.title),
    client: asString(row.client),
    sourceQuoteNo: asString(row.source_quote_no),
    deliveryDate: isoDateOnly(row.delivery_date),
    showAmount: row.show_amount === true,
  });
  return {
    id: row.id,
    acceptanceNo: row.acceptance_no,
    projectId: row.project_id,
    sourceQuoteId: row.source_quote_id ?? null,
    sourceQuoteNo: row.source_quote_no ?? (payload.sourceQuoteNo || null),
    client: row.client ?? (payload.client || null),
    title: row.title ?? (payload.title || null),
    deliveryDate: row.delivery_date ?? (payload.deliveryDate || null),
    showAmount: row.show_amount === true,
    payload,
    status: normalizeQuoteStatus(row.status),
    version: Math.max(1, Math.floor(asNumber(row.version, 1))),
    supersedesId: row.supersedes_id ?? null,
    declinedReason: row.declined_reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 來源報價（web_quotes 的 WebQuote 形狀，只讀需要的欄位）。 */
export interface AcceptanceWebQuoteSource {
  id?: string;
  no: string;
  quote_date?: string;
  form?: unknown;
  items?: unknown;
}

/**
 * 主要報價 → 驗收單表單。
 * 客戶、聯絡人、PM、標題、概述、交付與保養條款沿用報價單；明細同步為交付項目（預設已驗收）。
 */
export function buildAcceptanceFromWebQuote(
  quote: AcceptanceWebQuoteSource,
  options: { acceptanceNo: string; deliveryDate?: string; warrantyStartDate?: string },
): ProjectAcceptanceForm {
  const form = (quote.form && typeof quote.form === 'object' ? quote.form : {}) as Record<string, unknown>;
  const deliveryDate = isoDateOnly(options.deliveryDate) || todayISODate();
  const warrantyStartDate = isoDateOnly(options.warrantyStartDate) || deliveryDate;
  const items: ProjectAcceptanceItem[] = (Array.isArray(quote.items) ? quote.items : [])
    .map((entry: unknown) => {
      const raw = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const title = asString(raw.title).trim();
      const bullets = asString(raw.bullets);
      if (!title && !bullets.trim()) return null;
      const item: ProjectAcceptanceItem = {
        title,
        bullets,
        price: Math.max(0, asNumber(raw.price)),
        accepted: true,
      };
      const spec = asString(raw.spec_note).trim();
      if (spec) item.spec_note = spec;
      return item;
    })
    .filter((item): item is ProjectAcceptanceItem => item !== null);
  const discountType = form.discountType === 'amount' ? 'amount' : 'percent';
  const discountValue = Math.max(0, asNumber(form.discountValue));
  const totals = acceptanceTotals({ items, discountType, discountValue });
  const monthly = Math.max(0, asNumber(form.monthly));
  return normalizeAcceptanceForm({
    no: options.acceptanceNo,
    title: asString(form.title),
    client: asString(form.client),
    contact: asString(form.contact),
    pm: asString(form.pm),
    sourceQuoteNo: asString(quote.no || form.no),
    deliveryDate,
    warrantyStartDate,
    brief: asString(form.brief),
    showAmount: false,
    total: totals.total,
    discountType,
    discountValue,
    monthly,
    payFinal: asString(form.payFinal),
    delivery: asString(form.delivery) || DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: DEFAULT_ACCEPTANCE_STATEMENT,
    stamp: false,
    items,
  });
}

/** Pitching fallback 預填（與 fetchPitchingQuotePrefill 回傳同形狀）。 */
export interface AcceptanceProjectPrefill {
  pitchingCode?: string;
  customerName?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  pmName?: string;
  title?: string;
  description?: string;
  eventDate?: string;
  items?: unknown;
}

/**
 * 從未開過線上報價單的 Project 建驗收單：帶入 Pitching 基本資料與提案項目。
 * 提案項目 quantity × unit_price 折算成一次性金額（與活動報價的預填口徑一致）。
 */
export function buildAcceptanceFromProject(
  prefill: AcceptanceProjectPrefill,
  options: { acceptanceNo: string; deliveryDate?: string; warrantyStartDate?: string },
): ProjectAcceptanceForm {
  const deliveryDate = isoDateOnly(options.deliveryDate) || isoDateOnly(prefill.eventDate) || todayISODate();
  const warrantyStartDate = isoDateOnly(options.warrantyStartDate) || deliveryDate;
  const rawItems = Array.isArray(prefill.items) ? prefill.items : [];
  const items: ProjectAcceptanceItem[] = rawItems
    .map((entry: unknown) => {
      const raw = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      const name = asString(raw.name).trim();
      if (!name) return null;
      const item: ProjectAcceptanceItem = {
        title: name,
        bullets: asString(raw.description),
        price: Math.max(0, Math.round(asNumber(raw.quantity) * asNumber(raw.unit_price))),
        accepted: true,
      };
      return item;
    })
    .filter((item): item is ProjectAcceptanceItem => item !== null);
  const totals = acceptanceTotals({ items, discountType: 'percent', discountValue: 0 });
  const contact = [prefill.contactName, prefill.phone, prefill.email].map((part) => (part || '').trim()).filter(Boolean).join(' · ');
  return normalizeAcceptanceForm({
    no: options.acceptanceNo,
    title: asString(prefill.title),
    client: asString(prefill.customerName),
    contact,
    pm: asString(prefill.pmName),
    sourceQuoteNo: '',
    deliveryDate,
    warrantyStartDate,
    brief: asString(prefill.description),
    showAmount: false,
    total: totals.total,
    discountType: 'percent',
    discountValue: 0,
    monthly: 0,
    payFinal: '',
    delivery: DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: DEFAULT_ACCEPTANCE_STATEMENT,
    stamp: false,
    items,
  });
}

/** 「重新從報價單同步」：覆蓋內容欄位，保留驗收單編號、日期、金額開關、印章與已編修的驗收聲明。 */
export function mergeResyncedAcceptance(
  current: ProjectAcceptanceForm,
  synced: ProjectAcceptanceForm,
): ProjectAcceptanceForm {
  return normalizeAcceptanceForm({
    ...synced,
    no: current.no,
    deliveryDate: current.deliveryDate || synced.deliveryDate,
    warrantyStartDate: current.warrantyStartDate || synced.warrantyStartDate,
    showAmount: current.showAmount,
    stamp: current.stamp,
    acceptanceStatement: current.acceptanceStatement || synced.acceptanceStatement,
  });
}

/** 金額開關即時反映到表單總額（以明細與折扣重算）。 */
export function withRecalculatedTotal(form: ProjectAcceptanceForm): ProjectAcceptanceForm {
  return { ...form, total: acceptanceTotals(form).total };
}

/**
 * 入口可見性：僅「開發項目（system-dev）→ Project」且狀態 confirmed / closed 可見。
 * Pitching 階段（initial / following_up）與市場項目皆不可見。
 */
export function canOpenAcceptanceEntry(moduleId: string, record: { status: string }): boolean {
  return moduleId === 'system-dev' && (record.status === 'confirmed' || record.status === 'closed');
}

function safeNamePart(value: string, fallback: string): string {
  const cleaned = value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

/** 驗收單檔名：BWTAcceptance-{客戶}-{專案}[(stamped)].pdf */
export function acceptancePdfFileName(customer: string, project: string, stamped = false): string {
  return `BWTAcceptance-${safeNamePart(customer, 'client')}-${safeNamePart(project, 'project')}${stamped ? ' (stamped)' : ''}.pdf`;
}
