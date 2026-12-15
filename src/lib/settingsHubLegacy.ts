import type { SettingsCategory } from './settingsCatalog';

/**
 * 「經典」版面的設置總覽分類（改版前按一級模組分組）。
 *
 * 現代版面用 `settingsCatalog` 的 4 大類型；經典版面刻意保留原本的
 * 5 類與卡片排版，讓切回經典的同事看到熟悉的設置目錄。
 */
export type LegacySettingsCategoryId =
  | 'day-report'
  | 'project'
  | 'video'
  | 'marketing'
  | 'website';

export interface LegacySettingsCategory extends Omit<SettingsCategory, 'id'> {
  id: LegacySettingsCategoryId;
}

export const LEGACY_SETTINGS_CATEGORIES: readonly LegacySettingsCategory[] = [
  {
    id: 'day-report',
    label: '工作匯報',
    description: '匯報工作類型的必填與關聯規則，以及成果類型。',
    dotClass: 'bg-teal-500',
  },
  {
    id: 'project',
    label: '項目與報價',
    description: '文件類型與項目類型等報價主檔。',
    dotClass: 'bg-amber-500',
  },
  {
    id: 'video',
    label: '影片製作',
    description: '頻道、平台帳號與登入方式的維運設定。',
    dotClass: 'bg-violet-500',
  },
  {
    id: 'marketing',
    label: '營銷管理',
    description: '廣告數據同步、標籤與成效預警通知。',
    dotClass: 'bg-rose-500',
  },
  {
    id: 'website',
    label: '網站系統',
    description: '查詢表單與分析工具的連接設定。',
    dotClass: 'bg-blue-500',
  },
] as const;

/** 每個設定頁在經典版面的所屬模組分類。 */
export const LEGACY_SETTINGS_CATEGORY_BY_ITEM: Readonly<Record<string, LegacySettingsCategoryId>> = {
  'work-categories': 'day-report',
  'output-types': 'day-report',
  'doc-types': 'project',
  'project-types': 'project',
  channels: 'video',
  accounts: 'video',
  'login-methods': 'video',
  'ads-data-sync': 'marketing',
  'ads-tags': 'marketing',
  'ads-email-alert': 'marketing',
  'form-settings': 'website',
  'analytics-connections': 'website',
};

export function legacySettingsCategory(itemId: string): LegacySettingsCategory | undefined {
  const id = LEGACY_SETTINGS_CATEGORY_BY_ITEM[itemId];
  return LEGACY_SETTINGS_CATEGORIES.find((category) => category.id === id);
}
