import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp } from '@/context/AppContext';
import { ReaddyConversionJobProvider } from '@/context/ReaddyConversionJobContext';
import { ReaddyConversionJobNotice } from '@/components/tools-center/readdy-framer/ReaddyConversionJobNotice';
import { AppLayout } from '@/components/layout/AppLayout';
import { lazyNamed } from '@/lib/lazyNamed';

const DashboardModule = lazyNamed(() => import('@/components/dashboard/DashboardModule'), 'DashboardModule');
const DayReportModule = lazyNamed(() => import('@/components/day-report/DayReportModule'), 'DayReportModule');
const QuotationModule = lazyNamed(() => import('@/components/quotation/QuotationModule'), 'QuotationModule');
const ProjectModule = lazyNamed(() => import('@/components/project/ProjectModule'), 'ProjectModule');
const WebsiteModule = lazyNamed(() => import('@/components/website/WebsiteModule'), 'WebsiteModule');
const ArticlesModule = lazyNamed(() => import('@/components/articles/ArticlesModule'), 'ArticlesModule');
const MarketingModule = lazyNamed(() => import('@/components/marketing/MarketingModule'), 'MarketingModule');
const VideoModule = lazyNamed(() => import('@/components/video/VideoModule'), 'VideoModule');
const GraphicDesignPage = lazyNamed(() => import('@/components/graphic-design/GraphicDesignPage'), 'GraphicDesignPage');
const TalentModule = lazyNamed(() => import('@/components/talent/TalentModule'), 'TalentModule');
const SupplierModule = lazyNamed(() => import('@/components/supplier/SupplierModule'), 'SupplierModule');
const ReportModule = lazyNamed(() => import('@/components/report/ReportModule'), 'ReportModule');
const ToolsCenterModule = lazyNamed(() => import('@/components/tools-center/ToolsCenterModule'), 'ToolsCenterModule');
const FinanceModule = lazyNamed(() => import('@/components/finance/FinanceModule'), 'FinanceModule');
const SettingsModule = lazyNamed(() => import('@/components/settings/SettingsModule'), 'SettingsModule');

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
