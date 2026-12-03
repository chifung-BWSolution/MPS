/**
 * 社媒自動產出 × 網站領域（美妝／時尚）
 *
 * 前後端與 Edge Function 共用。不得引入瀏覽器、Node 或 Deno 專用 API。
 * 領域只有這兩項；模型回傳其他標籤一律丟掉。
 */

export const CONTENT_DOMAINS = [
  { id: 'beauty', label: '美妝' },
  { id: 'fashion', label: '時尚' },
] as const;

export type ContentDomainId = (typeof CONTENT_DOMAINS)[number]['id'];

const DOMAIN_IDS: readonly ContentDomainId[] = CONTENT_DOMAINS.map((item) => item.id);

const DOMAIN_HINTS: Record<ContentDomainId, readonly string[]> = {
  beauty: ['美妝', '化妝', '彩妝', '護膚', '保養', '唇膏', '粉底', '眼影', '卸妝', 'beauty', 'makeup', 'skincare', 'cosmetic'],
  fashion: ['時尚', '穿搭', '時裝', '服裝', '衣著', '造型', 'fashion', 'outfit'],
};

export function isContentDomainId(value: unknown): value is ContentDomainId {
  return typeof value === 'string' && (DOMAIN_IDS as readonly string[]).includes(value);
}

export function contentDomainLabel(id: string | null | undefined): string {
  return CONTENT_DOMAINS.find((item) => item.id === id)?.label ?? '';
}

/** 只留合法 id，去重，並固定成「美妝 → 時尚」順序。 */
export function normalizeContentDomains(value: unknown): ContentDomainId[] {
  const raw = Array.isArray(value) ? value : [];
  const found = new Set<ContentDomainId>();
  for (const item of raw) {
    if (isContentDomainId(item)) found.add(item);
  }
  return DOMAIN_IDS.filter((id) => found.has(id));
}

export function inferDomainsFromText(text: string | null | undefined): ContentDomainId[] {
  const haystack = (text || '').toLowerCase();
  if (!haystack.trim()) return [];
  return DOMAIN_IDS.filter((id) =>
    DOMAIN_HINTS[id].some((hint) => haystack.includes(hint.toLowerCase())),
  );
}

export function intersectDomains(
  left: readonly string[] | null | undefined,
  right: readonly string[] | null | undefined,
): ContentDomainId[] {
  const allowed = new Set(normalizeContentDomains(right));
  return normalizeContentDomains(left).filter((id) => allowed.has(id));
}

export const COPY_PREVIEW_LIMIT = 96;

/** 超過上限時截斷，結尾一定是「…」。未超過則原樣返回。 */
export function truncateCopyPreview(
  text: string | null | undefined,
  limit = COPY_PREVIEW_LIMIT,
): string {
  const normalized = (text || '').replace(/\s+/g, ' ').trim();
  const max = Math.max(1, limit);
  if (normalized.length <= max) return normalized;
  const head = normalized.slice(0, max - 1).replace(/[，,、；;\s]+$/, '');
  return `${head}…`;
}

export type MediaSlotStatus = 'empty' | 'ok' | 'failed' | 'queued' | 'generating';
export type MediaSlotRole = 'cover' | 'inline';

/** 生圖超過這段時間仍停在 generating，視為逾時，不再播等待動畫 */
export const MEDIA_GENERATING_STALE_MS = 4 * 60 * 1000;

export interface MediaSlot {
  id: string;
  role: MediaSlotRole;
  alt: string;
  /** 這張圖上次使用、或下一次要提交的生圖提示詞 */
  prompt?: string | null;
  status: MediaSlotStatus;
  asset_id: string | null;
  error: string | null;
  /** 進入 MPS 排隊的時間，用來決定下一張何時提交 */
  queued_at?: string | null;
  /** 開始呼叫生圖的時間；刷新後靠它判斷動畫還要不要播 */
  generating_at?: string | null;
  /** 讀取時現簽，不寫進資料庫 */
  signed_url?: string | null;
}

