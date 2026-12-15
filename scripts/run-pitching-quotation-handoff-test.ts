import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPitchingQuotePrefill,
  prefillEventQuote,
  prefillWebQuoteForm,
  toEventQuoteItems,
} from '../src/lib/pitchingQuoteHandoff.ts';
import { parseQuoteItems } from '../src/data/pitchingData.ts';
import { emptyQuote } from '../src/lib/eventQuote.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('提案項目 → 報價單項目');

check('數量 × 單價折算成單行總價', () => {
  const items = toEventQuoteItems([
    { name: '禮品盒', quantity: 200, unit: '個', unit_price: 85, source: 'ai_assistant' },
    { name: '運費', quantity: 1, unit: '次', unit_price: 1200, source: 'manual' },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].price, 17000);
  assert.equal(items[1].price, 1200);
});

check('沒有分類時歸到「提案項目」', () => {
  const [item] = toEventQuoteItems([
    { name: '背板', quantity: 1, unit_price: 5000, source: 'manual' },
  ]);
  assert.equal(item.category, '提案項目');
});

check('保留原始分類', () => {
  const [item] = toEventQuoteItems([
    { name: '背板', category: '場地佈置', quantity: 1, unit_price: 5000, source: 'manual' },
  ]);
  assert.equal(item.category, '場地佈置');
});

check('空白名稱的項目被丟棄', () => {
  const items = toEventQuoteItems([
    { name: '  ', quantity: 1, unit_price: 100, source: 'manual' },
    { name: '有效', quantity: 1, unit_price: 100, source: 'manual' },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].name, '有效');
});

check('小數單價四捨五入', () => {
  const [item] = toEventQuoteItems([
    { name: '項目', quantity: 3, unit_price: 33.335, source: 'manual' },
  ]);
  assert.equal(item.price, 100);
});

console.log('\nPitching → 報價單預填值');

const baseInput = {
  id: 'pitch_20261211_001',
  pitching_code: 'BWG-G26-004',
  client_name: 'BWG Holdings Limited Ms. Wong +852 4678 1882',
  display_name: 'BWG 2026 週年晚宴貴賓禮品提案',
  description: '客戶需要 200 份客製化 VIP 禮品盒。',
  project_types: 'bwg_gift',
  assigned_pm_name: '舊 PM',
  handover_date: '2026-12-13',
  event_time: '18:00 - 22:30',
  event_venue: '香港君悅酒店大禮堂',
  estimated_pax: 200,
  quote_items: [
    {
      name: '客製化燙金硬皮禮品盒',
      category: '禮品',
      quantity: 200,
      unit: '個',
      unit_price: 85,
      source: 'ai_assistant',
    },
  ],
  client: {
    company_name_zh: 'BWG Holdings Limited',
    company_name_en: null,
    contact_person: 'Ms. Wong',
    phone: '+852 4678 1882',
    email: 'wong@bwgholdings.com.hk',
  },
  mainPmName: 'Alex Chan',
  projectTypeRef: 'bwg_gift',
};

check('客戶名用公司名，不再混入電話', () => {
  const prefill = buildPitchingQuotePrefill(baseInput);
  assert.equal(prefill.customerName, 'BWG Holdings Limited');
  assert.doesNotMatch(prefill.customerName, /852|1882/);
  assert.equal(prefill.phone, '+852 4678 1882');
  assert.equal(prefill.email, 'wong@bwgholdings.com.hk');
  assert.equal(prefill.contactName, 'Ms. Wong');
});

check('PM 以 main_pm 顯示名優先', () => {
  const prefill = buildPitchingQuotePrefill(baseInput);
  assert.equal(prefill.pmName, 'Alex Chan');
});

check('沒有 main_pm 時退回 assigned_pm_name', () => {
  const prefill = buildPitchingQuotePrefill({ ...baseInput, mainPmName: null });
  assert.equal(prefill.pmName, '舊 PM');
});

check('沒有客戶檔案時退回 client_name', () => {
  const prefill = buildPitchingQuotePrefill({ ...baseInput, client: null });
  assert.equal(prefill.customerName, baseInput.client_name);
});

check('沒有公司名時用聯絡人，仍不含電話', () => {
  const prefill = buildPitchingQuotePrefill({
    ...baseInput,
    client: {
      company_name_zh: null,
      company_name_en: null,
      contact_person: 'Ms. Wong',
      phone: '+852 4678 1882',
      email: null,
    },
  });
  assert.equal(prefill.customerName, 'Ms. Wong');
});

check('活動資料完整帶出', () => {
  const prefill = buildPitchingQuotePrefill(baseInput);
  assert.equal(prefill.eventDate, '2026-12-13');
  assert.equal(prefill.eventTime, '18:00 - 22:30');
  assert.equal(prefill.eventVenue, '香港君悅酒店大禮堂');
  assert.equal(prefill.estimatedPax, 200);
  assert.equal(prefill.items.length, 1);
});

check('留空的活動欄位保持空白，不變成 null 字串', () => {
  const prefill = buildPitchingQuotePrefill({
    ...baseInput,
    handover_date: null,
    event_time: null,
    event_venue: null,
    estimated_pax: null,
    quote_items: null,
  });
  assert.equal(prefill.eventDate, '');
  assert.equal(prefill.eventTime, '');
  assert.equal(prefill.eventVenue, '');
  assert.equal(prefill.estimatedPax, null);
  assert.deepEqual(prefill.items, []);
});

