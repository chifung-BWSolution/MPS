#!/usr/bin/env node
/**
 * 開發項目驗收單 · 動 DB 前備份
 *
 * 走 Supabase Management API（等價 SQL Editor），用本機已登入的 CLI access token。
 * 只讀：SELECT / information_schema / pg_catalog，不寫入任何資料。
 *
 * 用法：
 *   node scripts/dump-project-acceptance-backup.mjs            # 產出 backups/project-acceptances-<ts>/
 *   node scripts/dump-project-acceptance-backup.mjs --probe    # 只印行數，不寫檔
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const PROBE = process.argv.includes('--probe');
const labelIndex = process.argv.indexOf('--label');
const LABEL =
  labelIndex === -1 ? 'project-acceptances' : String(process.argv[labelIndex + 1] || '').trim() || 'project-acceptances';

/** 本次 migration 會接觸的表，加上讀取來源的對照表。 */
const TABLES = [
  'quotation_client_project',
  'web_quotes',
  'quote_shares',
  'quote_versions',
  'quote_signatures',
  'quote_comments',
  'quote_events',
  'project_acceptances',
  'quotation_doc_types',
  'quotation_docs',
];

const SCHEMA_TABLES = TABLES.length ? TABLES.map((name) => `'${name}'`).join(', ') : '';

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
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Management API HTTP ${res.status}: ${text.slice(0, 800)}`);
  }
  return text ? JSON.parse(text) : null;
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function stamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function localIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const offset = -now.getTimezoneOffset() / 60;
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())} UTC+${offset}`;
}

/** 表格存在性 + 行數。 */
async function tableStats() {
  const list = TABLES.map((t) => `'${t}'`).join(', ');
  const rows = await query(`
    SELECT c.relname AS table_name, c.reltuples::bigint AS estimated_rows
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname IN (${list})
    ORDER BY c.relname;
  `);
  const stats = [];
  for (const row of rows ?? []) {
    const counted = await query(`SELECT count(*)::int AS n FROM public.${row.table_name};`);
    stats.push({
      table: row.table_name,
      rows: counted?.[0]?.n ?? null,
      estimatedRows: Number(row.estimated_rows) || 0,
    });
  }
  return stats;
}

async function dumpTable(table) {
  const payload = await query(`
    SELECT coalesce(json_agg(t ORDER BY t.id), '[]'::json) AS rows
    FROM public.${table} t;
  `);
  const rows = payload?.[0]?.rows ?? [];
  const text = `${JSON.stringify(rows, null, 2)}\n`;
  return { rows: rows.length, text, checksum: sha256(text) };
}

async function dumpSchema() {
  const columns = await query(`
    SELECT table_name, ordinal_position, column_name, data_type, udt_name,
           is_nullable, column_default, character_maximum_length,
           numeric_precision, numeric_scale
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name IN (${SCHEMA_TABLES})
    ORDER BY table_name, ordinal_position;
  `);
  const constraints = await query(`
    SELECT con.conname AS constraint_name,
           rel.relname AS table_name,
           con.contype AS constraint_type,
           pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public' AND rel.relname IN (${SCHEMA_TABLES})
    ORDER BY rel.relname, con.conname;
  `);
  const indexes = await query(`
    SELECT tablename AS table_name, indexname AS index_name, indexdef AS definition
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename IN (${SCHEMA_TABLES})
    ORDER BY tablename, indexname;
  `);
  const policies = await query(`
    SELECT tablename AS table_name, policyname AS policy_name, cmd, roles, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename IN (${SCHEMA_TABLES})
    ORDER BY tablename, policyname;
  `);
  const triggers = await query(`
    SELECT rel.relname AS table_name, tg.tgname AS trigger_name,
           pg_get_triggerdef(tg.oid) AS definition
    FROM pg_trigger tg
    JOIN pg_class rel ON rel.oid = tg.tgrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname = 'public' AND rel.relname IN (${SCHEMA_TABLES})
      AND NOT tg.tgisinternal
    ORDER BY rel.relname, tg.tgname;
  `);
  const rls = await query(`
    SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN (${SCHEMA_TABLES})
    ORDER BY c.relname;
  `);
  // schema_migrations 沒有時間欄位；statements 是整份 migration 內容，不拉進備份。
  const migrations = await query(`
    SELECT version, name
    FROM supabase_migrations.schema_migrations
    ORDER BY version;
  `);
  const functions = await query(`
    SELECT proname AS function_name, pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND proname IN ('project_acceptances_guard_issued', 'quote_lock_issued_row', 'quote_touch_updated_at')
    ORDER BY proname;
  `);

  return {
    project_ref: REF,
    captured_at: new Date().toISOString(),
    tables: TABLES,
    columns,
    constraints,
    indexes,
    policies,
    rls,
    triggers,
    functions,
    applied_migrations: migrations,
  };
}

