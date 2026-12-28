import { useMemo, useState, type ElementType, type ReactNode } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Clapperboard,
  ClipboardList,
  Columns3,
  CreditCard,
  FileSpreadsheet,
  FileSignature,
  FileText,
  BookOpen,
  Briefcase,
  FolderKanban,
  Gauge,
  Handshake,
  History,
  Home,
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
  Scale,
  Search,
  Send,
  Settings,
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
  Wrench,
} from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { PageHero, SectionHeader } from '@/components/layout/modern/PageHero';
import { useAuth } from '@/context/AuthContext';
import { mainMenuItems, type SubMenuItem } from '@/context/AppContext';
import { canAccessSettings, isSuperAdmin } from '@/lib/permissions';
import { SETTINGS_HOME_ID } from '@/lib/settingsCatalog';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { NewlyApprovedKolPanel } from '@/components/workspace/NewlyApprovedKolPanel';

/**
 * 模組工作區（modern 主題）。
 *
 * 每個模組的第一頁＝工作區：一張 30px 大圓角 hero（標題、說明、搜尋、主 CTA）
 * 加上依側欄分組的入口卡，右側放全站最近動態。供應商及藝人改放新加入KOL。
 * 入口卡直接由 `mainMenuItems` 推導，所以新增／下架頁面時工作區會自動跟上，
 * 不會有第二份選單。
 *
 * 卡片尺寸對齊工具中心的工具卡（3 欄、min-height 196、icon 42）。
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
    description: '站點清單、流量、Search Console 與用量管理，加上查詢表單與分析工具連接。',
  },
  marketing: {
    kicker: '營銷管理 · 工作區',
    description: '付費廣告成效、成本與點擊趨勢、反向連結 — 一個工作區看完這個月的投放。',
  },
  video: {
    kicker: '影片製作 · 工作區',
    description: '拍攝排期、製作、審核、發佈，加上工具中心的腳本分鏡與提示詞捷徑。',
  },
  talent: {
    kicker: '供應商及藝人 · 工作區',
    description: '藝人與 KOL 的清單、面試與申請，加上供應商主檔與類型，集中在同一個入口。',
  },
  finance: {
    kicker: '會計財務 · 工作區',
    description: '應收、應付、續訂與 BV 分配 — 財務的每條線各自有入口。',
  },
};

/**
 * 入口卡的一句話說明（key = `${moduleId}/${subModuleId}`）。
 * 沒有寫到的頁面會退回「分類名」當說明，卡片不會空一塊。
 */
