import { useEffect, useState } from 'react';
import { ChevronDown, Flame, Grid2x2, Sparkles, Star } from 'lucide-react';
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

/** 哪幾個分類是展開的；只存在這台裝置，和收藏／最近使用同一套做法。 */
const EXPANDED_STORAGE_KEY = 'mps.tools-center.expanded-categories';

function readExpandedCategories(fallback: string[]): Set<string> {
  if (typeof window === 'undefined') return new Set(fallback);
  try {
    const raw = window.localStorage.getItem(EXPANDED_STORAGE_KEY);
    if (!raw) return new Set(fallback);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set(fallback);
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set(fallback);
  }
}

function writeExpandedCategories(ids: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* 私密模式或配額不足：展開狀態記不住不影響使用 */
  }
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

  // 分類預設收起來，只展開目前所在的那一類；展開狀態存在本機。
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(() =>
    readExpandedCategories(activeCategory === 'home' ? [] : [activeCategory]),
  );

  useEffect(() => {
    if (activeCategory === 'home') return;
    setExpandedCategories((prev) =>
      prev.has(activeCategory) ? prev : new Set([...prev, activeCategory]),
    );
  }, [activeCategory]);

  const toggleCategory = (categoryId: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      writeExpandedCategories(next);
      return next;
    });
  };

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
            const tools = Array.from(summary.byId.values()).filter(
              (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === category.id,
            );
            const active = activeCategory === category.id;
            const open = !sidebarCollapsed && expandedCategories.has(category.id);

            // 側欄收成 60px 圖示列時沒有展開空間，分類退回直達分類頁。
            if (sidebarCollapsed) {
              return (
                <li key={category.id}>
                  <AppLink
                    module="tools-center"
                    subModule={category.id}
                    aria-current={active ? 'page' : undefined}
                    title={`${category.label} · ${countLabel(tools.length)}`}
                    className={itemClass(active)}
                  >
                    <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', category.dotClass)} aria-hidden="true" />
                  </AppLink>
                </li>
              );
            }

            return (
              <li key={category.id}>
                <button
                  type="button"
                  onClick={() => toggleCategory(category.id)}
                  aria-expanded={open}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium transition-all duration-200',
                    active
                      ? 'bg-[#e6f6f4] text-teal-700'
                      : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                  )}
                >
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', category.dotClass)} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-left">{category.label}</span>
                  <span className={countClass(active)}>{tools.length}</span>
                  <ChevronDown
                    size={13}
                    aria-hidden="true"
                    className={cn('shrink-0 opacity-60 transition-transform duration-200', open && 'rotate-180')}
                  />
                </button>

                {open && (
                  <ul className="mb-1 ml-4 mt-0.5 space-y-0.5 border-l border-[rgba(13,26,45,0.08)] pl-2">
                    {tools.map((tool) => {
                      const Icon = tool.meta.icon;
                      const isCurrent = currentSubModule === tool.id;
                      return (
                        <li key={tool.id}>
                          <AppLink
                            module="tools-center"
                            subModule={tool.id}
                            aria-current={isCurrent ? 'page' : undefined}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.3px] no-underline transition-all duration-200',
                              isCurrent
                                ? 'bg-[#e6f6f4] font-semibold text-teal-700'
                                : 'text-[#0d1a2d]/66 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                            )}
                          >
                            <span className={cn('tool-mini shrink-0', tool.meta.iconClass)}>
                              <Icon size={10} aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                            {tool.meta.status === 'new' && (
                              <span className="shrink-0 rounded-full bg-[#dcf5a3] px-1.5 text-[9px] font-bold leading-4 text-[#3f5d1d]">
                                NEW
                              </span>
                            )}
                          </AppLink>
                        </li>
                      );
                    })}
                  </ul>
                )}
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
