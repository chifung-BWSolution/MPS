/**
 * ALT 助手 · 型別（DB row、Edge Function payload、UI view model）
 *
 * 命名刻意跟 Postgres 欄位一致（snake_case），避免在 API 邊界來回轉換
 * 時漏欄位；顯示層的 camelCase 只出現在 `AltRow`。
 *
 * v2.0 重點：
 *   - 每張圖是「頁面上的實例」（image_key / occurrence_index / dom_path），
 *     同 URL 出現兩次不會被合併。
 *   - 每張圖帶前後各最多 200 字的局部證據，並引用一次性的 page_evidence。
 *   - 關鍵詞先變成有來源的候選集（keyword_candidates），不再只有單一 keyword。
 */

export type AltRisk = 'low' | 'medium' | 'high';
export type AltRunStatus = 'analyzed' | 'generating' | 'ready' | 'exported' | 'failed' | 'archived';
export type AltSuggestionStatus = 'pending' | 'approved' | 'rejected' | 'exported' | 'failed';
export type AltImageLocation = 'header' | 'main' | 'footer' | 'unknown';

/** 抓取失敗的分類；PRD §3.1 要求至少涵蓋下列代碼。 */
export type AltFetchErrorCode =
  | 'INVALID_URL'
  | 'INVALID_IMAGE_URL'
  | 'INVALID_HOST'
  | 'HOST_NOT_ALLOWED'
  | 'REDIRECT_HOST_NOT_ALLOWED'
  | 'TOO_MANY_REDIRECTS'
  | 'HTML_TOO_LARGE'
  | 'NOT_HTML'
  | 'UPSTREAM_HTTP_ERROR'
  | 'UPSTREAM_FORBIDDEN'
  | 'UPSTREAM_NOT_FOUND'
  | 'UPSTREAM_RATE_LIMITED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'DNS_OR_TLS_ERROR'
  | 'TIMEOUT'
  | 'JS_RENDER_REQUIRED'
  | 'RENDERER_NOT_CONFIGURED'
  | 'RENDERER_FAILED'
  | 'IMAGE_FETCH_FAILED'
  | 'IMAGE_TOO_LARGE'
  | 'IMAGE_UNSUPPORTED';

export type AltFailureClass =
  | 'none'
  | 'url'
  | 'host_allowlist'
  | 'redirect'
  | 'size'
  | 'upstream_http'
  | 'network'
  | 'render'
  | 'content'
  | 'image';

/** 平台映射狀態；決定該張圖能否自動同步。 */
export type AltPlatformMappingStatus =
  | 'unmapped'
  | 'mapped'
  | 'ambiguous'
  | 'unsupported'
  | 'not_found';

export type AltPlatform =
  | 'framer'
  | 'shopify'
  | 'wordpress'
  | 'webflow'
  | 'readdy'
  | 'beauty100'
  | 'next_custom'
  | 'manual'
  | 'unknown';

export type AltRenderMode = 'static' | 'rendered';

/**
 * 分析時從公開 HTML 抽出的平台導航中繼資料。
 * 只保存公開資訊（shop domain／Framer project id），不含 token、cookie。
 */
export interface AltPlatformMeta {
  shopify_shop_domain: string;
  /**
   * 公開 HTML 的 Framer **site id**（framerusercontent.com/sites/<id>）。
   * 這不是 Framer project id，不可拿去組 https://framer.com/projects/<id>；
   * 編輯器 project id 只從已確認的 alt_site_targets 讀。
   */
  framer_site_id: string;
  canonical_url: string;
  /** 哪些 HTML 特徵提供了這些值，方便診斷。 */
  evidence: string[];
}

export interface AltPageContext {
  url: string;
  host: string;
  title: string;
  description: string;
  lang: string;
  canonical: string;
  ogTitle: string;
  ogDescription: string;
  h1: string;
  h2s: string[];
  h3s: string[];
  paragraphs: string[];
  wordCount: number;
  summary: string;
  imageCount: number;
  skippedImageCount: number;
  backgroundImageCount: number;
  truncated: boolean;
  /** 全頁語意摘要（每頁一次）；舊資料可能沒有。 */
  evidence?: AltPageEvidence | null;
  renderMode?: AltRenderMode;
  /** 抓取／解析過程的提示（例如 JS 空殼、圖片被分頁）。 */
  notes?: string[];
}

