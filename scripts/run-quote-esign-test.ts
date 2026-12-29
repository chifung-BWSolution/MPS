import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import {
  buildInboxRows,
  countInboxRows,
  filterInboxRows,
  groupInboxRows,
  parseQuoteEsignHash,
  quoteEsignFallbackHash,
  quoteEsignHash,
  quoteEsignHostModule,
  quoteEsignQuery,
  quoteEsignReturnTo,
  quoteEsignRoutePath,
  quoteInboxGroup,
  quoteRelativeTime,
  sortInboxRows,
} from '../src/lib/quoteInbox.ts';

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
assert.equal(dto.invoice_pdf_url, null);
assert.equal(dto.receipt_pdf_url, null);

const dtoWithDocuments = buildPublicQuoteDto({
  kind: 'web',
  status: 'completed',
  version: 2,
  quoteNo: 'QUO-1',
  expiresAt: null,
  currency: 'HKD',
  invoiceNo: 'INV-202612-0001',
  receiptNo: 'REC-202612-0001',
  payload: {
    form: { client: '客戶', title: '系統', no: 'QUO-1', discountType: 'percent', discountValue: 0 },
    items: [{ title: '前端', bullets: '畫面', price: 1000, cost: 400 }],
  },
  invoicePdfUrl: 'https://example.test/invoice.pdf',
  receiptPdfUrl: 'https://example.test/receipt.pdf',
});
assert.equal(dtoWithDocuments.invoice_pdf_url, 'https://example.test/invoice.pdf');
assert.equal(dtoWithDocuments.receipt_pdf_url, 'https://example.test/receipt.pdf');
assert.equal(publicDtoHasInternalFields(dtoWithDocuments), false);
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

// ------------------------------------------------------------
// 報價簽署台：兩表正規化、待辦分組、深連結
// ------------------------------------------------------------
const now = Date.parse('2026-12-10T12:00:00.000Z');
const inboxRows = buildInboxRows({
  events: [
    {
      id: 'e1',
      customer_name: '甲客戶',
      title: '開幕活動',
      quote_date: '2026-12-01',
      currency: 'HKD',
      status: 'draft',
      version: 1,
      payload: { items: [{ name: '場地', price: 1000, cost: 300 }], discount_enabled: false },
      updated_at: '2026-12-10T11:00:00.000Z',
    },
    {
      id: 'e2',
      customer_name: '甲客戶',
      title: '逾期活動',
      currency: 'HKD',
      status: 'sent',
      version: 1,
      payload: { items: [{ name: '佈置', price: 2000 }] },
      updated_at: '2026-12-09T10:00:00.000Z',
    },
    {
      id: 'e3',
      customer_name: '乙客戶',
      title: '待補章活動',
      quote_date: '2026-12-10',
      status: 'customer_signed',
      version: 2,
      quote_no: 'BWL-2612-001',
      payload: { items: [{ name: '攝影', price: 3000 }] },
      updated_at: '2026-12-10T09:00:00.000Z',
    },
    {
      id: 'e4',
      customer_name: '乙客戶',
      title: '已開發票',
      status: 'completed',
      invoice_no: 'INV-202612-0001',
      payload: { items: [{ name: '燈光', price: 500 }] },
      updated_at: '2026-12-08T09:00:00.000Z',
    },
    {
      id: 'e5',
      customer_name: '丙客戶',
      title: '已作廢',
      status: 'voided',
      payload: { items: [] },
      updated_at: '2026-12-07T09:00:00.000Z',
    },
    {
      id: 'e6',
      customer_name: '戊客戶',
      title: '連結已撤銷',
      status: 'sent',
      version: 1,
      payload: { items: [{ name: '主持', price: 1200 }] },
      updated_at: '2026-12-10T08:00:00.000Z',
    },
    {
      id: 'e7',
      customer_name: '己客戶',
      title: '只開收據',
      status: 'completed',
      receipt_no: 'REC-202612-0001',
      payload: { items: [{ name: '印刷', price: 400 }] },
      updated_at: '2026-12-05T09:00:00.000Z',
    },
  ],
  webs: [
    {
      id: 'w1',
      no: 'BWT-2612-01',
      client: '乙客戶',
      total: 5000,
      monthly: 200,
      status: 'revision',
      version: 1,
      payload: { form: { title: '官網改版', years: 1 }, items: [{ title: '設計', price: 5000 }] },
      updated_at: '2026-12-10T10:00:00.000Z',
    },
    {
      id: 'w2',
      no: 'BWT-2612-02',
      client: '丁客戶',
      total: 8000,
      monthly: 0,
      status: 'completed',
      version: 1,
      payload: { form: { title: '系統開發' }, items: [{ title: '開發', price: 8000 }] },
      updated_at: '2026-12-06T10:00:00.000Z',
    },
  ],
  shares: [
    {
      quote_kind: 'event',
      quote_id: 'e2',
      token: 'token-e2',
      expires_at: '2026-12-09T00:00:00.000Z',
      created_at: '2026-12-01T00:00:00.000Z',
    },
    {
      quote_kind: 'event',
      quote_id: 'e2',
      token: 'token-revoked',
      expires_at: '2026-12-30T00:00:00.000Z',
      revoked_at: '2026-12-05T00:00:00.000Z',
      created_at: '2026-12-05T00:00:00.000Z',
    },
    {
      quote_kind: 'web',
      quote_id: 'w1',
      token: 'token-w1',
      expires_at: '2026-12-20T00:00:00.000Z',
      created_at: '2026-12-02T00:00:00.000Z',
    },
  ],
  unreadCounts: { 'event:e3': 2 },
});