export interface MediaManifest {
  slots: MediaSlot[];
}

export interface MediaSlotView extends MediaSlot {
  signed_url: string | null;
}

const SLOT_STATUSES: readonly MediaSlotStatus[] = ['empty', 'ok', 'failed', 'queued', 'generating'];

export function emptyMediaManifest(): MediaManifest {
  return {
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'empty', asset_id: null, error: null },
      { id: 'inline-1', role: 'inline', alt: '文內配圖 1', status: 'empty', asset_id: null, error: null },
      { id: 'inline-2', role: 'inline', alt: '文內配圖 2', status: 'empty', asset_id: null, error: null },
    ],
  };
}

function parseSlot(value: unknown, fallback: MediaSlot): MediaSlot {
  if (!value || typeof value !== 'object') return fallback;
  const row = value as Record<string, unknown>;
  const status = SLOT_STATUSES.includes(row.status as MediaSlotStatus)
    ? (row.status as MediaSlotStatus)
    : 'empty';
  const role: MediaSlotRole = row.role === 'cover' || fallback.role === 'cover' ? 'cover' : 'inline';
  const assetId = typeof row.asset_id === 'string' && row.asset_id.trim() ? row.asset_id.trim() : null;
  const signedUrl = typeof row.signed_url === 'string' && row.signed_url.trim() ? row.signed_url.trim() : null;
  return {
    id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : fallback.id,
    role: row.role === 'inline' ? 'inline' : role,
    alt: typeof row.alt === 'string' && row.alt.trim() ? row.alt.trim() : fallback.alt,
    prompt: typeof row.prompt === 'string' && row.prompt.trim() ? row.prompt.trim() : null,
    status: status === 'ok' && !assetId ? 'empty' : status,
    asset_id: assetId,
    error: typeof row.error === 'string' && row.error.trim() ? row.error.trim() : null,
    queued_at: status === 'queued' && typeof row.queued_at === 'string' ? row.queued_at : null,
    generating_at: status === 'generating' && typeof row.generating_at === 'string' ? row.generating_at : null,
    signed_url: signedUrl,
  };
}

/** 排隊中，或生成尚未逾時：封面中央要播放射動畫，刷新後仍可從 status 判斷 */
export function slotImageInFlight(slot: MediaSlot, now = Date.now()): boolean {
  if (slot.status === 'queued') return true;
  if (slot.status !== 'generating') return false;
  const started = Date.parse(slot.generating_at || '');
  if (!Number.isFinite(started)) return true;
  return now - started < MEDIA_GENERATING_STALE_MS;
}

export function parseMediaManifest(value: unknown): MediaManifest {
  const fallback = emptyMediaManifest();
  if (!value || typeof value !== 'object') return fallback;
  const slots = (value as { slots?: unknown }).slots;
  if (!Array.isArray(slots) || slots.length === 0) return fallback;
  const parsed = slots.map((slot, index) => parseSlot(slot, fallback.slots[index] ?? fallback.slots[0]));
  const cover = parsed.find((slot) => slot.role === 'cover') ?? fallback.slots[0];
  const inline = parsed.filter((slot) => slot.role === 'inline').slice(0, 2);
  while (inline.length < 2) {
    inline.push(fallback.slots[inline.length + 1]);
  }
  return { slots: [cover, inline[0], inline[1]] };
}

export function mediaHasFailure(manifest: MediaManifest | null | undefined): boolean {
  return Boolean(manifest?.slots.some((slot) => slot.status === 'failed'));
}

export function failedMediaSlots(manifest: MediaManifest | null | undefined): MediaSlot[] {
  return (manifest?.slots ?? []).filter((slot) => slot.status === 'failed');
}

