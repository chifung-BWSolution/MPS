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

/**
 * 站點寫作風格蒸餾（Site Style Distill）
 *
 * 由接入 Agent 執行 `.claude/skills/site-style-distill` 產出：
 * 量化部分（字數分位、配圖密度、插圖位置）來自 scripts/site-style-distill.mjs
 * 對真實文章的量測，質化部分（風格卡、語氣、用詞）由 Agent 閱讀樣本後撰寫。
 * 儲存在 content_sites.editorial_profile.style（jsonb，無需 migration）。
 */
export interface SiteStyleProfile {
  version: 1;
  /** 蒸餾完成時間（ISO） */
  distilledAt: string;
  /** 執行者標記，例如 'agent-skill:site-style-distill' */
  distilledBy: string;
  /** 量測來源：分析幾篇、用哪種方式抓取 */
  source: {
    articlesAnalyzed: number;
    method: string;
    sampleUrls: string[];
  };
  /** 文字量：實測分位數 + 產稿目標（會寫回 seo_defaults.wordCountMin/Max） */
  length: {
    medianChars: number;
    p25Chars: number;
    p75Chars: number;
    targetMinChars: number;
    targetMaxChars: number;
  };
  /** 結構：小節數、段長、開頭／結尾模式 */
  structure: {
    headingPattern: string;
    paragraphChars: number;
    introPattern: string;
    closingPattern: string;
  };
  /** 語氣與用詞 */
  voice: {
    toneDescriptors: string[];
    sentenceStyle: string;
    lexicalRules: string[];
    avoid: string[];
  };
  /** 配圖政策：每篇 4–6 張（含封面），密度與位置由實測推導 */
  images: {
    perArticleMin: number;
    perArticleMax: number;
    /** 大約每多少字正文配一張內文圖 */
    charsPerImage: number;
    placement: string[];
    coverStyle: string;
    inlineStyle: string;
  };
  /** 給寫文模型直接閱讀的蒸餾風格卡（≤1200 字，香港書面語） */
  styleCard: string;
}

/**
 * 新增站點時只記下「深度蒸餾尚未執行」。
 * status 只允許 pending；寫入 style 才代表蒸餾結果存在，這個物件不能代表完成。
 */
export interface StyleDistillRequest {
  status: 'pending';
  requestedAt: string;
  source: 'site_onboarding' | 'manual';
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asStringList(value: unknown, max: number, itemMax = 120): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .map((item) => item.slice(0, itemMax))
    .slice(0, max);
}

