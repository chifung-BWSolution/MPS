import assert from 'node:assert/strict';
import {
  DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH,
  dayReportOutputCoreIsComplete,
  normalizeDayReportOutputType,
  parseDayReportOutput,
  serializeDayReportOutput,
} from '../src/lib/dayReportOutput.ts';

const parsed = parseDayReportOutput({
  type: ' 海報 ',
  quantity: 1,
  status: '最終稿',
  files: [],
});
assert.equal(parsed.type, '海報');
assert.equal(dayReportOutputCoreIsComplete(parsed), true);
assert.equal(serializeDayReportOutput(parsed)?.type, '海報');

assert.equal(parseDayReportOutput({ type: '設計', quantity: 2, status: '已完成初稿' }).type, '設計');
assert.equal(parseDayReportOutput({ type: '   ', quantity: 1, status: '最終稿' }).type, '');
assert.equal(
  parseDayReportOutput({ type: '名'.repeat(DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH + 1), quantity: 1, status: '最終稿' }).type,
  '',
);
assert.equal(normalizeDayReportOutputType(' 簡報 '), '簡報');
assert.equal(serializeDayReportOutput({ type: '', quantity: null, status: '', files: [] }), null);

console.log('day report output type: ok');
