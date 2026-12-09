import { lazy, Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp } from '@/context/AppContext';
import { ReaddyConversionJobProvider } from '@/context/ReaddyConversionJobContext';
import { ReaddyConversionJobNotice } from '@/components/tools-center/readdy-framer/ReaddyConversionJobNotice';
import { AppLayout } from '@/components/layout/AppLayout';

// Each module is its own file so the first paint does not wait on one multi-megabyte
// script. A single ~9MB entry was stalling in transit and Chrome aborted it with
// net::ERR_HTTP2_PING_FAILED, which left the homepage blank.
const DashboardModule = lazy(() =>
  import('@/components/dashboard/DashboardModule').then((m) => ({ default: m.DashboardModule })),
);
const DayReportModule = lazy(() =>
  import('@/components/day-report/DayReportModule').then((m) => ({ default: m.DayReportModule })),
);
const QuotationModule = lazy(() =>
  import('@/components/quotation/QuotationModule').then((m) => ({ default: m.QuotationModule })),
);
const ProjectModule = lazy(() =>
  import('@/components/project/ProjectModule').then((m) => ({ default: m.ProjectModule })),
);
const WebsiteModule = lazy(() =>
  import('@/components/website/WebsiteModule').then((m) => ({ default: m.WebsiteModule })),
);
const ArticlesModule = lazy(() =>
  import('@/components/articles/ArticlesModule').then((m) => ({ default: m.ArticlesModule })),
);
const MarketingModule = lazy(() =>
  import('@/components/marketing/MarketingModule').then((m) => ({ default: m.MarketingModule })),
);
const VideoModule = lazy(() =>
  import('@/components/video/VideoModule').then((m) => ({ default: m.VideoModule })),
);
const GraphicDesignPage = lazy(() =>
  import('@/components/graphic-design/GraphicDesignPage').then((m) => ({ default: m.GraphicDesignPage })),
);
const TalentModule = lazy(() =>
  import('@/components/talent/TalentModule').then((m) => ({ default: m.TalentModule })),
);
const SupplierModule = lazy(() =>
  import('@/components/supplier/SupplierModule').then((m) => ({ default: m.SupplierModule })),
);
const ReportModule = lazy(() =>
  import('@/components/report/ReportModule').then((m) => ({ default: m.ReportModule })),
);
const ToolsCenterModule = lazy(() =>
  import('@/components/tools-center/ToolsCenterModule').then((m) => ({ default: m.ToolsCenterModule })),
);
const FinanceModule = lazy(() =>
  import('@/components/finance/FinanceModule').then((m) => ({ default: m.FinanceModule })),
);
const SettingsModule = lazy(() =>
  import('@/components/settings/SettingsModule').then((m) => ({ default: m.SettingsModule })),
);

function ModuleFallback() {
  return (
    <div className="flex items-center gap-2 text-[14px] text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      正在開啟頁面…
    </div>
  );
}

function ModuleRouter() {
  const { currentModule, currentSubModule } = useApp();

  let page;
  switch (currentModule) {
    case 'dashboard':
      page = <DashboardModule subModule={currentSubModule} />;
      break;
    case 'day-report':
      page = <DayReportModule subModule={currentSubModule} />;
      break;
    case 'quotation':
      page = <QuotationModule subModule={currentSubModule} sectionModule="quotation" />;
      break;
    case 'system-dev':
      page = <QuotationModule subModule={currentSubModule} sectionModule="system-dev" />;
      break;
    case 'project':
      page = <ProjectModule subModule={currentSubModule} />;
      break;
    case 'website':
      page = <WebsiteModule subModule={currentSubModule} />;
      break;
    case 'articles':
      page = <ArticlesModule />;
      break;
    case 'marketing':
      page = <MarketingModule subModule={currentSubModule} />;
      break;
    case 'video':
      page = <VideoModule subModule={currentSubModule} />;
      break;
    case 'graphic-design':
      page = <GraphicDesignPage />;
      break;
    case 'talent':
      page = <TalentModule subModule={currentSubModule} />;
      break;
    case 'supplier':
      page = <SupplierModule subModule={currentSubModule} />;
      break;
    case 'report':
      page = <ReportModule subModule={currentSubModule} />;
      break;
    case 'tools-center':
      page = <ToolsCenterModule subModule={currentSubModule} />;
      break;
    case 'finance':
      page = <FinanceModule subModule={currentSubModule} />;
      break;
    case 'settings':
      page = <SettingsModule subModule={currentSubModule} />;
      break;
    default:
      page = <DashboardModule />;
  }

  return <Suspense fallback={<ModuleFallback />}>{page}</Suspense>;
}

function Home() {
  return (
    <AppProvider>
      <ReaddyConversionJobProvider>
        <AppLayout>
          <ModuleRouter />
        </AppLayout>
        <ReaddyConversionJobNotice />
      </ReaddyConversionJobProvider>
    </AppProvider>
  );
}

export default Home;
