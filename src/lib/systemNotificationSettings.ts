import {
  fccDigestCron,
  hongKongParts,
  normalizeDigestRecipients,
  parseSendMinutes,
  type FccDigestCadence,
} from './fccAsanaDigest.ts';
import { DEFAULT_RECEIVABLES_ALERT_RECIPIENTS } from './receivablesAlert.ts';
import { PROJECT_PROGRESS_DIGEST_BCC, PROJECT_PROGRESS_DIGEST_TO } from './projectProgressDigest.ts';
import { KOL_NEW_APPLY_BCC, KOL_NEW_APPLY_TO } from './kolNewApplyDigest.ts';
import { READDY_CONVERSION_RESULT_TO } from './readdyConversionMail.ts';

export type SystemNotificationScope =
  | 'finance'
  | 'project'
  | 'kol'
  | 'day-report'
  | 'inquiry'
  | 'ads'
  | 'website'
  | 'quote';

export type SystemNotificationRecipientMode = 'list' | 'dynamic' | 'customer';
export type SystemNotificationCadence = FccDigestCadence | 'event';
export type SystemNotificationAudience = 'internal' | 'customer';
export type SystemNotificationRecipientSource = 'fixed' | 'dynamic';

export type SystemNotificationMeta = {
  id: string;
  scope: SystemNotificationScope;
  recipientMode: SystemNotificationRecipientMode;
  audience: SystemNotificationAudience;
  recipientSource: SystemNotificationRecipientSource;
  defaultEnabled: boolean;
  defaultRecipients: readonly string[];
  defaultCc: readonly string[];
  defaultBcc: readonly string[];
  defaultSendTime: string | null;
  defaultCadence: SystemNotificationCadence;
  defaultWeekday: number;
  cronJob: string | null;
  frequencyEditable: boolean;
  recipientHint: string;
};

export type SystemNotificationSetting = {
  id: string;
  enabled: boolean;
  recipients: string[];
  cc: string[];
  bcc: string[];
  sendTime: string | null;
  cadence: SystemNotificationCadence;
  weekday: number;
  lastSentOn: string | null;
};

export type ResolvedNotificationTargets = {
  skip: boolean;
  reason?: string;
  to: string[];
  cc: string[];
  bcc: string[];
};

export const SYSTEM_NOTIFICATION_SCOPE_LABELS: Record<SystemNotificationScope, string> = {
  finance: '財務',
  project: '項目進度',
  kol: 'KOL',
  'day-report': '日報',
  inquiry: '查詢與表格',
  ads: '廣告',
  website: '網站轉換',
  quote: '報價',
};

export const SYSTEM_NOTIFICATION_CADENCE_LABELS: Record<SystemNotificationCadence, string> = {
  daily: '每日',
  weekdays: '工作天',
  weekly: '每週',
  event: '無固定排程',
};

const WEEKDAY_LABEL = ['', '一', '二', '三', '四', '五', '六', '日'];

/** Every system email BCCs this address. */
export const SYSTEM_NOTIFICATION_BCC = ['brandingworks.online@gmail.com'] as const;

export function withRequiredBcc(bcc: readonly string[] = []): string[] {
  return normalizeDigestRecipients([...bcc, ...SYSTEM_NOTIFICATION_BCC]);
}

