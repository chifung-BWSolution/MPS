import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  MessageSquare,
  RefreshCw,
  Settings2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useInAppNotifications } from '@/hooks/useInAppNotifications';
import type { InAppNotification, InAppNotificationTone } from '@/lib/inAppNotifications';
import { quoteRelativeTime } from '@/lib/quoteInbox';
import { cn } from '@/lib/utils';

const KIND_ICONS: Record<InAppNotification['kind'], LucideIcon> = {
  customer_signed: CheckCircle2,
  revision_requested: RefreshCw,
  declined: AlertTriangle,
  link_expired: Clock,
  unread_comment: MessageSquare,
  ready_to_invoice: FileText,
};

const TONE_STYLES: Record<InAppNotificationTone, { icon: string; badge: string }> = {
  success: { icon: 'bg-teal-50 text-teal-700', badge: 'bg-teal-50 text-teal-700' },
  warning: { icon: 'bg-amber-50 text-amber-700', badge: 'bg-amber-50 text-amber-700' },
  danger: { icon: 'bg-rose-50 text-rose-600', badge: 'bg-rose-50 text-rose-600' },
  info: { icon: 'bg-sky-50 text-sky-700', badge: 'bg-sky-50 text-sky-700' },
};

interface NotificationBellProps {
  /** light＝現代版面白底全局導航列；dark＝經典版面深色一級列。 */
  variant: 'light' | 'dark';
  /** 使用者是否有權進入報價簽署台；沒有權限時不抓取亦不顯示這些通知。 */
  pageEnabled?: boolean;
}

/**
 * 右上角鈴鐺：按下直接打開站內通知清單，不再跳去「通知偏好」。
 * 現代與經典版面共用同一份行為、資料與面板，只切換按鈕外觀。
 */
