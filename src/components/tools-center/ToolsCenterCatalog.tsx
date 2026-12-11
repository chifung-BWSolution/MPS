import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { PageHero, SectionHeader as ModernSectionHeader } from '@/components/layout/modern/PageHero';
import {
  TOOLS_CENTER_CATEGORIES,
  type ToolsCenterCategory,
  type ToolsCenterCategoryId,
} from '@/lib/toolsCenterCatalog';
import {
  TOOLS_CENTER_SORT_OPTIONS,
  TOOLS_CENTER_SORT_THRESHOLD,
  TOOLS_CENTER_STATUS_OPTIONS,
  countByStatus,
  filterTools,
  isFilterActive,
  normalizeQuery,
  type ToolsCenterFilterState,
  type ToolsCenterSort,
  type ToolsCenterStatusFilter,
} from '@/lib/toolsCenterFilters';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { ToolsCenterLifecycleStatus } from './toolsCenterCatalogMeta';
import {
  findCategoryView,
  summarizeCatalog,
  useToolsCenterCatalog,
  type CatalogTool,
} from './toolsCenterView';

const STATUS_STYLES: Record<ToolsCenterLifecycleStatus, { label: string; className: string }> = {
  new: { label: '新上架', className: 'border-teal-200 bg-teal-50 text-teal-700' },
  demo: { label: 'Demo', className: 'border-amber-200 bg-amber-50 text-amber-700' },
  live: { label: '已上線', className: 'border-slate-200 bg-slate-50 text-slate-500' },
};

const MODERN_STATUS_LABELS: Record<ToolsCenterLifecycleStatus, string> = {
  live: '已上線',
  new: 'NEW',
  demo: 'DEMO',
};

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

