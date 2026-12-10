import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Flame,
  Layers,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { mainMenuItems, useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { PageHero, SectionHeader as ModernSectionHeader } from '@/components/layout/modern/PageHero';
import {
  TOOLS_CENTER_CATEGORIES,
  TOOLS_CENTER_TOOL_IDS_BY_CATEGORY,
  type ToolsCenterCategory,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import {
  getToolMeta,
  type ToolsCenterToolMeta,
  type ToolsCenterToolStatus,
} from './toolsCenterCatalogMeta';

type StatusFilter = 'all' | ToolsCenterToolStatus;

interface CatalogTool {
  id: string;
  label: string;
  meta: ToolsCenterToolMeta;
}

interface CatalogCategory {
  category: ToolsCenterCategory;
  tools: CatalogTool[];
}

const TOOLS_CENTER_SUBMENU_BY_ID = new Map(
  (mainMenuItems.find((menu) => menu.id === 'tools-center')?.subMenus ?? []).map((item) => [
    item.id,
    item,
  ]),
);

const STATUS_LABELS: Record<StatusFilter, string> = {
  all: '全部狀態',
  new: '新上架',
  ai: 'AI 工具',
  demo: 'Demo',
  live: '已上線',
};

const STATUS_STYLES: Record<ToolsCenterToolStatus, { label: string; className: string }> = {
  new: { label: 'NEW', className: 'border-teal-200 bg-teal-50 text-teal-700' },
  demo: { label: 'DEMO', className: 'border-amber-200 bg-amber-50 text-amber-700' },
  ai: { label: 'AI', className: 'border-blue-200 bg-blue-50 text-blue-700' },
  live: { label: '已上線', className: 'border-slate-200 bg-slate-50 text-slate-500' },
};

function StatusBadge({ status }: { status: ToolsCenterToolStatus }) {
  const style = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex h-[19px] shrink-0 items-center gap-1 rounded border px-1.5 text-[9.5px] font-medium leading-none ${style.className}`}
    >
      {status === 'live' && <span className="h-1 w-1 rounded-full bg-emerald-500" />}
      {style.label}
    </span>
  );
}

/** 現代版卡片：品牌色漸層 icon tile、狀態 pill、虛線頁腳。 */
const MODERN_TOOL_ACCENT: Record<string, { from: string; to: string; glow: string; shadow: string }> = {
  'readdy-framer': { from: '#5b8cff', to: '#2f5ee8', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'alt-pilot': { from: '#2dd4bf', to: '#0d9488', glow: 'rgba(13,148,136,.18)', shadow: 'rgba(13,148,136,.34)' },
  'social-automation': { from: '#f4688f', to: '#d83f68', glow: 'rgba(224,71,111,.18)', shadow: 'rgba(224,71,111,.32)' },
  crosspost: { from: '#5b8cff', to: '#3b6ff5', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'tone-rewrite': { from: '#9b7cfc', to: '#7c5cfc', glow: 'rgba(124,92,252,.18)', shadow: 'rgba(124,92,252,.32)' },
  'quote-event': { from: '#f3b74a', to: '#d99119', glow: 'rgba(217,145,25,.18)', shadow: 'rgba(217,145,25,.32)' },
  'quote-web': { from: '#38bdf8', to: '#0e7490', glow: 'rgba(14,116,144,.18)', shadow: 'rgba(14,116,144,.32)' },
  'quote-esign': { from: '#34d399', to: '#0f9d76', glow: 'rgba(16,163,127,.18)', shadow: 'rgba(16,163,127,.32)' },
  'script-storyboard': { from: '#818cf8', to: '#4f46e5', glow: 'rgba(99,102,241,.18)', shadow: 'rgba(99,102,241,.32)' },
  'ai-video-prompt': { from: '#a78bfa', to: '#7c3aed', glow: 'rgba(124,58,237,.18)', shadow: 'rgba(124,58,237,.32)' },
  'cantonese-vo-prompt': { from: '#fb7185', to: '#e11d48', glow: 'rgba(225,29,72,.16)', shadow: 'rgba(225,29,72,.3)' },
};

const MODERN_STATUS_LABELS: Record<ToolsCenterToolStatus, string> = {
  live: '已上線',
  new: 'NEW',
  ai: 'AI',
  demo: 'DEMO',
};

function ModernToolCard({ tool }: { tool: CatalogTool }) {
  const meta = tool.meta;
  const Icon = meta.icon;
  const accent = MODERN_TOOL_ACCENT[tool.id] ?? {
    from: '#5eead4',
    to: '#0d9488',
    glow: 'rgba(13,148,136,.18)',
    shadow: 'rgba(13,148,136,.32)',
  };

  return (
    <AppLink
      module="tools-center"
      subModule={tool.id}
      aria-label={`開啟 ${tool.label}`}
      className="m-card m-card--hover m-tool"
      style={
        {
          '--m-tool-glow': accent.glow,
          '--m-tool-shadow': accent.shadow,
        } as CSSProperties
      }
    >
      <div className="m-tool-top">
        <span
          className="m-tool-icon"
          style={{ background: `linear-gradient(145deg, ${accent.from}, ${accent.to})` }}
        >
          <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
        </span>
        <span className={`m-tool-status ${meta.status}`}>{MODERN_STATUS_LABELS[meta.status]}</span>
      </div>
      <h3>{tool.label}</h3>
      <div className="m-tool-sub">{meta.subtitle}</div>
      <p>{meta.description}</p>
      <div className="m-tool-foot">
        <span>{meta.updatedLabel}</span>
        <span className="m-tool-go" aria-hidden="true">
          <ArrowRight size={13} />
        </span>
      </div>
    </AppLink>
  );
}

function ToolCard({ tool }: { tool: CatalogTool }) {
  const meta = tool.meta;
  const Icon = meta.icon;
  return (
    <AppLink
      module="tools-center"
      subModule={tool.id}
      aria-label={`開啟 ${tool.label}`}
      className="group flex min-h-[204px] flex-col rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-[18px] pb-0 pt-[18px] text-inherit no-underline shadow-card transition-[box-shadow,border-color] duration-200 hover:border-teal-200 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 focus-visible:ring-offset-2"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${meta.iconClass}`}
        >
          <Icon size={19} strokeWidth={1.8} />
        </div>
        <div className="min-w-0 flex-1 pt-px">
          <h3 className="truncate text-[15.5px] font-semibold leading-tight tracking-tight text-[#0d1a2d]">
            {tool.label}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{meta.subtitle}</p>
        </div>
        <StatusBadge status={meta.status} />
      </div>

      <p className="mt-3.5 line-clamp-2 min-h-[41px] text-[12.5px] leading-[1.64] text-muted-foreground">
        {meta.description}
      </p>

      <div className="mt-auto flex min-h-[43px] items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.07)]">
        <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
          <Clock size={11} />
          {meta.updatedLabel}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
          開啟工具
          <ArrowRight
            size={11}
            className="transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </span>
      </div>
    </AppLink>
  );
}

