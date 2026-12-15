#!/usr/bin/env node
/**
 * 套用 20261212020700_pitching_quotation_fields.sql（Supabase Management API）
 *
 * 為什麼不用 supabase db push：本地有 3 個未推送的 migration（20261210120000、
 * 20261211120000、20261211130000），db push 會把它們一起推上去。這裡只執行
 * 本 ticket 的那一份，並只記錄那一個版本。
 *
 * 用法：
 *   node scripts/apply-pitching-quotation-migration.mjs --dry-run
 *   node scripts/apply-pitching-quotation-migration.mjs --apply
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';

const DRY_RUN = process.argv.includes('--dry-run');
const APPLY = process.argv.includes('--apply');
const argOf = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : process.argv[i + 1];
};

const VERSION = argOf('--version', '20261212020700');
const NAME = argOf('--name', 'pitching_quotation_fields');
/** `column:type,column:type` */
const EXPECT = argOf('--expect', 'event_time:text,event_venue:text,estimated_pax:integer,quote_items:jsonb');
const MIGRATION_FILE = path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`);

if (!DRY_RUN && !APPLY) {
  console.error('用法：node scripts/apply-pitching-quotation-migration.mjs --dry-run | --apply [--version V] [--name N] [--expect col:type,...]');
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
  if (!res.ok) {
    throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 1200)}`);
  }
  return text ? JSON.parse(text) : null;
}

const EXPECTED_COLUMNS = EXPECT.split(',')
  .map((pair) => pair.trim())
  .filter(Boolean)
  .map((pair) => {
    const [column_name, data_type] = pair.split(':').map((part) => part.trim());
    return { column_name, data_type };
  });

async function verify() {
  const columnList = EXPECTED_COLUMNS.map((c) => `'${c.column_name}'`).join(', ');
  const rows = await query(`
    SELECT column_name, data_type, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'quotation_client_project'
      AND column_name IN (${columnList})
    ORDER BY column_name;
  `);
  const found = new Map((rows ?? []).map((r) => [r.column_name, r]));
  const problems = [];
  for (const expected of EXPECTED_COLUMNS) {
    const actual = found.get(expected.column_name);
    if (!actual) problems.push(`缺少欄位 ${expected.column_name}`);
    else if (actual.data_type !== expected.data_type) {
      problems.push(`${expected.column_name} 型別為 ${actual.data_type}，預期 ${expected.data_type}`);
    }
  }
  const record = await query(`
    SELECT version, name FROM supabase_migrations.schema_migrations WHERE version = '${VERSION}';
  `);
  const rowCount = await query(`SELECT count(*)::int AS n FROM public.quotation_client_project;`);
  return {
    columns: rows ?? [],
    migrationRecorded: (record ?? []).length > 0,
    rowCount: rowCount?.[0]?.n ?? null,
    problems,
  };
}

async function main() {
  const sql = readFileSync(MIGRATION_FILE, 'utf8');
  console.log(`專案 ${REF} · migration ${VERSION}_${NAME}`);

  const before = await verify();
  console.log(`\n套用前：quotation_client_project ${before.rowCount} 筆；新增欄位存在 ${before.columns.length}/4`);

  if (DRY_RUN) {
    console.log('\n[DRY RUN] 在單一 transaction 內執行後 ROLLBACK。');
    await query(`BEGIN;\n${sql}\nROLLBACK;`);
    const after = await verify();
    if (after.columns.length !== before.columns.length) {
      throw new Error('DRY RUN 後欄位狀態改變，transaction 未正確回滾');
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
  console.log(`\n套用後：quotation_client_project ${after.rowCount} 筆`);
  for (const row of after.columns) {
    console.log(`  ${row.column_name}: ${row.data_type} (nullable=${row.is_nullable})`);
  }
  console.log(`  migration 記錄已寫入：${after.migrationRecorded ? '是' : '否'}`);

  if (after.problems.length) {
    throw new Error(`套用後檢查失敗：${after.problems.join('；')}`);
  }
  if (before.rowCount !== after.rowCount) {
    throw new Error(`資料列數改變：${before.rowCount} → ${after.rowCount}`);
  }
  console.log('✓ 套用完成，欄位與資料列數都符合預期');
}

main().catch((err) => {
  console.error(`\n✗ 失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