export const SYSTEM_NOTIFICATION_META: Record<string, SystemNotificationMeta> = {
  'annual-fees-reminder': {
    id: 'annual-fees-reminder',
    scope: 'finance',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: '06:00',
    defaultCadence: 'weekly',
    defaultWeekday: 1,
    cronJob: 'annual-fees-reminder-weekly',
    frequencyEditable: true,
    recipientHint: '正式郵件仍寄給各項目在職主負責 PM。下面可另加固定收件人，他們會另收一封相同內容。',
  },
  'receivables-alert': {
    id: 'receivables-alert',
    scope: 'finance',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: true,
    defaultRecipients: DEFAULT_RECEIVABLES_ALERT_RECIPIENTS,
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: '09:00',
    defaultCadence: 'weekly',
    defaultWeekday: 1,
    cronJob: 'receivables-alert-daily',
    frequencyEditable: true,
    recipientHint: '儲存後以這份名單為準，不再讀環境變數 RECEIVABLES_ALERT_TO。',
  },
  'project-progress-digest': {
    id: 'project-progress-digest',
    scope: 'project',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: true,
    defaultRecipients: PROJECT_PROGRESS_DIGEST_TO,
    defaultCc: [],
    defaultBcc: PROJECT_PROGRESS_DIGEST_BCC,
    defaultSendTime: '08:00',
    defaultCadence: 'weekdays',
    defaultWeekday: 1,
    cronJob: 'project-progress-digest',
    frequencyEditable: true,
    recipientHint: '儲存後以這份 To／Bcc 為準，不再讀環境變數 PROJECT_PROGRESS_DIGEST_TO、PROJECT_PROGRESS_DIGEST_BCC。',
  },
  'kol-new-apply': {
    id: 'kol-new-apply',
    scope: 'kol',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: true,
    defaultRecipients: KOL_NEW_APPLY_TO,
    defaultCc: [],
    defaultBcc: KOL_NEW_APPLY_BCC,
    defaultSendTime: '08:00',
    defaultCadence: 'weekdays',
    defaultWeekday: 1,
    cronJob: 'kol-new-apply-digest',
    frequencyEditable: true,
    recipientHint: '儲存後以這份 To／Bcc 為準，不再讀環境變數 KOL_NEW_APPLY_TO、KOL_NEW_APPLY_BCC。',
  },
  'day-report-question': {
    id: 'day-report-question',
    scope: 'day-report',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給表單所選同事。下面可另加固定收件人。',
  },
  'fcc-asana-digest': {
    id: 'fcc-asana-digest',
    scope: 'inquiry',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: false,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: '18:00',
    defaultCadence: 'daily',
    defaultWeekday: 1,
    cronJob: 'fcc-asana-digest',
    frequencyEditable: true,
    recipientHint: '收件人、幾點寄、每日／星期一至五／每週哪一日，都在這張卡的設定儲存。',
  },
  'asana-inquiry-unmatched': {
    id: 'asana-inquiry-unmatched',
    scope: 'inquiry',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '名單留空時，沿用查詢 Asana 日報的收件人。填了名單就只寄這份。',
  },
  'inquiry-form-submission': {
    id: 'inquiry-form-submission',
    scope: 'inquiry',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給該表格設定的收件人。下面可另加固定收件人。',
  },
  'inquiry-form-autoresponder': {
    id: 'inquiry-form-autoresponder',
    scope: 'inquiry',
    recipientMode: 'customer',
    audience: 'customer',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給表格內的客人電郵。下面加入的地址會放在 Bcc，客人看不到。',
  },
  'ads-email-alert': {
    id: 'ads-email-alert',
    scope: 'ads',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給發送時勾選的同事。下面可另加固定收件人。',
  },
  'readdy-framer-conversion': {
    id: 'readdy-framer-conversion',
    scope: 'website',
    recipientMode: 'list',
    audience: 'internal',
    recipientSource: 'fixed',
    defaultEnabled: true,
    defaultRecipients: [READDY_CONVERSION_RESULT_TO],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '成功與失敗都寄到這份名單。',
  },
  'quote-customer-signed': {
    id: 'quote-customer-signed',
    scope: 'quote',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給報價 PM 與建立連結的同事。下面可另加固定收件人。',
  },
  'quote-declined': {
    id: 'quote-declined',
    scope: 'quote',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給報價 PM 與建立連結的同事。下面可另加固定收件人。',
  },
  'quote-comment': {
    id: 'quote-comment',
    scope: 'quote',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給報價 PM 與建立連結的同事。下面可另加固定收件人。',
  },
  'quote-share-expiring': {
    id: 'quote-share-expiring',
    scope: 'quote',
    recipientMode: 'dynamic',
    audience: 'internal',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: '09:00',
    defaultCadence: 'daily',
    defaultWeekday: 1,
    cronJob: 'quote-share-expiring',
    frequencyEditable: true,
    recipientHint: '正式郵件仍寄給報價 PM 與建立連結的同事。下面可另加固定收件人。',
  },
  'quote-completed': {
    id: 'quote-completed',
    scope: 'quote',
    recipientMode: 'customer',
    audience: 'customer',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給分享連結上的客戶電郵。下面加入的地址會放在 Bcc，客戶看不到。',
  },
  'quote-voided': {
    id: 'quote-voided',
    scope: 'quote',
    recipientMode: 'customer',
    audience: 'customer',
    recipientSource: 'dynamic',
    defaultEnabled: true,
    defaultRecipients: [],
    defaultCc: [],
    defaultBcc: SYSTEM_NOTIFICATION_BCC,
    defaultSendTime: null,
    defaultCadence: 'event',
    defaultWeekday: 1,
    cronJob: null,
    frequencyEditable: false,
    recipientHint: '正式郵件仍寄給分享連結上的客戶電郵。下面加入的地址會放在 Bcc，客戶看不到。',
  },
};

