/**
 * SEO 雷達 · 待檢視頁面
 *
 * 同一網址一列。預設藏起已檢視、且證據沒有進一步變差的頁。
 */

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { buildSameOriginHref } from '@/lib/appNavigation';
import { buildGscReportHash } from '@/lib/gscNavigation';
import {
  RADAR_UNOBSERVED_LABEL,
  chooseRadarResource,
  formatRadarCount,
  formatRadarCtr,
  formatRadarPeriod,
  formatRadarPosition,
  shouldShowAfterReview,
  type RadarKeywordEvidence,
  type RadarPeriodWindow,
} from '@/lib/seoRadarScope';
import { buildWebsiteDetailHash } from '@/lib/websiteNavigation';
import { cn } from '@/lib/utils';
import type { SeoRadarPage, SeoRadarReview, SeoRadarScan, SeoRadarSite } from '@/types/seoRadar';

export interface SeoRadarPagesProps {
  siteId: string | null;
  sites: SeoRadarSite[];
  sitesLoading: boolean;
  onChangeSite: (siteId: string) => void;
  explicitResource: string | null;
  resources: string[];
  marketLabel: string;
  currentScan: SeoRadarScan | null;
  latestAttempt: SeoRadarScan | null;
  pages: SeoRadarPage[];
  reviews: SeoRadarReview[];
  canWrite: boolean;
  busy: boolean;
  scanning: boolean;
  pagesUnavailable: boolean;
  notes: string[];
  error: string | null;
  onScan: () => void;
  onProbe: () => void;
  onReview: (pageKey: string) => void;
  onSetResource: (siteUrl: string) => void;
}

function windowOf(scan: SeoRadarScan | null): RadarPeriodWindow | null {
  if (!scan?.periodStart || !scan.earlyEnd || !scan.lateStart || !scan.periodEnd) return null;
  return {
    start: scan.periodStart,
    earlyEnd: scan.earlyEnd,
    lateStart: scan.lateStart,
    end: scan.periodEnd,
  };
}

function PeriodLine({
  label,
  observed,
  impressions,
  clicks,
  position,
}: {
  label: string;
  observed: boolean;
  impressions: number;
  clicks: number;
  position: number | null;
}) {
  return (
    <div className="text-[12px] text-slate-600">
      <span className="mr-1 font-medium text-slate-800">{label}</span>
      {observed ? (
        <span className="tabular-nums">
          曝光 {formatRadarCount(impressions)} · 點擊 {formatRadarCount(clicks)} · CTR{' '}
          {formatRadarCtr(clicks, impressions)} · 排名 {formatRadarPosition(position)}
        </span>
      ) : (
        <span>{label === '前期' ? '前期未觀測到' : RADAR_UNOBSERVED_LABEL}</span>
      )}
    </div>
  );
}

