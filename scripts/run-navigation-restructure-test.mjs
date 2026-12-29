import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 導航契約測試（v4.1：平面設計已刪除、側欄改單層）。
 *
 * 1. 一級菜單 12 個，且不再有平面設計／供應管理／專案策劃。
 * 2. 平面設計頁面與路由完全移除；舊網址落在行銷管理首頁。
 * 3. 舊網址 alias 必達新落點（供應商、舊報表、舊文章、專案詳情）。
 * 4. 側欄不收合分組。系統設定用靜態分段標題，其他模組仍是平鋪清單。
 * 5. 所有子頁 id 唯一、所有 `linkTo` 目標真實存在。
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const appContext = read('src/context/AppContext.tsx');

const MENU_START = appContext.indexOf('export const mainMenuItems');
const MENU_END = appContext.indexOf('interface AppContextType');
assert.ok(MENU_START > 0 && MENU_END > MENU_START, 'mainMenuItems not found');
const menuSource = appContext.slice(MENU_START, MENU_END);

/** Read a `const name = [ ... ];` array body with bracket matching. */
function arrayBody(name) {
  const start = appContext.indexOf(`const ${name}`);
  assert.ok(start > 0, `${name} not found`);
  const open = appContext.indexOf('= [', start) + 2;
  assert.ok(open > 1, `${name} array initializer not found`);
  let depth = 0;
  for (let i = open; i < appContext.length; i += 1) {
    const ch = appContext[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return appContext.slice(open + 1, i);
    }
  }
  throw new Error(`${name} array not closed`);
}

const sharedQuotationSections = arrayBody('quotationSectionSubMenus');

/** Top-level module blocks: `  {` + `    id: '...'` */
const moduleBlocks = menuSource
  .split(/\r?\n  \{\r?\n/)
  .slice(1)
  .map((raw) => raw.slice(0, raw.lastIndexOf('\n  },')));
assert.equal(moduleBlocks.length, 12, '一級菜單必須是 12 個');

const modules = moduleBlocks.map((block) => {
  const id = block.match(/id: '([^']+)'/)?.[1];
  const label = block.match(/label: '([^']+)'/)?.[1];
  assert.ok(id && label, 'module block must expose id and label');
  const subMenus = block.includes('subMenus: quotationSectionSubMenus')
    ? sharedQuotationSections
    : arrayBody2(block);
  return { id, label, block, subMenus };
});

/** Submenu body inside a module block (the `subMenus: [...]` array). */
function arrayBody2(block) {
  const start = block.indexOf('subMenus: [');
  assert.ok(start >= 0, 'module block must define subMenus');
  let depth = 0;
  const open = block.indexOf('[', start);
  for (let i = open; i < block.length; i += 1) {
    const ch = block[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return block.slice(open + 1, i);
    }
  }
  throw new Error('subMenus array not closed');
}

// 1. 一級菜單：12 項、無退役項。供應商及藝人是六字，超級管理員是五字，其餘維持四字。
assert.deepEqual(
  modules.map((m) => [m.id, m.label]),
  [
    ['dashboard', '工作首頁'],
    ['day-report', '工作匯報'],
    ['quotation', '市場項目'],
    ['system-dev', '開發項目'],
    ['website', '網站系統'],
    ['marketing', '廣告管理'],
    ['video', '影片製作'],
    ['talent', '供應商及藝人'],
    ['tools-center', '工具中心'],
    ['finance', '會計財務'],
    ['settings', '系統設定'],
    ['super-admin', '超級管理員'],
  ],
  '一級菜單必須維持 12 個，超級管理員排在系統設定之後',
);
for (const removed of ['graphic-design', 'supplier', 'project', 'articles', 'report']) {
  assert.ok(!appContext.includes(`    id: '${removed}',`), `${removed} 不可再是一級菜單`);
}

// 2. 平面設計：頁面、路由、檔案全部移除。
const byId = new Map(modules.map((m) => [m.id, m]));
const submenuIds = (moduleId) => {
  const module = byId.get(moduleId);
  assert.ok(module, `${moduleId} module missing`);
  return [...module.subMenus.matchAll(/id: '([^']+)'/g)].map((m) => m[1]);
};
assert.ok(!submenuIds('marketing').includes('design-records'), '平面設計記錄必須完全移除');
assert.equal(existsSync(join(root, 'src/components/marketing/design-records')), false, 'design-records 目錄應已刪除');
assert.equal(existsSync(join(root, 'src/components/graphic-design')), false, 'graphic-design 目錄應已刪除');
assert.doesNotMatch(read('src/components/marketing/MarketingModule.tsx'), /design-records|DesignRecords/);

