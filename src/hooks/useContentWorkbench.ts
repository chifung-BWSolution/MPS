/**
 * 社媒自動化營運 V2 · 今日待辦單一資料源 hook
 *
 * 契約：`docs/content-social-v2-api-contract.md` §1.1、`src/lib/contentWorkbench.ts`
 *
 * 行為約定（設計書 §5.1 Zero-CLS）：
 *   - 進頁只發 1 個 `workbench_list`；`loading` 僅代表「首次載入」（畫面可顯示骨架）。
 *   - 之後的 refresh 與 20 秒靜默輪詢只更新資料，`refreshing` 不重開骨架、數字不閃跳。
 *   - 失敗時保留上一份成功資料，只更新 `error`；schema 未建立轉 `missingSchema`。
 *   - 前端不自己加總數字：頁籤數字一律用後端回傳的 `counts`。
 *   - 篩選條件（params）變更時自動把 page 重置回 1，避免停在空頁。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentSchemaMissing,
} from '@/lib/contentApi.ts';
import type {
  DeriveForArticleResult,
  WorkbenchCounts,
  WorkbenchListParams,
  WorkbenchListResponse,
  WorkbenchPackage,
  WorkbenchTab,
} from '@/lib/contentWorkbench.ts';

const SOCIAL_FUNCTION = 'content-social';
const POLL_INTERVAL_MS = 20_000;

const EMPTY_COUNTS: WorkbenchCounts = { review: 0, publish: 0, published: 0, issues: 0, overdue48h: 0 };

export const DEFAULT_WORKBENCH_PARAMS: Required<WorkbenchListParams> = {
  tab: 'review',
  site_id: 'all',
  primary_tag: 'all',
  origin: 'all',
  overdue_only: false,
  search: '',
  page: 1,
  page_size: 20,
};

export interface UseContentWorkbenchResult {
  data: WorkbenchListResponse | null;
  items: WorkbenchPackage[];
  counts: WorkbenchCounts;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  missingSchema: boolean;
  lastUpdatedAt: number | null;
  params: WorkbenchListParams;
  setParams: (patch: Partial<WorkbenchListParams>) => void;
  setTab: (tab: WorkbenchTab) => void;
  setPage: (page: number) => void;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  derive: (articleId: string, groupIds?: string[]) => Promise<DeriveForArticleResult>;
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 後端少欄位時也不讓畫面炸；其餘欄位依契約型別直接信任。 */
function normalizeWorkbenchResponse(payload: unknown): WorkbenchListResponse | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Partial<WorkbenchListResponse>;
  const counts = (root.counts ?? {}) as Partial<WorkbenchCounts>;
  return {
    items: Array.isArray(root.items) ? root.items : [],
    legacy_posts: Array.isArray(root.legacy_posts) ? root.legacy_posts : [],
    counts: {
      review: toNumber(counts.review),
      publish: toNumber(counts.publish),
      published: toNumber(counts.published),
      issues: toNumber(counts.issues),
      overdue48h: toNumber(counts.overdue48h),
    },
    total: toNumber(root.total),
    page: toNumber(root.page, 1),
    page_size: toNumber(root.page_size, DEFAULT_WORKBENCH_PARAMS.page_size),
    has_more: root.has_more === true,
    generated_at: typeof root.generated_at === 'string' ? root.generated_at : new Date().toISOString(),
    filters: root.filters,
  };
}

function buildRequestBody(params: Required<WorkbenchListParams>): Record<string, unknown> {
  return {
    action: 'workbench_list',
    tab: params.tab,
    site_id: params.site_id,
    primary_tag: params.primary_tag,
    origin: params.origin,
    overdue_only: params.overdue_only,
    search: params.search,
    page: params.page,
    page_size: params.page_size,
  };
}

function withDefaults(params: WorkbenchListParams | undefined): Required<WorkbenchListParams> {
  return {
    tab: params?.tab ?? DEFAULT_WORKBENCH_PARAMS.tab,
    site_id: params?.site_id ?? DEFAULT_WORKBENCH_PARAMS.site_id,
    primary_tag: params?.primary_tag ?? DEFAULT_WORKBENCH_PARAMS.primary_tag,
    origin: params?.origin ?? DEFAULT_WORKBENCH_PARAMS.origin,
    overdue_only: params?.overdue_only ?? DEFAULT_WORKBENCH_PARAMS.overdue_only,
    search: params?.search ?? DEFAULT_WORKBENCH_PARAMS.search,
    page: params?.page ?? DEFAULT_WORKBENCH_PARAMS.page,
    page_size: params?.page_size ?? DEFAULT_WORKBENCH_PARAMS.page_size,
  };
}

