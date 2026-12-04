/**
 * 管理員角色判斷（前端與 Edge Function 共用）
 *
 * 對齊 AuthContext.mapRoleToInternal 的內部 role 值，同時接受 users.role_tag 原字串
 * （例如 'Administrator'、'System Admin'、'management'）。
 * 刪除歷史紀錄這類高風險操作只開放給管理層／系統開發。
 */
const ADMIN_ROLES = new Set([
  'management',
  'super_admin',
  'administrator',
  'admin',
  'company_admin',
  'system_dev',
]);

export function isAdminRole(role: string | null | undefined): boolean {
  const normalized = String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]/g, '_');
  return ADMIN_ROLES.has(normalized);
}
