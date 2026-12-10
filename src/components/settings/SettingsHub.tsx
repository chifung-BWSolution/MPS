import { useMemo, useState } from 'react';
import { ArrowRight, Search, Settings2, X } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { PageHero, SectionHeader as ModernSectionHeader } from '@/components/layout/modern/PageHero';
import { canAccessSettings } from '@/lib/permissions';
import {
  SETTINGS_CATALOG,
  SETTINGS_CATEGORIES,
  type SettingsCatalogItem,
} from '@/lib/settingsCatalog';
import { getSettingsIconMeta } from './settingsCatalogMeta';

interface CatalogEntry {
  item: SettingsCatalogItem;
  categoryLabel: string;
}

function SettingsCard({ entry, modern }: { entry: CatalogEntry; modern?: boolean }) {
  const { item, categoryLabel } = entry;
  const { icon: Icon, iconClass } = getSettingsIconMeta(item.id);

  if (modern) {
    return (
      <AppLink
        module="settings"
        subModule={item.id}
        aria-label={`開啟 ${item.label} 設定`}
        className="m-card m-card--hover m-tool"
      >
        <div className="m-tool-top">
          <span className={`m-tool-icon m-tool-icon--soft ${iconClass}`}>
            <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="m-tag">模組設定</span>
        </div>
        <h3>{item.label}</h3>
        <div className="m-tool-sub">{categoryLabel}</div>
        <p>{item.description}</p>
        <div className="m-tool-foot">
          <span>開啟設定</span>
          <span className="m-tool-go" aria-hidden="true">
            <ArrowRight size={13} />
          </span>
        </div>
      </AppLink>
    );
  }

  return (
    <AppLink
      module="settings"
      subModule={item.id}
      aria-label={`開啟 ${item.label} 設定`}
      className="group flex min-h-[184px] flex-col rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-[18px] pb-0 pt-[18px] text-inherit no-underline shadow-card transition-[box-shadow,border-color] duration-200 hover:border-teal-200 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 focus-visible:ring-offset-2"
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${iconClass}`}>
          <Icon size={19} strokeWidth={1.8} />
        </div>
        <div className="min-w-0 flex-1 pt-px">
          <h3 className="truncate text-[15.5px] font-semibold leading-tight tracking-tight text-[#0d1a2d]">
            {item.label}
          </h3>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{categoryLabel}</p>
        </div>
      </div>

      <p className="mt-3.5 line-clamp-2 min-h-[41px] text-[12.5px] leading-[1.64] text-muted-foreground">
        {item.description}
      </p>

      <div className="mt-auto flex min-h-[43px] items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.07)]">
        <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
          <Settings2 size={11} />
          模組設定
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
          開啟設定
          <ArrowRight size={11} className="transition-transform duration-150 group-hover:translate-x-0.5" />
        </span>
      </div>
    </AppLink>
  );
}

export function SettingsHub() {
  const { systemUser } = useAuth();
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const [query, setQuery] = useState('');

  const entries = useMemo<CatalogEntry[]>(
    () =>
      SETTINGS_CATALOG.filter((item) => !item.adminOnly || canSeeAdmin).map((item) => ({
        item,
        categoryLabel:
          SETTINGS_CATEGORIES.find((category) => category.id === item.categoryId)?.label ?? '設置',
      })),
    [canSeeAdmin],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const groups = useMemo(() => {
    return SETTINGS_CATEGORIES.map((category) => ({
      category,
      entries: entries.filter(({ item }) => {
        if (item.categoryId !== category.id) return false;
        if (!normalizedQuery) return true;
        return [item.label, item.description, category.label, category.description]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery);
      }),
    })).filter((group) => group.entries.length > 0);
  }, [entries, normalizedQuery]);

  const visibleCount = groups.reduce((total, group) => total + group.entries.length, 0);
  const adminCount = entries.filter((entry) => entry.item.adminOnly).length;
  const hasFilters = Boolean(normalizedQuery);

  return (
    <div className="space-y-5">
      {isModern ? (
        <PageHero
          kicker="系統設定 · 設置"
          title="設置"
          badge={`${groups.length} 個分類 · ${visibleCount} 項`}
          description="各模組的設定集中在這裡：工作類型、文件與項目類型、影片頻道與帳號、廣告同步與標籤、網站表單與分析連接。"
          search={{
            value: query,
            onChange: setQuery,
            placeholder: '搜尋設定項目…',
            ariaLabel: '搜尋設定',
          }}
          stats={[
            { label: '設定分類', value: groups.length, unit: '個', foot: <span>按模組分組</span> },
            { label: '設定項目', value: visibleCount, unit: '項', foot: <span>目前可見</span> },
            { label: '管理員限定', value: adminCount, unit: '項', foot: <span>需要管理層權限</span> },
            { label: '全部項目', value: entries.length, unit: '項', foot: <span>含未篩選</span> },
          ]}
        />
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[32px] font-bold tracking-tight">設置</h1>
            <p className="mt-1 text-[14px] text-muted-foreground">
              各模組的設定集中在這裡：工作類型、文件與項目類型、影片頻道與帳號、廣告同步與標籤、網站表單與分析連接。
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              <span>{groups.length} 個分類</span>
              <span className="h-2.5 w-px bg-border" />
              <span>{visibleCount} 項設定</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:pt-3">
            <label className="flex h-[34px] w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 transition-colors focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-400/20 sm:w-[286px]">
              <Search size={14} className="shrink-0 text-muted-foreground" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                type="text"
                aria-label="搜尋設定"
                placeholder="搜尋設定項目…"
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
          </div>
        </div>
      )}

      <div className="space-y-7">
        {groups.length > 0 ? (
          groups.map(({ category, entries: categoryEntries }, groupIndex) => (
            <section key={category.id} aria-labelledby={`settings-section-${category.id}`}>
              {isModern ? (
                <ModernSectionHeader
                  index={String(groupIndex + 1).padStart(2, '0')}
                  title={category.label}
                  count={`${categoryEntries.length} 項`}
                  description={category.description}
                  dotClassName={category.dotClass}
                />
              ) : (
                <div className="mb-3 flex min-w-0 items-center gap-3">
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`h-1.5 w-1.5 rounded-full ${category.dotClass}`} />
                    <h2
                      id={`settings-section-${category.id}`}
                      className="whitespace-nowrap text-[18px] font-bold tracking-tight text-[#0d1a2d]"
                    >
                      {category.label}
                    </h2>
                    <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                      {categoryEntries.length} 項
                    </span>
                  </div>
                  <p className="hidden min-w-0 flex-1 truncate text-[12px] text-muted-foreground md:block">
                    {category.description}
                  </p>
                  <div className="hidden h-px w-14 shrink-0 bg-[rgba(13,26,45,0.06)] lg:block" />
                </div>
              )}
              <div className={isModern ? 'm-grid m-grid-3' : 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'}>
                {categoryEntries.map((entry) => (
                  <SettingsCard key={entry.item.id} entry={entry} modern={isModern} />
                ))}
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
            <p className="mt-3 text-[13px] font-medium text-[#0d1a2d]">找不到符合條件的設定</p>
            <p className="mt-1 text-[12px] text-muted-foreground">試試其他關鍵字。</p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className={
                  isModern
                    ? 'm-btn m-btn-primary mt-4'
                    : 'mt-4 inline-flex h-8 items-center justify-center rounded-md bg-teal-600 px-3 text-[12px] font-medium text-white transition-colors hover:bg-teal-700'
                }
              >
                清除搜尋
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