function sameParams(left: WorkbenchListParams, right: WorkbenchListParams): boolean {
  return (
    left.tab === right.tab &&
    left.site_id === right.site_id &&
    left.primary_tag === right.primary_tag &&
    left.origin === right.origin &&
    left.overdue_only === right.overdue_only &&
    left.search === right.search &&
    left.page === right.page &&
    left.page_size === right.page_size
  );
}

export function useContentWorkbench(initial?: WorkbenchListParams): UseContentWorkbenchResult {
  const [params, setParamsState] = useState<WorkbenchListParams>(() => withDefaults(initial));
  const [data, setData] = useState<WorkbenchListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const mountedRef = useRef(true);
  const paramsRef = useRef<Required<WorkbenchListParams>>(withDefaults(initial));
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    paramsRef.current = withDefaults(params);
  }, [params]);

  const load = useCallback(async (options?: { silent?: boolean }) => {
    const requestSeq = requestSeqRef.current + 1;
    requestSeqRef.current = requestSeq;
    if (!options?.silent) setRefreshing(true);
    try {
      const payload = await invokeContentFunction<unknown>(
        SOCIAL_FUNCTION,
        buildRequestBody(paramsRef.current),
      );
      if (!mountedRef.current || requestSeq !== requestSeqRef.current) return;
      setData(normalizeWorkbenchResponse(payload));
      setError(null);
      setMissingSchema(false);
      setLastUpdatedAt(Date.now());
    } catch (thrown) {
      if (!mountedRef.current || requestSeq !== requestSeqRef.current) return;
      if (isContentSchemaMissing(thrown)) {
        setMissingSchema(true);
        setError(null);
        setData(null);
      } else {
        // 輪詢失敗不該把已看到的清單清空：保留舊資料，只提示錯誤。
        setError(contentErrorMessage(thrown));
      }
    } finally {
      if (mountedRef.current && requestSeq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // 首次載入與篩選條件變更（params 換物件即重抓；setParams 已保證不變時不動）。
  useEffect(() => {
    void load();
  }, [load, params]);

  // 20 秒靜默輪詢：只更新內容，不重開骨架。
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const refresh = useCallback(
    async (options?: { silent?: boolean }) => {
      await load(options);
    },
    [load],
  );

  const setParams = useCallback((patch: Partial<WorkbenchListParams>) => {
    setParamsState((current) => {
      const merged: WorkbenchListParams = { ...current, ...patch };
      // 只要動到篩選條件（非單純翻頁），一律回到第 1 頁。
      if (patch.page == null) merged.page = 1;
      return sameParams(current, merged) ? current : merged;
    });
  }, []);

  const setTab = useCallback((tab: WorkbenchTab) => {
    setParamsState((current) => {
      const merged: WorkbenchListParams = { ...current, tab, page: 1 };
      return sameParams(current, merged) ? current : merged;
    });
  }, []);

  const setPage = useCallback((page: number) => {
    const next = Number.isFinite(page) ? Math.max(1, Math.trunc(page)) : 1;
    setParamsState((current) => {
      if (current.page === next) return current;
      return { ...current, page: next };
    });
  }, []);

  const derive = useCallback(
    async (articleId: string, groupIds?: string[]): Promise<DeriveForArticleResult> => {
      const id = (articleId || '').trim();
      if (!id) throw new Error('缺少主文 id，無法生成社媒分組');
      const payload = await invokeContentFunction<unknown>(SOCIAL_FUNCTION, {
        action: 'derive_for_article',
        article_id: id,
        ...(groupIds && groupIds.length > 0 ? { group_ids: groupIds } : {}),
      });
      const record = payload && typeof payload === 'object'
        ? (payload as Partial<DeriveForArticleResult>)
        : {};
      const result: DeriveForArticleResult = {
        article_id: typeof record.article_id === 'string' ? record.article_id : id,
        derived: Array.isArray(record.derived) ? record.derived : [],
        skipped: Array.isArray(record.skipped) ? record.skipped : [],
        warnings: Array.isArray(record.warnings) ? record.warnings : [],
      };
      await load({ silent: true });
      return result;
    },
    [load],
  );

  const items = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => data?.counts ?? EMPTY_COUNTS, [data]);

  return {
    data,
    items,
    counts,
    loading,
    refreshing,
    error,
    missingSchema,
    lastUpdatedAt,
    params,
    setParams,
    setTab,
    setPage,
    refresh,
    derive,
  };
}
