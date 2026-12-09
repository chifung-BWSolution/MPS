import { mainMenuItems } from '@/context/AppContext';
import { supabase } from '@/lib/supabase';

export const FEEDBACK_IMAGE_LIMIT = 3;
export const FEEDBACK_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const FEEDBACK_IMAGE_TARGET_BYTES = Math.floor(1.8 * 1024 * 1024);
export const FEEDBACK_IMAGE_DATA_URL_MAX = 2_796_230;
export const WORKBENCH_SUBMODULES = new Set([
  'readdy-framer',
  'social-automation',
  'seo-articles',
  'blog-publishing',
  'alt-pilot',
]);

export const FEEDBACK_FORM_CATEGORIES = [
  { id: 'bug', label: '功能報錯', icon: '🐛' },
  { id: 'ai_quality', label: 'AI 產出不準', icon: '🤖' },
  { id: 'ux', label: '介面不順手', icon: '🎨' },
  { id: 'feature_wish', label: '功能許願', icon: '💡' },
] as const;

export const FEEDBACK_CATEGORY_LABELS: Record<string, string> = {
  bug: '功能報錯',
  ai_quality: 'AI 產出不準',
  ux: '介面不順手',
  feature_wish: '功能許願',
  micro_rating: 'AI 微反饋',
  general: '一般意見',
};

export const FEEDBACK_STATUS_LABELS: Record<string, string> = {
  new: '待處理',
  in_progress: '處理中',
  resolved: '已解決',
  closed: '已關閉',
};

export const FEEDBACK_RANGES = [
  { id: '7', label: '近 7 天', days: 7 },
  { id: '30', label: '近 30 天', days: 30 },
  { id: '90', label: '近 90 天', days: 90 },
  { id: 'all', label: '全部時間', days: null },
] as const;

const CONTEXT_LABELS: Record<string, string> = {
  generation_id: '生成編號',
  shot_count: '鏡頭數',
  styles: '風格',
  model: '模型',
  style: '聲演風格',
  pace: '語速',
  emphasis: '重音',
  char_count: '字數',
  platforms: '平台',
  cta_type: '行動號召',
  sub_tool: '子工具',
  input_len: '輸入長度',
  replacements_count: '替換數',
  platform: '平台',
  angle_count: '切角數',
  quote_scope: '報價範圍',
  generated_items_count: '產出項目數',
  dissatisfaction_tags: '不滿意標籤',
};

const CATEGORIES = new Set(['bug', 'ai_quality', 'ux', 'feature_wish', 'micro_rating', 'general']);
const SENTIMENTS = new Set(['up', 'down']);
const STATUSES = new Set(['new', 'in_progress', 'resolved', 'closed']);
const IMAGE_PASSTHROUGH = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export type FeedbackFormCategory = (typeof FEEDBACK_FORM_CATEGORIES)[number]['id'];
export type FeedbackSentiment = 'up' | 'down';

export interface FeedbackLocation {
  moduleId: string;
  subModuleId: string;
  pageLabel: string;
  badge?: string;
  comingSoon: boolean;
}

export interface FeedbackSubmitInput {
  requestId: string;
  body: string;
  urgency: number;
  pageLabel: string;
  rating: number | null;
  moduleId: string | null;
  subModuleId: string | null;
  category: string;
  sentiment: FeedbackSentiment | null;
  contextMeta: Record<string, unknown> | null;
  images: string[];
}

export interface MyFeedbackRow {
  id: string;
  module_id: string | null;
  sub_module_id: string | null;
  page_label: string | null;
  category: string;
  rating: number | null;
  sentiment: string | null;
  body: string;
  status: string;
  admin_reply: string | null;
  replied_at: string | null;
  status_updated_at: string | null;
  staff_seen_at: string | null;
  created_at: string;
}

export interface AdminFeedbackRow {
  id: string;
  body: string;
  urgency: number;
  status: string;
  revision: number;
  page_label: string | null;
  submitter_email: string | null;
  submitted_by: string;
  created_at: string;
  rating: number | null;
  module_id: string | null;
  sub_module_id: string | null;
  category: string;
  sentiment: FeedbackSentiment | null;
  context_meta: Record<string, unknown> | null;
  admin_reply: string | null;
  replied_at: string | null;
  replied_by_email: string | null;
  status_updated_at: string | null;
}

export interface FeedbackToolHealth {
  key: string;
  moduleId: string | null;
  subModuleId: string | null;
  label: string;
  averageRating: number | null;
  ratingCount: number;
  satisfaction: number | null;
  up: number;
  down: number;
  workbench: boolean;
  pending: number;
  total: number;
}

