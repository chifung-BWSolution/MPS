import assert from 'node:assert/strict';
import {
  normalizePitchingAiFill,
  normalizePitchingAiField,
  normalizePitchingAiLineItem,
  summarizeAiLineItems,
  emptyPitchingAiFill,
} from '../src/lib/pitchingAiFill.ts';
import { buildPriceHints } from '../src/lib/pitchingPriceHints.ts';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('歷史價格區間');

check('同分組取最低／中位／最高與樣本數', () => {
  const hints = buildPriceHints([
    { name: '背板', category: '場地佈置', price: 5000 },
    { name: '背板', category: '場地佈置', price: 8000 },
    { name: '背板', category: '場地佈置', price: 6500 },
  ]);
  assert.equal(hints.length, 1);
  assert.deepEqual(hints[0], {
    name: '背板',
    category: '場地佈置',
    min: 5000,
    median: 6500,
    max: 8000,
    sample: 3,
  });
});

check('偶數樣本取中間兩者平均', () => {
  const [hint] = buildPriceHints([
    { name: '攝影', price: 4000 },
    { name: '攝影', price: 6000 },
  ]);
  assert.equal(hint.median, 5000);
});

check('名稱大小寫與空白視為同一項', () => {
  const hints = buildPriceHints([
    { name: 'Backdrop', price: 5000 },
    { name: '  backdrop ', price: 7000 },
  ]);
  assert.equal(hints.length, 1);
  assert.equal(hints[0].sample, 2);
});

check('樣本不足預設門檻的組別被丟棄', () => {
  const hints = buildPriceHints([{ name: '只出現一次', price: 999 }]);
  assert.deepEqual(hints, []);
});

check('門檻可調整', () => {
  const hints = buildPriceHints([{ name: '只出現一次', price: 999 }], { minSamples: 1 });
  assert.equal(hints.length, 1);
});

check('無效價格與空名稱被過濾，不報錯', () => {
  const hints = buildPriceHints([
    { name: '', price: 100 },
    { name: 'A', price: 0 },
    { name: 'A', price: -5 },
    { name: 'A', price: Number.NaN },
  ]);
  assert.deepEqual(hints, []);
});

check('按樣本數排序並限制輸出組數', () => {
  const samples = [
    ...Array.from({ length: 5 }, () => ({ name: 'A', price: 100 })),
    ...Array.from({ length: 3 }, () => ({ name: 'B', price: 200 })),
    ...Array.from({ length: 2 }, () => ({ name: 'C', price: 300 })),
  ];
  const hints = buildPriceHints(samples, { maxItems: 2 });
  assert.deepEqual(
    hints.map((hint) => hint.name),
    ['A', 'B'],
  );
});

console.log('\nAI 輸出守衛');

check('只接受白名單欄位', () => {
  assert.equal(normalizePitchingAiField('display_name', { value: '測試', confidence: 'high' })?.value, '測試');
  assert.equal(normalizePitchingAiField('hack_field', { value: 'x' }), null);
});

check('日期欄位格式不對就丟棄', () => {
  assert.equal(normalizePitchingAiField('handover_date', { value: '2026/12/13' }), null);
  assert.equal(normalizePitchingAiField('handover_date', { value: '2026-12-13' })?.value, '2026-12-13');
});

check('信心度非法值回 low', () => {
  assert.equal(normalizePitchingAiField('phone', { value: '9123', confidence: 'sure' })?.confidence, 'low');
});

check('空字串欄位不保留', () => {
  assert.equal(normalizePitchingAiField('email', { value: '   ' }), null);
});

check('報價項目守住基本形狀', () => {
  const item = normalizePitchingAiLineItem({
    name: ' 禮品盒 ',
    quantity: 0,
    unit_price: 85.4,
    est_unit_cost: 40.6,
    status: 'needs_confirmation',
  });
  assert.equal(item?.name, '禮品盒');
  assert.equal(item?.quantity, 1);
  assert.equal(item?.unit_price, 85);
  assert.equal(item?.est_unit_cost, 41);
  assert.equal(item?.status, 'needs_confirmation');
});

check('沒有名稱的項目被丟棄', () => {
  assert.equal(normalizePitchingAiLineItem({ quantity: 2, unit_price: 10 }), null);
});

check('小計由前端重算，不採用 LLM 的 estimated_summary', () => {
  const result = normalizePitchingAiFill({
    pitching_fields: { display_name: { value: '提案', confidence: 'high' } },
    quotation_draft: {
      currency: 'HKD',
      line_items: [
        { name: 'A', quantity: 2, unit_price: 100, est_unit_cost: 40 },
        { name: 'B', quantity: 1, unit_price: 50, est_unit_cost: 20 },
      ],
      estimated_summary: { est_income: 999999, est_expense: 0, est_gp: 0, est_gp_ratio: 1 },
    },
    validation_warnings: [{ field: 'handover_date', level: 'warning', message: '交期太短' }],
  });
  assert.equal(result.quotation_draft.estimated_summary.est_income, 250);
  assert.equal(result.quotation_draft.estimated_summary.est_expense, 100);
  assert.equal(result.quotation_draft.estimated_summary.est_gp, 150);
  assert.equal(result.quotation_draft.estimated_summary.est_gp_ratio, 0.6);
  assert.equal(result.validation_warnings.length, 1);
});

check('骯髒輸入回空結構，不拋錯', () => {
  for (const bad of [null, undefined, 'string', 42, []]) {
    const result = normalizePitchingAiFill(bad);
    assert.deepEqual(result, emptyPitchingAiFill());
  }
});

check('warnings 非法 level 回 info、上限 10 條', () => {
  const result = normalizePitchingAiFill({
    validation_warnings: [
      { level: 'fatal', message: 'x' },
      ...Array.from({ length: 15 }, () => ({ level: 'warning', message: 'w' })),
    ],
  });
  assert.equal(result.validation_warnings.length, 10);
  assert.equal(result.validation_warnings[0].level, 'info');
});

check('summarizeAiLineItems 空陣列回全 0', () => {
  assert.deepEqual(summarizeAiLineItems([]), {
    est_income: 0,
    est_expense: 0,
    est_gp: 0,
    est_gp_ratio: 0,
  });
});

console.log(`\n全部 ${passed} 項通過`);
