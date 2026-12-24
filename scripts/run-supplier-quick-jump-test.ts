/**
 * 供應商快速跳轉 ／ 支出頁篩選網址 · 路由與狀態自測
 * 執行：node scripts/run-supplier-quick-jump-test.ts
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSupplierJumpHash,
  buildSupplierJumpQuery,
  parseSupplierJumpContext,
  sanitizeReturnTo,
  splitAppHash,
  splitAppHashTarget,
} from '../src/lib/supplierJump.ts';
import {
  DEFAULT_DUE_SOON_QUERY,
  DEFAULT_PAYABLES_QUERY,
  dueSoonQueryHash,
  dueSoonReturnTo,
  parseDueSoonQuery,
  parsePayablesQuery,
  payablesQueryHash,
  payablesReturnTo,
  readDueSoonQuery,
  readPayablesQuery,
  writeDueSoonQueryParams,
  writePayablesQueryParams,
} from '../src/lib/financeLedgerQuery.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

// ── returnTo 校驗 ─────────────────────────────────────────────
assert.equal(
  sanitizeReturnTo('#finance/due-soon?q=abc&ptype=bwt_web'),
  '#finance/due-soon?q=abc&ptype=bwt_web',
  '站內合法路徑需原樣保留',
);
assert.equal(sanitizeReturnTo('#finance/due-soon?q=abc'), '#finance/due-soon?q=abc');
assert.equal(sanitizeReturnTo('finance/due-soon'), '#finance/due-soon', '缺 # 也要正規化');
assert.equal(sanitizeReturnTo(''), '#finance/due-soon', '缺失時回到預設支出頁');
assert.equal(sanitizeReturnTo(null, 'payables'), '#finance/payables', '有 from 時用來源頁預設值');
assert.equal(sanitizeReturnTo(undefined, 'marketing'), '#quotation/pitching');
assert.equal(sanitizeReturnTo('https://evil.example.com/x'), '#finance/due-soon', '外部網址一律拒絕');
assert.equal(sanitizeReturnTo('javascript:alert(1)'), '#finance/due-soon');
assert.equal(sanitizeReturnTo('#//evil.example.com'), '#finance/due-soon', '協定相對路徑要拒絕');
assert.equal(sanitizeReturnTo('#settings/users'), '#finance/due-soon', '非白名單模塊要拒絕');
assert.equal(
  sanitizeReturnTo('#finance/due-soon?returnTo=%23finance%2Fpayables'),
  '#finance/due-soon',
  'returnTo 不可再夾帶跳轉參數（避免迴圈）',
);
assert.equal(sanitizeReturnTo('#finance/due-soon?from=marketing'), '#finance/due-soon');
assert.equal(sanitizeReturnTo(`#finance/due-soon?q=${'x'.repeat(600)}`), '#finance/due-soon', '過長的值要拒絕');

assert.deepEqual(splitAppHash('#finance/due-soon?q=abc'), {
  path: 'finance/due-soon',
  params: new URLSearchParams('q=abc'),
});
assert.deepEqual(splitAppHashTarget('#finance/due-soon?q=abc&ptype=bwt_web'), {
  module: 'finance',
  subModule: 'due-soon',
  query: 'q=abc&ptype=bwt_web',
});

// ── 建立／解析跳轉 hash ────────────────────────────────────────
const dueSoonFilters = { ...DEFAULT_DUE_SOON_QUERY, q: '採購', ptype: 'bwl_event' as const };
const returnTo = dueSoonReturnTo(dueSoonFilters);
assert.equal(returnTo, '#finance/due-soon?q=%E6%8E%A1%E8%B3%BC&ptype=bwl_event');

const suppliersHash = buildSupplierJumpHash({
  target: 'suppliers',
  name: '採購-其他',
  type: '採購物料',
  from: 'due-soon',
  returnTo,
});
assert.ok(suppliersHash.startsWith('talent/suppliers?'), suppliersHash);
assert.ok(suppliersHash.includes('returnTo=%23finance%2Fdue-soon'), 'returnTo 必須 URL 編碼');
const suppliersParams = new URLSearchParams(suppliersHash.split('?')[1] ?? '');
assert.equal(suppliersParams.get('name'), '採購-其他');
assert.equal(suppliersParams.get('type'), '採購物料');
assert.equal(suppliersParams.get('from'), 'due-soon');
assert.equal(suppliersParams.get('returnTo'), returnTo);

const suppliersJump = parseSupplierJumpContext(`#${suppliersHash}`);
assert.ok(suppliersJump);
assert.equal(suppliersJump?.name, '採購-其他');
assert.equal(suppliersJump?.type, '採購物料');
assert.equal(suppliersJump?.from, 'due-soon');
assert.equal(suppliersJump?.returnTo, returnTo);
assert.equal(suppliersJump?.returnLabel, '即將到期支出');
assert.equal(suppliersJump?.hasReturn, true);

const typesHash = buildSupplierJumpHash({
  target: 'supplier-types',
  type: '採購物料',
  from: 'due-soon',
  returnTo,
});
assert.ok(typesHash.startsWith('talent/supplier-types?'));
const typesJump = parseSupplierJumpContext(`#${typesHash}`);
assert.equal(typesJump?.type, '採購物料');
assert.equal(typesJump?.name, null);

// 市場項目入口：只帶 from，返回市場項目
const marketingQuery = buildSupplierJumpQuery({ from: 'marketing' });
assert.equal(marketingQuery, 'from=marketing');
const marketingJump = parseSupplierJumpContext('#finance/suppliers?from=marketing');
assert.equal(marketingJump?.from, 'marketing');
assert.equal(marketingJump?.returnTo, '#quotation/pitching');
assert.equal(marketingJump?.returnLabel, '市場項目');
assert.equal(marketingJump?.hasReturn, true);

// 只帶 name（例如同事直接貼連結）不顯示返回列
const nameOnly = parseSupplierJumpContext('#finance/suppliers?name=Yoast');
assert.equal(nameOnly?.hasReturn, false);
assert.equal(nameOnly?.returnTo, '#finance/due-soon');

// 未知來源：仍可返回，但要由 returnTo 推斷文案
const legacy = parseSupplierJumpContext(
  '#finance/suppliers?name=Yoast&from=unknown&returnTo=%23finance%2Fpayables',
);
assert.equal(legacy?.from, null, '未知 from 不可信');
assert.equal(legacy?.returnTo, '#finance/payables');
assert.equal(legacy?.returnLabel, '應付未付');

// 合法 from 但 returnTo 被篡改：改用來源頁預設值
const tampered = parseSupplierJumpContext(
  '#finance/suppliers?from=due-soon&returnTo=https%3A%2F%2Fevil.example.com',
);
assert.equal(tampered?.returnTo, '#finance/due-soon');
assert.equal(tampered?.hasReturn, true);

// 非供應商頁不解析
assert.equal(parseSupplierJumpContext('#finance/due-soon?name=Yoast'), null);
assert.equal(parseSupplierJumpContext(''), null);

// ── 支出頁篩選網址 ────────────────────────────────────────────
assert.equal(dueSoonQueryHash(DEFAULT_DUE_SOON_QUERY), 'finance/due-soon', '預設值不寫進網址');
assert.equal(
  dueSoonQueryHash({ q: '  採購 ', ptype: 'bwt_web', window: '7', sort: 'outstanding', dir: 'desc' }),
  'finance/due-soon?q=%E6%8E%A1%E8%B3%BC&ptype=bwt_web&window=7&sort=outstanding&dir=desc',
);

const dueSoonRoundTripParams = new URLSearchParams(
  dueSoonQueryHash({ q: '採購', ptype: 'bwt_web', window: '7', sort: 'outstanding', dir: 'desc' }).split('?')[1],
);
assert.equal(dueSoonRoundTripParams.get('q'), '採購');
assert.equal(dueSoonRoundTripParams.get('ptype'), 'bwt_web');
assert.equal(dueSoonRoundTripParams.get('window'), '7');
assert.equal(dueSoonRoundTripParams.get('sort'), 'outstanding');
assert.equal(dueSoonRoundTripParams.get('dir'), 'desc');

assert.deepEqual(parseDueSoonQuery(new URLSearchParams('q=%E6%8E%A1%E8%B3%BC&ptype=bwt_web&window=7')), {
  ...DEFAULT_DUE_SOON_QUERY,
  q: '採購',
  ptype: 'bwt_web',
  window: '7',
});
assert.deepEqual(
  parseDueSoonQuery(new URLSearchParams('window=999&ptype=hack&sort=nope&dir=up')),
  DEFAULT_DUE_SOON_QUERY,
  '非法值要退回預設，不能讓畫面空白',
);
assert.deepEqual(readDueSoonQuery('#finance/payables?q=x'), DEFAULT_DUE_SOON_QUERY, '路徑不符用預設值');
assert.equal(readDueSoonQuery('#finance/due-soon?q=foo').q, 'foo');
assert.equal(readPayablesQuery('#finance/due-soon?q=foo').q, '');

const payablesDefaults = { ...DEFAULT_PAYABLES_QUERY };
assert.equal(payablesQueryHash(payablesDefaults), 'finance/payables');
const payablesWithFilters = {
  ...payablesDefaults,
  q: '供應商',
  ptype: 'bwt_system' as const,
  status: 'Not Paid' as const,
  due: 'overdue' as const,
  sort: 'dueDate' as const,
  dir: 'asc' as const,
};
const payablesParams = new URLSearchParams(payablesQueryHash(payablesWithFilters).split('?')[1]);
assert.equal(payablesParams.get('q'), '供應商');
assert.equal(payablesParams.get('ptype'), 'bwt_system');
assert.equal(payablesParams.get('status'), 'Not Paid');
assert.equal(payablesParams.get('due'), 'overdue');
assert.deepEqual(
  parsePayablesQuery(new URLSearchParams('q=x&status=Nope&due=whenever')),
  { ...DEFAULT_PAYABLES_QUERY, q: 'x' },
);
assert.equal(payablesReturnTo(payablesWithFilters).startsWith('#finance/payables?'), true);

// 寫入函式只動自己的 key
const scratch = new URLSearchParams('q=keep&other=1');
writeDueSoonQueryParams(scratch, DEFAULT_DUE_SOON_QUERY);
assert.equal(scratch.get('q'), null);
assert.equal(scratch.get('other'), '1', '不可清掉其他頁的參數');
const scratch2 = new URLSearchParams();
writePayablesQueryParams(scratch2, payablesWithFilters);
assert.equal(scratch2.get('status'), 'Not Paid');

// ── 介面接線（靜態檢查） ─────────────────────────────────────
const appContext = read('src/context/AppContext.tsx');
assert.match(appContext, /label: '供應商及藝人'/);
assert.match(appContext, /id: 'suppliers', label: '供應商管理', section: '供應商'/);
assert.match(appContext, /id: 'supplier-types', label: '供應商類型', section: '設定'/);
assert.doesNotMatch(appContext, /marketingSupplierSubMenus/);
assert.match(appContext, /const navigateTo = useCallback\(\(module: string, subModule\?: string, query\?: string\)/);
const quotationBlock = appContext.slice(
  appContext.indexOf("id: 'quotation'"),
  appContext.indexOf("id: 'system-dev'"),
);
assert.doesNotMatch(quotationBlock, /供應商管理/, '市場項目不再放供應商入口');
const talentBlock = appContext.slice(
  appContext.indexOf("id: 'talent'"),
  appContext.indexOf("id: 'tools-center'"),
);
assert.match(talentBlock, /供應商管理/);
assert.match(talentBlock, /供應商類型/);
assert.match(talentBlock, /section: '藝人'/);
assert.match(talentBlock, /section: '供應商'/);
assert.match(talentBlock, /section: '設定'/);
const financeBlock = appContext.slice(
  appContext.indexOf("id: 'finance'"),
  appContext.indexOf("id: 'settings'"),
);
assert.doesNotMatch(financeBlock, /供應商管理/);
assert.doesNotMatch(financeBlock, /供應商類型/);

const sidebar = read('src/components/layout/Sidebar.tsx');
assert.match(sidebar, /query=\{subItem\.linkTo\?\.query\}/);

const appLink = read('src/components/AppLink.tsx');
assert.match(appLink, /query\?: string/);
assert.match(appLink, /navigateTo\(module, subModule, params \|\| undefined\)/);

const dueSoon = read('src/components/finance/DueSoonExpensesPage.tsx');
assert.match(dueSoon, /readDueSoonQuery/);
assert.match(dueSoon, /syncDueSoonQueryHash/);
assert.match(dueSoon, /dueSoonReturnTo/);
assert.match(dueSoon, /<SupplierQuickLinks from="due-soon" returnTo=\{returnTo\} \/>/);
assert.match(dueSoon, /<FinanceSupplierTypeLink[\s\S]{0,200}from="due-soon"/);
assert.match(dueSoon, /<FinanceSupplierLink[\s\S]{0,200}from="due-soon"/);
assert.match(dueSoon, /sticky/);

const payables = read('src/components/finance/PayablesPage.tsx');
assert.match(payables, /readPayablesQuery/);
assert.match(payables, /syncPayablesQueryHash/);
assert.match(payables, /<SupplierQuickLinks from="payables" returnTo=\{returnTo\} \/>/);
assert.match(payables, /<FinanceSupplierTypeLink[\s\S]{0,200}from="payables"/);
assert.match(payables, /<FinanceSupplierLink[\s\S]{0,200}from="payables"/);

const jumpLinks = read('src/components/finance/SupplierJumpLinks.tsx');
assert.match(jumpLinks, /appHrefClickProps/, '連結需支援 Ctrl/⌘ 另開分頁');
assert.match(jumpLinks, /buildSupplierJumpHash/);
assert.doesNotMatch(jumpLinks, /供應商主檔<\/span>/, '工具列不再顯示「供應商主檔」標籤');
assert.doesNotMatch(jumpLinks, /border-l border-\[rgba\(13,26,45,0\.08\)\]/, '工具列不再有分割線');
assert.doesNotMatch(jumpLinks, /teal-/, '快捷按鈕與欄位連結不可再用品牌綠');

const supplierModule = read('src/components/finance/supplier/SupplierModule.tsx');
assert.match(supplierModule, /useSupplierJumpContext/);
assert.match(supplierModule, /<SupplierJumpBanner jump=\{jump\} \/>/);

const banner = read('src/components/finance/supplier/SupplierJumpBanner.tsx');
assert.match(banner, /aria-label=\{`返回\$\{jump\.returnLabel\}`\}/, '按鈕只顯示「返回」，來源名稱留在無障礙標籤');
assert.match(banner, /\r?\n\s*返回\r?\n/, '按鈕文字只有「返回」');
assert.doesNotMatch(banner, /返回\{jump\.returnLabel\}\s*<\/AppLink>/, '不再把來源頁名寫進按鈕文字');
assert.doesNotMatch(banner, /bg-teal-50/, '提示列不再有綠色底');
assert.doesNotMatch(banner, /border-teal-200/, '提示列不再有綠色邊框');
assert.match(banner, /text-muted-foreground/, '來源說明改用中性文字色');
assert.doesNotMatch(banner, /teal-/, '提示列與返回按鈕不可再用品牌綠');

const supplierPage = read('src/components/finance/supplier/WebPageSupplierModule.tsx');
assert.match(supplierPage, /showNotFound/);
assert.match(supplierPage, /儲存並返回\{jump\.returnLabel\}/);
assert.match(supplierPage, /scrollIntoView/);
assert.match(supplierPage, /由支出頁定位/);

const typesPage = read('src/components/finance/supplier/SupplierTypesSettings.tsx');
assert.match(typesPage, /showNotFound/);
assert.match(typesPage, /儲存並返回\{jump\.returnLabel\}/);
assert.match(typesPage, /applyLocationHash\(jump\.returnTo\)/);

const financeChrome = read('src/components/finance/FinanceListChrome.tsx');
assert.match(financeChrome, /sticky\?: boolean/);
assert.match(financeChrome, /sticky top-\[calc\(48px\+var\(--app-banner-h\)\)\]/);

console.log('supplier quick jump: ok');
