import { useEffect, useState, type CSSProperties } from 'react';
import { ChevronDown, Flame, Sparkles } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { cn } from '@/lib/utils';
import { TOOLS_CENTER_RECENT_EVENT, readRecentToolIds } from '@/lib/toolsCenterRecent';
import { TOOLS_CENTER_FAVORITES_EVENT, readFavoriteToolIds } from '@/lib/toolsCenterFavorites';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_CATEGORY_BY_TOOL,
  isToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import type { CatalogSummary } from '@/components/tools-center/toolsCenterView';

/**
 * 工具中心側欄。
 *
 * 照 APP Store 的 sitemap 做：具名 section → icon 項目，當前項用該場景色系填底。
 * 一級只放功能場景，所以總覽時這裡是目錄地圖；進了某個場景就只列那一類。
 */

const TINTS: Record<string, [string, string, string]> = {
  fav: ['#fdf5e6', '#f6e3bd', '#96650f'],
  recent: ['#e7f6f4', '#c9e9e4', '#0f766e'],
  explore: ['#f1f5f9', '#dbe4ec', '#3f5a72'],
  'website-ops': ['#eef3ff', '#cfdcff', '#2350c9'],
  marketing: ['#fdeef2', '#fad3dd', '#b8324f'],
  'event-planning': ['#fdf5e6', '#f6e3bd', '#96650f'],
  'video-production': ['#f2efff', '#ddd5ff', '#5b3fd0'],
};

/** 哪幾個分組是展開的；只存在這台裝置，和收藏／最近使用同一套做法。 */
const EXPANDED_STORAGE_KEY = 'mps.tools-center.expanded-categories';

