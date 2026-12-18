import type { DevRule } from './types';

const PC = 'CF IT PC Skills + News Trend 科技潮流 網絡保安';
const PC_URL = 'https://app.asana.com/1/6649488167653/project/1200241774368186';
const PAID = 'OB Business 已付款辦公室軟件 Paid App';
const PAID_URL = 'https://app.asana.com/1/6649488167653/project/1201655111760456';

export const toolsRules: DevRule[] = [
  {
    id: 'tools-cursor',
    type: 'tools',
    scope: 'tools',
    title: '用 Cursor 做 vibe coding',
    body: '程式編輯和由 AI 一起寫的工作用 Cursor。用量和訂閱狀態以已付款工具的 Asana 任務為準。大檔先拆小再繼續，避免一次吃掉大量 token。',
    sourceName: '[已訂閱 AI Coding] Cursor AI Vibe Coding',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1201655111760456/task/1211645378256187',
  },
  {
    id: 'tools-paid-inventory',
    type: 'tools',
    scope: 'accounts',
    title: '付費工具的登入只放在已付款清單',
    body: 'Cursor、Framer、主題市集、SEO 工具和其他已付款軟件，名稱和用途可以寫進指南。登入、訂閱到期和付款方式只放在已付款辦公室軟件的 Asana 任務。本頁不抄那些資料。',
    sourceName: PAID,
    sourceUrl: PAID_URL,
  },
  {
    id: 'tools-ftp',
    type: 'tools',
    scope: 'tools',
    title: '上傳檔案用 FileZilla',
    body: '需要 FTP 上檔時用 FileZilla。主機登入以該網站的 Asana 任務為準，不要寫進主題程式或這本指南。',
    sourceName: 'OB FTP File upload - filezilla',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1152936219066784/task/1199699538118761',
  },
  {
    id: 'tools-notepad',
    type: 'tools',
    scope: 'tools',
    title: '純文字用 Notepad++',
    body: '改純文字、對程式片段和避免文書軟件改掉編碼時，用 Notepad++，不要用會自動改格式的編輯器。',
    sourceName: '[All PC] Notepad++ Team',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1156410115745643',
  },
  {
    id: 'tools-ocr',
    type: 'tools',
    scope: 'tools',
    title: '紙上的字先掃描再改，不要重打',
    body: '白紙上的中文或英文先用 OCR 轉成文字，再修改。不要整段重新打一次。',
    sourceName: '中文 英文 online OCR',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1160467483830196',
  },
  {
    id: 'tools-bitly',
    type: 'tools',
    scope: 'seo',
    title: '要計算點擊的連結用短網址',
    body: '放進 WhatsApp 或需要知道有沒有人點的連結，用 Bitly 這類短網址，才能看到點擊。',
    sourceName: 'Bitly shorten link',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1108747024226664',
  },
  {
    id: 'tools-pc-upkeep',
    type: 'tools',
    scope: 'tools',
    title: '電腦每星期做一次清理',
    body: '開發用的電腦要保持開得動。每星期做一次磁碟整理，並用清理工具和驅動更新保持速度。這是保養，不是裝一堆來路不明的加速器。',
    sourceName: PC,
    sourceUrl: PC_URL,
  },
  {
    id: 'tools-phishing',
    type: 'tools',
    scope: 'security',
    title: '可疑電郵不要點連結',
    body: '看起來像釣魚或詐騙的電郵，不要按裡面的連結，直接刪除。登入公司工具只用自己書籤或已知的網址。',
    sourceName: '[Fake Spam Email] 小心網路釣魚',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1200241774368186/task/1199557871509097',
  },
  {
    id: 'tools-excel-ppt',
    type: 'tools',
    scope: 'training',
    title: '報表和簡報用公司既有的技巧筆記',
    body: 'Excel 報表和 PowerPoint 版面有現成的技巧任務。做內部匯報時沿用那些筆記，讓版面一致，不要每次換一套看起來不屬於公司的模板。',
    sourceName: PC,
    sourceUrl: PC_URL,
  },
];