export interface FeedbackHealthSummary {
  pending: number;
  urgent: number;
  averageRating: number | null;
  ratingCount: number;
  up: number;
  down: number;
  satisfaction: number | null;
  resolved: number;
  replyRate: number | null;
  tools: FeedbackToolHealth[];
}

export interface FeedbackDetailFilter {
  scope: string;
  toolKey: string;
  category: string;
  status: string;
  showPureUp: boolean;
}

interface RatingBucket {
  sum: number;
  count: number;
  up: number;
  down: number;
}

export function resolveFeedbackLocation(moduleId: string, subModuleId: string): FeedbackLocation {
  const menu = mainMenuItems.find((item) => item.id === moduleId);
  const sub = menu?.subMenus.find((item) => item.id === subModuleId);
  const pageLabel = [menu?.label ?? (moduleId || '工作首頁'), sub?.label]
    .filter(Boolean)
    .join(' / ')
    .slice(0, 160);
  return {
    moduleId: moduleId.slice(0, 64),
    subModuleId: subModuleId.slice(0, 80),
    pageLabel: pageLabel || '工作首頁',
    badge: sub?.badge,
    comingSoon: sub?.badge === '規劃中',
  };
}

export function visibleFeedbackCategories(moduleId: string) {
  if (moduleId === 'tools-center') return FEEDBACK_FORM_CATEGORIES;
  return FEEDBACK_FORM_CATEGORIES.filter((item) => item.id !== 'ai_quality');
}

export function defaultFeedbackCategory(location: FeedbackLocation): FeedbackFormCategory {
  return location.comingSoon ? 'feature_wish' : 'bug';
}

export function feedbackUrgency(category: string, blocked: boolean): 1 | 3 {
  return category === 'bug' && blocked ? 3 : 1;
}

export function feedbackContentValid(input: {
  rating: number | null;
  sentiment: FeedbackSentiment | null;
  body: string;
}): boolean {
  if (input.rating != null && (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)) return false;
  return input.rating != null || input.sentiment != null || input.body.trim().length > 0;
}

export function isPureThumbUp(row: {
  sentiment: string | null;
  body: string | null;
  rating: number | null;
}): boolean {
  return row.sentiment === 'up' && (row.body ?? '') === '' && row.rating == null;
}

/** AI result thumbs-up votes stay non-actionable; general flower reactions remain visible. */
export function isPureAiThumbUp(row: {
  category: string;
  sentiment: string | null;
  body: string | null;
  rating: number | null;
}): boolean {
  return row.category === 'micro_rating' && isPureThumbUp(row);
}

export function feedbackUpdatedAt(row: {
  status_updated_at: string | null;
  replied_at: string | null;
}): number | null {
  const times = [row.status_updated_at, row.replied_at]
    .filter((value): value is string => Boolean(value))
    .map((value) => Date.parse(value))
    .filter((value) => Number.isFinite(value));
  if (times.length === 0) return null;
  return Math.max(...times);
}

export function isFeedbackUnread(row: {
  status_updated_at: string | null;
  replied_at: string | null;
  staff_seen_at: string | null;
  created_at: string;
}): boolean {
  const updated = feedbackUpdatedAt(row);
  if (updated == null) return false;
  const seen = Date.parse(row.staff_seen_at ?? row.created_at);
  return Number.isFinite(seen) && updated > seen;
}

export function feedbackToolKey(row: {
  module_id: string | null;
  sub_module_id: string | null;
  page_label: string | null;
}): string {
  if (row.module_id || row.sub_module_id) return `${row.module_id ?? ''}::${row.sub_module_id ?? ''}`;
  return `label::${row.page_label ?? ''}`;
}

export function feedbackToolLabel(row: {
  module_id: string | null;
  sub_module_id: string | null;
  page_label: string | null;
}): string {
  const menu = row.module_id ? mainMenuItems.find((item) => item.id === row.module_id) : undefined;
  const sub = menu?.subMenus.find((item) => item.id === row.sub_module_id);
  if (sub) return sub.label;
  if (menu && row.sub_module_id) return `${menu.label} / ${row.sub_module_id}`;
  if (menu) return menu.label;
  const legacy = row.page_label?.trim();
  return legacy || '未標記頁面';
}