/** 局部證據：圖片前後的標題、說明、段落等。 */
export interface AltLocalEvidence {
  id: string;
  kind:
    | 'heading'
    | 'caption'
    | 'paragraph'
    | 'preceding_text'
    | 'following_text'
    | 'link'
    | 'list';
  text: string;
  chars: number;
}

/** 全頁語意摘要；同一頁只產生一次，所有圖片引用同一個 id。 */
export interface AltPageEvidence {
  id: string;
  version: number;
  url: string;
  title: string;
  lang: string;
  /** 頁面意圖（資訊／交易／導覽等），由標題與動詞片語推得。 */
  intent: string;
  audience: string;
  topics: string[];
  entities: string[];
  sectionSummaries: Array<{ heading: string; summary: string }>;
  wordCount: number;
  paragraphCount: number;
  imageCount: number;
  generatedAt: string;
}

export interface AltKeywordCandidate {
  id: string;
  keyword: string;
  /** level_1 / level_2 / level_3 */
  level: string;
  /** 供應商提供的搜尋量；沒有就是 null，不冒充 GSC。 */
  search_volume: number | null;
  /** GSC 曝光數（28 天）；如實標示為 impressions。 */
  impressions: number | null;
  target_page: string | null;
  /** seo_keywords.source：manual / gsc / ads / import；ALT 產生時為 'alt'。 */
  source: string;
  match: 'canonical_exact' | 'path_exact' | 'site_related';
  score: number;
  reason: string;
  /**
   * GrokBot v5：`primary` 是這張圖的核心優化主詞，`competitor_alt` 是同行真實 ALT／標題。
   * 舊資料沒有這個欄位，一律當熱搜詞。
   */
  kind?: 'keyword' | 'primary' | 'competitor_alt';
}

export interface AltImageCandidate {
  url: string;
  filename: string;
  location: AltImageLocation;
  currentAlt: string;
  hasAltAttr: boolean;
  width: number | null;
  height: number | null;
  ariaHidden: boolean;
  role: string;
  decorative: boolean;
  skipReason: string | null;
  nearbyHeading: string;
  nearbyCaption: string;
  nearbyParagraph: string;

  /** 頁面內唯一且穩定的實例鍵（含 occurrence）。 */
  imageKey: string;
  /** 這張圖在同頁所有圖片實例中的 DOM 順序（0 起）。 */
  occurrenceIndex: number;
  /** 例如 body>main>div:nth(2)>img:nth(1)；只用於定位與除錯。 */
  domPath: string;
  /** 解析出的相關屬性（src / srcset / data-src / alt / aria-hidden …）。 */
  sourceAttributes: Record<string, string>;
  /** 實際採用的 srcset 候選（若來源是 srcset）。 */
  resolvedSrcset: string;

  /** 圖片前最多 200 個 Unicode 字元（按詞邊界截斷）。 */
  contextBefore: string;
  /** 圖片後最多 200 個 Unicode 字元（按詞邊界截斷）。 */
  contextAfter: string;
  /** 實際保存的長度（截斷後）。 */
  contextBeforeChars: number;
  contextAfterChars: number;
  /** 局部上下文不足（前後都沒有可讀文字）→ 高置信證據不成立。 */
  localContextLimited: boolean;
  localEvidence: AltLocalEvidence[];
  localEvidenceIds: string[];
  pageEvidenceId: string;
  keywordCandidateIds: string[];

  /** 裝飾圖原因（aria-hidden / role=presentation / 1x1 / 小圖示 …）。 */
  decorativeReason: string;
  platformMappingStatus: AltPlatformMappingStatus;
  /** 來源平台線索（例如 framer / shopify cdn）。 */
  platformHint: string;
}

