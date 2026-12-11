import { LayoutGrid } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { cn } from '@/lib/utils';
import { SETTINGS_HOME_ID } from '@/lib/settingsCatalog';
import {
  SETTINGS_TOTAL_WITH_HOME,
  settingsDomainPageCount,
  visibleSettingsDomains,
} from '@/lib/settingsDomains';

/**
 * 「系統設定」在現代版面的側欄（設計書 v1.0 §3.2）。
 *
 * 六個主入口：設置總覽 + 五大管理領域。33 個設定頁不再平鋪在側欄，
 * 改由領域卡片牆與全域搜尋抵達；路由與權限完全不變。
 */
export function SettingsSidebarNav({
  currentSubModule,
  sidebarCollapsed,
  canSeeAdmin,
  canAccessPage,
}: {
  currentSubModule: string;
  sidebarCollapsed: boolean;
  canSeeAdmin: boolean;
  canAccessPage: (path: string, fallback?: boolean) => boolean;
}) {
  const domains = visibleSettingsDomains(canSeeAdmin).filter((domain) =>
    canAccessPage(`settings/${domain.id}`),
  );
  const totalPages = SETTINGS_TOTAL_WITH_HOME;

  const itemClass = (active: boolean) => {
    const base =
      'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium no-underline transition-all duration-200';
    const state = active
      ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
      : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]';
    return cn(base, state, sidebarCollapsed && 'justify-center px-0');
  };

  const countClass = (active: boolean) =>
    cn(
      'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none',
      active ? 'bg-white/70 text-teal-700' : 'bg-[#eef4f8] text-[#4f6a7e]',
    );

  return (
    <div className="space-y-1">
      <div>
        {!sidebarCollapsed && <div className="side-group">概覽</div>}
        <AppLink
          module="settings"
          subModule={SETTINGS_HOME_ID}
          aria-current={currentSubModule === SETTINGS_HOME_ID ? 'page' : undefined}
          title={sidebarCollapsed ? `設置總覽 · ${totalPages} 個頁面` : undefined}
          className={itemClass(currentSubModule === SETTINGS_HOME_ID)}
        >
          <LayoutGrid size={15} className="shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && (
            <>
              <span className="min-w-0 flex-1 truncate">設置總覽</span>
              <span className={countClass(currentSubModule === SETTINGS_HOME_ID)}>{totalPages}</span>
            </>
          )}
        </AppLink>
      </div>

      <div className="pt-2">
        {!sidebarCollapsed && <div className="side-group">管理領域 / 05</div>}
        <ul className="space-y-0.5">
          {domains.map((domain) => {
            const Icon = domain.icon;
            const active = currentSubModule === domain.id;
            return (
              <li key={domain.id}>
                <AppLink
                  module="settings"
                  subModule={domain.id}
                  aria-current={active ? 'page' : undefined}
                  title={
                    sidebarCollapsed
                      ? `${domain.label} · ${settingsDomainPageCount(domain)} 項`
                      : undefined
                  }
                  className={itemClass(active)}
                >
                  <Icon size={15} className="shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate">{domain.label}</span>
                      <span className={countClass(active)}>{settingsDomainPageCount(domain)}</span>
                    </>
                  )}
                </AppLink>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
