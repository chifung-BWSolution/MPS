import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, Search } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_CATEGORY_BY_TOOL,
  isToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import { summarizeCatalog, useToolsCenterCatalog } from '@/components/tools-center/toolsCenterView';
import { FOCUS_TOOLS_SEARCH_EVENT } from './GlobalNav';

/**
 * 工具中心的一級菜單（深色，44px）。
 *
 * 只列功能場景：工具總覽 + 四個分類。AI、最新上架、收藏這些是屬性篩選，
 * 不放進來，免得以後每多一種篩選就要多一個一級項。
 */
export function ToolsWorkspaceBar() {
  const { currentSubModule, navigateTo } = useApp();
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const catalog = useToolsCenterCatalog(canSeeAdmin);
  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const atOverview = !isToolsCenterCategoryId(currentSubModule);

  const countOf = (categoryId: string) =>
    Array.from(summary.byId.values()).filter(
      (tool) => TOOLS_CENTER_CATEGORY_BY_TOOL[tool.id] === categoryId,
    ).length;

  useEffect(() => {
    const focus = () => inputRef.current?.focus();
    window.addEventListener(FOCUS_TOOLS_SEARCH_EVENT, focus);
    return () => window.removeEventListener(FOCUS_TOOLS_SEARCH_EVENT, focus);
  }, []);

  const submitSearch = () => {
    const q = query.trim().toLowerCase();
    if (!q) return;
    const hit = Array.from(summary.byId.values()).find((tool) =>
      `${tool.label} ${tool.meta.subtitle}`.toLowerCase().includes(q),
    );
    if (!hit) return;
    setQuery('');
    navigateTo('tools-center', hit.id);
  };

  return (
    <nav className="fixed left-0 right-0 top-[calc(var(--app-banner-h)+var(--app-globalnav-h))] z-40 flex h-[44px] items-center gap-1 overflow-hidden bg-[#0d1a2d] px-2 text-white">
      <button
        type="button"
        onClick={() => navigateTo('tools-center', 'home')}
        aria-current={atOverview ? 'page' : undefined}
        className={cn(
          'relative flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12px] font-semibold transition-colors',
          atOverview ? 'text-white' : 'text-white/60 hover:bg-white/[0.07] hover:text-white',
        )}
      >
        <LayoutGrid size={14} className={atOverview ? 'text-teal-300' : ''} aria-hidden="true" />
        <span>工具總覽</span>
        <span className={cn('text-[10px] font-bold tabular-nums', atOverview ? 'text-teal-300' : 'text-white/45')}>
          {summary.total}
        </span>
        {atOverview && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-t-full bg-teal-400" />}
      </button>

      <span className="mx-2 h-4 w-px shrink-0 bg-white/15" />

      {TOOLS_CENTER_CATEGORIES.map((category) => {
        const active = currentSubModule === category.id;
        const count = countOf(category.id);
        return (
          <button
            key={category.id}
            type="button"
            title={category.description}
            onClick={() => navigateTo('tools-center', category.id)}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12px] font-semibold transition-colors',
              active ? 'text-white' : 'text-white/60 hover:bg-white/[0.07] hover:text-white',
            )}
          >
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', category.dotClass)} aria-hidden="true" />
            <span>{category.label}</span>
            <span className={cn('text-[10px] font-bold tabular-nums', active ? 'text-teal-300' : 'text-white/45')}>
              {count}
            </span>
            {active && <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-t-full bg-teal-400" />}
          </button>
        );
      })}

      <div className="ml-auto flex h-[28px] w-[210px] shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.08] px-2 text-white/50 focus-within:border-teal-400 focus-within:bg-white/[0.12]">
        <Search size={13} className="shrink-0" aria-hidden="true" />
        <input
          ref={inputRef}
          id="tools-workspace-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submitSearch();
            }
            if (event.key === 'Escape') setQuery('');
          }}
          placeholder="搜尋工具，Enter 開啟"
          aria-label="搜尋工具"
          className="min-w-0 flex-1 border-0 bg-transparent text-[12px] text-white outline-none placeholder:text-white/40"
        />
      </div>
    </nav>
  );
}
