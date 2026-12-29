import { useMemo } from 'react';
import { useApp, mainMenuItems, resolveSubModule, type SubMenuItem } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { pagePermissionRoleLabel } from '@/lib/pagePermissionRoles';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import {
  TOOLS_CENTER_CATEGORIES,
  toolsCenterCategoryIdForSubModule,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import { SETTINGS_CATALOG, SETTINGS_HOME_ID } from '@/lib/settingsCatalog';
import { SETTINGS_TOTAL_WITH_HOME } from '@/lib/settingsDomains';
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
  Users,
  Code,
  PenLine,
  Film,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AppLink } from '@/components/AppLink';
import { useWindowHash } from '@/hooks/useWindowHash';
import { readKolProfileFrom } from '@/lib/kolProfileNavigation';
import { summarizeCatalog, useToolsCenterCatalog } from '@/components/tools-center/toolsCenterView';
import { ToolsCenterSidebarNav } from './ToolsCenterSidebarNav';
import { SettingsSidebarNav } from './SettingsSidebarNav';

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
  'super-admin': ShieldCheck,
};

const toolsCategoryIcons: Record<ToolsCenterCategoryId, React.ElementType> = {
  'website-ops': Globe,
  'copy-distribution': PenLine,
  'media-production': Film,
  'quote-delivery': Check,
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
          'w-full flex items-center gap-2.5 py-2 rounded-md text-[15px] font-medium transition-all duration-200 no-underline px-3',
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
                  <span className="inline-flex shrink-0 items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[12px] font-semibold leading-none text-amber-800">
                    {subItem.badge}
                  </span>
                )}
              </span>
              {subItem.caption && (
                <span className="mt-0.5 block text-[12px] font-medium leading-tight text-muted-foreground">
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
  return pagePermissionRoleLabel(role);
}

/** 經典「系統設定」側欄：依 section 分成靜態標題，不收合。 */
function settingsNavSections(items: SubMenuItem[]): { label: string; items: SubMenuItem[] }[] {
  const sections: { label: string; items: SubMenuItem[] }[] = [];
  for (const item of items) {
    const label = item.section ?? '';
    const current = sections[sections.length - 1];
    if (current && current.label === label) current.items.push(item);
    else sections.push({ label, items: [item] });
  }
  return sections;
}

function SettingsSectionedNav({
  items,
  currentModule,
  currentSubModule,
  sidebarCollapsed,
  modern,
}: {
  items: SubMenuItem[];
  currentModule: string;
  currentSubModule: string;
  sidebarCollapsed: boolean;
  modern?: boolean;
}) {
  const sections = settingsNavSections(items);
  return (
    <div className="space-y-1">
      {sections.map((section, index) => (
        <div key={section.label || `section-${index}`}>
          {!sidebarCollapsed && section.label && (
            <div
              className={cn(
                'px-3 pb-1 text-[13px] font-semibold text-muted-foreground',
                index === 0 ? 'pt-0.5' : 'mt-2 border-t border-[rgba(13,26,45,0.06)] pt-2',
              )}
            >
              {section.label}
            </div>
          )}
          <ul className="space-y-0.5">
            {section.items.map((subItem) => (
              <SidebarSubItem
                key={subItem.id}
                subItem={subItem}
                currentModule={currentModule}
                currentSubModule={currentSubModule}
                sidebarCollapsed={sidebarCollapsed}
                modern={modern}
              />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** 影片製作側欄：日常頁面維持單層，「工具中心」與「設定」各自成組。 */
function VideoSidebarNav({
  items,
  currentModule,
  currentSubModule,
  sidebarCollapsed,
  modern,
}: {
  items: SubMenuItem[];
  currentModule: string;
  currentSubModule: string;
  sidebarCollapsed: boolean;
  modern?: boolean;
}) {
  const groupedSections = new Set(['工具中心', '設定']);
  const mainItems = items.filter((item) => !groupedSections.has(item.section ?? ''));
  const toolsItems = items.filter((item) => item.section === '工具中心');
  const settingsItems = items.filter((item) => item.section === '設定');

  const renderItems = (navItems: SubMenuItem[]) => (
    <ul className="space-y-0.5">
      {navItems.map((subItem) => (
        <SidebarSubItem
          key={subItem.id}
          subItem={subItem}
          currentModule={currentModule}
          currentSubModule={currentSubModule}
          sidebarCollapsed={sidebarCollapsed}
          modern={modern}
        />
      ))}
    </ul>
  );

  const renderSection = (label: string, navItems: SubMenuItem[]) =>
    navItems.length > 0 && (
      <div>
        {!sidebarCollapsed && (
          <div className="mt-2 border-t border-[rgba(13,26,45,0.06)] px-3 pb-1 pt-2 text-[13px] font-semibold text-muted-foreground">
            {label}
          </div>
        )}
        {renderItems(navItems)}
      </div>
    );

  return (
    <div className="space-y-1">
      {mainItems.length > 0 && renderItems(mainItems)}
      {renderSection('工具中心', toolsItems)}
      {renderSection('設定', settingsItems)}
    </div>
  );
}

/** 日常頁面維持單層，「設定」單獨成組。工作匯報收工作類型與成果類型；市場項目與開發項目收文件類型與項目類型；廣告管理收數據同步、標籤與電郵預警。 */
function SettingsGroupedSidebarNav({
  items,
  currentModule,
  currentSubModule,
  sidebarCollapsed,
  modern,
}: {
  items: SubMenuItem[];
  currentModule: string;
  currentSubModule: string;
  sidebarCollapsed: boolean;
  modern?: boolean;
}) {
  const settingsItems = items.filter((item) => item.section === '設定');
  const mainItems = items.filter((item) => item.section !== '設定');

  return (
    <div className="space-y-1">
      {mainItems.length > 0 && (
        <ul className="space-y-0.5">
          {mainItems.map((subItem) => (
            <SidebarSubItem
              key={subItem.id}
              subItem={subItem}
              currentModule={currentModule}
              currentSubModule={currentSubModule}
              sidebarCollapsed={sidebarCollapsed}
              modern={modern}
            />
          ))}
        </ul>
      )}
      {settingsItems.length > 0 && (
        <div>
          {!sidebarCollapsed && (
            <div className="mt-2 border-t border-[rgba(13,26,45,0.06)] px-3 pb-1 pt-2 text-[13px] font-semibold text-muted-foreground">
              設定
            </div>
          )}
          <ul className="space-y-0.5">
            {settingsItems.map((subItem) => (
              <SidebarSubItem
                key={subItem.id}
                subItem={subItem}
                currentModule={currentModule}
                currentSubModule={currentSubModule}
                sidebarCollapsed={sidebarCollapsed}
                modern={modern}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * 頂部「系統設定」的側欄：設置總覽 + 全系統 11 項模組設定。
 * 左下角「設置」只理當前模組，完整清單由這裡提供（規格 §2.3）。
 */
const SETTINGS_MODULE_NAV_SUB_ITEMS: SubMenuItem[] = [
  { id: SETTINGS_HOME_ID, label: '設置總覽' },
  ...SETTINGS_CATALOG.map((item) => ({
    id: item.id,
    label: item.label,
    adminOnly: item.adminOnly,
  })),
];

export function Sidebar() {
  const { user, currentModule, currentSubModule, sidebarCollapsed, setSidebarCollapsed, layoutTheme, canAccessPage } = useApp();
  const hash = useWindowHash();
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(systemUser?.role);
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

  // 工具中心在現代版面改用「總覽入口 + 工作場景分組 + 最近使用」的三段式側欄，
  // 數量徽章與主畫面共用同一份目錄，兩邊數字不會各算各的。
  const isToolsCenterModern = isModernTheme && currentModule === 'tools-center';
  const toolsActiveCategory = isToolsCenterModern
    ? TOOLS_CENTER_CATEGORIES.find((category) => category.id === activeSubModule)
    : undefined;
  const SidebarHeaderIcon =
    isToolsCenterModern && toolsActiveCategory
      ? toolsCategoryIcons[toolsActiveCategory.id]
      : ModuleIcon;
  const toolsCatalog = useToolsCenterCatalog(canSeeAdmin);
  // 側欄與原本的扁平清單用同一套頁面權限：被矩陣拒絕的分類與工具不出現在導航裡。
  const toolsCatalogForNav = useMemo(() => {
    if (!isToolsCenterModern) return toolsCatalog;
    return toolsCatalog
      .filter((item) => canAccessPage(`tools-center/${item.category.id}`))
      .map((item) => ({
        ...item,
        tools: item.tools.filter((tool) => canAccessPage(`tools-center/${tool.id}`)),
      }));
  }, [canAccessPage, isToolsCenterModern, toolsCatalog]);
  const toolsSummary = useMemo(() => summarizeCatalog(toolsCatalogForNav), [toolsCatalogForNav]);

  // 現代主題的系統設定：側欄收斂成「總覽 + 五大管理領域」六個入口。
  const isSettingsModule = currentModule === 'settings';
  const isSettingsSidebar = isModernTheme && isSettingsModule;

  const navSubItems =
    isModernTheme && isSettingsModule
      ? [...SETTINGS_MODULE_NAV_SUB_ITEMS, ...(currentMenuData?.subMenus ?? [])]
      : currentMenuData?.subMenus ?? [];
  const visibleSubItems = navSubItems.filter((subItem) => {
    if (subItem.hidden || subItem.retired) return false;
    // 「總覽」工作區只屬於現代版面；經典版面維持原本的第一頁。
    if (subItem.id === 'overview' && currentMenuData?.defaultSub === 'overview' && !isModernTheme) return false;
    // 經典主題限定的項目（各模組原有的設置頁）在現代主題由「設置」集中。
    if (subItem.classicOnly && isModernTheme) return false;
    // 現代主題限定的營運設定；經典主題不顯示，也不保留入口。
    if (subItem.modernOnly && !isModernTheme) return false;
    if (subItem.adminOnly && !canSeeAdmin) return false;
    if (subItem.superAdminOnly && !canSeeSuperAdmin) return false;
    // 權限矩陣：只快取被拒絕的路徑；沒有設定時沿用上述預設。
    const pagePath = subItem.linkTo
      ? `${subItem.linkTo.module}/${subItem.linkTo.subModule}`
      : `${currentModule}/${subItem.id}`;
    if (!canAccessPage(pagePath)) return false;
    return true;
  });
  // 工具中心：原本獨立成條的「返回工具中心首頁」收進導航，當作第一項「總覽」，
  // 與「網站營運」等分類共用同一套行樣式；其他模組維持各自的返回條。
  const isToolsCenterModule = currentModule === 'tools-center';
  const sidebarNavItems: SubMenuItem[] = isToolsCenterModule
    ? [{ id: 'home', label: '總覽' }, ...visibleSubItems]
    : visibleSubItems;
  const hasSubMenus = sidebarNavItems.length > 0;

  // 現代版系統設定的側欄排序：仍用分組把 11 項模組設定、營運自動化、連接與存取、
  // 系統治理排在一起，但只輸出平鋪清單，不渲染分組標題。
  const settingsGroups = (() => {
    if (!isModernTheme || !isSettingsModule) return [];
    const sectionOf = (item: SubMenuItem) => {
      if (item.id === SETTINGS_HOME_ID) return '概覽';
      if (item.id === 'scheduled-tasks') return '營運自動化';
      if (item.id === 'integrations' || item.id === 'permissions-matrix') return '連接與存取';
      if (['設置', '設定', '連接設定'].includes(item.section ?? '')) return '模組設定';
      return '系統治理';
    };
    const order = ['概覽', '模組設定', '營運自動化', '連接與存取', '系統治理'];
    const map = new Map<string, SubMenuItem[]>();
    for (const item of visibleSubItems) {
      const key = sectionOf(item);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return order
      .map((label) => ({ label, items: map.get(label) ?? [] }))
      .filter((group) => group.items.length > 0);
  })();

  return (
    <aside
      className={cn(
        'fixed left-0 top-[var(--app-top-h)] bottom-0 bg-white border-r border-[rgba(13,26,45,0.08)] flex flex-col z-40 transition-all duration-200',
        sidebarCollapsed ? 'w-[60px]' : isModernTheme ? 'w-[224px]' : 'w-[220px]'
      )}
    >
      {/* Current Module Header */}
      <div className="flex items-center gap-2.5 px-4 h-[50px] border-b border-[rgba(13,26,45,0.06)] shrink-0">
        {!sidebarCollapsed ? (
          <>
            <SidebarHeaderIcon size={18} className="text-teal-600 shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold text-[16px] text-[#0d1a2d] truncate">
                {isSettingsSidebar
                  ? '系統設定'
                  : isToolsCenterModern
                    ? toolsActiveCategory?.label ?? '工具中心'
                    : currentMenuData?.label || '主頁'}
              </span>
              {isModernTheme && (
                <span className="block text-[12px] text-muted-foreground">
                  {isToolsCenterModern
                    ? toolsActiveCategory
                      ? toolsActiveCategory.tagline
                      : `${TOOLS_CENTER_CATEGORIES.length} 個場景 · ${toolsSummary.total} 個工具`
                    : isSettingsSidebar
                      ? `${SETTINGS_TOTAL_WITH_HOME} 個頁面 · 5 個領域`
                      : `${visibleSubItems.length} 個頁面`}
                </span>
              )}
            </div>
          </>
        ) : (
          <SidebarHeaderIcon size={18} className="text-teal-600 mx-auto" />
        )}
      </div>

      {/* Sub-menu Navigation：一般模組直接列頁面；工具中心另有分組 */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        {isToolsCenterModern ? (
          <ToolsCenterSidebarNav
            currentSubModule={currentSubModuleForNav}
            sidebarCollapsed={sidebarCollapsed}
            summary={toolsSummary}
          />
        ) : isSettingsSidebar ? (
          <SettingsSidebarNav
            currentSubModule={currentSubModuleForNav}
            sidebarCollapsed={sidebarCollapsed}
            canSeeAdmin={canSeeAdmin}
            canAccessPage={canAccessPage}
          />
        ) : hasSubMenus ? (
          currentModule === 'settings' || currentModule === 'talent' ? (
            <SettingsSectionedNav
              items={sidebarNavItems}
              currentModule={currentModule}
              currentSubModule={activeSubModule}
              sidebarCollapsed={sidebarCollapsed}
              modern={isModernTheme}
            />
          ) : settingsGroups.length > 0 ? (
            <ul className="space-y-0.5">
              {settingsGroups.flatMap((group) => group.items).map((subItem) => (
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
          ) : currentModule === 'day-report' || currentModule === 'quotation' || currentModule === 'system-dev' || currentModule === 'marketing' ? (
            <SettingsGroupedSidebarNav
              items={sidebarNavItems}
              currentModule={currentModule}
              currentSubModule={activeSubModule}
              sidebarCollapsed={sidebarCollapsed}
              modern={isModernTheme}
            />
          ) : currentModule === 'video' ? (
            <VideoSidebarNav
              items={sidebarNavItems}
              currentModule={currentModule}
              currentSubModule={activeSubModule}
              sidebarCollapsed={sidebarCollapsed}
              modern={isModernTheme}
            />
          ) : (
            <ul className="space-y-0.5">
              {sidebarNavItems.map((subItem) => (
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
          )
        ) : (
          !sidebarCollapsed && (
            <div className="px-3 py-4 text-[14px] text-muted-foreground text-center">
              此模組無子選單
            </div>
          )
        )}
      </nav>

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
              <span className="text-teal-700 text-sm font-bold">
                {user.name.charAt(0)}
              </span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[15px] font-medium leading-tight text-[#0d1a2d] truncate">
                {user.name}
              </span>
              <span className="text-[13px] text-muted-foreground">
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
              <span className="text-teal-700 text-sm font-bold">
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
          {!sidebarCollapsed && <span className="text-[14px]">收起選單</span>}
        </button>
      </div>
    </aside>
  );
}
