-- Remove 開發成本 with its settings page.
-- Hourly-rate versions, audit snapshots, cost RPCs and the actor helper
-- existed only for #settings/development-cost.

delete from public.page_permissions
where path in ('settings/development-cost', 'development-cost');

drop function if exists public.mps_development_cost_overview(date, date, integer, integer);
drop function if exists public.mps_development_cost_preview_rate(numeric, date, bigint);
drop function if exists public.mps_development_cost_save_rate(numeric, date, text, bigint);
drop function if exists public.mps_development_cost_aggregate(numeric, date, bigint);
drop function if exists public.mps_development_rate_for_date(date, numeric, date, bigint);

drop table if exists public.mps_development_cost_audit_snapshots;
drop table if exists public.mps_development_hourly_rate_versions;
drop table if exists public.mps_development_cost_settings;

drop function if exists public.mps_development_rate_version_immutable();
drop function if exists public.mps_development_capabilities();
drop function if exists private.mps_development_actor_role();
