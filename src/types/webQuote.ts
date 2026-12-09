/**
 * 工具中心 → 活動策劃 · BWT 開發報價型別
 *
 * web_quotes：`no` 為對外報價編號（unique），
 * 完整草稿（form + items）存 `payload` (jsonb)。
 */

import type { QuoteDocType } from './quoteResources';

export type WebProjectType =
  | 'framer'
  | 'shopify'
  | 'erp'
  | 'pos'
  | 'booking'
  | 'custom';

export type WebDiscountType = 'percent' | 'amount';

export interface WebQuoteItem {
  title: string;
  /** 每行一個細項，換行分隔（與原版 bullets 相同） */
  bullets: string;
  price: number;
  /** 內部預估成本，不會出現在客戶頁或 PDF。 */
  cost?: number;
  /** 對客可見的技術規格。 */
  spec_note?: string;
  /** 內部工時或備註，客戶頁不可見。 */
  internal_note?: string;
}

export interface WebQuoteForm {
  type: WebProjectType;
  title: string;
  client: string;
  contact: string;
  no: string;
  date: string;
  pm: string;
  total: number;
  brief: string;
  monthly: number;
  freeMonths: number;
  years: number;
  monthlyDesc: string;
  delivery: string;
  planIntro: string;
  devDesc: string;
  payDeposit: string;
  payFinal: string;
  payMonthly: string;
  terms: string;
  discountType: WebDiscountType;
  discountValue: number | '';
  showMonthlyTotal?: boolean;
  prepayMonths?: number | '';
  stamp?: boolean;
  /** 過往案例圖庫圖片 ID（開發報價附錄） */
  appendix_image_ids: string[];
  /** 這份草稿預設列印的文件類型（報價／發票／收據） */
  doc_type: QuoteDocType;
}

export interface WebQuote {
  id?: string;
  no: string;
  client: string;
  type: WebProjectType;
  total: number;
  monthly: number;
  quote_date: string;
  form: WebQuoteForm;
  items: WebQuoteItem[];
  status?: string;
  version?: number;
  supersedes_id?: string | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  invoice_trigger?: string | null;
  declined_reason?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface WebQuoteRow {
  id: string;
  no: string;
  client: string | null;
  type: string | null;
  total: number | string | null;
  monthly: number | string | null;
  quote_date: string | null;
  payload: unknown;
  status?: string | null;
  version?: number | null;
  supersedes_id?: string | null;
  project_id?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  invoice_trigger?: string | null;
  declined_reason?: string | null;
  created_at: string;
  updated_at: string;
}