export function rowInScope(row: {
  module_id: string | null;
  page_label: string | null;
}, scope: string): boolean {
  if (scope === 'all') return true;
  if (row.module_id === scope) return true;
  if (row.module_id) return false;
  const label = mainMenuItems.find((item) => item.id === scope)?.label;
  if (!label || !row.page_label) return false;
  return row.page_label === label || row.page_label.startsWith(`${label} /`) || row.page_label.startsWith(`${label}/`);
}

export function isWorkbenchSubmodule(subModuleId: string | null): boolean {
  return Boolean(subModuleId && WORKBENCH_SUBMODULES.has(subModuleId));
}

export function satisfactionPercent(up: number, down: number): number | null {
  const total = up + down;
  if (total <= 0) return null;
  return Math.round((up / total) * 100);
}

export function formatAverageRating(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return (Math.round(value * 10) / 10).toFixed(1);
}

export function feedbackSinceIso(days: number | null, now = Date.now()): string | null {
  if (days == null) return null;
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}

function validRating(value: number | null): number | null {
  if (value == null || !Number.isInteger(value) || value < 1 || value > 5) return null;
  return value;
}

function averageOf(bucket: RatingBucket): number | null {
  if (bucket.count === 0) return null;
  return bucket.sum / bucket.count;
}

function emptyBucket(): RatingBucket {
  return { sum: 0, count: 0, up: 0, down: 0 };
}

function absorb(bucket: RatingBucket, row: AdminFeedbackRow) {
  const rating = validRating(row.rating);
  if (rating != null) {
    bucket.sum += rating;
    bucket.count += 1;
  }
  // The AI satisfaction KPI only consumes per-output micro votes, not general
  // flower/egg reactions attached to tool feedback.
  if (row.category === 'micro_rating') {
    if (row.sentiment === 'up') bucket.up += 1;
    if (row.sentiment === 'down') bucket.down += 1;
  }
}

export function summarizeFeedback(rows: AdminFeedbackRow[]): FeedbackHealthSummary {
  const overall = emptyBucket();
  const grouped = new Map<string, { row: AdminFeedbackRow; bucket: RatingBucket; pending: number; total: number }>();
  let pending = 0;
  let urgent = 0;
  let resolved = 0;
  let replyBase = 0;
  let replied = 0;

  for (const row of rows) {
    absorb(overall, row);
    const pureUp = isPureThumbUp(row);
    const actionable = !pureUp;
    const open = row.status === 'new' || row.status === 'in_progress';
    if (actionable && open) {
      pending += 1;
      if (row.urgency >= 3) urgent += 1;
    }
    if (row.status === 'resolved') resolved += 1;
    if (actionable) {
      replyBase += 1;
      if (row.admin_reply?.trim()) replied += 1;
    }

    const key = feedbackToolKey(row);
    const current = grouped.get(key) ?? { row, bucket: emptyBucket(), pending: 0, total: 0 };
    absorb(current.bucket, row);
    if (actionable && open) current.pending += 1;
    if (row.category !== 'micro_rating') current.total += 1;
    grouped.set(key, current);
  }

  const tools = [...grouped.values()]
    .map((entry): FeedbackToolHealth => {
      const workbench = isWorkbenchSubmodule(entry.row.sub_module_id);
      const votes = entry.bucket.up + entry.bucket.down;
      return {
        key: feedbackToolKey(entry.row),
        moduleId: entry.row.module_id,
        subModuleId: entry.row.sub_module_id,
        label: feedbackToolLabel(entry.row),
        averageRating: averageOf(entry.bucket),
        ratingCount: entry.bucket.count,
        satisfaction: workbench || votes === 0 ? null : satisfactionPercent(entry.bucket.up, entry.bucket.down),
        up: entry.bucket.up,
        down: entry.bucket.down,
        workbench,
        pending: entry.pending,
        total: entry.total,
      };
    })
    .sort((a, b) => b.pending - a.pending || b.total - a.total || a.label.localeCompare(b.label, 'zh-Hant'));

  return {
    pending,
    urgent,
    averageRating: averageOf(overall),
    ratingCount: overall.count,
    up: overall.up,
    down: overall.down,
    satisfaction: satisfactionPercent(overall.up, overall.down),
    resolved,
    replyRate: replyBase === 0 ? null : Math.round((replied / replyBase) * 100),
    tools,
  };
}