function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.hostname}${parsed.pathname}`.replace(/\/$/, '');
    return path.length > 56 ? `${path.slice(0, 53)}…` : path;
  } catch {
    return url;
  }
}

function PageLinks({ urls }: { urls: string[] }) {
  if (urls.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      {urls.map((url) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-full items-center gap-1 text-[12px] text-teal-700 underline-offset-2 hover:underline"
        >
          <ExternalLink size={12} className="shrink-0" />
          <span className="truncate">開啟現有頁面 {shortUrl(url)}</span>
        </a>
      ))}
    </div>
  );
}

export function SeoRadarPages({
  siteId,
  sites,
  sitesLoading,
  onChangeSite,
  explicitResource,
  resources,
  marketLabel,
  currentScan,
  latestAttempt,
  pages,
  reviews,
  canWrite,
  busy,
  scanning,
  pagesUnavailable,
  notes,
  error,
  onScan,
  onProbe,
  onReview,
  onSetResource,
}: SeoRadarPagesProps) {
  const [showReviewed, setShowReviewed] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const choice = chooseRadarResource({ explicitUrl: explicitResource, mappedUrls: resources });
  const period = windowOf(currentScan);
  const blocked = latestAttempt?.status === 'insufficient' && latestAttempt.id !== currentScan?.id
    ? latestAttempt
    : !currentScan && latestAttempt?.status === 'insufficient'
      ? latestAttempt
      : null;

  const rows = useMemo(() => {
    const byKey = new Map(reviews.map((review) => [review.pageKey, review]));
    return pages.map((page) => {
      const review = byKey.get(page.pageKey) ?? null;
      const visible = shouldShowAfterReview(
        {
          fingerprint: page.fingerprint,
          evidence: page.evidence
            ? { keywords: page.evidence.keywords as RadarKeywordEvidence[] }
            : null,
        },
        review,
      );
      return { page, reviewed: Boolean(review) && !visible, visible };
    });
  }, [pages, reviews]);

  const shown = showReviewed ? rows : rows.filter((row) => row.visible);
  const pending = pages.flatMap((page) => page.evidence?.keywords ?? []);
  const failedCount = pending.filter((keyword) => keyword.queryStatus === 'failed').length;
  const uncheckedCount = pending.filter((keyword) => keyword.queryStatus === 'unchecked').length;
  const syncHref = buildSameOriginHref(
    buildGscReportHash({ siteUrl: currentScan?.gscSiteUrl ?? choice.siteUrl }),
  );
  const bindHref = siteId ? buildSameOriginHref(buildWebsiteDetailHash(siteId, 'list')) : syncHref;

  return (
    <div role="tabpanel" id="seo-radar-panel-pages" aria-label="待檢視頁面" className="space-y-4">
      <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_auto]">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-muted-foreground">站點</label>
            <Select
              value={siteId ?? ''}
              onValueChange={onChangeSite}
              disabled={sitesLoading || sites.length === 0}
            >
              <SelectTrigger className="h-9">
                <SelectValue placeholder={sitesLoading ? '載入站點…' : '選擇站點'} />
              </SelectTrigger>
              <SelectContent>
                {sites.map((site) => (
                  <SelectItem key={site.id} value={site.id}>
                    {site.websiteName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-muted-foreground">
              GSC 資源
            </label>
            {choice.status === 'choose' ? (
              <Select
                onValueChange={(value) => onSetResource(value)}
                disabled={!canWrite || busy}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="選擇主資源" />
                </SelectTrigger>
                <SelectContent>
                  {choice.options.map((url) => (
                    <SelectItem key={url} value={url}>
                      {url}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="flex h-9 items-center truncate rounded-md border border-[rgba(13,26,45,0.08)] px-3 text-[13px]">
                {choice.siteUrl ?? '尚未綁定'}
              </div>
            )}
          </div>
          <div className="flex items-end">
            <Button
              onClick={onScan}
              disabled={!canWrite || !siteId || scanning || choice.status !== 'ready'}
              className="h-9 bg-teal-600 text-white hover:bg-teal-700"
            >
              {scanning && <Loader2 size={14} className="animate-spin" />}
              {scanning ? '更新中…' : '更新本期頁面'}
            </Button>
          </div>
        </div>
        <div className="mt-3 space-y-1 text-[12px] text-muted-foreground">
          <div>
            資料截至 {currentScan?.dataThrough ?? '—'}
            {period ? `。${formatRadarPeriod(period)}` : ''}
          </div>
          <div>搜尋數據為全地區。搜尋建議地區：{marketLabel}。</div>
          {currentScan?.siteTrend === 'unverified' && <div>站點趨勢待核對。</div>}
          {currentScan?.siteTrend === 'drop' && (
            <div>站點曝光明顯下降，本次不把個別搜尋詞標成表現下滑。</div>
          )}
        </div>
      </div>

      {notes.length > 0 && !blocked && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-relaxed text-amber-900">
          {notes.map((note, index) => (
            <div key={`${index}-${note}`}>{note}</div>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">
          {error}
        </div>
      )}

      {pagesUnavailable && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          頁面結果的資料表還沒建立。請先推送本次 migration，再重新整理。
        </div>
      )}

      {blocked && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-[13px] text-amber-950">
          <div>{blocked.blockReason ?? '這次資料不足以比較前後兩期。'}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {blocked.blockCode === 'no_resource' && (
              <a href={bindHref} className="text-[12px] font-medium text-teal-800 underline">
                前往綁定
              </a>
            )}
            {blocked.blockCode !== 'no_resource' && blocked.blockCode !== 'choose_resource' && (
              <a href={syncHref} className="text-[12px] font-medium text-teal-800 underline">
                查看同步狀態
              </a>
            )}
            <button type="button" className="text-[12px] font-medium text-teal-800 underline" onClick={onScan}>
              重試
            </button>
          </div>
          {currentScan && (
            <div className="mt-2 text-[12px] text-amber-900/80">
              下面仍是 {currentScan.dataThrough ?? currentScan.periodEnd} 的完整結果。
            </div>
          )}
        </div>
      )}

      {choice.status === 'unbound' && !blocked && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-[13px]">
          此站點尚未綁定 Google Search Console 資源。
          <a href={bindHref} className="ml-2 font-medium text-teal-800 underline">
            前往綁定
          </a>
        </div>
      )}

      {currentScan && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-[12px] text-muted-foreground">
            <input
              type="checkbox"
              checked={showReviewed}
              onChange={(event) => setShowReviewed(event.target.checked)}
            />
            含已檢視
          </label>
          {(failedCount > 0 || uncheckedCount > 0) && (
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              disabled={!canWrite || busy}
              onClick={onProbe}
            >
              {busy && <Loader2 size={13} className="animate-spin" />}
              {uncheckedCount > 0
                ? `查下一批（${Math.min(uncheckedCount, 12)}）`
                : `重試查頁（${Math.min(failedCount, 12)}）`}
            </Button>
          )}
        </div>
      )}

      {currentScan && shown.length === 0 && (
        <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-8 text-center">
          <div className="text-[15px] font-medium">
            {pages.length === 0
              ? '本期沒有達到檢視條件的頁面'
              : '本期頁面都已檢視'}
          </div>
          {period && (
            <div className="mt-1 text-[12px] text-muted-foreground">{formatRadarPeriod(period)}</div>
          )}
        </div>
      )}

      {!currentScan && !blocked && !pagesUnavailable && (
        <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-8 text-center text-[13px] text-muted-foreground">
          尚未有可比較的完整結果。確認資源與同步後，按「更新本期頁面」。
        </div>
      )}

      <div className="space-y-2">
        {shown.map(({ page, reviewed }) => {
          const open = openKey === page.pageKey;
          const evidence = page.evidence;
          return (
            <article
              key={page.pageKey}
              className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 shadow-card"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-left text-[14px] font-semibold"
                      onClick={() => setOpenKey(open ? null : page.pageKey)}
                    >
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      {page.kind === 'review' ? '核對頁面' : '待檢視頁面'}
                    </button>
                    {reviewed && (
                      <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-500">
                        已檢視
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[13px] text-slate-800">
                    {page.url ?? page.representativeKeyword}
                  </div>
                  <div className="text-[13px]">
                    代表詞：{page.representativeKeyword}
                  </div>
                  <div className="text-[12px] leading-relaxed text-slate-600">{page.reason}</div>
                  <PeriodLine
                    label="前期"
                    observed={page.earlyObserved}
                    impressions={page.earlyImpressions}
                    clicks={page.earlyClicks}
                    position={page.earlyPosition}
                  />
                  <PeriodLine
                    label="本期"
                    observed={page.lateObserved}
                    impressions={page.lateImpressions}
                    clicks={page.lateClicks}
                    position={page.latePosition}
                  />
                  <PageLinks urls={page.urls.length > 0 ? page.urls : [page.url, page.alternateUrl].filter((url): url is string => Boolean(url))} />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  disabled={!canWrite || busy}
                  onClick={() => onReview(page.pageKey)}
                >
                  已檢視
                </Button>
              </div>

              {open && evidence && (
                <div className={cn('mt-3 space-y-3 border-t border-[rgba(13,26,45,0.06)] pt-3')}>
                  {evidence.keywords.map((keyword) => (
                    <div key={keyword.normalized} className="space-y-1 text-[12px]">
                      <div className="font-medium">{keyword.keyword}</div>
                      <div className="text-slate-600">{keyword.reason}</div>
                      <PeriodLine
                        label="前期"
                        observed={keyword.earlyObserved}
                        impressions={keyword.early.impressions}
                        clicks={keyword.early.clicks}
                        position={keyword.early.avgPosition}
                      />
                      <PeriodLine
                        label="本期"
                        observed={keyword.lateObserved}
                        impressions={keyword.late.impressions}
                        clicks={keyword.late.clicks}
                        position={keyword.late.avgPosition}
                      />
                      <div className="text-slate-500">
                        前期頁面：
                        {keyword.earlyPages.length === 0
                          ? ' 無'
                          : keyword.earlyPages.map((hit) => ` ${hit.url}（曝光 ${formatRadarCount(hit.impressions)}）`).join('、')}
                      </div>
                      <div className="text-slate-500">
                        本期頁面：
                        {keyword.latePages.length === 0
                          ? ' 無'
                          : keyword.latePages.map((hit) => ` ${hit.url}（曝光 ${formatRadarCount(hit.impressions)}）`).join('、')}
                      </div>
                    </div>
                  ))}
                  {evidence.children.length > 0 && (
                    <div className="text-[12px] text-slate-600">
                      子詞：{evidence.children.map((term) => term.keyword).join('、')}
                    </div>
                  )}
                  {evidence.suggestions.length > 0 && (
                    <div className="text-[12px] text-slate-600">
                      延伸詞（不計入成效）：{evidence.suggestions.map((term) => term.keyword).join('、')}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
