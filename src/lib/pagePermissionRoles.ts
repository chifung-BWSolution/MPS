export interface PagePermissionRole {
  value: AccessRole;
  label: string;
}

/** Page access levels. Stored on staffs.user_role and used as page_permissions.role. */
export type AccessRole = 'user' | 'senior_user' | 'admin' | 'super_admin';

export const PAGE_PERMISSION_ROLES: readonly PagePermissionRole[] = [
  { value: 'user', label: 'User' },
  { value: 'senior_user', label: 'Senior User' },
  { value: 'admin', label: 'Admin' },
  { value: 'super_admin', label: 'Super Admin' },
];

const ACCESS_ROLE_SET = new Set<string>(PAGE_PERMISSION_ROLES.map((item) => item.value));

/**
 * Map staffs.user_role (and any already-resolved access role) to one of the four levels.
 * Unrecognised values, including old job tags, are User.
 */
export function resolveAccessRole(value: string | null | undefined): AccessRole {
  const raw = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_');
  if (raw === 'super_admin' || raw === 'superadmin' || raw === '超級管理員' || raw === '超级管理员') return 'super_admin';
  if (
    raw === 'senior_user' ||
    raw === 'senioruser' ||
    raw === 'senior' ||
    raw === '高級用戶' ||
    raw === '高级用户' ||
    raw === '資深用戶' ||
    raw === '资深用户'
  ) return 'senior_user';
  if (raw === 'admin' || raw === 'administrator' || raw === '管理員' || raw === '管理员') return 'admin';
  if (ACCESS_ROLE_SET.has(raw)) return raw as AccessRole;
  return 'user';
}

export function pagePermissionRoleLabel(role: string | null | undefined): string {
  if (!role) return 'User';
  const resolved = resolveAccessRole(role);
  return PAGE_PERMISSION_ROLES.find((item) => item.value === resolved)?.label ?? 'User';
}