export function NotificationBell({ variant, pageEnabled = true }: NotificationBellProps) {
  const {
    notifications,
    unreadCount,
    readIds,
    loading,
    error,
    enabled,
    preferences,
    markRead,
    markAllRead,
    refresh,
  } = useInAppNotifications(pageEnabled);
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const isLight = variant === 'light';
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="relative shrink-0" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={unreadCount > 0 ? `通知（${unreadCount} 則未讀）` : '通知'}
        aria-label={unreadCount > 0 ? `通知，${unreadCount} 則未讀` : '通知'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        className={cn(
          'relative flex items-center justify-center rounded-md transition-colors',
          isLight
            ? 'h-7 w-7 text-[#5c7488] hover:bg-[#f4f8fb] hover:text-[#0d1a2d]'
            : 'p-1.5 text-white/70 hover:bg-white/10 hover:text-white',
          open && (isLight ? 'bg-[#f4f8fb] text-[#0d1a2d]' : 'bg-white/10 text-white'),
        )}
      >
        <Bell size={isLight ? 15 : 16} />
        {unreadCount > 0 && (
          <span
            className={cn(
              'absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9.5px] font-bold leading-none text-white ring-2',
              isLight ? 'ring-white' : 'ring-[#0d1a2d]',
            )}
          >
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="站內通知"
          className="absolute right-0 top-[36px] z-[120] w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-xl border border-[rgba(13,26,45,0.1)] bg-white text-left text-[#0d1a2d] normal-case tracking-normal shadow-xl"
        >
          <div className="flex items-center gap-2 border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <Bell size={15} />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold leading-tight">通知</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                {!enabled
                  ? '站內通知已關閉'
                  : unreadCount > 0
                    ? `${unreadCount} 則未讀`
                    : notifications.length > 0
                      ? '全部已讀'
                      : '待處理事項會在這裡顯示'}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              {enabled && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-teal-700 transition-colors hover:bg-teal-50"
                >
                  <CheckCheck size={13} />
                  全部標為已讀
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="關閉通知"
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[#f4f8fb] hover:text-[#0d1a2d]"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {!enabled ? (
            <div className="px-5 py-8 text-center">
              <p className="text-[12.5px] font-medium">已關閉站內通知</p>
              <p className="mx-auto mt-1.5 max-w-[270px] text-[11px] leading-5 text-muted-foreground">
                {preferences.inapp_notifications === false
                  ? '你已在通知偏好停用站內通知，因此鈴鐺不再顯示新通知。'
                  : '目前帳戶未能查看站內通知。'}
              </p>
              {isLight && preferences.inapp_notifications === false && (
                <AppLink
                  module="settings"
                  subModule="notification-preferences"
                  onClick={() => setOpen(false)}
                  className="mt-3 inline-flex h-7 items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] px-2.5 text-[11px] font-medium text-[#0d1a2d] no-underline transition-colors hover:bg-[#f4f8fb]"
                >
                  <Settings2 size={12} />
                  到通知偏好重新開啟
                </AppLink>
              )}
            </div>
          ) : loading && notifications.length === 0 ? (
            <div className="flex items-center justify-center gap-2 px-4 py-8 text-[12px] text-muted-foreground" role="status">
              <Loader2 size={14} className="animate-spin" />
              正在載入通知…
            </div>
          ) : error ? (
            <div className="px-5 py-6 text-center">
              <p className="text-[12.5px] font-medium text-rose-600">通知載入失敗</p>
              <p className="mt-1 break-words text-[11px] leading-5 text-muted-foreground">{error}</p>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                className="mt-3 inline-flex h-7 items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.12)] px-2.5 text-[11px] font-medium transition-colors hover:bg-[#f4f8fb]"
              >
                <RefreshCw size={12} className={cn(refreshing && 'animate-spin')} />
                重試
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-[12.5px] font-medium">目前沒有待處理的通知</p>
              <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">
                客戶簽署、要求修改、新留言或簽署連結逾期時，會顯示在這裡。
              </p>
            </div>
          ) : (
            <div className="max-h-[min(430px,calc(100vh-170px))] overflow-y-auto">
              {notifications.map((item) => {
                const Icon = KIND_ICONS[item.kind];
                const tone = TONE_STYLES[item.tone];
                const read = readIds.has(item.id);
                return (
                  <AppLink
                    key={item.id}
                    module="tools-center"
                    subModule="quote-esign"
                    query={`open=${item.quoteKind}:${item.quoteId}`}
                    onClick={() => {
                      markRead([item.id]);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex items-start gap-2.5 border-b border-[rgba(13,26,45,0.06)] px-4 py-3 text-inherit no-underline transition-colors last:border-b-0 hover:bg-[#f7fafc]',
                      read && 'opacity-65',
                    )}
                  >
                    <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', tone.icon)}>
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start gap-2">
                        <span className={cn('flex-1 text-[12.5px] leading-5', read ? 'font-medium' : 'font-semibold')}>
                          {item.title}
                        </span>
                        {!read && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" aria-label="未讀" />}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] text-muted-foreground">
                        <span className={cn('rounded px-1.5 py-0.5 font-semibold leading-none', tone.badge)}>
                          {item.badge}
                        </span>
                        {item.detail && <span className="truncate">{item.detail}</span>}
                        <span className="ml-auto shrink-0">{quoteRelativeTime(item.updatedAt)}</span>
                      </span>
                    </span>
                  </AppLink>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 border-t border-[rgba(13,26,45,0.07)] bg-[#fbfdff] px-4 py-2">
            <span className="text-[10.5px] text-muted-foreground">點擊通知會開啟對應的報價文件</span>
            <div className="ml-auto flex items-center gap-1">
              {enabled && (
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  disabled={refreshing || loading}
                  aria-label="重新整理通知"
                  title="重新整理通知"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-[#f0f5f9] hover:text-[#0d1a2d] disabled:opacity-50"
                >
                  <RefreshCw size={13} className={cn((refreshing || loading) && 'animate-spin')} />
                </button>
              )}
              {isLight && (
                <AppLink
                  module="settings"
                  subModule="notification-preferences"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[10.5px] font-medium text-[#4f6a7e] no-underline transition-colors hover:bg-[#f0f5f9] hover:text-[#0d1a2d]"
                >
                  <Settings2 size={12} />
                  通知偏好
                </AppLink>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
