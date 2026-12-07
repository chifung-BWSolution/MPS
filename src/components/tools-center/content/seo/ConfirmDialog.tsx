/**
 * 「通過並安排發佈」確認面板（設計書 §四 模組 2-5；執行清單 UX-11）
 *
 * 只問三件運營看得懂的事：
 *   1. 發到哪裡（站點／欄目＋封面縮圖）
 *   2. 什麼時候發（下一個排程時段／明天 10:00／自選）
 *   3. 發佈方式（一句白話：自動公開／建立草稿／到點進「待我發佈」手動貼上）
 *
 * 技術細節（slug、版本、Beauty100 分類、是否更新既有文章、9 項必要檢查）
 * 全部收進預設折疊的 `▸ 檢視發佈細節`。
 *
 * 防呆紅線一條都不能少：
 *   - 必要檢查未過 → 按鈕禁用並列出原因（與後端同一支 evaluateSeoQa）
 *   - 需要封面的串接卻沒有封面 → 禁用
 *   - 站點非 active 且要走自動發佈 → 禁用
 *   - 排定時間已過去超過 2 小時 → 禁用，並提供「下一個排程時段」
 */

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import type {
  ContentArticle,
  ContentAsset,
  ContentKeyword,
  ContentQaReport,
  ContentSiteSection,
  ContentSiteWithProfile,
  ContentSlot,
} from '@/lib/contentTypes.ts';
import { blockingReasons } from '@/lib/contentSeoQa.ts';
import {
  DEFAULT_CADENCE,
  HONG_KONG_TIME_ZONE,
  addDaysToDateString,
  addHours,
  formatZoneDateTime,
  normalizeSlug,
  parseIsoSafe,
  todayInZone,
  zonedWallTimeToUtc,
} from '@/lib/contentFormat.ts';
import { findNextPublishAt, fromZoneInputValue, normalizeCadence, toZoneInputValue } from '@/lib/contentPlanner.ts';
import { ADAPTER_REQUIRES_COVER, PUBLISH_MODE_LABEL } from '@/lib/contentState.ts';
import { BEAUTY100_CATEGORY_LABEL, beauty100ArticleUrl, beauty100CategoryForSection } from '@/lib/contentBeauty100.ts';
import { contentErrorMessage } from '@/lib/contentApi.ts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ContentStatusPill } from '../shell/ContentStatusPill';

const TWO_HOURS_MS = 2 * 3_600_000;

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  article: ContentArticle;
  site: ContentSiteWithProfile | null;
  section: ContentSiteSection | null;
  keyword: ContentKeyword | null;
  slot: ContentSlot | null;
  coverAsset: ContentAsset | null;
  coverUrl: string | null;
  imageAssets: ContentAsset[];
  imageUrls: Record<string, string>;
  qa: ContentQaReport;
  /** 同站其他文章的 slug（判斷是否會更新既有文章） */
  existingSlugs: string[];
  submitting?: boolean;
  onConfirm: (input: { expectedVersion: number; scheduledPublishAt: string }) => Promise<void>;
}

interface InitialPublishPlan {
  value: string;
  note: string | null;
  nextAvailableIso: string | null;
}

function buildInitialPublishPlan(
  article: ContentArticle,
  slot: ContentSlot | null,
  site: ContentSiteWithProfile | null,
): InitialPublishPlan {
  const timezone = site?.timezone?.trim() || HONG_KONG_TIME_ZONE;
  const cadence = normalizeCadence(site?.cadence ?? DEFAULT_CADENCE);
  const now = new Date();
  const baseIso = slot?.publish_at ?? article.scheduled_publish_at ?? null;
  const baseDate = parseIsoSafe(baseIso);
  const nextAvailableIso = findNextPublishAt(cadence, timezone, now);

  if (baseDate) {
    const overTwoHours = now.getTime() - baseDate.getTime() > TWO_HOURS_MS;
    if (overTwoHours) {
      const nextIso = nextAvailableIso ?? addHours(now, 1).toISOString();
      return {
        value: toZoneInputValue(nextIso, timezone),
        note:
          `原定發佈時間 ${formatZoneDateTime(baseDate.toISOString(), timezone)} 已過去超過 2 小時；` +
          `已自動改排到下一個排程時段：${formatZoneDateTime(nextIso, timezone)}。`,
        nextAvailableIso,
      };
    }
    return { value: toZoneInputValue(baseDate.toISOString(), timezone), note: null, nextAvailableIso };
  }

  const fallbackIso = nextAvailableIso ?? addHours(now, 1).toISOString();
  return {
    value: toZoneInputValue(fallbackIso, timezone),
    note: nextAvailableIso ? null : '還沒排程，也找不到站點的下一個時段，暫以 1 小時後為預設值。',
    nextAvailableIso,
  };
}

