import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Search, Star, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_CATEGORY_BY_TOOL,
  isToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import {
  TOOLS_CENTER_FAVORITES_EVENT,
  readFavoriteToolIds,
  toggleFavoriteTool,
} from '@/lib/toolsCenterFavorites';
import { TOOLS_CENTER_RECENT_EVENT, readRecentToolIds } from '@/lib/toolsCenterRecent';
import { summarizeCatalog, useToolsCenterCatalog } from '@/components/tools-center/toolsCenterView';
import type { ToolsCenterLifecycleStatus } from '@/components/tools-center/toolsCenterCatalogMeta';

/**
 * 工具面板：全局導航列上的工具啟動器。
 *
 * 與工具中心頁的差別只在入口與形態；資料仍走同一份目錄，
 * 所以權限、已下架與計數不會出現兩套答案。
 */

const STATUS_LABEL: Record<ToolsCenterLifecycleStatus, string> = {
  live: '已上線',
  new: 'NEW',
  demo: 'DEMO',
};

const STATUS_CLASS: Record<ToolsCenterLifecycleStatus, string> = {
  live: 'bg-[#e6f7f1] text-[#0f9d76]',
  new: 'bg-[#e9efff] text-[#3b6ff5]',
  demo: 'bg-[#fdf3e3] text-[#b45309]',
};

type FilterId = 'all' | 'ai' | 'fav' | (typeof TOOLS_CENTER_CATEGORIES)[number]['id'];

