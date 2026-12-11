import type { ReactNode } from 'react';
import { Activity, History, KeyRound, ScanSearch } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { Button } from '@/components/ui/button';
import { ModelUsagePill } from '@/components/tools-center/ModelUsagePill';
import type { AltModelUsagePoint } from '@/lib/altModels.ts';
import { shopifyOAuthButtonVisible } from '@/lib/altActionState.ts';
import type { AltGrokbotStatusResponse, AltSettingsRow, AltUsageSummary } from '@/lib/altTypes.ts';
import { formatAltQuota } from '@/lib/altQuota.ts';
import type { WebsiteProfileFull } from '@/types/app';
import { PageAnalyzeForm } from './PageAnalyzeForm';

export interface AltPilotHeaderProps {
  sites: WebsiteProfileFull[];
  sitesLoading: boolean;
  siteId: string;
  onSiteIdChange: (siteId: string) => void;
  url: string;
  onUrlChange: (url: string) => void;
  onAnalyze: () => void;
  analyzing: boolean;
  usage: AltUsageSummary | null;
  settings: AltSettingsRow | null;
  /** 這次（或最近一次）生成實際呼叫過的模型，依時間排序。 */
  modelUsage?: AltModelUsagePoint[];
  onHistory: () => void;
  disabled?: boolean;
  /** 頁首右側最末的視圖切換，位置對齊熱點雷達的「立即抓取」 */
  viewSwitch?: ReactNode;
  grokbotStatus?: AltGrokbotStatusResponse | null;
  onCopyOAuthLink?: (provider: 'framer' | 'shopify') => void;
}

export function AltPilotHeader({
  sites,
  sitesLoading,
  siteId,
  onSiteIdChange,
  url,
  onUrlChange,
  onAnalyze,
  analyzing,
  usage,
  settings,
  modelUsage = [],
  onHistory,
  disabled = false,
  viewSwitch,
  grokbotStatus = null,
  onCopyOAuthLink,
}: AltPilotHeaderProps) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  return (
    <div className={isModern ? 'mb-5 space-y-3' : 'sticky top-[48px] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 space-y-3 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 backdrop-blur-sm'}>
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="ALT 助手"
          description="用整頁文案與圖片畫面生成 ALT；批准後由 GrokBot 以最輕量方式填入平台。"
        />
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {isModern ? null : (
          <>
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[#0D9488]/10 text-[#0D9488]">
              <ScanSearch size={16} />
            </span>
            <h1 className="text-[32px] font-bold leading-none tracking-tight">ALT 助手</h1>
          </div>
          <p className="mt-1 text-[14px] text-muted-foreground">
            用整頁文案與圖片畫面生成 ALT；批准後由 GrokBot 以最輕量方式填入平台。
          </p>
          </>
          )}
          {grokbotStatus ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                className={
                  grokbotStatus.framer_connected
                    ? 'inline-flex items-center rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-700'
                    : 'inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800'
                }
              >
                Framer OAuth {grokbotStatus.framer_connected ? '已連線' : '未授權'}
              </span>
              <span
                className={
                  grokbotStatus.shopify_site_connected
                    ? 'inline-flex items-center rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-700'
                    : 'inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800'
                }
              >
                {grokbotStatus.shopify_site_connected
                  ? 'Shopify 已連線'
                  : shopifyOAuthButtonVisible(grokbotStatus)
                    ? 'Shopify 未授權'
                    : 'Shopify 未綁定 API 憑證 · 可走本機 Chrome Bridge'}
              </span>
              <span
                className={
                  grokbotStatus.worker_online
                    ? 'inline-flex items-center rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-700'
                    : 'inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600'
                }
                title={grokbotStatus.profile_name ? `Chrome「${grokbotStatus.profile_name}」` : undefined}
              >
                本機 Chrome Bridge {grokbotStatus.worker_online ? '在線' : '離線'}
              </span>
              {onCopyOAuthLink && !grokbotStatus.framer_connected ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 gap-1 bg-white px-2 text-[10px]"
                  onClick={() => onCopyOAuthLink('framer')}
                >
                  <KeyRound size={11} />
                  複製 Framer OAuth
                </Button>
              ) : null}
              {onCopyOAuthLink && shopifyOAuthButtonVisible(grokbotStatus) && !grokbotStatus.shopify_site_connected ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 gap-1 bg-white px-2 text-[10px]"
                  onClick={() => onCopyOAuthLink('shopify')}
                >
                  <KeyRound size={11} />
                  複製 Shopify OAuth
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-medium text-teal-700"
            title={usage ? `AI 生成 ${formatAltQuota(usage.today, usage.limit)}` : undefined}
          >
            <Activity size={12} />
            今日已分析 {usage ? (usage.analyses ?? usage.today) : '—'}
          </span>
          {settings ? (
            <span className="hidden sm:inline-flex">
              <ModelUsagePill
                enabled={settings.enabled}
                modelUsage={modelUsage}
                models={{
                  ...(settings.model.toLowerCase().startsWith('grok') ? { grok: settings.model } : {}),
                }}
              />
            </span>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onHistory}
            className="h-8 gap-1.5 bg-white"
          >
            <History size={14} />
            歷史紀錄
          </Button>
          {viewSwitch}
        </div>
      </div>

      <div className={isModern ? 'm-toolbar' : undefined}>
      <PageAnalyzeForm
        sites={sites}
        sitesLoading={sitesLoading}
        siteId={siteId}
        onSiteIdChange={onSiteIdChange}
        url={url}
        onUrlChange={onUrlChange}
        onAnalyze={onAnalyze}
        analyzing={analyzing}
        disabled={disabled}
      />
      </div>
    </div>
  );
}
