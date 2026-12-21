import { Suspense, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Clock, DollarSign, FileText, FolderKanban, Film, Globe, Plus, Video } from 'lucide-react';
import { Loader2 } from 'lucide-react';
import { KPIStatsGrid } from './KPIStatsGrid';
import { ProjectProgressPanel } from './ProjectProgressPanel';
import { QuickActions } from './QuickActions';
import { RecentActivity } from './RecentActivity';
import { MyProjects } from './MyProjects';
import { LayoutChromeLabPage } from './LayoutChromeLabPage';
import { useApp } from '@/context/AppContext';
import { AppLink } from '@/components/AppLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { SectionHeader } from '@/components/layout/modern/PageHero';
import { useDashboardOverviewStats } from '@/hooks/useDashboardOverviewStats';
import { useProjects, relatedTypeLabels } from '@/hooks/useProjects';
import { useProjectHours } from '@/hooks/useProjectHours';
import { useProjectOrgLabels } from '@/hooks/useProjectOrgLabels';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { isModifiedClick } from '@/lib/appNavigation';
import { buildDashboardProjectHref, openDashboardProjectDetail } from '@/lib/dashboardProjectNavigation';
import { lazyNamed } from '@/lib/lazyNamed';
import {
  readSelectedDashboardProjectId,
  writeSelectedDashboardProjectId,
} from '@/lib/dashboardProjectNavigation';

// 項目詳情只在真正打開時下載，避免首頁（著陸頁）chunk 被詳情頁與其 hooks 撐大。
const ProjectDetail = lazyNamed(() => import('./ProjectDetail'), 'ProjectDetail');

interface DashboardModuleProps {
  subModule?: string;
}

function ProjectDetailFallback() {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-[13px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在載入項目詳情…
    </div>
  );
}

const MODERN_QUICK_ACTIONS = [
  { id: 'report', label: '提交日報', hint: '每日必做', icon: FileText, module: 'day-report', subModule: 'submit', tint: 'm-tint-teal' },
  { id: 'quote', label: '報價單列表', hint: '查看待簽署報價', icon: DollarSign, module: 'quotation', subModule: 'list', tint: 'm-tint-amber' },
  { id: 'market', label: '市場項目', hint: '進行中的項目', icon: FolderKanban, module: 'quotation', subModule: 'projects', tint: 'm-tint-blue' },
  { id: 'video', label: '上傳影片', hint: '影片統籌與審核', icon: Video, module: 'video', subModule: 'coordination', tint: 'm-tint-rose' },
] as const;

function pctFoot(pct: number | null, label: string) {
  if (pct == null) return <span>{label}</span>;
  return (
    <>
      <span className={pct >= 0 ? 'm-trend up' : 'm-trend down'}>
        {pct >= 0 ? '+' : ''}
        {pct}%
      </span>
      {label}
    </>
  );
}

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return Number(rounded.toFixed(1)).toLocaleString('en-US');
}

