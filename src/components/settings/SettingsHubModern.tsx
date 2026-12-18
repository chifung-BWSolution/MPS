import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowRight, Layers, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { useAuth } from '@/context/AuthContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import {
  SETTINGS_DOMAINS,
  SETTINGS_PAGE_TOTAL,
  SETTINGS_TOTAL_WITH_HOME,
  visibleDomainGroups,
  visibleSettingsDomains,
  type SettingsDomain,
} from '@/lib/settingsDomains';
import { HubEmpty } from '@/components/layout/hub/HubLayout';

/**
 * 現代版面的「設置總覽」：五大管理領域的入口頁（設計書 v1.0 §3）。
 *
 * 這裡只做導覽：每個領域一張卡，卡片列出該領域的代表頁面與權限範圍；
 * 領域內的完整卡片牆在 `SettingsDomainHub`，兩邊共用同一份 domains 資料。
 */

/** 領域卡的漸層與圖示底色，跟領域色系一致。 */
const DOMAIN_ACCENT: Record<string, { from: string; to: string; glow: string; shadow: string }> = {
  'data-ops': { from: '#5b8cff', to: '#2f5ee8', glow: 'rgba(59,111,245,.16)', shadow: 'rgba(59,111,245,.32)' },
  'org-access': { from: '#9b7cfc', to: '#7c5cfc', glow: 'rgba(124,92,252,.18)', shadow: 'rgba(124,92,252,.32)' },
  automation: { from: '#f3b74a', to: '#d99119', glow: 'rgba(217,145,25,.18)', shadow: 'rgba(217,145,25,.32)' },
  commerce: { from: '#34d399', to: '#0f9d76', glow: 'rgba(16,163,127,.18)', shadow: 'rgba(16,163,127,.32)' },
  monitoring: { from: '#fb7185', to: '#e11d48', glow: 'rgba(225,29,72,.16)', shadow: 'rgba(225,29,72,.3)' },
};

const FALLBACK_ACCENT = DOMAIN_ACCENT['data-ops'];

const QUICK_LINKS: { id: string; label: string; hint: string }[] = [
  { id: 'permissions-matrix', label: '權限矩陣', hint: '全站角色 × 頁面權限總表，改授權從這裡看' },
  { id: 'analytics-connections', label: '分析工具連接', hint: 'GA4 / GSC / Google Ads / Meta 連線與帳戶識別碼' },
  { id: 'scheduled-tasks', label: '定時任務中心', hint: '每日同步排程、最近一次執行結果與失敗重跑' },
  { id: 'ai-usage', label: 'AI 用量統計', hint: '本月 Token 消耗、各工具呼叫次數與成本' },
];

const ADMIN_ONLY_PAGE_COUNT = SETTINGS_DOMAINS.reduce(
  (total, domain) =>
    total +
    domain.groups.reduce(
      (sub, group) => sub + group.pages.filter((page) => page.adminOnly).length,
      0,
    ),
  0,
);

function DomainCard({
  domain,
  canSeeAdmin,
  canSeeSuperAdmin,
}: {
  domain: SettingsDomain;
  canSeeAdmin: boolean;
  canSeeSuperAdmin: boolean;
}) {
  const Icon = domain.icon;
  const accent = DOMAIN_ACCENT[domain.id] ?? FALLBACK_ACCENT;
  const groups = visibleDomainGroups(domain, canSeeAdmin, canSeeSuperAdmin);
  const pageCount = groups.reduce((total, group) => total + group.pages.length, 0);
  const sample = groups.flatMap((group) => group.pages).slice(0, 4);

  return (
    <AppLink
      module="settings"
      subModule={domain.id}
      className="m-card m-card--hover m-tool"
      aria-label={`進入${domain.label}`}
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
          <Icon aria-hidden="true" />
        </span>
        <span className="m-tool-status setting">{pageCount} 項設定</span>
      </div>
      <h3>{domain.label}</h3>
      <p>{domain.description}</p>
      <div className="flex flex-wrap gap-1.5">
        {sample.map((page) => (
          <span
            key={page.id}
            className="rounded-md bg-[var(--m-line-soft)] px-1.5 py-0.5 text-[10px] text-[#4f6a7e]"
          >
            {page.label}
          </span>
        ))}
      </div>
      <div className="m-tool-foot">
        <span className="mr-auto">{domain.adminOnly ? '管理員專屬' : '團隊可見'}</span>
        <span className="m-btn m-btn-ghost m-btn-sm shrink-0">
          進入
          <ArrowRight aria-hidden="true" />
        </span>
      </div>
    </AppLink>
  );
}