export interface AltPageAnalysis {
  page: AltPageContext;
  /** 這次窗口回傳的圖片實例（依 DOM 順序）。 */
  images: AltImageCandidate[];
  /** 全頁可處理的圖片實例總數（不受窗口限制）。 */
  imageTotal: number;
  /** 全頁 <img> 元素總數（含略過的）。 */
  imageElements: number;
  imageOffset: number;
  imageLimit: number;
  hasMore: boolean;
  renderMode: AltRenderMode;
  warnings: string[];
  /** 標題 + 正文的字元數；用來判斷 JS 空殼。 */
  textChars: number;
}

/** 模型回傳並通過解析的草稿（尚未寫入 DB）。 */
export interface AltSuggestionDraft {
  alt: string;
  short_alt: string;
  alternatives: string[];
  rationale: string;
  confidence: number;
  risk: AltRisk;
  decorative: boolean;
  /** 模型說明為什麼判定為裝飾圖（非裝飾圖時為空字串）。 */
  decorative_reason: string;
  issues: string[];
  /** 模型宣稱使用的局部證據 IDs；不在候選集會被品質規則標記。 */
  used_local_evidence_ids: string[];
  /** 模型宣稱使用的全頁證據 ID。 */
  used_page_evidence: string;
  /** 模型宣稱使用的關鍵詞候選 IDs。 */
  used_keyword_candidate_ids: string[];
  /** 模型自己列出的不確定處。 */
  uncertainties: string[];
}

export interface AltRunRow {
  id: string;
  site_id: string | null;
  page_url: string;
  page_host: string;
  page_title: string;
  page_lang: string;
  page_hash: string;
  context_summary: string;
  keyword: string;
  status: AltRunStatus;
  /** 全頁可處理圖片實例總數。 */
  image_count: number;
  generated_count: number;
  approved_count: number;
  model: string;
  error: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  /** v2：全頁 <img> 元素總數。 */
  image_total?: number;
  /** v2：這次分析窗口的位移與上限。 */
  image_offset?: number;
  image_limit?: number;
  /** v2：全頁證據與關鍵詞候選（jsonb）。 */
  page_evidence?: AltPageEvidence | null;
  keyword_candidates?: AltKeywordCandidate[];
  /** v2：解析出的平台與渲染模式。 */
  platform?: AltPlatform;
  site_target_id?: string | null;
  render_mode?: AltRenderMode;
  /** 批准後導航用的公開平台中繼資料；舊 run 沒有這個欄位。 */
  platform_meta?: AltPlatformMeta | null;
}

export interface AltSuggestionRow {
  id: string;
  run_id: string;
  image_url: string;
  image_host: string;
  image_hash: string | null;
  filename: string;
  location: AltImageLocation;
  current_alt: string;
  context_excerpt: string;
  suggested_alt: string;
  short_alt: string;
  alternatives: string[];
  rationale: string;
  keyword: string;
  confidence: number;
  risk: AltRisk;
  issues: AltIssue[];
  decorative: boolean;
  provider: string;
  status: AltSuggestionStatus;
  final_alt: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;

  /** v2 實例與證據欄位（舊資料會是預設值）。 */
  image_key: string;
  occurrence_index: number;
  dom_path: string;
  resolved_srcset: string;
  source_attributes: Record<string, string>;
  context_before: string;
  context_after: string;
  context_before_chars: number;
  context_after_chars: number;
  local_evidence: AltLocalEvidence[];
  page_evidence: AltPageEvidence | null;
  keyword_candidates: AltKeywordCandidate[];
  decorative_reason: string;
  platform_mapping_status: AltPlatformMappingStatus;
  used_local_evidence_ids: string[];
  used_keyword_candidate_ids: string[];
  uncertainties: string[];

  /** v2 同步映射（分析時或 preflight 後寫入）。 */
  external_object_id: string;
  mapping_method: string;
  baseline_hash: string;
  sync_status: AltSuggestionSyncStatus;
  synced_at: string | null;
}

export type AltSuggestionSyncStatus =
  | 'unsynced'
  | 'pending'
  | 'synced'
  | 'conflict'
  | 'unsupported'
  | 'failed';

export interface AltIssue {
  id: string;
  severity: 'hard' | 'soft';
  message: string;
}

