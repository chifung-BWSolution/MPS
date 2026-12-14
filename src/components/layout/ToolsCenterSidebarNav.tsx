import { useEffect, useState } from 'react';
import { Flame, Grid2x2, Sparkles, Star } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { cn } from '@/lib/utils';
import { TOOLS_CENTER_RECENT_EVENT, readRecentToolIds } from '@/lib/toolsCenterRecent';
import { TOOLS_CENTER_FAVORITES_EVENT, readFavoriteToolIds } from '@/lib/toolsCenterFavorites';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_CATEGORY_BY_TOOL,
  toolsCenterCategoryIdForSubModule,
} from '@/lib/toolsCenterCatalog';
import type { CatalogSummary } from '@/components/tools-center/toolsCenterView';

/**
 * 工具中心側欄（設計書 v1.0 §4.2）。
 *
 * 維度分工：左側放「探索視角（總覽 / AI / 收藏 / 最新）」與「個人工作台（最近使用）」，
 * 工作場景改由主畫面的藥丸切換。這樣同一層不會出現兩份場景清單。
 */

function countLabel(count: number) {
  return `${count} 個工具`;
}

export function ToolsCenterSidebarNav({
  currentSubModule,
  sidebarCollapsed,
  summary,
}: {
  currentSubModule: string;
  sidebarCollapsed: boolean;
  summary: CatalogSummary;
}) {
  const activeCategory = toolsCenterCategoryIdForSubModule(currentSubModule);
  const atOverview =
    !currentSubModule || currentSubModule === 'home' || activeCategory !== 'home';
  const atAi = currentSubModule === 'ai-tools';
  const atFavorites = currentSubModule === 'tools-favorites';
  const atNew = currentSubModule === 'tools-new';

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

  const recentTools = recentIds
    .map((id) => summary.byId.get(id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
    .slice(0, 3);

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

  const entries = [
    {
      id: 'home',
      label: '工具總覽',
      icon: Grid2x2,
      count: summary.total,
      active: atOverview,
    },
    {
      id: 'ai-tools',
      label: 'AI 專屬工具',
      icon: Sparkles,
      count: summary.aiCount,
      active: atAi,
    },
    {
      id: 'tools-favorites',
      label: '我的收藏',
      icon: Star,
      count: favoriteIds.length,
      active: atFavorites,
    },
    {
      id: 'tools-new',
      label: '最新上架',
      icon: Flame,
      count: summary.newCount,
      active: atNew,
    },
  ];

  return (
    <div className="space-y-1">
      <div>
        {!sidebarCollapsed && <div className="side-group">探索視角</div>}
        <ul className="space-y-0.5">
          {entries.map((entry) => {
            const Icon = entry.icon;
            // 最新上架用紅點取代數量，避免「0 個」的藥丸出現在導覽裡。
            const showCount = entry.id !== 'tools-new' || entry.count > 0;
            return (
              <li key={entry.id}>
                <AppLink
                  module="tools-center"
                  subModule={entry.id}
                  aria-current={entry.active ? 'page' : undefined}
                  title={sidebarCollapsed ? `${entry.label} · ${countLabel(entry.count)}` : undefined}
                  className={itemClass(entry.active)}
                >
                  <Icon size={15} className="shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                      {showCount ? (
                        <span className={countClass(entry.active)}>{entry.count}</span>
                      ) : null}
                    </>
                  )}
                </AppLink>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="pt-2">
        {!sidebarCollapsed && <div className="side-group">工具分類</div>}
        <ul className="space-y-0.5">
          {TOOLS_CENTER_CATEGORIES.map((category) => {
            const active = activeCategory === category.id;
            const count = Array.from(summary.byId.values()).filter(
              (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === category.id,
            ).length;
            return (
              <li key={category.id}>
                <AppLink
                  module="tools-center"
                  subModule={category.id}
                  aria-current={active ? 'page' : undefined}
                  title={sidebarCollapsed ? `${category.label} · ${countLabel(count)}` : undefined}
                  className={itemClass(active)}
                >
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', category.dotClass)} aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <>
                      <span className="min-w-0 flex-1 truncate">{category.label}</span>
                      <span className={countClass(active)}>{count}</span>
                    </>
                  )}
                </AppLink>
              </li>
            );
          })}
        </ul>
      </div>

      {recentTools.length > 0 && (
        <div className="pt-2">
          {!sidebarCollapsed ? (
            <div className="side-group flex items-center justify-between">
              <span>個人工作台</span>
              <span className="text-[9px] font-semibold tracking-normal text-[#a7b8c6]">最近使用</span>
            </div>
          ) : null}
          <ul className="space-y-0.5">
            {recentTools.map((tool) => {
              const Icon = tool.meta.icon;
              return (
                <li key={tool.id}>
                  <AppLink
                    module="tools-center"
                    subModule={tool.id}
                    title={sidebarCollapsed ? tool.label : undefined}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-[12.3px] text-[#0d1a2d]/66 no-underline transition-all duration-200 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]"
                  >
                    <span className={cn('tool-mini shrink-0', tool.meta.iconClass)}>
                      <Icon size={10} aria-hidden="true" />
                    </span>
                    {!sidebarCollapsed && <span className="min-w-0 flex-1 truncate">{tool.label}</span>}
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
