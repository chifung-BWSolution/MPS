/**
 * ALT 表格的生成／批准按鈕狀態。
 * 未生成、已勾選可重跑、已勾選可批准必須分開，避免「填入選取」在沒有建議 ALT 時亮起。
 */

import type { AltRow } from './altTypes.ts';

export function isRowUngenerated(row: AltRow): boolean {
  if (row.image.skipReason) return false;
  const suggestion = row.suggestion;
  if (!suggestion) return true;
  if (suggestion.status === 'approved' || suggestion.status === 'rejected') return false;
  if (suggestion.status === 'failed') return true;
  if (suggestion.status !== 'pending') return false;
  if (suggestion.decorative) return false;
  if ((suggestion.provider || '').trim()) return false;
  return !(suggestion.suggested_alt || suggestion.final_alt || '').trim();
}

export function isRowSelectedToGenerate(row: AltRow, selected: ReadonlySet<string>): boolean {
  const identity = row.image.imageKey || row.image.url;
  if (!identity || !selected.has(identity)) return false;
  if (row.image.skipReason) return false;
  if (row.suggestion?.status === 'approved' || row.suggestion?.status === 'rejected') return false;
  return true;
}

export function isRowSelectedApprovable(row: AltRow, selected: ReadonlySet<string>): boolean {
  const identity = row.image.imageKey || row.image.url;
  if (!identity || !selected.has(identity)) return false;
  const suggestion = row.suggestion;
  if (!suggestion) return false;
  if (row.image.skipReason) return false;
  if (suggestion.status === 'approved' || suggestion.status === 'rejected' || suggestion.status === 'failed') {
    return false;
  }
  if (suggestion.issues.some((issue) => issue.severity === 'hard')) return false;
  if (suggestion.decorative) return true;
  return Boolean((suggestion.final_alt || suggestion.suggested_alt || '').trim());
}

export function approvableIdentitiesAfterGenerate(
  suggestions: readonly {
    image_key?: string;
    image_url?: string;
    status?: string;
    decorative?: boolean;
    suggested_alt?: string;
    final_alt?: string;
    issues?: readonly { severity?: string }[];
  }[],
): string[] {
  const ids: string[] = [];
  for (const suggestion of suggestions) {
    if (suggestion.status === 'failed' || suggestion.status === 'rejected' || suggestion.status === 'approved') {
      continue;
    }
    if ((suggestion.issues || []).some((issue) => issue.severity === 'hard')) continue;
    const identity = suggestion.image_key || suggestion.image_url || '';
    if (!identity) continue;
    if (suggestion.decorative || (suggestion.final_alt || suggestion.suggested_alt || '').trim()) {
      ids.push(identity);
    }
  }
  return ids;
}

export function shopifyOAuthButtonVisible(
  status: { shopify_oauth_configured?: boolean } | null | undefined,
): boolean {
  return status?.shopify_oauth_configured === true;
}

/** 把尚未寫進 ALT 的外部熱搜詞接在句子後面，方便主表格一鍵融入。 */
export function weaveKeywordIntoAlt(alt: string, keyword: string): string {
  const cleanKeyword = keyword.trim();
  const cleanAlt = alt.trim();
  if (!cleanKeyword) return cleanAlt.slice(0, 125);
  if (!cleanAlt) return cleanKeyword.slice(0, 125);
  if (cleanAlt.includes(cleanKeyword)) return cleanAlt.slice(0, 125);
  return `${cleanAlt}${cleanKeyword}`.slice(0, 125);
}
