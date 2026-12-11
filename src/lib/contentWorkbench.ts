/**
 * 社媒自動化營運 V2 · 單一工作台與統一審核工作室的共用契約
 *
 * 這裡是 `content-social:workbench_list` / `studio_detail` / `review_package` /
 * `derive_for_article` 的唯一型別來源，前端 hook 與 Edge Function 都靠它對齊。
 * 純型別＋純函式，可被 Deno 與 Vite 同時載入。
 */

import type { MediaManifest } from './contentDomains.ts';
import type { ContentArticle, ContentArticleStatus, ContentPublishLog } from './contentTypes.ts';

// ============================================================
// 工作台列表
// ============================================================

/**
 * 工作台四個步驟頁籤（計畫書 §二）：
 * `① 待審核` → `② 待發佈` → `③ 已發佈` → `⚠️ 發佈失敗`
 *
 * `all` 只作為後端／深連結的相容值保留，不再出現在畫面的頁籤列。
 */
export type WorkbenchTab = 'review' | 'publish' | 'published' | 'issues' | 'all';

export type WorkbenchOrigin = 'hotspot' | 'seo_keyword' | 'manual';

export interface WorkbenchCounts {
  review: number;
  publish: number;
  published: number;
  issues: number;
  /** 待審且超過 48 小時的主文數（全站唯一逾期口徑） */
  overdue48h: number;
}

export interface WorkbenchSite {
  id: string;
  name: string;
  /** 主站固定標籤（例如「美妝」）；空字串 = 尚未設定 */
  primary_tag: string;
  primary_tag_color: string;
  channel_mode: 'auto' | 'draft' | 'manual';
  channel_label: string;
  daily_article_limit: number;
  bound_group_count: number;
}

export interface WorkbenchDistributionPlatform {
  platform: string;
  done: number;
  total: number;
  failed: number;
}

export interface WorkbenchDistribution {
  post_id: string;
  group_id: string;
  group_name: string;
  /** 主站固定標籤（鎖定） */
  locked_tag: string;
  /** 分組自訂標籤 */
  group_tags: string[];
  status: string;
  is_stale: boolean;
  scheduled_at: string | null;
  rejection_reason: string | null;
  platforms: WorkbenchDistributionPlatform[];
}

export interface WorkbenchPackage {
  article_id: string;
  origin: WorkbenchOrigin;
  site: WorkbenchSite;
  title: string;
  excerpt: string;
  cover_url: string | null;
  cover_generating: boolean;
  status: ContentArticleStatus;
  scheduled_publish_at: string | null;
  live_url: string | null;
  rejection_reason: string | null;
  is_overdue_48h: boolean;
  event: { id: string; title: string; url: string | null } | null;
  keyword: { id: string; text: string } | null;
  /** 所屬分組的社媒分流摘要（依組名排序，0..N 組） */
  distributions: WorkbenchDistribution[];
  created_at: string;
  updated_at: string;
}

/** 沒有主文的舊版社媒稿（group_id 為空或 article_id 為空），只在「全部內容」顯示。 */
export interface WorkbenchLegacyPost {
  post_id: string;
  title: string;
  status: string;
  group_name: string | null;
  account_count: number;
  published_count: number;
  scheduled_at: string | null;
  created_at: string;
}

export interface WorkbenchListResponse {
  items: WorkbenchPackage[];
  legacy_posts: WorkbenchLegacyPost[];
  counts: WorkbenchCounts;
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
  generated_at: string;
  /** 目前篩選條件回音（方便 UI 顯示） */
  filters?: {
    tab: WorkbenchTab;
    site_id: string | null;
    primary_tag: string | null;
    origin: WorkbenchOrigin | null;
    overdue_only: boolean;
    search: string;
  };
}

export interface WorkbenchListParams {
  tab?: WorkbenchTab;
  site_id?: string | 'all';
  primary_tag?: string | 'all';
  origin?: WorkbenchOrigin | 'all';
  overdue_only?: boolean;
  search?: string;
  page?: number;
  page_size?: number;
}

// ============================================================
// 統一審核工作室
// ============================================================

export interface StudioTarget {
  id: string;
  account_id: string;
  platform: string;
  handle: string;
  display_name: string | null;
  copy_text: string;
  status: string;
  published_url: string | null;
  published_at: string | null;
}

export interface StudioDistribution {
  post_id: string;
  group_id: string;
  group_name: string;
  status: string;
  is_stale: boolean;
  scheduled_at: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  tags_snapshot: {
    primary_tag?: string;
    group_tags?: string[];
  };
  /** 目前的鎖定主標籤（以站點為準，tags_snapshot 只作生成快照） */
  locked_tag: string;
  group_tags: string[];
  group_angle_note: string | null;
  promotion_url: string | null;
  promotion_status: 'none' | 'ready' | 'failed' | 'pending';
  targets: StudioTarget[];
  updated_at: string;
}

