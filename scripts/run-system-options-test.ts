import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const hook = read('src/hooks/useSystemOptions.ts');
assert.match(hook, /export type OptionCategory = 'platform'/);
assert.match(hook, /\.eq\('category', 'platform'\)/);
assert.match(hook, /sort_order: nextOrder/);
assert.match(hook, /patch\.sort_order = sortOrder/);
assert.match(hook, /reorderOptions/);
assert.match(hook, /sortOrder: index \+ 1/);
assert.doesNotMatch(hook, /brand_category/);
assert.doesNotMatch(hook, /project_type/);

const settings = read('src/components/settings/SettingsModule.tsx');
assert.match(settings, /SystemOptionsSettings/);
assert.match(settings, /activeTab === 'options'/);
assert.doesNotMatch(settings, /品牌分類選項/);
assert.doesNotMatch(settings, /項目類型選項/);
assert.doesNotMatch(settings, /brand_category/);
assert.doesNotMatch(settings, /project_type/);

const optionsPage = read('src/components/settings/SystemOptionsSettings.tsx');
assert.match(optionsPage, /開發平台選項/);
assert.match(optionsPage, /addOption\('platform'/);
assert.match(optionsPage, /Pencil/);
assert.match(optionsPage, /<table/);
assert.match(optionsPage, /PageFilterResultBar/);
assert.match(optionsPage, /DragDropContext/);
assert.match(optionsPage, /GripVertical/);
assert.match(optionsPage, /reorderOptions/);
assert.match(optionsPage, /updateOption\(editing\.id, value, sortOrder\)/);
assert.match(optionsPage, /form\.sortOrder/);
assert.match(optionsPage, /請輸入整數排序/);

const website = read('src/components/website/WebsiteFormModal.tsx');
assert.match(website, /optionsByCategory\('platform'\)/);

const migration = read('supabase/migrations/20260826025501_drop_unused_system_option_categories.sql');
assert.match(migration, /brand_category/);
assert.match(migration, /project_type/);
assert.match(migration, /DELETE FROM public\.system_options/);

console.log('system options: ok');
