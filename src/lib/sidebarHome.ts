import { SETTINGS_HOME_ID } from './settingsCatalog.ts';

/**
 * 子工作台側欄的「返回…首頁」動線（設計書 §2.2）。
 *
 * - 設置情境（`#settings/home` 與 11 項模組設定）→ 返回設置首頁。
 * - 系統設定情境（`#settings/profile` 及其餘子頁）→ 返回系統設定首頁。
 * - 其他一級工作台 → 返回自己的模組首頁，不再一律跳回工作首頁。
 *
 * 已經在該首頁時回傳 `null`，側欄就不渲染按鈕。
 */
export interface SidebarHomeTarget {
  label: string;
  module: string;
  subModule?: string;
}

export function resolveSidebarHomeTarget({
  moduleId,
  moduleLabel,
  isSettingsContext,
  isAtModuleHome,
}: {
  moduleId: string;
  moduleLabel: string;
  isSettingsContext: boolean;
  isAtModuleHome: boolean;
}): SidebarHomeTarget | null {
  if (!moduleId || isAtModuleHome) return null;

  if (moduleId === 'settings') {
    return isSettingsContext
      ? { label: '返回設置首頁', module: 'settings', subModule: SETTINGS_HOME_ID }
      : { label: '返回系統設定首頁', module: 'settings' };
  }

  const trimmed = moduleLabel.trim();
  const homeLabel = !trimmed
    ? '模組首頁'
    : trimmed.endsWith('首頁')
      ? trimmed
      : `${trimmed}首頁`;

  return { label: `返回${homeLabel}`, module: moduleId };
}
