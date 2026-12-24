import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const menu = read('src/context/AppContext.tsx');
// 供應管理已撤出一級菜單。供應商管理留在「供應商」，供應商類型改掛「設定」。
assert.doesNotMatch(menu, /id: 'supplier',\s*\n\s*label: '供應管理'/);
assert.match(menu, /id: 'suppliers', label: '供應商管理', section: '供應商'/);
assert.match(menu, /id: 'supplier-types', label: '供應商類型', section: '設定'/);
assert.match(menu, /module === 'supplier'/);
assert.match(menu, /sub === 'supplier-types' \? 'supplier-types' : 'suppliers'/);

const talentModule = read('src/components/talent/TalentModule.tsx');
assert.match(talentModule, /case 'suppliers'/);
assert.match(talentModule, /case 'supplier-types'/);
assert.match(talentModule, /SupplierModule/);
assert.doesNotMatch(read('src/components/finance/FinanceModule.tsx'), /case 'suppliers'/);

const module = read('src/components/finance/supplier/SupplierModule.tsx');
assert.match(module, /title: '供應商管理'/);
assert.match(module, /SupplierTypesSettings/);
assert.match(module, /active === 'supplier-types'/);
assert.doesNotMatch(module, /此供應商子頁面已移除/);

const hook = read('src/hooks/useSupplierTypes.ts');
assert.match(hook, /from\('supplier_types'\)/);
assert.match(hook, /const addType/);
assert.match(hook, /const updateType/);
assert.match(hook, /const deleteType/);
assert.match(hook, /const countUsage/);
assert.match(hook, /countExact\('suppliers'/);
assert.match(hook, /countExact\('expenses'/);

const page = read('src/components/finance/supplier/SupplierTypesSettings.tsx');
assert.match(page, /useSupplierTypes/);
assert.match(page, /SUPPLIER_TYPE_CATEGORIES/);
assert.match(page, /新增類型/);
assert.match(page, /顯示名稱/);
assert.match(page, /分類/);
assert.doesNotMatch(page, /DeleteConfirmModal/);
assert.doesNotMatch(page, /Trash2/);

const migration = read('supabase/migrations/20260903082743_expand_suppliers_and_create_supplier_types.sql');
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.supplier_types/);
assert.match(migration, /categories\s+text NOT NULL CHECK \(categories IN \('網站', '活動', '影片'\)\)/);
assert.match(migration, /UNIQUE \(categories, display_name\)/);

console.log('supplier types settings: ok');
