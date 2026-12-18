import type { DevRule } from './types';

const PRICE = 'BWT system app pricing + service level logic';
const PRICE_URL = 'https://app.asana.com/1/6649488167653/task/1210900060954617';
const BUILD = 'BWT Ai System App developer + vibe coding language';
const BUILD_URL = 'https://app.asana.com/1/6649488167653/project/1200495913894532/task/1213865488789341';

export const clientProjectRules: DevRule[] = [
  {
    id: 'client-discover',
    type: 'client-project',
    scope: 'process',
    title: '先收表格和電郵，再畫流程',
    body: '客戶系統先收集他們內部常用的表格和電郵，弄清資料怎樣從一個人交到下一個人。畫成流程並得到確認，才開始開發。同時寫下為什麼要做、每個用家的功能、現有資料，以及要輸出的報告。',
    sourceName: BUILD,
    sourceUrl: BUILD_URL,
  },
  {
    id: 'client-quote-shape',
    type: 'client-project',
    scope: 'process',
    title: '報價用階梯，並寫明開發期限',
    body: '網站和系統報價盡量設成可以持續的階梯價格，而不是做完就沒有收入。開發時間定為兩個月，之後再加一個月驗收；三個月後不再無限修改。沒有期限的開發只會一直改。額外新功能按每小時人工另計。',
    sourceName: PRICE,
    sourceUrl: PRICE_URL,
  },
  {
    id: 'client-framework-items',
    type: 'client-project',
    scope: 'process',
    title: '系統框架報價要列明包含什麼',
    body: '框架要分開寫：設計框架、登入頁、儀表板流程、使用者權限、自訂網域的 DNS 連接。資料輸入、編輯、表格報告、圖表、電郵通知、Excel 匯出、託管和登入人數分開計。現有資料遷移、第三方 API 和 AI 摘要屬於進階，按需求另報。',
    sourceName: PRICE,
    sourceUrl: PRICE_URL,
  },
  {
    id: 'client-handover',
    type: 'client-project',
    scope: 'process',
    title: '簽收要有完成紙，發票要寫下次收款日',
    body: '簽收完成後做一份簽收完成的文件。發票自動生成，寫明這次收什麼、下次收款日期。示範用的 sample data 在正式使用前由 Super Admin 一次清掉。',
    sourceName: PRICE,
    sourceUrl: PRICE_URL,
  },
  {
    id: 'client-sample-separate',
    type: 'client-project',
    scope: 'backend',
    title: '示範資料和正式資料要分得開',
    body: '給客戶看的 sample data 要有紀錄。正式啟用時可以一次移除，不能和日後的真實單據混在一起。',
    sourceName: BUILD,
    sourceUrl: BUILD_URL,
  },
];