export function filterFeedbackRows(rows: AdminFeedbackRow[], filter: FeedbackDetailFilter): AdminFeedbackRow[] {
  return rows
    .filter((row) => {
      if (!rowInScope(row, filter.scope)) return false;
      if (filter.toolKey !== 'all' && feedbackToolKey(row) !== filter.toolKey) return false;
      if (filter.category !== 'all' && row.category !== filter.category) return false;
      if (!statusMatches(row.status, filter.status)) return false;
      if (!filter.showPureUp && isPureAiThumbUp(row)) return false;
      return true;
    })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id));
}

function statusMatches(status: string, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'open') return status === 'new' || status === 'in_progress';
  return status === filter;
}

export function formatContextEntries(meta: Record<string, unknown> | null): Array<{ label: string; value: string }> {
  if (!meta) return [];
  const entries: Array<{ label: string; value: string }> = [];
  for (const [key, raw] of Object.entries(meta)) {
    const value = formatContextValue(key, raw);
    if (!value) continue;
    entries.push({ label: CONTEXT_LABELS[key] ?? key, value });
  }
  return entries;
}

function formatContextValue(key: string, raw: unknown): string {
  if (raw == null || raw === '') return '';
  if (key === 'sub_tool' && raw === 'hk_tone') return '香港用字校對';
  if (key === 'sub_tool' && raw === 'ad_creative') return '廣告切角';
  if (key === 'quote_scope' && raw === 'event') return '活動報價';
  if (key === 'quote_scope' && raw === 'web') return '開發報價';
  if (Array.isArray(raw)) {
    return raw.map((item) => (item == null ? '' : String(item))).filter(Boolean).join('、');
  }
  if (typeof raw === 'object') return JSON.stringify(raw);
  return String(raw);
}

export function compactContext(meta: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!meta) return null;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    next[key] = value;
  }
  return Object.keys(next).length > 0 ? next : null;
}

export function dataUrlPayloadBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return Number.POSITIVE_INFINITY;
  const payload = dataUrl.slice(comma + 1).replace(/\s/g, '');
  if (!payload) return 0;
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.floor((payload.length * 3) / 4) - padding;
}

export function imageFilesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
    const file = item.getAsFile();
    if (file) files.push(file);
  }
  if (files.length === 0) {
    for (const file of Array.from(data.files ?? [])) {
      if (file.type.startsWith('image/')) files.push(file);
    }
  }
  return files;
}

export function buildFeedbackRpcArgs(input: FeedbackSubmitInput): {
  name: 'mps_submit_system_feedback' | 'mps_submit_system_feedback_with_images';
  args: Record<string, unknown>;
} {
  if (!feedbackContentValid({ rating: input.rating, sentiment: input.sentiment, body: input.body })) {
    throw new Error('請填寫說明，或先選 1–5 星。');
  }
  if (input.body.length > 4000) throw new Error('說明不可超過 4000 字。');
  if (input.images.length > FEEDBACK_IMAGE_LIMIT) throw new Error('最多可附加 3 張圖片。');
  const args: Record<string, unknown> = {
    p_request_id: input.requestId,
    p_body: input.body.trim(),
    p_urgency: input.urgency,
    p_page_label: input.pageLabel.slice(0, 160),
    p_rating: input.rating,
    p_module_id: emptyToNull(input.moduleId),
    p_sub_module_id: emptyToNull(input.subModuleId),
    p_category: input.category,
    p_sentiment: input.sentiment,
    p_context_meta: input.contextMeta,
  };
  if (input.images.length > 0) {
    return { name: 'mps_submit_system_feedback_with_images', args: { ...args, p_images: input.images } };
  }
  return { name: 'mps_submit_system_feedback', args };
}

function emptyToNull(value: string | null): string | null {
  const text = value?.trim() ?? '';
  return text ? text : null;
}

export function feedbackErrorMessage(error: unknown): string {
  const message = error instanceof Error
    ? error.message
    : typeof error === 'object' && error && 'message' in error
      ? String((error as { message: unknown }).message ?? '')
      : '';
  if (
    message.startsWith('圖片')
    || message.startsWith('請')
    || message.startsWith('最多')
    || message.startsWith('說明')
    || message.startsWith('回覆')
    || message.startsWith('只可以')
    || message.startsWith('無法')
  ) {
    return message;
  }
  if (message.includes('feedback_permission_denied') || message.includes('42501')) {
    return '沒有權限完成這項操作。請重新登入後再試。';
  }
  if (message.includes('feedback_request_conflict')) return '這次提交與上一筆內容不一致，請再試一次。';
  if (message.includes('feedback_invalid_image')) return '圖片格式不正確或超過 2 MB。';
  if (message.includes('feedback_invalid')) return '內容不符合要求，請檢查後再試。';
  return '未能完成，請再試。';
}

