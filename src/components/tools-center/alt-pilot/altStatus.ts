import type { AltRow, AltSuggestionRow } from '@/lib/altTypes.ts';
import { displayAlt, hasGeneratedAlt } from './AltPilotUtils.ts';

/**
 * 營運人員看到的圖片狀態（對應設計書 4.2 的七個狀態）。
 * 這一層只做「翻譯」：把資料庫的 status / sync_status / risk 收斂成營運看得懂的說法，
 * 不改變任何寫入流程。
 */
export type AltDisplayStatus =
  | 'empty'
  | 'review'
  | 'check'
  | 'ready'
  | 'updated'
  | 'decorative'
  | 'failed';

export interface AltDisplayStatusMeta {
  label: string;
  /** 表格列裡的一行版本；長標籤會把狀態列擠成兩三行。 */
  shortLabel: string;
  /** 員工人手處理時要看的下一步。 */
  hint: string;
  className: string;
}

export const ALT_DISPLAY_STATUS_META: Record<AltDisplayStatus, AltDisplayStatusMeta> = {
  empty: {
    label: '未生成',
    shortLabel: '未生成',
    hint: '尚未有 ALT，請按「重新生成」或上方「生成勾選的 ALT」。',
    className: 'border-slate-200 bg-slate-50 text-slate-600',
  },
  review: {
    label: '待確認',
    shortLabel: '待確認',
    hint: '系統已生成 ALT，請確認後按「確認採用」。',
    className: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  check: {
    label: '建議人手檢查',
    shortLabel: '需人手檢查',
    hint: '這張圖片的判斷信心較低，請先看圖再決定是否採用。',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  ready: {
    label: '待更新',
    shortLabel: '待更新',
    hint: '已確認，等待按右下角「更新至網站」。',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  updated: {
    label: '已更新',
    shortLabel: '已更新',
    hint: '已成功寫入網站。',
    className: 'border-emerald-200 bg-white text-emerald-700',
  },
  decorative: {
    label: '純排版裝飾圖（無須填寫）',
    shortLabel: '純裝飾圖',
    hint: '這類圖示不需要 ALT，更新時會留空。',
    className: 'border-slate-200 bg-white text-slate-500',
  },
  failed: {
    label: '更新失敗',
    shortLabel: '更新失敗',
    hint: '自動更新未成功，請下載未完成清單並以人手貼上。',
    className: 'border-rose-200 bg-rose-50 text-rose-700',
  },
};

export const ALT_DISPLAY_STATUS_ICON: Record<AltDisplayStatus, string> = {
  empty: '⚪',
  review: '🔵',
  check: '🟡',
  ready: '🟢',
  updated: '✅',
  decorative: '⚪',
  failed: '🔴',
};

const LOW_CONFIDENCE = 0.55;

function hasHardIssue(suggestion: AltSuggestionRow): boolean {
  return suggestion.issues.some((issue) => issue.severity === 'hard');
}

export function altDisplayStatusOf(row: AltRow): AltDisplayStatus {
  const suggestion = row.suggestion;
  if (!suggestion) return 'empty';

  if (suggestion.sync_status === 'synced') return 'updated';
  if (suggestion.sync_status === 'failed' || suggestion.sync_status === 'conflict') return 'failed';

  if (suggestion.decorative) {
    return suggestion.status === 'approved' ? 'ready' : 'decorative';
  }

  if (!hasGeneratedAlt(suggestion) || !displayAlt(suggestion)) {
    // 生成失敗且沒有內容時，對營運來說就是「未生成」，只是要多按一次重新生成。
    return 'empty';
  }

  if (suggestion.status === 'rejected') return 'empty';

  if (suggestion.status === 'approved' || suggestion.status === 'exported') return 'ready';

  if (hasHardIssue(suggestion) || suggestion.risk === 'high') return 'check';
  if (suggestion.confidence > 0 && suggestion.confidence < LOW_CONFIDENCE) return 'check';

  return 'review';
}

export interface AltProgressSummary {
  total: number;
  generated: number;
  pending: number;
  confirmed: number;
}

export function altProgressSummaryOf(rows: AltRow[]): AltProgressSummary {
  let generated = 0;
  let confirmed = 0;
  for (const row of rows) {
    const suggestion = row.suggestion;
    if (!suggestion) continue;
    if (hasGeneratedAlt(suggestion) || suggestion.decorative) generated += 1;
    if (suggestion.status === 'approved' || suggestion.sync_status === 'synced') confirmed += 1;
  }
  return {
    total: rows.length,
    generated,
    pending: Math.max(0, rows.length - generated),
    confirmed,
  };
}
