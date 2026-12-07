/**
 * SEO 雷達 · 前端資料 hook（PRD §8）
 *
 * 兩條通道：
 *   1. supabase-js 直連（RLS 只給 SELECT）→ 讀站點、候選詞、抓取紀錄
 *   2. Edge Function `seo-radar` → scan / adopt / ignore（需要重算權限）
 *
 * 資料表未建立（42P01／PGRST205）時 `missingSchema = true`，頁面顯示
 * 「功能尚未啟用」，不拋錯、不白屏（比照 ContentAutomationCenter）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentSchemaMissing,
} from '@/lib/contentApi';
import type {
  RadarAdoptResponse,
  RadarCronStatus,
  RadarDeleteResponse,
  RadarMarketCode,
  RadarScanAllResponse,
  RadarScanResponse,
  SeoRadarIdeaRow,
  SeoRadarPage,
  SeoRadarReview,
  SeoRadarRunRow,
  SeoRadarScan,
  SeoRadarSite,
} from '@/types/seoRadar';

const SITE_COLUMNS = 'id,website_name,domain_url,brand,status,gsc_site_url,level';
const IDEA_COLUMNS =
  'id,website_profile_id,keyword,normalized_keyword,source,market_code,language_code,impressions,clicks,ctr,avg_position,seed_keyword,score,action,parent_keyword,is_primary,score_reason,target_url,landing_checked,status,adopted_keyword_id,run_id,first_seen_at,last_seen_at';
const RUN_COLUMNS =
  'id,trigger,status,sites_scanned,ideas_upserted,gsc_terms,suggest_terms,error_message,meta,started_at,finished_at';
if (RUN_COLUMNS.split(',').length < 10) {
  throw new Error('seo_radar_runs 欄位清單不完整');
}
const SCAN_COLUMNS =
  'id,website_profile_id,run_id,gsc_site_url,rule_version,status,is_current,period_start,early_end,late_start,period_end,data_through,site_trend,block_code,block_reason,page_count,review_count,published_at,created_at';
const PAGE_COLUMNS =
  'id,scan_id,page_key,kind,url,alternate_url,urls,review_reason,representative_keyword,reason,bucket,sort_value,sort_index,early_impressions,early_clicks,early_position,late_impressions,late_clicks,late_position,early_observed,late_observed,fingerprint,evidence';

/** 一次最多讀 500 個候選詞（每次抓取上限 100，留足夠歷史） */
const IDEA_LIMIT = 500;

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapIdea(row: Record<string, unknown>): SeoRadarIdeaRow {
  return {
    id: String(row.id),
    website_profile_id: String(row.website_profile_id),
    keyword: String(row.keyword ?? ''),
    normalized_keyword: String(row.normalized_keyword ?? ''),
    source: row.source === 'suggest' ? 'suggest' : 'gsc',
    market_code: String(row.market_code ?? 'hk') as SeoRadarIdeaRow['market_code'],
    language_code: String(row.language_code ?? 'zh-HK'),
    impressions: toNumber(row.impressions),
    clicks: toNumber(row.clicks),
    ctr: toNullableNumber(row.ctr),
    avg_position: toNullableNumber(row.avg_position),
    seed_keyword: row.seed_keyword == null ? null : String(row.seed_keyword),
    score: toNumber(row.score),
    action:
      row.action === 'hold' ||
      row.action === 'recover' ||
      row.action === 'page1' ||
      row.action === 'discard'
        ? row.action
        : null,
    parent_keyword: row.parent_keyword == null ? null : String(row.parent_keyword),
    is_primary: row.is_primary !== false,
    score_reason: row.score_reason == null ? null : String(row.score_reason),
    target_url: row.target_url == null ? null : String(row.target_url),
    landing_checked: row.landing_checked === true,
    status:
      row.status === 'adopted' || row.status === 'ignored'
        ? (row.status as SeoRadarIdeaRow['status'])
        : 'new',
    adopted_keyword_id: row.adopted_keyword_id == null ? null : String(row.adopted_keyword_id),
    run_id: row.run_id == null ? null : String(row.run_id),
    first_seen_at: String(row.first_seen_at ?? ''),
    last_seen_at: String(row.last_seen_at ?? ''),
  };
}

