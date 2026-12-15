import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, Globe, LayoutGrid, PenLine, Search } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import {
  TOOLS_CENTER_CATEGORIES,
  isToolsCenterCategoryId,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import { summarizeCatalog, useToolsCenterCatalog } from '@/components/tools-center/toolsCenterView';
import { FOCUS_TOOLS_SEARCH_EVENT } from './GlobalNav';

/**
 * 工具中心的一級菜單（深色，44px）：工具總覽 + 四個功能場景。
 * 文字、字重與底線全部沿用 MPS 一級菜單那一套。
 */
const CATEGORY_ICONS: Record<ToolsCenterCategoryId, typeof Globe> = {
  'website-ops': Globe,
  'copy-distribution': PenLine,
  'media-production': Film,
  'quote-delivery': Check,
};

export function ToolsWorkspaceBar() {
  const { currentSubModule, navigateTo } = useApp();
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const catalog = useToolsCenterCatalog(canSeeAdmin);
  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);

  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const atOverview = !isToolsCenterCategoryId(currentSubModule);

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

  const itemClass = (active: boolean) =>
    cn(
      'relative flex h-[44px] items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[14px] font-medium transition-colors duration-200',
      active ? 'text-white' : 'text-white/55 hover:bg-white/[0.06] hover:text-white/90',
    );

  return (
    <nav className="fixed left-0 right-0 top-[calc(var(--app-banner-h)+var(--app-globalnav-h))] z-40 flex h-[44px] items-center gap-1 overflow-hidden bg-[#0d1a2d] px-2 text-white">
      <button
        type="button"
        onClick={() => navigateTo('tools-center', 'home')}
        aria-current={atOverview ? 'page' : undefined}
        className={itemClass(atOverview)}
      >
        <LayoutGrid size={16} className={cn('shrink-0', atOverview && 'text-teal-400')} aria-hidden="true" />
        <span>工具總覽</span>
        {atOverview && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-t-full bg-teal-400" />}
      </button>

      {TOOLS_CENTER_CATEGORIES.map((category) => {
        const active = currentSubModule === category.id;
        const Icon = CATEGORY_ICONS[category.id];
        return (
          <button
            key={category.id}
            type="button"
            title={category.tagline}
            onClick={() => navigateTo('tools-center', category.id)}
            aria-current={active ? 'page' : undefined}
            className={itemClass(active)}
          >
            <Icon size={16} className={cn('shrink-0', active && 'text-teal-400')} aria-hidden="true" />
            <span>{category.label}</span>
            {active && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-t-full bg-teal-400" />}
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
