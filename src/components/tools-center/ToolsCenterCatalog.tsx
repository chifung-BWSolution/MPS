import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowRight,
  Check,
  Clock,
  FileCheck2,
  Globe,
  Grid2x2,
  Megaphone,
  Search,
  Sparkles,
  Star,
  Video,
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
import { TOOLS_CENTER_FAVORITES_EVENT, readFavoriteToolIds, toggleFavoriteTool } from '@/lib/toolsCenterFavorites';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { ToolsCenterLifecycleStatus } from './toolsCenterCatalogMeta';
import {
  countActiveTools,
  findCategoryView,
  summarizeCatalog,
  useToolsCenterCatalog,
  type CatalogCategory,
  type CatalogTool,
} from './toolsCenterView';
import { HubCardGrid, HubEmpty, HubPillBar, HubSection, type HubPill } from '@/components/layout/hub/HubLayout';

/** 側欄的三個探索視角，對應 `#tools-center/<preset>`。 */
export type ToolsCenterPreset = 'ai' | 'favorites' | 'new';

const MODERN_STATUS_LABELS: Record<ToolsCenterLifecycleStatus, string> = {
  live: '已上線',
  new: 'NEW',
  demo: 'DEMO',
};

/** 已下架卡片固定顯示這顆藥丸，不再顯示原生命週期。 */
const RETIRED_STATUS_LABEL = '已下架';