function asDate(value: unknown): string | null {
  if (value == null || value === '') return null;
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function mapScan(row: Record<string, unknown>): SeoRadarScan {
  const status =
    row.status === 'complete' || row.status === 'insufficient' || row.status === 'building'
      ? row.status
      : 'building';
  const siteTrend = row.site_trend === 'ok' || row.site_trend === 'drop' ? row.site_trend : 'unverified';
  return {
    id: String(row.id),
    websiteProfileId: String(row.website_profile_id),
    runId: row.run_id == null ? null : String(row.run_id),
    gscSiteUrl: row.gsc_site_url == null ? null : String(row.gsc_site_url),
    ruleVersion: String(row.rule_version ?? ''),
    status,
    isCurrent: row.is_current === true,
    periodStart: asDate(row.period_start),
    earlyEnd: asDate(row.early_end),
    lateStart: asDate(row.late_start),
    periodEnd: asDate(row.period_end),
    dataThrough: asDate(row.data_through),
    siteTrend,
    blockCode: row.block_code == null ? null : String(row.block_code),
    blockReason: row.block_reason == null ? null : String(row.block_reason),
    pageCount: toNumber(row.page_count),
    reviewCount: toNumber(row.review_count),
    publishedAt: row.published_at == null ? null : String(row.published_at),
    createdAt: String(row.created_at ?? ''),
  };
}

function parseEvidence(value: unknown): SeoRadarPage['evidence'] {
  if (!value || typeof value !== 'object') return null;
  const row = value as NonNullable<SeoRadarPage['evidence']>;
  if (!Array.isArray(row.keywords)) return null;
  return {
    keywords: row.keywords,
    children: Array.isArray(row.children) ? row.children : [],
    suggestions: Array.isArray(row.suggestions) ? row.suggestions : [],
  };
}

function mapPage(row: Record<string, unknown>): SeoRadarPage {
  const urls = Array.isArray(row.urls)
    ? row.urls.map((item) => String(item ?? '').trim()).filter(Boolean)
    : [];
  return {
    id: String(row.id),
    scanId: String(row.scan_id),
    pageKey: String(row.page_key ?? ''),
    kind: row.kind === 'review' ? 'review' : 'page',
    url: row.url == null ? null : String(row.url),
    alternateUrl: row.alternate_url == null ? null : String(row.alternate_url),
    urls,
    reviewReason: row.review_reason == null ? null : String(row.review_reason),
    representativeKeyword: String(row.representative_keyword ?? ''),
    reason: String(row.reason ?? ''),
    bucket:
      row.bucket === 'recover_clicks' || row.bucket === 'review' ? row.bucket : 'hold_impressions',
    sortValue: toNumber(row.sort_value),
    sortIndex: toNumber(row.sort_index),
    earlyImpressions: toNumber(row.early_impressions),
    earlyClicks: toNumber(row.early_clicks),
    earlyPosition: toNullableNumber(row.early_position),
    lateImpressions: toNumber(row.late_impressions),
    lateClicks: toNumber(row.late_clicks),
    latePosition: toNullableNumber(row.late_position),
    earlyObserved: row.early_observed === true,
    lateObserved: row.late_observed === true,
    fingerprint: String(row.fingerprint ?? ''),
    evidence: parseEvidence(row.evidence),
  };
}

function mapReview(row: Record<string, unknown>): SeoRadarReview {
  const snapshot = (row.snapshot && typeof row.snapshot === 'object' ? row.snapshot : {}) as {
    keywords?: { normalized?: unknown; latePosition?: unknown; lateClicks?: unknown }[];
  };
  const keywords = Array.isArray(snapshot.keywords)
    ? snapshot.keywords
        .map((keyword) => ({
          normalized: String(keyword.normalized ?? ''),
          latePosition: toNullableNumber(keyword.latePosition),
          lateClicks: toNumber(keyword.lateClicks),
        }))
        .filter((keyword) => keyword.normalized)
    : [];
  return {
    pageKey: String(row.page_key ?? ''),
    fingerprint: String(row.fingerprint ?? ''),
    reviewedAt: String(row.reviewed_at ?? ''),
    keywords,
  };
}

function activityRun(
  current: SeoRadarScan | null,
  latest: SeoRadarScan | null,
  ideas: readonly SeoRadarIdeaRow[],
): SeoRadarRunRow | null {
  if (current) {
    const at = current.publishedAt ?? current.createdAt;
    return {
      id: current.id,
      trigger: 'manual',
      status: 'success',
      sites_scanned: 1,
      ideas_upserted: current.pageCount,
      gsc_terms: 0,
      suggest_terms: 0,
      error_message: null,
      meta: null,
      started_at: at,
      finished_at: current.publishedAt,
    };
  }
  if (latest && latest.status === 'insufficient') {
    return {
      id: latest.id,
      trigger: 'manual',
      status: 'error',
      sites_scanned: 0,
      ideas_upserted: 0,
      gsc_terms: 0,
      suggest_terms: 0,
      error_message: latest.blockReason,
      meta: null,
      started_at: latest.createdAt,
      finished_at: latest.createdAt,
    };
  }
  const seen = ideas.reduce((max, idea) => (idea.last_seen_at > max ? idea.last_seen_at : max), '');
  if (!seen) return null;
  return {
    id: 'ideas',
    trigger: 'manual',
    status: 'success',
    sites_scanned: 1,
    ideas_upserted: ideas.length,
    gsc_terms: 0,
    suggest_terms: 0,
    error_message: null,
    meta: null,
    started_at: seen,
    finished_at: seen,
  };
}

// ============================================================
// 站點清單（不經 content_sites，避免未配置站點消失）
// ============================================================

export function useRadarSites() {
  const [sites, setSites] = useState<SeoRadarSite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [siteResult, gscResult] = await Promise.all([
        supabase
          .from('webandsystem_list')
          .select(SITE_COLUMNS)
          .order('level', { ascending: true }),
        supabase.from('gsc_sites').select('website_profile_id'),
      ]);

      if (siteResult.error) throw siteResult.error;

      const gscLinked = new Set(
        ((gscResult.data ?? []) as { website_profile_id: string | null }[])
          .map((row) => row.website_profile_id ?? '')
          .filter(Boolean),
      );

      const rows = (siteResult.data ?? []) as Record<string, unknown>[];
      const next: SeoRadarSite[] = rows
        .filter((row) => String(row.status ?? '') !== 'archived')
        .map((row) => {
          const id = String(row.id);
          return {
            id,
            websiteName: String(row.website_name ?? id),
            domainUrl: row.domain_url == null ? null : String(row.domain_url),
            brand: row.brand == null ? null : String(row.brand),
            status: String(row.status ?? ''),
            gscConnected: gscLinked.has(id) || Boolean(row.gsc_site_url),
            gscSiteUrl: row.gsc_site_url == null || String(row.gsc_site_url).trim() === ''
              ? null
              : String(row.gsc_site_url),
          };
        });

      setSites(next);
      setError(null);
    } catch (err) {
      setError(contentErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { sites, loading, error, refresh };
}

// ============================================================
// 候選詞 + 動作
// ============================================================

export function useSeoRadar(siteId: string | null) {
  const [ideas, setIdeas] = useState<SeoRadarIdeaRow[]>([]);
  const [lastRun, setLastRun] = useState<SeoRadarRunRow | null>(null);
  const [currentScan, setCurrentScan] = useState<SeoRadarScan | null>(null);
  const [latestAttempt, setLatestAttempt] = useState<SeoRadarScan | null>(null);
  const [pages, setPages] = useState<SeoRadarPage[]>([]);
  const [reviews, setReviews] = useState<SeoRadarReview[]>([]);
  const [resources, setResources] = useState<string[]>([]);
  const [pagesUnavailable, setPagesUnavailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [working, setWorking] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [dailyStatus, setDailyStatus] = useState<RadarCronStatus | null>(null);
  const [dailyBusy, setDailyBusy] = useState(false);
  const [scanningAll, setScanningAll] = useState(false);

  // 切站時的競態防護：慢的請求回來時如果站點已換，就丟棄結果，
  // 否則會出現「選了 A 站卻顯示 B 站的詞」。
  const siteIdRef = useRef<string | null>(siteId);
  const refreshSeq = useRef(0);
  useEffect(() => {
    siteIdRef.current = siteId;
    setWarnings([]);
  }, [siteId]);

  /** 每日自動抓取的狀態（全域，與站點無關；讀不到就當未知，不影響主流程） */
  const refreshDailyStatus = useCallback(async () => {
    try {
      const result = await invokeContentFunction<RadarCronStatus>('seo-radar', {
        action: 'cron_status',
      });
      setDailyStatus(result);
    } catch {
      setDailyStatus(null);
    }
  }, []);

  useEffect(() => {
    void refreshDailyStatus();
  }, [refreshDailyStatus]);

  const refresh = useCallback(async () => {
    const requestedSite = siteId;
    const seq = refreshSeq.current + 1;
    refreshSeq.current = seq;

    if (!requestedSite) {
      setIdeas([]);
      setLastRun(null);
      setCurrentScan(null);
      setLatestAttempt(null);
      setPages([]);
      setReviews([]);
      setResources([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const ideaResult = await supabase
        .from('seo_keyword_ideas')
        .select(IDEA_COLUMNS)
        .eq('website_profile_id', requestedSite)
        .order('score', { ascending: false })
        .limit(IDEA_LIMIT);

      // 已經有更新的請求，或使用者已切站 → 丟棄這次結果
      if (seq !== refreshSeq.current || siteIdRef.current !== requestedSite) return;

      if (ideaResult.error) throw ideaResult.error;
      const nextIdeas = ((ideaResult.data ?? []) as Record<string, unknown>[]).map(mapIdea);

      let nextCurrent: SeoRadarScan | null = null;
      let nextLatest: SeoRadarScan | null = null;
      let nextPages: SeoRadarPage[] = [];
      let nextReviews: SeoRadarReview[] = [];
      let nextResources: string[] = [];
      let unavailable = false;

      const [currentResult, latestResult, reviewResult, resourceResult] = await Promise.all([
        supabase
          .from('seo_radar_scans')
          .select(SCAN_COLUMNS)
          .eq('website_profile_id', requestedSite)
          .eq('is_current', true)
          .maybeSingle(),
        supabase
          .from('seo_radar_scans')
          .select(SCAN_COLUMNS)
          .eq('website_profile_id', requestedSite)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('seo_radar_page_reviews')
          .select('page_key, fingerprint, snapshot, reviewed_at')
          .eq('website_profile_id', requestedSite),
        supabase.from('gsc_sites').select('site_url').eq('website_profile_id', requestedSite),
      ]);

      if (seq !== refreshSeq.current || siteIdRef.current !== requestedSite) return;

      if (currentResult.error || latestResult.error) {
        const scanError = currentResult.error ?? latestResult.error;
        if (isContentSchemaMissing(scanError)) unavailable = true;
        else throw scanError;
      } else {
        nextCurrent = currentResult.data
          ? mapScan(currentResult.data as Record<string, unknown>)
          : null;
        nextLatest = latestResult.data
          ? mapScan(latestResult.data as Record<string, unknown>)
          : null;
        if (nextCurrent) {
          const pageResult = await supabase
            .from('seo_radar_pages')
            .select(PAGE_COLUMNS)
            .eq('scan_id', nextCurrent.id)
            .order('sort_index', { ascending: true });
          if (seq !== refreshSeq.current || siteIdRef.current !== requestedSite) return;
          if (pageResult.error) {
            if (isContentSchemaMissing(pageResult.error)) unavailable = true;
            else throw pageResult.error;
          } else {
            nextPages = ((pageResult.data ?? []) as Record<string, unknown>[]).map(mapPage);
          }
        }
      }

      if (!reviewResult.error) {
        nextReviews = ((reviewResult.data ?? []) as Record<string, unknown>[]).map(mapReview);
      } else if (!isContentSchemaMissing(reviewResult.error)) {
        throw reviewResult.error;
      }

      if (resourceResult.error) {
        if (!isContentSchemaMissing(resourceResult.error)) throw resourceResult.error;
      } else {
        nextResources = ((resourceResult.data ?? []) as { site_url: string | null }[])
          .map((row) => (row.site_url ?? '').trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b));
      }

      setIdeas(nextIdeas);
      setCurrentScan(nextCurrent);
      setLatestAttempt(nextLatest);
      setPages(nextPages);
      setReviews(nextReviews);
      setResources(nextResources);
      setPagesUnavailable(unavailable);
      setLastRun(activityRun(nextCurrent, nextLatest, nextIdeas));
      setMissingSchema(false);
      setError(null);
    } catch (err) {
      if (seq !== refreshSeq.current || siteIdRef.current !== requestedSite) return;
      if (isContentSchemaMissing(err)) {
        setMissingSchema(true);
        setIdeas([]);
        setLastRun(null);
        setCurrentScan(null);
        setLatestAttempt(null);
        setPages([]);
        setReviews([]);
      } else {
        setError(contentErrorMessage(err));
      }
    } finally {
      if (seq === refreshSeq.current) setLoading(false);
    }
  }, [siteId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const scan = useCallback(
    async (marketOverride: RadarMarketCode | null): Promise<RadarScanResponse | null> => {
      if (!siteId) return null;
      const requestedSite = siteId;
      setScanning(true);
      setError(null);
      setWarnings([]);
      try {
        const result = await invokeContentFunction<RadarScanResponse>('seo-radar', {
          action: 'scan',
          website_profile_id: siteId,
          ...(marketOverride ? { market_override: marketOverride } : {}),
        });
        // 掃描期間使用者可能已切站，過期結果不要覆蓋新站點的畫面
        if (siteIdRef.current === requestedSite) {
          setWarnings(result.warnings ?? []);
        }
        await refresh();
        return result;
      } catch (err) {
        if (siteIdRef.current === requestedSite) {
          setError(contentErrorMessage(err));
        }
        return null;
      } finally {
        setScanning(false);
      }
    },
    [siteId, refresh],
  );

  const adopt = useCallback(
    async (ideaIds: string[], enqueue: boolean): Promise<RadarAdoptResponse | null> => {
      if (!siteId || ideaIds.length === 0) return null;
      setWorking(true);
      setError(null);
      try {
        const result = await invokeContentFunction<RadarAdoptResponse>('seo-radar', {
          action: 'adopt',
          website_profile_id: siteId,
          idea_ids: ideaIds,
          enqueue,
        });
        await refresh();
        return result;
      } catch (err) {
        setError(contentErrorMessage(err));
        return null;
      } finally {
        setWorking(false);
      }
    },
    [siteId, refresh],
  );

  const remove = useCallback(
    async (ideaIds: string[]): Promise<RadarDeleteResponse | null> => {
      if (!siteId || ideaIds.length === 0) return null;
      setWorking(true);
      setError(null);
      try {
        const result = await invokeContentFunction<RadarDeleteResponse>('seo-radar', {
          action: 'delete',
          website_profile_id: siteId,
          idea_ids: ideaIds,
        });
        await refresh();
        return result;
      } catch (err) {
        setError(contentErrorMessage(err));
        return null;
      } finally {
        setWorking(false);
      }
    },
    [siteId, refresh],
  );

  const probePages = useCallback(async (): Promise<number | null> => {
    if (!siteId) return null;
    setWorking(true);
    setError(null);
    try {
      const result = await invokeContentFunction<{ probed: number }>('seo-radar', {
        action: 'probe_pages',
        website_profile_id: siteId,
      });
      await refresh();
      return result.probed;
    } catch (err) {
      setError(contentErrorMessage(err));
      return null;
    } finally {
      setWorking(false);
    }
  }, [siteId, refresh]);

  const reviewPage = useCallback(async (pageKey: string): Promise<boolean> => {
    if (!siteId || !pageKey) return false;
    setWorking(true);
    setError(null);
    try {
      await invokeContentFunction('seo-radar', {
        action: 'review_page',
        website_profile_id: siteId,
        page_key: pageKey,
      });
      await refresh();
      return true;
    } catch (err) {
      setError(contentErrorMessage(err));
      return false;
    } finally {
      setWorking(false);
    }
  }, [siteId, refresh]);

  const setResource = useCallback(async (siteUrl: string): Promise<boolean> => {
    if (!siteId || !siteUrl) return false;
    setWorking(true);
    setError(null);
    try {
      await invokeContentFunction('seo-radar', {
        action: 'set_resource',
        website_profile_id: siteId,
        gsc_site_url: siteUrl,
      });
      await refresh();
      return true;
    } catch (err) {
      setError(contentErrorMessage(err));
      return false;
    } finally {
      setWorking(false);
    }
  }, [siteId, refresh]);

  // 全站抓取可能跨過換站。完成時用當下的 refresh，重查人正在看的站，而不是開工時那一站。
  const refreshRef = useRef(refresh);
  const refreshDailyStatusRef = useRef(refreshDailyStatus);
  useEffect(() => {
    refreshRef.current = refresh;
    refreshDailyStatusRef.current = refreshDailyStatus;
  }, [refresh, refreshDailyStatus]);

  /** 手動「全站自動抓取」：一次處理最久沒更新的若干站點。關浮層不會進到這裡，也不會中斷這次請求。 */
  const scanAll = useCallback(async (): Promise<RadarScanAllResponse | null> => {
    setScanningAll(true);
    setError(null);
    try {
      const result = await invokeContentFunction<RadarScanAllResponse>('seo-radar', {
        action: 'scan_all',
      });
      await refreshRef.current();
      await refreshDailyStatusRef.current();
      return result;
    } catch (err) {
      setError(contentErrorMessage(err));
      return null;
    } finally {
      setScanningAll(false);
    }
  }, []);

  /** 開／關每日自動抓取 */
  const setDaily = useCallback(
    async (enabled: boolean): Promise<RadarCronStatus | null> => {
      setDailyBusy(true);
      setError(null);
      try {
        const result = await invokeContentFunction<RadarCronStatus>('seo-radar', {
          action: 'set_daily',
          enabled,
        });
        setDailyStatus(result);
        return result;
      } catch (err) {
        setError(contentErrorMessage(err));
        return null;
      } finally {
        setDailyBusy(false);
      }
    },
    [],
  );

  return {
    ideas,
    lastRun,
    currentScan,
    latestAttempt,
    pages,
    reviews,
    resources,
    pagesUnavailable,
    loading,
    error,
    missingSchema,
    scanning,
    working,
    warnings,
    refresh,
    scan,
    scanAll,
    adopt,
    remove,
    probePages,
    reviewPage,
    setResource,
    dailyStatus,
    dailyBusy,
    scanningAll,
    refreshDailyStatus,
    setDaily,
  };
}
