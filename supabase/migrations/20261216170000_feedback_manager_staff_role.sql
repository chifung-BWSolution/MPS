-- 意見反饋的管理權改看 staffs.user_role，與權限矩陣同一套解析。
-- Admin 與 Super Admin 可查看及回覆。users.role_tag 不再參與。

create or replace function mps_feedback_private.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.users u
      join public.staffs s on s.id = u.staff_id
     where u.auth_user_id = (select auth.uid())
       and regexp_replace(lower(btrim(coalesce(s.user_role, ''))), '[[:space:]-]+', '_', 'g')
           in (
             'super_admin', 'superadmin', '超級管理員', '超级管理员',
             'admin', 'administrator', '管理員', '管理员'
           )
  );
$$;

revoke all on function mps_feedback_private.is_manager() from public, anon;
grant execute on function mps_feedback_private.is_manager() to authenticated;

comment on function mps_feedback_private.is_manager() is
  'True when the signed-in user is linked to a staff whose user_role resolves to Admin or Super Admin, using the same aliases as the permissions matrix.';