/** 現代版卡片：品牌色漸層 icon tile、狀態 pill、虛線頁腳。 */
const MODERN_TOOL_ACCENT: Record<string, { from: string; to: string; glow: string; shadow: string }> = {
  'readdy-framer': { from: '#5b8cff', to: '#2f5ee8', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'alt-pilot': { from: '#2dd4bf', to: '#0d9488', glow: 'rgba(13,148,136,.18)', shadow: 'rgba(13,148,136,.34)' },
  'image-studio': { from: '#2dd4bf', to: '#0f766e', glow: 'rgba(15,118,110,.18)', shadow: 'rgba(15,118,110,.32)' },
  'social-automation': { from: '#f4688f', to: '#d83f68', glow: 'rgba(224,71,111,.18)', shadow: 'rgba(224,71,111,.32)' },
  crosspost: { from: '#5b8cff', to: '#3b6ff5', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'tone-rewrite': { from: '#9b7cfc', to: '#7c5cfc', glow: 'rgba(124,92,252,.18)', shadow: 'rgba(124,92,252,.32)' },
  'quote-event': { from: '#f3b74a', to: '#d99119', glow: 'rgba(217,145,25,.18)', shadow: 'rgba(217,145,25,.32)' },
  'quote-web': { from: '#38bdf8', to: '#0e7490', glow: 'rgba(14,116,144,.18)', shadow: 'rgba(14,116,144,.32)' },
  'quote-esign': { from: '#34d399', to: '#0f9d76', glow: 'rgba(16,163,127,.18)', shadow: 'rgba(16,163,127,.32)' },
  'script-storyboard': { from: '#818cf8', to: '#4f46e5', glow: 'rgba(99,102,241,.18)', shadow: 'rgba(99,102,241,.32)' },
  'ai-video-prompt': { from: '#a78bfa', to: '#7c3aed', glow: 'rgba(124,58,237,.18)', shadow: 'rgba(124,58,237,.32)' },
  'cantonese-vo-prompt': { from: '#fb7185', to: '#e11d48', glow: 'rgba(225,29,72,.16)', shadow: 'rgba(225,29,72,.3)' },
  // AI 影片工坊：整組走藍紫→青，跟上方三個提示詞工具分得開
  'video-generator': { from: '#38bdf8', to: '#0b63c5', glow: 'rgba(11,99,197,.18)', shadow: 'rgba(11,99,197,.32)' },
  'cinematic-video': { from: '#fbbf24', to: '#d97706', glow: 'rgba(217,119,6,.18)', shadow: 'rgba(217,119,6,.32)' },
  illusion: { from: '#2dd4bf', to: '#0f766e', glow: 'rgba(15,118,110,.18)', shadow: 'rgba(15,118,110,.32)' },
  'lip-sync': { from: '#fb7185', to: '#0284c7', glow: 'rgba(2,132,199,.18)', shadow: 'rgba(2,132,199,.32)' },
  'video-upscaler': { from: '#22d3ee', to: '#0891b2', glow: 'rgba(8,145,178,.18)', shadow: 'rgba(8,145,178,.32)' },
  'video-modifier': { from: '#a78bfa', to: '#4f46e5', glow: 'rgba(79,70,229,.18)', shadow: 'rgba(79,70,229,.32)' },
  'clip-editor': { from: '#34d399', to: '#059669', glow: 'rgba(5,150,105,.18)', shadow: 'rgba(5,150,105,.32)' },
  'lights-color': { from: '#fcd34d', to: '#f59e0b', glow: 'rgba(245,158,11,.18)', shadow: 'rgba(245,158,11,.32)' },
  'project-editor': { from: '#60a5fa', to: '#2563eb', glow: 'rgba(37,99,235,.18)', shadow: 'rgba(37,99,235,.32)' },
};

const FALLBACK_ACCENT = { from: '#5eead4', to: '#0d9488', glow: 'rgba(13,148,136,.18)', shadow: 'rgba(13,148,136,.32)' };

const CATEGORY_PILL_ICON: Record<ToolsCenterCategoryId, typeof Globe> = {
  'website-ops': Globe,
  marketing: Megaphone,
  'event-planning': FileCheck2,
  'video-production': Video,
};

const CATEGORY_PILL_TONE: Record<ToolsCenterCategoryId, string> = {
  'website-ops': '#3b6ff5',
  marketing: '#e0476f',
  'event-planning': '#d99119',
  'video-production': '#7c5cfc',
};

const PRESET_COPY: Record<ToolsCenterPreset, { title: string; description: string; kicker: string }> = {
  ai: {
    kicker: '工具中心 · AI 專屬工具',
    title: 'AI 專屬工具',
    description: '具備生成式 AI 能力的工具；按工作場景分段，卡片右上角的 AI 標籤是判斷依據。',
  },
  favorites: {
    kicker: '工具中心 · 我的收藏',
    title: '我的收藏',
    description: '在卡片右下角按星標即可釘選常用工具；收藏存在這台裝置，換裝置不會同步。',
  },
  new: {
    kicker: '工具中心 · 最新上架',
    title: '最新上架',
    description: '近 30 天內上架或改版的工具，先試用再決定要不要釘選。',
  },
};

function ModernStatusBadge({
  status,
  retired = false,
}: {
  status: ToolsCenterLifecycleStatus;
  retired?: boolean;
}) {
  if (retired) return <span className="m-tool-status retired">{RETIRED_STATUS_LABEL}</span>;
  return <span className={`m-tool-status ${status}`}>{MODERN_STATUS_LABELS[status]}</span>;
}

/** 收藏星標：卡片本身是連結，所以用 role="button" 的 span 攔截點擊，避免嵌套互動元素。 */
function FavoriteToggle({ toolId, active }: { toolId: string; active: boolean }) {
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label={active ? '取消收藏' : '加入收藏'}
      aria-pressed={active}
      className={active ? 'fav on' : 'fav'}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggleFavoriteTool(toolId);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        toggleFavoriteTool(toolId);
      }}
    >
      <Star aria-hidden="true" />
    </span>
  );
}

