/**
 * 工具中心 → 活動策劃 · BWL 活動報價型別
 *
 * 資料庫把列表欄位拆出來，完整草稿存 `event_quotes.payload` (jsonb)。
 * jsonb 一律經 `normalizeEventQuote()` 守衛後才交給 UI，不信任任何欄位。
 */

export type EventCurrency = 'HKD' | 'CNY';
export type EventDiscountType = 'percent' | 'amount';
/** 打印／預覽的文件類型；報價沿用現有版面，發票與收據只改文字。 */
export type EventDocType = 'quotation' | 'invoice' | 'receipt';

export interface EventQuoteItem {
  category: string;
  name: string;
  description: string;
  price: number;
  cost?: number;
}

export interface EventQuote {
  id?: string;
  customer_name: string;
  phone: string;
  quote_date: string;
  pm: string;
  title: string;
  event_date: string;
  event_time: string;
  event_venue: string;
  attendees: string;
  overview: string;
  items: EventQuoteItem[];
  optional_items: EventQuoteItem[];
  discount_enabled: boolean;
  discount_type: EventDiscountType;
  discount_value: number;
  note: string;
  installments: 1 | 2;
  payment_1: number;
  payment_2: number;
  appendix_image_ids: string[];
  currency: EventCurrency;
  /** 這份草稿預設打印的文件類型（報價／發票／收據） */
  doc_type: EventDocType;
  terms_text: string;
  weather_text: string;
  payee_company: string;
  payee_bank: string;
  payment_method: string;
  show_stamp: boolean;
  status?: string;
  version?: number;
  supersedes_id?: string | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  invoice_trigger?: string | null;
  declined_reason?: string | null;
  quote_no?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** event_quotes 的資料列（列表讀取用） */
export interface EventQuoteRow {
  id: string;
  customer_name: string | null;
  phone: string | null;
  quote_date: string | null;
  pm: string | null;
  title: string | null;
  event_date: string | null;
  event_venue: string | null;
  currency: string | null;
  payload: unknown;
  status: string | null;
  version?: number | null;
  supersedes_id?: string | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  invoice_trigger?: string | null;
  declined_reason?: string | null;
  quote_no?: string | null;
  created_at: string;
  updated_at: string;
}

export type {
  PriceItem,
  QuoteGalleryImage,
  QuoteImageCategory,
  QuoteResourceScope,
} from './quoteResources';
