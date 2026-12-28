import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dashboard = readFileSync(new URL('../supabase/functions/usage-dashboard/index.ts', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../supabase/functions/sync-hosting-usage/index.ts', import.meta.url), 'utf8');
const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
const page = readFileSync(new URL('../src/components/website/UsageManagementPage.tsx', import.meta.url), 'utf8');
const api = readFileSync(new URL('../src/lib/usageDashboardApi.ts', import.meta.url), 'utf8');
const hostingApi = readFileSync(new URL('../src/lib/hostingUsageApi.ts', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261223164000_hosting_usage_warehouse.sql', import.meta.url), 'utf8');
const resendMigration = readFileSync(new URL('../supabase/migrations/20261224154000_resend_usage_warehouse.sql', import.meta.url), 'utf8');

assert.match(config, /\[functions\.usage-dashboard\]\r?\nverify_jwt = false/);
assert.match(config, /\[functions\.sync-hosting-usage\]\r?\nverify_jwt = false/);
assert.match(dashboard, /requireActor\(req\)/);
assert.match(dashboard, /不接受 anon key/);
assert.doesNotMatch(dashboard, /role !== "admin"/);
assert.match(sync, /isServiceRoleToken\(token\)/);
assert.match(sync, /requireActor\(req\)/);
assert.match(sync, /不接受 anon key/);
assert.doesNotMatch(dashboard, /VITE_/);
assert.doesNotMatch(sync, /VITE_/);
assert.doesNotMatch(sync, /okJson\([^)]*VERCEL_ACCESS_TOKEN/);
assert.doesNotMatch(sync, /okJson\([^)]*SB_MANAGEMENT_TOKEN/);
assert.doesNotMatch(sync, /okJson\([^)]*RESEND_API_KEY/);
assert.match(sync, /loadResendUsage/);
assert.doesNotMatch(page, /canAccessSettings/);
assert.doesNotMatch(page, /VERCEL_ACCESS_TOKEN|SB_MANAGEMENT_TOKEN/);
assert.doesNotMatch(api, /VERCEL_ACCESS_TOKEN|SB_MANAGEMENT_TOKEN/);
assert.doesNotMatch(page, /RESEND_API_KEY/);
assert.doesNotMatch(api, /RESEND_API_KEY/);
assert.doesNotMatch(hostingApi, /VERCEL_ACCESS_TOKEN|SB_MANAGEMENT_TOKEN|RESEND_API_KEY/);

assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /GRANT SELECT ON TABLE public\.hosting_projects TO authenticated/);
assert.match(migration, /GRANT SELECT ON TABLE public\.hosting_project_daily_costs TO authenticated/);
assert.match(migration, /GRANT SELECT ON TABLE public\.hosting_sync_runs TO authenticated/);
assert.doesNotMatch(migration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.hosting_projects/);
assert.doesNotMatch(migration, /TO anon/);
assert.match(migration, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.webandsystem_hosting_projects TO authenticated/);
assert.match(resendMigration, /provider IN \('vercel', 'supabase', 'resend'\)/);
assert.match(resendMigration, /transactional_sent numeric NOT NULL DEFAULT 0/);
assert.match(resendMigration, /marketing_sent numeric NOT NULL DEFAULT 0/);
assert.match(resendMigration, /received_count numeric NOT NULL DEFAULT 0/);
assert.doesNotMatch(resendMigration, /CREATE TABLE/);
assert.doesNotMatch(resendMigration, /GRANT .* TO anon/);
assert.doesNotMatch(resendMigration, /FOR INSERT/);

console.log('usage dashboard security checks passed');
