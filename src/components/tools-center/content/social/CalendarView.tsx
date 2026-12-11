/**
 * 內容排期 · 週日曆（設計書 §4.1-4、§5.6-2）
 *
 * V2：每張卡片代表「主文內容包」——
 *   - 主文時間是主節點（官網 10:00），卡片內用小字列出各分組錯峰時間
 *     （美妝組 10:00、生活組 12:00）；
 *   - 拖曳／改期呼叫 `content-social:reschedule_package`，同步平移所屬未發佈分組，
 *     toast 顯示同步了幾個分組；沒有 article 聚合的舊資料仍以單篇 post 卡呈現。
 *   - 沒有排期的分組列在「未排期」區塊，可單獨安排時間。
 */

import { useMemo, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import type { ReactNode } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  formatZoneDateTime,
  HONG_KONG_TIME_ZONE,
  todayInZone,
  zoneDateString,
  zoneTimeString,
  zonedWallTimeToUtc,
} from '@/lib/contentFormat.ts';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import { TAG_COLOR_CLASS, tagColorToken } from '@/lib/contentTags.ts';
import { useSocialWorkspace, type SocialWorkspacePost } from '@/hooks/useSocialWorkspace.ts';
import { ARTICLE_STATUS_TEXT } from '@/lib/contentWorkbench.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { socialPostStatusMeta } from './socialStatus';

const QUICK_TIMES = ['10:00', '12:30', '18:00', '20:00'];

/** 日曆上的排期目標：主文包（article_id）或單一分組（post_id）。 */
interface ScheduleTarget {
  key: string;
  articleId: string | null;
  postId: string | null;
  scheduledAt: string | null;
  label: string;
  title: string;
}

interface CalendarPackage {
  key: string;
  articleId: string | null;
  title: string;
  status: string;
  siteTag: string | null;
  scheduledAt: string | null;
  distributions: SocialWorkspacePost[];
}

function startOfWeekHkt(offsetWeeks = 0): Date {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HONG_KONG_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  const localNoon = Date.UTC(read('year'), read('month') - 1, read('day'), 4, 0, 0); // HKT 12:00
  const day = new Date(localNoon).getUTCDay();
  const diffToMonday = (day === 0 ? 7 : day) - 1;
  return new Date(localNoon - diffToMonday * 86_400_000 + offsetWeeks * 7 * 86_400_000);
}

function weekDays(monday: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => new Date(monday.getTime() + index * 86_400_000));
}

function hktDateOf(iso: string | null | undefined): string {
  if (!iso) return '';
  return zoneDateString(new Date(iso), HONG_KONG_TIME_ZONE);
}

/** 卡片原本的時:分（沒有時間時預設 10:00） */
function originalTime(iso: string | null | undefined): string {
  if (!iso) return '10:00';
  return zoneTimeString(new Date(iso), HONG_KONG_TIME_ZONE);
}

function hhmm(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return zoneTimeString(new Date(iso), HONG_KONG_TIME_ZONE);
}

function packageStatusLabel(pkg: CalendarPackage): { label: string; tone: Parameters<typeof ContentStatusPill>[0]['tone'] } {
  if (pkg.articleId && pkg.status && ARTICLE_STATUS_TEXT[pkg.status]) {
    const meta = socialPostStatusMeta(pkg.status);
    return { label: ARTICLE_STATUS_TEXT[pkg.status] ?? meta.label, tone: meta.tone };
  }
  const meta = socialPostStatusMeta(pkg.status);
  return { label: meta.label, tone: meta.tone };
}