console.log('\n活動報價預填');

const prefill = buildPitchingQuotePrefill(baseInput);

check('空表單全部帶入，project_id 寫上', () => {
  const q = prefillEventQuote(emptyQuote(), prefill);
  assert.equal(q.customer_name, 'BWG Holdings Limited');
  assert.equal(q.phone, '+852 4678 1882');
  assert.equal(q.pm, 'Alex Chan');
  assert.equal(q.title, 'BWG 2026 週年晚宴貴賓禮品提案');
  assert.equal(q.event_date, '2026-12-13');
  assert.equal(q.event_time, '18:00 - 22:30');
  assert.equal(q.event_venue, '香港君悅酒店大禮堂');
  assert.equal(q.attendees, '200 人');
  assert.equal(q.project_id, 'pitch_20261211_001');
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].price, 17000);
});

check('不覆蓋使用者已填的值', () => {
  const base = {
    ...emptyQuote(),
    customer_name: '自訂客戶',
    phone: '9999 0000',
    pm: '自訂 PM',
    title: '自訂標題',
    event_date: '2027-01-01',
    attendees: '50 人',
    items: [{ category: '自訂', name: '自訂項目', description: '', price: 1 }],
  };
  const q = prefillEventQuote(base, prefill);
  assert.equal(q.customer_name, '自訂客戶');
  assert.equal(q.phone, '9999 0000');
  assert.equal(q.pm, '自訂 PM');
  assert.equal(q.title, '自訂標題');
  assert.equal(q.event_date, '2027-01-01');
  assert.equal(q.attendees, '50 人');
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].name, '自訂項目');
});

check('沒有預計人數時 attendees 維持空白', () => {
  const q = prefillEventQuote(emptyQuote(), { ...prefill, estimatedPax: null });
  assert.equal(q.attendees, '');
});

check('Pitching 沒有項目時報價單項目保持空陣列', () => {
  const q = prefillEventQuote(emptyQuote(), { ...prefill, items: [] });
  assert.deepEqual(q.items, []);
});

console.log('\n開發報價預填');

check('client 與 contact 分開寫入', () => {
  const web = prefillWebQuoteForm(
    {
      type: 'framer',
      title: '',
      client: '',
      contact: '',
      no: '',
      date: '',
      pm: '',
      total: 0,
      brief: '',
      monthly: 0,
      freeMonths: 0,
      years: 0,
      monthlyDesc: '',
      delivery: '',
      planIntro: '',
      devDesc: '',
      payDeposit: '',
      payFinal: '',
      payMonthly: '',
      terms: '',
      discountType: 'percent',
      discountValue: '',
      appendix_image_ids: [],
      doc_type: 'quotation',
    },
    prefill,
  );
  assert.equal(web.client, 'BWG Holdings Limited');
  assert.equal(web.contact, 'Ms. Wong');
  assert.equal(web.pm, 'Alex Chan');
  assert.equal(web.title, 'BWG 2026 週年晚宴貴賓禮品提案');
  assert.doesNotMatch(web.client, /852/);
});

console.log('\n項目明細守衛');

check('解析結構化項目並保留 source', () => {
  const items = parseQuoteItems([
    { name: 'A', quantity: 2, unit: '個', unit_price: 10, source: 'ai_assistant' },
    { name: 'B', quantity: 1, unit_price: 5, source: '亂寫' },
  ]);
  assert.equal(items.length, 2);
  assert.equal(items[0].source, 'ai_assistant');
  assert.equal(items[1].source, 'manual');
});

check('髒資料不報錯，回空陣列或安全值', () => {
  assert.deepEqual(parseQuoteItems(null), []);
  assert.deepEqual(parseQuoteItems('不是 JSON'), []);
  assert.deepEqual(parseQuoteItems([null, 1, 'x', {}]), []);
  const [item] = parseQuoteItems([{ name: 'A', quantity: -3, unit_price: 'abc' }]);
  assert.equal(item.quantity, 0);
  assert.equal(item.unit_price, 0);
});

console.log('\n介面接線');

check('報價編輯器已移除 AI 助手入口', () => {
  const src = read('src/components/tools-center/quote-event/EventQuoteEditor.tsx');
  assert.doesNotMatch(src, /AI 助手/);
  assert.doesNotMatch(src, /EventAIPanel/);
  assert.doesNotMatch(src, /aiOpen/);
});

check('Pitching 詳情有提案項目分頁並掛 AI 助手', () => {
  const src = read('src/components/quotation/PitchingModule.tsx');
  assert.match(src, /id: 'quote-items', label: '提案項目'/);
  assert.match(src, /PitchingQuoteItemsTab/);
  assert.match(src, /quoteItemsAiContext/);
});

check('提案項目分頁使用共用 AI 面板並標記來源', () => {
  const src = read('src/components/quotation/PitchingQuoteItemsTab.tsx');
  assert.match(src, /EventAIPanel/);
  assert.match(src, /source: 'ai_assistant'/);
});

check('migration 檔案存在且含四個新欄位', () => {
  const file = 'supabase/migrations/20261212020700_pitching_quotation_fields.sql';
  assert.ok(existsSync(join(root, file)), 'migration 檔案不存在');
  const sql = read(file);
  for (const column of ['event_time', 'event_venue', 'estimated_pax', 'quote_items']) {
    assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${column}`));
  }
});

console.log(`\n全部 ${passed} 項通過`);