const PAGE_DESCRIPTIONS: Record<string, string> = {
  'day-report/submit': '填今天的日報、工時與 AI 使用，送出前檢查 8 小時與必填項目。',
  'day-report/today-team': '指定日期每個人交了沒、工時夠不夠，可依公司、品牌與團隊篩選。',
  'day-report/team-view': '按月看團隊填寫情況與工時分佈，抓出漏報與異常。',
  'day-report/analytics': '按項目統計人員投入的工時與占比，支援按天／週／月。',
  'day-report/work-report': '按個人統計參與項目的工時與占比，依部門分組。',
  'day-report/personal-work-log': '逐筆列出每人的匯報日期、項目、內容與工時。',
  'day-report/output-efficiency': '最終稿且數量大於 0 的成果，按員工比較工時與修改次數。',
  'day-report/project-hour-benefit': '按匯報項目看工時、人工成本與項目收益。',
  'day-report/pm-workload': '近 30 日每位同事日報報過的項目與提案，負載按自己的工時乘迫切性。',

  'quotation/asana-pending': '把 Asana 上的新任務匯入成 Pitching 或 Project。',
  'quotation/pitching': '未成交前的提案與跟進，記錄客戶、金額與狀態。',
  'quotation/projects': '已簽約項目的進度、收支與負責人。',
  'quotation/clients': '客戶主檔：聯絡人、狀態與往來紀錄。',
  'quotation/important-dates': '專案與客戶的關鍵日期提醒。',
  'quotation/list': '所有報價單與版本，含簽署狀態。',
  'quotation/bv-allocation': '把項目收入分配到 BV 與業績。',
  'quotation/project-ar': '項目應收與收款進度（連到會計財務）。',
  'quotation/quote-esign': '集中處理已發出報價與驗收單的待辦：補章、作廢、新版本、留言與轉發票。',

  'system-dev/asana-pending': '把 Asana 上的新任務匯入成 Pitching 或 Project。',
  'system-dev/pitching': '未成交前的提案與跟進，記錄客戶、金額與狀態。',
  'system-dev/projects': '已簽約項目的進度、收支與負責人。',
  'system-dev/clients': '客戶主檔：聯絡人、狀態與往來紀錄。',
  'system-dev/important-dates': '專案與客戶的關鍵日期提醒。',
  'system-dev/list': '所有報價單與版本，含簽署狀態。',
  'system-dev/bv-allocation': '把項目收入分配到 BV 與業績。',
  'system-dev/quote-esign': '集中處理已發出報價與驗收單的待辦：補章、作廢、新版本、留言與轉發票。',
  'system-dev/dev-rules': '公司的開發規則，以及 GitHub 或內部新增的 Skills。同事可以新增、修改和刪除。',

  'website/list': '所有網站與系統的站點清單、層級與狀態。',
  'website/traffic': 'GA4 流量：工作階段、使用者與來源。',
  'website/gsc': 'Search Console 曝光、點擊與平均排名。',
  'website/usage': '已同步的 Vercel 實際費用，以及 Supabase Compute 與 API 用量。',
  'website/form-settings': '設定查詢表格的欄位、通知、Asana 同發佈連結。',
  'website/asana-inquiries': '從 Asana 進來的查詢與指派。',
  'website/inquiry-stats': '按網站查看查詢數量，並可快選 30 至 360 日。',
  'website/inquiry-ads-impact': '按香港時間比較不同鐘點的 Google Ads 總費用和查詢量。',

  'marketing/google-ads': 'MCC 帳戶的 campaign 成效與每日指標。',
  'marketing/facebook-ads': 'Meta campaign 成效，多 Business 彙總。',
  'marketing/ads-cost-trend': '以品牌看廣告成本走勢，可切換按月。',
  'marketing/ads-click-trend': '曝光、點擊、轉換與 CPC/CPA 趨勢。',
  'marketing/ads-comparison': '最多三個 campaign 並排比較每日成效。',
  'marketing/ads-change-history': 'campaign 的異動紀錄與操作人。',
  'marketing/backlink': '各平台反向連結的購買與費用。',

  'video/coordination': '全局影片產出時間軸，所有狀態一覽。',
  'video/schedule': '拍攝日曆與準備清單：腳本、Model、場地、攝影師。',
  'video/production': '素材與剪輯執行，完成後提交審核。',
  'video/review': '審核 Demo 成品，通過或退件並填寫理由。',
  'video/publish': '多平台發佈與發佈日期管理。',
  'video/link-script-storyboard': '用 AI 把腳本拆成分鏡表。',
  'video/link-ai-video-prompt': '把分鏡轉成可直接用的生成提示詞。',
  'video/link-cantonese-vo-prompt': '粵語聲演的語氣、節奏與停頓提示。',

  'talent/list': '藝人主檔：資料、分類與合作階段。',
  'talent/invite': '產生填表連結，並在同一份名單上安排面試、評分與取錄。',
  'talent/kol-list': '全部 KOL，可用類型／來源／狀態篩選。點一位 KOL 會打開個人檔案。',
  'talent/kol-cooperated': '已合作過的 KOL 與歷史紀錄。',
  'talent/kol-apply': 'KOL 申請表單的審核佇列。',
  'talent/suppliers': '供應商主檔與聯絡方式。',
  'talent/supplier-types': '供應商分類與預設條件。',

  'finance/receivables': '已開票未收款的項目與到期日。',
  'finance/annual-fees': '年度收費項目的排程與收款。',
  'finance/bad-debts': '確定收不到的帳，與處理狀態。',
  'finance/due-soon': '即將到期的應付支出。',
  'finance/payables': '已收到請款但未付款的帳。',
  'finance/recurring': '自動續訂的訂閱與到期提醒。',
  'finance/bv-allocation': '客戶項目收入分配到 BV。',
};

