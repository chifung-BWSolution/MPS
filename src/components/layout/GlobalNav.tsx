import { useEffect, useRef, useState } from 'react';
import { AppLink } from '@/components/AppLink';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { LAYOUT_THEME_LABELS, LAYOUT_THEME_SWITCH_ENABLED } from '@/lib/layoutTheme';
import { cn } from '@/lib/utils';
import {
  Bell,
  ChevronDown,
  LogOut,
  Palette,
  Search,
  UserCircle,
  Wrench,
} from 'lucide-react';

/**
 * 現代版面的全局導航列（56px，白底）。
 *
 * 只放跨模組的東西：品牌、搜尋、工具中心入口、通知、版面主題、帳戶。
 * 一級菜單仍由 TopNav 負責，因此這一條不承載任何模組狀態。
 */
export function GlobalNav({
  toolsOpen,
  onToggleTools,
}: {
  toolsOpen: boolean;
  onToggleTools: () => void;
}) {
  const { currentModule, layoutTheme, setLayoutTheme, themeIntroVisible, dismissThemeIntro } = useApp();
  const { systemUser, userInfo, signOut } = useAuth();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) setUserMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [userMenuOpen]);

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

  const atTools = currentModule === 'tools-center';

  return (
    <header className="fixed top-[var(--app-banner-h)] left-0 right-0 z-40 flex h-[56px] items-center gap-3 border-b border-[rgba(13,26,45,0.08)] bg-white px-4 text-[#0b1b2b]">
      <AppLink
        module="dashboard"
        aria-label="返回工作首頁"
        title="返回工作首頁"
        className="flex shrink-0 items-center gap-2.5 rounded-md px-1.5 py-1 no-underline text-inherit transition-colors hover:bg-[#f4f8fb]"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-[#12b3a3] to-teal-600 text-[13px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
          M
        </span>
        <span className="hidden whitespace-nowrap text-[14.5px] font-bold tracking-tight md:inline">
          營銷專案系統
        </span>
      </AppLink>

      <button
        type="button"
        onClick={onToggleTools}
        aria-label="搜尋工具"
        className="ml-1 flex h-[34px] w-[316px] max-w-[38vw] shrink-0 items-center gap-2 rounded-lg border border-[rgba(13,26,45,0.1)] bg-[#f7fafc] px-2.5 text-[13px] text-[#7c93a6] transition-colors hover:border-teal-500 hover:bg-white"
      >
        <Search size={14} className="shrink-0" />
        <span className="truncate">搜尋項目、報價、工具</span>
        <span className="ml-auto shrink-0 rounded border border-[rgba(13,26,45,0.12)] bg-white px-1.5 py-0.5 text-[10px] font-medium leading-none">
          ⌘K
        </span>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleTools}
          aria-expanded={toolsOpen}
          aria-haspopup="dialog"
          className={cn(
            'flex h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors',
            toolsOpen || atTools
              ? 'border-[#c9e9e4] bg-[#e7f6f4] text-teal-700'
              : 'border-transparent text-[#0d1a2d]/78 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
          )}
        >
          <Wrench size={15} className="shrink-0" />
          <span>工具中心</span>
          <ChevronDown
            size={11}
            className={cn('shrink-0 opacity-70 transition-transform', toolsOpen && 'rotate-180')}
          />
        </button>

        <span className="mx-1 h-5 w-px bg-[rgba(13,26,45,0.1)]" />

        <AppLink
          module="settings"
          subModule="notification-preferences"
          title="通知偏好"
          aria-label="通知偏好"
          className="relative flex h-8 w-8 items-center justify-center rounded-md text-[#5c7488] no-underline transition-colors hover:bg-[#f4f8fb] hover:text-[#0d1a2d]"
        >
          <Bell size={16} />
          <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-rose-500 ring-2 ring-white" />
        </AppLink>

        {LAYOUT_THEME_SWITCH_ENABLED && (
          <button
            type="button"
            onClick={() => {
              dismissThemeIntro();
              setLayoutTheme(layoutTheme === 'modern' ? 'classic' : 'modern');
            }}
            title={`版面主題：${LAYOUT_THEME_LABELS[layoutTheme]}`}
            aria-label={`版面主題：${LAYOUT_THEME_LABELS[layoutTheme]}，點擊切換`}
            aria-expanded={themeIntroVisible}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-[#4f6a7e] transition-colors hover:bg-[#f4f8fb] hover:text-[#0d1a2d]"
          >
            <Palette size={14} className="shrink-0" />
            <span className="hidden lg:inline">{LAYOUT_THEME_LABELS[layoutTheme]}</span>
          </button>
        )}

        {systemUser && (
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              className="flex items-center gap-2 rounded-md py-1 pl-1 pr-2 transition-colors hover:bg-[#f4f8fb]"
            >
              {systemUser.profile_pic_url ? (
                <img
                  src={systemUser.profile_pic_url}
                  alt={systemUser.display_name}
                  className="h-[26px] w-[26px] rounded-full object-cover"
                />
              ) : (
                <span className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-gradient-to-br from-teal-400 to-teal-600 text-[11px] font-bold text-white">
                  {systemUser.display_name.charAt(0)}
                </span>
              )}
              <span className="hidden max-w-[92px] truncate text-[12.5px] font-semibold lg:inline">
                {systemUser.display_name}
              </span>
              {(userInfo?.role_tag || systemUser.role) && (
                <span className="hidden rounded bg-[#e7f6f4] px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 lg:inline">
                  {userInfo?.role_tag || systemUser.role}
                </span>
              )}
            </button>

            {userMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-[40px] z-[110] w-[236px] overflow-hidden rounded-lg border border-[rgba(13,26,45,0.1)] bg-white text-left shadow-xl"
              >
                <div className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2">
                  <p className="truncate text-[12.5px] font-semibold">{systemUser.display_name}</p>
                  <p className="truncate text-[10.5px] text-[#7c93a6]">{systemUser.email}</p>
                </div>
                <AppLink
                  module="settings"
                  subModule="profile"
                  role="menuitem"
                  onClick={() => setUserMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-[12px] text-inherit no-underline transition-colors hover:bg-[#f4f8fb]"
                >
                  <UserCircle size={14} className="text-teal-600" />
                  個人設定
                </AppLink>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-50"
                >
                  <LogOut size={14} />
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
