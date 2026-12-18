/**
 * Admin = Admin or Super Admin on staffs.user_role.
 * High-risk actions (delete history, manage integrations) use this check.
 */

import { resolveAccessRole } from './pagePermissionRoles.ts';

export function isAdminRole(role: string | null | undefined): boolean {
  const resolved = resolveAccessRole(role);
  return resolved === 'admin' || resolved === 'super_admin';
}
