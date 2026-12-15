import type { SettingsCategoryId } from './settingsCatalog';

/**
 * 設置總覽卡片的文案與動作（設計書 §4–§5）。
 *
 * 只放「顯示用」的文案與按鈕動詞；設定頁本身仍由 `settingsCatalog`
 * 決定路由與權限，兩邊靠同一個 id 對齊。
 */
export interface SettingsHubCardCopy {
  /** 卡片右上角的類型標籤。 */
  typeLabel: string;
  /** 狀態徽章（靜態描述目前的管理範疇，不是即時執行狀態）。 */
  badge: string;
  /** 卡片中段 1–2 句用途說明。 */
  description: string;
  /** 卡片底部左側的關鍵摘要。 */
  statusSummary: string;
  /** 主按鈕動詞。 */
  primaryLabel: string;
}

export const SETTINGS_HUB_CARD_COPY: Readonly<Record<string, SettingsHubCardCopy>> = {
  'analytics-connections': {
    typeLabel: '網站追蹤',
    badge: '4 平台串接',
    description:
      '統一管理各網站的 GA4、Search Console、Google Ads 與 Facebook Ads 連線狀態與帳戶識別碼，確保成效數據正確回傳。',
    statusSummary: 'GA4 · Search Console · Google Ads · Facebook Ads',
    primaryLabel: '管理連接',
  },
  'form-settings': {
    typeLabel: '網站追蹤',
    badge: '表單規則',
    description:
      '設定網站查詢表單的欄位結構、提交通知對象與轉換追蹤配置，影響名單收集與來源歸因記錄。',
    statusSummary: '查詢表單 · 提交通知 · 轉換追蹤',
    primaryLabel: '設定表單',
  },
  'ads-data-sync': {
    typeLabel: '廣告與同步',
    badge: '每日自動同步',
    description:
      '觸發並監控 Google Ads、Facebook Ads、GA4 與 Search Console 數據同步排程，確保報表與看板維持最新狀態。',
    statusSummary: 'Google Ads · Facebook Ads · GA4 · GSC',
    primaryLabel: '設定同步',
  },
  'ads-tags': {
    typeLabel: '廣告與同步',
    badge: '標籤分類',
    description:
      '管理 Google Ads 與 Facebook Ads 廣告活動共用標籤及啟用狀態，方便後續進行跨平台成效篩選與分組統計。',
    statusSummary: '跨平台共用標籤與啟用狀態',
    primaryLabel: '管理標籤',
  },
  'ads-email-alert': {
    typeLabel: '廣告與同步',
    badge: '通知規則',
    description:
      '以品牌維度監控相對上一期的成效波動，當 CPC 或 CPA 異常上升時自動發送預警電郵通知相關人員。',
    statusSummary: 'CPC / CPA 閾值與收件人',
    primaryLabel: '設定預警',
  },
  channels: {
    typeLabel: '帳號與頻道',
    badge: '頻道管理',
    description:
      '管理 Vchannel 基本資訊與對應的外部發佈平台配置，協助區分不同頻道的內容與作業歸屬。',
    statusSummary: 'Vchannel 主檔與發佈平台',
    primaryLabel: '管理頻道',
  },
  accounts: {
    typeLabel: '帳號與頻道',
    badge: '帳號綁定',
    description:
      '管理 Vchannel 對應的外部平台登入帳號（Login），支援多頻道共用並確保權限與帳號來源一致。',
    statusSummary: '多頻道共用平台 Login',
    primaryLabel: '管理帳號',
  },
  'login-methods': {
    typeLabel: '帳號與頻道',
    badge: '安全驗證',
    description:
      '管理影片製作相關帳號的登入驗證方式、備援聯絡資料與雙重驗證（2FA），兼顧操作便利與帳號安全。',
    statusSummary: '帳密 · 2FA · 備援聯絡',
    primaryLabel: '設定登入',
  },
  'work-categories': {
    typeLabel: '業務主檔',
    badge: '關聯規則',
    description:
      '管理工作匯報類別的關聯規則（必填、選填或不關聯），並設定可多選的網站系統、客戶項目或影片頻道。',
    statusSummary: '必填／選填／不關聯規則',
    primaryLabel: '編輯規則',
  },
  'output-types': {
    typeLabel: '業務主檔',
    badge: '成果選項',
    description:
      '管理日報成果類型的名稱、啟用狀態與下拉順序。改名會同步已儲存的匯報，停用後不再出現在新的選擇。',
    statusSummary: '日報成果類型與顯示順序',
    primaryLabel: '編輯類型',
  },
  'doc-types': {
    typeLabel: '業務主檔',
    badge: '分類主檔',
    description:
      '管理項目與報價流程中文件可選用的標準分類選項，讓團隊在歸檔與檢索文件時保持一致。',
    statusSummary: '報價與項目文件分類',
    primaryLabel: '編輯類型',
  },
  'project-types': {
    typeLabel: '業務主檔',
    badge: '編號與分類',
    description:
      '管理專案所屬的類型分類以及對應的 Pitching 編號前綴規則，協助區分不同性質的專案追蹤維度。',
    statusSummary: '類型分類 · Pitching 編號前綴',
    primaryLabel: '編輯類型',
  },
};

/** 同一分類內的顯示順序（跟設計書 §5 的表格一致）。 */
export const SETTINGS_HUB_CARD_ORDER: readonly string[] = [
  'analytics-connections',
  'form-settings',
  'ads-data-sync',
  'ads-tags',
  'ads-email-alert',
  'channels',
  'accounts',
  'login-methods',
  'work-categories',
  'output-types',
  'doc-types',
  'project-types',
];

/** 篩選膠囊用的短標籤（長標籤留給分區標題）。 */
export const SETTINGS_CATEGORY_SHORT_LABELS: Readonly<Record<SettingsCategoryId, string>> = {
  'website-tracking': '網站與追蹤',
  'ads-alerts': '廣告與同步',
  'accounts-auth': '帳號與頻道',
  'master-data': '業務主檔',
};

export function settingsHubCardCopy(id: string): SettingsHubCardCopy | undefined {
  return SETTINGS_HUB_CARD_COPY[id];
}
