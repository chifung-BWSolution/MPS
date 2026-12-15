import {
  AtSign,
  FileType2,
  FolderTree,
  KeyRound,
  ListChecks,
  Shapes,
  MailWarning,
  Plug,
  RefreshCw,
  Tags,
  TextCursorInput,
  Tv,
  type LucideIcon,
} from 'lucide-react';

export interface SettingsCatalogIconMeta {
  icon: LucideIcon;
  /** 卡片左上的圖標底色。 */
  iconClass: string;
}

/** 設置總覽卡片牆用的圖標；id 對應 `SETTINGS_CATALOG`。 */
const SETTINGS_ICON_META: Record<string, SettingsCatalogIconMeta> = {
  'work-categories': { icon: ListChecks, iconClass: 'bg-teal-50 text-teal-700' },
  'output-types': { icon: Shapes, iconClass: 'bg-teal-50 text-teal-700' },
  'doc-types': { icon: FileType2, iconClass: 'bg-amber-50 text-amber-700' },
  'project-types': { icon: FolderTree, iconClass: 'bg-amber-50 text-amber-700' },
  channels: { icon: Tv, iconClass: 'bg-violet-50 text-violet-700' },
  accounts: { icon: AtSign, iconClass: 'bg-violet-50 text-violet-700' },
  'login-methods': { icon: KeyRound, iconClass: 'bg-violet-50 text-violet-700' },
  'ads-data-sync': { icon: RefreshCw, iconClass: 'bg-rose-50 text-rose-700' },
  'ads-tags': { icon: Tags, iconClass: 'bg-rose-50 text-rose-700' },
  'ads-email-alert': { icon: MailWarning, iconClass: 'bg-rose-50 text-rose-700' },
  'form-settings': { icon: TextCursorInput, iconClass: 'bg-blue-50 text-blue-700' },
  'analytics-connections': { icon: Plug, iconClass: 'bg-blue-50 text-blue-700' },
};

const DEFAULT_ICON_META: SettingsCatalogIconMeta = {
  icon: ListChecks,
  iconClass: 'bg-slate-50 text-slate-600',
};

export function getSettingsIconMeta(id: string): SettingsCatalogIconMeta {
  return SETTINGS_ICON_META[id] ?? DEFAULT_ICON_META;
}