function readExpanded(fallback: string[]): Set<string> {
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

function writeExpanded(ids: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* 私密模式或配額不足：記不住不影響使用 */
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
  const scene = isToolsCenterCategoryId(currentSubModule) ? currentSubModule : null;
  const atOverview = !scene;
  const atAi = currentSubModule === 'ai-tools';
  const atNew = currentSubModule === 'tools-new';
  const activeTool = summary.byId.has(currentSubModule) ? currentSubModule : null;
  const activeCategory =
    activeTool && TOOLS_CENTER_CATEGORY_BY_TOOL[activeTool]
      ? TOOLS_CENTER_CATEGORY_BY_TOOL[activeTool]
      : scene;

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

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    readExpanded(activeCategory ? [activeCategory] : ['recent', 'fav']),
  );

  useEffect(() => {
    if (!activeCategory) return;
    setExpanded((prev) => (prev.has(activeCategory) ? prev : new Set([...prev, activeCategory])));
  }, [activeCategory]);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeExpanded(next);
      return next;
    });
  };

  const toTools = (ids: string[]) =>
    ids
      .map((id) => summary.byId.get(id))
      .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool));

  const toolsInCategory = (categoryId: string) =>
    Array.from(summary.byId.values()).filter(
      (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === categoryId,
    );

  const favoriteTools = toTools(favoriteIds);
  const recentTools = toTools(recentIds);

  interface Section {
    id: string;
    label: string;
    tools: typeof recentTools;
    /** 非工具項，例如「AI 專屬工具」這種檢視入口。 */
    links?: Array<{ id: string; label: string; icon: typeof Sparkles; active: boolean; count?: number }>;
  }

  const exploreSection: Section = {
    id: 'explore',
    label: '探索視角',
    tools: [],
    links: [
      { id: 'ai-tools', label: 'AI 專屬工具', icon: Sparkles, active: atAi, count: summary.aiCount },
      { id: 'tools-new', label: '最新上架', icon: Flame, active: atNew, count: summary.newCount },
    ],
  };

  const sections: Section[] = scene
    ? [
        { id: scene, label: '全部工具', tools: toolsInCategory(scene) },
        {
          id: 'recent',
          label: '最近使用',
          tools: recentTools.filter((tool) => tool.id && TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === scene),
        },
        exploreSection,
      ]
    : [
        { id: 'fav', label: '我的收藏', tools: favoriteTools },
        { id: 'recent', label: '最近使用', tools: recentTools },
        ...TOOLS_CENTER_CATEGORIES.map((category) => ({
          id: category.id,
          label: category.label,
          tools: toolsInCategory(category.id),
        })),
        exploreSection,
      ].filter((section) => section.tools.length > 0 || section.links?.length);

  const atSceneHome = atOverview;

  const itemClass = (active: boolean) => {
    const base =
      'flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12px] font-medium no-underline transition-colors duration-150';
    const state = active
      ? 'border-transparent font-bold bg-[#e7f6f4] text-teal-700'
      : 'border-transparent text-[#0d1a2d]/66 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]';
    return cn(base, state, sidebarCollapsed && 'justify-center px-0');
  };

  if (sidebarCollapsed) {
    return (
      <ul className="space-y-0.5">
        <li>
          <AppLink
            module="tools-center"
            subModule="home"
            aria-current={atSceneHome ? 'page' : undefined}
            title="工具總覽"
            className={itemClass(atSceneHome)}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
          </AppLink>
        </li>
        {TOOLS_CENTER_CATEGORIES.map((category) => (
          <li key={category.id}>
            <AppLink
              module="tools-center"
              subModule={category.id}
              aria-current={scene === category.id ? 'page' : undefined}
              title={category.label}
              className={itemClass(scene === category.id)}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', category.dotClass)} />
            </AppLink>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="space-y-1">
      {!scene && (
        <AppLink
          module="tools-center"
          subModule="home"
          aria-current={atSceneHome ? 'page' : undefined}
          className={cn(
            'mx-2 flex items-center gap-2 rounded-md px-3 py-2 text-[12.5px] font-semibold no-underline transition-colors',
            atSceneHome
              ? 'bg-[#e7f6f4] text-teal-700'
              : 'text-[#0d1a2d]/72 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
          )}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
          工具總覽
          <span className="ml-auto text-[10px] font-bold tabular-nums text-[#8095a8]">{summary.total}</span>
        </AppLink>
      )}

      {sections.map((section) => {
        const open = expanded.has(section.id);
        const tint = TINTS[section.id] ?? TINTS.explore;
        const styleVars = {
          ['--tint-bg' as string]: tint[0],
          ['--tint-line' as string]: tint[1],
          ['--tint-fg' as string]: tint[2],
        } as CSSProperties;
        return (
          <div key={section.id} className="pt-1" style={styleVars}>
            <button
              type="button"
              onClick={() => toggle(section.id)}
              aria-expanded={open}
              className="flex w-full items-center gap-1.5 px-3.5 pb-1 pt-2 text-left text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#8095a8] transition-colors hover:text-[#1e3a53]"
            >
              <span>{section.label}</span>
              <span className="ml-auto text-[9.5px] font-bold tracking-normal tabular-nums">
                {section.links ? section.links.length : section.tools.length}
              </span>
              <ChevronDown
                size={11}
                aria-hidden="true"
                className={cn('shrink-0 opacity-70 transition-transform duration-200', open && 'rotate-180')}
              />
            </button>

            {open && section.links
              ? section.links.map((link) => {
                  const Icon = link.icon;
                  return (
                    <AppLink
                      key={link.id}
                      module="tools-center"
                      subModule={link.id}
                      aria-current={link.active ? 'page' : undefined}
                      className={cn(
                        'mx-1.5 mb-0.5 flex min-h-[30px] items-center gap-2 rounded-lg border border-transparent px-2.5 text-[12px] font-medium no-underline transition-colors',
                        link.active
                          ? 'border-[var(--tint-line)] bg-[var(--tint-bg)] font-bold text-[var(--tint-fg)]'
                          : 'text-[#0d1a2d]/66 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                      )}
                    >
                      <Icon size={14} aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate">{link.label}</span>
                      {typeof link.count === 'number' && (
                        <span className="text-[10px] font-bold tabular-nums text-[#8095a8]">{link.count}</span>
                      )}
                    </AppLink>
                  );
                })
              : null}

            {open && !section.links
              ? section.tools.map((tool) => {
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
                        'mx-1.5 mb-0.5 flex min-h-[30px] items-center gap-2 rounded-lg border px-2.5 text-[12px] font-medium no-underline transition-colors',
                        active
                          ? 'border-[var(--tint-line)] bg-[var(--tint-bg)] font-bold text-[var(--tint-fg)]'
                          : 'border-transparent text-[#0d1a2d]/66 hover:bg-[#f4f8fb] hover:text-[#0d1a2d]',
                      )}
                    >
                      <span className={cn('tool-mini shrink-0', tool.meta.iconClass)}>
                        <Icon size={10} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{tool.label}</span>
                      {tool.meta.status === 'new' && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#8fae3f]" aria-hidden="true" />
                      )}
                    </AppLink>
                  );
                })
              : null}
          </div>
        );
      })}
    </div>
  );
}
