/**
 * 定時任務的顯示名稱與分類。cron.job 只回傳 jobname；這裡把 MPS 已知的
 * 排程轉成可讀名稱，未知的名稱則自動 humanize。
 */
export type ScheduledTaskCategory = 'ads' | 'analytics' | 'content' | 'finance' | 'people' | 'system';

export interface ScheduledTaskMeta {
  label: string;
  description: string;
  category: ScheduledTaskCategory;
}

export const SCHEDULED_TASK_CATEGORY_LABELS: Record<ScheduledTaskCategory, string> = {
  ads: '廣告同步',
  analytics: '網站分析',
  content: '內容營運',
  finance: '財務提醒',
  people: '人事同步',
  system: '系統維運',
};

const KNOWN_TASKS: Record<string, ScheduledTaskMeta> = {
  'sync-google-ads': {
    label: 'Google Ads 每日增量',
    description: '同步最近 7 日花費、點擊與轉換到廣告報表，並寫入按小時的 Google Ads 費用。',
    category: 'ads',
  },
  'sync-facebook-ads': {
    label: 'Facebook Ads 每日增量',
    description: '同步 Meta 廣告帳戶花費、轉換與 campaign 明細。',
    category: 'ads',
  },
  'google-ads-daily': {
    label: 'Google Ads 每日增量',
    description: '同步最近 7 日花費、點擊與轉換到廣告報表，並寫入按小時的 Google Ads 費用。',
    category: 'ads',
  },
  'facebook-ads-daily': {
    label: 'Facebook Ads 每日增量',
    description: '同步 Meta 廣告帳戶花費、轉換與 campaign 明細。',
    category: 'ads',
  },
  'ga4-incremental-daily': {
    label: 'GA4 每日增量',
    description: '同步 Users、Sessions、Pageviews 與渠道。',
    category: 'analytics',
  },
  'gsc-incremental-daily': {
    label: 'Search Console 每日增量',
    description: '同步曝光、點擊、平均排名與 query 明細。',
    category: 'analytics',
  },
  'sync-otc2-staff': {
    label: 'OTC2 員工同步',
    description: '把 OTC2 staff_sync 同步到 MPS 員工目錄。',
    category: 'people',
  },
  'sync-bubble-staff': {
    label: 'Bubble 員工同步',
    description: '同步 Bubble 員工資料到 MPS。',
    category: 'people',
  },
  'asana-pitching-daily': {
    label: 'Asana Pitching 同步',
    description: '同步 Pitching 任務、附件與完成狀態。',
    category: 'ads',
  },
  'hosting-usage-daily': {
    label: '託管用量每日同步',
    description: '每天 05:15（香港時間）同步 Vercel 帳單、Supabase Compute 估算與 Resend 方案估算到用量倉。',
    category: 'analytics',
  },
  'receivables-alert-daily': {
    label: '應收預警電郵',
    description: '每週寄出應收逾期摘要給財務與 PM。',
    category: 'finance',
  },
  'project-progress-digest': {
    label: '項目進度電郵',
    description: '每個工作天早上寄出前一日評為 1–3 分的項目。',
    category: 'people',
  },
  'kol-new-apply-digest': {
    label: 'KOL 新申請',
    description: '每個工作天早上寄出新建立的 KOL 申請，並按來源分開列出。',
    category: 'people',
  },
  'annual-fees-reminder-weekly': {
    label: '年費提醒',
    description: '每週寄出年費即將到期提醒。',
    category: 'finance',
  },
  'recurring-expenses-daily': {
    label: '自動續訂支出',
    description: '建立當日到期的 recurring expense 記錄。',
    category: 'finance',
  },
  'otc-leave-day-report-daily': {
    label: '請假與日報同步',
    description: '把 OTC 已批假期帶入工作匯報的應填工時。',
    category: 'people',
  },
  'fcc-asana-mail': {
    label: 'FCC Asana 郵件同步',
    description: '把 Asana 任務郵件同步到 MPS。',
    category: 'ads',
  },
  'fcc-asana-digest': {
    label: 'FCC Asana 摘要',
    description: '寄出 FCC Asana 待處理摘要。',
    category: 'ads',
  },
  'bw-asana-mail': {
    label: 'BW Asana 郵件同步',
    description: '把 BW Asana 任務郵件同步到 MPS。',
    category: 'ads',
  },
  'wp-asana-runs': {
    label: 'WP Asana 同步',
    description: '同步 WP Asana 任務與執行紀錄。',
    category: 'ads',
  },
  'content-worker-tick': {
    label: '內容 worker tick',
    description: '處理內容佇列與待發布文章。',
    category: 'content',
  },
  'content-planner-daily': {
    label: '內容排程規劃',
    description: '產生未來 30 天的內容 slots。',
    category: 'content',
  },
  'content-digest-tick': {
    label: '內容日報',
    description: '按各站 digest_time 寄出內容日報。',
    category: 'content',
  },
  'content-health-daily': {
    label: '內容站點健康檢查',
    description: '檢查站點健康與內鏈頁面刷新。',
    category: 'content',
  },
  'content-social-tick': {
    label: '社媒自動化 tick',
    description: '處理社媒自動化排程與發布。',
    category: 'content',
  },
  'content-social-asset-ttl': {
    label: '社媒素材清理',
    description: '清理過期的社媒素材。',
    category: 'content',
  },
  'content-social-select-window': {
    label: '社媒挑選視窗',
    description: '更新社媒自動化的可挑選文章範圍。',
    category: 'content',
  },
  'content-sources-hourly': {
    label: '內容來源抓取',
    description: '每小時抓取內容來源 RSS。',
    category: 'content',
  },
  'hotspot-radar-daily': {
    label: '熱點雷達每日',
    description: '抓取熱點與產生每日候選。',
    category: 'content',
  },
  'hotspot-radar-daytime': {
    label: '熱點雷達日間',
    description: '日間熱點掃描。',
    category: 'content',
  },
  'hotspot-radar-gate': {
    label: '熱點雷達 Gate',
    description: '按時段檢查熱點雷達是否可執行。',
    category: 'content',
  },
  'seo-radar-daily': {
    label: 'SEO 雷達每日',
    description: '抓取 SEO 關鍵字與排名。',
    category: 'analytics',
  },
  'readdy-conversion-tick': {
    label: 'Readdy 轉換 worker',
    description: '續跑 Readdy → Framer 轉換佇列。',
    category: 'content',
  },
  'dev-skill-sync-weekly': {
    label: 'GitHub Skill 每週更新',
    description: '逢星期一 06:00（香港時間）檢查已匯入的 GitHub skills，有改動才重新翻譯。',
    category: 'system',
  },
  'dev-skill-sync-tick': {
    label: 'GitHub Skill 更新續跑',
    description: '每 5 分鐘續跑尚未完成的 GitHub skill 更新佇列。',
    category: 'system',
  },
  'cron-history-purge-daily': {
    label: '定時任務紀錄清理',
    description: '每天刪除超過 7 日的排程執行紀錄，讓定時任務中心能穩定讀取最近狀態。',
    category: 'system',
  },
};

function humanize(jobname: string): string {
  return jobname
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function scheduledTaskMeta(jobname: string): ScheduledTaskMeta {
  const known = KNOWN_TASKS[jobname];
  if (known) return known;
  return {
    label: humanize(jobname),
    description: '由 pg_cron 建立的排程；可在執行紀錄查看最近狀態。',
    category: 'system',
  };
}
