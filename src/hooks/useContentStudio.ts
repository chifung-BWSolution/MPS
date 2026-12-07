/**
 * 社媒自動化營運 V2 · 統一內容審核工作室資料 hook
 *
 * 資料來源：`content-social:studio_detail`（契約 §1.2）；寫入沿用 `content-social`
 * 的新 action 與 `content-publish:save_draft`（樂觀鎖 expected_version）。
 *
 * 契約（其他頁面直接 import，勿改簽名）：
 *   useContentStudio(articleId, { postId })
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  contentErrorMessage,
  ContentApiError,
  invokeContentFunction,
  isContentSchemaMissing,
} from '@/lib/contentApi.ts';
import type {
  DeriveForArticleInput,
  DeriveForArticleResult,
  ReschedulePackageInput,
  ReschedulePackageResult,
  ReviewPackageInput,
  ReviewPackageResult,
  StudioDetail,
} from '@/lib/contentWorkbench.ts';

const SOCIAL_FUNCTION = 'content-social';
const PUBLISH_FUNCTION = 'content-publish';

export interface UseContentStudioResult {
  detail: StudioDetail | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  missingSchema: boolean;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  saveDraft: (patch: Record<string, unknown>, expectedVersion: number) => Promise<void>;
  reviewPackage: (input: ReviewPackageInput) => Promise<ReviewPackageResult>;
  reschedulePackage: (input: ReschedulePackageInput) => Promise<ReschedulePackageResult>;
  derive: (input: DeriveForArticleInput) => Promise<DeriveForArticleResult>;
  updateTargetCopy: (targetId: string, copyText: string) => Promise<void>;
  updatePost: (postId: string, patch: { title?: string; body_md?: string }) => Promise<void>;
  generateMedia: (input: {
    slot_id?: string;
    queue_missing?: boolean;
    failed_only?: boolean;
    prompt?: string;
  }) => Promise<void>;
  regenerateDistribution: (postId: string, direction?: string) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeStudioDetail(payload: unknown): StudioDetail | null {
  if (!isRecord(payload)) return null;
  const root = payload as Partial<StudioDetail>;
  if (!root.article || !isRecord(root.article)) return null;
  return {
    article: root.article,
    site: (root.site ?? {
      id: '',
      name: '',
      primary_tag: '',
      primary_tag_color: 'teal',
      publish_mode: 'manual',
      adapter: 'manual',
      channel_mode: 'manual',
      channel_label: '手動發佈',
      manual_publish_url: null,
      default_promotion_url: null,
    }) as StudioDetail['site'],
    event: root.event ?? null,
    keyword: root.keyword ?? null,
    media_manifest: (root.media_manifest ?? { slots: [] }) as StudioDetail['media_manifest'],
    cover_url: typeof root.cover_url === 'string' ? root.cover_url : null,
    distributions: Array.isArray(root.distributions) ? root.distributions : [],
    revisions: Array.isArray(root.revisions) ? root.revisions : [],
    publish_logs: Array.isArray(root.publish_logs) ? root.publish_logs : [],
    can: {
      write: root.can?.write === true,
      approve: root.can?.approve === true,
    },
    generated_at:
      typeof root.generated_at === 'string' ? root.generated_at : new Date().toISOString(),
  };
}

export function useContentStudio(
  articleId: string | null,
  options?: { postId?: string | null },
): UseContentStudioResult {
  const normalizedArticleId = (articleId ?? '').trim();
  const normalizedPostId = (options?.postId ?? '').trim();
  const hasTarget = Boolean(normalizedArticleId || normalizedPostId);

  const [detail, setDetail] = useState<StudioDetail | null>(null);
  const [loading, setLoading] = useState(hasTarget);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);

  const detailRef = useRef<StudioDetail | null>(null);
  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    detailRef.current = detail;
  }, [detail]);

  const load = useCallback(
    async (loadOptions?: { silent?: boolean }) => {
      if (!normalizedArticleId && !normalizedPostId) {
        setDetail(null);
        setLoading(false);
        setRefreshing(false);
        setError(null);
        return;
      }
      const requestSeq = requestSeqRef.current + 1;
      requestSeqRef.current = requestSeq;
      if (!loadOptions?.silent) setRefreshing(true);
      try {
        const payload = await invokeContentFunction<unknown>(SOCIAL_FUNCTION, {
          action: 'studio_detail',
          ...(normalizedArticleId ? { article_id: normalizedArticleId } : {}),
          ...(!normalizedArticleId && normalizedPostId ? { post_id: normalizedPostId } : {}),
        });
        if (!mountedRef.current || requestSeq !== requestSeqRef.current) return;
        const normalized = normalizeStudioDetail(payload);
        if (!normalized) {
          setError('找不到這篇內容，可能已被刪除或移動。');
          setDetail(null);
        } else {
          setDetail(normalized);
          setError(null);
        }
        setMissingSchema(false);
      } catch (thrown) {
        if (!mountedRef.current || requestSeq !== requestSeqRef.current) return;
        if (isContentSchemaMissing(thrown)) {
          setMissingSchema(true);
          setError(null);
          setDetail(null);
        } else {
          // 重新整理失敗時保留畫面上既有的內容，只提示錯誤。
          setError(contentErrorMessage(thrown));
        }
      } finally {
        if (mountedRef.current && requestSeq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [normalizedArticleId, normalizedPostId],
  );

  useEffect(() => {
    setDetail(null);
    detailRef.current = null;
    setLoading(Boolean(normalizedArticleId || normalizedPostId));
    void load();
  }, [load, normalizedArticleId, normalizedPostId]);

  const refresh = useCallback(
    async (refreshOptions?: { silent?: boolean }) => {
      await load(refreshOptions);
    },
    [load],
  );

  const requireArticleId = useCallback((): string => {
    const current = detailRef.current;
    const id = normalizedArticleId || current?.article?.id || '';
    if (!id) {
      throw new ContentApiError('article_not_loaded', '內容尚未載入完成，請重新整理後再試。');
    }
    return id;
  }, [normalizedArticleId]);

  /** 統一 mutation 包裝：schema 缺失記到 missingSchema，錯誤往外拋給頁面 toast。 */
  const run = useCallback(
    async <T,>(functionName: string, body: Record<string, unknown>): Promise<T> => {
      try {
        const payload = await invokeContentFunction<T>(functionName, body);
        await load({ silent: true });
        return payload;
      } catch (thrown) {
        if (isContentSchemaMissing(thrown)) {
          setMissingSchema(true);
          setError(null);
        }
        throw thrown;
      }
    },
    [load],
  );

  const saveDraft = useCallback(
    async (patch: Record<string, unknown>, expectedVersion: number) => {
      const id = requireArticleId();
      await invokeContentFunction(PUBLISH_FUNCTION, {
        action: 'save_draft',
        article_id: id,
        patch,
        expected_version: expectedVersion,
      });
      await load({ silent: true });
    },
    [load, requireArticleId],
  );

  const reviewPackage = useCallback(
    async (input: ReviewPackageInput) =>
      run<ReviewPackageResult>(SOCIAL_FUNCTION, {
        action: 'review_package',
        ...input,
      }),
    [run],
  );

  const reschedulePackage = useCallback(
    async (input: ReschedulePackageInput) =>
      run<ReschedulePackageResult>(SOCIAL_FUNCTION, {
        action: 'reschedule_package',
        ...input,
      }),
    [run],
  );

  const derive = useCallback(
    async (input: DeriveForArticleInput) =>
      run<DeriveForArticleResult>(SOCIAL_FUNCTION, {
        action: 'derive_for_article',
        ...input,
      }),
    [run],
  );

  const updateTargetCopy = useCallback(
    async (targetId: string, copyText: string) => {
      const id = (targetId || '').trim();
      if (!id) throw new Error('缺少平台目標 id');
      await run<unknown>(SOCIAL_FUNCTION, {
        action: 'update_target',
        target_id: id,
        copy_text: copyText,
      });
    },
    [run],
  );

  const updatePost = useCallback(
    async (postId: string, patch: { title?: string; body_md?: string }) => {
      const id = (postId || '').trim();
      if (!id) throw new Error('缺少分流包 id');
      await run<unknown>(SOCIAL_FUNCTION, {
        action: 'update_post',
        post_id: id,
        patch,
      });
    },
    [run],
  );

  const generateMedia = useCallback(
    async (input: {
      slot_id?: string;
      queue_missing?: boolean;
      failed_only?: boolean;
      prompt?: string;
    }) => {
      const id = requireArticleId();
      await run<unknown>(SOCIAL_FUNCTION, {
        action: 'generate_media',
        article_id: id,
        ...input,
      });
    },
    [requireArticleId, run],
  );

  const regenerateDistribution = useCallback(
    async (postId: string, direction?: string) => {
      const id = (postId || '').trim();
      if (!id) throw new Error('缺少分流包 id');
      await run<unknown>(SOCIAL_FUNCTION, {
        action: 'regenerate_content',
        post_id: id,
        ...(direction ? { direction } : {}),
      });
    },
    [run],
  );

  return {
    detail,
    loading,
    refreshing,
    error,
    missingSchema,
    refresh,
    saveDraft,
    reviewPackage,
    reschedulePackage,
    derive,
    updateTargetCopy,
    updatePost,
    generateMedia,
    regenerateDistribution,
  };
}
