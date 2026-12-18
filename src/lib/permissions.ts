/**
 * Page-access helpers.
 *
 * The access role is staffs.user_role, resolved to User / Senior User / Admin / Super Admin
 * in AuthContext before it is stored on systemUser.role.
 */

import { resolveAccessRole } from '@/lib/pagePermissionRoles';

export function canAccessSettings(role: string | null | undefined): boolean {
  const resolved = resolveAccessRole(role);
  return resolved === 'admin' || resolved === 'super_admin';
}

/** Super Admin only. Pass the resolved access role (systemUser.role) or raw staffs.user_role. */
export function isSuperAdmin(role: string | null | undefined): boolean {
  return resolveAccessRole(role) === 'super_admin';
}