export interface EditorialProfile {
  summary: string;
  preferences: string;
  sampleTitles: string[];
  analyzedAt: string | null;
  articlesRead: number;
  articlesAvailable: boolean;
  domainSource: 'manual' | 'llm' | null;
  note: string | null;
}

export function emptyEditorialProfile(): EditorialProfile {
  return {
    summary: '',
    preferences: '',
    sampleTitles: [],
    analyzedAt: null,
    articlesRead: 0,
    articlesAvailable: false,
    domainSource: null,
    note: null,
  };
}

export function parseEditorialProfile(value: unknown): EditorialProfile {
  const empty = emptyEditorialProfile();
  if (!value || typeof value !== 'object') return empty;
  const row = value as Record<string, unknown>;
  const sampleTitles = Array.isArray(row.sampleTitles)
    ? row.sampleTitles.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 10)
    : [];
  const domainSource = row.domainSource === 'manual' || row.domainSource === 'llm' ? row.domainSource : null;
  return {
    summary: typeof row.summary === 'string' ? row.summary.trim() : '',
    preferences: typeof row.preferences === 'string' ? row.preferences.trim() : '',
    sampleTitles,
    analyzedAt: typeof row.analyzedAt === 'string' ? row.analyzedAt : null,
    articlesRead: Number.isFinite(Number(row.articlesRead)) ? Math.max(0, Number(row.articlesRead)) : 0,
    articlesAvailable: row.articlesAvailable === true,
    domainSource,
    note: typeof row.note === 'string' && row.note.trim() ? row.note.trim() : null,
  };
}

export interface RecentArticleSnippet {
  title: string;
  excerpt: string;
}

function stripMarkup(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippetFrom(title: unknown, excerpt: unknown, body: unknown): RecentArticleSnippet | null {
  const heading = stripMarkup(typeof title === 'string' ? title : '');
  const lead = stripMarkup(
    typeof excerpt === 'string' && excerpt.trim()
      ? excerpt
      : typeof body === 'string'
        ? body.slice(0, 280)
        : '',
  );
  if (!heading && !lead) return null;
  return { title: heading.slice(0, 120), excerpt: lead.slice(0, 180) };
}

function renderedField(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof (value as { rendered?: unknown }).rendered === 'string') {
    return (value as { rendered: string }).rendered;
  }
  return '';
}

export function parseBeauty100ArticleList(payload: unknown): RecentArticleSnippet[] {
  if (!Array.isArray(payload)) return [];
  const snippets: RecentArticleSnippet[] = [];
  for (const row of payload) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const snippet = snippetFrom(record.title, record.excerpt ?? record.summary, record.content);
    if (snippet) snippets.push(snippet);
    if (snippets.length >= 10) break;
  }
  return snippets;
}

export function parseWordPressArticleList(payload: unknown): RecentArticleSnippet[] {
  if (!Array.isArray(payload)) return [];
  const snippets: RecentArticleSnippet[] = [];
  for (const row of payload) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const snippet = snippetFrom(
      renderedField(record.title),
      renderedField(record.excerpt),
      renderedField(record.content),
    );
    if (snippet) snippets.push(snippet);
    if (snippets.length >= 10) break;
  }
  return snippets;
}

export async function fetchRecentArticleList(options: {
  fetchImpl: typeof fetch;
  url: string;
  headers?: Record<string, string>;
  kind: 'beauty100' | 'wordpress';
  timeoutMs?: number;
}): Promise<RecentArticleSnippet[]> {
  const timeoutMs = Math.max(1000, options.timeoutMs ?? 12_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await options.fetchImpl(options.url, {
      method: 'GET',
      headers: { Accept: 'application/json', ...(options.headers ?? {}) },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`讀取最近文章失敗（HTTP ${response.status}）`);
    }
    const payload = await response.json();
    return options.kind === 'wordpress'
      ? parseWordPressArticleList(payload)
      : parseBeauty100ArticleList(payload);
  } finally {
    clearTimeout(timer);
  }
}
