/**
 * 開發項目（Project）驗收單 · 純邏輯（無 React／Supabase 依賴）
 *
 * 編號建議、v2.0 日期推算、平台映射、客戶名稱拆分、金額計算、動態文案、
 * 兩層必填校驗、payload 正規化守衛、主要報價 / Pitching fallback 同步，
 * 以及入口可見性與檔名規則。IO 在 `useProjectAcceptances.ts`。
 */
import { normalizeQuoteStatus } from './quoteEsign.ts';
import type {
  ProjectAcceptance,
  ProjectAcceptanceForm,
  ProjectAcceptanceItem,
  ProjectAcceptanceRow,
} from '../types/projectAcceptance.ts';

export const LEGACY_ACCEPTANCE_STATEMENT =
  '茲確認本驗收單所列項目已按雙方確認之報價單內容交付，並經客戶依下列明細完成驗收。' +
  '本驗收單經雙方簽署後，即作為項目交付與驗收完成之憑證；保養期自保養起算日起計算。';

export const DEFAULT_ACCEPTANCE_STATEMENT =
  '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用。';

export const DEFAULT_ACCEPTANCE_DELIVERY = [
  '交付內容以本驗收單所列明細為準；本驗收單不構成對原報價範圍以外的新增承諾。',
  '保養期自保養起算日起計，涵蓋交付功能之瑕疵修正；第三方服務費用及新增需求另行報價。',
].join('\n');

export const DEFAULT_ACCEPTANCE_PROVIDER = 'BW Solution Limited';

/** 實拍第 6 項標準收尾條目；保留供舊資料／工具函數使用，編輯器已不再提供一鍵追加入口。 */
export const FINAL_TEST_DELIVERY_ITEM: Readonly<Omit<ProjectAcceptanceItem, 'accepted' | 'price'>> = {
  title: '系統測試、教育訓練與交付文件',
  bullets: '已完成系統功能單元測試與負載壓力檢測。\n已提供集中培訓會議、操作疑問解答。',
};

export type AcceptanceProjectType = 'erp' | 'pos' | 'custom' | 'framer' | 'shopify' | 'booking';

export interface AcceptancePlatformProfile {
  platformDesc: string;
  warrantyMonths: number;
}

/** web_quotes.form.type → 平台形式說明與預設保用月數。 */
export const ACCEPTANCE_PLATFORM_BY_TYPE: Record<AcceptanceProjectType, AcceptancePlatformProfile> = {
  erp: { platformDesc: '雲端網頁系統，支援電腦及手機瀏覽器', warrantyMonths: 1 },
  pos: { platformDesc: '雲端 SaaS 系統，支援電腦、平板及手機瀏覽器', warrantyMonths: 1 },
  custom: { platformDesc: '雲端網頁系統，電腦及手機瀏覽器可用', warrantyMonths: 1 },
  framer: { platformDesc: '基於 Framer 之響應式網頁，優化桌面及手機瀏覽體驗', warrantyMonths: 3 },
  shopify: { platformDesc: '基於 Shopify 之響應式電商系統，支援跨平台瀏覽', warrantyMonths: 3 },
  booking: { platformDesc: '響應式線上預約系統，支援桌面及手機裝置', warrantyMonths: 12 },
};

export function resolveAcceptanceProjectType(value: unknown): AcceptanceProjectType {
  const key = asString(value).trim().toLowerCase();
  return (Object.prototype.hasOwnProperty.call(ACCEPTANCE_PLATFORM_BY_TYPE, key)
    ? key
    : 'custom') as AcceptanceProjectType;
}