export interface AltSettingsRow {
  id: string;
  enabled: boolean;
  model: string;
  fallback_model: string;
  daily_call_limit: number;
  max_images_per_run: number;
  max_images_per_call: number;
  created_at: string;
  updated_at: string;
}

export interface AltUsageRow {
  id: string;
  run_id: string | null;
  suggestion_id: string | null;
  model: string;
  provider: string;
  use_case: string;
  tokens_in: number;
  tokens_out: number;
  cost_usd: number;
  created_at: string;
}

export interface AltKeywordOption {
  id: string;
  keyword: string;
  level: string;
  search_volume: number | null;
  target_page: string | null;
  source: string;
  impressions: number | null;
}

export interface AltUsageSummary {
  today: number;
  limit: number;
  /** 今日建立的 alt_runs 數量（頁面分析次數）。 */
  analyses?: number;
}

export interface AltVerifyResult {
  checked: number;
  matched: number;
  missing: Array<{ image_url: string; image_key?: string; expected: string; actual: string }>;
  /** v2：讀回失敗或頁面抓不到時的說明。 */
  note?: string;
}

/** UI view model：一張圖 + 它目前的建議（可能尚未生成）。 */
export interface AltRow {
  image: AltImageCandidate;
  suggestion: AltSuggestionRow | null;
}

export interface AltGenerateResponse {
  suggestions: AltSuggestionRow[];
  errors: Array<{ image_url: string; image_key?: string; code: string; error: string }>;
  usage: AltUsageSummary;
  /** GrokBot 外部搜尋摘要（命中快取數、新搜尋數、發現的外部關鍵詞）。 */
  external_seo?: {
    cache_hits: number;
    live_searches: number;
    related_keywords: string[];
  };
}

export interface AltAnalyzeResponse {
  run: AltRunRow;
  page: AltPageContext;
  images: AltImageCandidate[];
  usage: AltUsageSummary;
  /** v2：視窗與覆蓋資訊。 */
  image_total?: number;
  image_elements?: number;
  image_offset?: number;
  image_limit?: number;
  has_more?: boolean;
  render_mode?: AltRenderMode;
  notes?: string[];
}

export interface AltDiscoverResult {
  sitemap_url: string;
  kind: 'urlset' | 'sitemapindex';
  sitemap_count: number;
  pages: Array<{ url: string }>;
  truncated: boolean;
  warnings: string[];
}

export interface AltRegenerateResponse {
  suggestion: AltSuggestionRow;
  usage: AltUsageSummary;
}

// ---------------------------------------------------------------------------
// 站點 target（網域別名／平台／同步旗標）
// ---------------------------------------------------------------------------

