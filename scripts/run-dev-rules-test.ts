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
const { newDevRuleSlug, validateDevRuleDraft } = await import('../src/lib/devRules/edit.ts');
const { buildDevRuleExportPack } = await import('../src/lib/devRules/exportPack.ts');
const { parseGitHubSkillUrl } = await import('../src/lib/devSkills/githubUrl.ts');
const { discoverSkillsFromTree } = await import('../src/lib/devSkills/discover.ts');
const { parseSkillFrontmatter, restoreSkillName } = await import('../src/lib/devSkills/frontmatter.ts');
const { newInternalDevSkillSlug } = await import('../src/lib/devSkills/slug.ts');
const { validateInternalSkillDraft, filesFromInternalDraft } = await import('../src/lib/devSkills/internal.ts');
const { buildDevInstallPack } = await import('../src/lib/devSkills/exportPack.ts');
const { batchSkillPaths, keepOriginalSkillFile, parseTranslatedFile, parseTranslatedFiles, splitSkillText } = await import('../src/lib/devSkills/translatePrompt.ts');
const {
  finalizeTranslatedSkillPack,
  nextSkillSyncBatch,
  originalSkillFilesChanged,
  skillSyncUpdatePayload,
  skillSyncWeekKey,
} = await import('../src/lib/devSkills/sync.ts');
const { scheduledTaskMeta } = await import('../src/lib/scheduledTaskMeta.ts');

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
assert.deepEqual(
  scopesForType('all').map((scope) => scope.id),
  DEV_RULE_SCOPES.filter((scope) => DEV_RULES.some((rule) => rule.scope === scope.id)).map((scope) => scope.id),
  '全部類型要列出所有用到的範圍',
);

