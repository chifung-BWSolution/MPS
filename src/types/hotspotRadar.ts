/**
 * 熱點雷達 · 型別（PRD §5）
 *
 * 只放型別，沒有執行期程式碼：Edge Function 與前端都可安全 import。
 */

export type HotspotKind = 'account' | 'hashtag' | 'ad_keyword';

export type HotspotPlatform = 'instagram' | 'facebook' | 'threads' | 'youtube';

export type HotspotMediaType = 'reel' | 'video' | 'image' | 'carousel' | 'ad' | 'unknown';

export type HotspotFavoriteStatus = 'saved' | 'used' | 'dropped';

export type HotspotSortKey = 'composite' | 'engagement' | 'relative' | 'newest' | 'ad_days';

export type HotspotRunTrigger = 'manual' | 'cron';
/** partial＝部分成功（有目標失敗、超時或未覆蓋）；success 只代表全數選中目標都抓成功 */
export type HotspotRunStatus = 'running' | 'success' | 'partial' | 'error';

/**
 * 出卡結論。`publishable`＝可開稿；`needs_evidence`＝待補；`excluded`＝排除。
 * 前端顯示的一律是 `effective_verdict`（人工更正優先於規則）。
 */
export type HotspotVerdict = 'publishable' | 'needs_evidence' | 'excluded';

