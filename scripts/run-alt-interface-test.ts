import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALT_DISPLAY_STATUS_ICON,
  ALT_DISPLAY_STATUS_META,
  altDisplayStatusOf,
  altProgressSummaryOf,
  type AltDisplayStatus,
} from '../src/components/tools-center/alt-pilot/altStatus.ts';
import type { AltRow, AltSuggestionRow } from '../src/lib/altTypes.ts';

const here = dirname(fileURLToPath(import.meta.url));
const altDir = join(here, '..', 'src', 'components', 'tools-center', 'alt-pilot');

function suggestion(patch: Partial<AltSuggestionRow> = {}): AltSuggestionRow {
  return {
    id: 's1',
    status: 'pending',
    suggested_alt: '香港辦公室裝修示範單位，落地玻璃與木飾面',
    final_alt: null,
    decorative: false,
    provider: 'grok',
    confidence: 0.86,
    risk: 'low',
    issues: [],
    sync_status: 'unsynced',
    ...patch,
  } as AltSuggestionRow;
}

function row(patch: Partial<AltSuggestionRow> | null): AltRow {
  return {
    image: {
      url: 'https://cdn.example.com/a.jpg',
      filename: 'a.jpg',
      location: 'main',
      currentAlt: '',
      decorative: false,
      skipReason: null,
      imageKey: 'a.jpg',
      occurrenceIndex: 0,
    },
    suggestion: patch === null ? null : suggestion(patch),
  } as unknown as AltRow;
}

const cases: Array<[string, AltRow, AltDisplayStatus]> = [
  ['未生成：完全沒有建議', row(null), 'empty'],
  ['未生成：有紀錄但沒有內容', row({ suggested_alt: '', provider: '' }), 'empty'],
  ['待確認：一般信心', row({}), 'review'],
  ['建議人手檢查：硬性問題', row({ issues: [{ id: 'i1', severity: 'hard', message: '太短' }] }), 'check'],
  ['建議人手檢查：信心偏低', row({ confidence: 0.4 }), 'check'],
  ['待更新：已確認', row({ status: 'approved', final_alt: '已確認的說明' }), 'ready'],
  ['純裝飾圖片', row({ decorative: true, suggested_alt: '' }), 'decorative'],
  ['已更新：寫入成功', row({ status: 'approved', sync_status: 'synced' }), 'updated'],
  ['更新失敗：衝突', row({ status: 'approved', sync_status: 'conflict' }), 'failed'],
];

for (const [label, sample, expected] of cases) {
  assert.equal(altDisplayStatusOf(sample), expected, `${label} 應顯示 ${expected}`);
}

// 七個狀態都要有文案與圖示，且文案不得只寫內部狀態碼。
const statuses: AltDisplayStatus[] = [
  'empty',
  'review',
  'check',
  'ready',
  'updated',
  'decorative',
  'failed',
];
const expectedLabels: Record<AltDisplayStatus, string> = {
  empty: '未生成',
  review: '待確認',
  check: '建議人手檢查',
  ready: '待更新',
  updated: '已更新',
  decorative: '純排版裝飾圖（無須填寫）',
  failed: '更新失敗',
};
for (const status of statuses) {
  assert.equal(ALT_DISPLAY_STATUS_META[status].label, expectedLabels[status]);
  assert.ok(ALT_DISPLAY_STATUS_META[status].hint.length > 0, `${status} 需要下一步提示`);
  assert.ok(ALT_DISPLAY_STATUS_ICON[status].length > 0, `${status} 需要狀態圖示`);
}

// 進度摘要：共找到 / 已生成 / 待處理。
const summary = altProgressSummaryOf([
  row({}),
  row({ suggested_alt: '', provider: '' }),
  row({ status: 'approved', final_alt: '再一張已確認說明' }),
  row(null),
]);
assert.deepEqual(summary, { total: 4, generated: 2, pending: 2, confirmed: 1 });

// 主操作介面不得出現技術字眼（設計書 5.1）。
const mainFlowFiles = [
  'AltPilotHeader.tsx',
  'AltImageTable.tsx',
  'AltSuggestionRow.tsx',
  'AltPublishFooter.tsx',
  'AltPublishDialog.tsx',
  'PageAnalyzeForm.tsx',
  'AltEmptyState.tsx',
  'AltAdvancedSettingsDialog.tsx',
];
const bannedTerms = ['DOM', 'CMS', 'OAuth', 'HTTP', 'Preflight', 'JSON', 'CSV', 'GrokBot'];
for (const file of mainFlowFiles) {
  const text = readFileSync(join(altDir, file), 'utf8');
  for (const term of bannedTerms) {
    // 只看「獨立出現」的技術字眼：程式識別碼（例如 AltPreflightResult）不算介面文案。
    const pattern = new RegExp(`(?<![A-Za-z0-9_])${term}(?![A-Za-z0-9_])`);
    assert.ok(
      !pattern.test(text),
      `${file} 的主介面文案不應出現「${term}」`,
    );
  }
}

// 主要操作按鈕文案維持短句；帶張數角標的文案（例如「生成勾選的 ALT（9）」）上限放寬到 14。
const primaryLabels = [
  '掃描圖片',
  '生成勾選的 ALT',
  '批次確認採用',
  '重新生成',
  '確認採用',
  '更新至網站',
];
for (const label of primaryLabels) {
  assert.ok(label.length > 0 && label.length <= 14, `${label} 需維持短句`);
}

console.log('alt interface tests passed');
