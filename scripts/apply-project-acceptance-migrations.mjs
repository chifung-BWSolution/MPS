#!/usr/bin/env node
/**
 * 套用開發項目驗收單兩份 migration（Supabase Management API）
 *
 * 只執行：
 *   20261225100000_project_acceptances.sql
 *   20261225110000_project_acceptances_hardening.sql
 * 不使用 db push，避免帶上其他未推送的 migration。
 *
 * 用法：
 *   node scripts/apply-project-acceptance-migrations.mjs --dry-run
 *   node scripts/apply-project-acceptance-migrations.mjs --apply
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const MIGRATIONS = [
  { version: '20261225100000', name: 'project_acceptances', file: '20261225100000_project_acceptances.sql' },
  { version: '20261225110000', name: 'project_acceptances_hardening', file: '20261225110000_project_acceptances_hardening.sql' },
];

const DRY_RUN = process.argv.includes('--dry-run');
const APPLY = process.argv.includes('--apply');
const VERIFY_ONLY = process.argv.includes('--verify');
if (!DRY_RUN && !APPLY && !VERIFY_ONLY) {
  console.error('用法：node scripts/apply-project-acceptance-migrations.mjs --dry-run | --apply | --verify');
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

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 1600)}`);
  return text ? JSON.parse(text) : null;
}

async function verify() {
  const table = await query(`
    SELECT to_regclass('public.project_acceptances') IS NOT NULL AS exists;
  `);
  const constraints = await query(`
    SELECT rel.relname AS table_name, con.conname AS name, pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public'
      AND rel.relname IN ('quote_shares','quote_versions','quote_signatures','quote_comments','quote_events','project_acceptances')
    ORDER BY rel.relname, con.conname;
  `);
  const docType = await query(`
    SELECT id, display, is_active FROM public.quotation_doc_types WHERE display = '驗收單';
  `);
  const triggers = await query(`
    SELECT tg.tgname AS name, pg_get_triggerdef(tg.oid) AS definition
    FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public' AND rel.relname = 'project_acceptances' AND NOT tg.tgisinternal
    ORDER BY tg.tgname;
  `);
  const policies = await query(`
    SELECT policyname AS name, cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'public' AND tablename = 'project_acceptances'
    ORDER BY policyname;
  `);
  const functions = await query(`
    SELECT proname AS name FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND proname IN ('quote_lock_issued_row','project_acceptances_guard_issued')
    ORDER BY proname;
  `);
  const migrations = await query(`
    SELECT version, name FROM supabase_migrations.schema_migrations
    WHERE version IN ('20261225100000','20261225110000') ORDER BY version;
  `);
  const counts = await query(`
    SELECT
      (SELECT count(*)::int FROM public.quotation_client_project) AS projects,
      (SELECT count(*)::int FROM public.web_quotes) AS web_quotes,
      (SELECT count(*)::int FROM public.quotation_docs) AS quotation_docs,
      (SELECT count(*)::int FROM public.quotation_doc_types) AS doc_types;
  `);
  return {
    tableExists: Boolean(table?.[0]?.exists),
    constraints: constraints ?? [],
    docType: docType ?? [],
    triggers: triggers ?? [],
    policies: policies ?? [],
    functions: (functions ?? []).map((row) => row.name),
    migrations: migrations ?? [],
    counts: counts?.[0] ?? null,
  };
}

function summarize(state) {
  const quoteKindConstraints = state.constraints
    .filter((row) => row.name.endsWith('_quote_kind_check'))
    .map((row) => `${row.table_name}: ${row.definition}`);
  return {
    tableExists: state.tableExists,
    quoteKindConstraints,
    docType: state.docType,
    triggers: state.triggers.map((row) => row.name),
    policies: state.policies.map((row) => `${row.name} (${row.cmd})`),
    functions: state.functions,
    migrations: state.migrations,
    counts: state.counts,
  };
}

async function main() {
  const sqlParts = MIGRATIONS.map((m) => {
    const file = path.join(ROOT, 'supabase', 'migrations', m.file);
    if (!existsSync(file)) throw new Error(`找不到 migration：${file}`);
    return `-- ${m.file}\n${readFileSync(file, 'utf8')}`;
  });
  const sql = sqlParts.join('\n\n');
  const recordSql = MIGRATIONS.map(
    (m) => `INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ('${m.version}', '${m.name}') ON CONFLICT (version) DO NOTHING;`,
  ).join('\n');

  console.log(`專案 ${REF} · ${MIGRATIONS.map((m) => `${m.version}_${m.name}`).join(' + ')}`);
  const before = await verify();
  console.log('\n套用前：', JSON.stringify(summarize(before), null, 2));

  if (VERIFY_ONLY) {
    const after = await verify();
    console.log('\n目前狀態：', JSON.stringify(summarize(after), null, 2));
    if (!after.tableExists) throw new Error('找不到 project_acceptances');
    if (after.migrations.length !== MIGRATIONS.length) throw new Error('migration 版本記錄不完整');
    if (!after.docType.some((row) => row.id === 'b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d')) {
      throw new Error('quotation_doc_types 未寫入固定 UUID 的驗收單');
    }
    if (!after.functions.includes('project_acceptances_guard_issued')) {
      throw new Error('缺少 project_acceptances_guard_issued');
    }
    if (!after.triggers.some((row) => row.name === 'project_acceptances_lock_issued')) {
      throw new Error('缺少 project_acceptances_lock_issued trigger');
    }
    const quoteKindOk = ['quote_shares', 'quote_versions', 'quote_signatures', 'quote_comments', 'quote_events'].every((table) =>
      after.constraints.some(
        (row) => row.table_name === table && row.name === `${table}_quote_kind_check` && row.definition.includes("'acceptance'"),
      ),
    );
    if (!quoteKindOk) throw new Error('簽署附件 quote_kind CHECK 未全部包含 acceptance');
    console.log('\n✓ 驗證通過');
    return;
  }

  if (DRY_RUN) {
    console.log('\n[DRY RUN] 在單一 transaction 內執行兩份 migration 後 ROLLBACK。');
    await query(`BEGIN;\n${sql}\nROLLBACK;`);
    const after = await verify();
    if (after.tableExists !== before.tableExists || JSON.stringify(after.counts) !== JSON.stringify(before.counts)) {
      throw new Error('DRY RUN 後狀態改變，transaction 未正確回滾');
    }
    console.log('✓ DRY RUN 通過：SQL 無錯誤，且回滾後 schema 與執行前一致');
    return;
  }

  if (before.tableExists) {
    throw new Error('public.project_acceptances 已存在；為避免重複套用，停止執行。');
  }

  await query(`BEGIN;\n${sql}\n${recordSql}\nCOMMIT;`);

  const after = await verify();
  console.log('\n套用後：', JSON.stringify(summarize(after), null, 2));
  if (!after.tableExists) throw new Error('套用後找不到 project_acceptances');
  if (after.migrations.length !== MIGRATIONS.length) throw new Error('migration 版本記錄不完整');
  if (!after.docType.some((row) => row.id === 'b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d')) {
    throw new Error('quotation_doc_types 未寫入固定 UUID 的驗收單');
  }
  if (!after.functions.includes('project_acceptances_guard_issued')) {
    throw new Error('缺少 project_acceptances_guard_issued');
  }
  if (!after.triggers.some((row) => row.name === 'project_acceptances_lock_issued')) {
    throw new Error('缺少 project_acceptances_lock_issued trigger');
  }
  const quoteKindOk = ['quote_shares', 'quote_versions', 'quote_signatures', 'quote_comments', 'quote_events'].every((table) =>
    after.constraints.some(
      (row) => row.table_name === table && row.name === `${table}_quote_kind_check` && row.definition.includes("'acceptance'"),
    ),
  );
  if (!quoteKindOk) throw new Error('簽署附件 quote_kind CHECK 未全部包含 acceptance');
  console.log('\n✓ 兩份 migration 已套用並驗證通過');
}

main().catch((err) => {
  console.error(`✗ 套用失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