/** 一則內容被哪個榜單採用（可同一則內容被多榜使用） */
export interface HotspotBoardRow {
  id: string;
  slug: string;
  name: string;
  /** 父分類 slug；NULL＝頂層領域 */
  parent_slug: string | null;
  /** 舊資料／未判讀內容的歸屬領域（美妝、時尚、家具…） */
  domain: string;
  /** 新增榜單六項配置之一：這條榜要回答的讀者問題 */
  reader_question: string;
  /** 搜尋詞與本地別名 */
  search_terms: string[];
  /** 種子來源（帳號 URL／專頁 URL／話題） */
  seed_sources: string[];
  /** 需要辨認的事實（例：收合尺寸、展開尺寸、材質） */
  facts_to_verify: string[];
  /** 正樣本（合格示例，供判讀參考） */
  positive_samples: string[];
  /** 反樣本（要排除的類型） */
  negative_samples: string[];
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** 六項榜單配置的輸入（create／update 用） */
export interface HotspotBoardInput {
  name?: string;
  parent_slug?: string | null;
  domain?: string;
  reader_question?: string;
  search_terms?: string[];
  seed_sources?: string[];
  facts_to_verify?: string[];
  positive_samples?: string[];
  negative_samples?: string[];
  active?: boolean;
  sort_order?: number;
}

/** 判讀輸出的結構化證據 */
export interface HotspotGatePoint {
  point: string;
  /** 這條要點對回原帖的哪一句／哪個位置（空字串＝只靠模型推論，不可算已核實） */
  evidence: string;
}

export interface HotspotGateOutlineSection {
  heading: string;
  points: string[];
}

export interface HotspotGateEvidence {
  label: string;
  url: string;
  /** 原帖／圖片／品牌頁 */
  kind: 'original' | 'image' | 'brand' | 'article' | 'unknown';
}

/** 一次判讀的完整結果（存進 hotspot_items 的欄位） */
export interface HotspotGateResult {
  verdict: HotspotVerdict;
  reason: string;
  /** 具體對象（產品／款式／事件），「題材相關」的第一個條件 */
  subject: string;
  reader_question: string;
  draft_title: string;
  verified_points: HotspotGatePoint[];
  outline: HotspotGateOutlineSection[];
  open_questions: string[];
  evidence: HotspotGateEvidence[];
  /** 判讀時對上的榜單 slug；NULL＝未能歸榜 */
  board_slug: string | null;
  /** 規則版本；重跑時用來判斷要不要重新判讀 */
  gate_version: string;
  gated_at: string;
}

/** 同源轉載的來源關係（同一則內容被多個帳號發布） */
export interface HotspotItemSourceRow {
  id: string;
  item_id: string;
  platform: HotspotPlatform;
  external_id: string;
  url: string;
  author_handle: string | null;
  target_id: string | null;
  is_origin: boolean;
  first_seen_at: string;
}

/** 兩次可比觀測：用來算日內增速（單次觀測不推算） */
export interface HotspotObservationRow {
  id: string;
  item_id: string;
  observed_at: string;
  engagement: number;
  likes: number;
  comments: number;
  plays: number | null;
  source: 'scan' | 'manual';
}

/** 平台覆蓋狀態（本輪掃描是否查完整） */
export interface HotspotPlatformCoverage {
  platform: HotspotPlatform;
  attempted: number;
  succeeded: number;
  failed: number;
  /** 啟用中但本輪未輪到的目標數 */
  uncovered: number;
  state: 'full' | 'partial' | 'insufficient';
  reasons: string[];
}

/** `public.hotspot_targets` 的一列 */
export interface HotspotTargetRow {
  id: string;
  kind: HotspotKind;
  platform: HotspotPlatform;
  value: string;
  value_normalized: string;
  label: string | null;
  brand_id: string | null;
  active: boolean;
  notes: string | null;
  last_fetched_at: string | null;
  last_error: string | null;
  /** 失敗原因分類（auth／rate_limit／timeout／not_found／unsupported／empty／unknown） */
  last_error_kind?: string | null;
  /** 連續失敗次數（成功歸零） */
  failure_count?: number;
  /** 退避後的下次重試時間 */
  next_retry_at?: string | null;
  /** 這個目標預設歸哪個榜單 */
  board_id?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 新增／更新目標的輸入（前端表單 → Edge Function） */
export interface HotspotTargetInput {
  kind: HotspotKind;
  value: string;
  label?: string | null;
  brand_id?: string | null;
  notes?: string | null;
  active?: boolean;
}

/** `public.hotspot_items` 的一列 */
export interface HotspotItemRow {
  id: string;
  platform: HotspotPlatform;
  source_kind: HotspotKind;
  target_id: string | null;
  external_id: string;
  url: string;
  media_type: HotspotMediaType;
  caption: string | null;
  /** 譯文另存：caption 永遠是原文（計劃書 §三） */
  caption_translated?: string | null;
  thumbnail_url: string | null;
  author_handle: string | null;
  author_name: string | null;
  author_followers: number | null;
  posted_at: string | null;
  likes: number;
  comments: number;
  plays: number | null;
  engagement: number;
  account_median_engagement: number | null;
  relative_heat: number | null;
  sample_size: number;
  low_sample: boolean;
  ad_started_at: string | null;
  ad_active_days: number | null;
  ad_status: string | null;
  first_seen_at: string;
  last_seen_at: string;
  captured_at: string;
  /** 供應商原始資料（含 provider、engagement_available 等旗標） */
  raw?: Record<string, unknown> | null;
  /** 判讀歸屬榜單（可空：未判讀或未能歸榜） */
  board_id?: string | null;
  board_slug?: string | null;
  /** 規則判讀結論（未判讀時為 needs_evidence） */
  verdict?: HotspotVerdict;
  verdict_reason?: string | null;
  /** 人工更正結論（優先於 verdict；規則重跑不得覆蓋） */
  reviewed_verdict?: HotspotVerdict | null;
  review_note?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  /** 實際顯示用結論＝reviewed_verdict ?? verdict */
  effective_verdict?: HotspotVerdict;
  subject?: string | null;
  reader_question?: string | null;
  draft_title?: string | null;
  verified_points?: HotspotGatePoint[] | null;
  outline?: HotspotGateOutlineSection[] | null;
  open_questions?: string[] | null;
  evidence?: HotspotGateEvidence[] | null;
  gate_version?: string | null;
  gate_at?: string | null;
  gate_caption_hash?: string | null;
  /** 同源轉載：原始發布的那一則（自己就是原始時為 NULL） */
  origin_item_id?: string | null;
  /** 同源轉載的來源數（含自己） */
  repost_count?: number;
  /** 內容指紋（正規化後的文案），轉載合併用 */
  content_fingerprint?: string | null;
  /** 原始發布時間（轉載時＝最早那一則的 posted_at） */
  first_posted_at?: string | null;
  /** 由最早原帖推算：貼文比發現時間早超過窗口＝補收 */
  backfilled?: boolean;
}

/** `public.hotspot_favorites` 的一列 */
export interface HotspotFavoriteRow {
  id: string;
  item_id: string;
  status: HotspotFavoriteStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** `public.hotspot_runs` 的一列 */
export interface HotspotRunRow {
  id: string;
  trigger: HotspotRunTrigger;
  status: HotspotRunStatus;
  targets_fetched: number;
  items_new: number;
  items_upserted: number;
  api_calls: number;
  cost_usd: number;
  error_message: string | null;
  meta: Record<string, unknown> | null;
  started_at: string;
  finished_at: string | null;
  /** 本輪嘗試過的目標數（成功＋失敗），與 targets_fetched（成功）分開 */
  targets_attempted?: number;
  targets_failed?: number;
  /** 啟用中但本輪未輪到的目標數 */
  uncovered_targets?: number;
  /** 每個平台的覆蓋狀態 */
  coverage?: HotspotPlatformCoverage[] | null;
  /** 失敗原因分類統計，例：{"auth":2,"timeout":1,"empty":3} */
  failure_summary?: Record<string, number> | null;
}

/** `public.hotspot_settings` 的一列 */
export interface HotspotSettings {
  id: string;
  auto_daily: boolean;
  monthly_budget_usd: number;
  min_engagement: number;
  items_per_target: number;
  updated_by: string | null;
  updated_at: string;
}

/** 用量摘要（`settings` / `update_settings` 的回傳） */
export interface HotspotUsage {
  month_spend_usd: number;
  month_items: number;
  budget_pct: number;
}

/** `action: 'scan'` / `'scan_all'` / cron 的回應 */
export interface HotspotScanResponse {
  run: HotspotRunRow | null;
  targets_fetched: number;
  targets_remaining: number;
  items_new: number;
  items_upserted: number;
  cost_usd: number;
  warnings: string[];
}

/** `action: 'test_target'` 的回應 */
export interface HotspotTestTargetResponse {
  valid: boolean;
  normalized: string;
  preview_count: number;
  cost_usd: number;
  run_id: string | null;
}

export interface HotspotFavoriteResponse {
  favorite: HotspotFavoriteRow;
}

export interface HotspotUnfavoriteResponse {
  removed: boolean;
  item_id: string;
}

/** cron job 開關狀態（經 RPC `hotspot_radar_daily_status`） */
export interface HotspotDailyStatus {
  enabled: boolean;
  schedule: string | null;
  jobname: string | null;
}

export interface HotspotSettingsResponse {
  settings: HotspotSettings;
  usage: HotspotUsage;
  daily: HotspotDailyStatus;
}

export interface HotspotTargetResponse {
  target: HotspotTargetRow;
}

/** 前端用來組卡片／排序的合併列（item + 收藏狀態） */
export interface HotspotRisingEvidence {
  first_at: string;
  middle_at: string;
  last_at: string;
  first_likes: number;
  middle_likes: number;
  last_likes: number;
  likes_source: string;
}

export interface HotspotFeedItem extends HotspotItemRow {
  rising_evidence?: HotspotRisingEvidence;
  favorite: HotspotFavoriteRow | null;
}