export const SYSTEM_NOTIFICATION_IDS = Object.keys(SYSTEM_NOTIFICATION_META);

export function notificationMeta(id: string): SystemNotificationMeta {
  const meta = SYSTEM_NOTIFICATION_META[id];
  if (!meta) throw new Error(`未知的電郵通知：${id}`);
  return meta;
}

export function defaultNotificationSetting(id: string): SystemNotificationSetting {
  const meta = notificationMeta(id);
  return {
    id,
    enabled: meta.defaultEnabled,
    recipients: [...meta.defaultRecipients],
    cc: [...meta.defaultCc],
    bcc: withRequiredBcc(meta.defaultBcc),
    sendTime: meta.defaultSendTime,
    cadence: meta.defaultCadence,
    weekday: meta.defaultWeekday,
    lastSentOn: null,
  };
}

export function cadenceOf(value: string | null | undefined, fallback: SystemNotificationCadence): SystemNotificationCadence {
  if (value === 'daily' || value === 'weekdays' || value === 'weekly' || value === 'event') return value;
  return fallback;
}

export function settingFromRow(id: string, row: Record<string, unknown> | null | undefined): SystemNotificationSetting {
  const fallback = defaultNotificationSetting(id);
  if (!row) return fallback;
  return {
    id,
    enabled: row.enabled !== false,
    recipients: normalizeDigestRecipients(Array.isArray(row.recipients) ? row.recipients.map(String) : fallback.recipients),
    cc: normalizeDigestRecipients(Array.isArray(row.cc) ? row.cc.map(String) : fallback.cc),
    bcc: withRequiredBcc(Array.isArray(row.bcc) ? row.bcc.map(String) : fallback.bcc),
    sendTime: row.send_time ? String(row.send_time).slice(0, 5) : fallback.sendTime,
    cadence: cadenceOf(typeof row.cadence === 'string' ? row.cadence : null, fallback.cadence),
    weekday: Number(row.weekday || fallback.weekday) || fallback.weekday,
    lastSentOn: row.last_sent_on ? String(row.last_sent_on).slice(0, 10) : null,
  };
}

export function describeNotificationSchedule(setting: SystemNotificationSetting): string {
  if (setting.cadence === 'event' || !setting.sendTime) {
    return setting.enabled ? '無固定排程。事件發生時寄出。' : '未啟用，事件發生時也不會寄出。';
  }
  const time = setting.sendTime.slice(0, 5);
  const when = setting.cadence === 'weekdays'
    ? `星期一至五 ${time}`
    : setting.cadence === 'weekly'
      ? `每週${WEEKDAY_LABEL[setting.weekday] || '一'} ${time}`
      : `每日 ${time}`;
  const state = setting.enabled ? '已啟用' : '未啟用，到時不會寄出';
  return `${when}（香港時間）。${state}。Cron：${notificationCron(setting)}。`;
}

