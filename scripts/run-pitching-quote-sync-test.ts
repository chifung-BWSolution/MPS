import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  eventQuoteFinancials,
  webQuoteFinancials,
  withGp,
} from '../src/lib/pitchingQuoteFinancials.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('活動報價財務');

const baseEvent = {
  items: [
    { category: '佈置', name: '背板', description: '', price: 100, cost: 40 },
    { category: '人手', name: '工作人員', description: '', price: 200, cost: 60 },
  ],
  discount_enabled: false,
  discount_type: 'percent' as const,
  discount_value: 0,
};

check('收入 = 總價，支出 = 細項成本加總', () => {
  const f = eventQuoteFinancials(baseEvent);
  assert.equal(f.income, 300);
  assert.equal(f.expense, 100);
  assert.equal(f.gp, 200);
  assert.equal(f.ratio, 0.6667);
});

check('百分比折扣反映在收入', () => {
  const f = eventQuoteFinancials({ ...baseEvent, discount_enabled: true, discount_value: 10 });
  assert.equal(f.income, 270);
  assert.equal(f.expense, 100);
  assert.equal(f.gp, 170);
});

check('定額折扣反映在收入', () => {
  const f = eventQuoteFinancials({
    ...baseEvent,
    discount_enabled: true,
    discount_type: 'amount',
    discount_value: 50,
  });
  assert.equal(f.income, 250);
});

check('沒有成本欄位時支出為 0', () => {
  const f = eventQuoteFinancials({
    items: [{ category: '', name: 'A', description: '', price: 500 }],
    discount_enabled: false,
    discount_type: 'percent',
    discount_value: 0,
  });
  assert.equal(f.expense, 0);
  assert.equal(f.gp, 500);
  assert.equal(f.ratio, 1);
});

check('空項目回全 0 且比率為 null', () => {
  const f = eventQuoteFinancials({
    items: [],
    discount_enabled: false,
    discount_type: 'percent',
    discount_value: 0,
  });
  assert.deepEqual(f, { income: 0, expense: 0, gp: 0, ratio: null });
});

console.log('\n開發報價財務');

check('優先用 total 欄位，支出用細項成本', () => {
  const f = webQuoteFinancials({
    total: 1000,
    items: [
      { title: '設計', bullets: '', price: 600, cost: 300 },
      { title: '開發', bullets: '', price: 400, cost: 200 },
    ],
  });
  assert.equal(f.income, 1000);
  assert.equal(f.expense, 500);
  assert.equal(f.gp, 500);
  assert.equal(f.ratio, 0.5);
});

check('沒有 total 時用細項價格加總', () => {
  const f = webQuoteFinancials({
    total: 0,
    items: [
      { title: 'A', bullets: '', price: 300 },
      { title: 'B', bullets: '', price: 200 },
    ],
  });
  assert.equal(f.income, 500);
});

console.log('\n邊界');

check('收入為 0 時比率為 null，不出現 NaN', () => {
  const f = withGp(0, 0);
  assert.equal(f.ratio, null);
  assert.equal(Number.isNaN(f.gp), false);
});

check('負 GP 保留負值', () => {
  const f = withGp(1000, 1300);
  assert.equal(f.gp, -300);
  assert.equal(f.ratio, -0.3);
});

check('小數運算四捨五入到分', () => {
  const f = withGp(0.1 + 0.2, 0);
  assert.equal(f.income, 0.3);
});

console.log('\n接線');

check('報價儲存後會觸發 Pitching 財務同步', () => {
  const eventTool = read('src/components/tools-center/quote-event/QuoteEventTool.tsx');
  const webTool = read('src/components/tools-center/quote-web/QuoteWebTool.tsx');
  assert.match(eventTool, /syncPitchingQuoteFinancials\(saved\.project_id/);
  assert.match(webTool, /syncPitchingQuoteFinancials\(saved\.project_id/);
  assert.match(eventTool, /kind: 'event'/);
  assert.match(webTool, /kind: 'web'/);
});

check('同步失敗不吞掉報價儲存結果', () => {
  const eventTool = read('src/components/tools-center/quote-event/QuoteEventTool.tsx');
  assert.match(eventTool, /財務同步失敗/);
  assert.match(eventTool, /return saved;/);
});

check('人工支出不被報價成本覆蓋', () => {
  const sync = read('src/lib/pitchingQuoteSync.ts');
  assert.match(sync, /item\.source !== 'quote'/);
  assert.match(sync, /報價內部成本/);
});

console.log(`\n全部 ${passed} 項通過`);
