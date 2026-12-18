-- 開發成本 and 每日指令記錄 no longer read app_metadata.mps_development_role.
-- Access uses the same staffs.user_role resolution as #settings/permissions-matrix.
-- Only an active Super Admin passes. Viewer is gone.

create or replace function private.mps_development_actor_role() returns text
language sql
stable
security definer
set search_path = ''
as $$
  select 'super_admin'
  where exists (
    select 1
      from auth.users au
      join public.users u on u.auth_user_id = au.id
      join public.staffs s on s.id = u.staff_id
     where au.id = (select auth.uid())
       and au.email_confirmed_at is not null
       and coalesce(au.banned_until <= now(), true)
       and lower(btrim(u.email)) = lower(au.email)
       and lower(btrim(s.status)) = 'active'
       and s.termination_date is null
       and regexp_replace(lower(btrim(coalesce(s.user_role, ''))), '[[:space:]-]+', '_', 'g')
           in ('super_admin', 'superadmin', '超級管理員', '超级管理员')
  );
$$;

revoke all on function private.mps_development_actor_role() from public, anon, authenticated;

comment on function private.mps_development_actor_role() is
  'Returns super_admin when the signed-in user is a confirmed, unbanned Auth user linked to an active staff whose user_role resolves to Super Admin, using the same aliases as the permissions matrix. Otherwise NULL. Does not read app_metadata.';

comment on function public.mps_development_cost_overview(date, date, integer, integer) is
  'Reads 開發成本 for an active Super Admin resolved from staffs.user_role. Actor ids are resolved to a display name or email; no raw UUID is returned.';

comment on function public.mps_development_cost_preview_rate(numeric, date, bigint) is
  'Read-only impact preview of an unsaved hourly rate. Caller must be an active Super Admin (staffs.user_role).';

comment on function public.mps_development_cost_save_rate(numeric, date, text, bigint) is
  'Active Super Admin only (staffs.user_role): appends one 開發成本 hourly-rate version, refreshes the settings cursor and writes the append-only audit snapshot in one transaction. A stale expected revision raises development_cost_revision_conflict (40001) with no partial write.';

comment on function public.mps_dev_command_log_delete(uuid) is
  'Controlled delete for 每日指令記錄. The caller must be an active Super Admin (staffs.user_role) and the operator account cfb.system@chifung.net. Identity is re-resolved from auth.uid(); the client never sends an email or role. The deletion feeds the existing tombstone so the importer never restores the removed record.';