const ICONS: Record<string, ElementType> = {
  'asana-pending': Inbox,
  'dev-rules': BookOpen,
  pitching: Send,
  projects: FolderKanban,
  clients: Building2,
  'important-dates': CalendarDays,
  list: FileText,
  'quote-esign': FileSignature,
  'bv-allocation': PieChart,
  'project-ar': Wallet,
  submit: ClipboardList,
  'today-team': Users,
  'team-view': BarChart3,
  analytics: TrendingUp,
  'work-report': FileSpreadsheet,
  'personal-work-log': NotebookPen,
  'output-efficiency': Gauge,
  'project-hour-benefit': Briefcase,
  'pm-workload': Scale,
  'work-categories': NotebookPen,
  traffic: LineChart,
  gsc: Search,
  usage: Gauge,
  'form-settings': ClipboardList,
  'asana-inquiries': MessagesSquare,
  'inquiry-stats': PieChart,
  'inquiry-ads-impact': BarChart3,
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
  'link-script-storyboard': PenTool,
  'link-ai-video-prompt': Sparkles,
  'link-cantonese-vo-prompt': Mic,
  invite: UserPlus,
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

const TINTS = ['m-tint-teal', 'm-tint-blue', 'm-tint-amber', 'm-tint-rose', 'm-tint-violet'];

function tintFor(index: number) {
  return TINTS[index % TINTS.length];
}

function iconFor(item: SubMenuItem): ElementType {
  return ICONS[item.id] ?? LayoutGrid;
}

function describe(moduleId: string, item: SubMenuItem, section: string): string {
  return PAGE_DESCRIPTIONS[`${moduleId}/${item.id}`] ?? `前往「${section}」的${item.label}頁面。`;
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

function Avatar({ name }: { name: string }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return <span className="m-feed-avatar" aria-hidden="true">{initial}</span>;
}

function ActivityRow({
  entry,
}: {
  entry: { id: string; user: string; action: string; time: string; navModule?: string; navSubModule?: string };
}) {
  const body = (
    <>
      <Avatar name={entry.user} />
      <span className="min-w-0 flex-1">
        <b>{entry.user}</b> <span className="m-what">{entry.action}</span>
      </span>
      <span className="m-feed-time">{entry.time}</span>
    </>
  );
  return entry.navModule ? (
    <AppLink module={entry.navModule} subModule={entry.navSubModule} className="m-feed-row">
      {body}
    </AppLink>
  ) : (
    <div className="m-feed-row">{body}</div>
  );
}

function QuickLink({
  icon,
  title,
  hint,
  module,
  subModule,
  tint,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  module: string;
  subModule?: string;
  tint: string;
}) {
  return (
    <AppLink module={module} subModule={subModule} className="m-quick">
      <span className={`m-quick-icon ${tint}`} aria-hidden="true">{icon}</span>
      <span className="m-quick-main">
        <b>{title}</b>
        <span>{hint}</span>
      </span>
      <ArrowUpRight className="m-quick-arrow" aria-hidden="true" />
    </AppLink>
  );
}

function RecentActivityPanel() {
  const { items: activity, loading: activityLoading } = useRecentActivity();
  return (
    <div className="m-panel">
      <div className="m-panel-head">
        <h2 className="m-panel-title">
          <History aria-hidden="true" />
          最近動態
        </h2>
        <span className="m-panel-count">{activity.length}</span>
      </div>
      <div className="m-panel-body m-panel-body--flush">
        <div className="m-feed">
          {activityLoading ? (
            <p className="m-feed-row">正在讀取最近動態…</p>
          ) : activity.length === 0 ? (
            <p className="m-feed-row">目前沒有新的團隊動態。</p>
          ) : (
            activity.slice(0, 6).map((entry) => <ActivityRow key={entry.id} entry={entry} />)
          )}
        </div>
      </div>
    </div>
  );
}

export function ModuleWorkspace({ moduleId }: { moduleId: string }) {
  const { systemUser } = useAuth();
  const [query, setQuery] = useState('');

  const menu = mainMenuItems.find((item) => item.id === moduleId);
  const copy = MODULE_WORKSPACE_COPY[moduleId];

  const canSeeAdmin = canAccessSettings(systemUser?.role);
  const canSeeSuperAdmin = isSuperAdmin(systemUser?.role);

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
        description={copy.description}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: `搜尋${menu.label}的頁面…`,
          ariaLabel: `搜尋${menu.label}的頁面`,
        }}
        actions={
          primary ? (
            <div className="flex w-full flex-col gap-2">
              <p className="m-hero-note m-hero-note--start">
                共 <b>{groups.length}</b> 個分類 · <b>{visibleItems.length}</b> 個頁面
              </p>
              <div className="flex justify-end">
                <AppLink
                  module={moduleId}
                  subModule={primary.id}
                  className="m-btn m-btn-primary"
                >
                  開啟 {primary.label}
                  <ArrowUpRight aria-hidden="true" />
                </AppLink>
              </div>
            </div>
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
                        <span className="m-entry-top">
                          <span
                            className={`m-entry-icon ${tintFor(groupIndex + itemIndex)}`}
                            aria-hidden="true"
                          >
                            <Icon />
                          </span>
                          <span className="m-entry-section">
                            {external ? '其他模組' : group.title}
                          </span>
                        </span>
                        <span className="m-entry-title">{item.label}</span>
                        <span className="m-entry-desc">
                          {describe(moduleId, item, group.title)}
                        </span>
                        <span className="m-entry-foot">
                          <span>開啟頁面</span>
                          <span className="m-entry-go" aria-hidden="true">
                            <ArrowUpRight />
                          </span>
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
          {moduleId === 'talent' ? <NewlyApprovedKolPanel /> : <RecentActivityPanel />}

          <div className="m-panel">
            <div className="m-panel-head">
              <h2 className="m-panel-title">
                <LayoutGrid aria-hidden="true" />
                快速前往
              </h2>
            </div>
            <div className="m-panel-body m-panel-body--flush">
              <div className="m-quicklist">
                <QuickLink
                  icon={<Home size={17} />}
                  title="工作首頁"
                  hint="今日待辦、KPI 與項目進度"
                  module="dashboard"
                  tint="m-tint-teal"
                />
                <QuickLink
                  icon={<Wrench size={17} />}
                  title="工具中心"
                  hint="全部 AI 工具與工作情景"
                  module="tools-center"
                  subModule="home"
                  tint="m-tint-blue"
                />
                <QuickLink
                  icon={<Settings size={17} />}
                  title="設置總覽"
                  hint="帳號、權限與模組設定"
                  module="settings"
                  subModule={SETTINGS_HOME_ID}
                  tint="m-tint-violet"
                />
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
