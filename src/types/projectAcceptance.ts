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
  /** 基本資料表「服務提供方」。 */
  providerName: string;
  /** 客戶公司純名稱（不含聯絡人）；基本資料表與簽署抬頭使用。 */
  clientCompany: string;
  /** 客戶聯絡人（可選）；基本資料表與 client 合併顯示。 */
  contactPerson: string;
  /** 相容索引欄：{clientCompany} - {contactPerson} 或 clientCompany。 */
  client: string;
  /** 客戶聯絡方式（電話／電郵）。 */
  contact: string;
  pm: string;
  /** 來源報價單編號快照，印在表頭。 */
  sourceQuoteNo: string;
  /** 系統類型（erp / pos / custom / framer / shopify / booking）。 */
  projectType: string;
  /** 平台形式說明，出現在交付確認引言括號；可手動覆寫。 */
  platformDesc: string;
  /** 實際交付／驗收日期 YYYY-MM-DD。 */
  deliveryDate: string;
  /** 保養起算日 YYYY-MM-DD。 */
  warrantyStartDate: string;
  /** 系統保用月數；0 代表不顯示系統保用期段落。 */
  warrantyMonths: number;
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
  /** 免費贈送月數；0 代表沒有免費贈送期。 */
  freeMonths: number;
  /** 合約期年數；有月費時至少 1 年。 */
  years: number;
  /** 月費繳付方式，例：每年預繳。 */
  payMonthly: string;
  /** 月費包含服務與技術支援說明。 */
  monthlyDesc: string;
  /** 是否顯示開發尾款說明（仍需 showAmount = true）。 */
  showFinalPayment: boolean;
  /** 尾款比例（1–100），預設 30。 */
  finalPercent: number;
  /** 自訂尾款金額；> 0 時優先於比例計算。 */
  finalAmountOverride: number;
  /** 尾款說明自訂文案；空白時自動依金額與比例組裝。 */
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
  /** 綁定的線下簽回檔案（quotation_docs.id）。 */
  signedUploadDocId: string | null;
  /** 簽署方式：線上簽署或線下簽回件上傳。 */
  signedMethod: 'online' | 'offline_upload';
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
  signed_upload_doc_id?: string | null;
  signed_method?: string | null;
  created_at: string;
  updated_at: string;
}
