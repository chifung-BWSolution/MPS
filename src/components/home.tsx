import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { AppProvider, useApp, resolveSubModule } from '@/context/AppContext';
import { ReaddyConversionJobProvider } from '@/context/ReaddyConversionJobContext';
import { ReaddyConversionJobNotice } from '@/components/tools-center/readdy-framer/ReaddyConversionJobNotice';
import { AppLayout } from '@/components/layout/AppLayout';
import { lazyNamed } from '@/lib/lazyNamed';

const DashboardModule = lazyNamed(() => import('@/components/dashboard/DashboardModule'), 'DashboardModule');
const DayReportModule = lazyNamed(() => import('@/components/day-report/DayReportModule'), 'DayReportModule');
const QuotationModule = lazyNamed(() => import('@/components/quotation/QuotationModule'), 'QuotationModule');
const WebsiteModule = lazyNamed(() => import('@/components/website/WebsiteModule'), 'WebsiteModule');
const MarketingModule = lazyNamed(() => import('@/components/marketing/MarketingModule'), 'MarketingModule');
const VideoModule = lazyNamed(() => import('@/components/video/VideoModule'), 'VideoModule');
const TalentModule = lazyNamed(() => import('@/components/talent/TalentModule'), 'TalentModule');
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
  const { currentModule, currentSubModule, layoutTheme } = useApp();

  // 切換版面主題時不改網址：經典版面沒有「總覽」工作區，就在同一頁把內容
  // 換成該模組原本的第一個功能頁；切回現代又會回到工作區。
  const subModule =
    layoutTheme === 'classic' && currentSubModule === 'overview'
      ? resolveSubModule(currentModule, 'overview')
      : currentSubModule;

  let page;
  switch (currentModule) {
    case 'dashboard':
      page = <DashboardModule subModule={subModule} />;
      break;
    case 'day-report':
      page = <DayReportModule subModule={subModule} />;
      break;
    case 'quotation':
      page = <QuotationModule subModule={subModule} sectionModule="quotation" />;
      break;
    case 'system-dev':
      page = <QuotationModule subModule={subModule} sectionModule="system-dev" />;
      break;
    case 'website':
      page = <WebsiteModule subModule={subModule} />;
      break;
    case 'marketing':
      page = <MarketingModule subModule={subModule} />;
      break;
    case 'video':
      page = <VideoModule subModule={subModule} />;
      break;
    case 'talent':
      page = <TalentModule subModule={subModule} />;
      break;
    case 'tools-center':
      page = <ToolsCenterModule subModule={subModule} />;
      break;
    case 'finance':
      page = <FinanceModule subModule={subModule} />;
      break;
    case 'settings':
      page = <SettingsModule subModule={subModule} />;
      break;
    default:
      page = <DashboardModule />;
  }

  return (
    <Suspense fallback={<ModuleFallback />}>
      <div className={layoutTheme === 'modern' ? 'm-page min-w-0' : 'min-w-0'}>{page}</div>
    </Suspense>
  );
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
