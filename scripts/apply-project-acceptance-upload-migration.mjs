#!/usr/bin/env node
/**
 * 套用 project_acceptances v2.0 上傳簽回件 migration（Supabase Management API）
 *
 * 只執行：
 *   20261225140000_project_acceptances_upload.sql
 *
 * 不使用 db push，避免把其他未推送 migration 一併帶上。
 * 正式 --apply 前請先完成並驗證 backups/project-acceptances-v2-upload-* 備份。
 *
 * 用法：
 *   node scripts/apply-project-acceptance-upload-migration.mjs --verify
 *   node scripts/apply-project-acceptance-upload-migration.mjs --dry-run
 *   node scripts/apply-project-acceptance-upload-migration.mjs --apply
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const VERSION = '20261225140000';
const NAME = 'project_acceptances_upload';
const MIGRATION_FILE = path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`);

const DRY_RUN = process.argv.includes('--dry-run');
const APPLY = process.argv.includes('--apply');
const VERIFY_ONLY = process.argv.includes('--verify');
if (!DRY_RUN && !APPLY && !VERIFY_ONLY) {
  console.error('用法：node scripts/apply-project-acceptance-upload-migration.mjs --verify | --dry-run | --apply');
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
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 1200)}`);
  return text ? JSON.parse(text) : null;
}

async function verify() {
  const columns = await query(`
    SELECT column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_acceptances'
      AND column_name IN ('signed_upload_doc_id', 'signed_method')
    ORDER BY column_name;
  `);
  const index = await query(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'project_acceptances'
      AND indexname = 'project_acceptances_signed_upload_doc_id_idx';
  `);
  const trigger = await query(`
    SELECT tg.tgname AS name
    FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public' AND rel.relname = 'project_acceptances'
      AND tg.tgname = 'project_acceptances_lock_issued' AND NOT tg.tgisinternal;
  `);
  const fn = await query(`
    SELECT pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'project_acceptances_guard_issued'
    LIMIT 1;
  `);
  const policies = await query(`
    SELECT policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'project_acceptances'
    ORDER BY policyname;
  `);
  const migrations = await query(`
    SELECT version, name FROM supabase_migrations.schema_migrations WHERE version = '${VERSION}';
  `);
  const counts = await query(`
    SELECT (SELECT count(*)::int FROM public.project_acceptances) AS acceptances,
           (SELECT count(*)::int FROM public.quotation_docs) AS docs;
  `);
  const records = (columns ?? []).map((row) => row.column_name);
  return {
    columns: columns ?? [],
    columnNames: records,
    indexExists: (index ?? []).length > 0,
    triggerExists: (trigger ?? []).length > 0,
    functionDefinition: fn?.[0]?.definition || '',
    functionUpdated: Boolean(
      fn?.[0]?.definition &&
      fn[0].definition.includes('service_role') &&
      fn[0].definition.includes('signed_upload_doc_id'),
    ),
    policies: policies ?? [],
    migrationRecorded: (migrations ?? []).length > 0,
    counts: counts?.[0] ?? null,
  };
}

function summarize(state) {
  return {
    columns: state.columns,
    indexExists: state.indexExists,
    triggerExists: state.triggerExists,
    functionUpdated: state.functionUpdated,
    migrationRecorded: state.migrationRecorded,
    policies: state.policies.map((row) => `${row.policyname} (${row.cmd})`),
    counts: state.counts,
  };
}

function problemsOf(state) {
  const problems = [];
  const byName = new Map(state.columns.map((row) => [row.column_name, row]));
  const uploadDoc = byName.get('signed_upload_doc_id');
  const method = byName.get('signed_method');
  if (!uploadDoc) problems.push('缺少 signed_upload_doc_id');
  else if (uploadDoc.udt_name !== 'uuid' || uploadDoc.is_nullable !== 'YES') {
    problems.push('signed_upload_doc_id 應為可為 NULL 的 uuid');
  }
  if (!method) problems.push('缺少 signed_method');
  else if (method.data_type !== 'text' || method.is_nullable !== 'NO' || !String(method.column_default || '').includes('online')) {
    problems.push('signed_method 應為 NOT NULL text DEFAULT online');
  }
  if (!state.indexExists) problems.push('缺少 project_acceptances_signed_upload_doc_id_idx');
  if (!state.triggerExists) problems.push('缺少 project_acceptances_lock_issued trigger');
  if (!state.functionUpdated) problems.push('project_acceptances_guard_issued 未包含 service_role 簽回件綁定守衛');
  if (!state.migrationRecorded) problems.push('schema_migrations 未記錄新版本');
  const insert = state.policies.find((row) => row.cmd === 'INSERT');
  const update = state.policies.find((row) => row.cmd === 'UPDATE');
  if (!insert || !String(insert.with_check || '').includes('signed_method')) {
    problems.push('INSERT policy 未限制 signed_method');
  }
  if (!update || !String(update.qual || '').includes('signed_method')) {
    problems.push('UPDATE policy 未限制 signed_method');
  }
  return problems;
}

async function main() {
  const sql = readFileSync(MIGRATION_FILE, 'utf8');
  console.log(`專案 ${REF} · migration ${VERSION}_${NAME}`);
  const before = await verify();
  console.log('\n套用前：', JSON.stringify(summarize(before), null, 2));

  if (VERIFY_ONLY) {
    const problems = problemsOf(before);
    if (problems.length) throw new Error(`驗證失敗：${problems.join('；')}`);
    console.log('\n✓ 驗證通過：v2.0 上傳 migration 已套用且欄位／索引／守衛／RLS 符合預期');
    return;
  }

  if (DRY_RUN) {
    console.log('\n[DRY RUN] 在單一 transaction 內執行 migration 後 ROLLBACK。');
    await query(`BEGIN;\n${sql}\nROLLBACK;`);
    const after = await verify();
    if (
      after.columnNames.length !== before.columnNames.length ||
      after.migrationRecorded !== before.migrationRecorded ||
      JSON.stringify(after.counts) !== JSON.stringify(before.counts)
    ) {
      throw new Error('DRY RUN 後狀態改變，transaction 未正確回滾');
    }
    console.log('✓ DRY RUN 通過：SQL 無錯誤，且回滾後 schema／migration 記錄／資料列數與執行前一致');
    return;
  }

  if (before.migrationRecorded && problemsOf(before).length === 0) {
    console.log('\n✓ migration 已經套用且驗證通過，無需重複執行');
    return;
  }
  if (before.columnNames.length > 0 || before.migrationRecorded) {
    throw new Error('偵測到部分套用狀態，停止自動執行，請先人手檢查');
  }

  const recordSql = `
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('${VERSION}', '${NAME}')
ON CONFLICT (version) DO NOTHING;
`;
  await query(`BEGIN;\n${sql}\n${recordSql}\nCOMMIT;`);

  const after = await verify();
  console.log('\n套用後：', JSON.stringify(summarize(after), null, 2));
  const problems = problemsOf(after);
  if (problems.length) throw new Error(`套用後檢查失敗：${problems.join('；')}`);
  if (JSON.stringify(after.counts) !== JSON.stringify(before.counts)) {
    throw new Error(`資料列數改變：${JSON.stringify(before.counts)} → ${JSON.stringify(after.counts)}`);
  }
  console.log('\n✓ v2.0 上傳 migration 已套用並驗證通過，既有資料列數不變');
}

main().catch((err) => {
  console.error(`\n✗ 失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
