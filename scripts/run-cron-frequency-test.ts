/**
 * 定時任務呼叫頻率分類 · 純函式自測
 * 執行：node scripts/run-cron-frequency-test.ts
 */

import assert from 'node:assert/strict';
import { classifyCronFrequency } from '../src/lib/cronFrequency.ts';

const from = new Date('2026-12-21T00:00:00.000Z');

const cases: Array<[string, string]> = [
  ['* * * * *', 'under_1d'],
  ['*/2 * * * *', 'under_1d'],
  ['*/5 * * * *', 'under_1d'],
  ['0 * * * *', 'under_1d'],
  ['15 * * * *', 'under_1d'],
  ['0 1,7 * * *', 'under_1d'],
  ['0 1,6,11 * * *', 'under_1d'],
  ['*/2 * * * 1-5', 'under_1d'],
  ['10 16 * * *', '1_to_7d'],
  ['0 22 * * *', '1_to_7d'],
  ['0 0 * * 1-5', '1_to_7d'],
  ['0 22 * * 0', '1_to_7d'],
  ['0 1 * * 1', '1_to_7d'],
  ['20 18 * * *', '1_to_7d'],
  ['0 0 1 * *', 'over_7d'],
  ['0 0 1,15 * *', 'over_7d'],
  ['0 0 1 1 *', 'over_7d'],
  ['', 'unknown'],
  ['not a cron', 'unknown'],
];

for (const [expression, expected] of cases) {
  assert.equal(classifyCronFrequency(expression, from), expected, expression || '(empty)');
}

console.log(`classifyCronFrequency: ${cases.length} cases passed`);
