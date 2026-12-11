import { useApp, mainMenuItems, resolveSubModule, type SubMenuItem } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import { toolsCenterCategoryIdForSubModule } from '@/lib/toolsCenterCatalog';
import {
  SETTINGS_CATALOG,
  SETTINGS_HOME_ID,
  isSettingsContextSubModule,
} from '@/lib/settingsCatalog';
import {
  LayoutDashboard,
  FileText,
  DollarSign,
  Megaphone,
  Video,
  Wrench,
  CreditCard,
  Settings,
  Globe,
  ChevronLeft,
  ChevronRight,
  Home,
  Users,
  Code,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AppLink } from '@/components/AppLink';
import { useWindowHash } from '@/hooks/useWindowHash';
import { readKolProfileFrom } from '@/lib/kolProfileNavigation';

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

function SidebarSubItem({
  subItem,
  currentModule,
  currentSubModule,
  sidebarCollapsed,
  modern,
}: {
  subItem: SubMenuItem;
  currentModule: string;
  currentSubModule: string;
  sidebarCollapsed: boolean;
  modern?: boolean;
}) {
  const isSubActive = !subItem.linkTo && currentSubModule === subItem.id;
  const itemTitle = [subItem.label, subItem.badge, subItem.caption].filter(Boolean).join(' ');

  return (
    <li>
      <AppLink
        module={subItem.linkTo?.module ?? currentModule}
        subModule={subItem.linkTo?.subModule ?? subItem.id}
        query={subItem.linkTo?.query}
        aria-current={isSubActive ? 'page' : undefined}
        className={cn(
          'w-full flex items-center gap-2.5 py-2 rounded-md text-[13px] font-medium transition-all duration-200 no-underline px-3',
          isSubActive
            ? modern
              ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
              : 'bg-teal-50 text-teal-700 border border-teal-100'
            : modern
              ? 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]'
              : 'text-[#0d1a2d]/70 hover:bg-[#f5f8fc] hover:text-[#0d1a2d]',
          sidebarCollapsed && 'justify-center px-0'
        )}
        title={sidebarCollapsed || subItem.badge || subItem.caption ? itemTitle : undefined}
      >
        {!sidebarCollapsed ? (
          <>
            <span className={cn(
              'w-1.5 h-1.5 rounded-full shrink-0',
              isSubActive ? 'bg-teal-500' : 'bg-[#0d1a2d]/20'
            )} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1">
                <span className="truncate">{subItem.label}</span>
                {subItem.badge && (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-800">
                    {subItem.badge}
                  </span>
                )}
              </span>
              {subItem.caption && (
                <span className="mt-0.5 block text-[10px] font-medium leading-tight text-muted-foreground">
                  {subItem.caption}
                </span>
              )}
            </span>
          </>
        ) : (
          <span className={cn(
            'w-2 h-2 rounded-full',
            isSubActive ? 'bg-teal-500' : 'bg-[#0d1a2d]/20'
          )} />
        )}
      </AppLink>
    </li>
  );
}

function getRoleLabel(role: string) {
  switch (role) {
    case 'management': return '管理層';
    case 'project_manager': return '專案經理';
    case 'designer': return '設計師';
    case 'accountant': return '會計';
    case 'copywriter': return '文案';
    case 'video_editor': return '影片剪輯';
    case 'marketing': return '市場推廣';
    case 'chief_editor': return '總編輯';
    case 'staff': return '員工';
    default: return role;
  }
}

/** 「設置」情境的側欄清單：總覽 + 各模組集中過來的設定頁。 */
const SETTINGS_NAV_SUB_ITEMS: SubMenuItem[] = [
  { id: SETTINGS_HOME_ID, label: '設置總覽' },
  ...SETTINGS_CATALOG.map((item) => ({
    id: item.id,
    label: item.label,
    adminOnly: item.adminOnly,
  })),
];

