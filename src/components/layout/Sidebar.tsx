import { Fragment, useEffect, useState } from 'react';
import { useApp, mainMenuItems, type SubMenuItem } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import { toolsCenterCategoryIdForSubModule } from '@/lib/toolsCenterCatalog';
import {
  LayoutDashboard,
  FileText,
  DollarSign,
  FolderKanban,
  Megaphone,
  Video,
  Truck,
  BarChart3,
  Wrench,
  CreditCard,
  Settings,
  Globe,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Home,
  BookOpen,
  Users,
  Palette,
  Code,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { AppLink } from '@/components/AppLink';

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

interface SidebarSection {
  label: string;
  items: SubMenuItem[];
}

/** Group visible submenus by their `section`, preserving first-seen order. */
function groupBySection(items: SubMenuItem[]): SidebarSection[] {
  const sections: SidebarSection[] = [];
  const byLabel = new Map<string, SidebarSection>();

  for (const item of items) {
    const label = item.section?.trim() ?? '';
    let section = byLabel.get(label);
    if (!section) {
      section = { label, items: [] };
      byLabel.set(label, section);
      sections.push(section);
    }
    section.items.push(item);
  }

  return sections;
}

function SidebarSubItem({
  subItem,
  currentModule,
  currentSubModule,
  sidebarCollapsed,
  indented = false,
}: {
  subItem: SubMenuItem;
  currentModule: string;
  currentSubModule: string;
  sidebarCollapsed: boolean;
  indented?: boolean;
}) {
  const isSubActive = !subItem.linkTo && currentSubModule === subItem.id;
  const itemTitle = [subItem.label, subItem.badge, subItem.caption].filter(Boolean).join(' ');

  return (
    <li>
      <AppLink
        module={subItem.linkTo?.module ?? currentModule}
        subModule={subItem.linkTo?.subModule ?? subItem.id}
        aria-current={isSubActive ? 'page' : undefined}
        className={cn(
          'w-full flex items-center gap-2.5 py-2 rounded-md text-[13px] font-medium transition-all duration-200 no-underline',
          indented ? 'pl-6 pr-3' : 'px-3',
          isSubActive
            ? 'bg-teal-50 text-teal-700 border border-teal-100'
            : 'text-[#0d1a2d]/70 hover:bg-[#f5f8fc] hover:text-[#0d1a2d]',
          sidebarCollapsed && 'justify-center px-0'
        )}
        title={sidebarCollapsed || indented || subItem.badge || subItem.caption ? itemTitle : undefined}
      >
        {!sidebarCollapsed ? (
          <>
            <span className={cn(
              'w-1.5 h-1.5 rounded-full shrink-0',
              isSubActive ? 'bg-teal-500' : 'bg-[#0d1a2d]/20'
            )} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1">
                <span className={cn(indented && 'min-w-0', 'truncate')}>{subItem.label}</span>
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

export function Sidebar() {
  const { user, currentModule, currentSubModule, sidebarCollapsed, setSidebarCollapsed } = useApp();
  const { systemUser, userInfo } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(userInfo?.role_tag, systemUser?.position);
  const [collapsedSections, setCollapsedSections] = useState<string[]>([]);

  // Get the current module's menu item
  const currentMenuData = mainMenuItems.find(m => m.id === currentModule);
  const ModuleIcon = moduleIcons[currentModule] || LayoutDashboard;

  // 工具中心：分類頁或工具頁都要高亮所屬分類，總覽則沒有 active 項目。
  const activeSubModule =
    currentModule === 'tools-center'
      ? toolsCenterCategoryIdForSubModule(currentSubModule)
      : currentSubModule;

  const visibleSubItems = (currentMenuData?.subMenus ?? []).filter((subItem) => {
    if (subItem.hidden || subItem.retired) return false;
    if (subItem.adminOnly && !canSeeAdmin) return false;
    if (subItem.superAdminOnly && !canSeeSuperAdmin) return false;
    return true;
  });
  const hasSubMenus = visibleSubItems.length > 0;

  // Only tools-center (and future modules that opt in) renders sections as
  // collapsible first-level menus. Every other module keeps the flat list.
  const useSectionMenus = Boolean(currentMenuData?.collapsibleSections) && !sidebarCollapsed;
  const sections = useSectionMenus ? groupBySection(visibleSubItems) : [];

  const sectionKey = (label: string) => `${currentModule}:${label}`;

  // Opening a page must reveal its first-level menu, but a manual collapse of
  // the current group should not be undone until the user navigates elsewhere.
  useEffect(() => {
    if (!currentMenuData?.collapsibleSections) return;
    const activeItem = currentMenuData.subMenus.find(
      (item) => !item.linkTo && item.id === currentSubModule,
    );
    const activeSection = activeItem?.section?.trim();
    if (!activeSection) return;
    const key = `${currentModule}:${activeSection}`;
    setCollapsedSections((previous) =>
      previous.includes(key) ? previous.filter((item) => item !== key) : previous,
    );
  }, [currentModule, currentSubModule, currentMenuData]);

  const toggleSection = (label: string) => {
    const key = sectionKey(label);
    setCollapsedSections((previous) =>
      previous.includes(key)
        ? previous.filter((item) => item !== key)
        : [...previous, key],
    );
  };

  return (
    <aside
      className={cn(
        'fixed left-0 top-[calc(48px+var(--app-banner-h))] bottom-0 bg-white border-r border-[rgba(13,26,45,0.08)] flex flex-col z-40 transition-all duration-200',
        sidebarCollapsed ? 'w-[60px]' : 'w-[220px]'
      )}
    >
      {/* Current Module Header */}
      <div className="flex items-center gap-2.5 px-4 h-[50px] border-b border-[rgba(13,26,45,0.06)] shrink-0">
        {!sidebarCollapsed ? (
          <>
            <ModuleIcon size={18} className="text-teal-600 shrink-0" />
            <span className="font-semibold text-[14px] text-[#0d1a2d] truncate">
              {currentMenuData?.label || '主頁'}
            </span>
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

      {/* Sub-menu Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2">
        {hasSubMenus ? (
          useSectionMenus ? (
            <ul className="space-y-0.5">
              {sections.map((section, sectionIndex) => {
                const key = sectionKey(section.label);
                const isCollapsed = collapsedSections.includes(key);
                const isSectionActive = section.items.some(
                  (item) => !item.linkTo && item.id === currentSubModule,
                );

                if (!section.label) {
                  return section.items.map((item) => (
                    <SidebarSubItem
                      key={item.id}
                      subItem={item}
                      currentModule={currentModule}
                      currentSubModule={activeSubModule}
                      sidebarCollapsed={sidebarCollapsed}
                    />
                  ));
                }

                return (
                  <li key={key} className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleSection(section.label)}
                      aria-expanded={!isCollapsed}
                      aria-controls={`sidebar-section-${currentModule}-${sectionIndex}`}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-[12px] font-semibold transition-colors duration-200 hover:bg-[#f5f8fc]',
                        isSectionActive ? 'text-teal-700' : 'text-[#0d1a2d]/75',
                      )}
                    >
                      <span className="min-w-0 truncate">{section.label}</span>
                      {isCollapsed ? (
                        <ChevronRight size={14} className="shrink-0" />
                      ) : (
                        <ChevronDown size={14} className="shrink-0" />
                      )}
                    </button>
                    {!isCollapsed && (
                      <ul
                        id={`sidebar-section-${currentModule}-${sectionIndex}`}
                        className="space-y-0.5"
                      >
                        {section.items.map((item) => (
                          <SidebarSubItem
                            key={item.id}
                            subItem={item}
                            currentModule={currentModule}
                            currentSubModule={activeSubModule}
                            sidebarCollapsed={sidebarCollapsed}
                            indented
                          />
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="space-y-0.5">
              {visibleSubItems.map((subItem, index, visibleItems) => {
                const prevSection = index > 0 ? visibleItems[index - 1]?.section : undefined;
                const showSection =
                  !sidebarCollapsed &&
                  !!subItem.section &&
                  subItem.section !== prevSection;

                return (
                  <Fragment key={subItem.id}>
                    {showSection && (
                      <li>
                        <div
                          className={cn(
                            'px-3 pt-3 pb-1 text-[11px] font-semibold text-muted-foreground',
                            index === 0 && 'pt-1',
                          )}
                        >
                          {subItem.section}
                        </div>
                      </li>
                    )}
                    <SidebarSubItem
                      subItem={subItem}
                      currentModule={currentModule}
                      currentSubModule={activeSubModule}
                      sidebarCollapsed={sidebarCollapsed}
                    />
                  </Fragment>
                );
              })}
            </ul>
          )
        ) : (
          !sidebarCollapsed && (
            <div className="px-3 py-4 text-[12px] text-muted-foreground text-center">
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
