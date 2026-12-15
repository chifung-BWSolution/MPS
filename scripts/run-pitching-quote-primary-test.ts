import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickPrimaryQuote } from '../src/lib/pitchingQuotePrimary.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

/** 清單假設已按更新時間新到舊排好。 */
const quotes = [
  { kind: 'event', id: 'e-new', updatedAt: '2026-12-12T10:00:00Z' },
  { kind: 'web', id: 'w-mid', updatedAt: '2026-12-11T10:00:00Z' },
  { kind: 'event', id: 'e-old', updatedAt: '2026-12-10T10:00:00Z' },
];

console.log('主要報價選擇');

check('空清單回 null', () => {
  assert.equal(pickPrimaryQuote([]), null);
  assert.equal(pickPrimaryQuote([], { kind: 'event', id: 'e-new' }), null);
});

check('未指定時取最新一筆', () => {
  assert.equal(pickPrimaryQuote(quotes)?.id, 'e-new');
  assert.equal(pickPrimaryQuote(quotes, null)?.id, 'e-new');
});

check('指定的報價存在就用它，即使不是最新', () => {
  assert.equal(pickPrimaryQuote(quotes, { kind: 'event', id: 'e-old' })?.id, 'e-old');
  assert.equal(pickPrimaryQuote(quotes, { kind: 'web', id: 'w-mid' })?.id, 'w-mid');
});

check('指定的報價已刪除時回落最新一筆', () => {
  assert.equal(pickPrimaryQuote(quotes, { kind: 'event', id: 'e-missing' })?.id, 'e-new');
});

check('id 相同但 kind 不符時不誤配', () => {
  const sameId = [
    { kind: 'event', id: 'same' },
    { kind: 'web', id: 'same' },
  ];
  assert.equal(pickPrimaryQuote(sameId, { kind: 'web', id: 'same' })?.kind, 'web');
  assert.equal(pickPrimaryQuote(sameId, { kind: 'event', id: 'same' })?.kind, 'event');
  // 指向不存在的 kind 組合時回落第一筆
  assert.equal(pickPrimaryQuote(sameId, { kind: 'web', id: 'other' })?.kind, 'event');
});

check('不修改傳入的清單，回傳原物件', () => {
  const input = [...quotes];
  const snapshot = JSON.stringify(input);
  const picked = pickPrimaryQuote(input, { kind: 'web', id: 'w-mid' });
  assert.equal(JSON.stringify(input), snapshot);
  assert.equal(picked, input[1]);
});

check('單筆清單在指定不符時仍回那一筆', () => {
  const single = [{ kind: 'event', id: 'only' }];
  assert.equal(pickPrimaryQuote(single, { kind: 'web', id: 'nope' })?.id, 'only');
});

console.log('\n介面接線');

check('hook 回每張報價明細與主要報價', () => {
  const src = read('src/hooks/usePitchingQuoteSummary.ts');
  assert.match(src, /quotes: PitchingQuoteDetail\[\]/);
  assert.match(src, /primary: PitchingQuoteDetail \| null/);
  assert.match(src, /isPrimary: boolean/);
  assert.match(src, /export \{ pickPrimaryQuote \}/);
});

check('PitchingRecord 帶主要報價指標', () => {
  const src = read('src/data/pitchingData.ts');
  assert.match(src, /primaryQuoteKind\?: PitchingQuoteKind/);
  assert.match(src, /primaryQuoteId\?: string/);
});

check('兩欄成對寫入，避免只寫一半', () => {
  const src = read('src/hooks/useQuotationClientProjects.ts');
  assert.match(src, /if \(kind && quoteId\)/);
  assert.match(src, /primary_quote_kind = null/);
  assert.match(src, /primary_quote_id = null/);
});

console.log(`\n全部 ${passed} 項通過`);