export function Sidebar() {
  const { user, currentModule, currentSubModule, sidebarCollapsed, setSidebarCollapsed, layoutTheme } = useApp();
  const hash = useWindowHash();
  const { systemUser, userInfo } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(userInfo?.role_tag, systemUser?.position);
  const isModernTheme = layoutTheme === 'modern';

  // Get the current module's menu item
  const currentMenuData = mainMenuItems.find(m => m.id === currentModule);
  const ModuleIcon = moduleIcons[currentModule] || LayoutDashboard;

  // 切換版面主題不改網址；經典版面停在 #…/overview 時，內容已換成該模組的
  // 第一個功能頁，側欄也要跟著高亮那一頁，而不是整排都沒有 active。
  const currentSubModuleForNav =
    !isModernTheme && currentSubModule === 'overview'
      ? resolveSubModule(currentModule, 'overview')
      : currentSubModule;

  // KOL 檔案不是側欄項目；高亮打開它的那個列表。
  const kolProfileFrom = currentModule === 'talent' && currentSubModuleForNav === 'kol-profile'
    ? readKolProfileFrom(hash)
    : null;
  const kolProfileNav =
    currentSubModuleForNav === 'kol-profile'
      ? kolProfileFrom === 'food'
        ? 'kol-food'
        : kolProfileFrom === 'beauty'
          ? 'kol-beauty'
          : kolProfileFrom === 'new-beauty'
            ? 'kol-new-beauty'
            : 'kol-list'
      : null;

  // 工具中心：分類頁或工具頁都要高亮所屬分類，總覽則沒有 active 項目。
  const activeSubModule =
    currentModule === 'tools-center'
      ? toolsCenterCategoryIdForSubModule(currentSubModuleForNav)
      : kolProfileNav ?? currentSubModuleForNav;

  // 設置情境（設置總覽或集中過來的模組設定頁）：側欄改列「設置」清單。
  // 只有現代主題才有這個情境；經典主題沿用各模組原本的二級菜單。
  const isSettingsContext =
    isModernTheme && currentModule === 'settings' && isSettingsContextSubModule(currentSubModule);

  const navSubItems = isSettingsContext
    ? SETTINGS_NAV_SUB_ITEMS
    : currentMenuData?.subMenus ?? [];
  const visibleSubItems = navSubItems.filter((subItem) => {
    if (subItem.hidden || subItem.retired) return false;
    // 「總覽」工作區只屬於現代版面；經典版面維持原本的第一頁。
    if (subItem.id === 'overview' && currentMenuData?.defaultSub === 'overview' && !isModernTheme) return false;
    // 經典主題限定的項目（各模組原有的設置頁）在現代主題由「設置」集中。
    if (subItem.classicOnly && isModernTheme) return false;
    if (subItem.adminOnly && !canSeeAdmin) return false;
    if (subItem.superAdminOnly && !canSeeSuperAdmin) return false;
    return true;
  });
  const hasSubMenus = visibleSubItems.length > 0;

  return (
    <aside
      className={cn(
        'fixed left-0 top-[calc(48px+var(--app-banner-h))] bottom-0 bg-white border-r border-[rgba(13,26,45,0.08)] flex flex-col z-40 transition-all duration-200',
        sidebarCollapsed ? 'w-[60px]' : isModernTheme ? 'w-[224px]' : 'w-[220px]'
      )}
    >
      {/* Current Module Header */}
      <div className="flex items-center gap-2.5 px-4 h-[50px] border-b border-[rgba(13,26,45,0.06)] shrink-0">
        {!sidebarCollapsed ? (
          <>
            <ModuleIcon size={18} className="text-teal-600 shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold text-[14px] text-[#0d1a2d] truncate">
                {isSettingsContext ? '設置' : currentMenuData?.label || '主頁'}
              </span>
              {isModernTheme && (
                <span className="block text-[10px] text-muted-foreground">
                  {visibleSubItems.length} 個頁面
                </span>
              )}
            </div>
          </>
        ) : (
          <ModuleIcon size={18} className="text-teal-600 mx-auto" />
        )}
      </div>

      {/* Back to Dashboard shortcut */}
      {currentModule !== 'dashboard' && (
        <div className="px-2 pt-2">
          <AppLink
            module="dashboard"
            className={cn(
              'w-full flex items-center gap-2 px-3 py-2 rounded-md text-[12px] text-muted-foreground hover:text-teal-600 hover:bg-teal-50 transition-all duration-200 no-underline',
              sidebarCollapsed && 'justify-center px-0'
            )}
            title={sidebarCollapsed ? '返回首頁' : undefined}
          >
            <Home size={14} className="shrink-0" />
            {!sidebarCollapsed && <span>返回首頁</span>}
          </AppLink>
        </div>
      )}

      {/* Sub-menu Navigation — 單層：模塊之下直接列出頁面，不再有分組標題 */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        {hasSubMenus ? (
          <ul className="space-y-0.5">
            {visibleSubItems.map((subItem) => (
              <SidebarSubItem
                key={subItem.id}
                subItem={subItem}
                currentModule={currentModule}
                currentSubModule={activeSubModule}
                sidebarCollapsed={sidebarCollapsed}
                modern={isModernTheme}
              />
            ))}
          </ul>
        ) : (
          !sidebarCollapsed && (
            <div className="px-3 py-4 text-[12px] text-muted-foreground text-center">
              此模組無子選單
            </div>
          )
        )}
      </nav>

      {/* Settings shortcut — 固定在賬號分割線上方（現代主題） */}
      {isModernTheme && (
        <div className="px-2 pb-1">
          <AppLink
            module="settings"
            subModule={SETTINGS_HOME_ID}
            aria-current={isSettingsContext ? 'page' : undefined}
            className={cn(
              'w-full flex items-center gap-2.5 py-2 rounded-md text-[13px] font-medium transition-all duration-200 no-underline px-3',
              isSettingsContext
                ? isModernTheme
                  ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
                  : 'bg-teal-50 text-teal-700 border border-teal-100'
                : 'text-[#0d1a2d]/70 hover:bg-[#f5f8fc] hover:text-[#0d1a2d]',
              sidebarCollapsed && 'justify-center px-0'
            )}
            title={sidebarCollapsed ? '設置' : undefined}
          >
            <Settings size={15} className="shrink-0" />
            {!sidebarCollapsed && <span>設置</span>}
          </AppLink>
        </div>
      )}

      {/* User Profile Section */}
      <div className="p-3 border-t border-[rgba(13,26,45,0.06)]">
        {!sidebarCollapsed ? (
          <AppLink
            module="settings"
            subModule="profile"
            className="flex items-center gap-2.5 px-2 py-2 rounded-md hover:bg-[#f5f8fc] transition-colors cursor-pointer no-underline text-inherit"
            title="查看個人設定"
          >
            <div className="w-8 h-8 rounded-full bg-teal-100 flex items-center justify-center shrink-0">
              <span className="text-teal-700 text-xs font-bold">
                {user.name.charAt(0)}
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[13px] font-medium leading-tight text-[#0d1a2d] truncate">
                {user.name}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {getRoleLabel(user.role)}
              </span>
            </div>
          </AppLink>
        ) : (
          <div className="flex justify-center">
            <AppLink
              module="settings"
              subModule="profile"
              className="w-8 h-8 rounded-full bg-teal-100 flex items-center justify-center cursor-pointer no-underline"
              title={`${user.name} - 查看個人設定`}
            >
              <span className="text-teal-700 text-xs font-bold">
                {user.name.charAt(0)}
              </span>
            </AppLink>
          </div>
        )}
      </div>

      {/* Collapse Toggle */}
      <div className="px-2 pb-2">
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md text-muted-foreground hover:text-[#0d1a2d] hover:bg-[#f5f8fc] transition-all duration-200"
        >
          {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          {!sidebarCollapsed && <span className="text-[12px]">收起選單</span>}
        </button>
      </div>
    </aside>
  );
}