export function notificationCron(setting: Pick<SystemNotificationSetting, 'sendTime' | 'cadence' | 'weekday'>): string {
  if (setting.cadence === 'event' || !setting.sendTime) return '';
  return fccDigestCron({
    sendTime: setting.sendTime,
    cadence: setting.cadence,
    weekday: setting.weekday,
  });
}

export function notificationIsDue(setting: SystemNotificationSetting, now = new Date()): boolean {
  if (!setting.enabled) return false;
  if (setting.cadence === 'event' || !setting.sendTime) return setting.enabled;
  const clock = parseSendMinutes(setting.sendTime);
  if (clock == null) return false;
  const parts = hongKongParts(now);
  if (setting.lastSentOn === parts.date) return false;
  if (parts.minutes < clock) return false;
  if (setting.cadence === 'weekdays' && parts.isoWeekday > 5) return false;
  if (setting.cadence === 'weekly' && parts.isoWeekday !== setting.weekday) return false;
  return true;
}

function uniqueEmails(values: readonly string[]): string[] {
  return normalizeDigestRecipients(values);
}

export function resolveNotificationTargets(
  setting: SystemNotificationSetting,
  dynamicTo: readonly string[] = [],
  fallbackList: readonly string[] = [],
): ResolvedNotificationTargets {
  const meta = notificationMeta(setting.id);
  const cc = uniqueEmails(setting.cc);
  const bcc = withRequiredBcc(setting.bcc);
  if (!setting.enabled) return { skip: true, reason: 'disabled', to: [], cc: [], bcc: [] };

  if (meta.recipientMode === 'list') {
    const saved = uniqueEmails(setting.recipients);
    const to = saved.length > 0 ? saved : uniqueEmails(fallbackList);
    if (to.length === 0) return { skip: true, reason: 'no-recipients', to: [], cc, bcc };
    return { skip: false, to, cc, bcc };
  }

  const dynamic = uniqueEmails(dynamicTo);
  if (meta.recipientMode === 'customer') {
    if (dynamic.length === 0) return { skip: true, reason: 'no-recipients', to: [], cc, bcc };
    return { skip: false, to: dynamic, cc, bcc: withRequiredBcc([...bcc, ...setting.recipients]) };
  }

  const to = uniqueEmails([...dynamic, ...setting.recipients]);
  if (to.length === 0) return { skip: true, reason: 'no-recipients', to: [], cc, bcc };
  return { skip: false, to, cc, bcc };
}

export type NotificationFilterState = {
  query: string;
  kind: 'all' | 'scheduled' | 'manual';
  scope: 'all' | SystemNotificationScope;
  audience: 'all' | SystemNotificationAudience;
  recipientSource: 'all' | SystemNotificationRecipientSource;
  cadence: 'all' | SystemNotificationCadence;
};

export const EMPTY_NOTIFICATION_FILTERS: NotificationFilterState = {
  query: '',
  kind: 'all',
  scope: 'all',
  audience: 'all',
  recipientSource: 'all',
  cadence: 'all',
};

export function notificationMatchesFilters(
  doc: { id: string; name: string; kind: 'scheduled' | 'manual'; subject: string; purpose: string; trigger: string; to: { addresses: readonly string[]; summary: string } },
  setting: SystemNotificationSetting,
  filters: NotificationFilterState,
): boolean {
  const meta = notificationMeta(doc.id);
  if (filters.kind !== 'all' && doc.kind !== filters.kind) return false;
  if (filters.scope !== 'all' && meta.scope !== filters.scope) return false;
  if (filters.audience !== 'all' && meta.audience !== filters.audience) return false;
  if (filters.recipientSource !== 'all' && meta.recipientSource !== filters.recipientSource) return false;
  if (filters.cadence !== 'all' && setting.cadence !== filters.cadence) return false;
  const query = filters.query.trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    doc.name,
    doc.subject,
    doc.purpose,
    doc.trigger,
    doc.to.summary,
    ...doc.to.addresses,
    ...setting.recipients,
    ...setting.cc,
    ...setting.bcc,
    SYSTEM_NOTIFICATION_SCOPE_LABELS[meta.scope],
  ].join('\n').toLowerCase();
  return haystack.includes(query);
}
