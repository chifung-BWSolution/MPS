import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useQuoteInbox } from '@/hooks/useQuoteInbox';
import { useUserPreferences } from '@/hooks/useUserPreferences';
import type { UserPreferences } from '@/hooks/useUserPreferences';
import {
  buildInAppNotifications,
  countUnreadNotifications,
  type InAppNotification,
} from '@/lib/inAppNotifications';

const STORAGE_PREFIX = 'mps.in-app-notifications.read.v1:';
const MAX_STORED_IDS = 250;

function storageKey(userId: string | null): string {
  return `${STORAGE_PREFIX}${userId ?? 'anonymous'}`;
}

function readStoredIds(userId: string | null): Set<string> {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function writeStoredIds(userId: string | null, ids: ReadonlySet<string>): void {
  try {
    const list = Array.from(ids).slice(-MAX_STORED_IDS);
    window.localStorage.setItem(storageKey(userId), JSON.stringify(list));
  } catch {
    /* 私密模式或儲存空間不足： read state仍留在本次分頁記憶體。 */
  }
}

export interface InAppNotificationsState {
  notifications: InAppNotification[];
  unreadCount: number;
  readIds: ReadonlySet<string>;
  preferences: UserPreferences;
  loading: boolean;
  error: string | null;
  /** 使用者在通知偏好關閉「站內通知」時為 false。 */
  enabled: boolean;
  markRead: (ids: string[]) => void;
  markAllRead: () => void;
  refresh: () => Promise<void>;
}

/**
 * 鈴鐺的站內通知資料。
 *
 * 使用者的「站內通知」偏好關閉時不抓取、不顯示紅點；
 * 已讀狀態依登入者分開儲存在瀏覽器，通知本身仍由即時待辦資料推導。
 */
export function useInAppNotifications(pageEnabled: boolean = true): InAppNotificationsState {
  const { systemUser, user } = useAuth();
  const storageUserId = systemUser?.id ?? user?.id ?? null;
  const { preferences, loading: preferencesLoading } = useUserPreferences();
  const enabled = pageEnabled && preferences.inapp_notifications !== false;
  const inbox = useQuoteInbox({ enabled });
  const notifications = useMemo(
    () => (enabled ? buildInAppNotifications(inbox.rows) : []),
    [enabled, inbox.rows],
  );
  const [readIds, setReadIds] = useState<Set<string>>(() => readStoredIds(storageUserId));

  useEffect(() => {
    setReadIds(readStoredIds(storageUserId));
  }, [storageUserId]);

  const markRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      setReadIds((previous) => {
        let changed = false;
        const next = new Set(previous);
        for (const id of ids) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        if (!changed) return previous;
        writeStoredIds(storageUserId, next);
        return next;
      });
    },
    [storageUserId],
  );

  const markAllRead = useCallback(() => {
    markRead(notifications.map((item) => item.id));
  }, [markRead, notifications]);

  return {
    notifications,
    unreadCount: countUnreadNotifications(notifications, readIds),
    readIds,
    preferences,
    loading: preferencesLoading || (enabled && inbox.loading),
    error: enabled ? inbox.error : null,
    enabled,
    markRead,
    markAllRead,
    refresh: inbox.reload,
  };
}
