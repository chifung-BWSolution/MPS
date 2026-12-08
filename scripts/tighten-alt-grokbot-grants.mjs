import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const token = readFileSync(path.join(homedir(), '.supabase', 'access-token'), 'utf8').trim();
const ref = 'kwcevjcmdjadhrygjyfp';

async function query(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query: sql }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(text.slice(0, 800));
  return text ? JSON.parse(text) : [];
}

await query(`
revoke all on table public.alt_keyword_research_cache from anon, authenticated;
revoke all on table public.alt_grokbot_tasks from anon, authenticated;
revoke all on table public.alt_grokbot_workers from anon, authenticated;
grant select on table public.alt_grokbot_tasks to authenticated;
grant select on table public.alt_grokbot_workers to authenticated;
`);

const grants = await query(`
select table_name, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('alt_keyword_research_cache', 'alt_grokbot_tasks', 'alt_grokbot_workers')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type
`);
const counts = await query(`
select 'alt_runs' as table_name, count(*)::int as rows from public.alt_runs
union all select 'alt_suggestions', count(*)::int from public.alt_suggestions
union all select 'alt_site_targets', count(*)::int from public.alt_site_targets
union all select 'alt_settings', count(*)::int from public.alt_settings
`);
const policies = await query(`
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('alt_keyword_research_cache', 'alt_grokbot_tasks', 'alt_grokbot_workers')
order by tablename, policyname
`);
console.log(JSON.stringify({ grants, counts, policies }, null, 2));