export interface StudioSite {
  id: string;
  name: string;
  primary_tag: string;
  primary_tag_color: string;
  publish_mode: 'manual' | 'draft' | 'direct';
  adapter: string;
  channel_mode: 'auto' | 'draft' | 'manual';
  channel_label: string;
  manual_publish_url: string | null;
  default_promotion_url: string | null;
}

export interface StudioRevisionSummary {
  id: string;
  version: number;
  actor_id: string | null;
  created_at: string;
}

export interface StudioDetail {
  article: ContentArticle;
  site: StudioSite;
  event: { id: string; title: string; url: string | null } | null;
  keyword: { id: string; text: string } | null;
  /** 已簽名的配圖 manifest（cover + inline） */
  media_manifest: MediaManifest;
  /** 主文封面圖可直接顯示的 signed URL */
  cover_url: string | null;
  distributions: StudioDistribution[];
  revisions: StudioRevisionSummary[];
  publish_logs: ContentPublishLog[];
  can: { write: boolean; approve: boolean };
  generated_at: string;
}

// ============================================================
// 審核／排期／派發
// ============================================================

export interface ReviewPackageInput {
  article_id: string;
  decision: 'approve' | 'reject';
  /** approve：主文排期時間（ISO）；未帶時沿用文章既有排期或現在 +1 小時 */
  scheduled_at?: string | null;
  /** 是否同步批准所有就緒分組（預設 true） */
  include_distributions?: boolean;
  /** 只處理指定分組（未帶 = 全部） */
  post_ids?: string[];
  /** reject：退回理由（必填，寫入文章 reason 與分組 rejection_reason） */
  reason?: string | null;
  /** reject：off_topic | fact_issue | duplicate | low_quality | other */
  reject_code?: string | null;
}

export interface ReviewPackageResult {
  article_id: string;
  article_status: ContentArticleStatus;
  approved_post_ids: string[];
  rejected_post_ids: string[];
  warnings: string[];
  /** 同步後的定稿 URL（主文未發佈時為預定網址） */
  synced_url: string | null;
}

export interface ReschedulePackageInput {
  article_id?: string | null;
  post_id?: string | null;
  scheduled_at: string | null;
  /** 主文改期時是否同步平移所屬未發佈分組（保留錯峰差值，預設 true） */
  sync_distributions?: boolean;
}

export interface ReschedulePackageResult {
  article_id: string | null;
  scheduled_at: string | null;
  synced_post_ids: string[];
  warnings: string[];
}

export interface DeriveForArticleInput {
  article_id: string;
  /** 只派發到指定分組；未帶 = 該主站下所有符合條件的分組 */
  group_ids?: string[];
  /** true = 只重寫 stale 分組（用於「依最新主文重寫全部」） */
  stale_only?: boolean;
}

export interface DeriveForArticleResult {
  article_id: string;
  derived: Array<{ post_id: string; group_id: string; group_name: string; stale: boolean }>;
  skipped: Array<{ group_id: string; group_name: string; reason: string }>;
  warnings: string[];
}

export interface UpdateGroupInput {
  group_id: string;
  name?: string;
  target_site_id?: string | null;
  group_tags?: string[];
  description?: string | null;
  group_angle_note?: string | null;
  daily_distribution_limit?: number;
  default_delay_minutes?: number;
  promotion_url?: string | null;
}

// ============================================================
// 純函式輔助（UI 與後端共用）
// ============================================================

export const WORKBENCH_ORIGIN_LABEL: Readonly<Record<WorkbenchOrigin, string>> = {
  hotspot: '熱點主文',
  seo_keyword: 'SEO 專文',
  manual: '手動主文',
};

export const ORIGIN_BADGE_CLASS: Readonly<Record<WorkbenchOrigin, string>> = {
  hotspot: 'bg-teal-50 text-teal-700',
  seo_keyword: 'bg-blue-50 text-blue-700',
  manual: 'bg-indigo-50 text-indigo-700',
};

export type WorkbenchTone = 'review' | 'change' | 'publish' | 'done' | 'issue' | 'muted';

export const WORKBENCH_TONE_CLASS: Readonly<Record<WorkbenchTone, string>> = {
  review: 'bg-amber-50 text-amber-700 border-amber-200',
  change: 'bg-orange-50 text-orange-700 border-orange-200',
  publish: 'bg-teal-50 text-teal-700 border-teal-200',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  issue: 'bg-rose-50 text-rose-700 border-rose-200',
  muted: 'bg-slate-50 text-slate-600 border-slate-200',
};