export function ToolsPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigateTo } = useApp();
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const catalog = useToolsCenterCatalog(canSeeAdmin);
  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterId>('all');
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter('all');
    setRecentIds(readRecentToolIds());
    setFavoriteIds(readFavoriteToolIds());
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    const syncRecent = () => setRecentIds(readRecentToolIds());
    const syncFavorites = () => setFavoriteIds(readFavoriteToolIds());
    window.addEventListener(TOOLS_CENTER_RECENT_EVENT, syncRecent);
    window.addEventListener(TOOLS_CENTER_FAVORITES_EVENT, syncFavorites);
    return () => {
      window.removeEventListener(TOOLS_CENTER_RECENT_EVENT, syncRecent);
      window.removeEventListener(TOOLS_CENTER_FAVORITES_EVENT, syncFavorites);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const allTools = useMemo(
    () =>
      catalog.flatMap(({ tools }) =>
        tools.filter((tool) => !tool.retired),
      ),
    [catalog],
  );

  const counts = useMemo(() => {
    const byFilter: Record<string, number> = { all: allTools.length, ai: 0, fav: favoriteIds.length };
    for (const tool of allTools) if (tool.meta.ai) byFilter.ai += 1;
    for (const category of TOOLS_CENTER_CATEGORIES) {
      byFilter[category.id] = allTools.filter(
        (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === category.id,
      ).length;
    }
    return byFilter;
  }, [allTools, favoriteIds.length]);

  const visibleTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allTools.filter((tool) => {
      if (filter === 'ai' && !tool.meta.ai) return false;
      if (filter === 'fav' && !favoriteIds.includes(tool.id)) return false;
      if (isToolsCenterCategoryId(filter) && TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] !== filter) return false;
      if (!q) return true;
      return `${tool.label} ${tool.meta.subtitle} ${tool.meta.description}`.toLowerCase().includes(q);
    });
  }, [allTools, favoriteIds, filter, query]);

  const recentTools = recentIds
    .map((id) => summary.byId.get(id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
    .slice(0, 3);

  const favoriteTools = favoriteIds
    .map((id) => summary.byId.get(id))
    .filter((tool): tool is NonNullable<typeof tool> => Boolean(tool))
    .slice(0, 3);

  const openTool = (toolId: string) => {
    onClose();
    navigateTo('tools-center', toolId);
  };

  const openToolsCenter = () => {
    onClose();
    navigateTo('tools-center', 'home');
  };

  const filters: Array<{ id: FilterId; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'ai', label: 'AI 工具' },
    ...TOOLS_CENTER_CATEGORIES.map((category) => ({ id: category.id as FilterId, label: category.label })),
    { id: 'fav', label: '我的收藏' },
  ];

  return (
    <>
      <div
        aria-hidden={!open}
        onClick={onClose}
        className={cn(
          'fixed inset-x-0 bottom-0 z-[60] bg-[rgba(8,18,30,0.36)] transition-opacity duration-150',
          'top-[calc(56px+var(--app-banner-h))]',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="工具中心"
        className={cn(
          'fixed left-1/2 z-[70] flex w-[936px] max-w-[calc(100vw-48px)] -translate-x-1/2 flex-col overflow-hidden rounded-[14px] border border-[rgba(13,26,45,0.1)] bg-white shadow-[0_16px_40px_-20px_rgba(11,27,43,0.42),0_2px_6px_rgba(11,27,43,0.06)] transition-all duration-150',
          'top-[calc(62px+var(--app-banner-h))] max-h-[calc(100vh-86px-var(--app-banner-h))]',
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none -translate-y-1.5 opacity-0',
        )}
      >
        <div className="px-3 pt-3">
          <div className="flex h-10 items-center gap-2 rounded-[10px] border border-[rgba(13,26,45,0.12)] bg-[#f7fafc] px-2.5 text-[#7c93a6] focus-within:border-teal-500 focus-within:bg-white">
            <Search size={15} className="shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜尋工具名稱或用途"
              aria-label="搜尋工具"
              className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-[#0b1b2b] outline-none placeholder:text-[#8095a8]"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉工具面板"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#7c93a6] transition-colors hover:bg-[#eef4f8] hover:text-[#0b1b2b]"
            >
              <X size={13} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-2.5">
            {filters.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    'flex h-[26px] items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold transition-colors',
                    active
                      ? 'border-[#c9e9e4] bg-[#e7f6f4] text-teal-700'
                      : 'border-transparent text-[#5c7488] hover:bg-[#f4f8fb] hover:text-[#0b1b2b]',
                  )}
                >
                  {item.label}
                  <span className={cn('text-[10px]', active ? 'text-teal-700/70' : 'text-[#9aafc0]')}>
                    {counts[item.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5 grid min-h-0 flex-1 grid-cols-[1fr_224px] border-t border-[rgba(13,26,45,0.08)]">
          <div className="grid content-start gap-2 overflow-y-auto p-3 [grid-template-columns:repeat(2,minmax(0,1fr))]">
            {visibleTools.length === 0 && (
              <p className="col-span-2 py-7 text-center text-[12px] text-[#9aafc0]">沒有符合的工具</p>
            )}
            {visibleTools.map((tool) => {
              const Icon = tool.meta.icon;
              const favorite = favoriteIds.includes(tool.id);
              return (
                <div
                  key={tool.id}
                  className="group relative flex items-start gap-2.5 rounded-[10px] border border-[rgba(13,26,45,0.1)] bg-white p-2.5 transition-all hover:-translate-y-px hover:border-[#c9e9e4] hover:shadow-[0_6px_16px_-12px_rgba(11,27,43,0.45)]"
                >
                  <button
                    type="button"
                    onClick={() => openTool(tool.id)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <span className={cn('flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg', tool.meta.iconClass)}>
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-bold leading-tight">{tool.label}</span>
                      <span className="mt-1 flex items-center gap-1.5">
                        <span className="truncate text-[10.5px] text-[#8095a8]">{tool.meta.subtitle}</span>
                        <span className={cn('shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none', STATUS_CLASS[tool.meta.status])}>
                          {STATUS_LABEL[tool.meta.status]}
                        </span>
                        {tool.meta.ai && (
                          <span className="shrink-0 rounded-full bg-[#e7f6f4] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-teal-700">
                            AI
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleFavoriteTool(tool.id);
                      setFavoriteIds(readFavoriteToolIds());
                    }}
                    aria-pressed={favorite}
                    aria-label={`${favorite ? '取消收藏' : '收藏'} ${tool.label}`}
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors',
                      favorite ? 'text-[#e0a83a]' : 'text-[#cfdde8] hover:bg-[#f4f8fb] hover:text-[#e0a83a]',
                    )}
                  >
                    <Star size={13} fill={favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 border-l border-[rgba(13,26,45,0.08)] bg-[#f7fafc] p-3">
            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.09em] text-[#8095a8]">最近使用</p>
              {recentTools.length === 0 ? (
                <p className="px-1.5 py-1 text-[11px] text-[#9aafc0]">尚未開啟過工具</p>
              ) : (
                recentTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => openTool(tool.id)}
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] font-semibold text-[#1e3a53] transition-colors hover:bg-white hover:text-teal-700"
                  >
                    <span className="truncate">{tool.label}</span>
                  </button>
                ))
              )}
            </div>

            <div>
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.09em] text-[#8095a8]">我的收藏</p>
              {favoriteTools.length === 0 ? (
                <p className="px-1.5 py-1 text-[11px] text-[#9aafc0]">尚未釘選工具</p>
              ) : (
                favoriteTools.map((tool) => (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => openTool(tool.id)}
                    className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] font-semibold text-[#1e3a53] transition-colors hover:bg-white hover:text-teal-700"
                  >
                    <span className="truncate">{tool.label}</span>
                  </button>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={openToolsCenter}
              className="mt-auto flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[rgba(13,26,45,0.12)] bg-white px-2 text-[11.5px] font-semibold text-[#1e3a53] transition-colors hover:border-[#c9e9e4] hover:bg-[#e7f6f4] hover:text-teal-700"
            >
              在完整頁面打開工具中心
              <ArrowRight size={12} className="shrink-0" />
            </button>
          </div>
        </div>

        <div className="flex h-9 shrink-0 items-center justify-between border-t border-[rgba(13,26,45,0.08)] bg-[#f7fafc] px-3 text-[10.5px] text-[#8095a8]">
          <span>
            {visibleTools.length} / {allTools.length} 個工具
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-[rgba(13,26,45,0.12)] bg-white px-1 py-0.5 text-[10px]">↵</kbd>
              開啟
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-[rgba(13,26,45,0.12)] bg-white px-1 py-0.5 text-[10px]">esc</kbd>
              關閉
            </span>
          </span>
        </div>
      </section>
    </>
  );
}