export interface AltSiteTargetRow {
  id: string;
  site_id: string | null;
  canonical_url: string;
  /** 已審核的允許 hosts（含別名，例如 bwdesign.asia）。 */
  allowed_hosts: string[];
  platform: AltPlatform;
  framer_project_id: string;
  framer_project_url: string;
  shopify_shop_domain: string;
  sync_enabled: boolean;
  framer_publish_enabled: boolean;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface AltSiteTargetInput {
  id?: string;
  site_id?: string | null;
  canonical_url: string;
  allowed_hosts?: string[];
  platform?: AltPlatform;
  framer_project_id?: string;
  framer_project_url?: string;
  shopify_shop_domain?: string;
  sync_enabled?: boolean;
  framer_publish_enabled?: boolean;
  notes?: string;
}

// ---------------------------------------------------------------------------
// 同步（preflight / sync / readback / publish / verify）
// ---------------------------------------------------------------------------

export type AltSyncJobStatus =
  | 'preflight'
  | 'ready'
  | 'syncing'
  | 'partial'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export type AltSyncPublishStatus = 'not_required' | 'pending' | 'published' | 'failed';

export type AltSyncItemStatus =
  | 'pending'
  | 'ready'
  | 'conflict'
  | 'unsupported'
  | 'syncing'
  | 'succeeded'
  | 'failed'
  | 'skipped';

export type AltSyncMappingMethod =
  | 'framer_node_background_image'
  | 'framer_image_asset'
  | 'shopify_file'
  | 'shopify_article_body'
  | 'shopify_page_body'
  | 'shopify_product_media'
  | 'manual'
  | 'none';

export type AltReadbackStatus = 'unverified' | 'matched' | 'mismatch' | 'failed' | 'unsupported';
export type AltPublicVerifyStatus = 'unverified' | 'matched' | 'mismatch' | 'failed' | 'pending';

export interface AltSyncJobRow {
  id: string;
  run_id: string | null;
  site_target_id: string | null;
  site_id: string | null;
  page_url: string;
  platform: AltPlatform;
  status: AltSyncJobStatus;
  publish_status: AltSyncPublishStatus;
  idempotency_key: string;
  created_by: string | null;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AltSyncItemRow {
  id: string;
  job_id: string;
  suggestion_id: string | null;
  run_id: string | null;
  image_key: string;
  image_url: string;
  external_object_id: string;
  external_object_type: string;
  mapping_method: AltSyncMappingMethod;
  mapping_status: AltPlatformMappingStatus;
  mapping_note: string;
  baseline_hash: string;
  before_alt: string;
  after_alt: string;
  /** 平台在 preflight 當下實際的 ALT；與分析基線不同代表有人改過。 */
  platform_current_alt: string;
  /** body_html 內同 URL 圖片的第幾個（Shopify article／page 用）。 */
  node_index: number;
  status: AltSyncItemStatus;
  error_code: string;
  error_message: string;
  attempt_count: number;
  idempotency_key: string;
  readback_alt: string;
  readback_status: AltReadbackStatus;
  readback_at: string | null;
  public_verify_status: AltPublicVerifyStatus;
  public_verify_alt: string;
  public_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AltSyncSummary {
  total: number;
  ready: number;
  conflict: number;
  unsupported: number;
  succeeded: number;
  failed: number;
  pending: number;
}

export interface AltPreflightItem {
  suggestion_id: string;
  image_key: string;
  image_url: string;
  filename: string;
  location: AltImageLocation;
  after_alt: string;
  before_alt: string;
  platform_current_alt: string;
  mapping_method: AltSyncMappingMethod;
  mapping_status: AltPlatformMappingStatus;
  mapping_note: string;
  external_object_id: string;
  baseline_hash: string;
  status: AltSyncItemStatus;
  conflict_reason: string;
}

export interface AltPreflightResult {
  job_id: string;
  site_target_id: string | null;
  platform: AltPlatform;
  page_url: string;
  publish_required: boolean;
  publish_status: AltSyncPublishStatus;
  summary: AltSyncSummary;
  items: AltPreflightItem[];
  blockers: string[];
  warnings: string[];
  /** preflight 是否可以在 UI 上進入同步（全部項目都 ready 或有明確可跳過項目）。 */
  can_sync: boolean;
}

export interface AltSyncResult {
  job_id: string;
  status: AltSyncJobStatus;
  publish_status: AltSyncPublishStatus;
  publish_note: string;
  summary: AltSyncSummary;
  items: Array<{
    id: string;
    image_key: string;
    status: AltSyncItemStatus;
    error_code: string;
    error_message: string;
    readback_alt: string;
    readback_status: AltReadbackStatus;
  }>;
}

export interface AltDiagnoseHop {
  url: string;
  status: number | null;
  location: string | null;
  allowed: boolean;
  error_code: string;
  elapsed_ms: number;
}

export interface AltDiagnoseResult {
  ok: boolean;
  input_url: string;
  final_url: string;
  http_status: number | null;
  bytes: number;
  elapsed_ms: number;
  renderer_required: boolean;
  render_mode: AltRenderMode;
  platform: AltPlatform;
  allowed_hosts: string[];
  hops: AltDiagnoseHop[];
  error_code: AltFetchErrorCode | '';
  error_message: string;
  failure_class: AltFailureClass;
  suggestions: string[];
  title: string;
  image_elements: number;
  text_chars: number;
  notes: string[];
}

export const ALT_FUNCTION_NAME = 'alt-pilot';
export const ALT_MIGRATION_FILE = '20261125183000_alt_pilot.sql';
export const ALT_SYNC_MIGRATION_FILE = '20261204190000_alt_pilot_v2_sync.sql';
export const ALT_SCHEMA_MISSING_MESSAGE =
  `ALT 助手功能尚未啟用，請先執行 migration（${ALT_MIGRATION_FILE}）。`;
export const ALT_SYNC_SCHEMA_MISSING_MESSAGE =
  `ALT 助手同步功能尚未啟用，請先執行 migration（${ALT_SYNC_MIGRATION_FILE}）。`;

export const ALT_RUN_STATUS_LABELS: Record<AltRunStatus, string> = {
  analyzed: '已分析',
  generating: '生成中',
  ready: '已生成',
  exported: '已匯出',
  failed: '失敗',
  archived: '已歸檔',
};

export const ALT_SUGGESTION_STATUS_LABELS: Record<AltSuggestionStatus, string> = {
  pending: '已生成',
  approved: '已批准',
  rejected: '已忽略',
  exported: '已匯出',
  failed: '生成失敗',
};

export const ALT_RISK_LABELS: Record<AltRisk, string> = {
  low: '低風險',
  medium: '中風險',
  high: '高風險',
};

export const ALT_LOCATION_LABELS: Record<AltImageLocation, string> = {
  header: '頁首',
  main: '主文',
  footer: '頁尾',
  unknown: '未定位',
};

export const ALT_PLATFORM_LABELS: Record<AltPlatform, string> = {
  framer: 'Framer',
  shopify: 'Shopify',
  wordpress: 'WordPress',
  webflow: 'Webflow',
  readdy: 'Readdy',
  beauty100: 'Beauty100',
  next_custom: 'Next.js',
  manual: '手動',
  unknown: '未識別',
};

export const ALT_MAPPING_STATUS_LABELS: Record<AltPlatformMappingStatus, string> = {
  unmapped: '未映射',
  mapped: '已映射',
  ambiguous: '映射不明',
  unsupported: '不支援自動寫入',
  not_found: '平台找不到',
};

export const ALT_SYNC_STATUS_LABELS: Record<AltSyncItemStatus, string> = {
  pending: '待同步',
  ready: '可同步',
  conflict: '內容已被修改',
  unsupported: '不支援',
  syncing: '同步中',
  succeeded: '已同步',
  failed: '同步失敗',
  skipped: '已略過',
};

export const ALT_SYNC_JOB_STATUS_LABELS: Record<AltSyncJobStatus, string> = {
  preflight: '預檢中',
  ready: '可同步',
  syncing: '同步中',
  partial: '部分成功',
  succeeded: '已完成',
  failed: '失敗',
  cancelled: '已取消',
};

export const ALT_READBACK_STATUS_LABELS: Record<AltReadbackStatus, string> = {
  unverified: '未讀回',
  matched: '讀回一致',
  mismatch: '讀回不一致',
  failed: '讀回失敗',
  unsupported: '不支援讀回',
};

export const ALT_PUBLIC_VERIFY_LABELS: Record<AltPublicVerifyStatus, string> = {
  unverified: '未驗證',
  pending: '待公開驗證',
  matched: '公開頁一致',
  mismatch: '公開頁不一致',
  failed: '公開頁抓取失敗',
};

export const DEFAULT_ALT_SETTINGS: AltSettingsRow = {
  id: 'default',
  enabled: false,
  model: 'grok-4.7',
  fallback_model: 'deepseek-v4.1-flash',
  daily_call_limit: 0,
  // v1 的 40 是「靜默截斷」的根因；v2 由分析窗口分批，不再用 40 當頁面上限。
  max_images_per_run: 300,
  max_images_per_call: 6,
  created_at: new Date(0).toISOString(),
  updated_at: new Date(0).toISOString(),
};

/** 分析窗口預設值：一次 analyze 最多建檔的圖片實例數。 */
export const ALT_ANALYZE_WINDOW_DEFAULT = 120;
export const ALT_ANALYZE_WINDOW_MAX = 500;

/** 局部上下文長度（Unicode 字元），PRD 要求前後各最多 200。 */
export const ALT_CONTEXT_CHARS = 200;

/** 空圖片候選；主要供測試與舊資料轉換使用，避免漏欄位。 */
export function emptyAltImageCandidate(overrides: Partial<AltImageCandidate> = {}): AltImageCandidate {
  return {
    url: '',
    filename: '',
    location: 'unknown',
    currentAlt: '',
    hasAltAttr: false,
    width: null,
    height: null,
    ariaHidden: false,
    role: '',
    decorative: false,
    skipReason: null,
    nearbyHeading: '',
    nearbyCaption: '',
    nearbyParagraph: '',
    imageKey: '',
    occurrenceIndex: 0,
    domPath: '',
    sourceAttributes: {},
    resolvedSrcset: '',
    contextBefore: '',
    contextAfter: '',
    contextBeforeChars: 0,
    contextAfterChars: 0,
    localContextLimited: true,
    localEvidence: [],
    localEvidenceIds: [],
    pageEvidenceId: '',
    keywordCandidateIds: [],
    decorativeReason: '',
    platformMappingStatus: 'unmapped',
    platformHint: '',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// GrokBot（外部 Google「其他人也在搜」SEO 關鍵詞 + 統一輕量自動填入）
// ---------------------------------------------------------------------------

export const ALT_GROKBOT_KEYWORD_SOURCE = 'grokbot_google_related';
export const ALT_GROKBOT_MIGRATION_FILE = '20261208143000_alt_grokbot.sql';

export type AltGrokbotTaskKind = 'generate_alt' | 'fill_alt';
export type AltGrokbotTaskStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'partial'
  | 'failed'
  | 'cancelled';

export type AltGrokbotFillRoute =
  | 'grok_bot_cloud'
  | 'framer_oauth_mcp'
  | 'shopify_oauth_api'
  | 'chrome_login_bridge'
  | 'handoff_fallback';

export interface AltKeywordResearchCacheRow {
  normalized_seed: string;
  lang: string;
  region: string;
  seed_query: string;
  related_keywords: string[];
  source: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface AltGrokbotFillItemPayload {
  suggestion_id: string;
  image_key: string;
  image_url: string;
  filename: string;
  dom_path: string;
  before_alt: string;
  after_alt: string;
  decorative: boolean;
  idempotency_key: string;
}

export interface AltGrokbotFillTaskPayload {
  platform: AltPlatform;
  site_id: string | null;
  site_url: string;
  admin_url: string;
  page_url: string;
  publish: boolean;
  items: AltGrokbotFillItemPayload[];
}

export interface AltGrokbotFillItemResult {
  suggestion_id: string;
  image_key: string;
  status: 'synced' | 'queued' | 'conflict' | 'failed';
  note: string;
  external_object_id?: string;
}

export interface AltGrokbotFillResponse {
  route: AltGrokbotFillRoute;
  platform: AltPlatform;
  status: 'succeeded' | 'partial' | 'queued' | 'oauth_required' | 'failed';
  task_id: string | null;
  job_id: string | null;
  oauth_provider: 'framer' | 'shopify' | null;
  oauth_url: string | null;
  worker_online: boolean;
  summary: {
    total: number;
    synced: number;
    queued: number;
    conflict: number;
    failed: number;
  };
  results: AltGrokbotFillItemResult[];
  message: string;
}

export interface AltGrokbotTaskRow {
  id: string;
  kind: AltGrokbotTaskKind;
  run_id: string | null;
  site_id: string | null;
  site_target_id: string | null;
  platform: AltPlatform;
  page_url: string;
  status: AltGrokbotTaskStatus;
  idempotency_key: string;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  progress: { done: number; total: number };
  error: string | null;
  worker_id: string | null;
  created_by: string | null;
  claimed_at: string | null;
  completed_at: string | null;
  dispatched_at?: string | null;
  attempts?: number;
  last_error?: string | null;
  deadline_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AltGrokbotStatusResponse {
  worker_online: boolean;
  worker_id: string;
  profile_name: string;
  last_seen_at: string;
  framer_connected: boolean;
  shopify_oauth_configured: boolean;
  shopify_site_connected: boolean;
  shopify_shop_domain: string;
  /** 雲端 GrokBot webhook 已設定，可以交給已登入的雲端電腦。 */
  cloud_configured?: boolean;
}

