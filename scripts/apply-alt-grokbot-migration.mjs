/**
 * 只套用 20261208143000_alt_grokbot.sql。
 * 先把 alt_* 結構與列數寫進 backups/，再執行 SQL，最後補上與 alt_runs 相同的授權。
 *
 * 用法：node scripts/apply-alt-grokbot-migration.mjs
 * token 讀自本機 Supabase CLI，不會印出。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const VERSION = '20261208143000';
const NAME = 'alt_grokbot';
const TOKEN = readFileSync(path.join(homedir(), '.supabase', 'access-token'), 'utf8').trim();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(ROOT, 'backups', `pre-alt-grokbot-${stamp}`);

async function query(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 2000) || `HTTP ${response.status}`);
  return text ? JSON.parse(text) : [];
}

mkdirSync(backupDir, { recursive: true });

const [history, tables, columns, counts, grants, backups] = await Promise.all([
  query(
    `select version, name from supabase_migrations.schema_migrations where version = '${VERSION}'`,
  ),
  query(
    `select table_name from information_schema.tables where table_schema = 'public' and table_name like 'alt\\_%' order by table_name`,
  ),
  query(
    `select table_name, column_name, data_type
     from information_schema.columns
     where table_schema = 'public' and table_name like 'alt\\_%'
     order by table_name, ordinal_position`,
  ),
  query(
    `select relname as table_name, n_live_tup::int as estimated_rows
     from pg_stat_user_tables
     where schemaname = 'public' and relname like 'alt\\_%'
     order by relname`,
  ),
  query(
    `select table_name, grantee, privilege_type
     from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'alt_runs'
       and grantee in ('anon', 'authenticated', 'service_role')
     order by grantee, privilege_type`,
  ),
  fetch(`https://api.supabase.com/v1/projects/${REF}/database/backups`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  }).then(async (response) => {
    const text = await response.text();
    return { status: response.status, body: text.slice(0, 4000) };
  }),
]);

const snapshot = {
  taken_at: new Date().toISOString(),
  project_ref: REF,
  migration_already_recorded: history,
  alt_tables: tables,
  alt_columns: columns,
  alt_estimated_rows: counts,
  alt_runs_grants: grants,
  platform_backups_http: backups.status,
};
writeFileSync(path.join(backupDir, 'alt-schema-snapshot.json'), JSON.stringify(snapshot, null, 2));
writeFileSync(path.join(backupDir, 'platform-backups.json'), backups.body || '');

const exactCounts = await query(`
  select 'alt_runs' as table_name, count(*)::int as rows from public.alt_runs
  union all select 'alt_suggestions', count(*)::int from public.alt_suggestions
  union all select 'alt_site_targets', count(*)::int from public.alt_site_targets
  union all select 'alt_settings', count(*)::int from public.alt_settings
`);
writeFileSync(path.join(backupDir, 'alt-exact-counts.json'), JSON.stringify(exactCounts, null, 2));

console.log(`備份目錄：${path.relative(ROOT, backupDir)}`);
console.log(`alt 表：${tables.length} 張；migration 已記錄：${history.length > 0 ? '是' : '否'}`);
for (const row of exactCounts) console.log(`  ${row.table_name}: ${row.rows}`);

if (history.length > 0) {
  console.log('migration 已在遠端 history，不再執行 SQL。');
  process.exit(0);
}

const existingNew = tables
  .map((row) => row.table_name)
  .filter((name) =>
    ['alt_keyword_research_cache', 'alt_grokbot_tasks', 'alt_grokbot_workers'].includes(name),
  );
if (existingNew.length > 0) {
  console.error(`中止：新表已存在但 history 沒有記錄：${existingNew.join(', ')}`);
  process.exit(1);
}

const sql = readFileSync(
  path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`),
  'utf8',
);
console.log('套用 migration…');
await query(sql);
await query(
  `insert into supabase_migrations.schema_migrations (version, name) values ('${VERSION}', '${NAME}') on conflict (version) do nothing`,
);

const created = await query(
  `select table_name from information_schema.tables
   where table_schema = 'public'
     and table_name in ('alt_keyword_research_cache', 'alt_grokbot_tasks', 'alt_grokbot_workers')
   order by table_name`,
);
if (created.length !== 3) {
  throw new Error(`套用後只看到 ${created.length} 張新表`);
}

const grantSql = `
grant select, insert, update, delete on public.alt_keyword_research_cache to service_role;
grant select, insert, update, delete on public.alt_grokbot_tasks to service_role;
grant select, insert, update, delete on public.alt_grokbot_workers to service_role;
grant select on public.alt_grokbot_tasks to authenticated;
grant select on public.alt_grokbot_workers to authenticated;
`;
await query(grantSql);

const verifyGrants = await query(
  `select table_name, grantee, privilege_type
   from information_schema.role_table_grants
   where table_schema = 'public'
     and table_name in ('alt_keyword_research_cache', 'alt_grokbot_tasks', 'alt_grokbot_workers')
     and grantee in ('authenticated', 'service_role')
   order by table_name, grantee, privilege_type`,
);
writeFileSync(path.join(backupDir, 'applied-grants.json'), JSON.stringify(verifyGrants, null, 2));
console.log(`新表：${created.map((row) => row.table_name).join(', ')}`);
console.log(`授權列：${verifyGrants.length}`);
console.log('migration 已套用並寫入 history。');
