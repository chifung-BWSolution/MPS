import { Suspense, type ComponentType } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { lazyNamed } from '@/lib/lazyNamed';
import { type SettingsCatalogItem } from '@/lib/settingsCatalog';

const WorkCategoriesManager = lazyNamed(() => import('@/components/day-report/WorkCategoriesManager'), 'WorkCategoriesManager');
const OutputTypesSettings = lazyNamed(() => import('@/components/day-report/OutputTypesSettings'), 'OutputTypesSettings');
const QuotationDocTypesSettings = lazyNamed(() => import('@/components/quotation/QuotationDocTypesSettings'), 'QuotationDocTypesSettings');
const QuotationProjectTypesSettings = lazyNamed(() => import('@/components/quotation/QuotationProjectTypesSettings'), 'QuotationProjectTypesSettings');
const VideoChannelsSettingsPage = lazyNamed(() => import('@/components/video/VideoChannelsSettingsPage'), 'VideoChannelsSettingsPage');
const VideoAccountsList = lazyNamed(() => import('@/components/video/VideoAccountsList'), 'VideoAccountsList');
const VideoLoginMethodsModule = lazyNamed(() => import('@/components/video/VideoLoginMethodsModule'), 'VideoLoginMethodsModule');
const AdsDataSyncModule = lazyNamed(() => import('@/components/marketing/AdsDataSyncModule'), 'AdsDataSyncModule');
const AdsTagsSettingsModule = lazyNamed(() => import('@/components/marketing/AdsTagsSettingsModule'), 'AdsTagsSettingsModule');
const AdsEmailAlertModule = lazyNamed(() => import('@/components/marketing/AdsEmailAlertModule'), 'AdsEmailAlertModule');
const AnalyticsConnectionsModule = lazyNamed(() => import('@/components/website/AnalyticsConnectionsModule'), 'AnalyticsConnectionsModule');

/** 設定頁只認得一個「模組情境」參數；沒有情境時就是全域視角。 */
type ModuleSettingPageProps = {
  moduleScope?: string;
};

const MODULE_SETTING_PAGE_BY_ID: Record<string, ComponentType<ModuleSettingPageProps>> = {
  'work-categories': WorkCategoriesManager,
  'output-types': OutputTypesSettings,
  'doc-types': QuotationDocTypesSettings,
  'project-types': QuotationProjectTypesSettings,
  channels: VideoChannelsSettingsPage,
  accounts: VideoAccountsList,
  'login-methods': VideoLoginMethodsModule,
  'ads-data-sync': AdsDataSyncModule,
  'ads-tags': AdsTagsSettingsModule,
  'ads-email-alert': AdsEmailAlertModule,
  'analytics-connections': AnalyticsConnectionsModule,
};

const FALLBACK = (
  <p role="status" className="text-[13px] text-muted-foreground">
    載入設定…
  </p>
);

/**
 * 集中過來的模組設定頁本體。
 *
 * - 由 `SettingsModule`（`#settings/<id>`）渲染，路由與權限見 `settingsCatalog`。
 */
export function ModuleSettingPage({ item }: { item: SettingsCatalogItem }) {
  const Page = MODULE_SETTING_PAGE_BY_ID[item.id];
  const body = Page ? (
    <Suspense fallback={FALLBACK}>
      <Page />
    </Suspense>
  ) : (
    <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-6 text-[13px] text-muted-foreground">
      此設定頁尚未連接。
    </div>
  );

  // 頁面自己帶大標題（頻道設定、平台帳號…）就照原樣渲染，避免重複標題。
  if (item.ownsHeader) return body;

  return (
    <div className="space-y-6">
      <PageHeader kicker="系統設定" title={item.label} description={item.description} />
      {body}
    </div>
  );
}

