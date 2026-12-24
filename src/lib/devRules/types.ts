/** 志豐開發規則：開發類型（第一層）與範圍（第二層）。 */

export interface DevRuleType {
  id: string;
  label: string;
  summary: string;
}

export interface DevRuleScope {
  id: string;
  label: string;
}

export interface DevRule {
  id: string;
  type: string;
  scope: string;
  title: string;
  body: string;
  sourceName: string;
  sourceUrl: string;
  /** 給 AI 跟著做的步驟。種子檔可由 howTo.ts 補上。 */
  howTo?: string;
}

export const DEV_RULE_TYPES: readonly DevRuleType[] = [
  {
    id: 'system',
    label: '系統開發',
    summary: '從網站地圖、假資料到介面、資料與技術選型。登入後的系統照這一套做。',
  },
  {
    id: 'website',
    label: '網站',
    summary: '任何對外網站都適用的版面、圖片、字體與速度習慣。',
  },
  {
    id: 'shopify',
    label: 'Shopify',
    summary: 'Ella 主題、GemPages、選單、頁尾與主題升級的做法。',
  },
  {
    id: 'client-project',
    label: '客戶項目',
    summary: '客戶系統怎樣開工、報價、驗收和移交。不是客戶名單。',
  },
  {
    id: 'ads-seo',
    label: '廣告與 SEO',
    summary: 'Google Ads、追蹤碼、內容結構與排名習慣。',
  },
  {
    id: 'tools',
    label: '工具與電腦',
    summary: '開發與辦公室要用的工具，以及電腦保養。密碼不寫在這裡。',
  },
  {
    id: 'security',
    label: '保安與網絡',
    summary: '登入、金鑰、權限、內網與辦公室網絡的底線。',
  },
  {
    id: 'training',
    label: '培訓',
    summary: 'IT 筆記怎樣寫，才可以留給下一位同事和 AI。',
  },
];

export const DEV_RULE_SCOPES: readonly DevRuleScope[] = [
  { id: 'process', label: '流程' },
  { id: 'layout', label: '版面與導航' },
  { id: 'frontend', label: '前端' },
  { id: 'backend', label: '後端與資料' },
  { id: 'api', label: 'API 與 MCP' },
  { id: 'tools', label: '工具' },
  { id: 'seo', label: '追蹤與 SEO' },
  { id: 'security', label: '保安' },
  { id: 'accounts', label: '帳號與連接' },
  { id: 'training', label: '培訓' },
];
