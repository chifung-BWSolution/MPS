/**
 * 「設置」目錄：把原本散落在各模組二級菜單的「設置／設定」頁集中起來。
 *
 * - 路由一律住 `#settings/<id>`；舊網址（例如 `#video/channels`）由
 *   `AppContext.resolveRoute` 依 `legacyRoutes` 自動轉址。
 * - 頂部「系統設定」側欄、設置總覽卡片牆、SettingsModule 的頁面渲染
 *   都以這份清單為唯一來源；左下角不再另設「設置」快捷入口。
 */
export const SETTINGS_HOME_ID = 'home';

export type SettingsCategoryId =
  | 'website-tracking'
  | 'ads-alerts'
  | 'accounts-auth'
  | 'master-data';

export interface SettingsCategory {
  id: SettingsCategoryId;
  label: string;
  description: string;
  /** 分類標題左側的小圓點顏色。 */
  dotClass: string;
}

/**
 * 設置總覽的分類：不再按一級模組切分，而是按「同一維運流程中會一起
 * 配置、檢查或排錯」重組（設計書 §3）。
 */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  {
    id: 'website-tracking',
    label: '網站分析與追蹤串接',
    description:
      '表單轉換、來源歸因與 GA4、Search Console、廣告追蹤 ID 一起設定，一次完成網站上線與追蹤檢查。',
    dotClass: 'bg-blue-500',
  },
  {
    id: 'ads-alerts',
    label: '廣告數據同步、標籤與預警',
    description:
      '廣告成效數據管線的完整閉環：標籤分類歸因、排程同步抓數、異常預警通知。',
    dotClass: 'bg-rose-500',
  },
  {
    id: 'accounts-auth',
    label: '帳號、頻道與登入驗證',
    description:
      '集中管理身分識別、頻道歸屬與驗證安全；新增成員或排查帳號權限時毋須跨區查找。',
    dotClass: 'bg-violet-500',
  },
  {
    id: 'master-data',
    label: '業務主檔與分類規則',
    description:
      '系統底層的分類標準與表單必填規則；變動頻率較低，獨立成區避免干擾日常平台串接與數據維運。',
    dotClass: 'bg-amber-500',
  },
] as const;

export interface SettingsCatalogItem {
  /** `#settings/<id>` 的子模組 id，沿用原本的二級菜單 id。 */
  id: string;
  label: string;
  description: string;
  categoryId: SettingsCategoryId;
  /** 沿用原本模組的二級分組名稱（`SubMenuItem.section`）。 */
  section: string;
  /** 頁面自己渲染 h1 標題，SettingsModule 不再重複輸出。 */
  ownsHeader?: boolean;
  /** 與系統設定同一套權限：管理層或以上。 */
  adminOnly?: boolean;
  /** 舊網址（`module/subModule`），一律轉向 `#settings/<id>`。 */
  legacyRoutes?: readonly string[];
}