assert.equal(inboxRows.length, 9);
const byId = (kind: 'event' | 'web', id: string) =>
  inboxRows.find((row) => row.kind === kind && row.id === id)!;
assert.equal(byId('event', 'e1').amount, 1000);
assert.equal(byId('event', 'e2').share?.token, 'token-e2', '已撤銷連結不應蓋過有效連結');
assert.equal(byId('event', 'e3').share, null);
assert.equal(byId('event', 'e3').unreadComments, 2);
assert.equal(byId('web', 'w1').amount, 5000);
assert.equal(byId('web', 'w1').monthly, 200);
assert.equal(byId('web', 'w1').title, '官網改版');
assert.equal(byId('event', 'e3').quoteNo, 'BWL-2612-001');

assert.equal(quoteInboxGroup(byId('event', 'e1'), now), 'to_send');
assert.equal(quoteInboxGroup(byId('event', 'e2'), now), 'overdue');
assert.equal(quoteInboxGroup(byId('event', 'e3'), now), 'stamp');
assert.equal(quoteInboxGroup(byId('event', 'e4'), now), null);
assert.equal(quoteInboxGroup(byId('event', 'e5'), now), null);
assert.equal(quoteInboxGroup(byId('event', 'e6'), now), 'to_send', 'sent 但沒有有效連結 → 待發送');
assert.equal(quoteInboxGroup(byId('event', 'e7'), now), 'to_invoice', 'completed 但只有收據 → 仍待發票');
assert.equal(quoteInboxGroup(byId('web', 'w1'), now), 'revision');
assert.equal(quoteInboxGroup(byId('web', 'w2'), now), 'to_invoice');

const groups = groupInboxRows(inboxRows, now);
assert.deepEqual(groups.map((group) => group.id), ['stamp', 'revision', 'overdue', 'to_send', 'to_invoice']);
assert.deepEqual(groups.find((group) => group.id === 'to_send')?.rows.map((row) => row.id), ['e1', 'e6']);
assert.equal(countInboxRows(inboxRows, now), 7);

assert.deepEqual(filterInboxRows(inboxRows, { search: '官網' }).map((row) => row.id), ['w1']);
assert.deepEqual(
  filterInboxRows(inboxRows, { kind: 'event', status: 'completed' }).map((row) => row.id),
  ['e4', 'e7'],
);
assert.equal(filterInboxRows(inboxRows, { project: 'unlinked' }).length, inboxRows.length);
assert.deepEqual(
  filterInboxRows(inboxRows, { from: '2026-12-09' }).map((row) => row.id),
  ['e3'],
  '日期篩選不應把沒有報價日期的舊資料當成符合',
);
assert.deepEqual(sortInboxRows(inboxRows, 'amount').map((row) => row.amount).slice(0, 2), [8000, 5000]);

const uuid = '123e4567-e89b-12d3-a456-426614174000';
assert.deepEqual(parseQuoteEsignHash(`#tools-center/quote-esign?open=event:${uuid}&project=proj-1`), {
  open: { kind: 'event', id: uuid },
  project: 'proj-1',
  returnTo: null,
});
assert.deepEqual(parseQuoteEsignHash('#tools-center/quote-esign?open=bogus:123'), {
  open: null,
  project: null,
  returnTo: null,
});
assert.deepEqual(parseQuoteEsignHash('#tools-center/quote-esign'), {
  open: null,
  project: null,
  returnTo: null,
});
assert.deepEqual(
  parseQuoteEsignHash(`#tools-center/quote-esign?${quoteEsignQuery({ kind: 'event', id: uuid }, 'proj 1')}`),
  { open: { kind: 'event', id: uuid }, project: 'proj 1', returnTo: null },
  'quoteEsignQuery 產生的 query 必須可以被 parseQuoteEsignHash 解回',
);
assert.equal(quoteEsignQuery({ kind: 'web', id: uuid }, null), `open=web%3A${uuid}`);

