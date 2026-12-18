import { useApp, mainMenuItems } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { pagePermissionRoleLabel } from '@/lib/pagePermissionRoles';
import { canAccessSettings } from '@/lib/permissions';
import { LAYOUT_THEME_LABELS, LAYOUT_THEME_SWITCH_ENABLED } from '@/lib/layoutTheme';
import { Search, Bell, LogOut, Palette, ArrowLeftRight, ShieldCheck, UserCircle, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { AppLink } from '@/components/AppLink';
import {
  LayoutDashboard,
  FileText,
  DollarSign,
  Globe,
  Megaphone,
  Video,
  Wrench,
  CreditCard,
  Settings,
  Users,
  Code,
} from 'lucide-react';

const moduleIcons: Record<string, React.ElementType> = {
  'dashboard': LayoutDashboard,
  'day-report': FileText,
  'quotation': DollarSign,
  'system-dev': Code,
  'website': Globe,
  'marketing': Megaphone,
  'video': Video,
  'talent': Users,
  'tools-center': Wrench,
  'finance': CreditCard,
  'settings': Settings,
};

export function TopNav({ modulesOnly = false }: { modulesOnly?: boolean }) {
  const { currentModule, currentSubModule, layoutTheme, setLayoutTheme, themeIntroVisible, dismissThemeIntro, canAccessPage } = useApp();
  const { systemUser, signOut } = useAuth();
  const [searchFocused, setSearchFocused] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);

  // 右上角齒輪：點外面或按 Esc 收起。
  useEffect(() => {
    if (!settingsMenuOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!settingsMenuRef.current?.contains(event.target as Node)) setSettingsMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsMenuOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setUserMenuOpen(false);
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) return;
      const max = el.scrollWidth - el.clientWidth;
      const next = Math.min(max, Math.max(0, el.scrollLeft + delta));
      if (next === el.scrollLeft) return;
      el.scrollLeft = next;
      event.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[data-nav-active="true"]');
    if (!active) return;
    const navRect = el.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.left < navRect.left) {
      el.scrollLeft -= navRect.left - itemRect.left;
    } else if (itemRect.right > navRect.right) {
      el.scrollLeft += itemRect.right - navRect.right;
    }
  }, [currentModule]);

  useEffect(() => {
    const el = navRef.current;
    const track = trackRef.current;
    if (!el || !track) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      setEdges({
        left: el.scrollLeft > 1,
        right: max - el.scrollLeft > 1,
      });
    };
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(track);
    return () => {
      el.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  const canPan = edges.left || edges.right;

  const onNavPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.pointerType === 'touch') return;
    const el = navRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    dragCleanupRef.current?.();
    const startX = event.clientX;
    const startScroll = el.scrollLeft;
    const pointerId = event.pointerId;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) {
        moved = true;
        setDragging(true);
      }
      el.scrollLeft = startScroll - dx;
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      setDragging(false);
      if (!moved) return;
      const blockClick = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      window.addEventListener('click', blockClick, { capture: true });
      window.setTimeout(() => window.removeEventListener('click', blockClick, { capture: true }), 0);
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const visibleMenuItems = mainMenuItems.filter(
    (m) =>
      !m.retired &&
      // 現代版面把工具中心升到全局導航列，一級菜單不再重複一個入口。
      !(modulesOnly && m.id === 'tools-center') &&
      (m.id !== 'settings' || canAccessSettings(systemUser?.role)) &&
      canAccessPage(m.id),
  );

  return (
    <header className="fixed top-[calc(var(--app-banner-h)+var(--app-globalnav-h))] left-0 right-0 h-[44px] bg-[#0d1a2d] text-white z-40 flex items-center">
      {/* Logo：統一回全站大首頁的入口（側欄的「返回」只回當前模組首頁） */}
      {!modulesOnly && (
      <AppLink
        module="dashboard"
        aria-label="返回工作首頁"
        title="返回工作首頁"
        className="flex items-center gap-2.5 px-5 h-full border-r border-white/10 shrink-0 no-underline text-inherit transition-colors hover:bg-white/5"
      >
        <div className="w-7 h-7 rounded-md bg-teal-600 flex items-center justify-center">
          <span className="text-white font-bold text-xs">M</span>
        </div>
        <span className="font-bold text-[14px] tracking-tight whitespace-nowrap hidden md:inline">
          營銷專案系統
        </span>
      </AppLink>
      )}

      {/* Main Navigation */}
      <div className="relative h-[44px] min-w-0 flex-1 self-stretch">
        {edges.left && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-[#0d1a2d] to-transparent" />
        )}
        <nav
          ref={navRef}
          onPointerDown={onNavPointerDown}
          onDragStart={(event) => event.preventDefault()}
          className={cn(
            'h-[44px] w-full touch-pan-x select-none overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 scrollbar-hide',
            canPan && 'cursor-grab [&_a]:cursor-grab',
            dragging && 'cursor-grabbing [&_a]:cursor-grabbing'
          )}
        >
          <div ref={trackRef} className="flex h-[44px] w-max items-stretch">
            {visibleMenuItems.map((menuItem) => {
              const Icon = moduleIcons[menuItem.id] || LayoutDashboard;
              // 設置總覽與 11 項模組設定都收歸「系統設定」，因此 #settings/* 一律高亮它。
              const isActive = currentModule === menuItem.id;

              return (
                <AppLink
                  key={menuItem.id}
                  module={menuItem.id}
                  data-nav-active={isActive ? 'true' : undefined}
                  className={cn(
                    'relative flex h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[14px] font-medium no-underline transition-colors duration-200',
                    isActive
                      ? 'text-white'
                      : 'text-white/55 hover:text-white/90'
                  )}
                >
                  <Icon size={16} className="shrink-0" />
                  <span>{menuItem.label}</span>
                  {isActive && (
                    <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-t-full bg-teal-500" />
                  )}
                </AppLink>
              );
            })}
          </div>
        </nav>
        {edges.right && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-[#0d1a2d] to-transparent" />
        )}
      </div>

      {/* Right Actions：現代版面已移到全局導航列，這裡只留一級菜單。 */}
      {!modulesOnly && (
      <div className="flex items-center gap-2 px-4 h-full border-l border-white/10 shrink-0">
        <div
          className={cn(
            'flex items-center gap-2 rounded-md border px-2.5 py-1 transition-all duration-200',
            searchFocused
              ? 'border-teal-500 bg-white/10 w-[180px]'
              : 'border-white/20 bg-white/5 w-[120px]'
          )}
        >
          <Search size={13} className="text-white/50 shrink-0" />
          <input
            type="text"
            placeholder="⌘K 搜尋"
            className="bg-transparent border-none outline-none text-[12px] w-full placeholder:text-white/40 text-white"
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
          />
        </div>

        {/* 版面主題切換：獨立按鈕，不屬於「全域設定」選單。 */}
        {LAYOUT_THEME_SWITCH_ENABLED && (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setLayoutTheme(layoutTheme === 'modern' ? 'classic' : 'modern')}
              title={`版面主題：${LAYOUT_THEME_LABELS[layoutTheme]}（點擊切換）`}
              aria-label={`版面主題：${LAYOUT_THEME_LABELS[layoutTheme]}，點擊切換`}
              aria-expanded={themeIntroVisible}
              className={cn(
                'flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors duration-200',
                layoutTheme === 'modern'
                  ? 'border-teal-500/60 bg-teal-500/15 text-teal-200 hover:bg-teal-500/25'
                  : 'border-white/20 bg-white/5 text-white/75 hover:bg-white/10 hover:text-white',
              )}
            >
              <Palette size={13} className="shrink-0" />
              <span className="hidden sm:inline">{LAYOUT_THEME_LABELS[layoutTheme]}</span>
              <ArrowLeftRight size={10} className="shrink-0 opacity-70" />
            </button>

            {/* 第一次進入的浮窗：指出主題切換按鈕的位置 */}
            {themeIntroVisible && (
              <div
                role="dialog"
                aria-label="版面主題提示"
                className="absolute right-0 top-[36px] z-[120] w-[320px] rounded-lg border border-border bg-white p-3.5 text-left normal-case tracking-normal shadow-xl"
              >
                <span className="absolute -top-[5px] right-4 h-2 w-2 rotate-45 border-l border-t border-border bg-white" />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-[#0d1a2d]">
                      {layoutTheme === 'modern' ? '已套用現代版面' : '試用現代版面'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      目前使用「{LAYOUT_THEME_LABELS[layoutTheme]}」版面。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={dismissThemeIntro}
                    aria-label="關閉版面主題提示"
                    className="-mr-1 -mt-1 shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-[#0d1a2d]"
                  >
                    <X size={13} />
                  </button>
                </div>

                <p className="mt-2 text-[12px] leading-relaxed text-[#0d1a2d]/70">
                  現代版面使用新的頁頭與卡片版面，並把各模組的設定統一收在頂部「系統設定」；經典版面保留原本各模組側欄的設置項與 5 類設置目錄，兩者可隨時切換。
                </p>

                <div className="mt-2 flex items-start gap-1.5 rounded-md bg-teal-50 px-2.5 py-2 text-[11px] leading-relaxed text-teal-800">
                  <Palette size={13} className="mt-px shrink-0" />
                  <span>
                    主題切換按鈕就在右上角搜尋框右邊，也就是目前顯示「
                    {LAYOUT_THEME_LABELS[layoutTheme]}」的這個按鈕。
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={dismissThemeIntro}
                    className="inline-flex h-7 items-center rounded-md border border-[rgba(13,26,45,0.12)] px-2.5 text-[11px] font-medium text-[#0d1a2d]/70 transition-colors hover:bg-muted"
                  >
                    保留{LAYOUT_THEME_LABELS[layoutTheme]}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutTheme(layoutTheme === 'modern' ? 'classic' : 'modern')}
                    className="inline-flex h-7 items-center rounded-md bg-teal-600 px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-teal-700"
                  >
                    切換到{LAYOUT_THEME_LABELS[layoutTheme === 'modern' ? 'classic' : 'modern']}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 全域設定（右上角齒輪）：個人設定；主題切換不放在這裡。 */}
        <div className="relative shrink-0" ref={settingsMenuRef}>
          <button
            type="button"
            onClick={() => setSettingsMenuOpen((open) => !open)}
            title="全域設定"
            aria-label="全域設定"
            aria-haspopup="menu"
            aria-expanded={settingsMenuOpen}
            className={cn(
              'p-1.5 rounded-md transition-colors duration-200',
              settingsMenuOpen
                ? 'bg-white/15 text-white'
                : 'text-white/70 hover:text-white hover:bg-white/10',
            )}
          >
            <Settings size={16} />
          </button>

          {settingsMenuOpen && (
            <div
              role="menu"
              aria-label="全域設定"
              className="absolute right-0 top-[36px] z-[110] w-[252px] overflow-hidden rounded-lg border border-border bg-white text-left normal-case tracking-normal shadow-xl"
            >
              <div className="border-b border-border/60 px-3 py-2">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                  全域設定
                </p>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {systemUser?.display_name ?? '個人帳戶'}
                </p>
              </div>
              <AppLink
                module="settings"
                subModule="profile"
                role="menuitem"
                onClick={() => setSettingsMenuOpen(false)}
                className="flex items-start gap-2.5 px-3 py-2.5 text-inherit no-underline transition-colors hover:bg-[#f5f8fc]"
              >
                <UserCircle size={16} className="mt-0.5 shrink-0 text-teal-600" />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-[#0d1a2d]">個人設定</span>
                  <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                    姓名、電郵、職位與系統角色
                  </span>
                </span>
              </AppLink>

              {layoutTheme === 'modern' ? (
                <>
                  <AppLink
                    module="settings"
                    subModule="notification-preferences"
                    role="menuitem"
                    onClick={() => setSettingsMenuOpen(false)}
                    className="flex items-start gap-2.5 border-t border-border/60 px-3 py-2.5 text-inherit no-underline transition-colors hover:bg-[#f5f8fc]"
                  >
                    <Bell size={16} className="mt-0.5 shrink-0 text-teal-600" />
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-medium text-[#0d1a2d]">通知偏好</span>
                      <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                        Email、站內通知、每日摘要
                      </span>
                    </span>
                  </AppLink>
                  <AppLink
                    module="settings"
                    subModule="login-security"
                    role="menuitem"
                    onClick={() => setSettingsMenuOpen(false)}
                    className="flex items-start gap-2.5 border-t border-border/60 px-3 py-2.5 text-inherit no-underline transition-colors hover:bg-[#f5f8fc]"
                  >
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-teal-600" />
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-medium text-[#0d1a2d]">登入與安全</span>
                      <span className="mt-0.5 block text-[10.5px] text-muted-foreground">
                        我的登入紀錄、2FA、登出所有裝置
                      </span>
                    </span>
                  </AppLink>
                </>
              ) : null}
            </div>
          )}
        </div>

        <button className="relative p-1.5 rounded-md hover:bg-white/10 transition-colors duration-200">
          <Bell size={16} className="text-white/70" />
          <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-teal-500 rounded-full" />
        </button>

        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={signingOut}
          title={signingOut ? '登出中…' : '登出'}
          aria-label={signingOut ? '登出中' : '登出'}
          className="p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10 transition-colors duration-200 disabled:opacity-50"
        >
          <LogOut size={16} />
        </button>

        {/* User Avatar & Menu */}
        {systemUser && (
          <div className="relative">
            <button
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-white/10 transition-colors duration-200"
            >
              {systemUser.profile_pic_url ? (
                <img
                  src={systemUser.profile_pic_url}
                  alt={systemUser.display_name}
                  className="w-6 h-6 rounded-full object-cover"
                />
              ) : (
                <div className="w-6 h-6 rounded-full bg-teal-600 flex items-center justify-center text-[10px] font-bold text-white">
                  {systemUser.display_name.charAt(0)}
                </div>
              )}
              <span className="text-[11px] text-white/80 max-w-[80px] truncate hidden lg:inline">
                {systemUser.display_name}
              </span>
              {systemUser.role && (
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-teal-600/30 text-teal-300 font-medium hidden lg:inline">
                  {pagePermissionRoleLabel(systemUser.role)}
                </span>
              )}
            </button>
            {userMenuOpen && (
              <div className="absolute top-[40px] right-0 bg-white rounded-md shadow-lg border border-border min-w-[180px] z-[100] py-1">
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-[12px] font-medium text-[#0d1a2d]">{systemUser.display_name}</p>
                  <p className="text-[10px] text-muted-foreground">{systemUser.email}</p>
                  {systemUser.role && (
                    <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 font-medium">
                      {pagePermissionRoleLabel(systemUser.role)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="w-full text-left px-3 py-2 text-[12px] text-rose-600 hover:bg-rose-50 transition-colors flex items-center gap-2 disabled:opacity-50"
                >
                  <LogOut size={12} />
                  {signingOut ? '登出中…' : '登出'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </header>
  );
}
