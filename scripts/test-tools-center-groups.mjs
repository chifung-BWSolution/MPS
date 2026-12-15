import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_STAGES_BY_CATEGORY,
  TOOLS_CENTER_TOOL_IDS_BY_CATEGORY,
} from '../src/lib/toolsCenterCatalog.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appContext = readFileSync(join(root, 'src/context/AppContext.tsx'), 'utf8');
const sidebar = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');

const start = appContext.indexOf("id: 'tools-center'");
assert.ok(start > 0, 'tools-center menu missing');

const finance = appContext.indexOf("id: 'finance'", start);
assert.ok(finance > start, 'tools-center block end not found');
const block = appContext.slice(start, finance);

// 工具中心維持「四分類卡片目錄」：側欄只有四個分類，工具走 hidden 路由。
assert.match(block, /defaultSub: 'home'/, 'tools-center must open the tool overview');
assert.match(block, /\.\.\.TOOLS_CENTER_CATEGORIES\.map/, 'sidebar categories must come from the catalog');
assert.doesNotMatch(block, /collapsibleSections/, 'four categories are already the first level; no extra grouping');
assert.deepEqual(
  TOOLS_CENTER_CATEGORIES.map((category) => category.id),
  ['website-ops', 'copy-distribution', 'media-production', 'quote-delivery'],
  'catalog categories changed unexpectedly',
);

const toolIds = Object.values(TOOLS_CENTER_TOOL_IDS_BY_CATEGORY).flat();
// 每個場景的二級菜單分組必須剛好覆蓋該場景全部工具，不能漏也不能重複。
for (const category of TOOLS_CENTER_CATEGORIES) {
  const staged = Object.values(TOOLS_CENTER_STAGES_BY_CATEGORY[category.id]).flatMap((stage) => stage.toolIds);
  assert.deepEqual(
    [...staged].sort(),
    [...TOOLS_CENTER_TOOL_IDS_BY_CATEGORY[category.id]].sort(),
    `${category.label} 的分組必須覆蓋全部工具`,
  );
}
for (const id of toolIds) {
  assert.ok(block.includes(`id: '${id}'`), `tool ${id} missing from tools-center menu`);
}

// 每個工具頁都必須 hidden（或已 retired），否則會重新長成側欄第三層。
const visibleTools = toolIds.filter((id) => {
  const itemStart = block.indexOf(`id: '${id}'`);
  const itemEnd = block.indexOf('},', itemStart);
  const item = block.slice(itemStart, itemEnd);
  return !item.includes('hidden: true') && !item.includes('retired: true');
});
assert.deepEqual(visibleTools, [], 'tools must stay off the sidebar');

const socialStart = block.indexOf("id: 'social-automation'");
assert.ok(socialStart > 0, 'social-automation missing');
const socialBlock = block.slice(socialStart, block.indexOf('},', socialStart));
assert.match(socialBlock, /badge: 'Demo'/, 'social-automation must show a Demo pill');
assert.match(socialBlock, /caption: '（非公開）'/, 'social-automation must be marked 非公開');
assert.match(socialBlock, /adminOnly: true/, 'social-automation must be admin only');
assert.match(socialBlock, /hidden: true/, 'social-automation must not appear in the sidebar');

for (const retiredId of [
  'hotspot-radar',
  'seo-radar',
  'templates',
  'ai-caption',
  'prompt-library',
  'ai-title',
  'ai-keyword',
  'training-modules',
  'training-progress',
]) {
  const itemStart = block.indexOf(`id: '${retiredId}'`);
  assert.ok(itemStart > 0, `${retiredId} must stay in the menu table`);
  const item = block.slice(itemStart, block.indexOf('},', itemStart));
  assert.match(item, /retired: true/, `${retiredId} must remain retired`);
}

// 側欄只有一層：不再有分組標題或收合狀態，工具中心與其他模塊一樣直接列頁面。
assert.doesNotMatch(sidebar, /groupBySection/, 'Sidebar must not group items into collapsible sections');
assert.doesNotMatch(sidebar, /collapsibleSections/, 'Sidebar must not render section toggles');
assert.doesNotMatch(sidebar, /aria-expanded=/, 'Sidebar must not render section toggles');
assert.match(sidebar, /sidebarNavItems\.map/, 'Sidebar must render the flat list of visible pages');
assert.match(sidebar, /subItem\.badge/, 'Sidebar must render the Demo pill');
assert.match(sidebar, /subItem\.caption/, 'Sidebar must render the 非公開 note');
assert.match(sidebar, /subItem\.adminOnly/, 'Sidebar must hide admin-only tools');

console.log('tools-center groups: ok');