export function acceptancePlatformForType(type: unknown): AcceptancePlatformProfile {
  return ACCEPTANCE_PLATFORM_BY_TYPE[resolveAcceptanceProjectType(type)];
}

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
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isoDateOnly(value: unknown): string {
  const textValue = asString(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(textValue) ? textValue : '';
}

/** 四捨五入至整數並加千分位，用於條款金額字串（HKD $38,800）。 */
export function formatAcceptanceAmount(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(safe);
}

// ---------------------------------------------------------------------------
// 日期推算引擎（UTC 字串解析，不受時區偏移影響）
// ---------------------------------------------------------------------------

interface IsoParts {
  year: number;
  month: number;
  day: number;
}

function parseIsoDate(value: unknown): IsoParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asString(value).trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function toIso(parts: IsoParts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/**
 * 加減整數月，末日 clamp 至目標月份最後一天（例如 2027-01-31 + 1 月 → 2027-02-28）。
 * 無效日期回空字串。
 */
export function addMonths(iso: string, months: number): string {
  const parts = parseIsoDate(iso);
  if (!parts || !Number.isFinite(months)) return '';
  const delta = Math.trunc(months);
  const total = parts.year * 12 + (parts.month - 1) + delta;
  const year = Math.floor(total / 12);
  const monthIndex = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return toIso({ year, month: monthIndex + 1, day: Math.min(parts.day, lastDay) });
}

/** 完整 N 個月期間的最後一日：addMonths 後減一日（例如 2027-01-01 + 1 月 → 2027-01-31）。 */
export function addMonthsMinusOneDay(iso: string, months: number): string {
  const added = addMonths(iso, months);
  const parts = parseIsoDate(added);
  if (!parts) return '';
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - 1));
  return toIso({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

/** YYYY-MM-DD → YYYY年M月D日（月、日不補前導零）。 */
export function formatDateZh(iso: string): string {
  const parts = parseIsoDate(iso);
  if (!parts) return '';
  return `${parts.year}年${parts.month}月${parts.day}日`;
}

// ---------------------------------------------------------------------------
// 客戶公司名 / 聯絡人 / 聯絡方式拆分
// ---------------------------------------------------------------------------

export interface AcceptanceClientRecord {
  company_name_zh?: string | null;
  company_name_en?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface AcceptanceClientSplitInput {
  clientRecord?: AcceptanceClientRecord | null;
  formClient?: string | null;
  formContact?: string | null;
}

export interface AcceptanceClientSplit {
  clientCompany: string;
  contactPerson: string;
  contact: string;
  client: string;
}

const CLIENT_DELIMITERS = [' - ', ' / ', ' · '];

function splitRawClient(value: string): { company: string; person: string } {
  const raw = value.trim();
  if (!raw) return { company: '', person: '' };
  let index = -1;
  let marker = '';
  for (const delimiter of CLIENT_DELIMITERS) {
    const found = raw.indexOf(delimiter);
    if (found >= 0 && (index < 0 || found < index)) {
      index = found;
      marker = delimiter;
    }
  }
  if (index < 0) return { company: raw, person: '' };
  return {
    company: raw.slice(0, index).trim(),
    person: raw.slice(index + marker.length).trim(),
  };
}

function parseContactText(value: string): { phone: string; email: string; rest: string } {
  let rest = value.trim();
  let phone = '';
  const phoneMatch = rest.match(/\+?\d[\d\s\-()]{4,}\d/);
  if (phoneMatch?.[0] && phoneMatch[0].replace(/\D/g, '').length >= 6) {
    phone = phoneMatch[0].trim().replace(/\s+/g, ' ');
    rest = rest.replace(phoneMatch[0], ' ');
  }
  let email = '';
  const emailMatch = rest.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch?.[0]) {
    email = emailMatch[0].trim();
    rest = rest.replace(emailMatch[0], ' ');
  }
  rest = rest.replace(/^[\s,，;；/|·\-]+|[\s,，;；/|·\-]+$/g, '').trim();
  return { phone, email, rest };
}

/**
 * 客戶名稱拆分：
 * 1. 優先使用 quotation_client_list 主檔（純公司名、聯絡人、電話→電郵）。
 * 2. 沒有主檔時解析 web_quotes.form.client（` - ` / ` / ` / ` · ` 第一個分隔符）與 form.contact。
 */
export function splitClientCompanyAndContact(input: AcceptanceClientSplitInput): AcceptanceClientSplit {
  const master = input.clientRecord;
  const masterCompany = (master?.company_name_zh || master?.company_name_en || '').trim();
  const masterPerson = (master?.contact_person || '').trim();
  const masterContact = (master?.phone || '').trim() || (master?.email || '').trim();
  const rawClient = splitRawClient(asString(input.formClient));
  const rawContact = parseContactText(asString(input.formContact));
  const clientCompany = masterCompany || rawClient.company;
  const contactPerson = masterPerson || rawClient.person || rawContact.rest;
  const contact = masterContact || rawContact.phone || rawContact.email;
  const client = clientCompany && contactPerson
    ? `${clientCompany} - ${contactPerson}`
    : clientCompany || contactPerson;
  return { clientCompany, contactPerson, contact, client };
}

/** 由公司名與聯絡人組出相容顯示欄位。 */
export function composeAcceptanceClient(clientCompany: string, contactPerson: string): string {
  const company = (clientCompany || '').trim();
  const person = (contactPerson || '').trim();
  return company && person ? `${company} - ${person}` : company || person;
}

// ---------------------------------------------------------------------------
// 編號、合計、空白表單
// ---------------------------------------------------------------------------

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

export function acceptanceFreeValue(form: Pick<ProjectAcceptanceForm, 'freeMonths' | 'monthly'>): number {
  return Math.max(0, Math.floor(asNumber(form.freeMonths))) * Math.max(0, asNumber(form.monthly));
}

/** 尾款金額：自訂金額（override）優先，否則總額 × 比例四捨五入。 */
export function acceptanceFinalAmount(
  form: Pick<ProjectAcceptanceForm, 'finalAmountOverride' | 'finalPercent' | 'total'>,
): number {
  const override = Math.max(0, asNumber(form.finalAmountOverride));
  if (override > 0) return override;
  const total = Math.max(0, asNumber(form.total));
  const percent = Math.min(100, Math.max(1, asNumber(form.finalPercent, 30)));
  return Math.round((total * percent) / 100);
}

export function acceptanceWarrantyEndDate(
  form: Pick<ProjectAcceptanceForm, 'warrantyStartDate' | 'deliveryDate' | 'warrantyMonths'>,
): string {
  const months = Math.floor(asNumber(form.warrantyMonths));
  if (months <= 0) return '';
  const base = isoDateOnly(form.warrantyStartDate) || isoDateOnly(form.deliveryDate);
  return base ? addMonthsMinusOneDay(base, months) : '';
}

export function acceptanceFreeEndDate(
  form: Pick<ProjectAcceptanceForm, 'deliveryDate' | 'freeMonths'>,
): string {
  const months = Math.floor(asNumber(form.freeMonths));
  if (months <= 0) return '';
  const base = isoDateOnly(form.deliveryDate);
  return base ? addMonthsMinusOneDay(base, months) : '';
}

export function acceptanceBillingStartDate(
  form: Pick<ProjectAcceptanceForm, 'deliveryDate' | 'freeMonths'>,
): string {
  const base = isoDateOnly(form.deliveryDate);
  if (!base) return '';
  return addMonths(base, Math.max(0, Math.floor(asNumber(form.freeMonths))));
}

export function emptyAcceptanceForm(date = todayISODate(), no = suggestAcceptanceNo([], date)): ProjectAcceptanceForm {
  const deliveryDate = isoDateOnly(date) || todayISODate();
  const profile = ACCEPTANCE_PLATFORM_BY_TYPE.custom;
  return {
    no: no || suggestAcceptanceNo([], date),
    title: '',
    providerName: DEFAULT_ACCEPTANCE_PROVIDER,
    clientCompany: '',
    contactPerson: '',
    client: '',
    contact: '',
    pm: '',
    sourceQuoteNo: '',
    projectType: 'custom',
    platformDesc: profile.platformDesc,
    deliveryDate,
    warrantyStartDate: deliveryDate,
    warrantyMonths: profile.warrantyMonths,
    brief: '',
    showAmount: false,
    total: 0,
    discountType: 'percent',
    discountValue: 0,
    monthly: 0,
    freeMonths: 0,
    years: 3,
    payMonthly: '每年預繳',
    monthlyDesc: '',
    showFinalPayment: true,
    finalPercent: 30,
    finalAmountOverride: 0,
    payFinal: '',
    delivery: DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: '',
    stamp: false,
    items: [],
  };
}

export function buildFinalTestDeliveryItem(): ProjectAcceptanceItem {
  return {
    title: FINAL_TEST_DELIVERY_ITEM.title,
    bullets: FINAL_TEST_DELIVERY_ITEM.bullets,
    price: 0,
    accepted: false,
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

/** payload 正規化守衛：壞形狀一律回安全值，永不回傳成本或未知欄位；v1.0 舊資料自動補新欄位。 */
export function normalizeAcceptanceForm(
  raw: unknown,
  defaults: Partial<ProjectAcceptanceForm> = {},
): ProjectAcceptanceForm {
  const base: ProjectAcceptanceForm = { ...emptyAcceptanceForm(), ...defaults };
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
  const monthly = row.monthly === undefined ? base.monthly : Math.max(0, asNumber(row.monthly));

  const isNewShape =
    row.clientCompany !== undefined ||
    row.contactPerson !== undefined ||
    row.providerName !== undefined ||
    row.projectType !== undefined ||
    row.warrantyMonths !== undefined;

  const rawClient = asString(row.client, base.client).trim();
  const rawContact = asString(row.contact, base.contact);
  let clientSplit: AcceptanceClientSplit;
  if (isNewShape) {
    const clientCompany = asString(row.clientCompany, base.clientCompany).trim();
    const contactPerson = asString(row.contactPerson, base.contactPerson).trim();
    clientSplit = {
      clientCompany,
      contactPerson,
      contact: rawContact,
      client: composeAcceptanceClient(clientCompany, contactPerson),
    };
  } else {
    clientSplit = splitClientCompanyAndContact({ formClient: rawClient, formContact: rawContact });
  }

  const projectType = resolveAcceptanceProjectType(row.projectType === undefined ? base.projectType : row.projectType);
  const profile = ACCEPTANCE_PLATFORM_BY_TYPE[projectType];
  const platformDesc =
    row.platformDesc === undefined
      ? asString(base.platformDesc).trim() || profile.platformDesc
      : asString(row.platformDesc, profile.platformDesc);
  const warrantyMonthsRaw = row.warrantyMonths === undefined || row.warrantyMonths === null || row.warrantyMonths === ''
    ? profile.warrantyMonths
    : Math.max(0, Math.floor(asNumber(row.warrantyMonths, profile.warrantyMonths)));
  const freeMonthsRaw = row.freeMonths === undefined || row.freeMonths === null || row.freeMonths === ''
    ? base.freeMonths
    : Math.max(0, Math.floor(asNumber(row.freeMonths)));
  const yearsRaw = row.years === undefined || row.years === null || row.years === ''
    ? (monthly > 0 ? 3 : base.years)
    : Math.max(0, Math.floor(asNumber(row.years)));
  const payMonthly = row.payMonthly === undefined
    ? (asString(base.payMonthly).trim() || '每年預繳')
    : asString(row.payMonthly, base.payMonthly).trim();
  const monthlyDesc = asString(row.monthlyDesc, base.monthlyDesc);
  const showFinalPayment = row.showFinalPayment === undefined
    ? base.showFinalPayment !== false
    : row.showFinalPayment === true;
  const finalPercentRaw = row.finalPercent === undefined || row.finalPercent === null || row.finalPercent === ''
    ? asNumber(base.finalPercent, 30)
    : asNumber(row.finalPercent, 30);
  const finalPercent = finalPercentRaw >= 1 && finalPercentRaw <= 100 ? finalPercentRaw : 30;
  const finalAmountOverride = row.finalAmountOverride === undefined || row.finalAmountOverride === null || row.finalAmountOverride === ''
    ? Math.max(0, asNumber(base.finalAmountOverride))
    : Math.max(0, asNumber(row.finalAmountOverride));

  const rawStatement = row.acceptanceStatement === undefined
    ? asString(base.acceptanceStatement)
    : asString(row.acceptanceStatement, '');
  const acceptanceStatement = rawStatement.trim() === LEGACY_ACCEPTANCE_STATEMENT ? '' : rawStatement;

  return {
    no: asString(row.no).trim() || base.no,
    title: asString(row.title).trim() || base.title,
    providerName: row.providerName === undefined
      ? asString(base.providerName, DEFAULT_ACCEPTANCE_PROVIDER).trim()
      : asString(row.providerName, '').trim(),
    clientCompany: clientSplit.clientCompany,
    contactPerson: clientSplit.contactPerson,
    client: clientSplit.client,
    contact: clientSplit.contact,
    pm: asString(row.pm, base.pm),
    sourceQuoteNo: asString(row.sourceQuoteNo).trim() || base.sourceQuoteNo,
    projectType,
    platformDesc,
    deliveryDate,
    warrantyStartDate,
    warrantyMonths: warrantyMonthsRaw,
    brief: asString(row.brief, base.brief),
    showAmount: row.showAmount === undefined ? base.showAmount === true : row.showAmount === true,
    total,
    discountType,
    discountValue,
    monthly,
    freeMonths: freeMonthsRaw,
    years: yearsRaw,
    payMonthly,
    monthlyDesc,
    showFinalPayment,
    finalPercent,
    finalAmountOverride,
    payFinal: asString(row.payFinal, base.payFinal),
    delivery: asString(row.delivery, base.delivery),
    acceptanceStatement,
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
    signedUploadDocId: row.signed_upload_doc_id ?? null,
    signedMethod: row.signed_method === 'offline_upload' ? 'offline_upload' : 'online',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ---------------------------------------------------------------------------
// 同步來源 → 驗收單表單
// ---------------------------------------------------------------------------

/** 來源報價（web_quotes 的 WebQuote 形狀，只讀需要的欄位）。 */
export interface AcceptanceWebQuoteSource {
  id?: string;
  no: string;
  quote_date?: string;
  form?: unknown;
  items?: unknown;
  total?: number | null;
}

function cleanedAcceptanceTitle(value: unknown): string {
  return asString(value)
    .replace(/書面報價單|書面報價|報價單/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 主要報價 → 驗收單表單（v2.0 完整同步）。
 * - 客戶名稱由主檔或 form.client / form.contact 拆分為純公司名、聯絡人與聯絡方式。
 * - 同步 freeMonths / years / monthlyDesc / payMonthly / type → platformDesc 與 warrantyMonths。
 * - 交付項目預設 accepted = false（線上逐項勾選；紙本列印空白方框）。
 */
export function buildAcceptanceFromWebQuote(
  quote: AcceptanceWebQuoteSource,
  options: {
    acceptanceNo: string;
    deliveryDate?: string;
    warrantyStartDate?: string;
    clientRecord?: AcceptanceClientRecord | null;
  },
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
        accepted: false,
      };
      const spec = asString(raw.spec_note).trim();
      if (spec) item.spec_note = spec;
      return item;
    })
    .filter((item): item is ProjectAcceptanceItem => item !== null);
  const discountType = form.discountType === 'amount' ? 'amount' : 'percent';
  const discountValue = Math.max(0, asNumber(form.discountValue));
  const totals = acceptanceTotals({ items, discountType, discountValue });
  const fallbackTotal = Math.max(0, asNumber(quote.total ?? form.total));
  const total = items.length > 0 ? totals.total : fallbackTotal;
  const monthly = Math.max(0, asNumber(form.monthly));
  const freeMonths = Math.max(0, Math.floor(asNumber(form.freeMonths)));
  const rawYears = Math.max(0, Math.floor(asNumber(form.years)));
  const years = monthly > 0 ? (rawYears >= 1 ? rawYears : 3) : rawYears;
  const payMonthly = asString(form.payMonthly).trim() || '每年預繳';
  const monthlyDesc = asString(form.monthlyDesc);
  const projectType = resolveAcceptanceProjectType(form.type);
  const profile = ACCEPTANCE_PLATFORM_BY_TYPE[projectType];
  const client = splitClientCompanyAndContact({
    clientRecord: options.clientRecord ?? null,
    formClient: asString(form.client),
    formContact: asString(form.contact),
  });
  return normalizeAcceptanceForm({
    no: options.acceptanceNo,
    title: cleanedAcceptanceTitle(form.title),
    providerName: DEFAULT_ACCEPTANCE_PROVIDER,
    clientCompany: client.clientCompany,
    contactPerson: client.contactPerson,
    client: client.client,
    contact: client.contact,
    pm: asString(form.pm),
    sourceQuoteNo: asString(quote.no || form.no).trim(),
    projectType,
    platformDesc: profile.platformDesc,
    deliveryDate,
    warrantyStartDate,
    warrantyMonths: profile.warrantyMonths,
    brief: asString(form.brief),
    showAmount: false,
    total,
    discountType,
    discountValue,
    monthly,
    freeMonths,
    years,
    payMonthly,
    monthlyDesc,
    showFinalPayment: true,
    finalPercent: 30,
    finalAmountOverride: 0,
    payFinal: '',
    delivery: asString(form.delivery) || DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: '',
    stamp: false,
    items,
  });
}

/** Pitching fallback 預填（與 fetchPitchingQuotePrefill 回傳同形狀）。 */
export interface AcceptanceProjectPrefill {
  pitchingCode?: string;
  customerName?: string;
  companyName?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  pmName?: string;
  title?: string;
  description?: string;
  eventDate?: string;
  projectType?: string;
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
        accepted: false,
      };
      return item;
    })
    .filter((item): item is ProjectAcceptanceItem => item !== null);
  const totals = acceptanceTotals({ items, discountType: 'percent', discountValue: 0 });
  const hasStructuredClient = Boolean(
    (prefill.companyName || '').trim() || (prefill.contactName || '').trim() || (prefill.phone || '').trim() || (prefill.email || '').trim(),
  );
  const client = splitClientCompanyAndContact({
    clientRecord: hasStructuredClient
      ? {
          company_name_zh: prefill.companyName || '',
          contact_person: prefill.contactName || '',
          phone: prefill.phone || '',
          email: prefill.email || '',
        }
      : null,
    formClient: prefill.customerName || '',
    formContact: [prefill.contactName, prefill.phone, prefill.email].map((part) => (part || '').trim()).filter(Boolean).join(' '),
  });
  const projectType = resolveAcceptanceProjectType(prefill.projectType);
  const profile = ACCEPTANCE_PLATFORM_BY_TYPE[projectType];
  return normalizeAcceptanceForm({
    no: options.acceptanceNo,
    title: asString(prefill.title),
    providerName: DEFAULT_ACCEPTANCE_PROVIDER,
    clientCompany: client.clientCompany,
    contactPerson: client.contactPerson,
    client: client.client,
    contact: client.contact,
    pm: asString(prefill.pmName),
    sourceQuoteNo: '',
    projectType,
    platformDesc: profile.platformDesc,
    deliveryDate,
    warrantyStartDate,
    warrantyMonths: profile.warrantyMonths,
    brief: asString(prefill.description),
    showAmount: false,
    total: totals.total,
    discountType: 'percent',
    discountValue: 0,
    monthly: 0,
    freeMonths: 0,
    years: 3,
    payMonthly: '每年預繳',
    monthlyDesc: '',
    showFinalPayment: true,
    finalPercent: 30,
    finalAmountOverride: 0,
    payFinal: '',
    delivery: DEFAULT_ACCEPTANCE_DELIVERY,
    acceptanceStatement: '',
    stamp: false,
    items,
  });
}

/** 「重新從報價單同步」：覆蓋內容欄位，保留驗收單編號、日期、金額開關、印章、手動尾款設定與已編修聲明。 */
export function mergeResyncedAcceptance(
  current: ProjectAcceptanceForm,
  synced: ProjectAcceptanceForm,
): ProjectAcceptanceForm {
  return normalizeAcceptanceForm({
    ...synced,
    no: current.no,
    providerName: current.providerName || synced.providerName,
    deliveryDate: current.deliveryDate || synced.deliveryDate,
    warrantyStartDate: current.warrantyStartDate || synced.warrantyStartDate,
    showAmount: current.showAmount,
    stamp: current.stamp,
    finalPercent: current.finalPercent,
    finalAmountOverride: current.finalAmountOverride,
    showFinalPayment: current.showFinalPayment,
    payFinal: current.payFinal,
    acceptanceStatement: current.acceptanceStatement || synced.acceptanceStatement,
  });
}

/** 金額開關即時反映到表單總額（以明細與折扣重算）。 */
export function withRecalculatedTotal(form: ProjectAcceptanceForm): ProjectAcceptanceForm {
  return { ...form, total: acceptanceTotals(form).total };
}

// ---------------------------------------------------------------------------
// 動態文案生成
// ---------------------------------------------------------------------------

export function buildAcceptanceIntroText(
  form: Pick<ProjectAcceptanceForm, 'sourceQuoteNo' | 'platformDesc'>,
): string {
  const quoteNo = asString(form.sourceQuoteNo).trim();
  const platformDesc = asString(form.platformDesc).trim();
  const lead = quoteNo
    ? `本系統已依據合約（報價單號：${quoteNo}）完成開發並完整交付`
    : '本系統已完成開發並完整交付';
  const descPart = platformDesc ? `（${platformDesc}）` : '';
  return `${lead}${descPart}，主要包含以下核心功能與服務：`;
}

export function buildMonthlyPlanTitle(
  form: Pick<ProjectAcceptanceForm, 'freeMonths' | 'years'>,
): string {
  const base = Math.max(0, Math.floor(asNumber(form.freeMonths))) > 0
    ? '月費服務方案與免費贈送期'
    : '月費服務方案';
  const years = Math.max(0, Math.floor(asNumber(form.years)));
  return years > 0 ? `${base}（合約期 ${years} 年）` : base;
}

export function buildMonthlyPlanBullets(
  form: Pick<
    ProjectAcceptanceForm,
    'deliveryDate' | 'monthly' | 'freeMonths' | 'years' | 'payMonthly' | 'showAmount'
  >,
  showAmount: boolean = form.showAmount === true,
): string[] {
  const monthly = Math.max(0, asNumber(form.monthly));
  if (monthly <= 0) return [];
  const delivery = isoDateOnly(form.deliveryDate);
  const deliveryZh = formatDateZh(delivery);
  const freeMonths = Math.max(0, Math.floor(asNumber(form.freeMonths)));
  const years = Math.max(0, Math.floor(asNumber(form.years)));
  const payMonthly = asString(form.payMonthly).trim() || '每年預繳';
  const amountPart = showAmount ? `（HKD $${formatAcceptanceAmount(monthly)}/月）` : '';
  if (freeMonths > 0) {
    const freeEndZh = formatDateZh(acceptanceFreeEndDate({ deliveryDate: delivery, freeMonths }));
    const valuePart = showAmount
      ? `，價值 HKD $${formatAcceptanceAmount(acceptanceFreeValue({ freeMonths, monthly }))}`
      : '';
    const billingStartZh = formatDateZh(acceptanceBillingStartDate({ deliveryDate: delivery, freeMonths }));
    return [
      `依合約規定，首 ${freeMonths} 個月系統月費服務為免費贈送（${deliveryZh}至${freeEndZh} 止${valuePart}）。`,
      `定期月費${amountPart}將自系統交付後第 ${freeMonths + 1} 個月起開始收取，即 ${billingStartZh} 起按合約條款${payMonthly}，直至 ${years} 年合約期滿。`,
    ];
  }
  return [
    `定期月費${amountPart}將自系統交付上線日（${deliveryZh}）起開始收取，按合約條款${payMonthly}，直至 ${years} 年合約期滿。`,
  ];
}

export interface AcceptanceMaintenanceSection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
}

/** 二、交付保用期與維護說明：依數值動態顯隱，回傳順序即章節內編號順序。 */
export function buildAcceptanceMaintenanceSections(
  form: ProjectAcceptanceForm,
  showAmountOverride?: boolean,
): AcceptanceMaintenanceSection[] {
  const showAmount = showAmountOverride ?? form.showAmount === true;
  const sections: AcceptanceMaintenanceSection[] = [];
  const warrantyMonths = Math.max(0, Math.floor(asNumber(form.warrantyMonths)));
  if (warrantyMonths > 0) {
    const deliveryZh = formatDateZh(isoDateOnly(form.deliveryDate));
    const endZh = formatDateZh(acceptanceWarrantyEndDate(form));
    const endPart = endZh ? `（至 ${endZh} 止）` : '';
    sections.push({
      title: `系統保用期（約 ${warrantyMonths} 個月）`,
      paragraphs: [
        `系統自 ${deliveryZh} 正式交付上線起，提供約 ${warrantyMonths} 個月 的免費保用期${endPart}。期間客戶可就已確認開發範圍內之系統缺陷進行修正及細微調整。`,
      ],
    });
  }
  const monthly = Math.max(0, asNumber(form.monthly));
  if (monthly > 0) {
    sections.push({
      title: buildMonthlyPlanTitle(form),
      bullets: buildMonthlyPlanBullets(form, showAmount),
    });
    if (asString(form.monthlyDesc).trim()) {
      sections.push({
        title: '月費包含服務與技術支援',
        paragraphs: [asString(form.monthlyDesc).trim()],
      });
    }
  }
  return sections;
}

export function shouldShowAcceptanceFinalPayment(
  form: Pick<ProjectAcceptanceForm, 'showAmount' | 'showFinalPayment' | 'finalAmountOverride' | 'finalPercent' | 'total'>,
): boolean {
  return form.showAmount === true && form.showFinalPayment !== false && acceptanceFinalAmount(form) > 0;
}

/** 三、開發尾款支付說明：空白時依金額、總額與比例即時組裝；showAmount = false 時回空字串。 */
export function buildFinalPaymentText(
  form: Pick<
    ProjectAcceptanceForm,
    'showAmount' | 'showFinalPayment' | 'finalAmountOverride' | 'finalPercent' | 'total' | 'payFinal'
  >,
): string {
  if (!shouldShowAcceptanceFinalPayment(form)) return '';
  const manual = asString(form.payFinal).trim();
  if (manual) return manual;
  const finalAmount = acceptanceFinalAmount(form);
  const total = Math.max(0, asNumber(form.total));
  const percent = Math.min(100, Math.max(1, asNumber(form.finalPercent, 30)));
  const totalPart = total > 0
    ? `（總開發費用 HKD $${formatAcceptanceAmount(total)} 之 ${percent}%）`
    : '';
  return `請貴公司在確認並簽署本驗收單後，安排支付一次性系統開發尾款 HKD $${formatAcceptanceAmount(finalAmount)}${totalPart}，具體付款金額、截止日期及轉帳詳情請參閱隨附之發票（Invoice）。`;
}

/** 確認聲明：依實際顯示的保用期／月費／尾款子句動態組裝。 */
export function buildAcceptanceStatement(
  form: Pick<
    ProjectAcceptanceForm,
    | 'warrantyMonths'
    | 'monthly'
    | 'showAmount'
    | 'showFinalPayment'
    | 'finalAmountOverride'
    | 'finalPercent'
    | 'total'
  >,
): string {
  const clauses: string[] = [];
  if (Math.max(0, Math.floor(asNumber(form.warrantyMonths))) > 0) clauses.push('保用期');
  if (Math.max(0, asNumber(form.monthly)) > 0) clauses.push('後續月費預繳安排');
  if (shouldShowAcceptanceFinalPayment(form)) clauses.push('尾款支付事宜');
  const base = '本公司確認上述系統項目均已完成測試、驗收、培訓並正式交付使用';
  if (clauses.length === 0) return `${base}。`;
  const list =
    clauses.length === 1
      ? clauses[0]
      : `${clauses.slice(0, -1).join('、')}及${clauses[clauses.length - 1]}`;
  return `${base}，且知悉上述${list}。`;
}

/** 顯示用確認聲明：表單有手動覆寫時沿用，否則用動態模板。 */
export function resolveAcceptanceStatement(form: ProjectAcceptanceForm): string {
  const manual = asString(form.acceptanceStatement).trim();
  return manual || buildAcceptanceStatement(form);
}

// ---------------------------------------------------------------------------
// 兩層必填校驗（草稿 vs 正式匯出／發送）
// ---------------------------------------------------------------------------

export interface AcceptanceValidationOptions {
  stage?: 'draft' | 'issue';
  projectId?: string | null;
}

export function validateAcceptanceForIssue(
  form: ProjectAcceptanceForm,
  options: AcceptanceValidationOptions = {},
): { errors: string[]; warnings: string[] } {
  const stage = options.stage ?? 'issue';
  const errors: string[] = [];
  const warnings: string[] = [];
  if (stage === 'draft') {
    if (!asString(form.no).trim()) errors.push('請填寫驗收單編號');
    if (options.projectId !== undefined && !asString(options.projectId).trim()) errors.push('缺少關聯客戶項目');
    return { errors, warnings };
  }
  if (!asString(form.providerName).trim()) errors.push('請填寫服務提供方');
  if (!asString(form.clientCompany).trim()) errors.push('請填寫客戶公司名稱');
  if (!asString(form.title).trim()) errors.push('請填寫項目名稱');
  if (!isoDateOnly(form.deliveryDate)) errors.push('請填寫合法的完整交付日期（YYYY-MM-DD）');
  const items = Array.isArray(form.items) ? form.items : [];
  if (items.length < 1) {
    errors.push('至少需要 1 個交付項目');
  } else if (items.some((item) => !asString(item.title).trim())) {
    errors.push('每個交付項目都必須填寫項目名稱');
  }
  if (asNumber(form.monthly) > 0 && asNumber(form.years) < 1) {
    errors.push('有月費時合約年期至少 1 年');
  }
  if (form.showAmount === true && form.showFinalPayment !== false) {
    if (!(asNumber(form.total) > 0)) errors.push('顯示尾款時合約總額必須大於 0');
    if (!(acceptanceFinalAmount(form) > 0)) errors.push('顯示尾款時尾款金額必須大於 0');
  }
  if (!asString(form.contact).trim()) warnings.push('未填聯絡方式，請核對客戶聯絡資料');
  if (!asString(form.sourceQuoteNo).trim()) warnings.push('未有來源報價單號，引言將不顯示合約單號');
  if (items.some((item) => !asString(item.bullets).trim())) warnings.push('有交付項目未填細項，請核對交付範圍');
  return { errors, warnings };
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
