import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dateOrderWarnings,
  gpRatioWarning,
  GP_RATIO_WARN_THRESHOLD,
} from '../src/lib/pitchingGuards.ts';
import { parseUserEditedFields, withUserEditedFields } from '../src/data/pitchingData.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('日期順序防呆');

check('交付日期早於簽約日期會警示', () => {
  const warnings = dateOrderWarnings({ signedDate: '2026-12-10', handoverDate: '2026-12-05' });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].field, 'handover_date');
  assert.equal(warnings[0].level, 'warning');
});

check('合約結束日早於開始日會警示', () => {
  const warnings = dateOrderWarnings({
    contractStartDate: '2027-03-01',
    contractEndDate: '2027-01-01',
  });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].field, 'contract_end_date');
});

check('簽約早於查詢只提示 info', () => {
  const warnings = dateOrderWarnings({ inquiryDate: '2026-12-10', signedDate: '2026-12-01' });
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].level, 'info');
});

check('正常順序不誤報', () => {
  const warnings = dateOrderWarnings({
    inquiryDate: '2026-12-01',
    signedDate: '2026-12-05',
    handoverDate: '2026-12-20',
    contractStartDate: '2026-12-05',
    contractEndDate: '2027-06-05',
  });
  assert.deepEqual(warnings, []);
});

check('缺日期或非法日期格式不報錯', () => {
  assert.deepEqual(dateOrderWarnings({}), []);
  // 非法格式的簽約日期被忽略，因此不會與交付日期比較。
  assert.deepEqual(dateOrderWarnings({ signedDate: '2026/12/10', handoverDate: '2026-12-05' }), []);
});

console.log('\nGP 紅線');

check('低於門檻會警示', () => {
  const warnings = gpRatioWarning(0.2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /20\.0%/);
  assert.match(warnings[0].message, new RegExp(String(Math.round(GP_RATIO_WARN_THRESHOLD * 100))));
});

check('剛好等於門檻不警示', () => {
  assert.deepEqual(gpRatioWarning(GP_RATIO_WARN_THRESHOLD), []);
});

check('高於門檻不警示', () => {
  assert.deepEqual(gpRatioWarning(0.55), []);
});

check('沒有收入或比率為 null 不警示', () => {
  assert.deepEqual(gpRatioWarning(null), []);
  assert.deepEqual(gpRatioWarning(undefined), []);
  assert.deepEqual(gpRatioWarning(Number.NaN), []);
});

console.log('\n協作者 BV');

check('BV 合計提示沿用 QuotationBvCard 的 isComplete', () => {
  const src = read('src/components/quotation/QuotationBvCard.tsx');
  assert.match(src, /isComplete/);
  assert.match(src, /isComplete \? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'/);
  assert.match(src, /協作者尚餘/);
});

console.log('\n人工鎖定');

check('合併新欄位並去重', () => {
  assert.deepEqual(withUserEditedFields(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);
});

check('空值起點也能合併', () => {
  assert.deepEqual(withUserEditedFields(undefined, ['display_name']), ['display_name']);
  assert.deepEqual(withUserEditedFields(null, []), []);
});

check('解析髒資料回空陣列', () => {
  assert.deepEqual(parseUserEditedFields(null), []);
  assert.deepEqual(parseUserEditedFields('not json'), []);
  assert.deepEqual(parseUserEditedFields({ a: 1 }), []);
});

check('解析字串 JSON 並去重', () => {
  assert.deepEqual(parseUserEditedFields('["a","a"," b "]'), ['a', 'b']);
});

check('非字串項目被過濾', () => {
  assert.deepEqual(parseUserEditedFields(['a', 1, null, 'b']), ['a', 'b']);
});

console.log('\n介面接線');

check('Pitching 詳情使用行內編輯', () => {
  const src = read('src/components/quotation/PitchingModule.tsx');
  assert.match(src, /InlineField/);
  assert.match(src, /commitField/);
  assert.match(src, /userEditedFields: withUserEditedFields/);
});

check('AI 套用會跳過人工欄位並記 AI 建議', () => {
  const src = read('src/components/quotation/PitchingModule.tsx');
  assert.match(src, /overwriteUserEdited/);
  assert.match(src, /aiSuggestedFields/);
  assert.match(src, /復原上次 AI 變更/);
});

check('⌘K 綁定與命令清單存在', () => {
  const src = read('src/components/quotation/PitchingModule.tsx');
  assert.match(src, /event\.key\.toLowerCase\(\) === 'k'/);
  assert.match(src, /PitchingCommandPalette/);
  assert.match(src, /id: 'open-quote'/);
  assert.match(src, /id: 'ai-fill'/);
});

check('防呆警示顯示在基本資訊頁', () => {
  const src = read('src/components/quotation/PitchingModule.tsx');
  assert.match(src, /guardWarnings/);
  assert.match(src, /dateOrderWarnings/);
  assert.match(src, /gpRatioWarning/);
});

console.log(`\n全部 ${passed} 項通過`);
