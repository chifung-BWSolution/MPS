#!/usr/bin/env node
/**
 * 套用 20261218120500_dev_rules.sql（Supabase Management API）
 *
 * 只執行這一份 migration 並記錄版本，不使用 db push。
 *
 * 用法：
 *   node scripts/apply-dev-rules-migration.mjs --dry-run
 *   node scripts/apply-dev-rules-migration.mjs --apply
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const VERSION = '20261218120500';
const NAME = 'dev_rules';
const MIGRATION_FILE = path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`);

const DRY_RUN = process.argv.includes('--dry-run');
const APPLY = process.argv.includes('--apply');
if (!DRY_RUN && !APPLY) {
  console.error('用法：node scripts/apply-dev-rules-migration.mjs --dry-run | --apply');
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
  if (!res.ok) throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 1600)}`);
  return text ? JSON.parse(text) : null;
}

async function status() {
  const table = await query(`SELECT to_regclass('public.dev_rules') AS reg;`);
  const record = await query(`
    SELECT version, name FROM supabase_migrations.schema_migrations WHERE version = '${VERSION}';
  `);
  const count = table?.[0]?.reg
    ? await query(`SELECT count(*)::int AS rules FROM public.dev_rules;`)
    : [{ rules: null }];
  return {
    table: table?.[0]?.reg ?? null,
    migrationRecorded: (record ?? []).length > 0,
    rules: count?.[0]?.rules ?? null,
  };
}

async function main() {
  const sql = readFileSync(MIGRATION_FILE, 'utf8');
  console.log(`專案 ${REF} · migration ${VERSION}_${NAME}`);
  const before = await status();
  console.log('套用前：', before);
  if (before.migrationRecorded && before.table) {
    console.log('這份 migration 已經套用。');
    return;
  }

  if (DRY_RUN) {
    console.log('[DRY RUN] 在單一 transaction 內執行後 ROLLBACK。');
    await query(`BEGIN;\n${sql}\nROLLBACK;`);
    const after = await status();
    if (after.table !== before.table || after.migrationRecorded !== before.migrationRecorded) {
      throw new Error('DRY RUN 後 schema 改變，transaction 未正確回滾');
    }
    console.log('DRY RUN 通過：SQL 無錯誤，回滾後與執行前一致');
    return;
  }

  const recordSql = `
INSERT INTO supabase_migrations.schema_migrations (version, name)
VALUES ('${VERSION}', '${NAME}')
ON CONFLICT (version) DO NOTHING;
`;
  await query(`BEGIN;\n${sql}\n${recordSql}\nCOMMIT;`);
  const after = await status();
  console.log('套用後：', after);
  if (!after.table) throw new Error('dev_rules 沒有建立');
  if (!after.migrationRecorded) throw new Error('migration 版本未記錄');
  if (after.rules !== 77) throw new Error(`預期 77 條規則，實際 ${after.rules}`);
  console.log('套用完成');
}

main().catch((err) => {
  console.error(`失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
