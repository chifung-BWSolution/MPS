export type NotificationEventKey =
  | 'quotation.expiring'
  | 'receivables.overdue'
  | 'day_report.missing'
  | 'inquiry.new'
  | 'ads_sync.failed'
  | 'project.sla_overdue'
  | 'video.review_stale'
  | 'annual_fee.due';

export interface NotificationEventMeta {
  key: NotificationEventKey;
  label: string;
  group: '到期' | '缺交' | '異常' | '待批' | '查詢';
  description: string;
}

export const NOTIFICATION_EVENTS: readonly NotificationEventMeta[] = [
  {
    key: 'quotation.expiring',
    label: '報價即將到期',
    group: '到期',
    description: '報價在 N 日內到期，通知業務負責人與管理層。',
  },
  {
    key: 'receivables.overdue',
    label: '應收逾期',
    group: '到期',
    description: '應收帳款逾期 N 日，通知財務與項目 PM。',
  },
  {
    key: 'annual_fee.due',
    label: '年費即將到期',
    group: '到期',
    description: '客戶年費在 N 日前到期，通知客戶負責人。',
  },
  {
    key: 'day_report.missing',
    label: '日報缺交',
    group: '缺交',
    description: '工作日截止後仍未提交日報，通知直屬主管。',
  },
  {
    key: 'project.sla_overdue',
    label: '專案 SLA 逾期',
    group: '待批',
    description: '專案階段超過 SLA，通知 PM 與管理層。',
  },
  {
    key: 'video.review_stale',
    label: '影片審核待處理',
    group: '待批',
    description: '影片停留審核超過 N 日，通知製作主管。',
  },
  {
    key: 'ads_sync.failed',
    label: '廣告同步失敗',
    group: '異常',
    description: '同步任務失敗，通知系統開發與管理層。',
  },
  {
    key: 'inquiry.new',
    label: '新查詢表單',
    group: '查詢',
    description: '網站收到新查詢，即時通知市場推廣。',
  },
];

export const NOTIFICATION_EVENT_LABELS: Record<string, string> = Object.fromEntries(
  NOTIFICATION_EVENTS.map((event) => [event.key, event.label]),
);

export function notificationEventMeta(key: string): NotificationEventMeta {
  return NOTIFICATION_EVENTS.find((event) => event.key === key) ?? NOTIFICATION_EVENTS[0];
}

export const NOTIFICATION_ROLE_OPTIONS = [
  { value: 'management', label: '管理層' },
  { value: 'project_manager', label: '項目經理' },
  { value: 'accountant', label: '會計' },
  { value: 'marketing', label: '市場推廣' },
  { value: 'video_editor', label: '影片剪輯' },
  { value: 'designer', label: '設計師' },
  { value: 'copywriter', label: '文案' },
  { value: 'system_dev', label: '系統開發' },
] as const;
