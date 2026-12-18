/**
 * 社媒自動化營運 · 權限（PRD §11）
 *
 * 前端只做「隱藏／禁用」，真正的判定一律在 Edge Function 入口重算。
 * 存取等級來自 staffs.user_role：User 只可查看；Senior User 可撰寫；Admin 與 Super Admin 可批准及管理站點。
 */

import type { ContentAction, ContentPermissionUser } from './contentTypes.ts';
import { pagePermissionRoleLabel, resolveAccessRole } from './pagePermissionRoles.ts';

/** Admin and Super Admin */
const ADMIN_ROLES = new Set(['admin', 'super_admin']);

/** Senior User and above can generate / edit / submit */
const WRITER_ROLES = new Set(['senior_user', 'admin', 'super_admin']);

/** Admin and Super Admin can approve, reject, confirm, and schedule */
const APPROVER_ROLES = new Set([...ADMIN_ROLES]);

/** Admin and Super Admin can connect sites, credentials, and global settings */
const SITE_MANAGER_ROLES = new Set([...ADMIN_ROLES]);

function normalizeRole(role: string | null | undefined): string {
  return resolveAccessRole(role);
}

/** staffs.user_role → User / Senior User / Admin / Super Admin. */
export function resolveInternalRole(
  roleTag: string | null | undefined,
  classification?: string | null,
): string {
  return resolveAccessRole(roleTag || classification);
}


export function canView(user: ContentPermissionUser | null | undefined): boolean {
  return Boolean(String(user?.role || '').trim());
}

export function canWrite(user: ContentPermissionUser | null | undefined): boolean {
  return WRITER_ROLES.has(normalizeRole(user?.role));
}

export function canApprove(user: ContentPermissionUser | null | undefined): boolean {
  return APPROVER_ROLES.has(normalizeRole(user?.role));
}

export function canManageSites(user: ContentPermissionUser | null | undefined): boolean {
  return SITE_MANAGER_ROLES.has(normalizeRole(user?.role));
}

export function canManageSettings(user: ContentPermissionUser | null | undefined): boolean {
  return SITE_MANAGER_ROLES.has(normalizeRole(user?.role));
}

export function canPublish(user: ContentPermissionUser | null | undefined): boolean {
  return APPROVER_ROLES.has(normalizeRole(user?.role));
}

/** 單一入口：UI 請一律走這支，不要散落 role 判斷 */
export function can(
  user: ContentPermissionUser | null | undefined,
  action: ContentAction,
): boolean {
  switch (action) {
    case 'view':
      return canView(user);
    case 'write':
      return canWrite(user);
    case 'approve':
      return canApprove(user);
    case 'manage_sites':
      return canManageSites(user);
    case 'manage_settings':
      return canManageSettings(user);
    case 'publish':
      return canPublish(user);
    default:
      return false;
  }
}

export function describeRole(role: string | null | undefined): string {
  return pagePermissionRoleLabel(role);
}
