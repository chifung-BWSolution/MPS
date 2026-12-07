/**
 * 社媒自動化營運 · 工作區資料 hook（M4 共用）
 *
 * 給 radar／queue／studio／calendar／library 等頁面共用：
 *   - 一份 `content-social:list` 快照（每 30 秒輪詢）
 *   - 所有 mutation（匯入、改稿、改文案、排期、產包、審核、標記已發）
 *   - 營運健康摘要（`content-sources:health`）
 *
 * 資料形狀沿用 useSocialDesk 的 SocialDeskData，避免兩套型別漂移；
 * 錯誤一律轉成中文訊息，42P01 由 `missingSchema` 讓頁面降級。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentSchemaMissing,
} from '@/lib/contentApi.ts';
import { fetchSocialReschedulePackage } from '@/lib/contentSocialApi.ts';
import {
  normalizeSocialDeskData,
  type SocialDeskData,
  type SocialDeskEvent,
  type SocialDeskPost,
  type SocialDeskTarget,
} from './useSocialDesk.ts';
import type {
  ContentRegenerateResult,
} from '@/lib/contentTypes.ts';
import type { ReschedulePackageInput, ReschedulePackageResult } from '@/lib/contentWorkbench.ts';

/**
 * V2：以主文為單位的日曆／卡片需要的欄位。
 * `list` 回傳的 SocialPostView 已含 article_id，但 useSocialDesk 正規化時丟掉，
 * 這裡從原始 payload 補回，再用 content_articles 補主文排期與網址。
 */
export interface WorkspacePostArticleInfo {
  article_id: string | null;
  article_title: string | null;
  article_status: string | null;
  article_scheduled_at: string | null;
  article_live_url: string | null;
  /** 主文站點的主站固定標籤（日曆左側色條與徽章用） */
  article_site_tag: string | null;
}

export type SocialWorkspacePost = SocialDeskPost & WorkspacePostArticleInfo;

/** V2：熱點自動分類標籤（content_hot_events.matched_tags） */
export type SocialWorkspaceEvent = SocialDeskEvent & { matched_tags: string[] };

export type SocialWorkspaceData = Omit<SocialDeskData, 'posts' | 'events'> & {
  posts: SocialWorkspacePost[];
  events: SocialWorkspaceEvent[];
};

export interface SocialAlertItem {
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  count: number;
}

export interface SocialHealth {
  generatedAt: string;
  alerts: SocialAlertItem[];
}

export interface SocialEventImportRow {
  title: string;
  url?: string | null;
  summary?: string | null;
}

export interface SocialImportResult {
  inserted: number;
  skipped: number;
  errors: { line: number; title: string; reason: string }[];
}

export interface SocialPackageResult {
  filename: string;
  package_path: string;
  signed_url: string;
}

export interface UseSocialWorkspaceResult {
  data: SocialWorkspaceData | null;
  loading: boolean;
  error: string | null;
  missingSchema: boolean;
  lastUpdatedAt: number | null;
  acting: string | null;
  mediaActing: ReadonlySet<string>;
  health: SocialHealth | null;
  healthError: string | null;
  refresh: () => Promise<void>;
  refreshHealth: () => Promise<void>;
  createEvent: (input: {
    title: string;
    url?: string;
    summary?: string;
    siteId?: string;
  }) => Promise<{ eventId: string | null; postId: string | null }>;
  importEvents: (rows: readonly SocialEventImportRow[]) => Promise<SocialImportResult>;
  generateNow: (
    eventId: string,
    siteId?: string,
    siteIds?: readonly string[],
  ) => Promise<{ created: number; duplicate: boolean; postId: string | null }>;
  review: (
    postId: string,
    decision: 'approve' | 'reject',
    options?: { scheduledAt?: string; reason?: string },
  ) => Promise<void>;
  markPublished: (postId: string, targetId?: string, url?: string) => Promise<void>;
  updatePost: (
    postId: string,
    patch: { title?: string; body_md?: string },
  ) => Promise<void>;
  updateTarget: (targetId: string, copyText: string) => Promise<void>;
  schedulePost: (postId: string, scheduledAt: string | null) => Promise<void>;
  /** V2：主文改期並同步平移所屬未發佈分組（回傳同步了哪些分流包） */
  reschedulePackage: (input: ReschedulePackageInput) => Promise<ReschedulePackageResult>;
  buildPackage: (postId: string) => Promise<SocialPackageResult>;
  generateMedia: (postId: string, input: { slotId?: string; failedOnly?: boolean; prompt?: string }) => Promise<void>;
  /** 審核工作室「內容重新生成」：重寫長文＋所有平台導流；成功後自動 refresh */
  regenerateContent: (postId: string, direction?: string) => Promise<ContentRegenerateResult>;
}