/** 防禦式解析：任何欄位缺失都給安全值；完全不是物件時回 null。 */
export function parseSiteStyleProfile(value: unknown): SiteStyleProfile | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const source = (row.source && typeof row.source === 'object' ? row.source : {}) as Record<string, unknown>;
  const length = (row.length && typeof row.length === 'object' ? row.length : {}) as Record<string, unknown>;
  const structure = (row.structure && typeof row.structure === 'object' ? row.structure : {}) as Record<string, unknown>;
  const voice = (row.voice && typeof row.voice === 'object' ? row.voice : {}) as Record<string, unknown>;
  const images = (row.images && typeof row.images === 'object' ? row.images : {}) as Record<string, unknown>;
  const styleCard = typeof row.styleCard === 'string' ? row.styleCard.trim().slice(0, 1600) : '';
  const targetMinChars = Math.max(0, Math.round(asFiniteNumber(length.targetMinChars)));
  const targetMaxChars = Math.max(0, Math.round(asFiniteNumber(length.targetMaxChars)));
  // 連目標字數與風格卡都沒有，視為未蒸餾
  if (!styleCard && targetMinChars <= 0 && targetMaxChars <= 0) return null;
  return {
    version: 1,
    distilledAt: typeof row.distilledAt === 'string' ? row.distilledAt : '',
    distilledBy: typeof row.distilledBy === 'string' ? row.distilledBy : '',
    source: {
      articlesAnalyzed: Math.max(0, Math.round(asFiniteNumber(source.articlesAnalyzed))),
      method: typeof source.method === 'string' ? source.method.slice(0, 120) : '',
      sampleUrls: asStringList(source.sampleUrls, 12, 300),
    },
    length: {
      medianChars: Math.max(0, Math.round(asFiniteNumber(length.medianChars))),
      p25Chars: Math.max(0, Math.round(asFiniteNumber(length.p25Chars))),
      p75Chars: Math.max(0, Math.round(asFiniteNumber(length.p75Chars))),
      targetMinChars,
      targetMaxChars: Math.max(targetMaxChars, targetMinChars),
    },
    structure: {
      headingPattern: typeof structure.headingPattern === 'string' ? structure.headingPattern.slice(0, 240) : '',
      paragraphChars: Math.max(0, Math.round(asFiniteNumber(structure.paragraphChars))),
      introPattern: typeof structure.introPattern === 'string' ? structure.introPattern.slice(0, 240) : '',
      closingPattern: typeof structure.closingPattern === 'string' ? structure.closingPattern.slice(0, 240) : '',
    },
    voice: {
      toneDescriptors: asStringList(voice.toneDescriptors, 8, 40),
      sentenceStyle: typeof voice.sentenceStyle === 'string' ? voice.sentenceStyle.slice(0, 240) : '',
      lexicalRules: asStringList(voice.lexicalRules, 10, 160),
      avoid: asStringList(voice.avoid, 10, 160),
    },
    images: (() => {
      const perArticleMin = Math.min(6, Math.max(1, Math.round(asFiniteNumber(images.perArticleMin, 4))));
      const perArticleMax = Math.min(6, Math.max(perArticleMin, Math.round(asFiniteNumber(images.perArticleMax, 6))));
      return {
      perArticleMin,
      perArticleMax,
      charsPerImage: Math.min(2_000, Math.max(120, Math.round(asFiniteNumber(images.charsPerImage, 420)))),
      placement: asStringList(images.placement, 8, 160),
      coverStyle: typeof images.coverStyle === 'string' ? images.coverStyle.slice(0, 240) : '',
      inlineStyle: typeof images.inlineStyle === 'string' ? images.inlineStyle.slice(0, 240) : '',
      };
    })(),
    styleCard,
  };
}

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

/** 文內圖槽位數：文章配圖總數 4–6 張（含封面），即內文圖 3–5 張；短稿仍可只有 2 張內文圖。 */
export const MIN_INLINE_IMAGE_SLOTS = 2;
export const MAX_INLINE_IMAGE_SLOTS = 5;

function inlineSlotFallback(index: number): MediaSlot {
  return {
    id: `inline-${index + 1}`,
    role: 'inline',
    alt: `文內配圖 ${index + 1}`,
    status: 'empty',
    asset_id: null,
    error: null,
  };
}

