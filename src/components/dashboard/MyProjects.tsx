import { useMemo, useState, type MouseEvent } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Folder, Clock, Loader2 } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { AppLink } from '@/components/AppLink';
import { PageHero, SectionHeader } from '@/components/layout/modern/PageHero';
import { isModifiedClick } from '@/lib/appNavigation';
import {
  buildDashboardProjectHref,
  openDashboardProjectDetail,
} from '@/lib/dashboardProjectNavigation';
import { isProjectHubId } from '@/lib/frequentReportItems';
import { cn } from '@/lib/utils';
import {
  useMyProjectsFromDayReports,
  type MyProjectRow,
} from '@/hooks/useMyProjectsFromDayReports';
import { relatedTypeLabels, type ProjectRelatedType } from '@/hooks/useProjects';
import { useProjectOrgLabels } from '@/hooks/useProjectOrgLabels';

function HoursShareBar({ myHours, teamHours }: { myHours: number; teamHours: number }) {
  const pct = teamHours > 0 ? Math.min(100, Math.round((myHours / teamHours) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-muted-foreground">
          我的工時 {myHours}h / 項目總工時 {teamHours}h
        </span>
        <span className="font-medium tabular-nums">{pct}%</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div
          className="h-full bg-teal-600 rounded-full transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function ProjectCard({ project }: { project: MyProjectRow }) {
  const { orgLine } = useProjectOrgLabels();
  const meta = [orgLine(project.companyListId, project.brandListId), project.clientName]
    .filter(Boolean)
    .join(' · ');

  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    // Ctrl/Cmd/Shift/Alt（或中鍵）交給瀏覽器用 href 另開分頁，href 已帶項目 id。
    if (isModifiedClick(event)) return;
    event.preventDefault();
    openDashboardProjectDetail(project.id);
  };

  // 項目的 related_id 可能是 Asana 任務 gid 等非 `projects.id` 的值；那些沒有
  // 項目主檔，連去詳情只會顯示「找不到此項目」，所以維持不可點。
  const hasProjectDetail = isProjectHubId(project.id);

  const card = (
    <Card
      className={cn(
        'h-full transition-colors duration-200',
        hasProjectDetail && 'hover:border-teal-300',
      )}
    >
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded bg-teal-50 flex items-center justify-center shrink-0">
              <Folder className="w-5 h-5 text-teal-600" />
            </div>
            <div className="min-w-0">
              <CardTitle className="text-[15px] font-semibold leading-tight truncate">
                {project.name}
              </CardTitle>
              <p className="text-[12px] text-muted-foreground mt-0.5 truncate">
                {meta || '—'}
              </p>
            </div>
          </div>
          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-sm bg-teal-50 text-teal-700 shrink-0">
            {project.relatedTypeLabel}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        <HoursShareBar myHours={project.myHours} teamHours={project.teamHours} />
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{project.contributorCount} 人參與 · {project.myEntryCount} 筆我的紀錄</span>
          <span className="flex items-center gap-1 shrink-0">
            <Clock size={11} />
            最近匯報：
            {project.myLastReportDate
              ? new Date(project.myLastReportDate).toLocaleDateString('zh-HK')
              : '—'}
          </span>
        </div>
      </CardContent>
    </Card>
  );

  if (!hasProjectDetail) {
    return <div title="此項目未建立項目主檔（例如 Asana 任務），暫無詳情頁">{card}</div>;
  }

  return (
    <a
      href={buildDashboardProjectHref(project.id)}
      onClick={handleOpen}
      title={`查看「${project.name}」的日報工時與團隊貢獻`}
      className="block no-underline text-inherit rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
    >
      {card}
    </a>
  );
}

/** 現代版「我的項目」：hero 頁頭 + 類型 chips + 項目卡。 */
function ModernMyProjects() {
  const { selectedCompanyId, selectedBrandId } = useApp();
  const { projects, loading, error, stats } = useMyProjectsFromDayReports();
  const { orgLine } = useProjectOrgLabels();
  const [typeFilter, setTypeFilter] = useState<'all' | ProjectRelatedType>('all');

  const displayProjects = useMemo(() => {
    return projects.filter((project) => {
      if (typeFilter !== 'all' && project.relatedType !== typeFilter) return false;
      if (selectedCompanyId && project.companyListId !== selectedCompanyId) return false;
      if (selectedBrandId && project.brandListId !== selectedBrandId) return false;
      return true;
    });
  }, [projects, typeFilter, selectedCompanyId, selectedBrandId]);

  const types = ['all', 'webandsystem', 'quotation_client', 'vchannel'] as const;

  const openProject = (event: MouseEvent<HTMLAnchorElement>, projectId: string) => {
    if (isModifiedClick(event)) return;
    event.preventDefault();
    openDashboardProjectDetail(projectId);
  };

  return (
    <div>
      <PageHero
        kicker="工作首頁 · 我的項目"
        title="我的項目"
        badge={`${displayProjects.length} 個項目`}
        description="依日報工時顯示您參與的項目，並對比個人與項目總工時。"
        stats={[
          { label: '參與項目', value: stats.projectCount, unit: '個', foot: <span>有日報工時</span> },
          { label: '我的總工時', value: stats.myTotalHours, unit: 'h', foot: <span>所有項目合計</span> },
          { label: '項目總工時', value: stats.teamTotalHours, unit: 'h', foot: <span>團隊合計</span> },
          { label: '近 30 天我的工時', value: stats.myRecentHours, unit: 'h', foot: <span>最近 30 天</span> },
        ]}
      />

      <section className="m-section">
        <SectionHeader
          index="01"
          title="項目列表"
          count={displayProjects.length}
          description="點擊卡片查看該項目的日報工時與團隊貢獻。"
        />
        <div className="m-chips" style={{ marginBottom: 10 }}>
          {types.map((category) => (
            <button
              key={category}
              type="button"
              className="m-chip"
              aria-pressed={typeFilter === category}
              onClick={() => setTypeFilter(category)}
            >
              {category === 'all' ? '全部' : relatedTypeLabels[category]}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="m-empty">載入我的項目工時中…</div>
        ) : error ? (
          <div className="m-empty">載入失敗：{error}</div>
        ) : displayProjects.length === 0 ? (
          <div className="m-empty">尚無日報工時關聯的項目。先提交日報，項目便會出現在這裡。</div>
        ) : (
          <div className="m-grid m-grid-2">
            {displayProjects.map((project) => {
              const meta = [orgLine(project.companyListId, project.brandListId), project.clientName]
                .filter(Boolean)
                .join(' · ');
              const pct =
                project.teamHours > 0
                  ? Math.min(100, Math.round((project.myHours / project.teamHours) * 100))
                  : 0;
              const lastReport = project.myLastReportDate
                ? new Date(project.myLastReportDate).toLocaleDateString('zh-HK')
                : '—';
              const body = (
                <>
                  <div className="m-project-top">
                    <div className="min-w-0">
                      <h3 className="truncate">{project.name}</h3>
                      <div className="m-meta truncate">{meta || '—'}</div>
                    </div>
                    <span className="m-pct">{pct}%</span>
                  </div>
                  <div className="m-track">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                  <div className="m-project-foot">
                    <span className="m-hours">
                      {project.myHours}h / {project.teamHours}h
                    </span>
                    <span>
                      {project.contributorCount} 人參與 · {project.myEntryCount} 筆我的紀錄
                    </span>
                  </div>
                  <div className="m-project-foot" style={{ marginTop: 4 }}>
                    <span className="m-tag teal">{project.relatedTypeLabel}</span>
                    <span>最近匯報：{lastReport}</span>
                  </div>
                </>
              );

              if (!isProjectHubId(project.id)) {
                return (
                  <div key={project.id} className="m-card m-project" title="此項目未建立項目主檔（例如 Asana 任務），暫無詳情頁">
                    {body}
                  </div>
                );
              }
              return (
                <a
                  key={project.id}
                  href={buildDashboardProjectHref(project.id)}
                  onClick={(event) => openProject(event, project.id)}
                  title={`查看「${project.name}」的日報工時與團隊貢獻`}
                  className="m-card m-card--hover m-project"
                >
                  {body}
                </a>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function MyProjects() {
  const { layoutTheme } = useApp();
  return layoutTheme === 'modern' ? <ModernMyProjects /> : <ClassicMyProjects />;
}

function ClassicMyProjects() {
  const { selectedCompanyId, selectedBrandId } = useApp();
  const { projects, loading, error, stats } = useMyProjectsFromDayReports();
  const [typeFilter, setTypeFilter] = useState<'all' | ProjectRelatedType>('all');

  const displayProjects = useMemo(() => {
    return projects.filter((p) => {
      if (typeFilter !== 'all' && p.relatedType !== typeFilter) return false;
      if (selectedCompanyId && p.companyListId !== selectedCompanyId) return false;
      if (selectedBrandId && p.brandListId !== selectedBrandId) return false;
      return true;
    });
  }, [projects, typeFilter, selectedCompanyId, selectedBrandId]);

  return (
    <div className="space-y-5">
      <div className="sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-1 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">我的項目</h1>
          <p className="text-[14px] text-muted-foreground mt-1">
            依日報工時顯示您參與的項目，並對比個人與項目總工時
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(['all', 'webandsystem', 'quotation_client', 'vchannel'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setTypeFilter(cat)}
              className={cn(
                'px-3 py-1.5 rounded text-[12px] font-medium transition-colors',
                typeFilter === cat
                  ? 'bg-teal-600 text-white'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80',
              )}
            >
              {cat === 'all' ? '全部' : relatedTypeLabels[cat]}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card>
            <CardContent className="p-3">
              <div className="text-[12px] text-muted-foreground">參與項目</div>
              <div className="text-[24px] font-bold text-teal-600 mt-0.5 tabular-nums">
                {stats.projectCount}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-[12px] text-muted-foreground">我的總工時</div>
              <div className="text-[24px] font-bold text-foreground mt-0.5 tabular-nums">
                {stats.myTotalHours}h
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-[12px] text-muted-foreground">項目總工時</div>
              <div className="text-[24px] font-bold text-foreground mt-0.5 tabular-nums">
                {stats.teamTotalHours}h
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-3">
              <div className="text-[12px] text-muted-foreground">近 30 天我的工時</div>
              <div className="text-[24px] font-bold text-teal-700 mt-0.5 tabular-nums">
                {stats.myRecentHours}h
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16 text-[13px] text-muted-foreground gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
          載入我的項目工時中…
        </div>
      ) : error ? (
        <div className="text-center py-12 text-[13px] text-rose-600">
          載入失敗：{error}
        </div>
      ) : displayProjects.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground text-[14px]">
          尚無日報工時關聯的項目。
          <AppLink
            module="day-report"
            subModule="submit"
            className="ml-2 text-teal-600 font-medium hover:underline"
          >
            前往提交日報
          </AppLink>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayProjects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  );
}