export function articleBucket(status: string): 'review' | 'publish' | 'issue' | 'done' {
  if (status === 'pending_review' || status === 'changes_requested') return 'review';
  if (status === 'approved' || status === 'scheduled' || status === 'publishing') return 'publish';
  if (status === 'publish_failed' || status === 'verify_failed') return 'issue';
  return 'done';
}

export function articleStatusTone(status: string): WorkbenchTone {
  const bucket = articleBucket(status);
  if (bucket === 'review') return status === 'changes_requested' ? 'change' : 'review';
  if (bucket === 'publish') return 'publish';
  if (bucket === 'issue') return 'issue';
  return 'done';
}

export const ARTICLE_STATUS_TEXT: Readonly<Record<string, string>> = {
  draft: '草稿',
  pending_review: '待審核',
  changes_requested: '需修改',
  held: '已暫停',
  approved: '已批准',
  scheduled: '待發佈',
  publishing: '發佈中',
  published: '已發佈',
  updating: '更新中',
  publish_failed: '發佈失敗',
  cancelled: '已取消',
  manual_done: '已手動發佈',
  draft_published: '已存官網草稿',
  verify_failed: '驗證失敗',
};

export function articleStatusText(status: string): string {
  return ARTICLE_STATUS_TEXT[status] ?? status;
}

export const DISTRIBUTION_STATUS_TEXT: Readonly<Record<string, string>> = {
  draft: '草稿',
  pending_review: '待審',
  changes_requested: '需修改',
  approved: '已批准',
  scheduled: '待發',
  publishing: '發佈中',
  published: '已發',
  failed: '失敗',
  cancelled: '已取消',
};

export function distributionStatusText(status: string): string {
  return DISTRIBUTION_STATUS_TEXT[status] ?? status;
}

/** 分組是否需要審核/處理（卡片上顯示「待審」等標籤）。 */
export function distributionNeedsAttention(distribution: WorkbenchDistribution): boolean {
  return (
    distribution.status === 'pending_review' ||
    distribution.status === 'changes_requested' ||
    distribution.status === 'failed'
  );
}

/** 平台進度摘要：已發 x／總 y；失敗優先顯示。 */
export function distributionProgress(distribution: WorkbenchDistribution): {
  done: number;
  total: number;
  failed: number;
} {
  let done = 0;
  let total = 0;
  let failed = 0;
  for (const platform of distribution.platforms) {
    done += platform.done;
    total += platform.total;
    failed += platform.failed;
  }
  return { done, total, failed };
}

/** 工作台卡片右上角狀態文案（分組矩陣的整體狀態）。 */
export function packageDistributionSummary(item: WorkbenchPackage): string {
  if (item.distributions.length === 0) {
    return item.origin === 'hotspot' ? '尚未派發社媒分組' : '尚未派發社媒分組';
  }
  const stale = item.distributions.filter((distribution) => distribution.is_stale).length;
  if (stale > 0) return `${stale} 組待同步`;
  const review = item.distributions.filter((distribution) => distribution.status === 'pending_review').length;
  if (review > 0) return `${review} 組待審`;
  const scheduled = item.distributions.filter((distribution) => distribution.status === 'scheduled').length;
  if (scheduled > 0) return `${scheduled} 組待發`;
  return '已處理';
}

/** 主文是否可進入審核（決定卡片主 CTA）。 */
export function isPackageReviewable(item: WorkbenchPackage): boolean {
  return item.status === 'pending_review' || item.status === 'changes_requested' || item.status === 'draft';
}

export function isPackagePublishable(item: WorkbenchPackage): boolean {
  return item.status === 'approved' || item.status === 'scheduled' || item.status === 'publishing';
}

/** 工作台四個步驟頁籤的顯示數字（單一來源，避免前端自己相加）。 */
export function tabCounts(counts: WorkbenchCounts | null | undefined): {
  review: number;
  publish: number;
  published: number;
  issues: number;
  all: number;
} {
  const review = counts?.review ?? 0;
  const publish = counts?.publish ?? 0;
  const published = counts?.published ?? 0;
  const issues = counts?.issues ?? 0;
  return { review, publish, published, issues, all: review + publish + issues };
}

/** 主文候選網址：已上線優先用 live_url，其次預估網址。 */
export function packageLiveUrl(item: Pick<WorkbenchPackage, 'live_url'>): string | null {
  return item.live_url && /^https?:\/\//i.test(item.live_url) ? item.live_url : null;
}