// 舊網址落在行銷管理首頁（模塊預設頁）。
assert.match(
  appContext,
  /if \(module === 'graphic-design'\) \{\s*return \{ module: 'marketing', subModule: resolveSubModule\('marketing'\) \};/,
);
assert.match(
  appContext,
  /if \(module === 'marketing' && sub === 'graphic-design'\) \{\s*return \{ module: 'marketing', subModule: resolveSubModule\('marketing'\) \};/,
);

// 3. 其餘舊網址 alias 必達新落點。
assert.match(
  appContext,
  /module === 'supplier' \|\|[\s\S]{0,120}module === 'finance' && \(sub === 'suppliers' \|\| sub === 'supplier-types'\)[\s\S]{0,160}module: 'talent',\s*subModule: sub === 'supplier-types' \? 'supplier-types' : 'suppliers'/,
);
assert.match(appContext, /if \(module === 'report'\) \{\s*return \{ module: 'day-report', subModule: 'team-view' \};/);
assert.match(appContext, /if \(module === 'articles'\) \{\s*return \{ module: 'tools-center', subModule: 'home' \};/);
assert.match(
  appContext,
  /if \(module === 'project'\) \{\s*return \{[\s\S]{0,160}?sub === 'detail' \? 'project-detail' : resolveSubModule\('dashboard'\)/,
);

// 4. 落點頁面真的存在。
assert.ok(submenuIds('talent').includes('suppliers'), '供應商及藝人必須接收供應商管理');
assert.ok(submenuIds('talent').includes('supplier-types'), '供應商及藝人必須接收供應商類型');
assert.ok(!submenuIds('finance').includes('suppliers'), '會計財務不再放供應商管理');
assert.ok(!submenuIds('finance').includes('supplier-types'), '會計財務不再放供應商類型');
assert.match(
  byId.get('talent').subMenus,
  /id: 'list', label: '藝人列表', section: '藝人'/,
);
assert.match(
  byId.get('talent').subMenus,
  /id: 'suppliers', label: '供應商管理', section: '供應商'/,
);
assert.match(
  byId.get('talent').subMenus,
  /id: 'supplier-types', label: '供應商類型', section: '設定'/,
);
assert.ok(!submenuIds('website').includes('usage'), '用量管理已移到超級管理員');
assert.ok(!submenuIds('system-dev').includes('dev-rules'), '志豐開發規則已移到超級管理員');
assert.deepEqual(submenuIds('super-admin'), ['usage', 'dev-rules'], '超級管理員側欄要有用量管理與志豐開發規則');
assert.match(
  appContext,
  /if \(module === 'website' && sub === 'usage'\) \{\s*return \{ module: 'super-admin', subModule: 'usage' \};/,
);
assert.match(
  appContext,
  /if \(module === 'system-dev' && sub === 'dev-rules'\) \{\s*return \{ module: 'super-admin', subModule: 'dev-rules' \};/,
);
assert.ok(submenuIds('dashboard').includes('project-detail'), '工作首頁必須掛上項目詳情');
assert.match(
  modules.find((m) => m.id === 'dashboard').subMenus,
  /id: 'project-detail',\s*label: '項目詳情',\s*hidden: true/,
  '項目詳情是 hidden 路由',
);

// 5. 每個模塊：子頁 id 唯一、linkTo 目標存在。
const toolIds = new Set(submenuIds('tools-center'));
for (const module of modules) {
  const ids = submenuIds(module.id);
  if (module.id === 'quotation' || module.id === 'system-dev') continue; // shared array
  assert.equal(new Set(ids).size, ids.length, `${module.id} 子頁 id 重複`);

  for (const match of module.subMenus.matchAll(/linkTo: \{ module: '([^']+)', subModule: '([^']+)' \}/g)) {
    const [, targetModule, targetSub] = match;
    assert.ok(byId.has(targetModule), `${module.id} linkTo 指向不存在的模塊 ${targetModule}`);
    assert.ok(
      submenuIds(targetModule).includes(targetSub),
      `${module.id} linkTo 指向不存在的頁面 ${targetModule}/${targetSub}`,
    );
  }
}
assert.equal(new Set(toolIds).size, toolIds.size, '工具中心 id 不可重複');

// 6. 側欄不收合分組。系統設定用靜態分段標題；其他模組仍是平鋪清單。
assert.doesNotMatch(appContext, /collapsibleSections/);
assert.doesNotMatch(appContext, /defaultCollapsedSections/);
const sidebar = read('src/components/layout/Sidebar.tsx');
assert.doesNotMatch(sidebar, /groupBySection/);
assert.doesNotMatch(sidebar, /collapsibleSections/);
assert.doesNotMatch(sidebar, /aria-expanded/);
assert.doesNotMatch(sidebar, /collapsedSections/);
assert.match(sidebar, /settingsNavSections/, '系統設定側欄要依 section 顯示分段標題');
assert.match(sidebar, /sidebarNavItems\.map/, '側欄必須直接列出可見頁面');

// 7. 首頁死鏈修復：近期活動指向真實工作匯報頁。
const recentActivity = read('src/components/dashboard/RecentActivity.tsx');
assert.match(recentActivity, /module="day-report"/);
assert.match(recentActivity, /subModule="team-view"/);
assert.doesNotMatch(recentActivity, /module="report"/);

// 8. 我的項目 / 項目進度面板穿透到項目詳情。
for (const file of [
  'src/components/dashboard/MyProjects.tsx',
  'src/components/dashboard/ProjectProgressPanel.tsx',
]) {
  const source = read(file);
  assert.match(source, /openDashboardProjectDetail/, `${file} 卡片要可點入詳情`);
  assert.match(source, /isModifiedClick/, `${file} 要保留 Ctrl/Cmd 新分頁`);
}
// 只有具備 projects.id 的卡片才連去詳情，避免 Asana 任務 gid 落入「找不到項目」。
assert.match(
  read('src/components/dashboard/MyProjects.tsx'),
  /isProjectHubId\(project\.id\)/,
  'MyProjects 需以項目主檔 id 判斷是否可點',
);

// 9. 路由殼不再 import 已刪除的模組。
const home = read('src/components/home.tsx');
for (const removed of ['components/project/', 'components/articles/', 'components/report/', 'components/graphic-design/', 'components/supplier/', 'design-records/']) {
  assert.ok(!home.includes(removed), `home.tsx 仍引用 ${removed}`);
}
for (const required of [
  '@/components/dashboard/DashboardModule',
  '@/components/marketing/MarketingModule',
  '@/components/finance/FinanceModule',
]) {
  assert.ok(home.includes(required), `home.tsx 缺少 ${required}`);
}

console.log('navigation restructure: ok');