export async function prepareFeedbackImage(file: File): Promise<string> {
  if (file.size === 0) throw new Error('圖片是空的。');
  if (!file.type.startsWith('image/')) throw new Error('只可以附加圖片。');
  if (IMAGE_PASSTHROUGH.has(file.type) && file.size <= FEEDBACK_IMAGE_MAX_BYTES) {
    const passthrough = await readAsDataUrl(file);
    if (passthrough.length <= FEEDBACK_IMAGE_DATA_URL_MAX && dataUrlPayloadBytes(passthrough) <= FEEDBACK_IMAGE_MAX_BYTES) {
      return passthrough;
    }
  }
  const compressed = await compressImage(file, FEEDBACK_IMAGE_TARGET_BYTES);
  if (
    compressed.length > FEEDBACK_IMAGE_DATA_URL_MAX
    || dataUrlPayloadBytes(compressed) > FEEDBACK_IMAGE_MAX_BYTES
  ) {
    throw new Error('圖片壓縮後仍超過 2 MB，請改用較小的截圖。');
  }
  return compressed;
}

export async function submitSystemFeedback(input: FeedbackSubmitInput): Promise<void> {
  const built = buildFeedbackRpcArgs(input);
  const { error } = await supabase.rpc(built.name, built.args);
  if (error) throw error;
}

export async function listMyFeedback(): Promise<MyFeedbackRow[]> {
  const { data, error } = await supabase.rpc('mps_list_my_system_feedback');
  if (error) throw error;
  return Array.isArray(data) ? data as MyFeedbackRow[] : [];
}

export async function countMyFeedbackUpdates(): Promise<number> {
  const { data, error } = await supabase.rpc('mps_count_my_feedback_updates');
  if (error) throw error;
  return typeof data === 'number' ? data : 0;
}

export async function markMyFeedbackSeen(): Promise<void> {
  const { error } = await supabase.rpc('mps_mark_my_feedback_seen');
  if (error) throw error;
}

const ADMIN_COLUMNS = [
  'id', 'body', 'urgency', 'status', 'revision', 'page_label', 'submitter_email', 'submitted_by',
  'created_at', 'rating', 'module_id', 'sub_module_id', 'category', 'sentiment', 'context_meta',
  'admin_reply', 'replied_at', 'replied_by_email', 'status_updated_at',
].join(',');