/** 現代版面的儀表板：hero 頁頭 + 快捷入口 + 項目卡 + 近期活動。 */
function ModernDashboardOverview() {
  const { user, selectedCompanyId, selectedBrandId } = useApp();
  const overview = useDashboardOverviewStats();
  const { projects, loading: projectsLoading } = useProjects({ activeOnly: true });
  const { data: hoursMap, loading: hoursLoading } = useProjectHours(30);
  const { orgLine } = useProjectOrgLabels();
  const { items: activities, loading: activityLoading } = useRecentActivity();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return projects
      .filter((project) => {
        if (selectedCompanyId && project.companyListId !== selectedCompanyId) return false;
        if (selectedBrandId && project.brandListId !== selectedBrandId) return false;
        return true;
      })
      .map((project) => {
        const stat = hoursMap[project.id];
        const teamHours = Math.round((stat?.totalHours ?? 0) * 10) / 10;
        const myHours = Math.round((stat?.myHours ?? 0) * 10) / 10;
        return {
          ...project,
          teamHours,
          myHours,
          mySharePct: teamHours > 0 ? Math.round((myHours / teamHours) * 100) : 0,
          lastUpdate: stat?.lastUpdate
            ? new Date(stat.lastUpdate).toLocaleDateString('zh-HK')
            : '—',
          meta: [relatedTypeLabels[project.relatedType], orgLine(project.companyListId, project.brandListId)]
            .filter(Boolean)
            .join(' · '),
        };
      })
      .filter((project) => project.teamHours > 0)
      .filter((project) => {
        if (!needle) return true;
        return `${project.name} ${project.meta}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => b.teamHours - a.teamHours)
      .slice(0, 6);
  }, [projects, hoursMap, selectedCompanyId, selectedBrandId, orgLine, query]);

  const handleOpenProject = (event: MouseEvent<HTMLAnchorElement>, projectId: string) => {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    openDashboardProjectDetail(projectId);
  };

  return (
    <div>
      <PageHeader
        kicker="工作首頁 · 儀表板"
        title="儀表板"
        badge="MPS · 營銷專案系統"
        description={
          <>
            歡迎回來，<strong>{user.name}</strong>。這裡集中顯示網站、影片與本月工時；項目明細可到「我的項目」查看。
          </>
        }
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋我的項目…',
          ariaLabel: '搜尋我的項目',
        }}
        actions={
          <>
            <AppLink module="day-report" subModule="submit" className="m-btn m-btn-primary">
              <Plus aria-hidden="true" />
              提交日報
            </AppLink>
            <AppLink module="dashboard" subModule="my-projects" className="m-btn m-btn-ghost">
              我的項目
            </AppLink>
          </>
        }
        stats={[
          {
            label: '上線網站',
            icon: <Globe aria-hidden="true" />,
            value: overview.loading ? '—' : overview.liveWebsiteCount,
            unit: '個',
            foot: <span>目前上線</span>,
          },
          {
            label: '已發佈影片',
            icon: <Film aria-hidden="true" />,
            value: overview.loading ? '—' : overview.publishedVideoCount,
            unit: '支',
            foot: pctFoot(overview.videosMomPct, '較上月'),
          },
          {
            label: '本月投入工時',
            icon: <Clock aria-hidden="true" />,
            value: overview.loading ? '—' : formatHours(overview.thisMonthHours),
            unit: 'h',
            foot: pctFoot(overview.hoursMomPct, '較上月'),
          },
          {
            label: '進行中項目',
            icon: <FolderKanban aria-hidden="true" />,
            value: projectsLoading ? '—' : projects.length,
            unit: '個',
            foot: <span>{projectsLoading ? '載入中…' : '已建立項目主檔'}</span>,
          },
        ]}
      />

      <section className="m-section">
        <SectionHeader
          index="01"
          title="快捷入口"
          count={MODERN_QUICK_ACTIONS.length}
          description="最常做的四件事，直接跳到對應頁面。"
        />
        <div className="m-grid m-grid-4">
          {MODERN_QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <AppLink
                key={action.id}
                module={action.module}
                subModule={action.subModule}
                className="m-card m-card--hover m-quick"
              >
                <span className={`m-quick-icon ${action.tint}`}>
                  <Icon aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <b>{action.label}</b>
                  <span>{action.hint}</span>
                </span>
                <svg className="m-quick-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7" />
                  <path d="M8.5 7H17v8.5" />
                </svg>
              </AppLink>
            );
          })}
        </div>
      </section>

      <section className="m-section">
        <SectionHeader
          index="02"
          title="即時專案進度"
          count={rows.length || undefined}
          description="依近 30 天日報工時排序，列出你參與且已有工時的項目。"
          action={
            <AppLink module="dashboard" subModule="my-projects" className="m-link">
              查看全部
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17 17 7" />
                <path d="M8.5 7H17v8.5" />
              </svg>
            </AppLink>
          }
        />
        {projectsLoading || hoursLoading ? (
          <div className="m-empty">載入工時進度中…</div>
        ) : rows.length === 0 ? (
          <div className="m-empty">
            {query.trim()
              ? '找不到符合的項目，試試其他關鍵字。'
              : '尚無工時進度資料。先提交日報，項目便會出現在這裡。'}
          </div>
        ) : (
          <div className="m-grid m-grid-2">
            {rows.map((project) => (
              <a
                key={project.id}
                href={buildDashboardProjectHref(project.id)}
                onClick={(event) => handleOpenProject(event, project.id)}
                title={`查看「${project.name}」的日報工時與團隊貢獻`}
                className="m-card m-card--hover m-project"
              >
                <div className="m-project-top">
                  <div className="min-w-0">
                    <h3 className="truncate">{project.name}</h3>
                    <div className="m-meta truncate">{project.meta || '—'}</div>
                  </div>
                  <span className="m-pct">{project.mySharePct}%</span>
                </div>
                <div className="m-track">
                  <i style={{ width: `${project.mySharePct}%` }} />
                </div>
                <div className="m-project-foot">
                  <span className="m-hours">
                    {project.myHours}h / {project.teamHours}h
                  </span>
                  <span>最近匯報：{project.lastUpdate}</span>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      <section className="m-section">
        <SectionHeader
          index="03"
          title="近期活動"
          count={activities.length || undefined}
          description="團隊最近提交的日報、更新與新增紀錄。"
          action={
            <AppLink module="day-report" subModule="team-view" className="m-link">
              查看全部
            </AppLink>
          }
        />
        <div className="m-card m-card--flat">
          <div className="m-feed">
            {activityLoading ? (
              <div className="py-6 text-center text-[11.5px] text-[var(--m-muted-2)]">載入中…</div>
            ) : activities.length === 0 ? (
              <div className="py-6 text-center text-[11.5px] text-[var(--m-muted-2)]">暫無近期活動</div>
            ) : (
              activities.map((item) => {
                const body = (
                  <>
                    <span className="m-feed-dot" aria-hidden="true" />
                    <span className="min-w-0">
                      <b>{item.user}</b>
                      <span className="m-what"> {item.action}</span>
                    </span>
                    <span className="m-feed-time">{item.time}</span>
                  </>
                );
                return item.navModule ? (
                  <AppLink
                    key={item.id}
                    module={item.navModule}
                    subModule={item.navSubModule}
                    className="m-feed-row"
                  >
                    {body}
                  </AppLink>
                ) : (
                  <div key={item.id} className="m-feed-row">
                    {body}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      <div className="m-note">
        <span>
          現代版面 v2：30px 工作區頁頭＋8px 白卡＋13px 表格；數字口徑與經典版面一致，可在右上角切回經典比對。
        </span>
      </div>
    </div>
  );
}

/** 經典版面的儀表板（原樣保留）。 */
function DashboardOverview() {
  const { user } = useApp();

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <PageHeader title="儀表板" description={`歡迎回來，${user.name}`} />

      {/* KPI Stats */}
      <KPIStatsGrid />

      {/* Quick Actions */}
      <QuickActions />

      {/* Project Progress (full width) */}
      <ProjectProgressPanel />

      {/* Recent Activity */}
      <RecentActivity />
    </div>
  );
}

/**
 * 項目詳情（hidden 路由）：由「我的項目」卡片或項目進度面板寫入
 * `mps_selected_project_id` 後進入；切換項目只改 hash query，所以另聽 hashchange。
 */
function DashboardProjectDetail() {
  const { navigateTo } = useApp();
  const [hashTick, setHashTick] = useState(0);

  useEffect(() => {
    const onHashChange = () => setHashTick((tick) => tick + 1);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const projectId = useMemo(() => readSelectedDashboardProjectId(), [hashTick]);

  const handleBack = () => {
    // 返回列表時清掉上次選擇，避免日後直接開 #dashboard/project-detail 時
    // 顯示一個使用者早已離開的舊項目。
    writeSelectedDashboardProjectId(null);
    navigateTo('dashboard', 'my-projects');
  };

  return (
    <ProjectDetail
      projectId={projectId ?? undefined}
      onBack={handleBack}
    />
  );
}

export function DashboardModule({ subModule }: DashboardModuleProps) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';

  switch (subModule) {
    case 'my-projects':
      return <MyProjects />;
    case 'project-detail':
      return (
        <Suspense fallback={<ProjectDetailFallback />}>
          <DashboardProjectDetail />
        </Suspense>
      );
    case 'layout-lab':
      return <LayoutChromeLabPage />;
    case 'overview':
    default:
      return isModern ? <ModernDashboardOverview /> : <DashboardOverview />;
  }
}
