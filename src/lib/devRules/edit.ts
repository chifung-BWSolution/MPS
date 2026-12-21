import { DEV_RULE_SCOPES, DEV_RULE_TYPES } from './types';

/** Fields a colleague can type when adding or editing a rule. */
export interface DevRuleDraft {
  type: string;
  scope: string;
  title: string;
  body: string;
  sourceName: string;
  sourceUrl: string;
  isRequired: boolean;
  howTo: string;
}

/** A rule row stored in `dev_rules`. `id` is the database key; `slug` stays stable. */
export interface DevRuleRecord {
  id: string;
  slug: string;
  type: string;
  scope: string;
  title: string;
  body: string;
  sourceName: string;
  sourceUrl: string;
  sortIndex: number;
  isRequired: boolean;
  howTo: string;
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,80}$/;

export function normalizeDevRuleDraft(draft: DevRuleDraft): DevRuleDraft {
  return {
    type: draft.type.trim(),
    scope: draft.scope.trim(),
    title: draft.title.trim(),
    body: draft.body.trim(),
    sourceName: draft.sourceName.trim(),
    sourceUrl: draft.sourceUrl.trim(),
    isRequired: Boolean(draft.isRequired),
    howTo: draft.howTo.trim(),
  };
}

/** Returns a Traditional Chinese message, or null when the draft can be saved. */
export function validateDevRuleDraft(draft: DevRuleDraft): string | null {
  const value = normalizeDevRuleDraft(draft);
  if (!DEV_RULE_TYPES.some((item) => item.id === value.type)) return '請選擇開發類型';
  if (!DEV_RULE_SCOPES.some((item) => item.id === value.scope)) return '請選擇範圍';
  if (!value.title) return '請輸入標題';
  if (value.title.length > 200) return '標題請保持在 200 字以內';
  if (value.body.length <= 20) return '內文請寫清楚，至少要超過 20 字';
  if (value.body.length > 8000) return '內文請保持在 8000 字以內';
  if (value.howTo.length <= 20) return '怎樣做到請寫清楚，至少要超過 20 字';
  if (value.howTo.length > 8000) return '怎樣做到請保持在 8000 字以內';
  if (!value.sourceName) return '請輸入來源名稱';
  if (value.sourceName.length > 200) return '來源名稱請保持在 200 字以內';
  if (!/^https:\/\//.test(value.sourceUrl)) return '來源連結須以 https:// 開頭';
  if (value.sourceUrl.length > 2000) return '來源連結太長';
  return null;
}

/** New rows get a random slug. Seeded rows keep the id from the code catalog. */
export function newDevRuleSlug(): string {
  const slug = crypto.randomUUID();
  if (!SLUG_PATTERN.test(slug)) throw new Error('產生規則識別碼失敗');
  return slug;
}
