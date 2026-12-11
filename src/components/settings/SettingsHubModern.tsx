import { useMemo, useState } from 'react';
import {
  ArrowRight,
  FolderTree,
  Layers,
  ListChecks,
  Plug,
  Search,
  X,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useAuth } from '@/context/AuthContext';
import { PageHero, SectionHeader } from '@/components/layout/modern/PageHero';
import { canAccessSettings } from '@/lib/permissions';
import {
  SETTINGS_CATALOG,
  SETTINGS_CATEGORIES,
  type SettingsCatalogItem,
  type SettingsCategory,
  type SettingsCategoryId,
} from '@/lib/settingsCatalog';
import {
  SETTINGS_CATEGORY_SHORT_LABELS,
  SETTINGS_HUB_CARD_ORDER,
  settingsHubCardCopy,
} from '@/lib/settingsHubConfig';
import { getSettingsIconMeta } from './settingsCatalogMeta';

type CategoryFilter = 'all' | SettingsCategoryId;

interface CatalogEntry {
  item: SettingsCatalogItem;
  category: SettingsCategory;
  order: number;
}

const CARD_ORDER = new Map(SETTINGS_HUB_CARD_ORDER.map((id, index) => [id, index]));

const CARD_FALLBACK_DESCRIPTION =
  '調整此設定會影響相關模組的表單選項、資料歸屬與後續報表。';

function cardCopy(item: SettingsCatalogItem) {
  const copy = settingsHubCardCopy(item.id);
  return {
    typeLabel: copy?.typeLabel ?? '模組設定',
    badge: copy?.badge ?? '設定',
    description: copy?.description ?? item.description ?? CARD_FALLBACK_DESCRIPTION,
    statusSummary: copy?.statusSummary ?? '系統設定',
    primaryLabel: copy?.primaryLabel ?? '開啟設定',
  };
}

function CardBadges({ item }: { item: SettingsCatalogItem }) {
  const copy = cardCopy(item);
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <span className="m-tag">{copy.typeLabel}</span>
      <span className="m-tool-status setting">{copy.badge}</span>
    </div>
  );
}

function ModernSettingsCard({ entry }: { entry: CatalogEntry }) {
  const { item } = entry;
  const { icon: Icon, iconClass } = getSettingsIconMeta(item.id);
  const copy = cardCopy(item);

  return (
    <article className="m-card m-card--hover m-tool">
      <div className="m-tool-top">
        <span className={`m-tool-icon m-tool-icon--soft ${iconClass}`}>
          <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
        </span>
        <CardBadges item={item} />
      </div>
      <h3>{item.label}</h3>
      <p className="line-clamp-2 min-h-[38px]">{copy.description}</p>
      <div className="m-tool-foot">
        <span className="min-w-0 truncate text-[10.5px] text-muted-foreground" title={copy.statusSummary}>
          {copy.statusSummary}
        </span>
        <AppLink
          module="settings"
          subModule={item.id}
          aria-label={`${copy.primaryLabel}：${item.label}`}
          className="m-btn m-btn-primary m-btn-sm shrink-0 no-underline"
        >
          {copy.primaryLabel}
          <ArrowRight size={12} aria-hidden="true" />
        </AppLink>
      </div>
    </article>
  );
}