export const SETTINGS_CATALOG: readonly SettingsCatalogItem[] = [
  {
    id: 'work-categories',
    label: '工作類型',
    description:
      '管理匯報工作類別的關聯規則 — 必填、選填或不關聯，並可多選網站或系統、客戶項目、影片頻道、Asana 項目。',
    categoryId: 'master-data',
    section: '設置',
    legacyRoutes: ['day-report/work-categories'],
  },
  {
    id: 'output-types',
    label: '成果類型',
    description: '管理日報成果類型選項，以及它們在匯報表單中的順序。',
    categoryId: 'master-data',
    section: '設置',
    legacyRoutes: ['day-report/output-types'],
  },
  {
    id: 'doc-types',
    label: '文件類型',
    description: '管理項目文件可選用的類型。',
    categoryId: 'master-data',
    section: '設置',
    legacyRoutes: ['quotation/doc-types', 'system-dev/doc-types'],
  },
  {
    id: 'project-types',
    label: '項目類型',
    description: '管理項目可選用的類型，以及 Pitching 編號前綴。',
    categoryId: 'master-data',
    section: '設置',
    legacyRoutes: ['quotation/project-types', 'system-dev/project-types'],
  },
  {
    id: 'channels',
    label: '頻道設定',
    description: '管理 Vchannel 基本資訊及相應平台資訊。',
    categoryId: 'accounts-auth',
    section: '設定',
    ownsHeader: true,
    legacyRoutes: ['video/channels'],
  },
  {
    id: 'accounts',
    label: '平台帳號',
    description: '管理 Vchannel 對應的平台帳號（Login），支援多頻道共用。',
    categoryId: 'accounts-auth',
    section: '設定',
    ownsHeader: true,
    legacyRoutes: ['video/accounts'],
  },
  {
    id: 'login-methods',
    label: '登入方式',
    description: '管理影片製作相關帳號的登入方式、聯絡資料與雙重驗證。',
    categoryId: 'accounts-auth',
    section: '設定',
    ownsHeader: true,
    legacyRoutes: ['video/login-methods'],
  },
  {
    id: 'ads-data-sync',
    label: '廣告數據同步',
    description:
      '觸發並監控 Google Ads、Facebook Ads、GA4 與 Search Console 同步。日常增量由每日 cron 處理。',
    categoryId: 'ads-alerts',
    section: '設定',
    ownsHeader: true,
    legacyRoutes: [
      'marketing/ads-data-sync',
      'marketing/google-ads-sync',
      'marketing/facebook-ads-sync',
    ],
  },
  {
    id: 'ads-tags',
    label: '廣告標籤',
    description: '管理 Google Ads / Facebook Ads Campaign 共用標籤，並以啟用狀態控制是否可套用。',
    categoryId: 'ads-alerts',
    section: '設定',
    legacyRoutes: ['marketing/ads-tags'],
  },
  {
    id: 'ads-email-alert',
    label: '電郵預警通知',
    description: '以品牌檢視相對上一期的成效變化，並把 CPC/CPA 上升預警電郵寄給同事。',
    categoryId: 'ads-alerts',
    section: '設定',
    ownsHeader: true,
    legacyRoutes: ['marketing/ads-email-alert'],
  },
  {
    id: 'form-settings',
    label: '表格設定',
    description: '設定網站查詢表單的欄位、通知與顯示方式。',
    categoryId: 'website-tracking',
    section: '連接設定',
    ownsHeader: true,
    legacyRoutes: ['website/form-settings'],
  },
  {
    id: 'analytics-connections',
    label: '分析工具連接',
    description: '連接 GA4、Search Console、Google Ads 與 Facebook Ads 帳戶。',
    categoryId: 'website-tracking',
    section: '連接設定',
    ownsHeader: true,
    legacyRoutes: ['website/analytics-connections'],
  },
] as const;

export const SETTINGS_CATALOG_IDS: readonly string[] = SETTINGS_CATALOG.map((item) => item.id);

/** 設置情境（總覽或任一模組設定頁）用的側欄項目。 */
export const SETTINGS_NAV_ITEMS: readonly { id: string; label: string }[] = [
  { id: SETTINGS_HOME_ID, label: '設置總覽' },
  ...SETTINGS_CATALOG.map(({ id, label }) => ({ id, label })),
];

const SETTINGS_CATALOG_BY_ID = new Map(SETTINGS_CATALOG.map((item) => [item.id, item]));

export function settingsCatalogItemById(id: string | undefined): SettingsCatalogItem | undefined {
  if (!id) return undefined;
  return SETTINGS_CATALOG_BY_ID.get(id);
}

export function isModuleSettingsId(id: string | undefined): boolean {
  return Boolean(settingsCatalogItemById(id));
}

/** 是否為「設置」情境：總覽或任一集中過來的模組設定頁。 */
export function isSettingsContextSubModule(id: string | undefined): boolean {
  return id === SETTINGS_HOME_ID || isModuleSettingsId(id);
}

/** 舊網址 → `#settings/<id>`。 */
export const LEGACY_MODULE_SETTINGS_ROUTES: Readonly<Record<string, string>> = Object.fromEntries(
  SETTINGS_CATALOG.flatMap((item) => (item.legacyRoutes ?? []).map((route) => [route, item.id])),
);

/**
 * 經典主題：`#settings/<id>` 要退回哪一個原模組頁。
 * 取每項的第一個舊網址（例如 工作類型 → day-report/work-categories）。
 */
export const CLASSIC_MODULE_SETTINGS_ROUTES: Readonly<
  Record<string, { module: string; subModule: string }>
> = Object.fromEntries(
  SETTINGS_CATALOG.flatMap((item) => {
    const legacyRoute = item.legacyRoutes?.[0];
    if (!legacyRoute) return [];
    const [module, subModule] = legacyRoute.split('/');
    return [[item.id, { module, subModule }]];
  }),
);

export function settingsCategoryById(id: SettingsCategoryId): SettingsCategory {
  return SETTINGS_CATEGORIES.find((category) => category.id === id) ?? SETTINGS_CATEGORIES[0];
}