const POLL_MS = 30_000;

/** 從原始 list payload 補回 article_id，再查主文排期與站點主標籤（失敗一律降級為 null）。 */
async function enrichPostsWithArticles(
  payload: unknown,
  base: SocialDeskData,
): Promise<SocialWorkspaceData> {
  const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const rawPosts = Array.isArray(root.posts) ? root.posts : [];
  const articleIdByPostId = new Map<string, string>();
  for (const entry of rawPosts) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const postId = typeof row.id === 'string' ? row.id : '';
    const articleId = typeof row.article_id === 'string' ? row.article_id : '';
    if (postId && articleId) articleIdByPostId.set(postId, articleId);
  }

  const articleIds = [...new Set(articleIdByPostId.values())];
  const articleMap = new Map<
    string,
    {
      title: string | null;
      status: string | null;
      scheduled_publish_at: string | null;
      live_url: string | null;
      site_id: string | null;
    }
  >();
  const siteTagMap = new Map<string, string>();

  if (articleIds.length > 0) {
    try {
      const siteIds = new Set<string>();
      for (let offset = 0; offset < articleIds.length; offset += 80) {
        const batch = articleIds.slice(offset, offset + 80);
        const { data } = await supabase
          .from('content_articles')
          .select('id, title, status, scheduled_publish_at, live_url, site_id')
          .in('id', batch);
        for (const row of (data ?? []) as Array<Record<string, unknown>>) {
          const id = typeof row.id === 'string' ? row.id : '';
          if (!id) continue;
          articleMap.set(id, {
            title: typeof row.title === 'string' ? row.title : null,
            status: typeof row.status === 'string' ? row.status : null,
            scheduled_publish_at:
              typeof row.scheduled_publish_at === 'string' ? row.scheduled_publish_at : null,
            live_url: typeof row.live_url === 'string' ? row.live_url : null,
            site_id: typeof row.site_id === 'string' ? row.site_id : null,
          });
          if (typeof row.site_id === 'string' && row.site_id) siteIds.add(row.site_id);
        }
      }
      const siteIdList = [...siteIds];
      for (let offset = 0; offset < siteIdList.length; offset += 80) {
        const batch = siteIdList.slice(offset, offset + 80);
        const { data: sites } = await supabase
          .from('content_sites')
          .select('website_profile_id, primary_tag')
          .in('website_profile_id', batch);
        for (const row of (sites ?? []) as Array<Record<string, unknown>>) {
          const id = typeof row.website_profile_id === 'string' ? row.website_profile_id : '';
          const tag = typeof row.primary_tag === 'string' ? row.primary_tag.trim() : '';
          if (id && tag) siteTagMap.set(id, tag);
        }
      }
    } catch {
      // 主文補充資料失敗時，日曆退回以分流包本身排期顯示，不影響主列表。
    }
  }

  const posts: SocialWorkspacePost[] = base.posts.map((post) => {
    const articleId = articleIdByPostId.get(post.id) ?? null;
    const article = articleId ? articleMap.get(articleId) ?? null : null;
    const siteTag = article?.site_id ? siteTagMap.get(article.site_id) ?? null : null;
    return {
      ...post,
      article_id: articleId,
      article_title: article?.title ?? null,
      article_status: article?.status ?? null,
      article_scheduled_at: article?.scheduled_publish_at ?? null,
      article_live_url: article?.live_url ?? null,
      article_site_tag: siteTag,
    };
  });

  const rawEvents = Array.isArray(root.events) ? root.events : [];
  const tagsByEventId = new Map<string, string[]>();
  for (const entry of rawEvents) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const eventId = typeof row.id === 'string' ? row.id : '';
    if (!eventId) continue;
    const tags = Array.isArray(row.matched_tags)
      ? row.matched_tags
          .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
          .map((tag) => tag.trim())
      : [];
    if (tags.length > 0) tagsByEventId.set(eventId, tags);
  }
  // 目前 list 回應未必帶 matched_tags；直接補查熱點表，失敗就顯示「待分類」。
  const missingEventIds = base.events.map((event) => event.id).filter((id) => !tagsByEventId.has(id));
  if (missingEventIds.length > 0) {
    try {
      for (let offset = 0; offset < missingEventIds.length; offset += 80) {
        const batch = missingEventIds.slice(offset, offset + 80);
        const { data } = await supabase
          .from('content_hot_events')
          .select('id, matched_tags')
          .in('id', batch);
        for (const row of (data ?? []) as Array<Record<string, unknown>>) {
          const eventId = typeof row.id === 'string' ? row.id : '';
          if (!eventId) continue;
          const tags = Array.isArray(row.matched_tags)
            ? row.matched_tags
                .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
                .map((tag) => tag.trim())
            : [];
          tagsByEventId.set(eventId, tags);
        }
      }
    } catch {
      // 補查失敗不影響熱點列表，卡片顯示「待分類」即可。
    }
  }
  const events: SocialWorkspaceEvent[] = base.events.map((event) => ({
    ...event,
    matched_tags: tagsByEventId.get(event.id) ?? [],
  }));

  return { ...base, posts, events };
}

