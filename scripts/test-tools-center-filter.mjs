import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOOLS_CENTER_SORT_OPTIONS,
  TOOLS_CENTER_STATUS_OPTIONS,
  countByStatus,
  filterTools,
  isFilterActive,
  normalizeQuery,
  sortTools,
} from '../src/lib/toolsCenterFilters.ts';
import {
  TOOLS_CENTER_TOOL_META,
} from '../src/components/tools-center/toolsCenterCatalogMeta.ts';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_TOOL_IDS_BY_CATEGORY,
} from '../src/lib/toolsCenterCatalog.ts';

/**
 * 工具中心篩選列：狀態（互斥）與 AI 能力（獨立開關）必須能自由交集。
 * 這裡鎖住資料模型與純邏輯，避免有人把 AI 又塞回生命週期狀態。
 */

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalogSource = readFileSync(
  join(root, 'src/components/tools-center/ToolsCenterCatalog.tsx'),
  'utf8',
);
const sidebarSource = readFileSync(join(root, 'src/components/layout/Sidebar.tsx'), 'utf8');

const toolIds = Object.values(TOOLS_CENTER_TOOL_IDS_BY_CATEGORY).flat();
assert.ok(toolIds.length > 0, 'catalog must expose tools');
assert.equal(new Set(toolIds).size, toolIds.length, 'tool ids must stay unique');
// 不要寫死每個場景的工具數：每次加工具都要改一次測試，等於沒有守住東西。
// 守的是「每個場景都有掛工具」與「對應表沒有多出、漏掉分類」。
assert.deepEqual(
  Object.keys(TOOLS_CENTER_TOOL_IDS_BY_CATEGORY).sort(),
  TOOLS_CENTER_CATEGORIES.map((category) => category.id).sort(),
  '每個場景都要有工具對應，也不可以多出目錄沒有的場景',
);
for (const category of TOOLS_CENTER_CATEGORIES) {
  assert.ok(
    TOOLS_CENTER_TOOL_IDS_BY_CATEGORY[category.id].length >= 2,
    `${category.label} 至少要有兩個工具`,
  );
}

// 每張卡都要有：生命週期狀態、AI 能力、排序用日期。三者缺一都會讓篩選或排序失真。
for (const id of toolIds) {
  const meta = TOOLS_CENTER_TOOL_META[id];
  assert.ok(meta, `meta missing for ${id}`);
  assert.ok(['live', 'new', 'demo'].includes(meta.status), `${id} 狀態必須是 live/new/demo`);
  assert.equal(typeof meta.ai, 'boolean', `${id} 必須明示是否具備 AI 能力`);
  assert.match(meta.updatedAt, /^\d{4}-\d{2}-\d{2}$/, `${id} 需要 YYYY-MM-DD 的 updatedAt`);
  assert.ok(meta.updatedAt >= '2026-01-01', `${id} updatedAt 應是實際日期`);
}

const tools = toolIds.map((id) => ({ id, label: id, meta: TOOLS_CENTER_TOOL_META[id] }));
const filters = (overrides = {}) => ({
  query: '',
  status: 'all',
  aiOnly: false,
  ...overrides,
});

// 迴歸：舊版把「AI 工具」當成一種狀態，導致「已上線 + AI」永遠為空。
const liveAi = filterTools(tools, filters({ status: 'live', aiOnly: true }));
assert.ok(liveAi.length > 0, '必須能同時篩「已上線 + AI」');
assert.ok(
  liveAi.every((tool) => tool.meta.status === 'live' && tool.meta.ai),
  '已上線 + AI 的結果必須同時符合兩個維度',
);

const aiOnly = filterTools(tools, filters({ aiOnly: true }));
assert.ok(aiOnly.length > 0 && aiOnly.length < tools.length, 'AI 開關要真的縮小集合');
assert.ok(aiOnly.every((tool) => tool.meta.ai), 'AI 開關只留具備 AI 能力的工具');

const newAi = filterTools(tools, filters({ status: 'new', aiOnly: true }));
assert.ok(newAi.every((tool) => tool.meta.status === 'new'), '狀態篩選不可被 AI 開關蓋掉');

// 三種狀態 + 全部狀態的數量必須加總回總數。
const counts = countByStatus(tools);
assert.equal(counts.all, tools.length);
assert.equal(counts.live + counts.new + counts.demo, tools.length);

// 關鍵字：名稱、副標、說明與場景文字都算命中。
const byLabel = filterTools(tools, filters({ query: normalizeQuery('  ALT  ') }));
assert.deepEqual(byLabel.map((tool) => tool.id), ['alt-pilot']);
const bySceneText = filterTools(tools, filters({ query: normalizeQuery('報價') }), 'default', '活動策劃');
assert.ok(bySceneText.length >= 3, '場景與工具說明都要能被關鍵字命中');

// 排序：預設保留目錄順序；最新上架依日期遞減；名稱依中文排序。
const defaultOrder = sortTools(tools, 'default').map((tool) => tool.id);
assert.deepEqual(defaultOrder, toolIds, '預設排序不可打亂目錄順序');
const newest = sortTools(tools, 'newest');
for (let index = 1; index < newest.length; index += 1) {
  assert.ok(
    newest[index - 1].meta.updatedAt >= newest[index].meta.updatedAt,
    '最新上架必須依 updatedAt 遞減',
  );
}
const byName = sortTools(tools, 'name').map((tool) => tool.label);
assert.deepEqual(byName, [...byName].sort((a, b) => a.localeCompare(b, 'zh-Hant')));

// 篩選列選項與「是否已套用條件」。
assert.deepEqual(
  TOOLS_CENTER_STATUS_OPTIONS.map((option) => option.value),
  ['all', 'live', 'new', 'demo'],
  '狀態膠囊只放生命週期，AI 不可混進來',
);
assert.ok(
  TOOLS_CENTER_SORT_OPTIONS.some((option) => option.value === 'newest'),
  '排序選單要包含最新上架',
);
assert.equal(isFilterActive(filters()), false);
assert.equal(isFilterActive(filters({ aiOnly: true })), true);
assert.equal(isFilterActive(filters({ status: 'new' })), true);
assert.equal(isFilterActive(filters({ query: 'x' })), true);

// 原始碼層面的守門：AI 不再以狀態身分參與比較，側欄改用新導航。
assert.doesNotMatch(
  catalogSource,
  /meta\.status === 'ai'/,
  'AI 不應再被當成生命週期狀態比較',
);
assert.match(catalogSource, /useToolsCenterCatalog/, '卡片牆必須與側欄共用同一份目錄');
assert.match(catalogSource, /useDebouncedValue\(queryInput, 200\)/, '搜尋需 200ms 去抖');
assert.match(catalogSource, /找不到符合條件的工具/, '空狀態文案需存在');
assert.match(catalogSource, /清除搜尋/, '空狀態需提供清除搜尋');
assert.match(catalogSource, /回到全部工具/, '空狀態需提供回到全部工具');
assert.match(sidebarSource, /ToolsCenterSidebarNav/, '工具中心側欄需走三段式導航');

console.log('tools-center filter: ok');
