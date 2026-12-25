/**
 * 開發項目（Project）驗收單 · 型別
 *
 * 資料表 `project_acceptances` 與報價單分開，payload 存完整表單（ProjectAcceptanceForm），
 * 列表索引欄（acceptance_no / client / title / delivery_date / show_amount / status）鏡像在資料列上。
 */

import type { QuoteStatus } from '@/lib/quoteEsign';

export type AcceptanceDiscountType = 'percent' | 'amount';

/** 驗收單的交付項目明細（從 WebQuoteItem 同步，另加驗收狀態與備註）。 */
export interface ProjectAcceptanceItem {
  title: string;
  /** 每行一個細項，換行分隔（與 WebQuoteItem.bullets 相同）。 */
  bullets: string;
  /** 對客可見的技術規格。 */
  spec_note?: string;
  /** 一次性金額（HKD）；showAmount = false 時對客端與 PDF 完全隱藏。 */
  price: number;
  /** 是否已交付並通過驗收。 */
  accepted: boolean;
  /** 單項驗收備註（選填，對客可見）。 */
  acceptance_note?: string;
}

/** payload 內容（與 WebQuote 欄位對齊，方便從主要報價單同步）。 */
export interface ProjectAcceptanceForm {
  no: string;
  title: string;
  client: string;
  contact: string;
  pm: string;
  /** 來源報價單編號快照，印在表頭。 */
  sourceQuoteNo: string;
  /** 實際交付／驗收日期 YYYY-MM-DD。 */
  deliveryDate: string;
  /** 保養起算日 YYYY-MM-DD。 */
  warrantyStartDate: string;
  /** 項目概述。 */
  brief: string;
  /** 金額顯示開關：控制預覽、PDF 與客戶線上簽署頁是否顯示金額與付款摘要。 */
  showAmount: boolean;
  /** 合約總額（扣折扣後）。 */
  total: number;
  discountType: AcceptanceDiscountType;
  discountValue: number;
  /** 月費服務方案金額（HKD／月，選填）。 */
  monthly: number;
  /** 尾款說明；只在 showAmount = true 時顯示。 */
  payFinal: string;
  /** 交付與保養條款，從報價單帶入。 */
  delivery: string;
  /** 驗收確認聲明文案（可編修）。 */
  acceptanceStatement: string;
  /** 是否在預覽顯示公司章。 */
  stamp: boolean;
  items: ProjectAcceptanceItem[];
}

/** `project_acceptances` 的一列。 */
export interface ProjectAcceptance {
  id: string;
  acceptanceNo: string;
  projectId: string;
  sourceQuoteId: string | null;
  sourceQuoteNo: string | null;
  client: string | null;
  title: string | null;
  deliveryDate: string | null;
  showAmount: boolean;
  payload: ProjectAcceptanceForm;
  status: QuoteStatus;
  version: number;
  supersedesId: string | null;
  declinedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Supabase 原始資料列（snake_case）。 */
export interface ProjectAcceptanceRow {
  id: string;
  acceptance_no: string;
  project_id: string;
  source_quote_id: string | null;
  source_quote_no: string | null;
  client: string | null;
  title: string | null;
  delivery_date: string | null;
  show_amount: boolean | null;
  payload: unknown;
  status: string | null;
  version: number | null;
  supersedes_id: string | null;
  declined_reason: string | null;
  created_at: string;
  updated_at: string;
}