for (const rule of DEV_RULES) {
  assert.ok(typeIds.has(rule.type), `${rule.id} 的開發類型不存在`);
  assert.ok(scopeIds.has(rule.scope), `${rule.id} 的範圍不存在`);
  assert.ok(rule.title.trim().length > 0, `${rule.id} 缺少標題`);
  assert.ok(rule.body.trim().length > 20, `${rule.id} 內文太短`);
  assert.ok((rule.howTo ?? '').trim().length > 20, `${rule.id} 缺少怎樣做到`);
  assert.ok(rule.sourceName.trim().length > 0, `${rule.id} 缺少來源名稱`);
  assert.match(rule.sourceUrl, /^https:\/\/app\.asana\.com\//, `${rule.id} 來源必須是 Asana 連結`);
}

const catalogText = DEV_RULES.map((rule) => `${rule.title}\n${rule.body}\n${rule.howTo}\n${rule.sourceName}`).join('\n');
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
const superAdmin = appContext.slice(appContext.indexOf("id: 'super-admin'"));
const shared = appContext.slice(
  appContext.indexOf('const quotationSectionSubMenus'),
  appContext.indexOf('const moduleSettingsSubMenus'),
);

assert.match(superAdmin, /id: 'dev-rules',\s*label: '志豐開發規則'/);
assert.ok(
  superAdmin.indexOf("id: 'usage'") !== -1
    && superAdmin.indexOf("id: 'dev-rules'") > superAdmin.indexOf("id: 'usage'"),
  '志豐開發規則要排在用量管理之後',
);
assert.doesNotMatch(systemDev, /dev-rules/);
assert.doesNotMatch(quotation, /dev-rules/);
assert.doesNotMatch(shared, /dev-rules/);
assert.match(appContext, /module === 'system-dev' && sub === 'dev-rules'/);

const moduleSource = read('src/components/super-admin/SuperAdminModule.tsx');
assert.match(moduleSource, /subModule === 'dev-rules'/);
assert.match(moduleSource, /DevRulesPage/);
assert.doesNotMatch(read('src/components/quotation/QuotationModule.tsx'), /DevRulesPage/);

const pageSource = read('src/components/quotation/DevRulesPage.tsx');
assert.match(pageSource, /useDevRules/);
assert.match(pageSource, /useDevSkills/);
assert.match(pageSource, /新增規則/);
assert.match(pageSource, /從 GitHub 加入/);
assert.match(pageSource, /新增 Skill/);
assert.match(pageSource, /人手新增內部 Skill/);
assert.match(pageSource, /activeSkill\.sourceKind === 'internal'/);
assert.match(pageSource, /還沒有 Skill/);
assert.match(pageSource, /編輯規則/);
assert.match(pageSource, /DeleteConfirmModal/);
assert.match(pageSource, /DevSkillImportDialog/);

const hookSource = read('src/hooks/useDevRules.ts');
assert.match(hookSource, /\.insert\(/);
assert.match(hookSource, /\.update\(/);
assert.match(hookSource, /\.delete\(/);
assert.match(hookSource, /canWrite/);
assert.match(pageSource, /canWrite/);
assert.match(pageSource, /複製安裝提示/);
assert.match(pageSource, /下載安裝檔/);
assert.match(pageSource, /Skills/);
assert.match(pageSource, /PagePillRow/);
assert.match(
  pageSource,
  /<PagePillRow>[\s\S]*aria-label="規則與 Skills"[\s\S]*aria-label="開發類型"[\s\S]*<\/PagePillRow>/,
  '規則／Skills 與開發類型兩組藥丸之間要有間距',
);
assert.match(
  pageSource,
  /aria-label="開發類型"[\s\S]*?>\s*全部\s*<\/button>[\s\S]*DEV_RULE_TYPES\.map/,
  '開發類型最前要有全部',
);
assert.match(pageSource, /useState\('all'\)/);
assert.match(pageSource, /showingAllTypes/);
assert.match(pageSource, /選此類型/);
assert.match(pageSource, /選全部/);
assert.match(pageSource, /怎樣使用/);
assert.match(pageSource, /guideOpen/);
assert.match(pageSource, /lg:grid-cols-/);
assert.match(pageSource, /要做什麼/);
assert.match(pageSource, /h-\[calc\(100dvh-var\(--app-top-h\)\)\]/);
assert.match(pageSource, /overflow-y-auto/);
assert.match(pageSource, /-mt-6/);
assert.doesNotMatch(pageSource, /sticky top-\[48px\]/);
assert.doesNotMatch(pageSource, /lg:sticky/);
assert.match(hookSource, /is_required/);

assert.equal(validateDevRuleDraft({
  type: 'system',
  scope: 'process',
  title: '先寫清楚',
  body: '這是一條給同事和 AI 讀的規則，內容要超過二十個字。',
  sourceName: 'Asana',
  sourceUrl: 'https://app.asana.com/0/1/2',
  isRequired: false,
  howTo: '先寫下要檢查的步驟，未完成就不要開始寫畫面。',
}), null);
assert.equal(validateDevRuleDraft({
  type: 'missing',
  scope: 'process',
  title: '先寫清楚',
  body: '這是一條給同事和 AI 讀的規則，內容要超過二十個字。',
  sourceName: 'Asana',
  sourceUrl: 'https://app.asana.com/0/1/2',
  isRequired: false,
  howTo: '先寫下要檢查的步驟，未完成就不要開始寫畫面。',
}), '請選擇開發類型');
assert.match(newDevRuleSlug(), /^[a-z0-9][a-z0-9-]{1,80}$/);

const migration = read('supabase/migrations/20261218120500_dev_rules.sql');
assert.match(migration, /CREATE TABLE public\.dev_rules/);
assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /FOR INSERT TO authenticated/);
assert.match(migration, /FOR UPDATE TO authenticated/);
assert.match(migration, /FOR DELETE TO authenticated/);
assert.match(migration, /REVOKE ALL ON TABLE public\.dev_rules FROM PUBLIC, anon, authenticated/);
for (const rule of DEV_RULES) {
  assert.match(migration, new RegExp(`\\('${rule.id}',`));
}

const requiredMigration = read('supabase/migrations/20261218135100_dev_rules_is_required.sql');
assert.match(requiredMigration, /ADD COLUMN IF NOT EXISTS is_required boolean NOT NULL DEFAULT false/);
assert.match(requiredMigration, /type = 'security'/);
const howMigration = read('supabase/migrations/20261218151000_dev_rules_how_to.sql');
assert.match(howMigration, /ADD COLUMN IF NOT EXISTS how_to/);
assert.match(howMigration, /dev_rules_how_to_length/);
for (const rule of DEV_RULES) {
  assert.match(howMigration, new RegExp(`WHERE slug = '${rule.id}'`));
}

const sampleBody = '這是一條給同事和 AI 讀的規則，內容要超過二十個字。';
const sampleRules = [
  {
    slug: 'security-login',
    type: 'security',
    scope: 'security',
    title: '登入要有底線',
    body: sampleBody,
    sourceName: 'Asana',
    sourceUrl: 'https://app.asana.com/0/1/2',
    howTo: '做功能時同時寫登入和權限，不要等上線再補。',
    isRequired: true,
    sortIndex: 0,
  },
  {
    slug: 'shopify-which-tool',
    type: 'shopify',
    scope: 'tools',
    title: '先選對工具',
    body: sampleBody,
    sourceName: 'Asana',
    sourceUrl: 'https://app.asana.com/0/1/2',
    howTo: '先打開同一版 Ella 的電腦版和手機版 demo，對齊之後再改。',
    isRequired: false,
    sortIndex: 1,
  },
  {
    slug: 'website-alt',
    type: 'website',
    scope: 'layout',
    title: '圖片要有替代文字',
    body: sampleBody,
    sourceName: 'Asana',
    sourceUrl: 'https://app.asana.com/0/1/2',
    howTo: '每張有意義的圖都寫中文 ALT 和英文 ALT，裝飾圖用空 ALT。',
    isRequired: false,
    sortIndex: 2,
  },
];
const packed = buildDevRuleExportPack(sampleRules, ['shopify-which-tool', 'security-login']);
const packedAgain = buildDevRuleExportPack(sampleRules, ['shopify-which-tool', 'security-login']);
assert.deepEqual(packed.files.map((file) => file.filename), ['chi-fung-required.mdc', 'chi-fung-shopify.mdc']);
assert.deepEqual(packedAgain.files.map((file) => file.filename), packed.files.map((file) => file.filename));
assert.equal(packedAgain.revision, packed.revision);
assert.match(packed.files[0].contents, /security-login/);
assert.doesNotMatch(packed.files[0].contents, /shopify-which-tool/);
assert.match(packed.files[1].contents, /shopify-which-tool/);
assert.match(packed.files[1].contents, /怎樣做到/);
assert.doesNotMatch(packed.files[1].contents, /security-login/);
assert.doesNotMatch(packed.files.map((file) => file.contents).join('\n'), /website-alt/);
assert.match(packed.prompt, /不要刪除/);
assert.match(packed.prompt, /chi-fung-required\.mdc/);
assert.match(packed.prompt, /chi-fung-shopify\.mdc/);
assert.doesNotMatch(packed.prompt, /chi-fung-website\.mdc/);

const skillsMigration = read('supabase/migrations/20261221034303_dev_skills.sql');
assert.match(skillsMigration, /CREATE TABLE public\.dev_skills/);
assert.match(skillsMigration, /ENABLE ROW LEVEL SECURITY/);
assert.match(skillsMigration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.dev_skills TO authenticated/);
assert.match(skillsMigration, /REVOKE ALL ON TABLE public\.dev_skills FROM PUBLIC, anon, authenticated/);
const skillClassMigration = read('supabase/migrations/20261221120600_dev_skills_type_scope.sql');
assert.match(skillClassMigration, /ADD COLUMN IF NOT EXISTS type text/);
assert.match(skillClassMigration, /ADD COLUMN IF NOT EXISTS scope text/);
assert.match(skillClassMigration, /dev_skills_type_known/);
assert.match(skillClassMigration, /dev_skills_scope_known/);
const skillInternalMigration = read('supabase/migrations/20261223144500_dev_skills_internal.sql');
assert.match(skillInternalMigration, /ADD COLUMN IF NOT EXISTS source_kind text/);
assert.match(skillInternalMigration, /source_kind IN \('github', 'internal'\)/);
assert.match(skillInternalMigration, /dev_skills_github_source_unique/);
assert.match(skillInternalMigration, /WHERE source_kind = 'github'/);
assert.match(skillInternalMigration, /adversarial-security-verification/);
assert.match(skillInternalMigration, /志豐內部/);
assert.match(skillInternalMigration, /source_url IS NULL/);
assert.doesNotMatch(skillInternalMigration, /github_owner = 'internal'/);
assert.match(read('.cursor/skills/adversarial-security-verification/SKILL.md'), /name: adversarial-security-verification/);
assert.match(read('.cursor/skills/adversarial-security-verification/SKILL.md'), /強制安全護欄/);
assert.equal(newInternalDevSkillSlug('adversarial-security-verification'), 'adversarial-security-verification');
assert.equal(
  validateInternalSkillDraft({
    skillName: 'demo-skill',
    title: '示範',
    description: '說明',
    type: 'security',
    scope: 'security',
    skillMarkdown: '---\nname: demo-skill\ndescription: 示範用。\n---\n\n# 示範\n',
    extraFiles: [],
  }),
  null,
);
assert.equal(
  filesFromInternalDraft({
    skillName: 'demo-skill',
    title: '示範',
    description: '說明',
    type: 'security',
    scope: 'security',
    skillMarkdown: '---\nname: demo-skill\ndescription: 示範用。\n---\n\n# 示範\n',
    extraFiles: [{ path: 'reference.md', contents: '補充' }],
  })['reference.md'],
  '補充',
);
assert.match(read('src/hooks/useDevSkills.ts'), /type, scope/);
assert.match(read('src/hooks/useDevSkills.ts'), /source_kind/);
assert.match(read('src/hooks/useDevSkills.ts'), /saveInternal/);
assert.match(read('src/components/quotation/DevSkillImportDialog.tsx'), /開發類型/);
assert.match(read('src/components/quotation/DevSkillEditorDialog.tsx'), /內部 skill 不連 GitHub/);
assert.match(read('src/components/quotation/DevRulesPage.tsx'), /編輯 Skill/);

assert.equal(parseGitHubSkillUrl('https://github.com/supabase/agent-skills')?.owner, 'supabase');
assert.equal(parseGitHubSkillUrl('https://github.com/supabase/agent-skills')?.repo, 'agent-skills');
assert.equal(
  parseGitHubSkillUrl('https://github.com/21st-dev/skill/tree/main/skills/21st')?.path,
  'skills/21st',
);
assert.equal(
  parseGitHubSkillUrl('https://github.com/supabase/agent-skills/blob/main/skills/supabase/SKILL.md')?.path,
  'skills/supabase/SKILL.md',
);

const supabaseTree = [
  { path: 'README.md', type: 'blob' },
  { path: 'skills/supabase/SKILL.md', type: 'blob' },
  { path: 'skills/supabase/references/skill-feedback.md', type: 'blob' },
  { path: 'skills/supabase-postgres-best-practices/SKILL.md', type: 'blob' },
  { path: 'skills/supabase-postgres-best-practices/references/query-missing-indexes.md', type: 'blob' },
  { path: 'skills/supabase-postgres-best-practices/references/schema-data-types.md', type: 'blob' },
];
const supabaseSkills = discoverSkillsFromTree(supabaseTree, { repo: 'agent-skills' });
assert.deepEqual(supabaseSkills.map((skill) => skill.skillName), ['supabase', 'supabase-postgres-best-practices']);
assert.ok(supabaseSkills[0].files.includes('skills/supabase/references/skill-feedback.md'));

const twentyFirstTree = [
  { path: 'skills/21st/SKILL.md', type: 'blob' },
  { path: 'skills/21st/agents/openai.yaml', type: 'blob' },
  { path: 'skills/21st-ai/SKILL.md', type: 'blob' },
  { path: 'skills/21st-ai/agents/openai.yaml', type: 'blob' },
  { path: 'skills/21st-registry/SKILL.md', type: 'blob' },
];
const twentyFirstSkills = discoverSkillsFromTree(twentyFirstTree, { repo: 'skill' });
assert.equal(twentyFirstSkills.length, 3);
assert.ok(twentyFirstSkills.some((skill) => skill.files.includes('skills/21st/agents/openai.yaml')));

const skillMarkdown = `---
name: supabase
description: "Use when doing ANY task involving Supabase."
---

# Supabase
`;
assert.equal(parseSkillFrontmatter(skillMarkdown)?.name, 'supabase');
assert.match(restoreSkillName(skillMarkdown.replace('name: supabase', 'name: changed'), 'supabase'), /name: supabase/);
assert.deepEqual(
  parseTranslatedFiles('{"files":{"SKILL.md":"---\\nname: supabase\\n---\\n# 測試"}}', ['SKILL.md']),
  { 'SKILL.md': '---\nname: supabase\n---\n# 測試' },
);
assert.equal(parseTranslatedFile('---\nname: supabase\n---\n# 測試', 'SKILL.md'), '---\nname: supabase\n---\n# 測試');
const reviewSchema = '{\n  "$schema": "http://json-schema.org/draft-07/schema#",\n  "title": "Diff review result"\n}';
assert.equal(keepOriginalSkillFile('diff-review/review-schema.json'), true);
assert.equal(keepOriginalSkillFile('report-schema.json#2'), true);
assert.equal(keepOriginalSkillFile('SKILL.md'), false);
assert.equal(parseTranslatedFile(reviewSchema, 'diff-review/review-schema.json'), reviewSchema);
assert.equal(parseTranslatedFile(`\`\`\`json\n${reviewSchema}\n\`\`\``, 'diff-review/review-schema.json'), reviewSchema);
assert.equal(parseTranslatedFile(reviewSchema, 'SKILL.md'), null);
assert.equal(parseTranslatedFile('{not json', 'diff-review/review-schema.json'), null);
assert.ok(splitSkillText(`${'前言\n\n'}${'## 一段標題\n這是一段較長的說明文字，用來確認長檔會被切開。\n'.repeat(220)}`).length > 1);

const installPack = buildDevInstallPack(sampleRules, ['shopify-which-tool'], [
  {
    slug: 'supabase-agent-skills-supabase',
    skillName: 'supabase',
    title: 'Supabase',
    files: {
      'SKILL.md': skillMarkdown,
      'references/skill-feedback.md': '回報問題',
    },
    isRequired: false,
    sortIndex: 0,
  },
], ['supabase-agent-skills-supabase']);
assert.ok(installPack.files.some((file) => file.filename === 'chi-fung-required.mdc'));
assert.ok(installPack.files.some((file) => file.filename === '.cursor/skills/supabase/SKILL.md'));
assert.ok(installPack.files.some((file) => file.filename === '.cursor/skills/supabase/references/skill-feedback.md'));
assert.match(installPack.prompt, /\.cursor\/rules\//);
assert.match(installPack.prompt, /\.cursor\/skills\/supabase\//);
assert.doesNotMatch(installPack.prompt, /chi-fung-website\.mdc/);

const functionSource = read('supabase/functions/dev-skill-import/index.ts');
const translateSource = read('supabase/functions/_shared/devSkillTranslate.ts');
assert.match(functionSource, /requireActor/);
assert.match(functionSource, /translateSkillFiles/);
assert.match(translateSource, /TEXT_LLM_ORDER|TRANSLATE_LLM_ORDER/);
assert.match(translateSource, /thinkingBudget/);
assert.match(functionSource, /filePaths/);
assert.match(translateSource, /TRANSLATE_CONCURRENCY/);
assert.match(translateSource, /keepOriginalSkillFile/);
const batches = batchSkillPaths(['references/a.md', 'SKILL.md', 'references/b.md', 'references/c.md', 'references/d.md']);
assert.deepEqual(batches[0], ['SKILL.md']);
assert.ok(batches.every((batch) => batch.length <= 4));
assert.match(read('src/lib/devSkillsApi.ts'), /batchSkillPaths/);
assert.match(read('src/components/quotation/DevSkillImportDialog.tsx'), /正在翻譯|setStatus/);
assert.match(read('supabase/config.toml'), /\[functions\.dev-skill-import\]/);

assert.equal(originalSkillFilesChanged({ 'SKILL.md': 'same' }, { 'SKILL.md': 'same' }), false);
assert.equal(originalSkillFilesChanged({ 'SKILL.md': 'old' }, { 'SKILL.md': 'new' }), true);
assert.equal(originalSkillFilesChanged({ 'SKILL.md': 'same' }, { 'SKILL.md': 'same', 'notes.md': 'x' }), true);
assert.deepEqual(nextSkillSyncBatch({ 'SKILL.md': 'a', 'notes.md': 'b' }, {}), ['SKILL.md']);
assert.deepEqual(nextSkillSyncBatch({ 'SKILL.md': 'a', 'notes.md': 'b' }, { 'SKILL.md': '譯' }), ['notes.md']);

const mondayMorning = new Date('2026-12-20T22:00:00.000Z'); // Monday 06:00 HKT
const mondayBefore = new Date('2026-12-20T21:59:00.000Z'); // Monday 05:59 HKT
assert.equal(skillSyncWeekKey(mondayMorning), '2026-12-21');
assert.equal(skillSyncWeekKey(mondayBefore), '2026-12-14');

const updatePayload = skillSyncUpdatePayload({
  skillName: 'supabase',
  title: 'Supabase',
  description: '說明',
  sourceUrl: 'https://github.com/supabase/agent-skills/tree/main/skills/supabase',
  githubSha: 'abc123',
  files: { 'SKILL.md': '譯文' },
  originalFiles: { 'SKILL.md': 'original' },
});
assert.equal('type' in updatePayload, false);
assert.equal('scope' in updatePayload, false);
assert.equal('is_required' in updatePayload, false);
assert.equal('slug' in updatePayload, false);
assert.equal('sort_index' in updatePayload, false);

const finalized = finalizeTranslatedSkillPack(
  { 'SKILL.md': '---\nname: supabase\ndescription: Use when doing ANY task involving Supabase.\n---\n\n# Supabase\n' },
  { 'SKILL.md': '---\nname: changed\ndescription: 任何 Supabase 工作都使用。\n---\n\n# Supabase\n' },
  'supabase',
);
assert.equal(finalized.ok, true);
if (finalized.ok) {
  assert.equal(finalized.skillName, 'supabase');
  assert.match(finalized.files['SKILL.md'], /name: supabase/);
}

const syncMigration = read('supabase/migrations/20261221123000_dev_skill_sync.sql');
assert.match(syncMigration, /CREATE TABLE IF NOT EXISTS public\.dev_skill_sync_jobs/);
assert.match(syncMigration, /dev-skill-sync-weekly/);
assert.match(syncMigration, /0 22 \* \* 0/);
assert.match(syncMigration, /dev-skill-sync-tick/);
assert.match(syncMigration, /\*\/5 \* \* \* \*/);
assert.match(syncMigration, /last_github_checked_at/);
assert.match(syncMigration, /ENABLE ROW LEVEL SECURITY/);
assert.match(syncMigration, /GRANT SELECT ON TABLE public\.dev_skill_sync_jobs TO authenticated/);
assert.doesNotMatch(syncMigration, /GRANT INSERT|GRANT UPDATE|GRANT DELETE/);

const syncSource = read('supabase/functions/dev-skill-sync/index.ts');
assert.match(syncSource, /requireServiceRole/);
assert.match(syncSource, /source_kind/);
assert.match(syncSource, /\.eq\("source_kind", "github"\)/);
assert.match(syncSource, /originalSkillFilesChanged/);
assert.match(syncSource, /skillSyncUpdatePayload/);
assert.match(syncSource, /nextSkillSyncBatch/);
assert.doesNotMatch(syncSource, /type:/);
assert.match(read('supabase/config.toml'), /\[functions\.dev-skill-sync\]/);
assert.match(read('supabase/config.toml'), /verify_jwt = true/);
assert.equal(scheduledTaskMeta('dev-skill-sync-weekly').label, 'GitHub Skill 每週更新');
assert.equal(scheduledTaskMeta('dev-skill-sync-tick').category, 'system');
assert.match(read('src/components/quotation/DevRulesPage.tsx'), /GitHub 已於/);
assert.match(read('src/hooks/useDevSkills.ts'), /last_github_checked_at/);

console.log(`dev-rules ok (${DEV_RULES.length} rules, ${DEV_RULE_TYPES.length} types)`);
