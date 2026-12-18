import type { DevRule } from './types';

export const trainingRules: DevRule[] = [
  {
    id: 'training-language-not-news',
    type: 'training',
    scope: 'training',
    title: 'Language 只寫運作方式',
    body: '培訓筆記裡的 Language 不放會過期的動態消息，只說明事情怎樣運作。一份簡報最好只講一個工具，工具過時才容易找回來改。',
    sourceName: '[LMS2] Training class master file + ppt code',
    sourceUrl: 'https://app.asana.com/1/6649488167653/task/1210483138679686',
  },
  {
    id: 'training-write-the-rule',
    type: 'training',
    scope: 'process',
    title: '平日用的規則要寫下來',
    body: '經常使用的規則和給 AI 的說法，寫進開發規則，不要只留在對話裡。這本指南就是給同事和 AI 讀的那一份。',
    sourceName: 'System rule language 開發時的規則文件',
    sourceUrl: 'https://app.asana.com/1/6649488167653/task/1209957491131428',
  },
  {
    id: 'training-monday-note',
    type: 'training',
    scope: 'training',
    title: '學習筆記要教得了別人',
    body: '星期一的學習筆記不是工作匯報。每星期至少五個點、不少於 200 字，寫你學到的做法、工具或可以教同事的事。用 AI 產生的內容，只留下和這份工作有關的，不要把無關的段落貼上來。',
    sourceName: 'CFA + CFB 星期一學習筆記',
    sourceUrl: 'https://app.asana.com/1/6649488167653/project/1210972046738109/task/1213694026132024',
  },
  {
    id: 'training-editable-link',
    type: 'training',
    scope: 'tools',
    title: '培訓檔要用會再更新的連結',
    body: '標準和培訓筆記放在 Google 文件、簡報或同等可編輯的連結。不要只上傳一份 PDF，否則下次修正沒有地方改。工具筆記要寫這個工具實際做什麼，不只是列出名字。',
    sourceName: 'BWT Website design language + ppt',
    sourceUrl: 'https://app.asana.com/1/6649488167653/task/1210853014630821',
  },
  {
    id: 'training-security-habit',
    type: 'training',
    scope: 'security',
    title: '新同事要先知道登入和金鑰的底線',
    body: 'IT 培訓要把保安放進內容：怎樣避免未授權的人進入、離職後舊登入不能再用、金鑰不出現在畫面上。這是開發訓練的一部分，不是只給管理層的附件。',
    sourceName: 'Ai 保安 coding system — 系統保安 security language',
    sourceUrl: 'https://app.asana.com/1/6649488167653/task/1216646277321756',
  },
];
