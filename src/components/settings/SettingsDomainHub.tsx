import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useAuth } from '@/context/AuthContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import {
  settingsDomainById,
  settingsDomainPageCount,
  visibleDomainGroups,
  type SettingsDomainGroup,
  type SettingsDomainId,
  type SettingsDomainPage,
} from '@/lib/settingsDomains';
import { getSettingsIconMeta } from './settingsCatalogMeta';
import { HubCardGrid, HubEmpty, HubPillBar, HubSection, type HubPill } from '@/components/layout/hub/HubLayout';

/** 同一分類用同一個漸層，卡片顏色跟著分段走，不再逐頁配一套色。 */
const DOT_ACCENT: Record<string, { from: string; to: string; glow: string; shadow: string }> = {
  'bg-blue-500': { from: '#5b8cff', to: '#2f5ee8', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'bg-rose-500': { from: '#fb7185', to: '#e11d48', glow: 'rgba(225,29,72,.16)', shadow: 'rgba(225,29,72,.3)' },
  'bg-violet-500': { from: '#9b7cfc', to: '#7c5cfc', glow: 'rgba(124,92,252,.18)', shadow: 'rgba(124,92,252,.32)' },
  'bg-amber-500': { from: '#f3b74a', to: '#d99119', glow: 'rgba(217,145,25,.18)', shadow: 'rgba(217,145,25,.32)' },
  'bg-emerald-500': { from: '#34d399', to: '#0f9d76', glow: 'rgba(16,163,127,.18)', shadow: 'rgba(16,163,127,.32)' },
  'bg-cyan-500': { from: '#38bdf8', to: '#0e7490', glow: 'rgba(14,116,144,.18)', shadow: 'rgba(14,116,144,.32)' },
  'bg-slate-500': { from: '#94a3b8', to: '#475569', glow: 'rgba(71,85,105,.16)', shadow: 'rgba(71,85,105,.3)' },
};

const FALLBACK_ACCENT = DOT_ACCENT['bg-blue-500'];

/** 藥丸圖示色：跟分段圓點同一組色系，未選中時用得上。 */
const DOT_TONE: Record<string, string> = {
  'bg-blue-500': '#3b6ff5',
  'bg-rose-500': '#e0476f',
  'bg-violet-500': '#7c5cfc',
  'bg-amber-500': '#d99119',
  'bg-emerald-500': '#10a37f',
  'bg-cyan-500': '#0e7490',
  'bg-slate-500': '#64748b',
};

const ALL_PILL = 'all';

function matchesQuery(page: SettingsDomainPage, group: SettingsDomainGroup, query: string) {
  if (!query) return true;
  return [page.label, page.description, page.typeLabel, page.badge, page.statusSummary, group.label]
    .join(' ')
    .toLowerCase()
    .includes(query);
}

function SettingsPageCard({ page, group }: { page: SettingsDomainPage; group: SettingsDomainGroup }) {
  const { icon: PageIcon } = getSettingsIconMeta(page.id);
  const accent = DOT_ACCENT[group.dotClass] ?? FALLBACK_ACCENT;

  return (
    <AppLink
      module="settings"
      subModule={page.id}
      aria-label={`${page.primaryLabel}：${page.label}`}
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
          <PageIcon aria-hidden="true" />
        </span>
        <span className="m-tool-flags">
          <span className="m-tool-status setting">{page.typeLabel}</span>
          <span className="m-tool-status setting">{page.badge}</span>
        </span>
      </div>
      <h3>{page.label}</h3>
      <p>{page.description}</p>
      <div className="m-tool-foot">
        <span className="mr-auto min-w-0 truncate" title={page.statusSummary}>
          {page.statusSummary}
        </span>
        <span className="m-btn m-btn-ghost m-btn-sm shrink-0">
          {page.primaryLabel}
          <ArrowRight aria-hidden="true" />
        </span>
      </div>
    </AppLink>
  );
}

/** 單一管理領域的儀表板：Hero + 4 KPI + 分類藥丸 + 分段卡片。 */
export function SettingsDomainHub({ domainId }: { domainId: SettingsDomainId }) {
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(systemUser?.role);
  const domain = settingsDomainById(domainId);

  // 組織與權限、自動化、商務、監控四個領域整域只給管理層；
  // 側欄已按角色隱藏，這裡再守一層，避免直接輸入網址進來看到空殼。
  if (domain.adminOnly && !canSeeAdmin) {
    return (
      <HubEmpty
        title="此領域僅限管理層或以上"
        description="目前身份沒有這個管理領域的存取權限，如需查看請聯絡系統管理員。"
        action={
          <AppLink module="settings" subModule="home" className="m-btn m-btn-ghost">
            回到設置總覽
          </AppLink>
        }
      />
    );
  }

  return <SettingsDomainBody domainId={domainId} canSeeAdmin={canSeeAdmin} canSeeSuperAdmin={canSeeSuperAdmin} />;
}

function SettingsDomainBody({
  domainId,
  canSeeAdmin,
  canSeeSuperAdmin,
}: {
  domainId: SettingsDomainId;
  canSeeAdmin: boolean;
  canSeeSuperAdmin: boolean;
}) {
  const domain = settingsDomainById(domainId);
  const groups = useMemo(
    () => visibleDomainGroups(domain, canSeeAdmin, canSeeSuperAdmin),
    [domain, canSeeAdmin, canSeeSuperAdmin],
  );

  const [query, setQuery] = useState('');
  const [pill, setPill] = useState<string>(ALL_PILL);

  const normalizedQuery = query.trim().toLowerCase();
  const totalPages = settingsDomainPageCount(domain);

  const filteredGroups = useMemo(
    () =>
      groups
        .filter((group) => pill === ALL_PILL || group.id === pill)
        .map((group) => ({
          ...group,
          pages: group.pages.filter((page) => matchesQuery(page, group, normalizedQuery)),
        }))
        .filter((group) => group.pages.length > 0),
    [groups, pill, normalizedQuery],
  );

  const resultCount = filteredGroups.reduce((total, group) => total + group.pages.length, 0);
  const hasFilters = Boolean(normalizedQuery) || pill !== ALL_PILL;

  const pills: HubPill[] = [
    { id: ALL_PILL, label: '全部', count: totalPages, icon: Search },
    ...groups.map((group) => ({
      id: group.id,
      label: group.shortLabel,
      count: group.pages.length,
      icon: group.pages[0] ? getSettingsIconMeta(group.pages[0].id).icon : undefined,
      tone: DOT_TONE[group.dotClass],
    })),
  ];

  return (
    <div className="space-y-4">
      <PageHero
        kicker={`系統設定 · ${domain.label}`}
        title={domain.label}
        description={domain.description}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: `搜尋${domain.label}的 ${totalPages} 項設定…`,
          ariaLabel: `搜尋${domain.label}`,
        }}
        stats={domain.kpis.map((kpi) => ({
          label: kpi.label,
          icon: <kpi.icon aria-hidden="true" />,
          value: kpi.value,
          unit: kpi.unit,
          foot: <span>{kpi.foot}</span>,
        }))}
      />

      <HubPillBar pills={pills} value={pill} onChange={setPill} ariaLabel="依設定類型篩選" />

      {hasFilters ? (
        <div className="m-result-line" role="status" aria-live="polite">
          顯示 <strong>{resultCount}</strong> 項設定
          <span>（本領域共 {totalPages} 項）</span>
        </div>
      ) : null}

      {filteredGroups.length > 0 ? (
        filteredGroups.map((group) => {
          const groupIndex = groups.findIndex((item) => item.id === group.id);
          return (
            <HubSection
              key={group.id}
              index={String(groupIndex + 1).padStart(2, '0')}
              title={group.label}
              count={`${group.pages.length} 項`}
              description={group.description}
              dotClassName={group.dotClass}
            >
              <HubCardGrid>
                {group.pages.map((page) => (
                  <SettingsPageCard key={page.id} page={page} group={group} />
                ))}
              </HubCardGrid>
            </HubSection>
          );
        })
      ) : (
        <HubEmpty
          title="找不到符合條件的設定"
          description="試試其他關鍵字，或切回全部類型。"
          action={
            <button
              type="button"
              className="m-btn m-btn-primary"
              onClick={() => {
                setQuery('');
                setPill(ALL_PILL);
              }}
            >
              清除搜尋與篩選
            </button>
          }
        />
      )}
    </div>
  );
}

export type { SettingsDomainId };