// 報價簽署台駐留目前一級菜單：工具中心沿用原路徑；市場／開發項目不跳工具中心。
assert.equal(quoteEsignHostModule('quotation'), 'quotation');
assert.equal(quoteEsignHostModule('system-dev'), 'system-dev');
assert.equal(quoteEsignHostModule('tools-center'), 'tools-center');
assert.equal(quoteEsignHostModule('website'), 'tools-center');
assert.equal(quoteEsignHostModule(null), 'tools-center');
assert.equal(quoteEsignRoutePath('quotation'), 'quotation/quote-esign');
assert.equal(quoteEsignRoutePath('system-dev'), 'system-dev/quote-esign');
assert.equal(quoteEsignRoutePath('tools-center'), 'tools-center/quote-esign');
assert.equal(
  quoteEsignHash('quotation', { kind: 'event', id: uuid }, 'proj-1'),
  `#quotation/quote-esign?open=event%3A${uuid}&project=proj-1`,
);
assert.equal(quoteEsignHash('system-dev', null, 'proj-1'), '#system-dev/quote-esign?project=proj-1');
assert.equal(quoteEsignHash('tools-center', { kind: 'web', id: uuid }, null), `#tools-center/quote-esign?open=web%3A${uuid}`);
assert.deepEqual(
  parseQuoteEsignHash(quoteEsignHash('system-dev', { kind: 'acceptance', id: uuid }, 'proj-1')),
  { open: { kind: 'acceptance', id: uuid }, project: 'proj-1', returnTo: null },
  '新一級菜單路徑的深連結仍可解析',
);

// 模組內簽署台的返回來源：只接受同模組、非同頁的站內 hash；工具中心不帶返回。
const projectSource = '#system-dev/pitching?id=proj-1&q=foo';
assert.equal(quoteEsignReturnTo('system-dev', projectSource), projectSource);
assert.equal(quoteEsignReturnTo('quotation', '#quotation/projects?id=proj-2'), '#quotation/projects?id=proj-2');
assert.equal(quoteEsignReturnTo('system-dev', '#quotation/projects?id=proj-2'), null, '跨模組來源不可當返回目標');
assert.equal(quoteEsignReturnTo('system-dev', '#system-dev/quote-esign?open=web:123'), null, '不可返回簽署台自己');
assert.equal(quoteEsignReturnTo('system-dev', 'https://evil.test/#system-dev/pitching'), null, '外部網址不可當返回目標');
assert.equal(quoteEsignReturnTo('tools-center', '#tools-center/quote-web'), null);
assert.equal(quoteEsignFallbackHash('system-dev'), '#system-dev/overview');
assert.equal(quoteEsignFallbackHash('quotation'), '#quotation/overview');
assert.equal(quoteEsignFallbackHash('tools-center'), null);
const devEsignWithBack = quoteEsignHash('system-dev', { kind: 'web', id: uuid }, null, projectSource);
assert.equal(
  devEsignWithBack,
  `#system-dev/quote-esign?open=web%3A${uuid}&returnTo=${encodeURIComponent(projectSource)}`,
);
assert.deepEqual(parseQuoteEsignHash(devEsignWithBack), {
  open: { kind: 'web', id: uuid },
  project: null,
  returnTo: projectSource,
});
assert.equal(
  quoteEsignHash('tools-center', { kind: 'web', id: uuid }, null, projectSource),
  `#tools-center/quote-esign?open=web%3A${uuid}`,
  '工具中心簽署台不可帶 returnTo',
);
assert.equal(
  quoteEsignQuery(null, 'proj-1', '#quotation/pitching?id=proj-1'),
  'project=proj-1&returnTo=%23quotation%2Fpitching%3Fid%3Dproj-1',
);
assert.equal(
  parseQuoteEsignHash(`#quotation/quote-esign?${quoteEsignQuery(null, 'proj-1', '#quotation/pitching?id=proj-1')}`).returnTo,
  '#quotation/pitching?id=proj-1',
);
assert.equal(
  parseQuoteEsignHash(`#system-dev/quote-esign?returnTo=${encodeURIComponent('#quotation/pitching?id=x')}`).returnTo,
  null,
  '解析端也要擋跨模組 returnTo',
);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const appContext = read('src/context/AppContext.tsx');
assert.match(
  appContext,
  /const quotationSectionSubMenus[\s\S]*?\{ id: 'list', label: '報價單列表', section: '報價與財務' \},\s*\{ id: 'quote-esign', label: '報價簽署台', section: '報價與財務' \}/,
  '市場項目與開發項目共用的二級菜單必須有報價簽署台',
);
assert.match(appContext, /id: 'quotation',[\s\S]*?\.\.\.quotationSectionSubMenus/);
assert.match(appContext, /id: 'system-dev',[\s\S]*?\.\.\.quotationSectionSubMenus/);

