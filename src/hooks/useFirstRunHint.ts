import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';

const STORAGE_PREFIX = 'mps:first-run-hint:v1';

function readDismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(key: string): void {
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // 無痕模式或瀏覽器停用 storage 時仍可關閉提示，只是下次重新登入會再顯示。
  }
}

/**
 * 一次性功能提示：依目前登入用戶分開記錄，使用者手動關閉後才寫入。
 * 注意：這是同瀏覽器的用戶級記錄；若日後要跨裝置同步，需改存帳號偏好。
 */
export function useFirstRunHint(hintKey: string, enabled: boolean) {
  const { user } = useApp();
  const userId = user?.id || 'anonymous';
  const storageKey = `${STORAGE_PREFIX}:${hintKey}:${userId}`;
  const [dismissed, setDismissed] = useState(() => readDismissed(`${STORAGE_PREFIX}:${hintKey}:${userId}`));

  useEffect(() => {
    setDismissed(readDismissed(storageKey));
  }, [storageKey]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey) return;
      setDismissed(event.newValue === '1');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [storageKey]);

  const dismiss = useCallback(() => {
    writeDismissed(storageKey);
    setDismissed(true);
  }, [storageKey]);

  return {
    visible: enabled && !dismissed,
    dismiss,
    storageKey,
  };
}
