import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUOTE_PROJECT_REQUIRED_MESSAGE,
  buildQuoteToolEditHash,
  canWriteQuoteProjectId,
  filterProjectsForQuoteKind,
  isQuoteProjectLinked,
  matchesQuoteProjectScope,
  normalizeQuoteProjectId,
  parseQuoteToolLink,
  quoteProjectPickerCopy,
  quoteProjectSectionForKind,
  requireQuoteProjectId,
} from '../src/lib/quoteProjectGuard.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('quoteProjectGuard 純規則');

check('空白／null 視為未關聯', () => {
  assert.equal(normalizeQuoteProjectId(null), '');
  assert.equal(normalizeQuoteProjectId(undefined), '');
  assert.equal(normalizeQuoteProjectId('   '), '');
  assert.equal(normalizeQuoteProjectId(' proj-1 '), 'proj-1');
  assert.equal(isQuoteProjectLinked('proj-1'), true);
  assert.equal(isQuoteProjectLinked(''), false);
});

check('requireQuoteProjectId 必填攔截與 trim', () => {
  assert.throws(() => requireQuoteProjectId(null), new RegExp(QUOTE_PROJECT_REQUIRED_MESSAGE));
  assert.throws(() => requireQuoteProjectId('   '), new RegExp(QUOTE_PROJECT_REQUIRED_MESSAGE));
  assert.equal(requireQuoteProjectId(' proj-1 '), 'proj-1');
  assert.throws(() => requireQuoteProjectId('', '自訂訊息'), /自訂訊息/);
});

check('已有關聯不可改寫成空值', () => {
  assert.equal(canWriteQuoteProjectId('proj-1', 'proj-2'), true);
  assert.equal(canWriteQuoteProjectId(null, 'proj-1'), true);
  assert.equal(canWriteQuoteProjectId('proj-1', ''), false);
  assert.equal(canWriteQuoteProjectId('proj-1', null), false);
  assert.equal(canWriteQuoteProjectId(null, null), false);
});

check('報價種類對應模組分類', () => {
  assert.equal(quoteProjectSectionForKind('event'), 'quotation');
  assert.equal(quoteProjectSectionForKind('web'), 'system-dev');
});

const marketAllowed = ['type-bwl', 'type-bwg', 'bwl_event', 'bwg_gift'];
const devAllowed = ['type-bwt', 'bwt_web', 'bwt_system'];

check('項目過濾：依報價種類預設只顯示對應分類', () => {
  const projects = [
    { id: 'p-market', projectTypeId: 'type-bwl' },
    { id: 'p-dev', projectTypeId: 'type-bwt' },
    { id: 'p-legacy', projectTypeId: '' },
  ];
  assert.deepEqual(
    filterProjectsForQuoteKind(projects, marketAllowed).map((p) => p.id),
    ['p-market', 'p-legacy'],
  );
  assert.deepEqual(
    filterProjectsForQuoteKind(projects, devAllowed).map((p) => p.id),
    ['p-dev', 'p-legacy'],
  );
});

check('項目過濾：顯示全部項目時不過濾', () => {
  const projects = [
    { id: 'p-market', projectTypeId: 'type-bwl' },
    { id: 'p-dev', projectTypeId: 'type-bwt' },
  ];
  assert.deepEqual(
    filterProjectsForQuoteKind(projects, marketAllowed, true).map((p) => p.id),
    ['p-market', 'p-dev'],
  );
});

check('projectTypes 陣列也參與比對', () => {
  assert.equal(matchesQuoteProjectScope({ projectTypes: ['type-bwt'] }, devAllowed), true);
  assert.equal(matchesQuoteProjectScope({ projectTypes: ['type-bwt'] }, marketAllowed), false);
});

check('選項目彈窗文案依模式切換', () => {
  assert.match(quoteProjectPickerCopy('create', 'event').confirmLabel, /建立報價單/);
  assert.match(quoteProjectPickerCopy('create', 'web').title, /開發報價單/);
  assert.match(quoteProjectPickerCopy('import', 'event').title, /匯入/);
  assert.match(quoteProjectPickerCopy('duplicate', 'web').title, /複製/);
  assert.match(quoteProjectPickerCopy('bind', 'event').title, /關聯/);
});

