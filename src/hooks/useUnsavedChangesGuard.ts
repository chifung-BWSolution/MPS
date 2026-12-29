import { useCallback, useEffect, useRef, useState } from 'react';

type PendingLeave = { run: () => void; releaseSentinel?: boolean };

/**
 * 未儲存變更的離開守衛。
 * - 站內連結點擊：先攔截，確認後才導航。
 * - 瀏覽器上一頁：以同網址的 sentinel history entry 吸收第一次返回，確認後再真正返回。
 * - 重新整理／關閉分頁：交給 beforeunload 的原生提示。
 */
export function useUnsavedChangesGuard(when: boolean) {
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const whenRef = useRef(when);
  whenRef.current = when;
  const pendingRef = useRef<PendingLeave | null>(null);
  const bypassRef = useRef(false);
  const sentinelRef = useRef(false);
  const sentinelUrlRef = useRef('');

  const requestLeave = useCallback((action: () => void) => {
    if (!whenRef.current) {
      action();
      return;
    }
    pendingRef.current = { run: action, releaseSentinel: true };
    setLeavePromptOpen(true);
  }, []);

  const stayOnPage = useCallback(() => {
    pendingRef.current = null;
    setLeavePromptOpen(false);
    if (whenRef.current && !sentinelRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __mpsUnsavedGuard: true },
          '',
          window.location.href,
        );
        sentinelRef.current = true;
        sentinelUrlRef.current = window.location.href;
      } catch {
        // history API 不可用時仍保留 beforeunload 與站內攔截。
      }
    }
  }, []);

  const confirmLeave = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    setLeavePromptOpen(false);
    bypassRef.current = true;
    if (pending.releaseSentinel && sentinelRef.current) {
      sentinelRef.current = false;
      try {
        window.history.back();
      } catch {
        // 無法回到原本的 history entry 時仍繼續執行離開動作。
      }
    }
    pending.run();
  }, []);

  useEffect(() => {
    if (!when) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (bypassRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [when]);

  useEffect(() => {
    if (!when) {
      if (sentinelRef.current) {
        sentinelRef.current = false;
        try {
          window.history.back();
        } catch {
          // 忽略：URL 狀態清理失敗不影響已儲存的資料。
        }
      }
      return;
    }

    if (!sentinelRef.current) {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __mpsUnsavedGuard: true },
          '',
          window.location.href,
        );
        sentinelRef.current = true;
        sentinelUrlRef.current = window.location.href;
      } catch {
        // 沒有 sentinel 時仍可攔截連結與關閉分頁。
      }
    }

    const handlePopState = () => {
      if (bypassRef.current || !whenRef.current || !sentinelRef.current) return;
      sentinelRef.current = false;
      pendingRef.current = { run: () => window.history.back() };
      setLeavePromptOpen(true);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [when]);

  useEffect(() => {
    if (!when) return;
    const handleClick = (event: MouseEvent) => {
      if (bypassRef.current || event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      let url: URL;
      try {
        url = new URL(anchor.getAttribute('href') || '', window.location.href);
      } catch {
        return;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
      if (url.href === window.location.href) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      pendingRef.current = {
        run: () => {
          sentinelRef.current = false;
          window.location.replace(url.href);
        },
      };
      setLeavePromptOpen(true);
    };
    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, [when]);

  useEffect(() => () => {
    // 新報價第一次儲存後會以新 id 重掛元件；網址未變時收回殘留的 sentinel。
    if (sentinelRef.current && !bypassRef.current && sentinelUrlRef.current === window.location.href) {
      sentinelRef.current = false;
      try {
        window.history.back();
      } catch {
        // 忽略清理失敗。
      }
    }
  }, []);

  return { leavePromptOpen, requestLeave, confirmLeave, stayOnPage };
}
