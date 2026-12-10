import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REF = 'kwcevjcmdjadhrygjyfp';
const TOKEN = readFileSync(path.join(homedir(), '.supabase', 'access-token'), 'utf8').trim();
const backupDir = path.join(ROOT, 'backups', 'pre-feedback-v2-2026-12-08T10-40-22-202Z');
const before = JSON.parse(readFileSync(path.join(backupDir, 'mps_system_feedback.json'), 'utf8'));
const beforeHistory = JSON.parse(readFileSync(path.join(backupDir, 'mps_system_feedback_history.json'), 'utf8'));

async function query(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 2000));
  return text ? JSON.parse(text) : [];
}

const after = await query(`
  select id, request_id, submitted_by, submitter_email, body, urgency, page_label, status, revision, rating, created_at, category
  from public.mps_system_feedback
  order by id
`);
const afterHistory = await query(`
  select feedback_id, revision, actor_id, previous_status, status
  from public.mps_system_feedback_history
  order by feedback_id, revision
`);
const trigger = await query(`
  select pg_get_triggerdef(oid) as definition
  from pg_trigger
  where tgname = 'mps_system_feedback_status_history' and not tgisinternal
`);
const imageFn = await query(`
  select pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'mps_submit_system_feedback_with_images'
`);
const grants = await query(`
  select privilege_type
  from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'mps_system_feedback'
    and column_name = 'admin_reply' and grantee = 'authenticated'
`);

const keys = ['id', 'request_id', 'submitted_by', 'submitter_email', 'body', 'urgency', 'page_label', 'status', 'revision', 'rating'];
const sameRows = before.length === after.length && before.every((row, index) => {
  const next = after[index];
  return keys.every((key) => String(row[key] ?? '') === String(next[key] ?? '')) && next.category === 'general';
});
const sameHistory = beforeHistory.length === afterHistory.length && beforeHistory.every((row, index) => {
  const next = afterHistory[index];
  return row.feedback_id === next.feedback_id
    && row.revision === next.revision
    && row.previous_status === next.previous_status
    && row.status === next.status;
});
const triggerDef = trigger[0]?.definition ?? '';
const args = imageFn[0]?.args ?? '';

console.log(`既有反饋內容一致：${sameRows ? '是' : '否'}`);
console.log(`既有歷程一致：${sameHistory ? '是' : '否'}`);
console.log(`觸發器含 admin_reply：${triggerDef.includes('admin_reply') ? '是' : '否'}`);
console.log(`附圖函式含 p_rating：${args.includes('p_rating') ? '是' : '否'}`);
console.log(`authenticated 可更新 admin_reply：${grants.some((row) => row.privilege_type === 'UPDATE') ? '是' : '否'}`);

if (!sameRows || !sameHistory || !triggerDef.includes('admin_reply') || !args.includes('p_rating') || grants.length === 0) {
  process.exit(1);
}
