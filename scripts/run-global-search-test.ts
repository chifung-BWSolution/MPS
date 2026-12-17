import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildClientProjectHash,
  buildGlobalSearchEntries,
  filterGlobalSearchEntries,
  groupGlobalSearchResults,
  resolveClientProjectPage,
  resolveClientProjectSection,
  type GlobalSearchInput,
} from '../src/lib/globalSearch.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const fixture: GlobalSearchInput = {
  masterProjects: [
    {
      id: 'm1',
      name: 'BWL 官網改版',
      clientName: '陳氏集團',
      status: 'active',
      relatedType: 'webandsystem',
      kindLabel: '網站',
    },
  ],
  clientProjects: [
    {
      id: 'c1',
      pitchingId: 'P-2026-001',
      displayName: 'CFB 週年晚宴',
      clientName: 'CFB 公司',
      projectTypeId: 'type-event',
      status: 'following_up',
    },
    {
      id: 'c2',
      pitchingId: 'P-2026-002',
      displayName: 'BWT 商城系統',
      clientName: 'BWT 客戶',
      projectTypeId: 'type-web',
      status: 'confirmed',
    },
    {
      id: 'c3',
      displayName: '未分類項目',
      clientName: '甲公司',
      projectTypeId: 'bwt_system',
      status: 'initial',
    },
  ],
  projectTypes: [
    { id: 'type-event', code: 'bwl_event', display: '活動', section: 'quotation' },
    { id: 'type-web', code: 'bwt_web', display: '網頁', section: 'system-dev' },
  ],
  quotationDocs: [
    {
      id: 'd1',
      fileName: 'CFB_報價單_2026.pdf',
      projectDisplayName: 'CFB 週年晚宴',
      projectClientName: 'CFB 公司',
      docTypeDisplay: '報價單',
      fileUrl: 'https://example.test/cfb.pdf',
    },
    {
      id: 'd2',
      fileName: '沒有檔案網址的報價單.pdf',
      projectDisplayName: 'CFB 週年晚宴',
      projectClientName: 'CFB 公司',
      docTypeDisplay: '報價單',
      fileUrl: null,
    },
  ],
  eventQuotes: [
    {
      id: 'e1',
      quoteNo: 'BWL-2026-001',
      title: '週年晚宴報價',
      customerName: 'CFB 公司',
      status: 'sent',
    },
  ],
  webQuotes: [
    {
      id: 'w1',
      no: 'BWT-2026-003',
      title: '商城系統開發報價',
      client: 'BWT 客戶',
      status: 'draft',
    },
  ],
  tools: [
    {
      id: 'alt-pilot',
      label: 'ALT Pilot',
      subtitle: '圖片 ALT 優化',
      description: '批次產生替代文字',
    },
  ],
};

const entries = buildGlobalSearchEntries(fixture);
const byId = (id: string) => entries.find((entry) => entry.id === id);

console.log('條目建立與目標');

check('每個來源都轉成結果列，缺 id／網址的資料被略過', () => {
  assert.equal(entries.length, 8);
  assert.equal(byId('doc:d2'), undefined);
});

check('我的項目指向 dashboard 項目詳情', () => {
  const entry = byId('master:m1');
  assert.ok(entry);
  assert.equal(entry.group, 'projects');
  assert.equal(entry.typeLabel, '我的項目');
  assert.deepEqual(entry.target, {
    kind: 'hash',
    hash: 'dashboard/project-detail?id=m1',
  });
});

check('客戶項目依類型分市場／開發，依狀態分 Pitching／Project', () => {
  assert.equal(resolveClientProjectSection('type-event', fixture.projectTypes ?? []), 'quotation');
  assert.equal(resolveClientProjectSection('type-web', fixture.projectTypes ?? []), 'system-dev');
  assert.equal(resolveClientProjectSection('bwt_system', []), 'system-dev');
  assert.equal(resolveClientProjectSection('', []), 'quotation');
  assert.equal(resolveClientProjectPage('following_up'), 'pitching');
  assert.equal(resolveClientProjectPage('confirmed'), 'projects');
  assert.equal(resolveClientProjectPage('closed'), 'projects');
  assert.equal(
    buildClientProjectHash('c2', 'confirmed', 'type-web', fixture.projectTypes ?? []),
    'system-dev/projects?id=c2',
  );

  const c1 = byId('client:c1');
  assert.ok(c1);
  assert.equal(c1.typeLabel, '市場項目');
  assert.equal(c1.meta, '跟進中');
  assert.deepEqual(c1.target, { kind: 'hash', hash: 'quotation/pitching?id=c1' });

  const c2 = byId('client:c2');
  assert.ok(c2);
  assert.equal(c2.typeLabel, '開發項目');
  assert.equal(c2.meta, '已確認');
  assert.deepEqual(c2.target, { kind: 'hash', hash: 'system-dev/projects?id=c2' });

  const c3 = byId('client:c3');
  assert.ok(c3);
  assert.deepEqual(c3.target, { kind: 'hash', hash: 'system-dev/pitching?id=c3' });
});

check('報價單文件指向外部檔案，在線報價指向對應工具', () => {
  const doc = byId('doc:d1');
  assert.ok(doc);
  assert.deepEqual(doc.target, { kind: 'external', url: 'https://example.test/cfb.pdf' });
  assert.equal(doc.typeLabel, '報價單');

  const eventQuote = byId('event-quote:e1');
  assert.ok(eventQuote);
  assert.equal(eventQuote.typeLabel, '活動報價');
  assert.equal(eventQuote.meta, '已發送');
  assert.deepEqual(eventQuote.target, {
    kind: 'hash',
    hash: 'tools-center/quote-event?edit=e1',
  });

  const webQuote = byId('web-quote:w1');
  assert.ok(webQuote);
  assert.equal(webQuote.typeLabel, '開發報價');
  assert.equal(webQuote.meta, '草稿');
  assert.deepEqual(webQuote.target, {
    kind: 'hash',
    hash: 'tools-center/quote-web?edit=w1',
  });
});

