import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAY_REPORT_PROGRESS_LEVELS,
  DAY_REPORT_WORK_URGENCIES,
  dayReportWorkloadSummary,
  parseDayReportProgressLevel,
  parseDayReportWorkUrgency,
  progressLevelButtonLabel,
  workUrgencyButtonLabel,
} from '../src/lib/dayReportWorkload.ts';

assert.deepEqual(DAY_REPORT_PROGRESS_LEVELS.map((item) => progressLevelButtonLabel(item.level)), [
  '1 有明顯阻滯',
  '2 有問題,有機會解決',
  '3 一般，按計劃進行',
  '4 大致順利',
  '5 非常順利',
]);

assert.deepEqual(DAY_REPORT_WORK_URGENCIES.map((item) => workUrgencyButtonLabel(item.id)), [
  '不相關',
  '正常排期',
  '少急 - 3-4天要輸出 x2',
  '好急 - 3天內輸出 x2.5',
  '特急 - 要1-2天輸出 x3',
]);

assert.deepEqual(DAY_REPORT_WORK_URGENCIES.map((item) => item.multiplier), [1, 1, 2, 2.5, 3]);
assert.equal(parseDayReportProgressLevel(3), 3);
assert.equal(parseDayReportProgressLevel('5'), 5);
assert.equal(parseDayReportProgressLevel(0), null);
assert.equal(parseDayReportProgressLevel(6), null);
assert.equal(parseDayReportWorkUrgency('urgent'), 'urgent');
assert.equal(parseDayReportWorkUrgency('x3'), null);
assert.equal(
  dayReportWorkloadSummary(4, 'critical'),
  '進度 4 大致順利 · 特急 - 要1-2天輸出 x3',
);
assert.equal(dayReportWorkloadSummary(null, null), '');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migration = readFileSync(
  join(root, 'supabase/migrations/20261215035638_day_report_entry_progress_urgency.sql'),
  'utf8',
);
assert.match(migration, /ADD COLUMN IF NOT EXISTS progress_level smallint/);
assert.match(migration, /ADD COLUMN IF NOT EXISTS work_urgency text/);
assert.match(migration, /urgency_multiplier numeric\(3,1\)/);
assert.match(migration, /WHEN 'slight' THEN 2/);
assert.match(migration, /WHEN 'urgent' THEN 2\.5/);
assert.match(migration, /WHEN 'critical' THEN 3/);
assert.match(migration, /progress_level, work_urgency/);

const page = readFileSync(join(root, 'src/components/day-report/SubmitReportPage.tsx'), 'utf8');
const formTail = page.slice(page.indexOf('成果證明（選填）'));
const progressAt = formTail.indexOf('項目進度程度');
const urgencyAt = formTail.indexOf('工作迫切性');
const aiAt = formTail.indexOf('AI 工具');
assert.ok(progressAt > 0 && urgencyAt > progressAt && aiAt > urgencyAt);

console.log('day report workload: ok');