function SectionHeader({
  category,
  count,
  activeCategory,
}: {
  category: ToolsCenterCategory;
  count: number;
  activeCategory?: boolean;
}) {
  return (
    <div className="mb-3 flex min-w-0 items-center gap-3">
      <div className="flex shrink-0 items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${category.dotClass}`} />
        <h2
          id={`tools-section-${category.id}`}
          className="whitespace-nowrap text-[18px] font-bold tracking-tight text-[#0d1a2d]"
        >
          {activeCategory ? '全部工具' : category.label}
        </h2>
        <span className="whitespace-nowrap text-[11px] text-muted-foreground">
          {count} 個工具
        </span>
      </div>
      <p className="hidden min-w-0 flex-1 truncate text-[12px] text-muted-foreground md:block">
        {activeCategory ? '此分類下的所有工具；點擊卡片即可開啟。' : category.description}
      </p>
      <div className="hidden h-px w-14 shrink-0 bg-[rgba(13,26,45,0.06)] lg:block" />
      {!activeCategory && (
        <AppLink
          module="tools-center"
          subModule={category.id}
          className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-teal-700 no-underline hover:underline"
        >
          查看全部
          <ArrowRight size={12} />
        </AppLink>
      )}
    </div>
  );
}

export function ToolsCenterCatalog({ categoryId }: { categoryId?: ToolsCenterCategoryId }) {
  const { systemUser } = useAuth();
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // 切換分類時不把上一個分類的關鍵字帶過去，避免一進去就空白。
  useEffect(() => {
    setQuery('');
    setStatusFilter('all');
  }, [categoryId]);

  const catalog = useMemo<CatalogCategory[]>(() => {
    return TOOLS_CENTER_CATEGORIES.map((category) => {
      const tools = TOOLS_CENTER_TOOL_IDS_BY_CATEGORY[category.id]
        .map((toolId) => {
          const subMenu = TOOLS_CENTER_SUBMENU_BY_ID.get(toolId);
          if (!subMenu || subMenu.retired) return null;
          if (subMenu.adminOnly && !canSeeAdmin) return null;
          return {
            id: toolId,
            label: subMenu.label,
            meta: getToolMeta(toolId),
          } satisfies CatalogTool;
        })
        .filter((tool): tool is CatalogTool => Boolean(tool));
      return { category, tools };
    });
  }, [canSeeAdmin]);

  const activeCategory = categoryId
    ? TOOLS_CENTER_CATEGORIES.find((category) => category.id === categoryId)
    : undefined;
  const activeData = activeCategory
    ? catalog.find((item) => item.category.id === activeCategory.id)
    : undefined;

  const allVisibleTools = catalog.flatMap((item) => item.tools);
  const totalTools = allVisibleTools.length;
  const newCount = allVisibleTools.filter((tool) => tool.meta.status === 'new').length;
  const visibleCategoryCount = catalog.filter((item) => item.tools.length > 0).length;
  const scopedTools = activeData?.tools ?? allVisibleTools;
  const aiCount = scopedTools.filter((tool) => tool.meta.status === 'ai').length;
  const scopedNewCount = scopedTools.filter((tool) => tool.meta.status === 'new').length;

  const categoryMeta = activeData
    ? [
        `${activeData.tools.length} 個工具`,
        activeData.tools.some((tool) => tool.meta.status === 'new')
          ? `${activeData.tools.filter((tool) => tool.meta.status === 'new').length} 個新上架`
          : null,
        activeData.tools.some((tool) => tool.meta.status === 'ai')
          ? `${activeData.tools.filter((tool) => tool.meta.status === 'ai').length} 個 AI 工具`
          : null,
        activeData.tools.some((tool) => tool.meta.status === 'demo')
          ? `${activeData.tools.filter((tool) => tool.meta.status === 'demo').length} 個 Demo`
          : null,
        activeData.tools.every((tool) => tool.meta.status === 'live')
          ? `${activeData.tools.length} 個已上線`
          : null,
      ].filter((item): item is string => Boolean(item)).slice(0, 3)
    : [
        `${visibleCategoryCount} 個分類`,
        `${totalTools} 個工具`,
        `${newCount} 個新上架`,
      ];

  const normalizedQuery = query.trim().toLowerCase();
  const filteredCategories = useMemo(() => {
    const scoped = activeCategory
      ? catalog.filter((item) => item.category.id === activeCategory.id)
      : catalog;

    return scoped
      .map(({ category, tools }) => {
        const matchingTools = tools.filter((tool) => {
          if (statusFilter !== 'all' && tool.meta.status !== statusFilter) return false;
          if (!normalizedQuery) return true;
          return [tool.label, tool.meta.subtitle, tool.meta.description, category.label, category.description]
            .join(' ')
            .toLowerCase()
            .includes(normalizedQuery);
        });
        return { category, tools: matchingTools };
      })
      .filter((item) => item.tools.length > 0);
  }, [activeCategory, catalog, normalizedQuery, statusFilter]);

  const hasFilters = Boolean(normalizedQuery) || statusFilter !== 'all';
  const resetFilters = () => {
    setQuery('');
    setStatusFilter('all');
  };

  const title = activeCategory ? activeCategory.label : '工具中心';
  const subtitle = activeCategory
    ? activeCategory.description
    : '由選題、製作到交付，在同一個工作台完成。';
  const searchPlaceholder = activeCategory
    ? `搜尋${activeCategory.label}工具…`
    : '搜尋工具、用途或關鍵字…';

  return (
    <div className="space-y-5">
      {isModern ? (
        <>
          <PageHero
            kicker={activeCategory ? `工具中心 · ${activeCategory.label}` : '工具中心 · 工作台'}
            title={title}
            badge={
              activeCategory
                ? `${scopedTools.length} 個工具`
                : `${scopedTools.length} 個工具 · ${visibleCategoryCount} 個工作場景`
            }
            description={subtitle}
            search={{
              value: query,
              onChange: setQuery,
              placeholder: searchPlaceholder,
              ariaLabel: '搜尋工具',
            }}
            stats={[
              {
                label: '可用工具',
                icon: <Wrench aria-hidden="true" />,
                value: scopedTools.length,
                unit: '個',
                foot: <span>橫跨 {visibleCategoryCount} 個工作場景</span>,
              },
              {
                label: '工具分類',
                icon: <Layers aria-hidden="true" />,
                value: visibleCategoryCount,
                unit: '個',
                foot: <span>扁平兩層，沒有第三層</span>,
              },
              {
                label: 'AI 工具',
                icon: <Sparkles aria-hidden="true" />,
                value: aiCount,
                unit: '個',
                foot: <span>由目錄標記</span>,
              },
              {
                label: '新上架',
                icon: <Flame aria-hidden="true" />,
                value: scopedNewCount,
                unit: '個',
                foot: <span>狀態為 NEW</span>,
              },
            ]}
          />
          <div className="m-chips" role="group" aria-label="篩選工具狀態">
            {(Object.keys(STATUS_LABELS) as StatusFilter[]).map((status) => (
              <button
                key={status}
                type="button"
                className="m-chip"
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {STATUS_LABELS[status]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
            <p className="mt-1 text-[14px] text-muted-foreground">{subtitle}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              {categoryMeta.map((item, index) => (
                <span key={`${item}-${index}`} className="inline-flex items-center gap-2">
                  {index > 0 && <span className="h-2.5 w-px bg-border" />}
                  <span>{item}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:pt-3">
            <label className="flex h-[34px] w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 transition-colors focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-400/20 sm:w-[286px]">
              <Search size={14} className="shrink-0 text-muted-foreground" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                type="text"
                aria-label="搜尋工具"
                placeholder={searchPlaceholder}
                className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[#0d1a2d] outline-none placeholder:text-muted-foreground"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清除搜尋"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-[#0d1a2d]"
                >
                  <X size={12} />
                </button>
              )}
            </label>

            <div className="relative shrink-0">
              <SlidersHorizontal
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                aria-label="篩選工具狀態"
                className="h-[34px] appearance-none rounded-md border border-[rgba(13,26,45,0.14)] bg-white pl-8 pr-8 text-[12px] text-[#0d1a2d] outline-none transition-colors hover:border-teal-200 focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
              >
                {(Object.keys(STATUS_LABELS) as StatusFilter[]).map((status) => (
                  <option key={status} value={status}>
                    {STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={12}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
            </div>
          </div>
        </div>
      )}

      <div className="space-y-7">
        {filteredCategories.length > 0 ? (
          filteredCategories.map(({ category, tools }) => (
            <section key={category.id} aria-labelledby={`tools-section-${category.id}`}>
              {isModern ? (
                <ModernSectionHeader
                  index={String(
                    TOOLS_CENTER_CATEGORIES.findIndex((item) => item.id === category.id) + 1,
                  ).padStart(2, '0')}
                  title={activeCategory ? '全部工具' : category.label}
                  count={tools.length}
                  description={
                    activeCategory
                      ? '此分類下的所有工具；點擊卡片即可開啟。'
                      : category.description
                  }
                  dotClassName={category.dotClass}
                  action={
                    !activeCategory ? (
                      <AppLink module="tools-center" subModule={category.id} className="m-link">
                        查看全部
                        <ArrowRight aria-hidden="true" />
                      </AppLink>
                    ) : undefined
                  }
                />
              ) : (
                <SectionHeader
                  category={category}
                  count={tools.length}
                  activeCategory={Boolean(activeCategory)}
                />
              )}
              <div className={isModern ? 'm-grid m-grid-3' : 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'}>
                {tools.map((tool) =>
                  isModern ? (
                    <ModernToolCard key={tool.id} tool={tool} />
                  ) : (
                    <ToolCard key={tool.id} tool={tool} />
                  ),
                )}
              </div>
            </section>
          ))
        ) : (
          <div
            role="status"
            className={
              isModern
                ? 'm-empty'
                : 'flex flex-col items-center justify-center rounded-lg border border-dashed border-[rgba(13,26,45,0.16)] bg-white/60 px-6 py-14 text-center'
            }
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Search size={18} />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[#0d1a2d]">找不到符合條件的工具</p>
            <p className="mt-1 text-[12px] text-muted-foreground">
              試試其他關鍵字或切換篩選狀態。
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className={
                  isModern
                    ? 'm-btn m-btn-primary mt-4'
                    : 'mt-4 inline-flex h-8 items-center justify-center rounded-md bg-teal-600 px-3 text-[12px] font-medium text-white transition-colors hover:bg-teal-700'
                }
              >
                清除搜尋與篩選
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
