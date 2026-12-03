/**
 * 報價工具共用資源（價目表、附錄圖庫）
 *
 * scope：
 *   event = 活動項目清單生成（BWL）
 *   web   = 開發項目清單生成（BWT）
 */

export type QuoteResourceScope = 'event' | 'web';

/** 報價工具共用的文件類型（報價／發票／收據）。 */
export type QuoteDocType = 'quotation' | 'invoice' | 'receipt';

export interface PriceItem {
  id: string;
  scope: QuoteResourceScope;
  category: string;
  name: string;
  description: string;
  price: number;
  cost: number | null;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface QuoteImageCategory {
  id: string;
  scope: QuoteResourceScope;
  name: string;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface QuoteGalleryImage {
  id: string;
  scope: QuoteResourceScope;
  category_id: string | null;
  name: string;
  storage_path: string;
  width: number | null;
  height: number | null;
  size_bytes: number | null;
  created_at?: string;
  updated_at?: string;
}