function ModernToolCard({ tool, favorite }: { tool: CatalogTool; favorite: boolean }) {
  const meta = tool.meta;
  const Icon = meta.icon;
  const accent = MODERN_TOOL_ACCENT[tool.id] ?? FALLBACK_ACCENT;
  const retired = Boolean(tool.retired);

  const body = (
    <>
      <div className="m-tool-top">
        <span
          className="m-tool-icon"
          style={{ background: `linear-gradient(145deg, ${accent.from}, ${accent.to})` }}
        >
          <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
        </span>
        <span className="m-tool-flags">
          {meta.ai && !retired && <span className="m-tool-status ai">AI</span>}
          <ModernStatusBadge status={meta.status} retired={retired} />
        </span>
      </div>
      <h3>{tool.label}</h3>
      <div className="m-tool-sub">{meta.subtitle}</div>
      <p>{meta.description}</p>
      <div className="m-tool-foot">
        <span>{meta.updatedLabel}</span>
        {retired ? (
          <span className="m-tool-note">已下架 · 只保留紀錄</span>
        ) : (
          <span className="flex items-center gap-1.5">
            <FavoriteToggle toolId={tool.id} active={favorite} />
            <span className="m-tool-go" aria-hidden="true">
              <ArrowRight size={13} />
            </span>
          </span>
        )}
      </div>
    </>
  );

  // 已下架的卡片不再包在連結裡：看得見、點不開。
  if (retired) {
    return (
      <div
        className="m-card m-tool m-tool--retired"
        role="group"
        aria-disabled="true"
        aria-label={`${tool.label}（已下架）`}
      >
        {body}
      </div>
    );
  }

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
      {body}
    </AppLink>
  );
}

