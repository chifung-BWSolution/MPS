import assert from 'node:assert/strict';
import {
  buildPublicQuoteDto,
  discountedSubtotal,
  formatQuoteDocNo,
  publicDtoHasInternalFields,
  quoteMarginTone,
  sha256Hex,
  syncLineFromStoredQuote,
  syncQuoteBudget,
} from '../src/lib/quoteEsign.ts';

const dto = buildPublicQuoteDto({
  kind: 'web',
  status: 'sent',
  version: 2,
  quoteNo: 'QUO-1',
  expiresAt: '2026-12-20T00:00:00.000Z',
  currency: 'HKD',
  invoiceNo: null,
  receiptNo: null,
  payload: {
    form: { client: '客戶', title: '系統', no: 'QUO-1', discountType: 'percent', discountValue: 0 },
    items: [
      { title: '前端', bullets: '畫面', price: 1000, cost: 400, internal_note: '3 日', spec_note: 'React' },
    ],
  },
});

assert.equal(publicDtoHasInternalFields(dto), false);
assert.equal(dto.web?.items[0]?.spec_note, 'React');
assert.equal(formatQuoteDocNo('invoice', '202612', 12), 'INV-202612-0012');
assert.equal(quoteMarginTone(29.9), 'low');
assert.equal(discountedSubtotal(100, 'percent', 200, true), 0);
assert.equal(quoteMarginTone(40), 'high');

const manual = [{ id: 'manual-1', name: '車費', amount: 80, currency: 'HKD', source: 'manual' as const }];
const first = syncQuoteBudget({
  currentIncome: 0,
  expenses: manual,
  quotes: [
    syncLineFromStoredQuote({
      id: 'q1',
      kind: 'event',
      status: 'completed',
      version: 1,
      currency: 'CNY',
      quote_no: 'BWL-1',
      payload: {
        currency: 'CNY',
        discount_enabled: false,
        items: [{ name: '場地', price: 100, cost: 40 }],
      },
    }),
    syncLineFromStoredQuote({
      id: 'q2',
      kind: 'web',
      status: 'customer_signed',
      version: 1,
      no: 'QUO-2',
      total: 500,
      monthly: 20,
      payload: { form: { years: 2, monthly: 20 }, items: [{ title: '後端', price: 500, cost: 100 }] },
    }),
    syncLineFromStoredQuote({
      id: 'q3',
      kind: 'web',
      status: 'voided',
      version: 1,
      total: 999,
      payload: { form: {}, items: [{ title: '作廢', price: 999, cost: 10 }] },
    }),
  ],
});

assert.equal(first.quoteIncomeHkd, 615);
assert.equal(first.estimatedIncome, 615);
assert.equal(first.estimatedExpenses.find((item) => item.id === 'manual-1')?.amount, 80);
assert.equal(first.estimatedExpenses.find((item) => item.quote_ref?.endsWith(':monthly'))?.amount, 20);
assert.equal(first.estimatedExpenses.some((item) => item.name === '作廢'), false);

const second = syncQuoteBudget({
  currentIncome: first.estimatedIncome,
  expenses: first.estimatedExpenses,
  quotes: first.estimatedExpenses
    ? [
        syncLineFromStoredQuote({
          id: 'q2',
          kind: 'web',
          status: 'completed',
          version: 1,
          no: 'QUO-2',
          total: 500,
          monthly: 20,
          payload: { form: { years: 2 }, items: [{ title: '後端', price: 500, cost: 100 }] },
        }),
      ]
    : [],
});
assert.equal(second.estimatedExpenses.find((item) => item.id === 'manual-1')?.amount, 80);
assert.equal(second.estimatedExpenses.some((item) => item.quote_ref?.startsWith('event:')), false);

const bytes = new TextEncoder().encode('quote-a');
const other = new TextEncoder().encode('quote-b');
const [hashA, hashB, hashA2] = await Promise.all([sha256Hex(bytes), sha256Hex(other), sha256Hex(bytes)]);
assert.equal(hashA, hashA2);
assert.notEqual(hashA, hashB);
assert.equal(hashA.length, 64);

console.log('quote esign checks passed');
