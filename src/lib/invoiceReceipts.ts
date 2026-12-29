import { formatMoneyAmount, formatUpToFractionDigits } from './formatMoney.ts';
import {
  brandingFromCompany,
  type CompanyBrandingSource,
  type PdfBranding,
} from '@/lib/pdfBranding';

export const INVOICES_TABLE = 'invoices';
export const INVOICE_LINE_ITEMS_TABLE = 'invoice_line_items';
export const RECEIPTS_TABLE = 'receipts';
export const RECEIPT_LINE_ITEMS_TABLE = 'receipt_line_items';

export const DEFAULT_COMPANY_LIST_ID = 'c1779783081242';

export const INVOICE_FLOOR_ERROR =
  'Main item and sub items total must be at least the related income amount. Use discount to reduce the invoice below income amount.';

export const DEFAULT_INVOICE_NOTE =
  '感謝您的惠顧。為確保工程能如期優質交付，敬請於到期日（即銀行收款日）或之前處理此發票。逾期發票將每月加收 2% 手續費，完工日期亦會相應延遲。 Thank you for your business. We do expect payment on time to ensure quality delivery of works, so please process this invoice on or before the due date (i.e. the payment receivable date in Bank). An additional 2% handling charge will be billed monthly on late invoices, and the finish date would be delayed accordingly.';

export const DEFAULT_RECEIPT_NOTE =
  '茲收到上述款項。感謝您的及時付款。 We hereby acknowledge receipt of the above payment. Thank you for your prompt settlement.';

export const RECEIPT_PAYMENT_METHODS = [
  'Bank Transfer',
  'Cheque',
  'Cash',
  'Credit Card',
  'FPS',
  'Other',
] as const;

export type ReceiptPaymentMethod = (typeof RECEIPT_PAYMENT_METHODS)[number];

export const RECEIPT_PAYMENT_METHOD_LABELS: Record<ReceiptPaymentMethod, string> = {
  'Bank Transfer': '銀行轉帳 Bank Transfer',
  Cheque: '支票 Cheque',
  Cash: '現金 Cash',
  'Credit Card': '信用卡 Credit Card',
  FPS: '轉數快 FPS',
  Other: '其他 Other',
};

export const FINANCIAL_MASK = '—';

export type InvoiceLineItem = {
  id?: string;
  itemName: string;
  quantity: number;
  price: number;
  amount: number;
};

export type InvoiceForm = {
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string;
  /** Collection date of the next service-fee period. Independent from dueDate. */
  nextServicePaymentDate: string;
  /** Manual overrides for the service-note template. Missing keys follow invoice defaults. */
  serviceRenewalTemplate: ServiceRenewalTemplateOverrides | null;
  billToName: string;
  projectName: string;
  mainItemName: string;
  mainItemQty: number;
  mainItemPrice: number;
  enableDiscount: boolean;
  discountDescription: string;
  discountAmount: number;
  note: string;
  /** Go-live / next-year fee sentence. Empty when the editor toggle is off for this PDF. */
  serviceRenewalNote: string;
  companyId: string | null;
  pdfBranding: PdfBranding | null;
};

export type ServiceRenewalMessageInput = {
  launchDate: string;
  /** Collection date for the next service-fee period, not the invoice due date. */
  nextPaymentDate: string;
  monthlyAmount: number;
  /** Shown as 「× n 期」. Defaults to the related income count. */
  periodCount: number;
  totalAmount: number;
  /** Linked quotation project has a webandsystem_list row. */
  hasWebsite: boolean;
};

export type ServiceRenewalTemplateOverrides = {
  launchDate?: string;
  monthlyAmount?: number;
  periodCount?: number;
  totalAmount?: number;
};

/** Read the persisted JSONB overrides defensively; invalid or legacy values mean "use invoice defaults". */
export function parseServiceRenewalTemplate(value: unknown): ServiceRenewalTemplateOverrides | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const parsed: ServiceRenewalTemplateOverrides = {};
  if (typeof raw.launchDate === 'string') parsed.launchDate = raw.launchDate.trim();
  if (typeof raw.monthlyAmount === 'number' && Number.isFinite(raw.monthlyAmount)) parsed.monthlyAmount = raw.monthlyAmount;
  if (typeof raw.periodCount === 'number' && Number.isFinite(raw.periodCount)) parsed.periodCount = raw.periodCount;
  if (typeof raw.totalAmount === 'number' && Number.isFinite(raw.totalAmount)) parsed.totalAmount = raw.totalAmount;
  return Object.keys(parsed).length > 0 ? parsed : null;
}

export type ReceiptForm = {
  receiptNo: string;
  receiptDate: string;
  paymentDate: string;
  receivedFromName: string;
  projectName: string;
  amountReceived: number;
  paymentMethod: ReceiptPaymentMethod | '';
  notes: string;
  enablePriceDifference: boolean;
  priceDifference: number;
  priceDifferenceDescription: string;
  companyId: string | null;
  invoiceId: string | null;
  pdfBranding: PdfBranding | null;
};