check('深連結解析：?pitching 與 ?edit', () => {
  assert.deepEqual(
    parseQuoteToolLink('#tools-center/quote-event?pitching=abc&edit=xyz'),
    { pitchingId: 'abc', editId: 'xyz' },
  );
  assert.deepEqual(parseQuoteToolLink('#tools-center/quote-event?pitching=abc'), {
    pitchingId: 'abc',
    editId: '',
  });
  assert.deepEqual(parseQuoteToolLink('#tools-center/quote-web'), { pitchingId: '', editId: '' });
  assert.equal(buildQuoteToolEditHash('event', 'q-1'), '#tools-center/quote-event?edit=q-1');
  assert.equal(buildQuoteToolEditHash('web', ' q-2 '), '#tools-center/quote-web?edit=q-2');
});

console.log('Phase 1：QuoteProjectPickerDialog');

check('具備選取、新建、必填攔截與新建後直接回傳 id', () => {
  const src = read('src/components/quotation/QuoteProjectPickerDialog.tsx');
  assert.match(src, /useQuotationClientProjects/);
  assert.match(src, /useQuotationClientList/);
  assert.match(src, /useActiveStaffOptions/);
  assert.match(src, /SearchableSelect/);
  assert.match(src, /PitchingFormModal/);
  assert.match(src, /QuotationSectionProvider/);
  assert.match(src, /顯示全部項目/);
  assert.match(src, /QUOTE_PROJECT_REQUIRED_MESSAGE/);
  assert.match(src, /setSelectedId\(data\.id\)/);
  assert.match(src, /await onConfirm\(data\.id\)/);
  assert.match(src, /onCreateClient=\{addClient\}/);
});

console.log('Phase 2：工具中心、編輯器與列表');