export function emptyMediaManifest(): MediaManifest {
  return {
    slots: [
      { id: 'cover', role: 'cover', alt: '封面', status: 'empty', asset_id: null, error: null },
      inlineSlotFallback(0),
      inlineSlotFallback(1),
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

/**
 * 解析 media_manifest：
 *   - 封面固定 1 個；內文圖保留資料裡實際存在的槽位（最多 MAX_INLINE_IMAGE_SLOTS），
 *     不足 MIN_INLINE_IMAGE_SLOTS 時用預設空槽補齊（歷史資料只有 2 張內文圖）。
 *   - 4–6 張配圖的「補槽」發生在產圖排程（queue_missing 依文章長度量身規劃），
 *     這裡只負責忠實讀回，不憑空擴充。
 */
export function parseMediaManifest(value: unknown): MediaManifest {
  const fallback = emptyMediaManifest();
  if (!value || typeof value !== 'object') return fallback;
  const slots = (value as { slots?: unknown }).slots;
  if (!Array.isArray(slots) || slots.length === 0) return fallback;
  const parsed = slots.map((slot, index) =>
    parseSlot(slot, fallback.slots[index] ?? inlineSlotFallback(Math.max(0, index - 1))),
  );
  const cover = parsed.find((slot) => slot.role === 'cover') ?? fallback.slots[0];
  const inline = parsed.filter((slot) => slot.role === 'inline' && slot.id !== cover.id)
    .slice(0, MAX_INLINE_IMAGE_SLOTS);
  while (inline.length < MIN_INLINE_IMAGE_SLOTS) {
    inline.push(inlineSlotFallback(inline.length));
  }
  return { slots: [cover, ...inline] };
}

/**
 * 依配圖計畫（planArticleImages 的輸出）重排 manifest 槽位：
 *   - 計畫內的槽位：沿用同 id 的既有狀態（已生成／排隊中不會被重置），沒有就補空槽
 *   - 計畫外但已生成（ok）的槽位：保留在最後（圖可能已插進正文，不可憑空丟掉）
 *   - 計畫外且未完成（empty／failed）的槽位：丟棄，避免為不存在的位置生圖
 * 回傳新 manifest；呼叫端負責落庫。
 */
export function reconcileMediaSlots(
  manifest: MediaManifest,
  plans: ReadonlyArray<{ slotId: string; alt: string }>,
): MediaManifest {
  const byId = new Map(manifest.slots.map((slot) => [slot.id, slot]));
  const next: MediaSlot[] = [];
  const used = new Set<string>();
  for (const plan of plans) {
    if (!plan.slotId || used.has(plan.slotId)) continue;
    used.add(plan.slotId);
    const existing = byId.get(plan.slotId);
    if (existing) {
      const isPlaceholderAlt = /^文內配圖 \d+$/.test(existing.alt) || existing.alt === '封面';
      next.push(isPlaceholderAlt && plan.alt ? { ...existing, alt: plan.alt } : existing);
    } else {
      next.push({
        id: plan.slotId,
        role: plan.slotId === 'cover' ? 'cover' : 'inline',
        alt: plan.alt || (plan.slotId === 'cover' ? '封面' : plan.slotId),
        status: 'empty',
        asset_id: null,
        error: null,
      });
    }
  }
  for (const slot of manifest.slots) {
    if (used.has(slot.id)) continue;
    if (slot.status === 'ok' && slot.asset_id) next.push(slot);
  }
  return { slots: next };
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
  /** Agent 蒸餾的完整寫作風格（site-style-distill skill 產出）；null = 未蒸餾 */
  style: SiteStyleProfile | null;
  /**
   * 深度蒸餾要求。pending 只表示尚未執行；淺分析與青色狀態列都不能把它變成完成。
   * null = 還沒有人要求。
   */
  styleDistillRequest: StyleDistillRequest | null;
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
    style: null,
    styleDistillRequest: null,
  };
}

function parseStyleDistillRequest(value: unknown): StyleDistillRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (row.status !== 'pending') return null;
  if (row.source !== 'site_onboarding' && row.source !== 'manual') return null;
  if (typeof row.requestedAt !== 'string' || !row.requestedAt.trim()) return null;
  return {
    status: 'pending',
    requestedAt: row.requestedAt,
    source: row.source,
  };
}

/** 只合併蒸餾要求，不建立、不覆蓋 style。 */
export function mergeStyleDistillRequest(
  editorialProfile: unknown,
  request: StyleDistillRequest,
): Record<string, unknown> {
  const base = editorialProfile && typeof editorialProfile === 'object' && !Array.isArray(editorialProfile)
    ? { ...(editorialProfile as Record<string, unknown>) }
    : {};
  base.styleDistillRequest = request;
  return base;
}

/**
 * 淺分析可以更新文章方向，但必須原樣保留已蒸餾的 style 與尚未執行的蒸餾要求。
 */
export function editorialProfileAfterShallowAnalysis(
  current: EditorialProfile,
  shallow: Omit<EditorialProfile, 'style' | 'styleDistillRequest'>,
): EditorialProfile {
  return {
    ...shallow,
    style: current.style,
    styleDistillRequest: current.styleDistillRequest,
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
    style: parseSiteStyleProfile(row.style),
    styleDistillRequest: parseStyleDistillRequest(row.styleDistillRequest),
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