/** 現代版面的設置總覽：4 大維運類型 + 工具中心式卡片（設計書 v1.0）。 */
export function SettingsHubModern() {
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const entries = useMemo<CatalogEntry[]>(
    () =>
      SETTINGS_CATALOG.filter((item) => !item.adminOnly || canSeeAdmin)
        .map((item) => {
          const category =
            SETTINGS_CATEGORIES.find((candidate) => candidate.id === item.categoryId) ??
            SETTINGS_CATEGORIES[0];
          return {
            item,
            category,
            order: CARD_ORDER.get(item.id) ?? SETTINGS_HUB_CARD_ORDER.length,
          };
        })
        .sort((left, right) => left.order - right.order),
    [canSeeAdmin],
  );

  const normalizedQuery = query.trim().toLowerCase();

  const groups = useMemo(() => {
    const matchesQuery = (entry: CatalogEntry) => {
      if (!normalizedQuery) return true;
      const copy = cardCopy(entry.item);
      return [
        entry.item.label,
        entry.item.description,
        entry.category.label,
        entry.category.description,
        copy.typeLabel,
        copy.badge,
        copy.description,
        copy.statusSummary,
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery);
    };

    return SETTINGS_CATEGORIES.map((category, categoryIndex) => ({
      category,
      categoryIndex,
      entries: entries.filter(
        (entry) =>
          entry.category.id === category.id &&
          (categoryFilter === 'all' || categoryFilter === category.id) &&
          matchesQuery(entry),
      ),
    })).filter((group) => group.entries.length > 0);
  }, [entries, categoryFilter, normalizedQuery]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<SettingsCategoryId, number>();
    for (const entry of entries) {
      counts.set(entry.category.id, (counts.get(entry.category.id) ?? 0) + 1);
    }
    return counts;
  }, [entries]);

  const visibleCategoryCount = SETTINGS_CATEGORIES.filter(
    (category) => (categoryCounts.get(category.id) ?? 0) > 0,
  ).length;
  const masterDataCount = categoryCounts.get('master-data') ?? 0;
  const hasFilters = Boolean(normalizedQuery) || categoryFilter !== 'all';
  const resetFilters = () => {
    setQuery('');
    setCategoryFilter('all');
  };

  const categoryChips: { id: CategoryFilter; label: string; count: number }[] = [
    { id: 'all', label: '全部', count: entries.length },
    ...SETTINGS_CATEGORIES.map((category) => ({
      id: category.id as CategoryFilter,
      label: SETTINGS_CATEGORY_SHORT_LABELS[category.id],
      count: categoryCounts.get(category.id) ?? 0,
    })),
  ];

  return (
    <div className="space-y-5">
      <PageHero
        kicker="系統設定 · 設置"
        title="設置"
        badge={`${visibleCategoryCount} 個類型 · ${entries.length} 項設定`}
        description="按維運流程重組的四大類型：網站追蹤、廣告同步、帳號頻道與業務主檔。設定項目集中管理，不再按一級模組分散。"
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋設定項目、平台或用途…',
          ariaLabel: '搜尋設定',
        }}
        stats={[
          {
            label: '設定類型',
            icon: <Layers aria-hidden="true" />,
            value: visibleCategoryCount,
            unit: '類',
            foot: <span>按維運流程重組</span>,
          },
          {
            label: '設定項目',
            icon: <ListChecks aria-hidden="true" />,
            value: entries.length,
            unit: '項',
            foot: <span>全部集中管理</span>,
          },
          {
            label: '平台串接',
            icon: <Plug aria-hidden="true" />,
            value: 4,
            unit: '項',
            foot: <span>GA4 · GSC · Google Ads · Meta</span>,
          },
          {
            label: '主檔規則',
            icon: <FolderTree aria-hidden="true" />,
            value: masterDataCount,
            unit: '項',
            foot: <span>工作／文件／項目類型</span>,
          },
        ]}
      />

      <div className="m-chips" role="group" aria-label="依類型篩選設定">
        {categoryChips.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="m-chip"
            aria-pressed={categoryFilter === chip.id}
            onClick={() => setCategoryFilter(chip.id)}
          >
            {chip.label} ({chip.count})
          </button>
        ))}
      </div>

      <div className="space-y-7">
        {groups.length > 0 ? (
          groups.map(({ category, categoryIndex, entries: categoryEntries }) => (
            <section key={category.id} aria-labelledby={`settings-section-${category.id}`}>
              <SectionHeader
                index={String(categoryIndex + 1).padStart(2, '0')}
                title={category.label}
                count={`${categoryEntries.length} 項`}
                description={category.description}
                dotClassName={category.dotClass}
              />
              <div className="m-grid m-grid-3">
                {categoryEntries.map((entry) => (
                  <ModernSettingsCard key={entry.item.id} entry={entry} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <div role="status" className="m-empty">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Search size={18} />
            </div>
            <p className="mt-3 text-[13px] font-medium text-[#0d1a2d]">找不到符合條件的設定</p>
            <p className="mt-1 text-[12px] text-muted-foreground">試試其他關鍵字或切換設定類型。</p>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="m-btn m-btn-primary mt-4">
                清除搜尋與篩選
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
