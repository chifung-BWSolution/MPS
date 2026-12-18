import type { DevRule } from './types';

const SEC = 'Ai 保安 coding system — 系統保安 security language';
const SEC_URL = 'https://app.asana.com/1/6649488167653/task/1216646277321756';
const DEV = 'BWT Ai System App developer + vibe coding language';
const DEV_URL = 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341';

export const securityRules: DevRule[] = [
  {
    id: 'security-built-in',
    type: 'security',
    scope: 'security',
    title: '保安在開發時一起做',
    body: '保安不是上線後才補。每週用 AI 做一次保安建議，專門看入侵和資料外洩。由 AI 寫出來的應用如果沒有登入和權限，網址洩出就等於資料洩出。',
    sourceName: SEC,
    sourceUrl: SEC_URL,
  },
  {
    id: 'security-rls',
    type: 'security',
    scope: 'backend',
    title: 'Supabase 資料表預設拒絕',
    body: '打開 Row Level Security。它像每條查詢都帶上的條件：啟用後預設不能讀寫，要有明確政策才放行。',
    sourceName: SEC,
    sourceUrl: SEC_URL,
  },
  {
    id: 'security-no-keys-in-frontend',
    type: 'security',
    scope: 'frontend',
    title: '金鑰和登入密碼不可以出現在前端程式',
    body: 'API 金鑰和登入密碼永遠不要放在前端程式，也不要顯示在畫面上。內部系統拒絕搜尋器收錄。',
    sourceName: SEC,
    sourceUrl: SEC_URL,
  },
  {
    id: 'security-login',
    type: 'security',
    scope: 'security',
    title: '用公司電郵的雙重登入',
    body: '使用 Google 登入，並做雙重認證，其中一步要用公司電郵收驗證碼。資料變多之後，兩步驗證要變成強制。密碼本身不夠。',
    sourceName: DEV,
    sourceUrl: DEV_URL,
  },
  {
    id: 'security-session-ip',
    type: 'security',
    scope: 'security',
    title: '換 IP 要重登，工作階段十四日結束',
    body: '發現從不同 IP 登入，就登出再登入。工作階段每 14 日結束一次。每星期用電郵匯出異常 IP 和登入次數。現職同事每個月做一次保安檢查。',
    sourceName: DEV,
    sourceUrl: DEV_URL,
  },
  {
    id: 'security-rotate-keys',
    type: 'security',
    scope: 'accounts',
    title: '金鑰定期換，離職立刻換',
    body: 'API 金鑰大約每兩週或每月更換。同事離職時立刻更換。更換期間可以把機器可用時間縮到很短。離職的人不可以用抄走的舊登入再進來。',
    sourceName: SEC,
    sourceUrl: SEC_URL,
  },
  {
    id: 'security-api-dashboard',
    type: 'security',
    scope: 'api',
    title: '金鑰集中在 API 管理頁',
    body: '系統要有 API 管理頁看金鑰，以及登入 IP 預警。不要把金鑰散落在各人的筆記或前端設定檔。',
    sourceName: DEV,
    sourceUrl: DEV_URL,
  },
  {
    id: 'security-network-cable',
    type: 'security',
    scope: 'tools',
    title: '新佈線按需要的速度選線',
    body: 'Cat5 和 Cat6 大約到 1 Gbps，Cat6 的頻率較高。需要 10 Gbps 時用 Cat6a 或 Cat7。報網絡工程時寫明線材等級，不要只寫「網線」。',
    sourceName: 'BWT Training ppt CORE - Network Cable language',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1201363497038493/task/1201363717575993',
  },
  {
    id: 'security-smart-office',
    type: 'security',
    scope: 'tools',
    title: '智能辦公室用一個自動化平台接裝置',
    body: '房間佔用、溫度、NAS、路由器和裝置是否在線，收到同一個自動化平台再看，不要每種裝置各做一個登入。控制類功能要能設定場景，監控類要能看出異常。',
    sourceName: 'BWT Training ppt CORE - Smart Office language',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1201363497038493/task/1201363717576001',
  },
];