export async function fetchAdminFeedback(sinceIso: string | null): Promise<{ rows: AdminFeedbackRow[]; truncated: boolean }> {
  const pageSize = 1000;
  const cap = 5000;
  const rows: AdminFeedbackRow[] = [];
  for (let from = 0; from < cap; from += pageSize) {
    let query = supabase
      .from('mps_system_feedback')
      .select(ADMIN_COLUMNS)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (sinceIso) query = query.gte('created_at', sinceIso);
    const { data, error } = await query;
    if (error) throw error;
    const batch = Array.isArray(data) ? data : [];
    for (const item of batch) {
      const row = normalizeAdminRow(item);
      if (row.id) rows.push(row);
    }
    if (batch.length < pageSize) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

export async function fetchSubmitterNames(authIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [...new Set(authIds.filter(Boolean))];
  for (let index = 0; index < ids.length; index += 80) {
    const chunk = ids.slice(index, index + 80);
    const { data, error } = await supabase.from('users').select('auth_user_id, display_name').in('auth_user_id', chunk);
    if (error) return names;
    for (const row of data ?? []) {
      const record = row as { auth_user_id?: string | null; display_name?: string | null };
      const id = record.auth_user_id ?? '';
      const name = record.display_name?.trim() ?? '';
      if (id && name) names.set(id, name);
    }
  }
  return names;
}

export async function fetchFeedbackImages(feedbackId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('mps_system_feedback_images')
    .select('images')
    .eq('feedback_id', feedbackId)
    .maybeSingle();
  if (error) throw error;
  const images = (data as { images?: unknown } | null)?.images;
  return Array.isArray(images) ? images.filter((item): item is string => typeof item === 'string') : [];
}

export async function saveAdminFeedback(input: {
  id: string;
  revision: number;
  status: string;
  adminReply: string;
}): Promise<Pick<AdminFeedbackRow, 'id' | 'status' | 'revision' | 'admin_reply' | 'replied_at' | 'replied_by_email' | 'status_updated_at'> | null> {
  const reply = input.adminReply.trim();
  if ([...reply].length > 2000) throw new Error('回覆不可超過 2000 字。');
  if (!STATUSES.has(input.status)) throw new Error('請選擇處理狀態。');
  const { data, error } = await supabase
    .from('mps_system_feedback')
    .update({ status: input.status, admin_reply: reply || null })
    .eq('id', input.id)
    .eq('revision', input.revision)
    .select('id,status,revision,admin_reply,replied_at,replied_by_email,status_updated_at')
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as {
    id: string;
    status: string;
    revision: number;
    admin_reply: string | null;
    replied_at: string | null;
    replied_by_email: string | null;
    status_updated_at: string | null;
  };
  return row;
}

function normalizeAdminRow(value: unknown): AdminFeedbackRow {
  const row = (value ?? {}) as Record<string, unknown>;
  const sentiment = typeof row.sentiment === 'string' && SENTIMENTS.has(row.sentiment)
    ? row.sentiment as FeedbackSentiment
    : null;
  const category = typeof row.category === 'string' && CATEGORIES.has(row.category) ? row.category : 'general';
  const rating = typeof row.rating === 'number' ? row.rating : null;
  return {
    id: String(row.id ?? ''),
    body: typeof row.body === 'string' ? row.body : '',
    urgency: typeof row.urgency === 'number' ? row.urgency : 1,
    status: typeof row.status === 'string' ? row.status : 'new',
    revision: typeof row.revision === 'number' ? row.revision : 1,
    page_label: typeof row.page_label === 'string' ? row.page_label : null,
    submitter_email: typeof row.submitter_email === 'string' ? row.submitter_email : null,
    submitted_by: typeof row.submitted_by === 'string' ? row.submitted_by : '',
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    rating,
    module_id: typeof row.module_id === 'string' ? row.module_id : null,
    sub_module_id: typeof row.sub_module_id === 'string' ? row.sub_module_id : null,
    category,
    sentiment,
    context_meta: asObject(row.context_meta),
    admin_reply: typeof row.admin_reply === 'string' ? row.admin_reply : null,
    replied_at: typeof row.replied_at === 'string' ? row.replied_at : null,
    replied_by_email: typeof row.replied_by_email === 'string' ? row.replied_by_email : null,
    status_updated_at: typeof row.status_updated_at === 'string' ? row.status_updated_at : null,
  };
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = reader.result;
      if (typeof value !== 'string' || !value.startsWith('data:image/')) {
        reject(new Error('無法讀取圖片。'));
        return;
      }
      resolve(value);
    };
    reader.onerror = () => reject(reader.error ?? new Error('無法讀取圖片。'));
    reader.readAsDataURL(blob);
  });
}

interface Drawable {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function loadDrawable(file: File): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fall through to an HTML image for formats the bitmap decoder rejects.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await loadHtmlImage(url);
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('無法讀取圖片。'));
    image.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

async function compressImage(file: File, targetBytes: number): Promise<string> {
  const drawable = await loadDrawable(file);
  try {
    if (drawable.width < 1 || drawable.height < 1) throw new Error('無法讀取圖片。');
    let scale = 1;
    const longest = Math.max(drawable.width, drawable.height);
    if (longest > 2560) scale = 2560 / longest;
    const pixelBudget = 16_000_000;
    if (drawable.width * drawable.height * scale * scale > pixelBudget) {
      scale = Math.sqrt(pixelBudget / (drawable.width * drawable.height));
    }
    const qualities = [0.86, 0.76, 0.66, 0.56, 0.46];
    let best = '';
    for (let step = 0; step < 6; step += 1) {
      const width = Math.max(1, Math.round(drawable.width * scale));
      const height = Math.max(1, Math.round(drawable.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('無法處理這張圖片。');
      context.drawImage(drawable.source, 0, 0, width, height);
      for (const quality of qualities) {
        const blob = await canvasToBlob(canvas, 'image/webp', quality)
          ?? await canvasToBlob(canvas, 'image/jpeg', quality);
        if (!blob) continue;
        const dataUrl = await readAsDataUrl(blob);
        best = dataUrl;
        if (dataUrlPayloadBytes(dataUrl) <= targetBytes && dataUrl.length <= FEEDBACK_IMAGE_DATA_URL_MAX) {
          return dataUrl;
        }
      }
      if (width < 480) break;
      scale *= 0.75;
    }
    if (!best) throw new Error('無法壓縮這張圖片。');
    return best;
  } finally {
    drawable.close();
  }
}
