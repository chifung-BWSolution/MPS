import { useMemo, useState, type ElementType } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clapperboard,
  ClipboardList,
  Columns3,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Handshake,
  History,
  Inbox,
  LayoutGrid,
  LayoutList,
  LineChart,
  Link2,
  MessagesSquare,
  Mic,
  MousePointerClick,
  NotebookPen,
  PenTool,
  PieChart,
  Repeat,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Tags,
  Target,
  TrendingDown,
  TrendingUp,
  Truck,
  Upload,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { PageHero, SectionHeader } from '@/components/layout/modern/PageHero';
import { useAuth } from '@/context/AuthContext';
import { mainMenuItems, type SubMenuItem } from '@/context/AppContext';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import { SETTINGS_HOME_ID } from '@/lib/settingsCatalog';
import { useRecentActivity } from '@/hooks/useRecentActivity';

/**
 * 模組工作區（modern 主題）。
 *
 * 每個模組的第一頁＝工作區：一張 30px 大圓角 hero（標題、說明、搜尋、主 CTA）
 * 加上依側欄分組的入口卡，右側放全站最近動態。入口卡直接由 `mainMenuItems`
 * 推導，所以新增／下架頁面時工作區會自動跟上，不會有第二份選單。
 */

interface WorkspaceCopy {
  kicker: string;
  description: string;
}

const MODULE_WORKSPACE_COPY: Record<string, WorkspaceCopy> = {
  'day-report': {
    kicker: '工作匯報 · 工作區',
    description: '今天要交什麼、團隊交了沒、這個月的工時落在哪個項目 — 都從這裡進。',
  },
  quotation: {
    kicker: '市場項目 · 工作區',
    description: '從 Asana 待匯入、Pitching、報價到客戶與 AR 收款，市場項目的每一步。',
  },
  'system-dev': {
    kicker: '開發項目 · 工作區',
    description: '開發項目的 Pitching、報價與收款；流程與市場項目共用同一套。',
  },
  website: {
    kicker: '網站系統 · 工作區',
    description: '站點清單、流量與 Search Console，加上查詢表單與分析工具連接。',
  },
  marketing: {
    kicker: '行銷管理 · 工作區',
    description: '付費廣告成效、成本與點擊趨勢、反向連結 — 一個工作區看完這個月的投放。',
  },
  video: {
    kicker: '影片製作 · 工作區',
    description: '拍攝排期、製作、審核、發佈，加上腳本分鏡與提示詞的 AI 創作工具。',
  },
  talent: {
    kicker: '藝人管理 · 工作區',
    description: '藝人與 KOL 的清單、面試安排與申請審核，集中在同一個入口。',
  },
  finance: {
    kicker: '會計財務 · 工作區',
    description: '應收、應付、供應商與 BV 分配 — 財務的四條線各自有入口。',
  },
};

const ICONS: Record<string, ElementType> = {
  'asana-pending': Inbox,
  pitching: Send,
  projects: FolderKanban,
  clients: Building2,
  'important-dates': CalendarDays,
  list: FileText,
  'bv-allocation': PieChart,
  'link-suppliers': Truck,
  'link-supplier-types': Tags,
  'project-ar': Wallet,
  submit: ClipboardList,
  'today-team': Users,
  'team-view': BarChart3,
  analytics: TrendingUp,
  'work-report': FileSpreadsheet,
  'personal-work-log': NotebookPen,
  'work-categories': NotepadIcon,
  traffic: LineChart,
  gsc: Search,
  'asana-inquiries': MessagesSquare,
  'inquiry-stats': PieChart,
  'google-ads': Target,
  'facebook-ads': Share2,
  'ads-cost-trend': TrendingDown,
  'ads-click-trend': MousePointerClick,
  'ads-comparison': Columns3,
  'ads-change-history': History,
  backlink: Link2,
  coordination: LayoutList,
  schedule: CalendarClock,
  production: Clapperboard,
  review: ShieldCheck,
  publish: Upload,
  'script-storyboard': PenTool,
  'ai-video-prompt': Sparkles,
  'link-cantonese-vo-prompt': Mic,
  invite: UserPlus,
  interviews: CalendarCheck,
  'kol-list': Star,
  'kol-cooperated': Handshake,
  'kol-apply': Inbox,
  receivables: Wallet,
  'annual-fees': CalendarRange,
  'bad-debts': AlertTriangle,
  'due-soon': AlarmClock,
  payables: CreditCard,
  recurring: Repeat,
  suppliers: Truck,
  'supplier-types': Tags,
};

/** 佔位圖示：工作類型設定用，避免與其他清單圖示重複。 */
function NotepadIcon(props: { size?: number }) {
  return <NotebookPen {...props} />;
}

const TINTS = ['m-tint-teal', 'm-tint-blue', 'm-tint-amber', 'm-tint-rose', 'm-tint-violet'];

function tintFor(index: number) {
  return TINTS[index % TINTS.length];
}

function iconFor(item: SubMenuItem): ElementType {
  return ICONS[item.id] ?? LayoutGrid;
}

interface WorkspaceGroup {
  key: string;
  title: string;
  items: SubMenuItem[];
}

function groupBySection(items: SubMenuItem[]): WorkspaceGroup[] {
  const groups: WorkspaceGroup[] = [];
  for (const item of items) {
    const title = item.section?.trim() || '頁面';
    const existing = groups.find((group) => group.title === title);
    if (existing) existing.items.push(item);
    else groups.push({ key: title, title, items: [item] });
  }
  return groups;
}