const quotationModule = read('src/components/quotation/QuotationModule.tsx');
assert.match(quotationModule, /import\('@\/components\/tools-center\/quote-esign\/QuoteEsignTool'\)/);
assert.match(quotationModule, /if \(subModule === 'quote-esign'\) \{\s*return <QuoteEsignTool \/>;\s*\}/);

const esignTool = read('src/components/tools-center/quote-esign/QuoteEsignTool.tsx');
assert.match(esignTool, /const \{ layoutTheme, currentModule \} = useApp\(\)/);
assert.match(esignTool, /quoteEsignRoutePath\(currentModule, query\)/);
assert.match(esignTool, /replaceEsignHash\(currentModule, next, projectFilter, returnTo\)/);
assert.match(esignTool, /kicker=\{kicker\}/);
assert.match(esignTool, /quoteEsignFallbackHash\(currentModule\)/);
assert.match(esignTool, /const target = returnTo \|\| fallbackHash;/);
assert.match(esignTool, /applyLocationHash\(target\)/);
assert.match(esignTool, /backAction=\{backButton\}/);
assert.match(esignTool, /aria-label="返回上一個頁面"/);
assert.match(esignTool, /hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700/);
assert.equal(esignTool.includes('tools-center/quote-esign'), false, '簽署台不可寫死工具中心路徑');

const pitchingModule = read('src/components/quotation/PitchingModule.tsx');
assert.match(pitchingModule, /window\.location\.hash = quoteEsignHash\(moduleId, null, record\.id, quoteEsignReturnTo\(moduleId\)\)/);
assert.match(pitchingModule, /<AppLink\s+module=\{moduleId\}\s+subModule="quote-esign"/);
assert.match(pitchingModule, /query=\{quoteEsignQuery\(null, record\.id, quoteEsignReturnTo\(moduleId\)\)\}/);
assert.match(pitchingModule, /<PitchingBudgetTab\s+moduleId=\{moduleId\}/);
assert.match(pitchingModule, /<QuoteEsignDetailDrawer[\s\S]{0,200}kind="acceptance"/);

const acceptanceCard = read('src/components/quotation/ProjectAcceptanceSummaryCard.tsx');
assert.match(acceptanceCard, /onOpenSign\?\.\(item\)/);
assert.equal(acceptanceCard.includes('subModule="quote-esign"'), false, '驗收單列表的簽署台改開抽屜，不再跳轉簽署台頁');
const docsList = read('src/components/quotation/QuotationDocsList.tsx');
assert.match(docsList, /<AppLink\s+module=\{moduleId\}\s+subModule="quote-esign"/);
assert.match(docsList, /query=\{quoteEsignQuery\(null, null, quoteEsignReturnTo\(moduleId\)\)\}/);
const onlineQuotes = read('src/components/quotation/QuotationOnlineQuotesTab.tsx');
assert.match(onlineQuotes, /<AppLink\s+module=\{moduleId\}\s+subModule="quote-esign"/);
assert.match(onlineQuotes, /quoteEsignQuery\(\{ kind: row\.kind, id: row\.id \}, null, quoteEsignReturnTo\(moduleId\)\)/);
const budgetTab = read('src/components/quotation/PitchingBudgetTab.tsx');
assert.match(budgetTab, /href=\{quoteEsignHash\(moduleId, target, null, quoteEsignReturnTo\(moduleId\)\)\}/);
const summaryCard = read('src/components/quotation/PitchingQuoteSummaryCard.tsx');
assert.match(summaryCard, /useQuotationSection\(\)/);
assert.match(summaryCard, /quoteEsignHref\(data\.latestKind, data\.latestQuoteId, moduleId, quoteEsignReturnTo\(moduleId\)\)/);
const summaryHook = read('src/hooks/usePitchingQuoteSummary.ts');
assert.match(summaryHook, /quoteEsignHash\(moduleId, \{ kind, id: quoteId \}, null, returnTo\)/);

