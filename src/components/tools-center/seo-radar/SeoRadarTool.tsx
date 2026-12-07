/**
 * SEO 雷達 · 頁面（PRD §8）
 *
 * 資料來源：最近一次定稿同步的完整 28 日。區分優先優化、表現下滑與表現穩定的搜尋詞。
 * 抓取結果落在 seo_keyword_ideas（候選池），人工勾選後才寫入 seo_keywords。
 *
 * 安全規則：
 *   - 不勾「加入自動生成佇列」時，pipeline_status 保持 NULL（＝未啟用）
 *   - 勾了也只影響本次採納、且目前是 NULL / backlog 的詞
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  DatabaseZap,
  Loader2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/contentPermissions';
import { cn } from '@/lib/utils';
import { MARKET_OPTIONS, detectMarket } from '@/lib/seoRadarMarket';
import { buildSeoRadarHash, parseSeoRadarRoute, type SeoRadarTab } from '@/lib/seoRadarRoute';
import { shouldShowAfterReview, type RadarKeywordEvidence } from '@/lib/seoRadarScope';
import { useRadarSites, useSeoRadar } from '@/hooks/useSeoRadar';
import { useSeoKeywordLibrary } from '@/hooks/useSeoKeywordLibrary';
import type { RadarMarketCode, SeoRadarIdeaRow, SeoRadarRunRow } from '@/types/seoRadar';
import { AdoptDialog } from './AdoptDialog';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { DeleteDialog } from './DeleteDialog';
import { KeywordLibraryPanel } from './KeywordLibraryPanel';
import { SeoRadarPages } from './SeoRadarPages';
import { SeoRadarTabs } from './SeoRadarTabs';
import { SeoRadarTable } from './SeoRadarTable';

const SITE_STORAGE_KEY = 'mps.seo-radar.site';

type FilterKey = 'hold' | 'recover' | 'page1' | 'all' | 'adopted';

const WARNING_LABEL: Record<string, string> = {
  gsc_not_linked: '此站點尚未連接 Google 搜尋數據，本次無法取得搜尋詞。',
  no_resource: '此站點尚未綁定 Google Search Console 資源。',
  choose_resource: '此站點有多個 Search Console 資源，請先選擇主資源。',
  no_final_sync: '還沒有這個資源的最終同步資料，暫時不能比較前後兩期。',
  missing_period: '已同步的日期沒有蓋過完整的 28 日，暫時不能比較前後兩期。',
  provisional: '最近的同步含有尚未定稿的資料，暫時不能比較前後兩期。',
  partial_write: '同步只寫入了部分明細，暫時不能比較前後兩期。',
  truncated: '搜尋詞明細超過讀取上限，暫時不能比較前後兩期。',
  gsc_no_recent_data: '這個比較窗口沒有搜尋詞明細。',
  gsc_no_terms: '窗口內有搜尋數據，但沒有達到檢視條件的搜尋詞。',
  suggest_unavailable: '部分延伸詞未能取得，不影響頁面成效數字。',
  ideas_empty: '本期沒有達到檢視條件的頁面。',
  site_impression_drop: '此站點曝光明顯下降，本次不將個別搜尋詞標為「表現下滑」。',
  site_trend_unverified: '缺少整站逐日證據，站點趨勢待核對。',
  landing_page_unavailable: '部分落地頁查詢失敗。失敗與查無頁面都不會排入自動寫稿。',
};

const FILTER_LABEL: Record<FilterKey, string> = {
  hold: '優先優化',
  recover: '表現下滑',
  page1: '表現穩定',
  all: '全部',
  adopted: '已採納',
};

function readStoredSite(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(SITE_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSite(siteId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SITE_STORAGE_KEY, siteId);
  } catch {
    // 私密模式忽略
  }
}

function formatRelative(iso: string | null): string {
  if (!iso) return '從未抓取';
  const startedAt = new Date(iso).getTime();
  if (!Number.isFinite(startedAt)) return '—';
  const diff = Date.now() - startedAt;
  if (diff < 60_000) return '剛剛';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小時前`;
  return `${Math.floor(hours / 24)} 天前`;
}

function isStaleRunning(run: SeoRadarRunRow | null): boolean {
  if (!run || run.status !== 'running') return false;
  const startedAt = new Date(run.started_at).getTime();
  if (!Number.isFinite(startedAt)) return true;
  return Date.now() - startedAt > 10 * 60_000;
}

function matchesFilter(idea: SeoRadarIdeaRow, filter: FilterKey): boolean {
  switch (filter) {
    case 'hold':
      return idea.action === 'hold';
    case 'recover':
      return idea.action === 'recover';
    case 'page1':
      return idea.action === 'page1';
    case 'adopted':
      return idea.status === 'adopted';
    case 'all':
    default:
      return true;
  }
}

function MetricItem({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: number;
  tone?: 'default' | 'teal' | 'emerald' | 'amber';
}) {
  return (
    <div
      className={cn(
        'flex min-w-[92px] flex-col rounded-md border px-3 py-2',
        tone === 'teal' && 'border-teal-200 bg-teal-50/60',
        tone === 'emerald' && 'border-emerald-200 bg-emerald-50/60',
        tone === 'amber' && 'border-amber-200 bg-amber-50/60',
        tone === 'default' && 'border-[rgba(13,26,45,0.08)] bg-white',
      )}
    >
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="text-[16px] font-semibold tabular-nums">{value.toLocaleString('en-US')}</span>
    </div>
  );
}

export function SeoRadarTool() {
  const { systemUser } = useAuth();
  const canWrite = can({ role: systemUser?.role ?? null }, 'write');
  // 每日自動抓取影響全域排程，只有管理層能切換（與後端 manage_settings 一致）
  const canManageDaily = can({ role: systemUser?.role ?? null }, 'manage_settings');

  const { sites, loading: sitesLoading, error: sitesError, refresh: refreshSites } = useRadarSites();
  const [route, setRoute] = useState(() =>
    parseSeoRadarRoute(typeof window === 'undefined' ? '' : window.location.hash),
  );
  const [siteId, setSiteId] = useState<string | null>(() => route.site ?? readStoredSite());
  const [marketOverride, setMarketOverride] = useState<'auto' | RadarMarketCode>('auto');
  const [filter, setFilter] = useState<FilterKey>('hold');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [scanAllOpen, setScanAllOpen] = useState(false);
  const scanAllMountedRef = useRef(true);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [scanNotes, setScanNotes] = useState<string[]>([]);

  const radar = useSeoRadar(siteId);
  const {
    ideas,
    lastRun,
    loading: ideasLoading,
    error: ideasError,
    missingSchema,
    scanning,
    working,
    warnings,
    currentScan,
    latestAttempt,
    pages,
    reviews,
    resources,
    pagesUnavailable,
    refresh,
    scan,
    scanAll,
    adopt,
    remove,
    probePages,
    reviewPage,
    setResource,
    dailyStatus,
    dailyBusy,
    scanningAll,
    setDaily,
  } = radar;

  // 關鍵字庫只在切到該分頁時才查（避免雷達頁每次載入都多一支查詢）
  const library = useSeoKeywordLibrary(route.tab === 'library' ? siteId : null);

  // 站點清單載入後修正選擇（保留上次選的，失效就退回第一個）
  useEffect(() => {
    if (sites.length === 0) return;
    if (siteId && sites.some((site) => site.id === siteId)) return;
    const stored = readStoredSite();
    const next = stored && sites.some((site) => site.id === stored) ? stored : sites[0].id;
    setSiteId(next);
  }, [sites, siteId]);

  useEffect(() => {
    if (siteId) writeStoredSite(siteId);
  }, [siteId]);

  useEffect(() => {
    setSelected(new Set());
    setFilter('hold');
    setScanNotes([]);
  }, [siteId]);

  // 全站抓取的完成提示只在這個工具還掛著時出現；離開頁面不把人拉回來
  useEffect(() => {
    scanAllMountedRef.current = true;
    return () => {
      scanAllMountedRef.current = false;
    };
  }, []);

  // 網址是分頁的單一真相：上一頁／分享連結都靠 hashchange 同步
  useEffect(() => {
    const onHashChange = () => setRoute(parseSeoRadarRoute(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // 分享連結帶 ?site= 時以網址為準（不覆寫 localStorage，交給既有 effect）
  useEffect(() => {
    if (!route.site) return;
    setSiteId((current) => (current === route.site ? current : route.site));
  }, [route.site]);

  const selectedSite = useMemo(
    () => sites.find((site) => site.id === siteId) ?? null,
    [sites, siteId],
  );

  const autoMarket = useMemo(
    () => detectMarket(selectedSite?.domainUrl ?? null),
    [selectedSite?.domainUrl],
  );

  const counts = useMemo(() => {
    const result = { hold: 0, recover: 0, page1: 0, all: ideas.length, adopted: 0 };
    for (const idea of ideas) {
      if (idea.action === 'hold') result.hold += 1;
      if (idea.action === 'recover') result.recover += 1;
      if (idea.action === 'page1') result.page1 += 1;
      if (idea.status === 'adopted') result.adopted += 1;
    }
    return result;
  }, [ideas]);

  const filtered = useMemo(
    () => ideas.filter((idea) => matchesFilter(idea, filter)),
    [ideas, filter],
  );

  const visiblePageCount = useMemo(() => {
    const byKey = new Map(reviews.map((review) => [review.pageKey, review]));
    return pages.filter((page) =>
      shouldShowAfterReview(
        {
          fingerprint: page.fingerprint,
          evidence: page.evidence
            ? { keywords: page.evidence.keywords as RadarKeywordEvidence[] }
            : null,
        },
        byKey.get(page.pageKey) ?? null,
      ),
    ).length;
  }, [pages, reviews]);

  const selectedIdeas = useMemo(
    () => ideas.filter((idea) => selected.has(idea.id)),
    [ideas, selected],
  );

  const toggleIdea = useCallback((id: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleMany = useCallback((ids: string[], next: boolean) => {
    setSelected((previous) => {
      const updated = new Set(previous);
      for (const id of ids) {
        if (next) updated.add(id);
        else updated.delete(id);
      }
      return updated;
    });
  }, []);

  const handleScan = useCallback(async () => {
    const result = await scan(marketOverride === 'auto' ? null : marketOverride);
    if (!result) return;

    const notes = (result.warnings ?? [])
      .map((code) => WARNING_LABEL[code] ?? code)
      .filter(Boolean);
    setScanNotes(notes);

    const total = (result.inserted ?? 0) + (result.updated ?? 0);
    if (total === 0) {
      toast.message(notes[0] ?? '本次未產生可處理的搜尋詞');
    } else {
      toast.success(`已更新 ${total} 個搜尋詞`);
    }
  }, [scan, marketOverride]);

  const handleAdoptConfirm = useCallback(async () => {
    const ids = selectedIdeas.map((idea) => idea.id);
    const result = await adopt(ids, false);
    setAdoptOpen(false);
    if (!result) return;
    setSelected(new Set());
    toast.success(`已採納 ${result.adopted} 個詞`);
  }, [adopt, selectedIdeas]);

  const handleDeleteConfirm = useCallback(async () => {
    const ids = selectedIdeas.map((idea) => idea.id);
    const result = await remove(ids);
    setDeleteOpen(false);
    if (!result) return;
    setSelected(new Set());
    toast.success(`已刪除 ${result.deleted} 個候選詞`);
  }, [remove, selectedIdeas]);

  const handleScanAll = useCallback(async () => {
    const result = await scanAll();
    if (!scanAllMountedRef.current) return;
    setScanAllOpen(false);
    if (!result) return;
    toast.success(
      result.sites_remaining > 0
        ? `已更新 ${result.sites_scanned} 個站點，還有 ${result.sites_remaining} 個會由每日自動抓取補上`
        : `已更新 ${result.sites_scanned} 個站點`,
    );
  }, [scanAll]);

  const handleDailyToggle = useCallback(async () => {
    const next = !(dailyStatus?.enabled ?? false);
    const result = await setDaily(next);
    setDailyOpen(false);
    if (!result) return;
    toast.success(
      result.enabled
        ? '已開啟每日自動抓取，每天香港時間 08:00 會自動更新'
        : '已暫停每日自動抓取，仍可隨時手動更新',
    );
  }, [dailyStatus?.enabled, setDaily]);

  /** 切換分頁：網址與狀態一起更新（hash 是唯一真相） */
  const switchTab = useCallback(
    (tab: SeoRadarTab) => {
      const hash = buildSeoRadarHash(tab, siteId);
      if (typeof window !== 'undefined' && window.location.hash !== hash) {
        window.location.hash = hash;
      }
      setRoute({ tab, site: siteId ?? null });
    },
    [siteId],
  );

  /** 換站點：同時把 site 寫進網址，方便分享與重整 */
  const changeSite = useCallback(
    (nextSiteId: string) => {
      setSiteId(nextSiteId);
      setRoute((current) => ({ ...current, site: nextSiteId }));
      const hash = buildSeoRadarHash(route.tab, nextSiteId);
      if (typeof window !== 'undefined' && window.location.hash !== hash) {
        window.location.hash = hash;
      }
    },
    [route.tab],
  );

  // 關鍵字庫面板（兩個 return 共用：radar 表缺失時仍要能看關鍵字庫）
  const libraryPanel = (
    <KeywordLibraryPanel
      siteId={siteId}
      siteName={selectedSite?.websiteName ?? null}
      sites={sites}
      onChangeSite={changeSite}
      keywords={library.keywords}
      loading={library.loading}
      error={library.error}
      missingSchema={library.missingSchema}
      canWrite={canWrite}
      onRefresh={library.refresh}
      onImport={library.importRows}
      onRemove={library.removeKeywords}
    />
  );

  // ------------------------------------------------------------
  // 阻擋態：資料表未建立（只擋候選詞；關鍵字庫用另一張表，照常可用）
  // ------------------------------------------------------------
  if (missingSchema) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">SEO 雷達</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            每週從搜尋數據找出值得回頭看的現有頁面。同一個網址只列一次，並附上前後兩期的排名、曝光與點擊，方便決定本週先改哪一頁。
          </p>
        </div>
        <SeoRadarTabs
          active={route.tab}
          onChange={switchTab}
          candidateCount={ideas.length}
          pageCount={pagesUnavailable ? null : visiblePageCount}
          libraryCount={
            route.tab === 'library' && !library.loading && !library.error
              ? library.keywords.length
              : null
          }
        />
        {route.tab === 'library' ? (
          libraryPanel
        ) : (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-6">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-amber-900">
              <DatabaseZap size={18} />
              功能尚未啟用
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-amber-900/90">
              SEO 雷達的資料表還沒建立（Postgres 42P01）。請先推送本次 migration，再重新載入；
              在那之前這個入口不會影響工具中心的其他功能。
            </p>
            <ol className="mt-3 space-y-1 text-[12px] text-amber-900/80">
              <li>1. 在專案根目錄執行 `npm run db:push`（兩支 seo_radar migration）。</li>
              <li>2. 部署 `seo-radar` Edge Function。</li>
              <li>3. 回到本頁按「重新檢查」。</li>
            </ol>
            <Button size="sm" variant="outline" className="mt-4" onClick={() => void refresh()}>
              <RefreshCw size={13} />
              重新檢查
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* 頁首 */}
      <div className="sticky top-[48px] z-30 -mx-6 space-y-3 border-b border-[rgba(13,26,45,0.06)] bg-[#f5f8fc]/95 px-6 pb-3 pt-1 backdrop-blur-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-bold tracking-tight">SEO 雷達</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            每週從搜尋數據找出值得回頭看的現有頁面。同一個網址只列一次，並附上前後兩期的排名、曝光與點擊，方便決定本週先改哪一頁。
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            {/* 一次性動作：白底按鈕、不帶播放／暫停圖示 */}
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 px-3 text-[12px] font-medium"
              onClick={() => setScanAllOpen(true)}
              disabled={!canWrite || scanningAll}
              title={canWrite ? '立即為所有站點更新搜尋詞（一次性）' : '需要管理層／文案／市場推廣等角色'}
            >
              {scanningAll && <Loader2 size={13} className="animate-spin" />}
              全站抓取
            </Button>

            {/* 開關：已開啟＝綠底＋暫停圖示；已暫停＝白底＋播放圖示 */}
            <Button
              size="sm"
              variant={dailyStatus?.enabled ? 'default' : 'outline'}
              className={cn(
                'h-8 gap-1.5 px-3 text-[12px] font-medium',
                dailyStatus?.enabled && 'bg-teal-600 text-white hover:bg-teal-700',
              )}
              onClick={() => setDailyOpen(true)}
              disabled={!canManageDaily || dailyBusy}
              title={
                canManageDaily
                  ? dailyStatus?.enabled
                    ? '每日自動抓取：已開啟（點擊暫停）'
                    : '每日自動抓取：已暫停（點擊開啟）'
                  : '只有管理層可以切換每日自動抓取'
              }
            >
              {dailyBusy ? (
                <Loader2 size={13} className="animate-spin" />
              ) : dailyStatus?.enabled ? (
                <Pause size={13} />
              ) : (
                <Play size={13} />
              )}
              每日自動抓取
            </Button>
          </div>

          <div className="text-right text-[12px] text-muted-foreground">
            <div className="inline-flex items-center gap-1.5">
              <Radar size={13} className="text-teal-600" />
              {isStaleRunning(lastRun)
                ? '上次抓取未完成'
                : `上次抓取 ${formatRelative(lastRun?.started_at ?? null)}`}
            </div>
            {lastRun?.status === 'error' && (
              <div className="mt-1 max-w-[280px] text-rose-600">
                {lastRun.error_message ?? '抓取失敗'}
              </div>
            )}
          </div>
        </div>
      </div>

      <SeoRadarTabs
        active={route.tab}
        onChange={switchTab}
        candidateCount={ideas.length}
        pageCount={pagesUnavailable ? null : visiblePageCount}
        libraryCount={
          route.tab === 'library' && !library.loading && !library.error
            ? library.keywords.length
            : null
        }
      />
      </div>

      {route.tab === 'library' ? (
        libraryPanel
      ) : route.tab === 'pages' ? (
        <SeoRadarPages
          siteId={siteId}
          sites={sites}
          sitesLoading={sitesLoading}
          onChangeSite={changeSite}
          explicitResource={selectedSite?.gscSiteUrl ?? null}
          resources={resources}
          marketLabel={
            marketOverride === 'auto'
              ? autoMarket.label
              : (MARKET_OPTIONS.find((market) => market.code === marketOverride)?.label ?? autoMarket.label)
          }
          currentScan={currentScan}
          latestAttempt={latestAttempt}
          pages={pages}
          reviews={reviews}
          canWrite={canWrite}
          busy={working}
          scanning={scanning}
          pagesUnavailable={pagesUnavailable}
          notes={scanNotes}
          error={ideasError}
          onScan={() => void handleScan()}
          onProbe={() => void probePages()}
          onReview={(pageKey) => void reviewPage(pageKey)}
          onSetResource={(siteUrl) => {
            void setResource(siteUrl).then((ok) => {
              if (ok) void refreshSites();
            });
          }}
        />
      ) : (
        <div
          role="tabpanel"
          id="seo-radar-panel-candidates"
          aria-label="候選詞"
          className="space-y-5"
        >
      {/* 控制列 */}
      <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto]">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-muted-foreground">站點</label>
            <Select
              value={siteId ?? ''}
              onValueChange={(value) => changeSite(value)}
              disabled={sitesLoading || sites.length === 0}
            >
              <SelectTrigger className="h-9">
                <SelectValue placeholder={sitesLoading ? '載入站點…' : '選擇站點'} />
              </SelectTrigger>
              <SelectContent>
                {sites.map((site) => (
                  <SelectItem key={site.id} value={site.id}>
                    <span className="flex items-center gap-2">
                      <span
                        className={cn(
                          'inline-block h-1.5 w-1.5 rounded-full',
                          site.gscConnected ? 'bg-emerald-500' : 'bg-slate-300',
                        )}
                      />
                      {site.websiteName}
                      <span className="text-[11px] text-muted-foreground">
                        {site.gscConnected ? '已連接搜尋數據' : '未連接搜尋數據'}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-muted-foreground">
              搜尋建議地區（不影響 Search Console，數據為全地區）
            </label>
            <Select
              value={marketOverride}
              onValueChange={(value) =>
                setMarketOverride(value === 'auto' ? 'auto' : (value as RadarMarketCode))
              }
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">自動（{autoMarket.label}）</SelectItem>
                {MARKET_OPTIONS.map((market) => (
                  <SelectItem key={market.code} value={market.code}>
                    {market.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end gap-2">
            <Button
              onClick={() => void handleScan()}
              disabled={!canWrite || !siteId || scanning}
              title={canWrite ? undefined : '需要管理層／文案／市場推廣等角色'}
              className="h-9 bg-teal-600 text-white hover:bg-teal-700"
            >
              {scanning ? <Loader2 size={14} className="animate-spin" /> : <Radar size={14} />}
              {scanning ? '更新中…' : '更新搜尋詞'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => void refresh()}
              disabled={ideasLoading}
              title="重新載入候選詞"
            >
              <RefreshCw size={13} className={ideasLoading ? 'animate-spin' : undefined} />
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span>預設顯示「優先優化」。曝光是最近一次完整同步裡 28 日的實際次數，不是預估增量。</span>
          <span>「表現下滑」建議先檢視現有頁面；「表現穩定」暫不建議新增內容。</span>
          {selectedSite && !selectedSite.gscConnected && (
            <span className="text-amber-700">此站點尚未連接 Google 搜尋數據。</span>
          )}
        </div>
      </div>

      {/* 指標列 */}
      <div className="flex flex-wrap gap-2">
        <MetricItem label="優先優化" value={counts.hold} tone="teal" />
        <MetricItem label="表現下滑" value={counts.recover} tone="amber" />
        <MetricItem label="表現穩定" value={counts.page1} />
        <MetricItem label="已採納" value={counts.adopted} tone="emerald" />
      </div>

      {/* 警告 / 錯誤 */}
      {scanNotes.length > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-800">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div className="space-y-0.5">
            {scanNotes.map((note) => (
              <div key={note}>{note}</div>
            ))}
          </div>
        </div>
      )}

      {warnings.length > 0 && scanNotes.length === 0 && (
        <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[12px] text-muted-foreground">
          上次抓取備註：{warnings.map((code) => WARNING_LABEL[code] ?? code).join(' ')}
        </div>
      )}

      {ideasError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          {ideasError}
        </div>
      )}

      {sitesError && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          站點清單載入失敗：{sitesError}
          <button type="button" className="ml-2 underline" onClick={() => void refreshSites()}>
            重試
          </button>
        </div>
      )}

      {/* 篩選 + 批次動作 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(FILTER_LABEL) as FilterKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[12px] transition-colors',
                filter === key
                  ? 'border-teal-600 bg-teal-600 text-white'
                  : 'border-border bg-white text-muted-foreground hover:text-foreground',
              )}
            >
              {FILTER_LABEL[key]}
              <span className="ml-1 tabular-nums opacity-70">{counts[key]}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {selectedIdeas.length > 0 && (
            <span className="text-[12px] text-muted-foreground">已選 {selectedIdeas.length} 個</span>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            onClick={() => switchTab('library')}
            disabled={!siteId}
            title="會前往「網站內容自動化 → 關鍵字庫」，查看已採納的詞"
          >
            關鍵字庫
          </Button>
          <Button
            size="sm"
            className="h-8 bg-teal-600 text-white hover:bg-teal-700"
            onClick={() => setAdoptOpen(true)}
            disabled={!canWrite || selectedIdeas.length === 0}
            title="把勾選的詞加入關鍵字庫（不會自動生成文章）"
          >
            採納到關鍵字庫（{selectedIdeas.length}）
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
            onClick={() => setDeleteOpen(true)}
            disabled={!canWrite || selectedIdeas.length === 0}
            title="刪除已勾選的候選詞"
          >
            <Trash2 size={13} />
            刪除
          </Button>
        </div>
      </div>

      {/* 結果表 */}
      {ideasLoading && ideas.length === 0 ? (
        <div className="space-y-2">
          <div className="h-24 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          <div className="h-52 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        </div>
      ) : (
        <SeoRadarTable
          ideas={filtered}
          selected={selected}
          onToggle={toggleIdea}
          onToggleMany={toggleMany}
          canWrite={canWrite}
          currentRunId={currentScan?.runId ?? null}
          emptyMessage={
            ideas.length === 0
              ? '尚無搜尋詞。請選擇站點後按「更新搜尋詞」。'
              : '此分類暫無搜尋詞，請切換其他分類查看。'
          }
        />
      )}
        </div>
      )}

      <AdoptDialog
        open={adoptOpen}
        count={selectedIdeas.length}
        busy={working}
        onClose={() => setAdoptOpen(false)}
        onConfirm={() => void handleAdoptConfirm()}
      />

      <DeleteDialog
        open={deleteOpen}
        count={selectedIdeas.length}
        busy={working}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => void handleDeleteConfirm()}
      />

      <ConfirmActionDialog
        open={scanAllOpen}
        title="現在更新所有站點？"
        description="系統會用各站點最近一次定稿同步的完整 28 日，更新可處理的搜尋詞與待檢視頁面。"
        confirmLabel="開始更新"
        busy={scanningAll}
        dismissWhileBusy
        onClose={() => setScanAllOpen(false)}
        onConfirm={() => void handleScanAll()}
      >
        <p>站點較多時，會先做最久沒更新的；其餘會由每日自動抓取補上。</p>
        <p>開始後可以關掉這個視窗，抓取會繼續。你留在這個頁面的話，完成後清單會自己更新。</p>
      </ConfirmActionDialog>

      <ConfirmActionDialog
        open={dailyOpen}
        title={dailyStatus?.enabled ? '暫停每日自動抓取？' : '開啟每日自動抓取？'}
        description={
          dailyStatus?.enabled
            ? '暫停後，系統不會再每天自動更新；你隨時可以按「全站抓取」手動更新。'
            : '開啟後，系統每天香港時間 08:00 會自動幫所有站點更新一次。'
        }
        confirmLabel={dailyStatus?.enabled ? '暫停' : '開啟'}
        tone={dailyStatus?.enabled ? 'danger' : 'default'}
        busy={dailyBusy}
        onClose={() => setDailyOpen(false)}
        onConfirm={() => void handleDailyToggle()}
      >
        <p>已經抓到的詞都會保留，不會因為這個開關而消失。</p>
        <p>你採納或刪除過的詞，也不會被自動更新改動。</p>
      </ConfirmActionDialog>
    </div>
  );
}
