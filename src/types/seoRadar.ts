/**
 * SEO 雷達 · 型別（PRD §5）
 *
 * 只放型別，沒有執行期程式碼：Edge Function 與前端都可安全 import。
 */

export type RadarMarketCode = 'hk' | 'tw' | 'sg' | 'my' | 'us';

export type SeoRadarIdeaSource = 'gsc' | 'suggest';

export type SeoRadarIdeaStatus = 'new' | 'adopted' | 'ignored';

export type SeoRadarAction = 'hold' | 'recover' | 'page1' | 'discard';

/** `public.seo_keyword_ideas` 的一列 */
export interface SeoRadarIdeaRow {
  id: string;
  website_profile_id: string;
  keyword: string;
  normalized_keyword: string;
  source: SeoRadarIdeaSource;
  market_code: RadarMarketCode;
  language_code: string;
  impressions: number;
  clicks: number;
  ctr: number | null;
  avg_position: number | null;
  seed_keyword: string | null;
  score: number;
  action: SeoRadarAction | null;
  parent_keyword: string | null;
  is_primary: boolean;
  score_reason: string | null;
  target_url: string | null;
  landing_checked: boolean;
  status: SeoRadarIdeaStatus;
  adopted_keyword_id: string | null;
  run_id: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

export type SeoRadarRunTrigger = 'manual' | 'cron';
export type SeoRadarRunStatus = 'running' | 'success' | 'error';

/** `public.seo_radar_runs` 的一列 */
export interface SeoRadarRunRow {
  id: string;
  trigger: SeoRadarRunTrigger;
  status: SeoRadarRunStatus;
  sites_scanned: number;
  ideas_upserted: number;
  gsc_terms: number;
  suggest_terms: number;
  error_message: string | null;
  meta: Record<string, unknown> | null;
  started_at: string;
  finished_at: string | null;
}

/** 站點下拉用（不經 content_sites，避免未配置站點消失） */
export interface SeoRadarSite {
  id: string;
  websiteName: string;
  domainUrl: string | null;
  brand: string | null;
  status: string;
  gscConnected: boolean;
  /** 站點明確綁定的 Search Console 資源。空的時候才看對映數量。 */
  gscSiteUrl: string | null;
}

/** `action: 'scan'` 的回應 */
export interface RadarScanResponse {
  run: SeoRadarRunRow | null;
  gsc_terms: number;
  suggest_terms: number;
  inserted: number;
  updated: number;
  warnings: string[];
  published?: boolean;
}

export type SeoRadarScanStatus = 'building' | 'complete' | 'insufficient';
export type SeoRadarSiteTrend = 'ok' | 'drop' | 'unverified';

/** `public.seo_radar_scans` 的一列 */
export interface SeoRadarScan {
  id: string;
  websiteProfileId: string;
  runId: string | null;
  gscSiteUrl: string | null;
  ruleVersion: string;
  status: SeoRadarScanStatus;
  isCurrent: boolean;
  periodStart: string | null;
  earlyEnd: string | null;
  lateStart: string | null;
  periodEnd: string | null;
  dataThrough: string | null;
  siteTrend: SeoRadarSiteTrend;
  blockCode: string | null;
  blockReason: string | null;
  pageCount: number;
  reviewCount: number;
  publishedAt: string | null;
  createdAt: string;
}

/** `public.seo_radar_pages` 的一列，證據已解析 */
export interface SeoRadarPage {
  id: string;
  scanId: string;
  pageKey: string;
  kind: 'page' | 'review';
  url: string | null;
  alternateUrl: string | null;
  urls: string[];
  reviewReason: string | null;
  representativeKeyword: string;
  reason: string;
  bucket: 'recover_clicks' | 'hold_impressions' | 'review';
  sortValue: number;
  sortIndex: number;
  earlyImpressions: number;
  earlyClicks: number;
  earlyPosition: number | null;
  lateImpressions: number;
  lateClicks: number;
  latePosition: number | null;
  earlyObserved: boolean;
  lateObserved: boolean;
  fingerprint: string;
  evidence: {
    keywords: {
      keyword: string;
      normalized: string;
      action: 'hold' | 'recover';
      isPrimary: boolean;
      early: { impressions: number; clicks: number; ctr: number | null; avgPosition: number | null };
      late: { impressions: number; clicks: number; ctr: number | null; avgPosition: number | null };
      earlyObserved: boolean;
      lateObserved: boolean;
      reason: string;
      queryStatus: 'unchecked' | 'failed' | 'empty' | 'ok';
      earlyPages: { url: string; impressions: number }[];
      latePages: { url: string; impressions: number }[];
    }[];
    children: { keyword: string; parentKeyword: string }[];
    suggestions: { keyword: string; parentKeyword: string }[];
  } | null;
}

export interface SeoRadarReview {
  pageKey: string;
  fingerprint: string;
  reviewedAt: string;
  keywords: { normalized: string; latePosition: number | null; lateClicks: number }[];
}

/** `action: 'adopt'` 的回應 */
export interface RadarAdoptResponse {
  adopted: number;
  skipped: number;
  enqueued: number;
  keyword_ids: string[];
}

/** `action: 'scan_all'` 的回應 */
export interface RadarScanAllResponse {
  sites_scanned: number;
  sites_remaining: number;
  ideas_upserted: number;
  skipped: string[];
}

/** `action: 'cron_status'` / `'set_daily'` 的回應 */
export interface RadarCronStatus {
  enabled: boolean;
  schedule: string | null;
  jobname: string | null;
}

/** `action: 'delete'` 的回應 */
export interface RadarDeleteResponse {
  deleted: number;
}