// 專案抽屜內嵌的報價編輯器也要跟目前一級菜單走，不再寫死工具中心。
for (const [file, kind, idExpr] of [
  ['src/components/tools-center/quote-event/EventQuoteEditor.tsx', 'event', 'q.id'],
  ['src/components/tools-center/quote-web/WebQuoteBuilder.tsx', 'web', 'quote.id'],
] as const) {
  const editor = read(file);
  assert.match(editor, /const \{ currentModule \} = useApp\(\)/);
  assert.match(editor, /const esignHostModule = quoteEsignHostModule\(currentModule\)/);
  assert.match(editor, /const esignReturnTo = quoteEsignReturnTo\(currentModule\)/);
  assert.match(editor, /module=\{esignHostModule\}\s+subModule="quote-esign"/);
  assert.match(editor, new RegExp(`quoteEsignQuery\\(\\{ kind: '${kind}', id: ${idExpr.replace('.', '\\.')} \\}, null, esignReturnTo\\)`));
  assert.equal(editor.includes('module="tools-center"'), false, `${file} 的簽署連結不可寫死工具中心`);
}

const pageHeader = read('src/components/layout/PageHeader.tsx');
const pageHero = read('src/components/layout/modern/PageHero.tsx');
assert.match(pageHeader, /backAction=\{backAction\}/);
assert.match(pageHeader, /\{backAction \? <div className="mb-\[10px\] w-fit">\{backAction\}<\/div> : null\}/);
assert.match(pageHero, /backAction\?: ReactNode/);
assert.match(pageHero, /\{backAction \? <div className="relative z-\[1\] mb-3 w-fit">\{backAction\}<\/div> : null\}/);

const workspace = read('src/components/workspace/ModuleWorkspace.tsx');
assert.match(workspace, /'quotation\/quote-esign':/);
assert.match(workspace, /'system-dev\/quote-esign':/);
assert.match(workspace, /'quote-esign': FileSignature/);

// 全部報價：種類下拉改為與列徽章同款的藥丸，並與筆數／重置同一底列。
const esignList = read('src/components/tools-center/quote-esign/QuoteEsignList.tsx');
const esignRow = read('src/components/tools-center/quote-esign/QuoteEsignRow.tsx');
assert.equal(esignList.includes('label="種類"'), false, '全部種類下拉必須移除');
assert.equal(esignList.includes('KIND_OPTIONS'), false, '舊種類下拉選項不可殘留');
assert.match(esignList, /const KIND_PILLS: Array<\{/);
assert.match(esignList, /QUOTE_KIND_BADGE_META\.event\.label/);
assert.match(esignList, /QUOTE_KIND_BADGE_META\.web\.label/);
assert.match(esignList, /QUOTE_KIND_BADGE_META\.acceptance\.label/);
assert.match(esignList, /aria-pressed=\{active\}/);
assert.match(esignList, /aria-label="報價種類"/);
assert.match(esignList, /flex flex-wrap items-center justify-between gap-3[\s\S]*aria-label="報價種類"[\s\S]*<PageFilterResultBar/);
assert.match(esignList, /value: 'all',\s*label: '全部'/);
assert.match(esignList, /\{ value: 'all', label: '全部關聯' \}/);
assert.equal(esignList.includes('專案：全部'), false, '專案篩選全部選項改為「全部關聯」');
assert.match(esignList, /\{ value: 'linked', label: '已關聯專案' \}/);
assert.match(esignList, /\{ value: 'unlinked', label: '未關聯專案' \}/);
assert.match(esignRow, /export const QUOTE_KIND_BADGE_META = \{/);
assert.match(esignRow, /event: \{ label: 'BWL'/);
assert.match(esignRow, /web: \{ label: 'BWT'/);
assert.match(esignRow, /acceptance: \{ label: 'BWT 驗收'/);

assert.equal(quoteRelativeTime('2026-12-10T11:59:30.000Z', now), '剛剛');
assert.equal(quoteRelativeTime('2026-12-10T11:30:00.000Z', now), '30 分鐘前');
assert.equal(quoteRelativeTime('2026-12-08T12:00:00.000Z', now), '2 天前');
assert.equal(quoteRelativeTime('', now), '—');

console.log('quote esign checks passed');
