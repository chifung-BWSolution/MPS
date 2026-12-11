import { useApp } from '@/context/AppContext';
import { SettingsHubClassic } from './SettingsHubClassic';
import { SettingsHubModern } from './SettingsHubModern';

/**
 * 設置總覽依版面主題分流：
 * - 現代：4 大維運類型 + 工具中心式卡片（本輪改版）。
 * - 經典：保留改版前按一級模組分組的 5 類目錄與卡片。
 */
export function SettingsHub() {
  const { layoutTheme } = useApp();
  return layoutTheme === 'modern' ? <SettingsHubModern /> : <SettingsHubClassic />;
}
