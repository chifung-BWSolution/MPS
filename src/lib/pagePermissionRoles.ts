export interface PagePermissionRole {
  value: string;
  label: string;
}

/** 與 users.role／AuthContext 的角色值對齊。 */
export const PAGE_PERMISSION_ROLES: readonly PagePermissionRole[] = [
  { value: 'management', label: '管理層' },
  { value: 'project_manager', label: '項目經理' },
  { value: 'designer', label: '設計師' },
  { value: 'accountant', label: '會計' },
  { value: 'copywriter', label: '文案' },
  { value: 'video_editor', label: '影片剪輯' },
  { value: 'marketing', label: '市場推廣' },
  { value: 'chief_editor', label: '總編輯' },
  { value: 'staff', label: '員工' },
  { value: 'company_admin', label: '公司行政' },
  { value: 'system_dev', label: '系統開發' },
  { value: 'super_admin', label: 'Super Admin' },
];

export function pagePermissionRoleLabel(role: string | null | undefined): string {
  if (!role) return '未指定角色';
  return PAGE_PERMISSION_ROLES.find((item) => item.value === role)?.label ?? role;
}
