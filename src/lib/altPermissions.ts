/**
 * ALT Pilot · 管理權限
 *
 * 刪除歷史紀錄是高風險操作，只允許管理層／系統開發。
 * Edge Function 與前端共用同一份角色清單，避免只靠 UI 隱藏。
 */

import { isAdminRole } from './adminPermissions.ts';

export function canManageAltPilot(role: string | null | undefined): boolean {
  return isAdminRole(role);
}
