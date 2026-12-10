import { useEffect, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { ModuleWorkspace } from '@/components/workspace/ModuleWorkspace';
import { GoogleAdsModule } from './GoogleAdsModule';
import { FacebookAdsModule } from './FacebookAdsModule';
import { AdsCostTrendModule } from './AdsCostTrendModule';
import { AdsClickTrendModule } from './AdsClickTrendModule';
import { AdsComparisonModule } from './AdsComparisonModule';
import { AdsChangeHistoryModule } from './AdsChangeHistoryModule';
import { BacklinkModule } from './BacklinkModule';
import { AdsDataSyncModule } from './AdsDataSyncModule';
import { AdsTagsSettingsModule } from './AdsTagsSettingsModule';
import { AdsEmailAlertModule } from './AdsEmailAlertModule';
import { parseAdsCampaignHashQuery } from '@/lib/adsCampaignNavigation';

export function MarketingModule({ subModule }: { subModule?: string }) {
  const { layoutTheme } = useApp();
  const activeTab = subModule || 'overview';
  const [adsDetailOpen, setAdsDetailOpen] = useState(
    () =>
      (activeTab === 'google-ads' || activeTab === 'facebook-ads') &&
      !!parseAdsCampaignHashQuery().campaign,
  );

  useEffect(() => {
    const sync = () => {
      setAdsDetailOpen(
        (activeTab === 'google-ads' || activeTab === 'facebook-ads') &&
          !!parseAdsCampaignHashQuery().campaign,
      );
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [activeTab]);

  const getTitle = () => {
    switch (activeTab) {
      case 'google-ads': return { title: 'Google Ads', subtitle: '依日期區間檢視 MCC Campaign 成效（每日指標彙總）。' };
      case 'facebook-ads': return { title: 'Facebook Ads', subtitle: '依日期區間檢視 Meta Campaign 成效（多 Business · 每日指標彙總）。' };
      case 'ads-cost-trend': return { title: '廣告成本趨勢', subtitle: '以品牌檢視 Google Ads / Facebook Ads 成本（預設 30 日區間，可切換按月）。' };
      case 'ads-click-trend': return { title: '廣告點擊趨勢', subtitle: '以品牌檢視 Google Ads / Facebook Ads 曝光、點擊、轉換與 CPC/CPA（預設 30 日區間，可切換按月）。' };
      case 'ads-comparison': return { title: '廣告比較圖表', subtitle: '並排比較最多三個 Campaign 的每日成效（Google Ads / Facebook Ads）。' };
      case 'ads-change-history': return { title: '廣告變更記錄', subtitle: '依日期區間檢視 Google Ads 與 Facebook Ads 的 Campaign 變更記錄。' };
      case 'backlink': return { title: '反向連結 Backlinks', subtitle: '記錄各平台反向連結購買及費用。' };
      case 'ads-data-sync': return { title: '廣告數據同步', subtitle: '觸發並監控 Google Ads、Facebook Ads、GA4 與 Search Console 同步。日常增量由每日 cron 處理。' };
      case 'ads-tags': return { title: '廣告標籤', subtitle: '管理 Google Ads / Facebook Ads Campaign 共用標籤，並以啟用狀態控制是否可套用。' };
      case 'ads-email-alert': return { title: '電郵預警通知', subtitle: '以品牌檢視相對上一期的成效變化，並把 CPC/CPA 上升預警電郵寄給同事。' };
      default: return { title: 'Google Ads', subtitle: '依日期區間檢視 MCC Campaign 成效（每日指標彙總）。' };
    }
  };

  const { title, subtitle } = getTitle();
  if (activeTab === 'overview') return <ModuleWorkspace moduleId="marketing" />;
  const hidePageHeader =    adsDetailOpen ||
    activeTab === 'ads-comparison' ||
    activeTab === 'ads-cost-trend' ||
    activeTab === 'ads-click-trend' ||
    activeTab === 'ads-email-alert' ||
    activeTab === 'ads-data-sync' ||
    // Google Ads 在現代版面自帶 hero 頁頭，避免出現兩個標題。
    (layoutTheme === 'modern' && activeTab === 'google-ads');

  return (
    <div className="space-y-6">
      {!hidePageHeader && (
        layoutTheme === 'modern' ? (
          <PageHero kicker="行銷管理" title={title} description={subtitle} />
        ) : (
          <div>
            <h1 className="text-[32px] font-bold tracking-tight">{title}</h1>
            <p className="text-[14px] text-muted-foreground mt-1">{subtitle}</p>
          </div>
        )
      )}

      {activeTab === 'google-ads' && <GoogleAdsModule />}
      {activeTab === 'facebook-ads' && <FacebookAdsModule />}
      {activeTab === 'ads-cost-trend' && <AdsCostTrendModule />}
      {activeTab === 'ads-click-trend' && <AdsClickTrendModule />}
      {activeTab === 'ads-comparison' && <AdsComparisonModule />}
      {activeTab === 'ads-change-history' && <AdsChangeHistoryModule />}
      {activeTab === 'backlink' && <BacklinkModule />}
      {activeTab === 'ads-data-sync' && <AdsDataSyncModule />}
      {activeTab === 'ads-tags' && <AdsTagsSettingsModule />}
      {activeTab === 'ads-email-alert' && <AdsEmailAlertModule />}
    </div>
  );
}