check('QuoteEventTool／QuoteWebTool 入口全走選項目彈窗與深連結', () => {
  for (const file of [
    'src/components/tools-center/quote-event/QuoteEventTool.tsx',
    'src/components/tools-center/quote-web/QuoteWebTool.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /QuoteProjectPickerDialog/);
    assert.match(src, /parseQuoteToolLink/);
    assert.match(src, /clearQuoteToolParam\('edit'\)/);
    assert.match(src, /fetchEventQuote|fetchWebQuote/);
    assert.match(src, /pendingImport/);
    assert.match(src, /mode="create"/);
    assert.match(src, /mode="import"/);
    assert.doesNotMatch(src, /已改為空白報價單/);
  }
});

check('編輯器顯示關聯項目並在 persist 驗證 project_id', () => {
  for (const file of [
    'src/components/tools-center/quote-event/EventQuoteEditor.tsx',
    'src/components/tools-center/quote-web/WebQuoteBuilder.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /QuoteLifecyclePanel/);
    assert.match(src, /projectId=/);
    assert.match(src, /requireQuoteProjectId/);
  }
  const eventSrc = read('src/components/tools-center/quote-event/EventQuoteEditor.tsx');
  assert.match(eventSrc, /const persist = async[\s\S]*requireQuoteProjectId\(q\.project_id\)/);
  const webSrc = read('src/components/tools-center/quote-web/WebQuoteBuilder.tsx');
  assert.match(webSrc, /const persist = async[\s\S]*requireQuoteProjectId\(meta\.project_id\)/);
});

check('列表顯示關聯項目／未關聯警告，複製先開選項目彈窗', () => {
  for (const file of [
    'src/components/tools-center/quote-event/EventQuoteList.tsx',
    'src/components/tools-center/quote-web/WebQuoteList.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /QuoteProjectPickerDialog/);
    assert.match(src, /mode="duplicate"/);
    assert.match(src, /未關聯項目/);
    assert.match(src, /defaultProjectId=\{duplicateSource\?\.project_id \?\? null\}/);
  }
});

console.log('Phase 3：Hooks 與生命週期面板');

check('Hooks create/update/duplicate 強制 project_id', () => {
  const eventHook = read('src/hooks/useEventQuotes.ts');
  assert.match(eventHook, /requireQuoteProjectId\(input\.project_id\)/);
  assert.match(eventHook, /async \(source: EventQuote, targetProjectId: string\)/);
  assert.match(eventHook, /requireQuoteProjectId\(targetProjectId\)/);
  assert.doesNotMatch(eventHook, /project_id: null/);
  const webHook = read('src/hooks/useWebQuotes.ts');
  assert.match(webHook, /requireQuoteProjectId\(input\.project_id\)/);
  assert.match(webHook, /async \(source: WebQuote, targetProjectId: string\)/);
  assert.match(webHook, /requireQuoteProjectId\(targetProjectId\)/);
});

check('QuoteLifecyclePanel 移除解除關聯，新增專案改用 PitchingFormModal', () => {
  const src = read('src/components/tools-center/quote-shared/QuoteLifecyclePanel.tsx');
  assert.doesNotMatch(src, /unlinkProject/);
  assert.doesNotMatch(src, /解除關聯/);
  assert.doesNotMatch(src, /project_id:\s*''/);
  assert.match(src, /PitchingFormModal/);
  assert.match(src, /QuotationSectionProvider/);
  assert.match(src, /setShowCreateProject\(true\)/);
  assert.match(src, /請先關聯客戶項目再發送/);
  assert.match(src, /請先關聯客戶項目再建立新版本/);
});

console.log('Phase 4：報價單列表整合');

check('QuotationDocsList 雙分頁、預設線上報價單、動態 kicker', () => {
  const src = read('src/components/quotation/QuotationDocsList.tsx');
  assert.match(src, /QuotationOnlineQuotesTab/);
  assert.match(src, /useState<'online' \| 'docs'>\('online'\)/);
  assert.match(src, /線上報價單/);
  assert.match(src, /已上傳文件/);
  assert.match(src, /moduleId === 'system-dev' \? '開發項目 · 報價與財務' : '市場項目 · 報價與財務'/);
});

check('線上報價單分頁支援新增／編輯／簽署台／補綁', () => {
  const src = read('src/components/quotation/QuotationOnlineQuotesTab.tsx');
  assert.match(src, /useEventQuotes/);
  assert.match(src, /useWebQuotes/);
  assert.match(src, /QuoteProjectPickerDialog/);
  assert.match(src, /mode="create"/);
  assert.match(src, /mode="bind"/);
  assert.match(src, /buildQuoteToolHash/);
  assert.match(src, /staff_link_project/);
  assert.match(src, /subModule=\{toolSubModule\}/);
  assert.match(src, /subModule="quote-esign"/);
  assert.match(src, /待補綁/);
});

console.log('Phase 5：Edge Function 與 migration');

check('quote-public 拒絕解綁並阻止未關聯舊單流轉', () => {
  const src = read('supabase/functions/quote-public/index.ts');
  assert.match(src, /isQuoteProjectLinked/);
  assert.match(
    src,
    /async function handleSend[\s\S]*isQuoteProjectLinked\(quote\.project_id\)[\s\S]*請先關聯客戶項目再發送/,
  );
  assert.match(
    src,
    /async function handleNewVersion[\s\S]*isQuoteProjectLinked\(quote\.project_id\)[\s\S]*請先關聯客戶項目再建立新版本/,
  );
  assert.match(src, /async function handleLink[\s\S]*if \(!projectId\) fail\(400, "project_required"/);
  assert.doesNotMatch(src, /project_id:\s*projectId \|\| null/);
  assert.doesNotMatch(src, /"unlink"/);
});

check('migration 加上 NOT VALID CHECK 與 ON DELETE RESTRICT', () => {
  const sql = read('supabase/migrations/20261215150000_quote_project_required.sql');
  assert.match(sql, /event_quotes_project_id_required[\s\S]*CHECK \(project_id IS NOT NULL AND btrim\(project_id\) <> ''\) NOT VALID/);
  assert.match(sql, /web_quotes_project_id_required[\s\S]*CHECK \(project_id IS NOT NULL AND btrim\(project_id\) <> ''\) NOT VALID/);
  assert.match(sql, /event_quotes_project_id_fkey[\s\S]*ON DELETE RESTRICT/);
  assert.match(sql, /web_quotes_project_id_fkey[\s\S]*ON DELETE RESTRICT/);
});

console.log(`\nquote project enforcement checks passed (${passed})`);
