/**
 * SEO 雷達 · 關鍵字庫的複製／匯出（純函式）
 *
 * 設計原則：
 *   - 除了 `downloadCsv`（DOM 副作用）以外都不碰瀏覽器 API，可在 Node 直接測
 *   - 來源顯示文字由呼叫端注入（`sourceLabel`），避免 lib 依賴 React hook
 */

import { formatNumber, formatZoneDate } from './contentFormat.ts';
import type { ContentKeyword } from './contentTypes.ts';

export type KeywordSourceFilter = 'all' | ContentKeyword['source'];

/** 依來源篩選；'all' 回傳新陣列，不改動輸入 */
export function filterKeywordsBySource(
  keywords: readonly ContentKeyword[],
  filter: KeywordSourceFilter,
): ContentKeyword[] {
  const rows = [...keywords];
  if (filter === 'all') return rows;
  return rows.filter((keyword) => keyword.source === filter);
}

/**
 * 複製用文字：一行一個「顯示詞」，以 normalized_keyword 去重、保留原順序。
 * 空白詞會被略過。
 */
export function formatKeywordsForCopy(keywords: readonly ContentKeyword[]): string {
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const keyword of keywords) {
    const display = String(keyword.keyword ?? '').trim();
    if (!display) continue;

    const dedupeKey = String(keyword.normalized_keyword ?? display)
      .trim()
      .toLowerCase();
    if (!dedupeKey || seen.has(dedupeKey)) continue;

    seen.add(dedupeKey);
    lines.push(display);
  }

  return lines.join('\n');
}

const CSV_HEADERS = ['關鍵字', '來源', '搜尋量', '目前排名', '建立日期'] as const;

/** CSV 欄位跳脫：含逗號／引號／換行時用雙引號包住，內部引號加倍 */
export function escapeCsvField(value: string): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * 匯出 CSV（UTF-8 BOM + CRLF，Excel 開啟中文不亂碼）。
 * `sourceLabel` 由呼叫端提供（例如 `keywordSourceLabel`），讓 lib 保持純淨。
 */
export function keywordsToCsv(
  keywords: readonly ContentKeyword[],
  sourceLabel: (source: string | null | undefined) => string = (source) => String(source ?? ''),
): string {
  const lines: string[] = [CSV_HEADERS.join(',')];

  for (const keyword of keywords) {
    const row = [
      escapeCsvField(String(keyword.keyword ?? '').trim()),
      escapeCsvField(sourceLabel(keyword.source)),
      escapeCsvField(keyword.search_volume == null ? '' : formatNumber(keyword.search_volume)),
      escapeCsvField(keyword.current_ranking == null ? '' : String(keyword.current_ranking)),
      escapeCsvField(formatZoneDate(keyword.created_at)),
    ];
    lines.push(row.join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** 檔名安全化：只留中英數與 -_，空白轉- */
export function csvFileName(siteName: string | null, today: string): string {
  const base = String(siteName ?? 'keywords')
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${base || 'keywords'}-keywords-${today}.csv`;
}

/** 觸發瀏覽器下載；在非瀏覽器環境（Node 測試）直接略過 */
export function downloadCsv(filename: string, csv: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
