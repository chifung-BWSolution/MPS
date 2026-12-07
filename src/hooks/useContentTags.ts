/**
 * 社媒自動化營運 V2 · 內容標籤字典 hook
 *
 * 資料來源：`content-sites:list_tags`（契約 §5）→ `{ tags: ContentTag[] }`
 * 失敗或空字典時退回 `contentTags.ts` 的 FALLBACK 常數，讓 UI 仍可渲染；
 * 此時 `error` 只作提示，不阻斷畫面。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  contentErrorMessage,
  invokeContentFunction,
  isContentSchemaMissing,
} from '@/lib/contentApi.ts';
import {
  FALLBACK_GROUP_ANGLE_TAGS,
  FALLBACK_PRIMARY_TAGS,
  TAG_COLOR_CLASS,
  type ContentTag,
  type ContentTagColorToken,
  type ContentTagKind,
} from '@/lib/contentTags.ts';

const SITES_FUNCTION = 'content-sites';

export interface CreateContentTagInput {
  label: string;
  kind: ContentTagKind;
  color_token?: ContentTagColorToken;
  prompt_hint?: string | null;
}

export interface UseContentTagsResult {
  tags: ContentTag[];
  primaryTags: ContentTag[];
  groupAngleTags: ContentTag[];
  primaryTagLabels: string[];
  groupAngleLabels: string[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  createTag: (input: CreateContentTagInput) => Promise<ContentTag>;
}

const COLOR_CYCLE: readonly ContentTagColorToken[] = [
  'teal',
  'indigo',
  'amber',
  'rose',
  'emerald',
  'slate',
];

const FALLBACK_ID_PREFIX = 'fallback-tag-';

function slugify(label: string): string {
  return label
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

function fallbackTags(): ContentTag[] {
  const created_at = new Date(0).toISOString();
  const build = (label: string, kind: ContentTagKind, index: number): ContentTag => ({
    id: `${FALLBACK_ID_PREFIX}${kind}-${index}`,
    slug: slugify(label) || `${kind}-${index}`,
    label,
    kind,
    color_token: COLOR_CYCLE[index % COLOR_CYCLE.length],
    prompt_hint: null,
    archived: false,
    created_at,
  });
  return [
    ...FALLBACK_PRIMARY_TAGS.map((label, index) => build(label, 'site_primary', index)),
    ...FALLBACK_GROUP_ANGLE_TAGS.map((label, index) =>
      build(label, 'group_angle', FALLBACK_PRIMARY_TAGS.length + index),
    ),
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (value == null) return fallback;
  return String(value) || fallback;
}

function normalizeTag(raw: unknown): ContentTag | null {
  if (!isRecord(raw)) return null;
  const label = asString(raw.label).trim();
  if (!label) return null;
  const kind: ContentTagKind = raw.kind === 'group_angle' ? 'group_angle' : 'site_primary';
  const colorSource = asString(raw.color_token) as ContentTagColorToken;
  const color_token: ContentTagColorToken = TAG_COLOR_CLASS[colorSource]
    ? colorSource
    : COLOR_CYCLE[label.length % COLOR_CYCLE.length];
  return {
    id: asString(raw.id, `${FALLBACK_ID_PREFIX}${kind}-${slugify(label)}`),
    slug: asString(raw.slug, slugify(label)),
    label,
    kind,
    color_token,
    prompt_hint: typeof raw.prompt_hint === 'string' ? raw.prompt_hint : null,
    archived: raw.archived === true,
    created_at: asString(raw.created_at, new Date(0).toISOString()),
  };
}

function extractTagList(payload: unknown): ContentTag[] {
  const rawList = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.tags)
      ? payload.tags
      : [];
  return rawList
    .map(normalizeTag)
    .filter((tag): tag is ContentTag => Boolean(tag))
    .filter((tag) => !tag.archived);
}

export function useContentTags(): UseContentTagsResult {
  const [tags, setTags] = useState<ContentTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await invokeContentFunction<unknown>(SITES_FUNCTION, {
        action: 'list_tags',
      });
      const list = extractTagList(payload);
      if (list.length > 0) {
        setTags(list);
        setError(null);
        return;
      }
      // 空字典（或後端尚未部署）也讓 UI 有東西可選，但不冒充真實資料。
      setTags(fallbackTags());
      setError(null);
    } catch (thrown) {
      setTags(fallbackTags());
      setError(
        isContentSchemaMissing(thrown)
          ? '內容標籤功能尚未啟用，先顯示預設標籤。'
          : contentErrorMessage(thrown) || '讀取標籤失敗，先顯示預設標籤。',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    await load();
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  const createTag = useCallback(
    async (input: CreateContentTagInput): Promise<ContentTag> => {
      const label = input.label.trim();
      if (!label) throw new Error('請輸入標籤名稱');
      const payload = await invokeContentFunction<unknown>(SITES_FUNCTION, {
        action: 'create_tag',
        label,
        kind: input.kind,
        ...(input.color_token ? { color_token: input.color_token } : {}),
        ...(input.prompt_hint !== undefined ? { prompt_hint: input.prompt_hint } : {}),
      });
      const created = isRecord(payload)
        ? normalizeTag(payload.tag)
        : normalizeTag(payload);
      await load();
      if (created) return created;
      // 後端成功但沒回完整資料列：用本地組出的形狀讓呼叫端可立即選取。
      const local = normalizeTag({ label, kind: input.kind, color_token: input.color_token });
      if (local) return local;
      throw new Error('標籤已建立，但回傳資料不完整，請重新整理');
    },
    [load],
  );

  const primaryTags = useMemo(() => tags.filter((tag) => tag.kind === 'site_primary'), [tags]);
  const groupAngleTags = useMemo(() => tags.filter((tag) => tag.kind === 'group_angle'), [tags]);
  const primaryTagLabels = useMemo(
    () => primaryTags.map((tag) => tag.label),
    [primaryTags],
  );
  const groupAngleLabels = useMemo(
    () => groupAngleTags.map((tag) => tag.label),
    [groupAngleTags],
  );

  return {
    tags,
    primaryTags,
    groupAngleTags,
    primaryTagLabels,
    groupAngleLabels,
    loading,
    error,
    refresh,
    createTag,
  };
}