/** 發佈方式的一句話白話說明 */
function publishModeSentence(params: {
  publishMode: string;
  isBeauty100: boolean;
  manualPublish: boolean;
}): string {
  if (params.manualPublish) {
    return '到預定時間會產出內容包，並出現在「待我發佈」讓你手動貼上；貼好後把網址回填就完成。';
  }
  if (params.publishMode === 'draft') return '到預定時間會由網站建立一篇草稿，站方確認後才公開。';
  if (params.isBeauty100) return '到預定時間會自動公開到 Beauty100，並自動檢查是否發佈成功。';
  return '到預定時間會由網站自動公開這篇文章。';
}

export function ConfirmDialog({
  open,
  onOpenChange,
  article,
  site,
  section,
  keyword,
  slot,
  coverAsset,
  coverUrl,
  imageAssets,
  imageUrls,
  qa,
  existingSlugs,
  submitting = false,
  onConfirm,
}: ConfirmDialogProps) {
  const timezone = site?.timezone?.trim() || HONG_KONG_TIME_ZONE;
  const initialPlan = useMemo(
    () => buildInitialPublishPlan(article, slot, site),
    // 只在開啟或文章版本變更時重算，避免使用者正在編輯時間時被覆蓋
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, article.id, article.version, slot?.id, slot?.publish_at, site?.timezone],
  );

  const [publishInput, setPublishInput] = useState(initialPlan.value);
  const [initialNote, setInitialNote] = useState<string | null>(initialPlan.note);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPublishInput(initialPlan.value);
    setInitialNote(initialPlan.note);
    setSubmitError(null);
    setDetailsOpen(false);
  }, [open, initialPlan]);

  const hardPassed = qa.hardPassed;
  const reasons = blockingReasons(qa);
  const siteName = site?.profile?.website_name ?? article.site_id;
  const domain = site?.profile?.domain_url ?? null;
  const publishMode = site?.publish_mode ?? 'manual';
  const manualPublish = publishMode === 'manual';
  const isBeauty100 = site?.adapter === 'beauty100';
  const beauty100Category = beauty100CategoryForSection(section);
  const beauty100Url = isBeauty100 ? beauty100ArticleUrl(domain, beauty100Category, article.slug) : null;
  const needsCover = Boolean(
    site && publishMode !== 'manual' && ADAPTER_REQUIRES_COVER[site.adapter] && !article.cover_asset_id,
  );
  const siteInactive = Boolean(site && publishMode !== 'manual' && site.status !== 'active');

  const existingSlugSet = useMemo(
    () => new Set(existingSlugs.map((slug) => normalizeSlug(slug)).filter(Boolean)),
    [existingSlugs],
  );
  const updatesExistingArticle =
    existingSlugSet.has(normalizeSlug(article.slug)) || Boolean(article.external_id);

  const scheduledIso = useMemo(() => fromZoneInputValue(publishInput, timezone), [publishInput, timezone]);
  const scheduledDate = scheduledIso ? new Date(scheduledIso) : null;
  const now = Date.now();
  const tooFarInPast = Boolean(scheduledDate && scheduledDate.getTime() < now - TWO_HOURS_MS);

  const disabledReason = !hardPassed
    ? `還有 ${reasons.length} 處必要項目沒修好`
    : needsCover
      ? '這個網站一定要有封面圖才能自動發佈，請先產生封面'
      : siteInactive
        ? '網站目前不是啟用中，不能排自動發佈'
        : !scheduledIso
          ? '發佈時間格式不正確'
          : tooFarInPast
            ? '時間已過去超過 2 小時，請改用下一個排程時段'
            : null;

  const canSubmit = !disabledReason && !busy && !submitting;

  const applyNextAvailable = () => {
    const nextIso =
      initialPlan.nextAvailableIso ??
      findNextPublishAt(normalizeCadence(site?.cadence ?? DEFAULT_CADENCE), timezone, new Date());
    if (!nextIso) {
      toast.error('這個站點算不出下一個時段，請手動選擇時間。');
      return;
    }
    setPublishInput(toZoneInputValue(nextIso, timezone));
    setInitialNote(null);
  };

  const applyTomorrow = () => {
    const tomorrow = addDaysToDateString(todayInZone(timezone), 1);
    const iso = zonedWallTimeToUtc(tomorrow, '10:00', timezone).toISOString();
    setPublishInput(toZoneInputValue(iso, timezone));
    setInitialNote(null);
  };

  const handleSubmit = async () => {
    if (!scheduledIso) {
      setSubmitError('發佈時間格式不正確。');
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      await onConfirm({ expectedVersion: article.version, scheduledPublishAt: scheduledIso });
    } catch (error) {
      const message = contentErrorMessage(error);
      setSubmitError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy ? onOpenChange(next) : undefined)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <ShieldCheck size={17} className="text-teal-600" />
            通過並安排發佈
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            這篇會排進發佈時間，時間到才處理，不是現在立刻公開。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {/* ① 發到哪裡 */}
          <section className="flex gap-3 rounded-lg border border-[rgba(13,26,45,0.08)] p-3">
            <div className="h-[68px] w-[120px] shrink-0 overflow-hidden rounded border border-[rgba(13,26,45,0.08)] bg-slate-100">
              {coverUrl ? (
                <img src={coverUrl} alt={coverAsset?.alt ?? article.title} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-0.5 text-slate-400">
                  <ImageIcon size={16} strokeWidth={1.5} />
                  <span className="text-[10px]">沒有封面</span>
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">發到哪裡</p>
              <p className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[#0d1a2d]">
                {article.title || '（未命名）'}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-slate-600">
                <span className="font-semibold">{siteName}</span>
                {domain && <span className="text-[10.5px] text-slate-400">{domain}</span>}
                {section && <span>· {section.name}</span>}
                {keyword?.keyword && <span>· {keyword.keyword}</span>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <ContentStatusPill
                  label={PUBLISH_MODE_LABEL[publishMode] ?? publishMode}
                  tone={manualPublish ? 'indigo' : publishMode === 'draft' ? 'blue' : 'teal'}
                  dot={false}
                />
                <span className="text-[10.5px] text-muted-foreground">
                  {imageAssets.length > 0 ? `內文圖 ${imageAssets.length} 張` : '沒有內文圖'}
                </span>
              </div>
            </div>
          </section>

          {/* ② 什麼時候發 */}
          <section className="rounded-lg border border-[rgba(13,26,45,0.08)] p-3">
            <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0d1a2d]">
              <CalendarClock size={13} className="text-teal-600" strokeWidth={2} />
              什麼時候發
              <span className="font-normal text-muted-foreground">（{timezone}）</span>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11.5px]" onClick={applyNextAvailable} disabled={busy}>
                下一個排程時段
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11.5px]" onClick={applyTomorrow} disabled={busy}>
                明天 10:00
              </Button>
              <Input
                type="datetime-local"
                value={publishInput}
                onChange={(event) => {
                  setPublishInput(event.target.value);
                  setInitialNote(null);
                  setSubmitError(null);
                }}
                disabled={busy}
                className="h-7 w-[196px] text-[11.5px]"
                aria-label="自選時間"
              />
            </div>

            {scheduledIso && (
              <p className="mt-1.5 text-[11px] text-slate-600">
                排定：
                <span className="ml-1 font-semibold text-[#0d1a2d]">
                  {formatZoneDateTime(scheduledIso, timezone)}
                </span>
              </p>
            )}

            {initialNote && (
              <div className="mt-1.5 flex items-start gap-1.5 rounded border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-[11px] leading-relaxed text-amber-800">
                <AlertTriangle size={11} className="mt-[1px] shrink-0" strokeWidth={2.2} />
                <span>{initialNote}</span>
              </div>
            )}
            {tooFarInPast && (
              <div className="mt-1.5 flex items-start gap-1.5 rounded border border-rose-200 bg-rose-50/70 px-2 py-1.5 text-[11px] leading-relaxed text-rose-700">
                <AlertTriangle size={11} className="mt-[1px] shrink-0" strokeWidth={2.2} />
                <span>時間已過去超過 2 小時，請按「下一個排程時段」或改到未來。</span>
              </div>
            )}
          </section>

          {/* ③ 發佈方式 */}
          <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-slate-50/60 px-3 py-2 text-[11.5px] leading-relaxed text-slate-600">
            <span className="font-semibold text-[#0d1a2d]">怎麼發：</span>
            {publishModeSentence({ publishMode, isBeauty100, manualPublish })}
          </section>

          {/* 必要檢查 */}
          {!hardPassed ? (
            <section className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-rose-800">
                <ShieldAlert size={13} strokeWidth={2} />
                發佈前還有 {reasons.length} 處小問題
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed text-rose-700">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p className="mt-1.5 text-[10.5px] text-rose-700/80">
                回到文章把這幾項修好，這裡就會自動亮燈（系統仍會再檢查一次）。
              </p>
            </section>
          ) : (
            <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700">
              <CheckCircle2 size={12} /> 必要項目都通過了，可以直接安排。
            </p>
          )}

          {/* 進階細節 */}
          <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
            <div className="border-t border-[rgba(13,26,45,0.06)] pt-1.5">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-700"
                >
                  {detailsOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                  檢視發佈細節
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-1.5 space-y-1.5 rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/60 px-2.5 py-2 text-[11px] leading-relaxed text-slate-600">
                  <p>
                    <span className="font-semibold">文章網址尾段：</span>
                    <span className="break-all font-mono text-[10.5px]">/{article.slug || '—'}</span>
                  </p>
                  <p>
                    <span className="font-semibold">標準網址：</span>
                    <span className="break-all font-mono text-[10.5px]">{article.canonical || '—'}</span>
                  </p>
                  <p>
                    <span className="font-semibold">版本：</span>v{article.version} · 字數 {qa.wordCount}
                  </p>
                  <p>
                    <span className="font-semibold">是否更新既有文章：</span>
                    {updatesExistingArticle
                      ? '是：站內已有相同網址尾段或站點 id，會沿用既有文章。'
                      : '否：會建立新文章。'}
                  </p>
                  {isBeauty100 && (
                    <p>
                      <span className="font-semibold">Beauty100 分類：</span>
                      {beauty100Category}（{BEAUTY100_CATEGORY_LABEL[beauty100Category]}）
                      <span className="ml-1 break-all font-mono text-[10px] text-slate-400">
                        {beauty100Url ?? '/topics/{handle}'}
                      </span>
                    </p>
                  )}
                  <p className="text-[10.5px] text-slate-500">
                    送出後同一版本重複確認不會重複建立文章；手動模式的站點仍要人工貼上並回填網址。
                  </p>
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>

          {submitError && (
            <div className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed text-rose-700">
              {submitError}
            </div>
          )}

          {disabledReason && hardPassed && (
            <p className="flex items-center gap-1 text-[11px] text-amber-700">
              <AlertTriangle size={11} />
              {disabledReason}
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            title={disabledReason ?? undefined}
            onClick={() => void handleSubmit()}
            className="gap-1.5 bg-teal-600 hover:bg-teal-700"
          >
            {busy || submitting ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
            確認並安排
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
