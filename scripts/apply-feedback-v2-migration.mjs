/**
 * 只套用 20261208161500_mps_feedback_v2_tools_and_loop.sql。
 * 先把反饋表的列、結構、函式定義寫進 backups/，再執行 SQL。
 * token 讀自本機 Supabase CLI，不會印出。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const VERSION = '20261208161500';
const NAME = 'mps_feedback_v2_tools_and_loop';
const TOKEN = readFileSync(path.join(homedir(), '.supabase', 'access-token'), 'utf8').trim();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(ROOT, 'backups', `pre-feedback-v2-${stamp}`);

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
  if (!response.ok) throw new Error(text.slice(0, 4000) || `HTTP ${response.status}`);
  return text ? JSON.parse(text) : [];
}

mkdirSync(backupDir, { recursive: true });

const backupResponse = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/backups`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${TOKEN}`,
    'Content-Type': 'application/json',
  },
});
const backupBody = await backupResponse.text();
writeFileSync(
  path.join(backupDir, 'platform-backup-request.json'),
  JSON.stringify({ status: backupResponse.status, body: backupBody.slice(0, 8000) }, null, 2),
);

const listed = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/backups`, {
  headers: { Authorization: `Bearer ${TOKEN}` },
});
writeFileSync(path.join(backupDir, 'platform-backups.json'), (await listed.text()).slice(0, 12000));

const history = await query(
  `select version, name from supabase_migrations.schema_migrations where version = '${VERSION}'`,
);
const columns = await query(`
  select table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema = 'public'
    and table_name in ('mps_system_feedback', 'mps_system_feedback_history', 'mps_system_feedback_images')
  order by table_name, ordinal_position
`);
const constraints = await query(`
  select rel.relname as table_name, con.conname, pg_get_constraintdef(con.oid) as definition
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname in ('mps_system_feedback', 'mps_system_feedback_history', 'mps_system_feedback_images')
  order by rel.relname, con.conname
`);
const functions = await query(`
  select n.nspname as schema, p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'public' and p.proname like 'mps\\_%feedback%')
     or (n.nspname = 'mps_feedback_private')
  order by n.nspname, p.proname, args
`);
const counts = await query(`
  select 'mps_system_feedback' as table_name, count(*)::int as rows from public.mps_system_feedback
  union all select 'mps_system_feedback_history', count(*)::int from public.mps_system_feedback_history
  union all select 'mps_system_feedback_images', count(*)::int from public.mps_system_feedback_images
`);
const feedbackRows = await query('select * from public.mps_system_feedback order by created_at, id');
const historyRows = await query('select * from public.mps_system_feedback_history order by feedback_id, revision');
const imageRows = await query('select feedback_id, images from public.mps_system_feedback_images order by feedback_id');

writeFileSync(path.join(backupDir, 'schema.json'), JSON.stringify({
  taken_at: new Date().toISOString(),
  project_ref: REF,
  migration_already_recorded: history,
  columns,
  constraints,
  functions,
  counts,
}, null, 2));
writeFileSync(path.join(backupDir, 'mps_system_feedback.json'), JSON.stringify(feedbackRows, null, 2));
writeFileSync(path.join(backupDir, 'mps_system_feedback_history.json'), JSON.stringify(historyRows, null, 2));
writeFileSync(path.join(backupDir, 'mps_system_feedback_images.json'), JSON.stringify(imageRows, null, 2));

console.log(`備份目錄：${path.relative(ROOT, backupDir)}`);
console.log(`平台備份請求 HTTP ${backupResponse.status}`);
for (const row of counts) console.log(`  ${row.table_name}: ${row.rows}`);
console.log(`已匯出反饋 ${feedbackRows.length} 列、歷程 ${historyRows.length} 列、附圖 ${imageRows.length} 列`);

if (history.length > 0) {
  console.log('migration 已在遠端 history，不再執行 SQL。');
  process.exit(0);
}

const beforeIds = feedbackRows.map((row) => row.id).sort();
const sql = readFileSync(path.join(ROOT, 'supabase', 'migrations', `${VERSION}_${NAME}.sql`), 'utf8');
console.log('套用 migration…');
await query(sql);
await query(
  `insert into supabase_migrations.schema_migrations (version, name) values ('${VERSION}', '${NAME}') on conflict (version) do nothing`,
);

const afterCounts = await query(`
  select 'mps_system_feedback' as table_name, count(*)::int as rows from public.mps_system_feedback
  union all select 'mps_system_feedback_history', count(*)::int from public.mps_system_feedback_history
  union all select 'mps_system_feedback_images', count(*)::int from public.mps_system_feedback_images
`);
const afterIds = (await query('select id from public.mps_system_feedback order by id')).map((row) => row.id);
const newColumns = await query(`
  select column_name
  from information_schema.columns
  where table_schema = 'public' and table_name = 'mps_system_feedback'
    and column_name in (
      'module_id', 'sub_module_id', 'category', 'sentiment', 'context_meta',
      'admin_reply', 'replied_at', 'replied_by_email', 'status_updated_at', 'staff_seen_at'
    )
  order by column_name
`);
const newFunctions = await query(`
  select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'mps_submit_system_feedback',
      'mps_submit_system_feedback_with_images',
      'mps_list_my_system_feedback',
      'mps_count_my_feedback_updates',
      'mps_mark_my_feedback_seen'
    )
  order by p.proname
`);
const contentCheck = await query(`
  select pg_get_constraintdef(oid) as definition
  from pg_constraint
  where conrelid = 'public.mps_system_feedback'::regclass
    and conname = 'mps_system_feedback_content_check'
`);
const recorded = await query(
  `select version, name from supabase_migrations.schema_migrations where version = '${VERSION}'`,
);
const generalCategory = await query(`
  select count(*)::int as rows
  from public.mps_system_feedback
  where category is distinct from 'general'
`);

const sameIds = beforeIds.length === afterIds.length && beforeIds.every((id, index) => id === afterIds[index]);
const report = {
  afterCounts,
  newColumns: newColumns.map((row) => row.column_name),
  newFunctions: newFunctions.map((row) => row.proname),
  contentCheck,
  recorded,
  nonGeneralCategory: generalCategory,
  sameIds,
};
writeFileSync(path.join(backupDir, 'post-apply-check.json'), JSON.stringify(report, null, 2));

console.log('套用後檢查：');
for (const row of afterCounts) console.log(`  ${row.table_name}: ${row.rows}`);
console.log(`  新欄位：${report.newColumns.join(', ') || '無'}`);
console.log(`  函式：${report.newFunctions.join(', ') || '無'}`);
console.log(`  主鍵一致：${sameIds ? '是' : '否'}`);
console.log(`  history：${recorded.length > 0 ? '已記錄' : '未記錄'}`);

const ok = sameIds
  && report.newColumns.length === 10
  && report.newFunctions.length === 5
  && recorded.length === 1
  && Number(generalCategory[0]?.rows ?? 1) === 0
  && String(contentCheck[0]?.definition ?? '').includes('sentiment');
if (!ok) {
  console.error('後置檢查未通過，請用備份目錄還原。');
  process.exit(1);
}
console.log('migration 已套用，既有反饋列都還在。');