function ReschedulePopover({
  target,
  onSchedule,
  disabled,
  trigger,
}: {
  target: ScheduleTarget;
  onSchedule: (target: ScheduleTarget, iso: string) => Promise<void>;
  disabled?: boolean;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => hktDateOf(target.scheduledAt) || todayInZone(HONG_KONG_TIME_ZONE));
  const [time, setTime] = useState(() => originalTime(target.scheduledAt));
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setDate(hktDateOf(target.scheduledAt) || todayInZone(HONG_KONG_TIME_ZONE));
    setTime(originalTime(target.scheduledAt));
  };

  const submit = async () => {
    if (!date) {
      toast.error('請選一個日期');
      return;
    }
    const iso = zonedWallTimeToUtc(date, time || '10:00', HONG_KONG_TIME_ZONE).toISOString();
    setSaving(true);
    try {
      await onSchedule(target, iso);
      setOpen(false);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '改期失敗');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) reset();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3">
        <p className="text-[12px] font-bold text-[#0d1a2d]">改期</p>
        <p className="mt-0.5 line-clamp-2 text-[10.5px] text-muted-foreground">{target.title}</p>
        <p className="mt-0.5 text-[10.5px] text-muted-foreground">
          {target.scheduledAt
            ? `目前排定 ${formatZoneDateTime(target.scheduledAt, HONG_KONG_TIME_ZONE)}`
            : '還沒排期'}
        </p>
        {target.articleId && (
          <p className="mt-1 rounded bg-teal-50 px-1.5 py-1 text-[10.5px] leading-relaxed text-teal-800">
            改主文時間會同步平移所屬未發佈分組（保留錯峰間隔）。
          </p>
        )}

        <div className="mt-2 space-y-2">
          <Input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="h-8 bg-white text-[12px]"
            aria-label="日期"
          />
          <div className="flex flex-wrap gap-1">
            {QUICK_TIMES.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setTime(slot)}
                className={cn(
                  'rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors',
                  time === slot
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-[rgba(13,26,45,0.12)] bg-white text-slate-600 hover:border-teal-300',
                )}
              >
                {slot}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5">
            <Clock size={11} className="text-slate-400" />
            <span className="text-[10.5px] text-slate-500">自訂時間</span>
            <Input
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              className="h-7 flex-1 bg-white text-[11.5px]"
              aria-label="自訂時間"
            />
          </label>
        </div>

        <div className="mt-2.5 flex justify-end gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-[11.5px]"
            onClick={() => setOpen(false)}
            disabled={saving}
          >
            取消
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1 px-2 text-[11.5px]"
            onClick={() => void submit()}
            disabled={saving || disabled}
          >
            {saving ? <Loader2 size={11} className="animate-spin" /> : null}
            確定改期
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CalendarView({ navigate }: ContentViewProps) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { data, loading, error, missingSchema, acting, refresh, reschedulePackage } = useSocialWorkspace();
  const [weekOffset, setWeekOffset] = useState(0);
  const [dragging, setDragging] = useState<ScheduleTarget | null>(null);
  const [hoverDay, setHoverDay] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<string>('all');

  const monday = useMemo(() => startOfWeekHkt(weekOffset), [weekOffset]);
  const days = useMemo(() => weekDays(monday), [monday]);
  const dayKeys = days.map((day) => hktDateOf(day.toISOString()));

  const posts = data?.posts ?? [];
  const groups = data?.groups ?? [];

  const visiblePosts = useMemo(
    () => (groupFilter === 'all' ? posts : posts.filter((post) => post.group_id === groupFilter)),
    [groupFilter, posts],
  );

  const packages = useMemo<CalendarPackage[]>(() => {
    const byArticle = new Map<string, SocialWorkspacePost[]>();
    const legacy: SocialWorkspacePost[] = [];
    for (const post of visiblePosts) {
      if (post.article_id) {
        byArticle.set(post.article_id, [...(byArticle.get(post.article_id) ?? []), post]);
      } else {
        legacy.push(post);
      }
    }
    const result: CalendarPackage[] = [];
    for (const [articleId, list] of byArticle) {
      const sorted = [...list].sort((left, right) =>
        String(left.group_name ?? '').localeCompare(String(right.group_name ?? '')),
      );
      const first = sorted[0];
      const articleScheduled = sorted.find((post) => post.article_scheduled_at)?.article_scheduled_at ?? null;
      const earliestDistribution = sorted
        .map((post) => post.scheduled_at)
        .filter((value): value is string => Boolean(value))
        .sort((left, right) => new Date(left).getTime() - new Date(right).getTime())[0] ?? null;
      result.push({
        key: `article:${articleId}`,
        articleId,
        title: first.article_title || first.title || '（未命名主文）',
        status: first.article_status || first.status,
        siteTag: first.article_site_tag,
        scheduledAt: articleScheduled ?? earliestDistribution,
        distributions: sorted,
      });
    }
    for (const post of legacy) {
      result.push({
        key: `post:${post.id}`,
        articleId: null,
        title: post.title || '（未命名批次）',
        status: post.status,
        siteTag: post.article_site_tag,
        scheduledAt: post.scheduled_at,
        distributions: [post],
      });
    }
    return result;
  }, [visiblePosts]);

  const scheduledPackages = packages.filter((pkg) => pkg.scheduledAt);
  const unscheduledPackages = packages.filter((pkg) => !pkg.scheduledAt);
  const unscheduledDistributions = scheduledPackages.flatMap((pkg) =>
    pkg.distributions.filter((dist) => !dist.scheduled_at).map((dist) => ({ pkg, dist })),
  );

  const packageTarget = (pkg: CalendarPackage): ScheduleTarget => ({
    key: `target:${pkg.key}`,
    articleId: pkg.articleId,
    // 舊資料（沒有 article_id）用單篇 post 改期，維持舊行為
    postId: pkg.articleId ? null : pkg.distributions[0]?.id ?? null,
    scheduledAt: pkg.scheduledAt,
    label: pkg.articleId ? '主文' : (pkg.distributions[0]?.group_name ?? '社媒'),
    title: pkg.title,
  });

  const distributionTarget = (pkg: CalendarPackage, dist: SocialWorkspacePost): ScheduleTarget => ({
    key: `target:${pkg.key}:${dist.id}`,
    articleId: null,
    postId: dist.id,
    scheduledAt: dist.scheduled_at,
    label: dist.group_name ?? '分組',
    title: `${pkg.title} · ${dist.group_name ?? '分組'}`,
  });

  const packagesForDay = (dateKey: string) =>
    scheduledPackages
      .filter((pkg) => hktDateOf(pkg.scheduledAt) === dateKey)
      .sort((left, right) => new Date(left.scheduledAt ?? 0).getTime() - new Date(right.scheduledAt ?? 0).getTime());

  const reschedule = async (target: ScheduleTarget, iso: string) => {
    const result = await reschedulePackage({
      article_id: target.articleId,
      post_id: target.postId,
      scheduled_at: iso,
      sync_distributions: true,
    });
    const synced = result.synced_post_ids?.length ?? 0;
    const timeLabel = formatZoneDateTime(iso, HONG_KONG_TIME_ZONE).slice(-5);
    if (target.articleId) {
      toast.success(`主文已改期至 ${timeLabel}`, {
        description: synced > 0 ? `已同步 ${synced} 個分組的排期（保留錯峰間隔）` : '沒有需要同步的分組',
      });
    } else {
      toast.success(`已改期至 ${timeLabel}`, {
        description: synced > 0 ? `同步了 ${synced} 個排期` : undefined,
      });
      if (result.warnings?.length) toast.warning(result.warnings[0]);
    }
  };

  const handleDrop = async (dateKey: string) => {
    if (!dragging) return;
    // 保留卡片原本的時:分，避免把晚上 8 點的貼文洗成早上 10 點
    const time = originalTime(dragging.scheduledAt);
    const iso = zonedWallTimeToUtc(dateKey, time, HONG_KONG_TIME_ZONE).toISOString();
    try {
      await reschedule(dragging, iso);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '改期失敗');
    } finally {
      setDragging(null);
      setHoverDay(null);
    }
  };

  const renderCard = (pkg: CalendarPackage) => {
    const statusMeta = packageStatusLabel(pkg);
    const locked =
      ['publishing', 'published'].includes(pkg.status) ||
      pkg.distributions.every((dist) => ['publishing', 'published'].includes(dist.status));
    const target = packageTarget(pkg);
    const tagToken = pkg.siteTag ? tagColorToken(pkg.siteTag) : null;
    const platforms = [
      ...new Set(pkg.distributions.flatMap((dist) => dist.targets.map((item) => item.platform))),
    ];

    return (
      <div
        key={pkg.key}
        role="button"
        tabIndex={0}
        draggable={!locked}
        onDragStart={() => setDragging(target)}
        onDragEnd={() => {
          setDragging(null);
          setHoverDay(null);
        }}
        onClick={() => {
          const first = pkg.distributions[0];
          if (first) navigate('social', 'studio', first.id);
          else navigate('social', 'queue');
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            const first = pkg.distributions[0];
            if (first) navigate('social', 'studio', first.id);
            else navigate('social', 'queue');
          }
        }}
        className={cn(
          'w-full rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-2 text-left shadow-card transition-shadow hover:shadow-card-hover focus:outline-none focus-visible:ring-1 focus-visible:ring-teal-500',
          !locked ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer',
        )}
      >
        <div className="flex items-center justify-between gap-1">
          <ContentStatusPill label={statusMeta.label} tone={statusMeta.tone} />
          {locked && <span title="已鎖定">🔒</span>}
        </div>
        <div className="mt-1 flex items-start gap-1.5">
          {tagToken && (
            <span
              className={cn('mt-0.5 h-[22px] w-1 shrink-0 rounded-full', TAG_COLOR_CLASS[tagToken].dot)}
              aria-hidden="true"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-[11.5px] font-semibold leading-snug text-[#0d1a2d]">
              {pkg.title}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
              {pkg.articleId ? (
                <span className="rounded bg-[#0d1a2d]/5 px-1 py-[1px] font-semibold text-[#0d1a2d]">
                  主文包 · {pkg.distributions.length} 組
                </span>
              ) : (
                <span className="rounded bg-slate-50 px-1 py-[1px] font-semibold text-slate-500">社媒稿</span>
              )}
              {pkg.siteTag ? <span>🔒 {pkg.siteTag}</span> : null}
            </p>
          </div>
        </div>

        <div className="mt-1 space-y-0.5 border-t border-dashed border-slate-100 pt-1">
          {pkg.articleId && (
            <p className="flex items-center justify-between text-[10px] font-semibold text-[#0d1a2d]">
              <span>官網主文</span>
              <span className="tabular-nums text-teal-700">{hhmm(pkg.scheduledAt) ?? '未排期'}</span>
            </p>
          )}
          {pkg.distributions.map((dist) => {
            const distTarget = distributionTarget(pkg, dist);
            const time = hhmm(dist.scheduled_at);
            return (
              <p
                key={dist.id}
                className="flex items-center justify-between gap-1 text-[10px] text-slate-500"
                title={`${dist.group_name ?? '分組'} · ${dist.targets.length} 帳號`}
              >
                <span className="min-w-0 truncate">
                  {dist.group_name ?? '全品牌組'}
                  <span className="text-slate-300"> · </span>
                  {dist.targets.length} 帳號
                </span>
                <span
                  className={cn(
                    'shrink-0 tabular-nums',
                    time ? 'text-slate-600' : 'text-amber-600',
                  )}
                >
                  {time ?? '未排期'}
                </span>
                {!time && !locked ? (
                  <ReschedulePopover
                    target={distTarget}
                    onSchedule={reschedule}
                    disabled={!!acting}
                    trigger={
                      <button
                        type="button"
                        onClick={(event) => event.stopPropagation()}
                        className="shrink-0 rounded border border-transparent px-0.5 text-[9.5px] font-semibold text-teal-700 hover:border-teal-200 hover:bg-teal-50"
                        title="單獨安排這個分組"
                      >
                        排期
                      </button>
                    }
                  />
                ) : null}
              </p>
            );
          })}
        </div>

        <div className="mt-1 flex items-center justify-between gap-1">
          <span className="truncate text-[10px] text-slate-400">
            {platforms.slice(0, 3).map((platform) => socialPlatformLabel(platform)).join(' · ')}
            {platforms.length > 3 ? ` +${platforms.length - 3}` : ''}
          </span>
          {!locked && (
            <ReschedulePopover
              target={target}
              onSchedule={reschedule}
              disabled={!!acting}
              trigger={
                <button
                  type="button"
                  onClick={(event) => event.stopPropagation()}
                  className="inline-flex items-center gap-0.5 rounded border border-transparent px-1 py-[1px] text-[10.5px] font-semibold text-slate-400 hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700"
                  title="點擊改期（日期＋時間）"
                >
                  <Clock size={9} /> 改期
                </button>
              }
            />
          )}
        </div>
      </div>
    );
  };

  const renderBody = () => {
    if (missingSchema) {
      return <ContentEmptyState title="功能尚未啟用" description="資料表尚未建立；請先執行 content migration。" />;
    }
    if (loading && !data) {
      return <div className="h-72 animate-pulse rounded-lg border bg-white" />;
    }
    if (error && !data) {
      return (
        <ContentEmptyState
          tone="error"
          title="讀取日曆失敗"
          description={error}
          action={<Button size="sm" variant="outline" onClick={() => void refresh()}>重試</Button>}
        />
      );
    }
    return (
      <>
        <div className="overflow-x-auto pb-2">
          <div className="flex min-w-[980px] gap-2">
            {days.map((day, index) => {
              const key = dayKeys[index];
              const list = packagesForDay(key);
              const isToday = key === hktDateOf(new Date().toISOString());
              return (
                <section
                  key={key}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setHoverDay(key);
                  }}
                  onDragLeave={() => setHoverDay((current) => (current === key ? null : current))}
                  onDrop={() => void handleDrop(key)}
                  className={cn(
                    'flex min-h-[300px] min-w-[132px] flex-1 flex-col gap-1.5 rounded-lg border p-2 transition-colors',
                    isToday ? 'border-teal-300 bg-teal-50/40' : 'border-[rgba(13,26,45,0.08)] bg-white/60',
                    hoverDay === key && 'border-teal-400 bg-teal-50',
                  )}
                >
                  <header className="flex items-baseline justify-between px-0.5">
                    <span className={cn('text-[11.5px] font-bold', isToday ? 'text-teal-700' : 'text-slate-500')}>
                      {key.slice(5)}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {['一', '二', '三', '四', '五', '六', '日'][index]}
                    </span>
                  </header>
                  {list.length === 0 ? (
                    <p className="mt-3 text-center text-[10.5px] text-slate-300">—</p>
                  ) : (
                    list.map((pkg) => renderCard(pkg))
                  )}
                </section>
              );
            })}
          </div>
        </div>

        <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-[12.5px] font-bold text-[#0d1a2d]">
              未排期
              <span className="ml-1 font-normal text-slate-400">
                {unscheduledPackages.length + unscheduledDistributions.length} 項
              </span>
            </h3>
            <span className="text-[10.5px] text-muted-foreground">也可以拖到上面的日期</span>
          </div>
          {unscheduledPackages.length === 0 && unscheduledDistributions.length === 0 ? (
            <p className="text-[11.5px] text-muted-foreground">沒有待排期的內容包或分組。</p>
          ) : (
            <div className="space-y-3">
              {unscheduledPackages.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {unscheduledPackages.map((pkg) => (
                    <div key={pkg.key} className="space-y-1">
                      <div
                        draggable
                        onDragStart={() => setDragging(packageTarget(pkg))}
                        onDragEnd={() => setDragging(null)}
                        className="cursor-grab active:cursor-grabbing"
                      >
                        {renderCard(pkg)}
                      </div>
                      <ReschedulePopover
                        target={packageTarget(pkg)}
                        onSchedule={reschedule}
                        disabled={!!acting}
                        trigger={
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 w-full gap-1 px-2 text-[10.5px]"
                          >
                            <CalendarPlus size={10} /> 安排時間
                          </Button>
                        }
                      />
                    </div>
                  ))}
                </div>
              )}

              {unscheduledDistributions.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/40 p-2">
                  <p className="mb-1 text-[11px] font-semibold text-amber-800">
                    主文已排期、但以下分組還沒有排期
                  </p>
                  <ul className="space-y-1">
                    {unscheduledDistributions.map(({ pkg, dist }) => (
                      <li
                        key={dist.id}
                        className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-semibold text-[#0d1a2d]">{pkg.title}</span>
                          <span className="text-slate-400"> · </span>
                          {dist.group_name ?? '全品牌組'}
                        </span>
                        <ReschedulePopover
                          target={distributionTarget(pkg, dist)}
                          onSchedule={reschedule}
                          disabled={!!acting}
                          trigger={
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-6 gap-1 px-2 text-[10.5px]"
                            >
                              <CalendarPlus size={10} /> 安排時間
                            </Button>
                          }
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </>
    );
  };

  const weekCount = scheduledPackages.filter((pkg) => dayKeys.includes(hktDateOf(pkg.scheduledAt))).length;

  return (
    <div className="space-y-3">
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="週日曆"
          description="每張卡是「主文內容包＋各分組錯峰時間」；拖動或改期會同步平移所屬未發佈分組。"
        />
      ) : null}
      <div className={isModern ? 'm-toolbar flex flex-wrap items-center justify-end gap-2' : 'flex flex-wrap items-center justify-between gap-2'}>
        {isModern ? null : (
        <div>
          <h1 className="text-[17px] font-bold text-[#0d1a2d]">週日曆</h1>
          <p className="text-[11.5px] text-muted-foreground">
            每張卡是「主文內容包＋各分組錯峰時間」；拖動或改期會同步平移所屬未發佈分組。
          </p>
        </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={groupFilter}
            onChange={(event) => setGroupFilter(event.target.value)}
            className="h-8 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2 text-[11.5px] font-semibold text-slate-600"
            aria-label="依品牌分組篩選"
          >
            <option value="all">全部分組</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" className="h-8" onClick={() => setWeekOffset((value) => value - 1)}>
            <ChevronLeft size={13} /> 上一週
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={() => setWeekOffset(0)}>
            本週
          </Button>
          <Button variant="outline" size="sm" className="h-8" onClick={() => setWeekOffset((value) => value + 1)}>
            下一週 <ChevronRight size={13} />
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
        <CalendarDays size={12} />
        本週 {weekCount} 個內容包
        {acting && <Loader2 size={11} className="animate-spin" />}
        {groupFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setGroupFilter('all')}
            className="rounded border border-slate-200 px-1.5 py-[1px] text-[10.5px] hover:bg-white"
          >
            清除分組篩選
          </button>
        )}
      </div>

      {renderBody()}
    </div>
  );
}
