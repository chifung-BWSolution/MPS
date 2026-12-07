/**
 * 社媒自動化營運 V2 · 內容標籤純函式層
 *
 * 這支同時被 React、Deno Edge Function 與 Node 自測載入，
 * 因此不得 import 任何瀏覽器、Node 或 Deno API。
 *
 * 語義（設計書 §2.3 不變量 3）：
 *   · 主站固定標籤（site_primary）：每站恰好 1 個，分組自動繼承並鎖定，不可刪改。
 *   · 分組自訂標籤（group_angle）：分組可自由增刪，但不可與主站固定標籤重名。
 *   · 渲染與後端一律以 mergeEffectiveGroupTags() 合成有效標籤。
 */

export type ContentTagKind = 'site_primary' | 'group_angle';

export type ContentTagColorToken = 'teal' | 'rose' | 'indigo' | 'amber' | 'slate' | 'emerald';

export interface ContentTag {
  id: string;
  slug: string;
  label: string;
  kind: ContentTagKind;
  color_token: ContentTagColorToken;
  prompt_hint: string | null;
  archived: boolean;
  created_at: string;
}

/** 沒有 DB 字典時的離線後備（維持 UI 可渲染，不影響已存資料）。 */
export const FALLBACK_PRIMARY_TAGS: readonly string[] = ['美妝', '時尚', '生活', '醫美'] as const;

/** 分組切角推薦（GroupManagerSheet 快點）。 */
export const FALLBACK_GROUP_ANGLE_TAGS: readonly string[] = [
  '成分實測',
  '專櫃平替',
  '零成本習慣',
  '香港女生日常',
  '省錢生活',
  '學生暗瘡',
  '敏感肌護理',
  '職場通勤',
  '輕熟肌抗老',
] as const;

export const CONTENT_TAG_LABEL_MAX = 20;
export const CONTENT_GROUP_TAGS_MAX = 8;

export const TAG_COLOR_CLASS: Readonly<
  Record<ContentTagColorToken, { chip: string; locked: string; dot: string }>
> = {
  teal: {
    chip: 'border-teal-200 bg-teal-50 text-teal-700',
    locked: 'border-teal-200 bg-teal-600/10 text-teal-800',
    dot: 'bg-teal-500',
  },
  rose: {
    chip: 'border-rose-200 bg-rose-50 text-rose-700',
    locked: 'border-rose-200 bg-rose-600/10 text-rose-800',
    dot: 'bg-rose-500',
  },
  indigo: {
    chip: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    locked: 'border-indigo-200 bg-indigo-600/10 text-indigo-800',
    dot: 'bg-indigo-500',
  },
  amber: {
    chip: 'border-amber-200 bg-amber-50 text-amber-800',
    locked: 'border-amber-200 bg-amber-600/10 text-amber-900',
    dot: 'bg-amber-500',
  },
  slate: {
    chip: 'border-slate-200 bg-slate-50 text-slate-600',
    locked: 'border-slate-300 bg-slate-600/10 text-slate-700',
    dot: 'bg-slate-400',
  },
  emerald: {
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    locked: 'border-emerald-200 bg-emerald-600/10 text-emerald-800',
    dot: 'bg-emerald-500',
  },
};

/** 標籤色的穩定映射：先看字典 color_token，再依 label 雜湊落到固定色票。 */
const TAG_COLOR_ORDER: readonly ContentTagColorToken[] = ['teal', 'rose', 'indigo', 'amber', 'emerald', 'slate'];

export function tagColorToken(label: string, tags?: readonly Pick<ContentTag, 'label' | 'color_token'>[] | null): ContentTagColorToken {
  const found = (tags ?? []).find((tag) => tag.label === label);
  if (found && TAG_COLOR_CLASS[found.color_token]) return found.color_token;
  let hash = 0;
  for (const char of String(label || '')) hash = (hash * 31 + char.codePointAt(0)!) % 997;
  return TAG_COLOR_ORDER[hash % TAG_COLOR_ORDER.length];
}

export function tagChipClass(label: string, tags?: readonly Pick<ContentTag, 'label' | 'color_token'>[] | null): string {
  return TAG_COLOR_CLASS[tagColorToken(label, tags)].chip;
}

export function lockedTagClass(label: string, tags?: readonly Pick<ContentTag, 'label' | 'color_token'>[] | null): string {
  return TAG_COLOR_CLASS[tagColorToken(label, tags)].locked;
}

/**
 * 標籤文字正規化：全形轉半形、去開頭 #、收斂空白、去頭尾空白、長度上限 20 字。
 * 空白輸入回傳空字串（呼叫端據此忽略）。
 */