export function ModuleWorkspace({ moduleId }: { moduleId: string }) {
  const { systemUser, userInfo } = useAuth();
  const [query, setQuery] = useState('');
  const { items: activity, loading: activityLoading } = useRecentActivity();

  const menu = mainMenuItems.find((item) => item.id === moduleId);
  const copy = MODULE_WORKSPACE_COPY[moduleId];

  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(userInfo?.role_tag, systemUser?.position);

  const visibleItems = useMemo(() => {
    if (!menu) return [];
    return menu.subMenus.filter((item) => {
      if (item.hidden || item.retired) return false;
      if (item.id === 'overview') return false;
      // 現代主題把各模組的設置頁集中到「設置」，這裡只留功能頁。
      if (item.classicOnly) return false;
      if (item.adminOnly && !canSeeAdmin) return false;
      if (item.superAdminOnly && !canSeeSuperAdmin) return false;
      return true;
    });
  }, [menu, canSeeAdmin, canSeeSuperAdmin]);

  const needle = query.trim().toLowerCase();
  const filteredItems = useMemo(
    () =>
      needle
        ? visibleItems.filter((item) =>
            `${item.label} ${item.section ?? ''}`.toLowerCase().includes(needle),
          )
        : visibleItems,
    [visibleItems, needle],
  );

  const groups = useMemo(() => groupBySection(filteredItems), [filteredItems]);
  const primary = visibleItems[0];

  if (!menu || !copy) return null;

  return (
    <div className="m-workspace">
      <PageHero
        kicker={copy.kicker}
        title={menu.label}
        badge={`${visibleItems.length} 個頁面`}
        description={copy.description}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: `搜尋${menu.label}的頁面…`,
          ariaLabel: `搜尋${menu.label}的頁面`,
        }}
        actions={
          primary ? (
            <>
              <AppLink
                module={moduleId}
                subModule={primary.id}
                className="m-btn m-btn-primary"
              >
                開啟 {primary.label}
                <ArrowUpRight aria-hidden="true" />
              </AppLink>
              <p className="m-hero-note">
                共 <b>{groups.length}</b> 個分類 · <b>{visibleItems.length}</b> 個頁面
              </p>
            </>
          ) : null
        }
      />

      <div className="m-workspace-body">
        <div className="m-workspace-main">
          {groups.length === 0 ? (
            <div className="m-empty">
              <Search aria-hidden="true" size={18} />
              沒有符合「{query}」的頁面。
            </div>
          ) : (
            groups.map((group, groupIndex) => (
              <section
                key={group.key}
                className={groupIndex === 0 ? 'm-section m-section--first' : 'm-section'}
              >
                <SectionHeader
                  index={String(groupIndex + 1).padStart(2, '0')}
                  title={group.title}
                  count={group.items.length}
                />
                <div className="m-entry-grid">
                  {group.items.map((item, itemIndex) => {
                    const Icon = iconFor(item);
                    const external = Boolean(item.linkTo);
                    return (
                      <AppLink
                        key={`${item.id}-${item.linkTo?.module ?? moduleId}`}
                        module={item.linkTo?.module ?? moduleId}
                        subModule={item.linkTo?.subModule ?? item.id}
                        query={item.linkTo?.query}
                        className="m-entry"
                      >
                        <span
                          className={`m-entry-icon ${tintFor(groupIndex + itemIndex)}`}
                          aria-hidden="true"
                        >
                          <Icon />
                        </span>
                        <span className="m-entry-main">
                          <span className="m-entry-title">{item.label}</span>
                          <span className="m-entry-meta">
                            {external ? '前往其他模組' : group.title}
                            {item.badge ? ` · ${item.badge}` : ''}
                          </span>
                        </span>
                        <span className="m-entry-go" aria-hidden="true">
                          <ArrowUpRight />
                        </span>
                      </AppLink>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>

        <aside className="m-workspace-aside">
          <div className="m-panel">
            <div className="m-panel-head">
              <h2 className="m-panel-title">
                <History aria-hidden="true" />
                最近動態
              </h2>
            </div>
            <div className="m-panel-body m-panel-body--flush">
              <div className="m-feed">
                {activityLoading ? (
                  <p className="m-feed-row">正在讀取最近動態…</p>
                ) : activity.length === 0 ? (
                  <p className="m-feed-row">目前沒有新的團隊動態。</p>
                ) : (
                  activity.slice(0, 6).map((entry) =>
                    entry.navModule ? (
                      <AppLink
                        key={entry.id}
                        module={entry.navModule}
                        subModule={entry.navSubModule}
                        className="m-feed-row"
                      >
                        <span className="m-feed-dot" aria-hidden="true" />
                        <span className="min-w-0">
                          <b>{entry.user}</b> <span className="m-what">{entry.action}</span>
                        </span>
                        <span className="m-feed-time">{entry.time}</span>
                      </AppLink>
                    ) : (
                      <div key={entry.id} className="m-feed-row">
                        <span className="m-feed-dot" aria-hidden="true" />
                        <span className="min-w-0">
                          <b>{entry.user}</b> <span className="m-what">{entry.action}</span>
                        </span>
                        <span className="m-feed-time">{entry.time}</span>
                      </div>
                    ),
                  )
                )}
              </div>
            </div>
          </div>

          <div className="m-panel">
            <div className="m-panel-head">
              <h2 className="m-panel-title">
                <LayoutGrid aria-hidden="true" />
                快速前往
              </h2>
            </div>
            <div className="m-panel-body">
              <div className="flex flex-col gap-1.5">
                <AppLink module="dashboard" className="m-link">
                  工作首頁
                  <ArrowUpRight aria-hidden="true" />
                </AppLink>
                <AppLink module="tools-center" subModule="home" className="m-link">
                  工具中心
                  <ArrowUpRight aria-hidden="true" />
                </AppLink>
                <AppLink module="settings" subModule={SETTINGS_HOME_ID} className="m-link">
                  設置總覽
                  <ArrowUpRight aria-hidden="true" />
                </AppLink>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
