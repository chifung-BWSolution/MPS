import { useEffect, useState } from 'react';
import { Clock, Flame, Sparkles, Star } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { cn } from '@/lib/utils';
import { TOOLS_CENTER_RECENT_EVENT, readRecentToolIds } from '@/lib/toolsCenterRecent';
import { TOOLS_CENTER_FAVORITES_EVENT, readFavoriteToolIds } from '@/lib/toolsCenterFavorites';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_CATEGORY_BY_TOOL,
  TOOLS_CENTER_STAGES_BY_CATEGORY,
  toolsCenterCategoryIdForSubModule,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import type { CatalogSummary } from '@/components/tools-center/toolsCenterView';

/**
 * 工具中心側欄（二級菜單）。
 *
 * - 總覽：只放跨場景的四個橫切入口（收藏 / 最近使用 / 最新上架 / AI 工具），
 *   不再重列四個場景（那是一級菜單的事）。
 * - 場景內（含工具頁）：按工作階段分組列出該場景的工具。
 */
export function ToolsCenterSidebarNav({
  currentSubModule,
  sidebarCollapsed,
  summary,
}: {
  currentSubModule: string;
  sidebarCollapsed: boolean;
  summary: CatalogSummary;
}) {
  const activeCategoryId = toolsCenterCategoryIdForSubModule(currentSubModule);
  const activeCategory: ToolsCenterCategoryId | null =
    activeCategoryId === 'home' ? null : activeCategoryId;
  const activeTool = summary.byId.has(currentSubModule) ? currentSubModule : null;

  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentToolIds());
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => readFavoriteToolIds());

  useEffect(() => {
    const syncRecent = () => setRecentIds(readRecentToolIds());
    const syncFavorites = () => setFavoriteIds(readFavoriteToolIds());
    syncRecent();
    syncFavorites();
    window.addEventListener(TOOLS_CENTER_RECENT_EVENT, syncRecent);
    window.addEventListener(TOOLS_CENTER_FAVORITES_EVENT, syncFavorites);
    return () => {
      window.removeEventListener(TOOLS_CENTER_RECENT_EVENT, syncRecent);
      window.removeEventListener(TOOLS_CENTER_FAVORITES_EVENT, syncFavorites);
    };
  }, [currentSubModule]);

  const toTools = (ids: string[]) =>
    ids
      .map((id) => summary.byId.get(id))
      .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool));

  if (sidebarCollapsed) {
    return (
      <ul className="space-y-0.5">
        {TOOLS_CENTER_CATEGORIES.map((category) => (
          <li key={category.id}>
            <AppLink
              module="tools-center"
              subModule={category.id}
              aria-current={activeCategory === category.id ? 'page' : undefined}
              title={category.label}
              className={cn(
                'flex items-center justify-center rounded-md px-0 py-2 transition-colors',
                activeCategory === category.id
                  ? 'bg-[#e7f6f4] text-teal-700'
                  : 'text-[#0d1a2d]/70 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', category.dotClass)} />
            </AppLink>
          </li>
        ))}
      </ul>
    );
  }

  if (!activeCategory) {
    const views = [
      {
        id: 'tools-favorites',
        label: '我的收藏',
        icon: Star,
        count: toTools(favoriteIds).length,
        active: currentSubModule === 'tools-favorites',
      },
      {
        id: 'tools-recent',
        label: '最近使用',
        icon: Clock,
        count: toTools(recentIds).length,
        active: currentSubModule === 'tools-recent',
      },
      {
        id: 'tools-new',
        label: '最新上架',
        icon: Flame,
        count: summary.newCount,
        active: currentSubModule === 'tools-new',
      },
      {
        id: 'ai-tools',
        label: 'AI 工具',
        icon: Sparkles,
        count: summary.aiCount,
        active: currentSubModule === 'ai-tools',
      },
    ];

    return (
      <nav className="space-y-0.5">
        {views.map((view) => {
          const Icon = view.icon;
          return (
            <AppLink
              key={view.id}
              module="tools-center"
              subModule={view.id}
              aria-current={view.active ? 'page' : undefined}
              className={cn(
                'flex min-h-[40px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[16px] no-underline transition-colors',
                view.active
                  ? 'bg-[#e7f6f4] font-semibold text-teal-700'
                  : 'font-medium text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
              )}
            >
              <Icon size={16} className="shrink-0 opacity-85" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{view.label}</span>
              <span className="text-[12.5px] font-bold tabular-nums text-[#8095a8]">{view.count}</span>
            </AppLink>
          );
        })}
      </nav>
    );
  }

  const categoryTools = Array.from(summary.byId.values()).filter(
    (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === activeCategory,
  );
  const categoryToolIds = new Set(categoryTools.map((tool) => tool.id));
  const stageDefs = TOOLS_CENTER_STAGES_BY_CATEGORY[activeCategory];
  const stagedIds = new Set<string>();
  const stages = stageDefs
    .map((stage) => {
      const tools = stage.toolIds
        .filter((id) => categoryToolIds.has(id) && !stagedIds.has(id))
        .map((id) => summary.byId.get(id)!)
        .filter(Boolean);
      tools.forEach((tool) => stagedIds.add(tool.id));
      return { label: stage.label, tools };
    })
    .filter((stage) => stage.tools.length > 0);
  const remaining = categoryTools.filter((tool) => !stagedIds.has(tool.id));
  if (remaining.length > 0) stages.push({ label: '其他工具', tools: remaining });

  return (
    <nav className="pb-2">
      {stages.map((stage) => (
        <div key={stage.label}>
          <div className="mx-3 mb-1 mt-3 text-[13px] font-bold text-[#8095a8]">{stage.label}</div>
          {stage.tools.map((tool) => {
            const Icon = tool.meta.icon;
            const active = activeTool === tool.id;
            return (
              <AppLink
                key={tool.id}
                module="tools-center"
                subModule={tool.id}
                aria-current={active ? 'page' : undefined}
                title={tool.label}
                className={cn(
                  'flex min-h-[40px] w-full items-center gap-2.5 rounded-[10px] px-2.5 text-[16px] no-underline transition-colors',
                  active
                    ? 'bg-[#e7f6f4] font-semibold text-teal-700'
                    : 'font-medium text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                )}
              >
                <span className={cn('tool-mini shrink-0', tool.meta.iconClass)}>
                  <Icon size={11} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                {tool.meta.status === 'new' && (
                  <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#8fae3f]" aria-hidden="true" />
                )}
              </AppLink>
            );
          })}
        </div>
      ))}
      <div className="mx-3 mt-4 border-t border-[rgba(13,26,45,0.06)] pt-2.5 text-[12.5px] text-[#8095a8]">
        {categoryTools.length} 個工具在這個場景
      </div>
    </nav>
  );
}
