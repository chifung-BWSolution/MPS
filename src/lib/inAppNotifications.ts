/**
 * 站內通知 · 純資料規則
 *
 * 鈴鐺只顯示「與使用者有關、仍待處理」的事項，不是設定入口。
 * 目前站內沒有獨立通知資料表，因此由報價簽署台同一個資料來源推導：
 * 客戶已簽待補章、要求修改／拒絕、連結逾期、未讀留言、待轉發票。
 * 規則沿用 quoteInbox 的 status／share／invoiceNo 語義，不在這裡另寫一套狀態判斷。
 */

import { quoteInboxGroup, type QuoteInboxRow, type InboxGroupId } from './quoteInbox.ts';

export type InAppNotificationKind =
  | 'customer_signed'
  | 'revision_requested'
  | 'declined'
  | 'link_expired'
  | 'unread_comment'
  | 'ready_to_invoice';

export type InAppNotificationTone = 'success' | 'warning' | 'danger' | 'info';

export interface InAppNotification {
  /** 包含狀態特徵：同一份文件進入下一個狀態時會成為新的未讀通知。 */
  id: string;
  kind: InAppNotificationKind;
  tone: InAppNotificationTone;
  badge: string;
  title: string;
  detail: string;
  updatedAt: string;
  quoteKind: QuoteInboxRow['kind'];
  quoteId: string;
}

function docLabel(row: QuoteInboxRow): string {
  return row.title.trim() || row.customerName.trim() || row.quoteNo.trim() || '未命名文件';
}

function detailOf(row: QuoteInboxRow): string {
  return [row.customerName.trim(), row.quoteNo.trim()].filter(Boolean).join(' · ');
}

interface NotificationTemplate {
  kind: InAppNotificationKind;
  tone: InAppNotificationTone;
  badge: string;
  title: (label: string) => string;
}

const GROUP_TEMPLATES: Partial<Record<InboxGroupId, NotificationTemplate>> = {
  stamp: {
    kind: 'customer_signed',
    tone: 'success',
    badge: '待補章',
    title: (label) => `客戶已簽署「${label}」，待公司補章`,
  },
  revision: {
    kind: 'revision_requested',
    tone: 'warning',
    badge: '待修改',
    title: (label) => `客戶要求修改「${label}」`,
  },
  overdue: {
    kind: 'link_expired',
    tone: 'danger',
    badge: '已逾期',
    title: (label) => `「${label}」的簽署連結已逾期`,
  },
  to_invoice: {
    kind: 'ready_to_invoice',
    tone: 'info',
    badge: '待發票',
    title: (label) => `「${label}」雙方已簽署，待轉發票`,
  },
};

export interface BuildNotificationsOptions {
  now?: number;
}

/**
 * 由報價簽署台資料列推導站內通知，依更新時間由新到舊。
 * 待客戶簽、草稿待發送屬日常流程狀態，不放入鈴鐺，避免通知被未簽文件淹沒。
 */
export function buildInAppNotifications(
  rows: QuoteInboxRow[],
  options: BuildNotificationsOptions = {},
): InAppNotification[] {
  const now = options.now ?? Date.now();
  const notifications: InAppNotification[] = [];

  for (const row of rows) {
    if (!row.id) continue;
    const label = docLabel(row);
    const detail = detailOf(row);
    const base = {
      updatedAt: row.updatedAt,
      quoteKind: row.kind,
      quoteId: row.id,
    };

    if (row.unreadComments > 0) {
      notifications.push({
        ...base,
        id: `quote:${row.kind}:${row.id}:comment:${row.unreadComments}`,
        kind: 'unread_comment',
        tone: 'info',
        badge: '新留言',
        title: `客戶在「${label}」留下 ${row.unreadComments} 則未讀留言`,
        detail,
      });
    }

    const group = quoteInboxGroup(row, now);
    if (!group) continue;
    const template =
      group === 'revision' && row.status === 'declined'
        ? {
            kind: 'declined' as const,
            tone: 'danger' as const,
            badge: '已拒絕',
            title: (text: string) => `客戶已拒絕「${text}」`,
          }
        : GROUP_TEMPLATES[group];
    if (!template) continue;
    notifications.push({
      ...base,
      id: `quote:${row.kind}:${row.id}:${group}`,
      kind: template.kind,
      tone: template.tone,
      badge: template.badge,
      title: template.title(label),
      detail,
    });
  }

  return notifications.sort((a, b) => {
    const at = new Date(a.updatedAt).getTime() || 0;
    const bt = new Date(b.updatedAt).getTime() || 0;
    if (bt !== at) return bt - at;
    return a.id.localeCompare(b.id);
  });
}

/** 未讀數量：只計入目前仍然有效的通知，已處理完的通知自然消失。 */
export function countUnreadNotifications(
  notifications: InAppNotification[],
  readIds: ReadonlySet<string>,
): number {
  let count = 0;
  for (const item of notifications) {
    if (!readIds.has(item.id)) count += 1;
  }
  return count;
}
