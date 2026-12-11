import { KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { shopifyOAuthButtonVisible } from '@/lib/altActionState.ts';
import type {
  AltGrokbotStatusResponse,
  AltKeywordOption,
  AltPageContext,
  AltRunRow,
  AltSettingsRow,
  AltSiteTargetRow,
  AltUsageSummary,
  AltVerifyResult,
} from '@/lib/altTypes.ts';
import { formatAltQuota } from '@/lib/altQuota.ts';
import { AltDiagnosticsPanel } from './AltDiagnosticsPanel';
import { PageSummaryCard, type AltCoverageInfo } from './PageSummaryCard';

export interface AltAdvancedSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  grokbotStatus: AltGrokbotStatusResponse | null;
  onCopyOAuthLink: (provider: 'framer' | 'shopify') => void;
  usage: AltUsageSummary | null;
  settings: AltSettingsRow | null;
  siteId: string;
  siteDomain: string;
  pageUrl: string;
  siteTarget: AltSiteTargetRow | null;
  schemaReady: boolean;
  canManage: boolean;
  onSiteTargetSaved: (target: AltSiteTargetRow) => void;
  onOpenHistory: () => void;
  page: AltPageContext | null;
  run: AltRunRow | null;
  keywords: AltKeywordOption[];
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  onReanalyze: () => void;
  reanalyzing: boolean;
  onVerify: () => void;
  verifying: boolean;
  verifyResult: AltVerifyResult | null;
  coverage?: AltCoverageInfo | null;
}

function ConnectionRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={
        ok
          ? 'inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2 py-0.5 text-[11px] text-teal-700'
          : 'inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800'
      }
    >
      {label}
    </span>
  );
}

/**
 * 「進階設定」：把連線狀態、站點診斷、歷史紀錄、額度等技術資訊集中在這裡，
 * 日常營運不需要看到它們，主畫面只留三步流程。
 */
export function AltAdvancedSettingsDialog({
  open,
  onOpenChange,
  grokbotStatus,
  onCopyOAuthLink,
  usage,
  settings,
  siteId,
  siteDomain,
  pageUrl,
  siteTarget,
  schemaReady,
  canManage,
  onSiteTargetSaved,
  onOpenHistory,
  page,
  run,
  keywords,
  keyword,
  onKeywordChange,
  onReanalyze,
  reanalyzing,
  onVerify,
  verifying,
  verifyResult,
  coverage,
}: AltAdvancedSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] w-[min(920px,94vw)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>進階設定</DialogTitle>
          <DialogDescription className="text-[12px]">
            這裡放的是連線、站點與歷史紀錄等技術資料。日常審核圖片不需要改動它們。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <section>
            <h3 className="text-[13px] font-semibold text-[#0d1a2d]">連線狀態</h3>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <ConnectionRow
                ok={Boolean(grokbotStatus?.worker_online)}
                label={`本機 Chrome 連線：${grokbotStatus?.worker_online ? '在線' : '離線'}`}
              />
              <ConnectionRow
                ok={Boolean(grokbotStatus?.framer_connected)}
                label={`Framer：${grokbotStatus?.framer_connected ? '已登入' : '未登入'}`}
              />
              <ConnectionRow
                ok={Boolean(grokbotStatus?.shopify_site_connected)}
                label={`Shopify：${grokbotStatus?.shopify_site_connected ? '已登入' : '未登入'}`}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {grokbotStatus && !grokbotStatus.framer_connected ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 bg-white px-2 text-[11px]"
                  onClick={() => onCopyOAuthLink('framer')}
                >
                  <KeyRound size={11} />
                  重新登入 Framer
                </Button>
              ) : null}
              {grokbotStatus && shopifyOAuthButtonVisible(grokbotStatus) && !grokbotStatus.shopify_site_connected ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1 bg-white px-2 text-[11px]"
                  onClick={() => onCopyOAuthLink('shopify')}
                >
                  <KeyRound size={11} />
                  重新登入 Shopify
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 bg-white px-2 text-[11px]"
                onClick={onOpenHistory}
              >
                開啟歷史紀錄
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              今日已分析 {usage ? (usage.analyses ?? usage.today) : '—'}
              {usage ? ` · 額度 ${formatAltQuota(usage.today, usage.limit)}` : ''}
              {settings ? ` · 系統版本 ${settings.model}` : ''}
            </p>
          </section>

          <section>
            <h3 className="text-[13px] font-semibold text-[#0d1a2d]">站點與自動更新</h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              站點資料用於自動寫入與診斷；未設定也可以手動貼上。
            </p>
            <div className="mt-2">
              <AltDiagnosticsPanel
                siteId={siteId}
                siteDomain={siteDomain}
                pageUrl={pageUrl}
                siteTarget={siteTarget}
                schemaReady={schemaReady}
                canManage={canManage}
                onSiteTargetSaved={onSiteTargetSaved}
              />
            </div>
          </section>

          {page && run ? (
            <section>
              <h3 className="text-[13px] font-semibold text-[#0d1a2d]">目前頁面與關鍵字</h3>
              <div className="mt-2">
                <PageSummaryCard
                  page={page}
                  run={run}
                  keywords={keywords}
                  keyword={keyword}
                  onKeywordChange={onKeywordChange}
                  onReanalyze={onReanalyze}
                  reanalyzing={reanalyzing}
                  onVerify={onVerify}
                  verifying={verifying}
                  verifyResult={verifyResult}
                  coverage={coverage}
                  grokbotLoggedIn={
                    grokbotStatus ? Boolean(grokbotStatus.worker_online || grokbotStatus.cloud_configured) : null
                  }
                />
              </div>
            </section>
          ) : null}

          {verifying ? (
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <Loader2 size={12} className="animate-spin" />
              正在核對網站上的說明…
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