check('工具指向工具中心對應工具', () => {
  const tool = byId('tool:alt-pilot');
  assert.ok(tool);
  assert.equal(tool.typeLabel, '工具');
  assert.deepEqual(tool.target, { kind: 'hash', hash: 'tools-center/alt-pilot' });
});

console.log('\n搜尋與分組');

check('空查詢依項目、報價、工具分組且保留原始順序', () => {
  const sections = groupGlobalSearchResults(entries, '', 10);
  assert.deepEqual(
    sections.map((section) => section.label),
    ['項目', '報價', '工具'],
  );
  assert.deepEqual(
    sections[0].items.map((item) => item.id),
    ['master:m1', 'client:c1', 'client:c2', 'client:c3'],
  );
});

check('關鍵字可比對項目名稱、客戶、編號、檔名與描述，大小寫不拘', () => {
  const cfb = filterGlobalSearchEntries(entries, 'cfb').map((entry) => entry.id);
  assert.ok(cfb.includes('client:c1'));
  assert.ok(cfb.includes('doc:d1'));
  assert.ok(cfb.includes('event-quote:e1'));

  const alt = filterGlobalSearchEntries(entries, 'ALT').map((entry) => entry.id);
  assert.deepEqual(alt, ['tool:alt-pilot']);

  const altDesc = filterGlobalSearchEntries(entries, 'alt 替代').map((entry) => entry.id);
  assert.deepEqual(altDesc, ['tool:alt-pilot']);

  const byCode = filterGlobalSearchEntries(entries, 'P-2026-002').map((entry) => entry.id);
  assert.deepEqual(byCode, ['client:c2']);

  const byTypeLabel = filterGlobalSearchEntries(entries, '活動報價').map((entry) => entry.id);
  assert.deepEqual(byTypeLabel, ['event-quote:e1']);
});

check('多字詞是 AND 比對', () => {
  const ids = filterGlobalSearchEntries(entries, 'CFB 晚宴').map((entry) => entry.id);
  assert.deepEqual(ids, ['client:c1', 'doc:d1', 'event-quote:e1']);
  assert.deepEqual(filterGlobalSearchEntries(entries, 'CFB 不存在'), []);
});

check('名稱命中排在只有關鍵字命中的前面', () => {
  const custom = buildGlobalSearchEntries({
    masterProjects: [
      { id: 'x1', name: 'Beta 項目', clientName: 'Alpha 客戶' },
      { id: 'x2', name: 'Alpha 項目', clientName: 'Beta 客戶' },
    ],
  });
  const ids = filterGlobalSearchEntries(custom, 'alpha').map((entry) => entry.id);
  assert.deepEqual(ids, ['master:x2', 'master:x1']);
});

check('每組限制回傳數量，找不到時回空陣列', () => {
  const many = buildGlobalSearchEntries({
    masterProjects: Array.from({ length: 12 }, (_, i) => ({
      id: `m${i}`,
      name: `大量項目 ${i}`,
    })),
  });
  assert.equal(filterGlobalSearchEntries(many, '大量項目', 8).length, 8);
  // 項目 2 筆、報價 2 筆、工具 1 筆（工具只有 1 筆可列）。
  assert.equal(filterGlobalSearchEntries(entries, '', 2).length, 5);
  assert.deepEqual(filterGlobalSearchEntries(entries, 'zzz-no-hit'), []);
  assert.deepEqual(groupGlobalSearchResults(entries, 'zzz-no-hit'), []);
});

console.log('\n介面接線');

check('頂欄搜尋按鈕與 ⌘K 都開同一個全局搜尋面板', () => {
  const appLayout = read('src/components/layout/AppLayout.tsx');
  assert.match(appLayout, /GlobalSearchPalette/);
  assert.match(appLayout, /onOpenSearch=\{openGlobalSearch\}/);
  assert.match(appLayout, /event\.key\.toLowerCase\(\) !== 'k'/);
  assert.doesNotMatch(appLayout, /FOCUS_TOOLS_SEARCH_EVENT/);

  const globalNav = read('src/components/layout/GlobalNav.tsx');
  assert.match(globalNav, /onOpenSearch/);
  assert.match(globalNav, /搜尋項目、報價、工具/);
  assert.doesNotMatch(globalNav, /FOCUS_TOOLS_SEARCH_EVENT/);

  const toolsBar = read('src/components/layout/ToolsWorkspaceBar.tsx');
  assert.doesNotMatch(toolsBar, /FOCUS_TOOLS_SEARCH_EVENT/);
});

check('面板涵蓋項目、報價單、活動／網頁在線報價與工具', () => {
  const palette = read('src/components/layout/GlobalSearchPalette.tsx');
  for (const source of [
    'useProjects',
    'useQuotationClientProjects',
    'useQuotationProjectTypes',
    'useQuotationDocsList',
    'useEventQuotes',
    'useWebQuotes',
    'useToolsCenterCatalog',
  ]) {
    assert.match(palette, new RegExp(source));
  }
  assert.match(palette, /搜尋項目、報價、工具/);
});

check('Pitching 詳情頁本地命令面板優先攔截 ⌘K', () => {
  const pitching = read('src/components/quotation/PitchingModule.tsx');
  assert.match(pitching, /addEventListener\('keydown', onKey, true\)/);
  assert.match(pitching, /stopImmediatePropagation\(\)/);
  assert.match(pitching, /PitchingCommandPalette/);
});

console.log(`\n全部 ${passed} 項通過`);