export type IncomeDocumentSnippet = {
  id: string;
  amount: number | null;
  installmentNo?: number;
  paymentStatus?: string;
  type: string;
};

export type SavedInvoice = InvoiceForm & {
  id: string;
  incomeId: string;
  mainItemAmount: number;
  totalAmount: number;
  lines: InvoiceLineItem[];
  income: IncomeDocumentSnippet;
  createdAt: string;
  updatedAt: string;
};

export type SavedReceipt = ReceiptForm & {
  id: string;
  incomeId: string;
  lines: InvoiceLineItem[];
  income: IncomeDocumentSnippet;
  createdAt: string;
  updatedAt: string;
};

export function isReceiptPaymentMethod(value: string | null | undefined): value is ReceiptPaymentMethod {
  return RECEIPT_PAYMENT_METHODS.includes(value as ReceiptPaymentMethod);
}

export function defaultCompanyListId(): string {
  return DEFAULT_COMPANY_LIST_ID;
}

/** Company code is the segment of quotation_project_types.code_initial before "-". */
export function companyCodeFromProjectTypeInitial(codeInitial: string | null | undefined): string {
  const raw = (codeInitial ?? '').trim().toUpperCase();
  if (!raw) return '';
  const dash = raw.indexOf('-');
  return (dash === -1 ? raw : raw.slice(0, dash)).trim();
}

/** Match company_list.company_code. When duplicates exist, keep the earliest id. */
export function companyListIdForCompanyCode(
  companyCode: string,
  companies: ReadonlyArray<{ id: string; company_code: string | null | undefined }>,
  fallbackId: string = DEFAULT_COMPANY_LIST_ID,
): string {
  const code = companyCode.trim().toUpperCase();
  if (!code) return fallbackId;
  const matches = companies.filter((row) => (row.company_code ?? '').trim().toUpperCase() === code);
  if (matches.length === 0) return fallbackId;
  return [...matches].sort((a, b) => a.id.localeCompare(b.id))[0]?.id ?? fallbackId;
}