export function SettingsHubModern() {
  const { systemUser } = useAuth();
  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(systemUser?.role);
  const [query, setQuery] = useState('');

  const domains = useMemo(() => visibleSettingsDomains(canSeeAdmin), [canSeeAdmin]);
  const normalizedQuery = query.trim().toLowerCase();

  // 搜尋會跨全部領域比對：命中時只留符合的領域，並列出命中的頁面名稱。
  const matched = useMemo(() => {
    if (!normalizedQuery) {
      return domains.map((domain) => ({
        domain,
        pages: [] as string[],
        groups: visibleDomainGroups(domain, canSeeAdmin, canSeeSuperAdmin).length,
      }));
    }
    return domains
      .map((domain) => {
        const groups = visibleDomainGroups(domain, canSeeAdmin, canSeeSuperAdmin);
        const pages = groups
          .flatMap((group) => group.pages)
          .filter((page) =>
            [page.label, page.description, page.typeLabel, page.badge, page.statusSummary, domain.label]
              .join(' ')
              .toLowerCase()
              .includes(normalizedQuery),
          );
        return { domain, pages: pages.map((page) => page.label), groups: groups.length };
      })
      .filter((entry) => entry.pages.length > 0);
  }, [canSeeAdmin, canSeeSuperAdmin, domains, normalizedQuery]);

  return (
    <div className="space-y-4">
      <PageHero
        kicker="系統設定 · 設置總覽"
        title="系統設定"
        description={`${SETTINGS_PAGE_TOTAL} 個設定頁收斂成五個管理領域。搜尋框可跨全部設定即時過濾名稱、標籤與用途；任何一頁都能用「領域 → 卡片」或直接搜尋兩條路抵達。`}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: `搜尋 ${SETTINGS_TOTAL_WITH_HOME} 項設定、平台或用途…`,
          ariaLabel: '搜尋設定',
        }}
        stats={[
          {
            label: '設定頁面',
            icon: <Layers aria-hidden="true" />,
            value: SETTINGS_TOTAL_WITH_HOME,
            unit: '頁',
            foot: <span>5 個領域 + 本頁</span>,
          },
          {
            label: '管理領域',
            icon: <Search aria-hidden="true" />,
            value: domains.length,
            unit: '類',
            foot: <span>每組 4–11 項，不再平鋪</span>,
          },
          {
            label: '平台串接',
            icon: <Sparkles aria-hidden="true" />,
            value: 4,
            unit: '項',
            foot: <span>GA4 · GSC · Google Ads · Meta</span>,
          },
          {
            label: '管理員專屬',
            icon: <ShieldCheck aria-hidden="true" />,
            value: ADMIN_ONLY_PAGE_COUNT,
            unit: '項',
            foot: <span>依角色決定是否顯示</span>,
          },
        ]}
      />

      {matched.length > 0 ? (
        <>
          <div className="m-section">
            <div className="m-section-head">
              <div className="min-w-0">
                <h2 className="m-section-title">
                  <span className="m-section-index">01</span>
                  <span className="truncate">五大管理領域</span>
                  <span className="m-section-count">{domains.length}</span>
                </h2>
                <p className="m-section-desc">
                  每個領域點進去都是同一套儀表板：Hero、4 張 KPI、分類藥丸、分段卡片。
                </p>
              </div>
            </div>

            <div className="m-grid m-grid-3">
              {matched.map(({ domain, pages }) => (
                <div key={domain.id} className="flex flex-col gap-2">
                  <DomainCard domain={domain} canSeeAdmin={canSeeAdmin} canSeeSuperAdmin={canSeeSuperAdmin} />
                  {normalizedQuery ? (
                    <p className="px-1 text-[11px] text-muted-foreground">
                      命中 {pages.length} 頁：{pages.join(' · ')}
                    </p>
                  ) : null}
                </div>
              ))}
              {!normalizedQuery ? (
                <AppLink
                  module="settings"
                  subModule="home"
                  className="m-card flex flex-col items-center justify-center gap-2 border-dashed bg-white/50 p-5 text-center"
                  aria-label="改用搜尋找設定"
                >
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--m-teal-soft)] text-[var(--m-teal-700)]">
                    <Search aria-hidden="true" />
                  </span>
                  <b className="text-[13px] text-[#0d1a2d]">記不住放在哪一區？</b>
                  <span className="text-[11.5px] leading-[1.55] text-muted-foreground">
                    直接搜尋 {SETTINGS_PAGE_TOTAL} 項設定，命中後顯示所屬領域與權限，不用逐區翻。
                  </span>
                </AppLink>
              ) : null}
            </div>
          </div>

          <div className="m-section">
            <div className="m-section-head">
              <div className="min-w-0">
                <h2 className="m-section-title">
                  <span className="m-section-index">02</span>
                  <span className="truncate">常用捷徑</span>
                  <span className="m-section-count">{QUICK_LINKS.length}</span>
                </h2>
                <p className="m-section-desc">日常最常被點開的四頁。</p>
              </div>
            </div>

            <div className="m-grid m-grid-2">
              {QUICK_LINKS.map((link) => (
                <AppLink
                  key={link.id}
                  module="settings"
                  subModule={link.id}
                  className="m-card m-card--hover flex items-center gap-3 px-4 py-3 no-underline"
                >
                  <span className="min-w-0 flex-1">
                    <b className="block text-[12.8px] font-semibold text-[#0d1a2d]">{link.label}</b>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{link.hint}</span>
                  </span>
                  <ArrowRight size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                </AppLink>
              ))}
            </div>
          </div>
        </>
      ) : (
        <HubEmpty
          title="找不到符合條件的設定"
          description="試試其他關鍵字，或直接從上方五個領域進入。"
          action={
            <button type="button" className="m-btn m-btn-primary" onClick={() => setQuery('')}>
              清除搜尋
            </button>
          }
        />
      )}
    </div>
  );
}