export function normalizeTagLabel(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(/^[#＃\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CONTENT_TAG_LABEL_MAX);
}

/** 批次正規化＋去重（大小寫不敏感、保留第一個寫法）並丟棄空字串。 */
export function normalizeTagList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const output: string[] = [];
  for (const item of raw) {
    const label = normalizeTagLabel(item);
    if (!label) continue;
    const key = label.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(label);
  }
  return output;
}

/** 輸入框一次貼上多個標籤：支援逗號、頓號、#、換行分隔。 */
export function parseTagInput(raw: unknown): string[] {
  return normalizeTagList(
    String(raw ?? '')
      .split(/[\s,，、;；#＃]+/)
      .filter(Boolean),
  );
}

export interface EffectiveGroupTags {
  /** 主站固定標籤（鎖定；可能為空字串＝尚未綁定主站） */
  primaryTag: string;
  /** 分組自訂標籤（已剔除主站標籤與重複項） */
  groupTags: string[];
  /** 渲染與 AI 使用的有效標籤：主站標籤永遠排第一 */
  effectiveTags: string[];
}

/**
 * 不變量 3：強制把主站固定標籤放第一位並鎖定，自動從 groupTags 剔除重複項。
 * 主站標籤為空時（未綁定主站）只回傳分組標籤；呼叫端應提示先綁定主站。
 */
export function mergeEffectiveGroupTags(
  sitePrimaryTag: unknown,
  groupTags: unknown,
): EffectiveGroupTags {
  const primaryTag = normalizeTagLabel(sitePrimaryTag);
  const primaryKey = primaryTag.toLocaleLowerCase();
  const cleaned: string[] = [];
  const seen = new Set<string>(primaryKey ? [primaryKey] : []);
  for (const label of normalizeTagList(groupTags)) {
    const key = label.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(label);
  }
  return {
    primaryTag,
    groupTags: cleaned.slice(0, CONTENT_GROUP_TAGS_MAX),
    effectiveTags: primaryTag ? [primaryTag, ...cleaned.slice(0, CONTENT_GROUP_TAGS_MAX)] : cleaned.slice(0, CONTENT_GROUP_TAGS_MAX),
  };
}

/**
 * 寫入前清洗分組標籤：丟棄與主站標籤重名、空字串、超長與重複項。
 * 後端 update_group 與前端表單共用同一規則，避免兩邊語義漂移。
 */
export function sanitizeGroupTags(sitePrimaryTag: unknown, rawGroupTags: unknown): string[] {
  return mergeEffectiveGroupTags(sitePrimaryTag, rawGroupTags).groupTags;
}

export interface ValidateGroupTagsResult {
  ok: boolean;
  tags: string[];
  error: string | null;
}

export function validateGroupTags(sitePrimaryTag: unknown, rawGroupTags: unknown): ValidateGroupTagsResult {
  const tags = sanitizeGroupTags(sitePrimaryTag, rawGroupTags);
  // 超過上限時 sanitize 會截斷，這裡要用原始輸入判斷使用者是否一次貼太多標籤，
  // 才能在表單上給出「最多 8 個」的明確提示，而不是靜默丟掉。
  const requested = normalizeTagList(rawGroupTags).filter((label) => {
    const primary = normalizeTagLabel(sitePrimaryTag).toLocaleLowerCase();
    return label.toLocaleLowerCase() !== primary;
  });
  if (requested.length > CONTENT_GROUP_TAGS_MAX) {
    return { ok: false, tags, error: `分組標籤最多 ${CONTENT_GROUP_TAGS_MAX} 個` };
  }
  return { ok: true, tags, error: null };
}

/** 推薦切角：排除已使用與與主站標籤重名者，最多回傳 limit 個。 */
export function recommendGroupTags(
  sitePrimaryTag: unknown,
  groupTags: unknown,
  options: {
    dictionary?: readonly string[];
    limit?: number;
  } = {},
): string[] {
  const merged = mergeEffectiveGroupTags(sitePrimaryTag, groupTags);
  const used = new Set(merged.effectiveTags.map((tag) => tag.toLocaleLowerCase()));
  const pool = options.dictionary && options.dictionary.length > 0
    ? options.dictionary
    : FALLBACK_GROUP_ANGLE_TAGS;
  const limit = options.limit ?? 6;
  const output: string[] = [];
  for (const label of normalizeTagList(pool)) {
    if (used.has(label.toLocaleLowerCase())) continue;
    output.push(label);
    if (output.length >= limit) break;
  }
  return output;
}

/** 後端與 UI 共用的「主站固定標籤顯示文字」。 */
export function primaryTagLabel(value: unknown): string {
  const label = normalizeTagLabel(value);
  return label || '未設定主站標籤';
}

/** 分組有效標籤的一行摘要（工作台矩陣列與 AI 預覽用）。 */
export function describeEffectiveTags(sitePrimaryTag: unknown, groupTags: unknown): string {
  const merged = mergeEffectiveGroupTags(sitePrimaryTag, groupTags);
  return merged.effectiveTags.length > 0 ? merged.effectiveTags.join(' + ') : '尚未設定標籤';
}

/** 由主站與分組標籤組合出 Stage 2 的 prompt 片段（後端與 UI 預覽共用）。 */
export function buildTagAngleInstruction(sitePrimaryTag: unknown, groupTags: unknown, siteName?: string | null): string {
  const merged = mergeEffectiveGroupTags(sitePrimaryTag, groupTags);
  if (merged.effectiveTags.length === 0) return '';
  const locked = merged.primaryTag || '主站固定標籤';
  const extras = merged.groupTags.length > 0 ? merged.groupTags.join('、') : '（無額外切角）';
  const site = (siteName ?? '').trim();
  return [
    `主站固定標籤（鎖定，不可改寫語義）：${locked}`,
    `本組內容切角：${extras}`,
    site ? `所屬主站：${site}` : '',
    '請以主站固定標籤為底色，套用分組切角的受眾、語氣與切入點改寫，但不得偏離主站標籤主題。',
  ]
    .filter(Boolean)
    .join('\n');
}
