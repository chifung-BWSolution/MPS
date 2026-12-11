import { useEffect, useState } from 'react';
import { CalendarDays, Clock3, Globe, LayoutGrid, Megaphone, Video } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { cn } from '@/lib/utils';
import { toolsCenterCategoryIdForSubModule, type ToolsCenterCategoryId } from '@/lib/toolsCenterCatalog';
import { TOOLS_CENTER_RECENT_EVENT, readRecentToolIds } from '@/lib/toolsCenterRecent';
import type { CatalogCategory, CatalogSummary } from '@/components/tools-center/toolsCenterView';

/**
 * 工具中心專用側欄（現代版面）：總覽入口 → 工作場景分組 → 最近使用。
 *
 * 四個分類仍是二級導航，只是加上群組標題與數量徽章，避免側欄變成一排
 * 扁平的過濾清單；篩選條件一律留在主畫面工具列，側欄只負責切換場景。
 */

const CATEGORY_ICONS: Record<ToolsCenterCategoryId, LucideIcon> = {
  'website-ops': Globe,
  marketing: Megaphone,
  'event-planning': CalendarDays,
  'video-production': Video,
};

function countLabel(count: number) {
  return `${count} 個工具`;
}

export function ToolsCenterSidebarNav({
  currentSubModule,
  sidebarCollapsed,
  catalog,
  summary,
}: {
  currentSubModule: string;
  sidebarCollapsed: boolean;
  catalog: CatalogCategory[];
  summary: CatalogSummary;
}) {
  const atOverview = !currentSubModule || currentSubModule === 'home';
  const activeCategory = toolsCenterCategoryIdForSubModule(currentSubModule);

  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentToolIds());
  useEffect(() => {
    const sync = () => setRecentIds(readRecentToolIds());
    sync();
    window.addEventListener(TOOLS_CENTER_RECENT_EVENT, sync);
    return () => window.removeEventListener(TOOLS_CENTER_RECENT_EVENT, sync);
  }, [currentSubModule]);

  const recentTools = recentIds
    .map((id) => summary.byId.get(id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool));

  return (
    <div className="space-y-1">
      <AppLink
        module="tools-center"
        subModule="home"
        aria-current={atOverview ? 'page' : undefined}
        title={sidebarCollapsed ? `全部工具 · ${countLabel(summary.total)}` : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium no-underline transition-all duration-200',
          atOverview
            ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
            : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
          sidebarCollapsed && 'justify-center px-0',
        )}
      >
        <LayoutGrid size={15} className="shrink-0" aria-hidden="true" />
        {!sidebarCollapsed && (
          <>
            <span className="min-w-0 flex-1 truncate">全部工具</span>
            <span
              className={cn(
                'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none',
                atOverview ? 'bg-white/70 text-teal-700' : 'bg-[#eef4f8] text-[#4f6a7e]',
              )}
            >
              {summary.total}
            </span>
          </>
        )}
      </AppLink>

      <div className="pt-2">
        {!sidebarCollapsed && <div className="side-group">工作場景</div>}
        <ul className="space-y-0.5">
          {catalog.map(({ category, tools }) => {
            const Icon = CATEGORY_ICONS[category.id];
            const active = !atOverview && activeCategory === category.id;
            const hasNew = tools.some((tool) => tool.meta.status === 'new');
            return (
              <li key={category.id}>
                <AppLink
                  module="tools-center"
                  subModule={category.id}
                  aria-current={active ? 'page' : undefined}
                  title={sidebarCollapsed ? `${category.label} · ${countLabel(tools.length)}` : undefined}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium no-underline transition-all duration-200',
                    active
                      ? 'bg-[#e6f6f4] text-teal-700 shadow-[inset_3px_0_0_#0d9488]'
                      : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                    sidebarCollapsed && 'justify-center px-0',
                  )}
                >
                  <Icon size={15} className="shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate">{category.label}</span>
                      {hasNew && (
                        <span
                          className="h-1 w-1 shrink-0 rounded-full bg-emerald-500"
                          aria-label="有新上架工具"
                        />
                      )}
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none',
                          active ? 'bg-white/70 text-teal-700' : 'bg-[#eef4f8] text-[#4f6a7e]',
                        )}
                      >
                        {tools.length}
                      </span>
                    </>
                  )}
                </AppLink>
              </li>
            );
          })}
        </ul>
      </div>

      {!sidebarCollapsed && recentTools.length > 0 && (
        <div className="pt-2">
          <div className="side-group flex items-center gap-1">
            <Clock3 size={10} aria-hidden="true" />
            最近使用
          </div>
          <ul className="space-y-0.5">
            {recentTools.map((tool) => {
              const Icon = tool.meta.icon;
              return (
                <li key={tool.id}>
                  <AppLink
                    module="tools-center"
                    subModule={tool.id}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-[12.5px] text-[#0d1a2d]/66 no-underline transition-all duration-200 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]"
                  >
                    <Icon size={13} className="shrink-0 opacity-70" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                  </AppLink>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