function ClassicToolCard({ tool }: { tool: CatalogTool }) {
  const meta = tool.meta;
  const Icon = meta.icon;
  const retired = Boolean(tool.retired);

  const cardClass = retired
    ? 'group flex min-h-[204px] flex-col rounded-lg border border-[rgba(13,26,45,0.08)] bg-[#f6f8fa] px-[18px] pb-0 pt-[18px] text-inherit no-underline opacity-70 grayscale'
    : 'group flex min-h-[204px] flex-col rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-[18px] pb-0 pt-[18px] text-inherit no-underline shadow-card transition-[box-shadow,border-color] duration-200 hover:border-teal-200 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 focus-visible:ring-offset-2';

  const body = (
    <>
      <div className="flex min-w-0 items-start gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${meta.iconClass}`}>
          <Icon size={19} strokeWidth={1.8} />
        </div>
        <div className="min-w-0 flex-1 pt-px">
          <h3 className="truncate text-[15.5px] font-semibold leading-tight tracking-tight text-[#0d1a2d]">
            {tool.label}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{meta.subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {meta.ai && !retired && (
            <span className="inline-flex h-[19px] shrink-0 items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 text-[9.5px] font-medium leading-none text-blue-700">
              AI
            </span>
          )}
          <span className="inline-flex h-[19px] shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[9.5px] font-medium leading-none text-slate-500">
            {retired ? RETIRED_STATUS_LABEL : MODERN_STATUS_LABELS[meta.status]}
          </span>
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
          {retired ? '已下架' : '開啟工具'}
          {!retired && <ArrowRight size={11} />}
        </span>
      </div>
    </>
  );

  if (retired) {
    return (
      <div className={cardClass} role="group" aria-disabled="true" aria-label={`${tool.label}（已下架）`}>
        {body}
      </div>
    );
  }

  return (
    <AppLink module="tools-center" subModule={tool.id} aria-label={`開啟 ${tool.label}`} className={cardClass}>
      {body}
    </AppLink>
  );
}

function ClassicSectionHeader({ category, count }: { category: ToolsCenterCategory; count: number }) {
  return (
    <div className="mb-3 flex min-w-0 items-center gap-3">
      <div className="flex shrink-0 items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${category.dotClass}`} />
        <h2 className="whitespace-nowrap text-[18px] font-bold tracking-tight text-[#0d1a2d]">
          {category.label}
        </h2>
        <span className="whitespace-nowrap text-[11px] text-muted-foreground">{count} 個工具</span>
      </div>
      <p className="hidden min-w-0 flex-1 truncate text-[12px] text-muted-foreground md:block">
        {category.description}
      </p>
    </div>
  );
}

function matchesQuery(tool: CatalogTool, query: string) {
  if (!query) return true;
  return [tool.label, tool.meta.subtitle, tool.meta.description].join(' ').toLowerCase().includes(query);
}

/** 現代版：Hero + 4 KPI + 場景藥丸 + 分段卡片（設計書 v1.0 §4）。 */
export function ToolsCenterCatalog({
  categoryId,
  preset,
}: {
  categoryId?: ToolsCenterCategoryId;
  preset?: ToolsCenterPreset;
}) {
  const { systemUser } = useAuth();
  const { layoutTheme, navigateTo } = useApp();
  const isModern = layoutTheme === 'modern';
  const canSeeAdmin = canAccessSettings(systemUser?.role);

  const catalog = useToolsCenterCatalog(canSeeAdmin);
  const summary = useMemo(() => summarizeCatalog(catalog), [catalog]);
  const liveCount = useMemo(
    () => catalog.reduce((total, item) => total + item.tools.filter((tool) => tool.meta.status === 'live').length, 0),
    [catalog],
  );

  const [queryInput, setQueryInput] = useState('');
  const debouncedQuery = useDebouncedValue(queryInput, 200);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => readFavoriteToolIds());

  useEffect(() => {
    const sync = () => setFavoriteIds(readFavoriteToolIds());
    sync();
    window.addEventListener(TOOLS_CENTER_FAVORITES_EVENT, sync);
    return () => window.removeEventListener(TOOLS_CENTER_FAVORITES_EVENT, sync);
  }, []);

  // 切換視角時清掉上一個畫面的關鍵字，避免一進去就被舊搜尋卡成空清單。
  useEffect(() => {
    setQueryInput('');
  }, [categoryId, preset]);

  const activeCategory = categoryId
    ? TOOLS_CENTER_CATEGORIES.find((category) => category.id === categoryId)
    : undefined;

  // 範圍：側欄 preset 優先，其次分類頁，最後全部。
  // 已下架的卡片只在「全部工具」與它所屬的分類牆留底；三個探索視角一律不收。
  const scopedCategories = useMemo<CatalogCategory[]>(() => {
    const keep = (tool: CatalogTool) => {
      if (preset) {
        if (tool.retired) return false;
        if (preset === 'ai') return tool.meta.ai;
        if (preset === 'new') return tool.meta.status === 'new';
        return favoriteIds.includes(tool.id);
      }
      return true;
    };
    const scoped = catalog.map((item) => ({
      category: item.category,
      tools: item.tools.filter(keep),
    }));
    const narrowed = categoryId ? scoped.filter((item) => item.category.id === categoryId) : scoped;
    return narrowed.filter((item) => item.tools.length > 0);
  }, [catalog, categoryId, favoriteIds, preset]);

  const normalizedQuery = debouncedQuery.trim().toLowerCase();
  const filteredCategories = scopedCategories
    .map((item) => ({
      category: item.category,
      tools: item.tools.filter((tool) => matchesQuery(tool, normalizedQuery)),
    }))
    .filter((item) => item.tools.length > 0);

  // 搜尋結果行只描述「畫面上真的顯示了幾個」，灰卡也算在內；
  // 二級菜單的數量徽章（見 pills）則只算可用工具。
  const scopedCount = scopedCategories.reduce((total, item) => total + item.tools.length, 0);
  const resultCount = filteredCategories.reduce((total, item) => total + item.tools.length, 0);
  const hasQuery = Boolean(normalizedQuery);

  const presetCopy = preset ? PRESET_COPY[preset] : undefined;
  const title = presetCopy?.title ?? activeCategory?.label ?? '工具中心';
  const kicker = presetCopy?.kicker ?? (activeCategory ? `工具中心 · ${activeCategory.label}` : '工具中心 · 工作台');
  const description =
    presetCopy?.description ??
    activeCategory?.description ??
    '集中收錄營銷、建站、活動與影片製作流程中的內部效率工具與 AI 助手，點擊卡片即可開啟使用。';

  const pills: HubPill[] = [
    { id: 'all', label: '全部工具', count: summary.total, icon: Grid2x2 },
    ...TOOLS_CENTER_CATEGORIES.map((category) => ({
      id: category.id,
      label: category.label,
      count: countActiveTools(findCategoryView(catalog, category.id)),
      icon: CATEGORY_PILL_ICON[category.id],
      tone: CATEGORY_PILL_TONE[category.id],
    })),
  ];

  const activePill = preset ? preset : (categoryId ?? 'all');

  const emptyState = (
    <HubEmpty
      title={hasQuery ? '找不到符合條件的工具' : '這裡還沒有工具'}
      description={
        hasQuery
          ? '試試其他關鍵字，或切回全部工具。'
          : preset === 'favorites'
            ? '在工具卡片右下角按星標，就能把常用工具釘到這裡。'
            : '目前這個範圍沒有符合條件的工具。'
      }
      action={
        hasQuery ? (
          <button type="button" className="m-btn m-btn-primary" onClick={() => setQueryInput('')}>
            清除搜尋
          </button>
        ) : preset ? (
          <button type="button" className="m-btn m-btn-ghost" onClick={() => navigateTo('tools-center', 'home')}>
            回到全部工具
          </button>
        ) : undefined
      }
    />
  );

  if (!isModern) {
    // 經典版面：保留原本的兩欄頁頭與卡片牆；已下架工具留一張灰卡，不進計數。
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
            <p className="mt-1 text-[14px] text-muted-foreground">{description}</p>
          </div>
          <label className="flex h-[34px] w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 sm:w-[286px]">
            <Search size={14} className="shrink-0 text-muted-foreground" />
            <input
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              type="text"
              aria-label="搜尋工具"
              placeholder="搜尋工具名稱或功能…"
              className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[#0d1a2d] outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>

        <div className="space-y-7">
          {filteredCategories.length > 0 ? (
            filteredCategories.map(({ category, tools }) => (
              <section key={category.id}>
                <ClassicSectionHeader category={category} count={countActiveTools({ category, tools })} />
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {tools.map((tool) => (
                    <ClassicToolCard key={tool.id} tool={tool} />
                  ))}
                </div>
              </section>
            ))
          ) : (
            emptyState
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHero
        kicker={kicker}
        title={title}
        badge={`${summary.categoryCount} 大場景 · ${summary.total} 個工具`}
        description={description}
        search={{
          value: queryInput,
          onChange: setQueryInput,
          placeholder: '搜尋工具名稱、業務場景或用途…',
          ariaLabel: '搜尋工具',
        }}
        stats={[
          {
            label: '工具總數',
            icon: <Grid2x2 aria-hidden="true" />,
            value: summary.total,
            unit: '個',
            foot: <span>覆蓋團隊核心流程</span>,
          },
          {
            label: '工作場景',
            icon: <Megaphone aria-hidden="true" />,
            value: summary.categoryCount,
            unit: '類',
            foot: <span>網站 / 營銷 / 活動 / 影片</span>,
          },
          {
            label: 'AI 賦能',
            icon: <Sparkles aria-hidden="true" />,
            value: summary.aiCount,
            unit: '個',
            foot: <span>內建生成式 AI 輔助</span>,
          },
          {
            label: '已上線',
            icon: <Check aria-hidden="true" />,
            value: liveCount,
            unit: '個',
            foot: <span>其餘為新上架或 Demo</span>,
          },
        ]}
      />

      <HubPillBar
        pills={pills}
        value={activePill === 'all' ? 'all' : activePill}
        onChange={(id) => navigateTo('tools-center', id === 'all' ? 'home' : id)}
        ariaLabel="依工作場景篩選"
      />

      {hasQuery ? (
        <div className="m-result-line" role="status" aria-live="polite">
          顯示 <strong>{resultCount}</strong> 個工具
          <span>（此範圍共 {scopedCount} 個）</span>
        </div>
      ) : null}

      {filteredCategories.length > 0 ? (
        filteredCategories.map(({ category, tools }) => (
          <HubSection
            key={category.id}
            index={String(TOOLS_CENTER_CATEGORIES.findIndex((item) => item.id === category.id) + 1).padStart(2, '0')}
            title={category.label}
            count={`${countActiveTools({ category, tools })} 個工具`}
            description={category.description}
            dotClassName={category.dotClass}
            action={
              <AppLink module="tools-center" subModule={category.id} className="m-link">
                只看此類
                <ArrowRight aria-hidden="true" />
              </AppLink>
            }
          >
            <HubCardGrid>
              {tools.map((tool) => (
                <ModernToolCard key={tool.id} tool={tool} favorite={favoriteIds.includes(tool.id)} />
              ))}
            </HubCardGrid>
          </HubSection>
        ))
      ) : (
        emptyState
      )}
    </div>
  );
}