async function main() {
  console.log(`專案 ${REF}${PROBE ? '（PROBE，只讀不寫檔）' : ''}`);

  const stats = await tableStats();
  console.log('\n行數：');
  for (const s of stats) {
    console.log(`  ${s.table}: ${s.rows}（統計估算 ${s.estimatedRows}）`);
  }
  if (PROBE) return;

  const dirName = `${LABEL}-${stamp()}`;
  const outDir = path.join(ROOT, 'backups', dirName);
  mkdirSync(outDir, { recursive: true });

  const sums = [];
  const summaryRows = [];

  for (const table of TABLES) {
    const dump = await dumpTable(table);
    const file = `${table}.json`;
    writeFileSync(path.join(outDir, file), dump.text, 'utf8');
    sums.push(`${dump.checksum}  ${file}`);
    summaryRows.push({ file, rows: dump.rows, checksum: dump.checksum });
    console.log(`✓ ${file}  ${dump.rows} 筆`);
  }

  const schema = await dumpSchema();
  const schemaText = `${JSON.stringify(schema, null, 2)}\n`;
  writeFileSync(path.join(outDir, 'schema.json'), schemaText, 'utf8');
  sums.push(`${sha256(schemaText)}  schema.json`);
  console.log('✓ schema.json');

  const preflight = {
    project_ref: REF,
    captured_at: new Date().toISOString(),
    purpose: '開發項目驗收單 v2.0 上傳 migration（project_acceptances 新增 signed_upload_doc_id / signed_method、更新守衛與 RLS）前置備份',
    tables: summaryRows,
    applied_migration_count: schema.applied_migrations.length,
    latest_migrations: schema.applied_migrations.slice(-5),
  };
  const preflightText = `${JSON.stringify(preflight, null, 2)}\n`;
  writeFileSync(path.join(outDir, 'preflight.json'), preflightText, 'utf8');
  sums.push(`${sha256(preflightText)}  preflight.json`);

  const tableList = summaryRows.map((r) => `| ${r.file} | public.${r.file.replace('.json', '')} | ${r.rows} |`).join('\n');
  const readme = `# 開發項目驗收單 · migration 前備份

- 建立時間：${localIso()}
- Supabase project：${REF}（FT - MPS - Marketing Project System）
- 備份原因：套用 project_acceptances v2.0 上傳簽回件 migration（新增 signed_upload_doc_id / signed_method、更新 trigger 函數與 RLS）；同時保留既有驗收單、簽署附件與項目文件資料
- 備份方式：Supabase Management API 只讀查詢（等價 SQL Editor），未寫入任何資料

## 內容

| 檔案 | 資料表 | 筆數 |
|---|---|---|
${tableList}
| schema.json | 上述表的欄位、constraint、index、policy、RLS、trigger、相關函數定義與已套用 migration | — |
| preflight.json | 備份摘要與 checksum | — |

## 還原原則

1. 先確認要還原到哪個 schema 版本（migration 前／後）。
2. 每張表的 JSON 都是完整資料列，可用 \`json_populate_recordset\` 寫回；migration 後表多了欄位，匯入時要指定欄位清單。
3. 本次為 project_acceptances 新增兩個欄位並更新守衛函數／RLS；既有資料列內容不變。回滾 SQL 見新 migration 檔尾，執行需另行批准。
4. 驗證：所有 JSON 均可 JSON.parse；檔案 SHA-256 見 SHA256SUMS.txt。

## 驗證

- 每個 JSON 以 \`JSON.parse\` 重新解析通過。
- 逐檔比對筆數與 preflight.json 一致。
`;

  writeFileSync(path.join(outDir, 'README.md'), readme, 'utf8');
  writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`, 'utf8');

  // 自己驗一次：全部檔案可解析、SHA256 對得上、筆數一致。
  for (const row of summaryRows) {
    const text = readFileSync(path.join(outDir, row.file), 'utf8');
    const parsed = JSON.parse(text);
    if (parsed.length !== row.rows) {
      throw new Error(`${row.file} 筆數不符：檔案 ${parsed.length} vs 預期 ${row.rows}`);
    }
    if (sha256(text) !== row.checksum) {
      throw new Error(`${row.file} checksum 不符`);
    }
  }

  console.log(`\n✓ 備份完成：backups/${dirName}`);
  console.log(`  共 ${summaryRows.reduce((sum, r) => sum + r.rows, 0)} 筆`);
}

main().catch((err) => {
  console.error(`✗ 備份失敗：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
