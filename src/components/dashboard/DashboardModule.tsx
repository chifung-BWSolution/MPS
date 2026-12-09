import { Suspense, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { KPIStatsGrid } from './KPIStatsGrid';
import { ProjectProgressPanel } from './ProjectProgressPanel';
import { QuickActions } from './QuickActions';
import { RecentActivity } from './RecentActivity';
import { MyProjects } from './MyProjects';
import { useApp } from '@/context/AppContext';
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

function DashboardOverview() {
  const { user } = useApp();

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div>
        <h1 className="text-[32px] font-bold tracking-tight">儀表板</h1>
        <p className="text-[14px] text-muted-foreground mt-1">
          歡迎回來，{user.name}
        </p>
      </div>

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
  switch (subModule) {
    case 'my-projects':
      return <MyProjects />;
    case 'project-detail':
      return (
        <Suspense fallback={<ProjectDetailFallback />}>
          <DashboardProjectDetail />
        </Suspense>
      );
    case 'overview':
    default:
      return <DashboardOverview />;
  }
}
