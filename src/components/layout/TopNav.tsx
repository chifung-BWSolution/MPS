import { useApp, mainMenuItems } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { Search, Bell, LogOut } from 'lucide-react';
import { SystemFeedbackButton } from '@/components/settings/SystemFeedbackSettings';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { AppLink } from '@/components/AppLink';
import {
  LayoutDashboard,
  FileText,
  DollarSign,
  FolderKanban,
  Globe,
  Megaphone,
  Video,
  Truck,
  BarChart3,
  Wrench,
  CreditCard,
  Settings,
  BookOpen,
  Users,
  Palette,
  Code,
} from 'lucide-react';

const moduleIcons: Record<string, React.ElementType> = {
  'dashboard': LayoutDashboard,
  'day-report': FileText,
  'quotation': DollarSign,
  'system-dev': Code,
  'project': FolderKanban,
  'website': Globe,
  'articles': BookOpen,
  'marketing': Megaphone,
  'video': Video,
  'graphic-design': Palette,
  'talent': Users,
  'supplier': Truck,
  'report': BarChart3,
  'tools-center': Wrench,
  'finance': CreditCard,
  'settings': Settings,
};

export function TopNav() {
  const { currentModule, currentSubModule } = useApp();
  const { systemUser, userInfo, signOut } = useAuth();
  const [searchFocused, setSearchFocused] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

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

  const currentMenu = mainMenuItems.find((item) => item.id === currentModule);
  const currentSub = currentMenu?.subMenus.find((item) => item.id === currentSubModule);
  const pageLabel = [currentMenu?.label, currentSub?.label].filter(Boolean).join(' / ') || '工作首頁';
  const visibleMenuItems = mainMenuItems.filter(
    (m) => !m.retired && (m.id !== 'settings' || canAccessSettings(systemUser?.role)),
  );

  return (
    <header className="fixed top-[var(--app-banner-h)] left-0 right-0 h-[48px] bg-[#0d1a2d] text-white z-40 flex items-center overflow-hidden">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-5 h-full border-r border-white/10 shrink-0">
        <div className="w-7 h-7 rounded-md bg-teal-600 flex items-center justify-center">
          <span className="text-white font-bold text-xs">M</span>
        </div>
        <span className="font-bold text-[14px] tracking-tight whitespace-nowrap hidden md:inline">
          行銷專案系統
        </span>
      </div>

      {/* Main Navigation */}
      <div className="relative h-[48px] min-w-0 flex-1 self-stretch">
        {edges.left && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-[#0d1a2d] to-transparent" />
        )}
        <nav
          ref={navRef}
          onPointerDown={onNavPointerDown}
          onDragStart={(event) => event.preventDefault()}
          className={cn(
            'h-[48px] w-full touch-pan-x select-none overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 scrollbar-hide',
            canPan && 'cursor-grab [&_a]:cursor-grab',
            dragging && 'cursor-grabbing [&_a]:cursor-grabbing'
          )}
        >
          <div ref={trackRef} className="flex h-[48px] w-max items-stretch">
            {visibleMenuItems.map((menuItem) => {
              const Icon = moduleIcons[menuItem.id] || LayoutDashboard;
              const isActive = currentModule === menuItem.id;

              return (
                <AppLink
                  key={menuItem.id}
                  module={menuItem.id}
                  data-nav-active={isActive ? 'true' : undefined}
                  className={cn(
                    'relative flex h-[48px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[14px] font-medium no-underline transition-colors duration-200',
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

      {/* Right Actions */}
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

        <SystemFeedbackButton pageLabel={pageLabel} tone="dark" />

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
              {(userInfo?.role_tag || systemUser.role) && (
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-teal-600/30 text-teal-300 font-medium hidden lg:inline">
                  {userInfo?.role_tag || systemUser.role}
                </span>
              )}
            </button>
            {userMenuOpen && (
              <div className="absolute top-[40px] right-0 bg-white rounded-md shadow-lg border border-border min-w-[180px] z-[100] py-1">
                <div className="px-3 py-2 border-b border-border">
                  <p className="text-[12px] font-medium text-[#0d1a2d]">{systemUser.display_name}</p>
                  <p className="text-[10px] text-muted-foreground">{systemUser.email}</p>
                  {(userInfo?.role_tag || systemUser.role) && (
                    <span className="inline-block mt-1 text-[9px] px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 font-medium">
                      {userInfo?.role_tag || systemUser.role}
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
    </header>
  );
}
