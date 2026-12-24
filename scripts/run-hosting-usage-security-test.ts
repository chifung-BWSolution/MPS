import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sync = readFileSync(new URL('../supabase/functions/sync-hosting-usage/index.ts', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../supabase/functions/usage-dashboard/index.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261223164000_hosting_usage_warehouse.sql', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/lib/hostingUsageApi.ts', import.meta.url), 'utf8');

assert.match(sync, /SUPABASE_ANON_KEY && token === SUPABASE_ANON_KEY/);
assert.match(sync, /isServiceRoleToken\(token\)/);
assert.match(sync, /requireActor\(req\)/);
assert.match(dashboard, /requireActor\(req\)/);
assert.doesNotMatch(sync, /role !== "admin"/);
assert.doesNotMatch(dashboard, /role !== "admin"/);

assert.match(migration, /REVOKE ALL ON TABLE public\.hosting_projects FROM PUBLIC, anon, authenticated/);
assert.match(migration, /REVOKE ALL ON TABLE public\.hosting_project_daily_costs FROM PUBLIC, anon, authenticated/);
assert.match(migration, /REVOKE ALL ON TABLE public\.hosting_sync_runs FROM PUBLIC, anon, authenticated/);
assert.match(migration, /GRANT SELECT ON TABLE public\.hosting_projects TO authenticated/);
assert.doesNotMatch(migration, /GRANT .* ON TABLE public\.hosting_projects TO anon/);
assert.doesNotMatch(migration, /ON public\.hosting_projects FOR INSERT/);
assert.doesNotMatch(migration, /ON public\.hosting_project_daily_costs FOR INSERT/);
assert.doesNotMatch(migration, /ON public\.hosting_sync_runs FOR INSERT/);
assert.doesNotMatch(api, /SERVICE_ROLE|VERCEL_ACCESS_TOKEN|SB_MANAGEMENT_TOKEN|RESEND_API_KEY/);
assert.match(sync, /loadResendUsage/);

console.log('hosting usage security checks passed');
