/**
 * 志豐開發規則 · 目錄與路由
 * 執行：node scripts/run-dev-rules-test.ts
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

await register('./node-src-alias.mjs', import.meta.url);
const { DEV_RULES, DEV_RULE_SCOPES, DEV_RULE_TYPES, scopesForType } = await import('../src/lib/devRules/index.ts');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const typeIds = new Set(DEV_RULE_TYPES.map((item) => item.id));
const scopeIds = new Set(DEV_RULE_SCOPES.map((item) => item.id));
const ruleIds = DEV_RULES.map((rule) => rule.id);

assert.equal(new Set(ruleIds).size, ruleIds.length, '規則 id 不可重複');
assert.ok(DEV_RULES.length >= DEV_RULE_TYPES.length, '規則數量不可少於開發類型');

for (const type of DEV_RULE_TYPES) {
  const rules = DEV_RULES.filter((rule) => rule.type === type.id);
  assert.ok(rules.length > 0, `${type.label} 至少要有一條規則`);
  assert.ok(scopesForType(type.id).length > 0, `${type.label} 至少要有一個範圍`);
}

for (const rule of DEV_RULES) {
  assert.ok(typeIds.has(rule.type), `${rule.id} 的開發類型不存在`);
  assert.ok(scopeIds.has(rule.scope), `${rule.id} 的範圍不存在`);
  assert.ok(rule.title.trim().length > 0, `${rule.id} 缺少標題`);
  assert.ok(rule.body.trim().length > 20, `${rule.id} 內文太短`);
  assert.ok(rule.sourceName.trim().length > 0, `${rule.id} 缺少來源名稱`);
  assert.match(rule.sourceUrl, /^https:\/\/app\.asana\.com\//, `${rule.id} 來源必須是 Asana 連結`);
}

const catalogText = DEV_RULES.map((rule) => `${rule.title}\n${rule.body}\n${rule.sourceName}`).join('\n');
const secretPatterns: Array<[RegExp, string]> = [
  [/eyJ[A-Za-z0-9_-]{20,}/, 'JWT'],
  [/(?:password|passwd|pwd|api[_-]?key|secret|token)\s*[:=]\s*\S+/i, 'credential assignment'],
  [/\bBw\d{4,}/, 'known password shape'],
  [/\bWine\d{4,}/, 'known password shape'],
  [/ssh\s+root@/i, 'ssh login'],
];
for (const [pattern, label] of secretPatterns) {
  assert.equal(pattern.test(catalogText), false, `目錄含有不應出現的${label}`);
}

const appContext = read('src/context/AppContext.tsx');
const systemDev = appContext.slice(appContext.indexOf("id: 'system-dev'"), appContext.indexOf("id: 'website'"));
const quotation = appContext.slice(appContext.indexOf("id: 'quotation'"), appContext.indexOf("id: 'system-dev'"));
const shared = appContext.slice(
  appContext.indexOf('const quotationSectionSubMenus'),
  appContext.indexOf('const moduleSettingsSubMenus'),
);

assert.match(systemDev, /id: 'dev-rules',\s*label: '志豐開發規則'/);
assert.doesNotMatch(quotation, /dev-rules/);
assert.doesNotMatch(shared, /dev-rules/);
assert.match(systemDev, /skipClassicDefault: true/);

const moduleSource = read('src/components/quotation/QuotationModule.tsx');
assert.match(moduleSource, /sectionModule === 'system-dev' && subModule === 'dev-rules'/);
assert.match(moduleSource, /DevRulesPage/);

console.log(`dev-rules ok (${DEV_RULES.length} rules, ${DEV_RULE_TYPES.length} types)`);
