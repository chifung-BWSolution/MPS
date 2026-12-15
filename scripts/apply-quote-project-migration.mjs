#!/usr/bin/env node
/**
 * 套用 20261215150000_quote_project_required.sql（Supabase Management API）
 *
 * 只執行這一份 migration 並記錄版本，不使用 db push（避免帶上其他未推送的 migration）。
 *
 * 用法：
 *   node scripts/apply-quote-project-migration.mjs --dry-run
 *   node scripts/apply-quote-project-migration.mjs --apply
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const VERSION = '20261215150000';
const NAME = 'quote_project_required';
const MIGRATION_FILE = path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`);

const DRY_RUN = process.argv.includes('--dry-run');
const APPLY = process.argv.includes('--apply');
if (!DRY_RUN && !APPLY) {
  console.error('用法：node scripts/apply-quote-project-migration.mjs --dry-run | --apply');
  process.exit(1);
}

function readAccessToken() {
  const fromEnv = (process.env.SUPABASE_ACCESS_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  const file = path.join(homedir(), '.supabase', 'access-token');
  if (!existsSync(file)) return '';
  return readFileSync(file, 'utf8').trim();
}

const TOKEN = readAccessToken();
if (!TOKEN) {
  console.error('缺少 SUPABASE_ACCESS_TOKEN，且找不到 ~/.supabase/access-token。');
  process.exit(1);
}
if (!existsSync(MIGRATION_FILE)) {
  console.error(`找不到 migration：${MIGRATION_FILE}`);
  process.exit(1);
}

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 1200)}`);
  return text ? JSON.parse(text) : null;
}

async function verify() {
  const constraints = await query(`
    SELECT con.conname AS name, rel.relname AS table_name, pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public' AND rel.relname IN ('event_quotes', 'web_quotes')
      AND con.conname IN (
        'event_quotes_project_id_required', 'web_quotes_project_id_required',
        'event_quotes_project_id_fkey', 'web_quotes_project_id_fkey'
      )
    ORDER BY rel.relname, con.conname;
  `);
  const record = await query(`
    SELECT version, name FROM supabase_migrations.schema_migrations WHERE version = '${VERSION}';
  `);
  const counts = await query(`
    SELECT
      (SELECT count(*)::int FROM public.event_quotes) AS event_quotes,
      (SELECT count(*)::int FROM public.web_quotes) AS web_quotes,
      (SELECT count(*)::int FROM public.quotation_client_project) AS projects,
      (SELECT count(*)::int FROM public.event_quotes WHERE project_id IS NULL OR btrim(project_id) = '') AS event_unlinked,
      (SELECT count(*)::int FROM public.web_quotes WHERE project_id IS NULL OR btrim(project_id) = '') AS web_unlinked;
  `);
  return {
    constraints: constraints ?? [],
    migrationRecorded: (record ?? []).length > 0,
    counts: counts?.[0] ?? null,
  };
}

function constraintOk(constraints, name, pattern) {
  const row = constraints.find((item) => item.name === name);
  return Boolean(row && pattern.test(row.definition));
}

async function main() {
  const sql = readFileSync(MIGRATION_FILE, 'utf8');
  console.log(`專案 ${REF} · migration ${VERSION}_${NAME}`);
  const before = await verify();
  console.log('\n套用前計數：', before.counts);

  if (DRY_RUN) {
    console.log('\n[DRY RUN] 在單一 transaction 內執行後 ROLLBACK。');
    await query(`BEGIN;\n${sql}\nROLLBACK;`);
    const after = await verify();
    if (after.constraints.length !== before.constraints.length) {
      throw new Error('DRY RUN 後 constraint 狀態改變，transaction 未正確回滾');
    }
    console.log('✓ DRY RUN 通過：SQL 無錯誤，且回滾後 schema 與執行前一致');
    return;
  }

  const recordSql = `
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('${VERSION}', '${NAME}')
ON CONFLICT (version) DO NOTHING;
`;
  await query(`BEGIN;\n${sql}\n${recordSql}\nCOMMIT;`);

  const after = await verify();
  console.log('\n套用後計數：', after.counts);
  console.log('constraint：');
  for (const row of after.constraints) {
    console.log(`  ${row.table_name}.${row.name}: ${row.definition}`);
  }
  console.log(`migration 記錄已寫入：${after.migrationRecorded ? '是' : '否'}`);

  const problems = [];
  if (!constraintOk(after.constraints, 'event_quotes_project_id_required', /NOT VALID/i)) {
    problems.push('缺少 event_quotes_project_id_required NOT VALID');
  }
  if (!constraintOk(after.constraints, 'web_quotes_project_id_required', /NOT VALID/i)) {
    problems.push('缺少 web_quotes_project_id_required NOT VALID');
  }
  if (!constraintOk(after.constraints, 'event_quotes_project_id_fkey', /ON DELETE RESTRICT/i)) {
    problems.push('event_quotes_project_id_fkey 不是 ON DELETE RESTRICT');
  }
  if (!constraintOk(after.constraints, 'web_quotes_project_id_fkey', /ON DELETE RESTRICT/i)) {
    problems.push('web_quotes_project_id_fkey 不是 ON DELETE RESTRICT');
  }
  if (!after.migrationRecorded) problems.push('migration 版本未記錄');
  if (JSON.stringify(before.counts) !== JSON.stringify(after.counts)) {
    problems.push(`資料列數改變：${JSON.stringify(before.counts)} → ${JSON.stringify(after.counts)}`);
  }
  if (problems.length) throw new Error(`套用後檢查失敗：${problems.join('；')}`);
  console.log('✓ 套用完成，constraint 與資料列數都符合預期');
}

main().catch((err) => {
  console.error(`\n✗ 失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
