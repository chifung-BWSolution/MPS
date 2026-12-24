import { useMemo, useState } from 'react';
import { ArrowRight, Clock3, Plug, Search, Settings2, Shield, X } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { useAuth } from '@/context/AuthContext';
import { canAccessSettings } from '@/lib/permissions';
import { SETTINGS_CATALOG, type SettingsCatalogItem } from '@/lib/settingsCatalog';
import {
  LEGACY_SETTINGS_CATEGORIES,
  legacySettingsCategory,
  type LegacySettingsCategory,
} from '@/lib/settingsHubLegacy';
import { getSettingsIconMeta } from './settingsCatalogMeta';

interface LegacyEntry {
  item: SettingsCatalogItem;
  category: LegacySettingsCategory;
}

const OPERATIONS_PAGES = [
  {
    id: 'scheduled-tasks',
    label: '定時任務中心',
    description: '查看 pg_cron 排程、上次執行與 24 小時結果，並可啟用或停用任務。',
    icon: Clock3,
  },
  {
    id: 'integrations',
    label: '整合連接與憑證',
    description: '查看 Google Ads、Meta、GA4、Search Console、Asana 與 Resend 的連接狀態。',
    icon: Plug,
  },
  {
    id: 'permissions-matrix',
    label: '權限矩陣',
    description: '按角色關閉個別頁面。未設定的頁面沿用原本的預設權限。',
    icon: Shield,
  },
] as const;

/**
 * 經典版面的設置總覽：保留改版前按一級模組分組的 5 類卡片與原本文案，
 * 讓切回「經典」的同事看到熟悉的目錄。
 */
export function SettingsHubClassic() {
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const [query, setQuery] = useState('');

  const entries = useMemo<LegacyEntry[]>(
    () =>
      SETTINGS_CATALOG.filter((item) => !item.adminOnly || canSeeAdmin)
        .map((item) => ({
          item,
          category: legacySettingsCategory(item.id),
        }))
        .filter((entry): entry is LegacyEntry => Boolean(entry.category)),
    [canSeeAdmin],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const groups = LEGACY_SETTINGS_CATEGORIES.map((category) => ({
    category,
    entries: entries.filter(({ item, category: entryCategory }) => {
      if (entryCategory.id !== category.id) return false;
      if (!normalizedQuery) return true;
      return [item.label, item.description, category.label, category.description]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery);
    }),
  })).filter((group) => group.entries.length > 0);

  const visibleCount = groups.reduce((total, group) => total + group.entries.length, 0);
  const operationsPages = canSeeAdmin
    ? OPERATIONS_PAGES.filter((page) => {
        if (!normalizedQuery) return true;
        return `${page.label} ${page.description}`.toLowerCase().includes(normalizedQuery);
      })
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <PageHeader
            title="設置"
            description="各模組的設定集中在這裡：工作類型、文件與項目類型、影片頻道與帳號、廣告同步與標籤、網站表單與分析連接。"
            footnote={
              <span className="flex flex-wrap items-center gap-2">
                <span>{groups.length} 個分類</span>
                <span className="h-2.5 w-px bg-border" />
                <span>{visibleCount} 項設定</span>
              </span>
            }
          />
        </div>

        <div className="page-filter-controls flex flex-wrap items-center gap-2 lg:pt-3">
          <label className="flex h-[34px] w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 transition-colors focus-within:border-teal-400 focus-within:ring-2 focus-within:ring-teal-400/20 sm:w-[286px]">
            <Search size={14} className="shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              type="text"
              aria-label="搜尋設定"
              placeholder="搜尋設定項目…"
              className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[#0d1a2d] outline-none placeholder:text-[#0d1a2d]"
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
      <PageFilterResultBar
        filteredCount={visibleCount + operationsPages.length}
        totalCount={entries.length + (canSeeAdmin ? OPERATIONS_PAGES.length : 0)}
        onReset={() => setQuery('')}
      />

      <div className="space-y-7">
        {operationsPages.length > 0 ? (
          <section aria-labelledby="legacy-settings-section-operations">
            <div className="mb-3 flex min-w-0 items-center gap-3">
              <div className="flex shrink-0 items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
                <h2
                  id="legacy-settings-section-operations"
                  className="whitespace-nowrap text-[18px] font-bold tracking-tight text-[#0d1a2d]"
                >
                  營運設定
                </h2>
                <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                  {operationsPages.length} 項
                </span>
              </div>
              <p className="hidden min-w-0 flex-1 truncate text-[12px] text-muted-foreground md:block">
                排程、連接狀態與頁面權限。
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {operationsPages.map((page) => {
                const Icon = page.icon;
                return (
                  <AppLink
                    key={page.id}
                    module="settings"
                    subModule={page.id}
                    aria-label={`開啟 ${page.label}`}
                    className="group flex min-h-[184px] flex-col rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-[18px] pb-0 pt-[18px] text-inherit no-underline shadow-card transition-[box-shadow,border-color] duration-200 hover:border-teal-200 hover:shadow-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 focus-visible:ring-offset-2"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-teal-50 text-teal-700">
                        <Icon size={19} strokeWidth={1.8} />
                      </div>
                      <div className="min-w-0 flex-1 pt-px">
                        <h3 className="truncate text-[15.5px] font-semibold leading-tight tracking-tight text-[#0d1a2d]">
                          {page.label}
                        </h3>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">營運設定</p>
                      </div>
                    </div>
                    <p className="mt-3.5 line-clamp-2 min-h-[41px] text-[12.5px] leading-[1.64] text-muted-foreground">
                      {page.description}
                    </p>
                    <div className="mt-auto flex min-h-[43px] items-center justify-between gap-3 border-t border-[rgba(13,26,45,0.07)]">
                      <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
                        <Settings2 size={11} />
                        系統設定
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
                        開啟設定
                        <ArrowRight
                          size={11}
                          className="transition-transform duration-150 group-hover:translate-x-0.5"
                        />
                      </span>
                    </div>
                  </AppLink>
                );
              })}
            </div>
          </section>
        ) : null}
        {groups.length > 0 ? (
          groups.map(({ category, entries: categoryEntries }) => (
            <section key={category.id} aria-labelledby={`legacy-settings-section-${category.id}`}>
              <div className="mb-3 flex min-w-0 items-center gap-3">
                <div className="flex shrink-0 items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${category.dotClass}`} />
                  <h2
                    id={`legacy-settings-section-${category.id}`}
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
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {categoryEntries.map(({ item }) => {
                  const { icon: Icon, iconClass } = getSettingsIconMeta(item.id);
                  return (
                    <AppLink
                      key={item.id}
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
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{category.label}</p>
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
                          <ArrowRight
                            size={11}
                            className="transition-transform duration-150 group-hover:translate-x-0.5"
                          />
                        </span>
                      </div>
                    </AppLink>
                  );
                })}
              </div>
            </section>
          ))
        ) : operationsPages.length === 0 ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[rgba(13,26,45,0.16)] bg-white/60 px-6 py-14 text-center"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Search size={18} />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[#0d1a2d]">找不到符合條件的設定</p>
            <p className="mt-1 text-[12px] text-muted-foreground">試試其他關鍵字。</p>
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="mt-4 inline-flex h-8 items-center justify-center rounded-md bg-teal-600 px-3 text-[12px] font-medium text-white transition-colors hover:bg-teal-700"
              >
                清除搜尋
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