function StatusBadge({ status }: { status: ToolsCenterLifecycleStatus }) {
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

/** AI 是能力標記，不佔用生命週期狀態，所以卡片上可以同時出現兩種徽章。 */
function AiBadge() {
  return (
    <span className="inline-flex h-[19px] shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 text-[9.5px] font-medium leading-none text-blue-700">
      AI
    </span>
  );
}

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
        <span className="m-tool-flags">
          {meta.ai && <span className="m-tool-status ai">AI</span>}
          <span className={`m-tool-status ${meta.status}`}>{MODERN_STATUS_LABELS[meta.status]}</span>
        </span>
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
        <div className="flex shrink-0 items-center gap-1">
          {meta.ai && <AiBadge />}
          <StatusBadge status={meta.status} />
        </div>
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

  const catalog = useToolsCenterCatalog(canSeeAdmin);
  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);

  const [queryInput, setQueryInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<ToolsCenterStatusFilter>('all');
  const [aiOnly, setAiOnly] = useState(false);
  const [sort, setSort] = useState<ToolsCenterSort>('default');
  const debouncedQuery = useDebouncedValue(queryInput, 200);

  // 切換場景時保留「狀態」與「AI」條件（設計書 §6.2），只清掉上一個場景的關鍵字，
  // 避免一進去就被上一個場景的搜尋結果卡成空清單。
  useEffect(() => {
    setQueryInput('');
  }, [categoryId]);

  const activeCategory = categoryId
    ? TOOLS_CENTER_CATEGORIES.find((category) => category.id === categoryId)
    : undefined;
  const activeData = findCategoryView(catalog, categoryId);
  const scopedCategories = activeData ? [activeData] : catalog;
  const scopedTools = scopedCategories.flatMap((item) => item.tools);

  const filters: ToolsCenterFilterState = {
    query: normalizeQuery(debouncedQuery),
    status: statusFilter,
    aiOnly,
  };
  const statusCounts = countByStatus(scopedTools);
  const aiCount = scopedTools.filter((tool) => tool.meta.ai).length;

  const filteredCategories = scopedCategories
    .map(({ category, tools }) => ({
      category,
      tools: filterTools(tools, filters, sort, `${category.label} ${category.description}`),
    }))
    .filter((item) => item.tools.length > 0);
  const resultCount = filteredCategories.reduce((count, item) => count + item.tools.length, 0);

  const hasFilters = isFilterActive({
    query: normalizeQuery(queryInput),
    status: statusFilter,
    aiOnly,
  });
  const showSort = scopedTools.length > TOOLS_CENTER_SORT_THRESHOLD;

  const resetFilters = () => {
    setQueryInput('');
    setStatusFilter('all');
    setAiOnly(false);
    setSort('default');
  };

  const title = activeCategory ? activeCategory.label : '工具中心';
  const subtitle = activeCategory
    ? activeCategory.description
    : '集中管理各業務場景的內部效率工具與 AI 應用。';
  const searchPlaceholder = activeCategory
    ? `搜尋${activeCategory.label}工具…`
    : '搜尋工具名稱或功能…';

  const sortControl = showSort ? (
    <select
      value={sort}
      onChange={(event) => setSort(event.target.value as ToolsCenterSort)}
      aria-label="排序工具"
      className={
        isModern
          ? 'm-filter-select'
          : 'h-[34px] appearance-none rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[12px] text-[#0d1a2d] outline-none hover:border-teal-200 focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20'
      }
    >
      {TOOLS_CENTER_SORT_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ) : null;

  const emptyState = (
    <div
      role="status"
      className={
        isModern
          ? 'm-empty'
          : 'flex flex-col items-center justify-center rounded-lg border border-dashed border-[rgba(13,26,45,0.16)] bg-white/60 px-6 py-14 text-center'
      }
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#eef4f8] text-[#4f6a7e]">
        <Search size={18} />
      </div>
      <p className="mt-3 text-[13px] font-semibold text-[#0d1a2d]">找不到符合目前篩選條件的工具</p>
      <p className="mt-1 text-[12px] text-muted-foreground">
        你可以嘗試切換其他狀態，或清除目前的篩選條件。
      </p>
      <div className={isModern ? 'm-empty-actions' : 'mt-4 flex flex-wrap justify-center gap-2'}>
        <button
          type="button"
          onClick={resetFilters}
          className={
            isModern
              ? 'm-btn m-btn-primary'
              : 'inline-flex h-8 items-center justify-center rounded-md bg-teal-600 px-3 text-[12px] font-medium text-white transition-colors hover:bg-teal-700'
          }
        >
          清除所有篩選
        </button>
        {activeCategory && (
          <AppLink
            module="tools-center"
            subModule="home"
            className={
              isModern
                ? 'm-btn m-btn-ghost'
                : 'inline-flex h-8 items-center justify-center rounded-md border border-border bg-white px-3 text-[12px] font-medium text-[#0d1a2d]/80 transition-colors hover:bg-muted'
            }
          >
            查看全部工具
          </AppLink>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {isModern ? (
        <>
          <PageHero
            kicker={activeCategory ? `工具中心 · ${activeCategory.label}` : '工具中心 · 工作台'}
            title={title}
            badge={
              activeCategory
                ? `${scopedTools.length} 個工具`
                : `${summary.total} 個工具 · ${summary.categoryCount} 個工作場景`
            }
            description={subtitle}
          />

          <div className="m-filterbar">
            <div className="m-filterbar-group">
              <div className="m-chips" role="group" aria-label="篩選工具狀態">
                {TOOLS_CENTER_STATUS_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className="m-chip"
                    aria-pressed={statusFilter === option.value}
                    onClick={() => setStatusFilter(option.value)}
                  >
                    {option.label}
                    <span className="m-chip-count">{statusCounts[option.value]}</span>
                  </button>
                ))}
              </div>
              <span className="m-filterbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="m-chip m-chip-ai"
                aria-pressed={aiOnly}
                onClick={() => setAiOnly((value) => !value)}
              >
                <Sparkles aria-hidden="true" />
                AI 工具
                <span className="m-chip-count">{aiCount}</span>
              </button>
            </div>

            <div className="m-filterbar-side">
              <div className="m-filter-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label="搜尋工具"
                />
                {queryInput && (
                  <button
                    type="button"
                    onClick={() => setQueryInput('')}
                    aria-label="清除搜尋"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-[#0d1a2d]"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              {sortControl}
              {hasFilters && (
                <button type="button" className="m-filter-reset" onClick={resetFilters}>
                  重設篩選
                </button>
              )}
            </div>
          </div>

          <div className="m-result-line" role="status" aria-live="polite">
            顯示 <strong>{resultCount}</strong> 個工具
            {hasFilters && <span>（場景共 {scopedTools.length} 個）</span>}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
              <p className="mt-1 text-[14px] text-muted-foreground">{subtitle}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                {activeCategory ? (
                  <span>{scopedTools.length} 個工具</span>
                ) : (
                  <>
                    <span>{summary.categoryCount} 個分類</span>
                    <span className="h-2.5 w-px bg-border" />
                    <span>{summary.total} 個工具</span>
                    <span className="h-2.5 w-px bg-border" />
                    <span>{summary.newCount} 個新上架</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:pt-3">
              <label className="flex h-[34px] w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 transition-colors focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-400/20 sm:w-[286px]">
                <Search size={14} className="shrink-0 text-muted-foreground" />
                <input
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                  type="text"
                  aria-label="搜尋工具"
                  placeholder={searchPlaceholder}
                  className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[#0d1a2d] outline-none placeholder:text-muted-foreground"
                />
                {queryInput && (
                  <button
                    type="button"
                    onClick={() => setQueryInput('')}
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
                  onChange={(event) => setStatusFilter(event.target.value as ToolsCenterStatusFilter)}
                  aria-label="篩選工具狀態"
                  className="h-[34px] appearance-none rounded-md border border-[rgba(13,26,45,0.14)] bg-white pl-8 pr-8 text-[12px] text-[#0d1a2d] outline-none transition-colors hover:border-teal-200 focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
                >
                  {TOOLS_CENTER_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={12}
                  className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
              </div>

              <label className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[12px] text-[#0d1a2d]">
                <input
                  type="checkbox"
                  checked={aiOnly}
                  onChange={(event) => setAiOnly(event.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                AI 工具
              </label>

              {sortControl}

              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-[34px] shrink-0 items-center rounded-md px-2 text-[12px] font-medium text-teal-700 hover:bg-teal-50"
                >
                  重設篩選
                </button>
              )}
            </div>
          </div>

          <div className="text-[12px] text-muted-foreground">
            顯示 {resultCount} 個工具
            {hasFilters && `（場景共 ${scopedTools.length} 個）`}
          </div>
        </>
      )}

      <div className="space-y-7">
        {filteredCategories.length > 0
          ? filteredCategories.map(({ category, tools }) => (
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
          : emptyState}
      </div>
    </div>
  );
}
