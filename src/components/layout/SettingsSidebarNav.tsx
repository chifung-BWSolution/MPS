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

  const itemClass = (active: boolean) =>
    cn(
      'w-full flex items-center gap-2.5 py-2 px-3 rounded-md text-[13px] font-medium transition-all duration-200 no-underline',
      active
        ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
        : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
      sidebarCollapsed && 'justify-center px-0',
    );

  const dotClass = (active: boolean) =>
    cn('rounded-full shrink-0', active ? 'bg-teal-500' : 'bg-[#0d1a2d]/20');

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
          <span
            className={cn(dotClass(currentSubModule === SETTINGS_HOME_ID), sidebarCollapsed ? 'w-2 h-2' : 'w-1.5 h-1.5')}
          />
          {!sidebarCollapsed && <span className="min-w-0 flex-1 truncate">設置總覽</span>}
        </AppLink>
      </div>

      <div className="pt-2">
        {!sidebarCollapsed && <div className="side-group">管理領域 / 05</div>}
        <ul className="space-y-0.5">
          {domains.map((domain) => {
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
                  <span className={cn(dotClass(active), sidebarCollapsed ? 'w-2 h-2' : 'w-1.5 h-1.5')} />
                  {!sidebarCollapsed && <span className="min-w-0 flex-1 truncate">{domain.label}</span>}
                </AppLink>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