export function toCents(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

export function lineAmount(quantity: number, price: number): number {
  return fromCents(toCents(quantity) * toCents(price) / 100);
}

export function invoiceMainAmount(qty: number, price: number): number {
  return lineAmount(qty, price);
}

export function invoiceSubTotal(lines: Array<{ quantity: number; price: number; amount?: number }>): number {
  return fromCents(lines.reduce((sum, line) => {
    const amount = line.amount != null && Number.isFinite(line.amount)
      ? line.amount
      : lineAmount(line.quantity, line.price);
    return sum + toCents(amount);
  }, 0));
}

export function invoiceGrossTotal(
  mainQty: number,
  mainPrice: number,
  lines: Array<{ quantity: number; price: number; amount?: number }>,
): number {
  return fromCents(toCents(invoiceMainAmount(mainQty, mainPrice)) + toCents(invoiceSubTotal(lines)));
}

export function invoiceDiscountAmount(enableDiscount: boolean, discountAmount: number | null | undefined): number {
  if (!enableDiscount) return 0;
  const raw = Number(discountAmount ?? 0);
  if (!Number.isFinite(raw)) return 0;
  return Math.abs(raw);
}

export function invoiceNetTotal(
  mainQty: number,
  mainPrice: number,
  lines: Array<{ quantity: number; price: number; amount?: number }>,
  enableDiscount: boolean,
  discountAmount: number | null | undefined,
): number {
  return fromCents(
    toCents(invoiceGrossTotal(mainQty, mainPrice, lines))
    - toCents(invoiceDiscountAmount(enableDiscount, discountAmount)),
  );
}

export function invoiceMeetsFloor(grossTotal: number, incomeAmount: number | null | undefined): boolean {
  if (incomeAmount == null || !Number.isFinite(incomeAmount)) return true;
  return toCents(grossTotal) >= toCents(incomeAmount);
}

export function receiptNetTotal(
  amountReceived: number,
  lines: Array<{ quantity: number; price: number; amount?: number }>,
  enablePriceDifference: boolean,
  priceDifference: number | null | undefined,
): number {
  const diff = enablePriceDifference && Number.isFinite(Number(priceDifference))
    ? Number(priceDifference)
    : 0;
  return fromCents(
    toCents(amountReceived || 0) + toCents(invoiceSubTotal(lines)) + toCents(diff),
  );
}

function padSeq(count: number): string {
  return String(Math.max(1, count + 1)).padStart(5, '0');
}

export function documentYymm(now = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${yy}${mm}`;
}

export function nextInvoiceNo(existingCount: number, now = new Date()): string {
  return `${documentYymm(now)}${padSeq(existingCount)}`;
}

export function nextReceiptNo(existingCount: number, now = new Date()): string {
  return `REC-${documentYymm(now)}${padSeq(existingCount)}`;
}

const NAME_PLACEHOLDERS = new Set(['n/a', 'na', 'null', '—', '-']);

export function isPlaceholderName(value: string | null | undefined): boolean {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return true;
  return NAME_PLACEHOLDERS.has(trimmed.toLowerCase());
}

export function resolveCustomerName(input: {
  companyNameZh?: string | null;
  companyNameEn?: string | null;
  clientName?: string | null;
}): string {
  for (const value of [input.companyNameZh, input.companyNameEn, input.clientName]) {
    if (!isPlaceholderName(value)) return value!.trim();
  }
  return '';
}

export function formatDocumentMoney(amount: number): string {
  return formatMoneyAmount(amount);
}

export function formatDocumentDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function serviceRenewalTotal(monthlyAmount: number, incomeCount: number): number {
  const monthly = Number.isFinite(monthlyAmount) ? monthlyAmount : 0;
  const count = Number.isFinite(incomeCount) ? incomeCount : 0;
  return fromCents(Math.round(toCents(monthly) * count));
}

/** YYYY-MM-DD → `2026 年 3 月 15 日`. Invalid or empty dates become an em dash. */
export function formatServiceRenewalDate(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso ?? '').trim().slice(0, 10));
  if (!match) return '—';
  return `${Number(match[1])} 年 ${Number(match[2])} 月 ${Number(match[3])} 日`;
}

export function formatServiceRenewalAmount(amount: number): string {
  return formatUpToFractionDigits(Number.isFinite(amount) ? amount : 0);
}

function formatServiceRenewalCount(count: number): string {
  if (!Number.isFinite(count)) return '0';
  const rounded = Math.round(count * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function buildServiceRenewalMessage(input: ServiceRenewalMessageInput): string {
  const fee = `下期服務費用將於 ${formatServiceRenewalDate(input.nextPaymentDate)}前收取，計費標準為：每期 ${formatServiceRenewalAmount(input.monthlyAmount)} 元 × ${formatServiceRenewalCount(input.periodCount)} 期，共計 ${formatServiceRenewalAmount(input.totalAmount)} 元整。`;
  const launch = input.launchDate.trim();
  if (launch) {
    return `本網站已於 ${formatServiceRenewalDate(launch)}綁定域名並正式上線啟用。${fee}`;
  }
  if (input.hasWebsite) return `本網站已綁定域名並正式上線啟用。${fee}`;
  return fee;
}

export function buildMainItemName(input: {
  typeLabel: string;
  installmentNo?: number | null;
  incomeAmount: number;
  sameTypeSum: number;
  siteAddress?: string | null;
}): string {
  const pct = input.sameTypeSum > 0
    ? Math.round((input.incomeAmount / input.sameTypeSum) * 100)
    : 0;
  const installment = input.installmentNo != null ? `#${input.installmentNo}` : '#';
  const lines = [
    `${input.typeLabel} ${installment} payment ${pct}%`,
    `Contract Sum: ${formatDocumentMoney(input.sameTypeSum)}`,
  ];
  const site = input.siteAddress?.trim();
  if (site) lines.push(`Site Address: ${site}`);
  return lines.join('\n');
}

export function composeCompanyBankNotes(input: {
  bankNotes?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
}): string {
  const notes = input.bankNotes?.trim();
  if (notes) return notes;
  return [input.bankName?.trim(), input.bankAccount?.trim()].filter(Boolean).join('\n');
}

export function companyToBrandingSource(input: {
  uuid: string;
  companyCode?: string;
  companyNameEn?: string;
  companyNameZh?: string;
  logoUrl?: string | null;
  chopUrl?: string | null;
  bankNotes?: string | null;
  bankName?: string | null;
  bankAccount?: string | null;
  address?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}): CompanyBrandingSource {
  return {
    id: input.uuid,
    code: input.companyCode ?? null,
    display: input.companyNameEn?.trim() || null,
    chineseDisplay: input.companyNameZh?.trim() || null,
    logoUrl: input.logoUrl?.trim() || null,
    chopUrl: input.chopUrl?.trim() || null,
    bankNotes: composeCompanyBankNotes(input) || null,
    address: input.address?.trim() || null,
    phone: input.contactPhone?.trim() || null,
  };
}

export function brandingForCompany(company: CompanyBrandingSource | null): PdfBranding {
  return brandingFromCompany(company);
}

export function invoiceFilename(invoiceNo: string, billToName: string): string {
  const safeNo = invoiceNo.trim() || 'draft';
  const safeName = (billToName.trim() || 'customer').replace(/[\\/:*?"<>|]+/g, '_');
  return `Invoice_${safeNo}_${safeName}.pdf`;
}

export function receiptFilename(receiptNo: string, receivedFrom: string): string {
  const safeNo = receiptNo.trim() || 'draft';
  const safeName = (receivedFrom.trim() || 'customer').replace(/[\\/:*?"<>|]+/g, '_');
  return `Receipt_${safeNo}_${safeName}.pdf`;
}

export function documentExistsColor(exists: boolean, kind: 'invoice' | 'receipt'): string {
  if (!exists) return 'text-muted-foreground/40';
  return kind === 'invoice' ? 'text-blue-600' : 'text-teal-600';
}

export function canViewDocumentMoney(role: string | null | undefined): boolean {
  return Boolean(String(role || '').trim());
}

export function emptyLine(): InvoiceLineItem {
  return { itemName: '', quantity: 1, price: 0, amount: 0 };
}