export function useSocialWorkspace(): UseSocialWorkspaceResult {
  const [data, setData] = useState<SocialWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [acting, setActing] = useState<string | null>(null);
  const [mediaActing, setMediaActing] = useState<ReadonlySet<string>>(new Set());
  const [health, setHealth] = useState<SocialHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const payload = await invokeContentFunction<unknown>('content-social', {
        action: 'list',
        post_limit: 300,
        event_limit: 200,
      });
      setData(await enrichPostsWithArticles(payload, normalizeSocialDeskData(payload)));
      setError(null);
      setMissingSchema(false);
      setLastUpdatedAt(Date.now());
    } catch (thrown) {
      if (isContentSchemaMissing(thrown)) {
        setMissingSchema(true);
        setError(null);
      } else {
        // 保留上一次成功的資料，只顯示錯誤（輪詢失敗不該讓整頁變空）
        setError(contentErrorMessage(thrown));
      }
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    inFlight.current = false;
    await load();
  }, [load]);

  const refreshHealth = useCallback(async () => {
    try {
      const payload = await invokeContentFunction<SocialHealth>('content-sources', {
        action: 'health',
      });
      setHealth(payload);
      setHealthError(null);
    } catch (thrown) {
      setHealthError(contentErrorMessage(thrown));
    }
  }, []);

  useEffect(() => {
    void load();
    void refreshHealth();
  }, [load, refreshHealth]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const run = useCallback(
    async <T,>(key: string, task: () => Promise<T>): Promise<T> => {
      setActing(key);
      try {
        return await task();
      } finally {
        setActing(null);
      }
    },
    [],
  );

  const createEvent = useCallback(
    async (input: { title: string; url?: string; summary?: string; siteId?: string }) => {
      const siteId = (input.siteId || '').trim();
      return run('create_event', async () => {
        const payload = await invokeContentFunction<unknown>('content-social', {
          action: 'create_event',
          title: input.title,
          ...(input.url ? { url: input.url } : {}),
          ...(input.summary ? { summary: input.summary } : {}),
          ...(siteId ? { site_id: siteId } : {}),
        });
        await refresh();
        const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
        const event =
          record.event && typeof record.event === 'object'
            ? (record.event as Record<string, unknown>)
            : null;
        const posts = Array.isArray(record.posts) ? record.posts : [];
        const firstPost =
          posts[0] && typeof posts[0] === 'object' ? (posts[0] as Record<string, unknown>) : null;
        return {
          eventId: typeof event?.id === 'string' ? event.id : null,
          postId: typeof firstPost?.id === 'string' ? firstPost.id : null,
        };
      });
    },
    [refresh, run],
  );

  const importEvents = useCallback(
    async (rows: readonly SocialEventImportRow[]) =>
      run('import_events', async () => {
        const result = await invokeContentFunction<SocialImportResult>('content-social', {
          action: 'import_events',
          events: rows,
        });
        await refresh();
        return result;
      }),
    [refresh, run],
  );

  const generateNow = useCallback(
    async (eventId: string, siteId?: string, siteIds?: readonly string[]) =>
      run(`generate_now:${eventId}`, async () => {
        const targetSiteId = (siteId || '').trim();
        const targetSiteIds = [...new Set((siteIds ?? []).map((id) => id.trim()).filter(Boolean))];
        const result = await invokeContentFunction<{
          posts?: unknown[];
          articles?: unknown[];
          duplicate_of?: string;
        }>('content-social', {
          action: 'generate_now',
          event_id: eventId,
          ...(targetSiteIds.length > 0
            ? { site_ids: targetSiteIds }
            : targetSiteId
              ? { site_id: targetSiteId }
              : {}),
        });
        await refresh();
        const posts = Array.isArray(result?.posts) ? result.posts : [];
        const first = posts[0] && typeof posts[0] === 'object' ? (posts[0] as Record<string, unknown>) : null;
        return {
          created: posts.length,
          duplicate: Boolean(result?.duplicate_of),
          // 讓「內容熱點」產稿後可以直接跳進審核室
          postId: typeof first?.id === 'string' ? first.id : null,
        };
      }),
    [refresh, run],
  );

  const review = useCallback(
    async (
      postId: string,
      decision: 'approve' | 'reject',
      options?: { scheduledAt?: string; reason?: string },
    ) =>
      run(`review:${postId}`, async () => {
        await invokeContentFunction('content-social', {
          action: 'review',
          post_id: postId,
          decision,
          ...(options?.scheduledAt ? { scheduled_at: options.scheduledAt } : {}),
          ...(options?.reason ? { reason: options.reason } : {}),
        });
        await refresh();
      }),
    [refresh, run],
  );

  const markPublished = useCallback(
    async (postId: string, targetId?: string, url?: string) =>
      run(`mark:${postId}:${targetId ?? 'all'}`, async () => {
        await invokeContentFunction('content-social', {
          action: 'mark',
          post_id: postId,
          ...(targetId ? { target_id: targetId } : {}),
          ...(url ? { url } : {}),
        });
        await refresh();
      }),
    [refresh, run],
  );

  const updatePost = useCallback(
    async (postId: string, patch: { title?: string; body_md?: string }) =>
      run(`update_post:${postId}`, async () => {
        await invokeContentFunction('content-social', {
          action: 'update_post',
          post_id: postId,
          patch,
        });
        await refresh();
      }),
    [refresh, run],
  );

  const updateTarget = useCallback(
    async (targetId: string, copyText: string) =>
      run(`update_target:${targetId}`, async () => {
        await invokeContentFunction('content-social', {
          action: 'update_target',
          target_id: targetId,
          copy_text: copyText,
        });
        await refresh();
      }),
    [refresh, run],
  );

  const schedulePost = useCallback(
    async (postId: string, scheduledAt: string | null) =>
      run(`schedule:${postId}`, async () => {
        await invokeContentFunction('content-social', {
          action: 'schedule_post',
          post_id: postId,
          scheduled_at: scheduledAt,
        });
        await refresh();
      }),
    [refresh, run],
  );

  const reschedulePackage = useCallback(
    async (input: ReschedulePackageInput) =>
      run(`reschedule:${input.article_id ?? input.post_id ?? ''}`, async () => {
        const result = await fetchSocialReschedulePackage(input);
        await refresh();
        return result;
      }),
    [refresh, run],
  );

  const generateMedia = useCallback(
    async (postId: string, input: { slotId?: string; failedOnly?: boolean; prompt?: string }) => {
      const key = `media:${input.slotId ?? 'failed'}:${postId}`;
      setMediaActing((current) => new Set(current).add(key));
      try {
        await invokeContentFunction('content-social', {
          action: 'generate_media',
          post_id: postId,
          slot_id: input.slotId,
          failed_only: input.failedOnly === true,
          prompt: input.prompt,
        });
        await refresh();
      } finally {
        setMediaActing((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    },
    [refresh],
  );

  const buildPackage = useCallback(
    async (postId: string) =>
      run(`package:${postId}`, async () => {
        const result = await invokeContentFunction<SocialPackageResult>('content-social', {
          action: 'social_package',
          post_id: postId,
        });
        return result;
      }),
    [run],
  );

  const regenerateContent = useCallback(
    async (postId: string, direction?: string) =>
      run(`regenerate:${postId}`, async () => {
        const result = await invokeContentFunction<ContentRegenerateResult>('content-social', {
          action: 'regenerate_content',
          post_id: postId,
          ...(direction ? { direction } : {}),
        });
        await refresh();
        return result;
      }),
    [refresh, run],
  );

  return {
    data,
    loading,
    error,
    missingSchema,
    lastUpdatedAt,
    acting,
    mediaActing,
    health,
    healthError,
    refresh,
    refreshHealth,
    createEvent,
    importEvents,
    generateNow,
    review,
    markPublished,
    updatePost,
    updateTarget,
    schedulePost,
    reschedulePackage,
    buildPackage,
    generateMedia,
    regenerateContent,
  };
}

/** 由 workspace 快照找出單一 post（studio 頁用） */
export function findSocialPost(
  data: SocialDeskData | null,
  postId: string | null,
): SocialDeskPost | null {
  if (!data || !postId) return null;
  return data.posts.find((post) => post.id === postId) ?? null;
}

/** 依平台分組 targets（同平台多帳號共用文案） */
export function groupTargetsByPlatform(
  targets: readonly SocialDeskTarget[],
): { platform: string; targets: SocialDeskTarget[]; copyText: string }[] {
  const map = new Map<string, SocialDeskTarget[]>();
  for (const target of targets) {
    const key = target.platform || 'other';
    const list = map.get(key) ?? [];
    list.push(target);
    map.set(key, list);
  }
  return [...map.entries()]
    .map(([platform, list]) => ({
      platform,
      targets: list,
      copyText: list[0]?.copy_text ?? '',
    }))
    .sort((left, right) => left.platform.localeCompare(right.platform));
}
