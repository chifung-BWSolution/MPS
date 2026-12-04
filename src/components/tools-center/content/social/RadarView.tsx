import { useMemo, useState } from 'react';
import {
  Eye,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { formatZoneDateTime, HONG_KONG_TIME_ZONE } from '@/lib/contentFormat.ts';
import { useSocialWorkspace } from '@/hooks/useSocialWorkspace.ts';
import type { SocialDeskEvent, SocialDeskPost } from '@/hooks/useSocialDesk.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { ContentPageHeader } from '../shell/ContentPageHeader';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { RadarCsvImportDialog } from './RadarCsvImportDialog';
import { relativeFromNow } from './socialStatus';

type StatusFilter = 'all' | 'open' | 'used';
type SortBy = 'newest' | 'heat' | 'score';

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'open', label: '待生成' },
  { id: 'used', label: '已生成' },
];

const SORT_OPTIONS: { id: SortBy; label: string }[] = [
  { id: 'newest', label: '最新' },
  { id: 'heat', label: '熱度' },
  { id: 'score', label: '評分' },
];

function latestGeneratedPost(
  posts: readonly SocialDeskPost[],
  eventId: string,
): SocialDeskPost | null {
  const matches = posts.filter(
    (post) => post.event_id === eventId && post.status !== 'cancelled' && post.title.trim().length > 0,
  );
  matches.sort((left, right) => right.created_at.localeCompare(left.created_at));
  return matches[0] ?? null;
}

function eventStatus(event: SocialDeskEvent): { label: string; tone: 'slate' | 'teal' | 'amber' | 'muted' } {
  if (event.status === 'used') return { label: '已生成', tone: 'teal' };
  return { label: '待生成', tone: 'amber' };
}

export function RadarView({ navigate }: ContentViewProps) {
  const {
    data,
    loading,
    error,
    missingSchema,
    acting,
    refresh,
    createEvent,
    importEvents,
    generateNow,
  } = useSocialWorkspace();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('newest');
  const [addOpen, setAddOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const events = useMemo(
    () => (data?.events ?? []).filter((event) => event.status !== 'ignored'),
    [data?.events],
  );
  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return events.filter((event) => {
      if (statusFilter !== 'all' && event.status !== statusFilter) return false;
      if (!keyword) return true;
      return (
        event.title.toLowerCase().includes(keyword) ||
        (event.summary ?? '').toLowerCase().includes(keyword)
      );
    });
  }, [events, search, statusFilter]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    if (sortBy === 'heat') {
      list.sort((left, right) => right.heat - left.heat || right.created_at.localeCompare(left.created_at));
    } else if (sortBy === 'score') {
      list.sort(
        (left, right) =>
          right.score - left.score ||
          right.heat - left.heat ||
          right.created_at.localeCompare(left.created_at),
      );
    } else {
      list.sort((left, right) => right.created_at.localeCompare(left.created_at));
    }
    return list;
  }, [filtered, sortBy]);

  const counts = useMemo(() => {
    const open = events.filter((event) => event.status === 'open').length;
    const used = events.filter((event) => event.status === 'used').length;
    return { open, used, total: events.length };
  }, [events]);

  const handleAdd = async () => {
    if (title.trim().length < 2) {
      toast.error('請輸入熱點標題（至少 2 個字）');
      return;
    }
    setSubmitting(true);
    try {
      await createEvent({
        title: title.trim(),
        ...(url.trim() ? { url: url.trim() } : {}),
        ...(summary.trim() ? { summary: summary.trim() } : {}),
      });
      toast.success('已加入熱點，正在產生內容');
      setTitle('');
      setUrl('');
      setSummary('');
      setAddOpen(false);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '加入失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerate = async (event: SocialDeskEvent) => {
    try {
      const result = await generateNow(event.id);
      toast.success(
        result.duplicate
          ? '這個熱點與既有事件重複，已併入同一件事，不重複產稿'
          : result.created > 0
            ? `已產生 ${result.created} 篇稿件`
            : '目前沒有可產稿的品牌組或帳號',
      );
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '生成失敗');
    }
  };

  const renderBody = () => {
    if (missingSchema) {
      return (
        <ContentEmptyState
          title="功能尚未啟用"
          description="資料表尚未建立；請先執行 content migration。"
        />
      );
    }
    if (loading && !data) {
      return (
        <div className="space-y-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-24 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white" />
          ))}
        </div>
      );
    }
    if (error && !data) {
      return (
        <ContentEmptyState
          tone="error"
          title="讀取熱點失敗"
          description={error}
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              重試
            </Button>
          }
        />
      );
    }
    if (events.length === 0) {
      return (
        <ContentEmptyState
          title="還沒有熱點"
          description="貼上一個標題，或等系統每小時自動抓取；新熱點會在 2 分鐘內自動產稿。"
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus size={13} /> 貼上熱點
            </Button>
          }
        />
      );
    }
    if (filtered.length === 0) {
      return (
        <ContentEmptyState
          title="沒有符合條件的熱點"
          description="試試清除搜尋或切換狀態篩選。"
          action={
            <Button size="sm" variant="outline" onClick={() => { setSearch(''); setStatusFilter('all'); }}>
              清除篩選
            </Button>
          }
        />
      );
    }

    return (
      <ul className="space-y-2">
        {sorted.map((event) => {
          const meta = eventStatus(event);
          const busy = acting === `generate_now:${event.id}`;
          const generated = latestGeneratedPost(data?.posts ?? [], event.id);
          /** 已生成過文章（稿件清單只載最近 50 篇，較舊的批次用 post_count 判斷） */
          const hasGenerated = Boolean(generated) || event.post_count > 0;
          const openGenerated = () =>
            generated ? navigate('social', 'studio', generated.id) : navigate('social', 'queue');
          const openGeneratedHint = generated
            ? `打開審核工作室：${generated.title}`
            : '批次不在最近載入的稿件清單，打開進度看板查看';
          return (
            <li
              key={event.id}
              className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card transition-shadow hover:shadow-card-hover"
            >
              <div className="flex items-start gap-3">
                {sortBy === 'newest' ? (
                  <div className="flex shrink-0 flex-col items-start gap-1">
                    <HeatBadge heat={event.heat} />
                    <ScoreBadge score={event.score} />
                  </div>
                ) : sortBy === 'score' ? (
                  <ScoreBadge score={event.score} />
                ) : (
                  <HeatBadge heat={event.heat} />
                )}
                <div className="min-w-0 flex-1">
                  {/* 第一行：原文標題不可點擊；跳轉原文的按鈕固定在最右邊 */}
                  <div className="flex items-center gap-2">
                    <span
                      className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[#0d1a2d]"
                      title={event.title || '（未命名熱點）'}
                    >
                      {event.title || '（未命名熱點）'}
                    </span>
                    <ContentStatusPill label={meta.label} tone={meta.tone} className="shrink-0" />
                    <span className="shrink-0 rounded border border-[rgba(13,26,45,0.08)] bg-slate-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-slate-500">
                      {event.source === 'rss' ? '自動抓取' : '人工貼上'}
                    </span>
                    {event.url ? <OriginalLinkButton url={event.url} /> : null}
                  </div>
                  {hasGenerated ? (
                    <GeneratedArticleLink
                      articleTitle={generated?.title ?? null}
                      postCount={event.post_count}
                      tooltip={openGeneratedHint}
                      onOpen={openGenerated}
                    />
                  ) : null}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span title={formatZoneDateTime(event.created_at, HONG_KONG_TIME_ZONE)}>
                      {relativeFromNow(event.created_at)}
                    </span>
                    <span>已生成 {event.post_count} 批</span>
                    {sortBy === 'newest' ? null : sortBy === 'score' ? (
                      <span title={`熱度 ${Math.round(event.heat)}`}>
                        熱度 {Math.round(event.heat)}
                      </span>
                    ) : (
                      <span title="LLM 話題評分（0 = 未評分）">
                        評分 {event.score > 0 ? Math.round(event.score) : '—'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {hasGenerated ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={openGenerated}
                      title={openGeneratedHint}
                    >
                      <Eye size={13} />
                      查看生成文章
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={!!acting}
                    onClick={() => void handleGenerate(event)}
                    title={
                      hasGenerated
                        ? '再次產稿（重複的會自動併入既有事件）'
                        : '立即產稿（同一事件只產一篇，重複的會自動併入既有事件）'
                    }
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                    {hasGenerated ? '再次生成' : '立即生成'}
                  </Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-4">
      <ContentPageHeader
        title="內容熱點"
        subtitle="系統每小時自動抓取 RSS；貼上的熱點會在 2 分鐘內自動產稿，你也可以按「立即生成」。"
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setCsvOpen(true)}>
              <FileUp size={13} /> 匯入 CSV
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => setAddOpen(true)}>
              <Plus size={13} /> 貼上熱點
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 text-muted-foreground"
              onClick={() => void refresh()}
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
              重新整理
            </Button>
          </>
        }
        meta={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
            <span>共 {counts.total} 則</span>
            <span className="text-amber-700">待生成 {counts.open}</span>
            <span className="text-teal-700">已生成 {counts.used}</span>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜尋標題或摘要"
            className="h-9 bg-white pl-8 text-[13px]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1">
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setStatusFilter(filter.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors',
                statusFilter === filter.id
                  ? 'bg-[#0d1a2d] text-white'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1">
          <span className="px-1.5 text-[11px] font-semibold text-slate-400">排序</span>
          {SORT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setSortBy(option.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors',
                sortBy === option.id
                  ? 'bg-[#0d1a2d] text-white'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {renderBody()}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>貼上熱點</DialogTitle>
            <DialogDescription>
              標題必填；有摘要可以讓文章更貼題。加入後會立即產稿。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[12px] font-semibold text-slate-600">標題</span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="例如：秋冬轉季護膚品點樣換？"
                className="h-9 bg-white text-[13px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-semibold text-slate-600">原文連結（選填）</span>
              <Input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://…"
                className="h-9 bg-white text-[13px]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-semibold text-slate-600">摘要（選填）</span>
              <Textarea
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                placeholder="一兩句說明這則熱點的重點"
                className="min-h-[76px] bg-white text-[13px]"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={submitting}>
              取消
            </Button>
            <Button onClick={() => void handleAdd()} disabled={submitting}>
              {submitting ? '加入中…' : '加入並生成'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RadarCsvImportDialog
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImport={importEvents}
      />
    </div>
  );
}

function GeneratedArticleLink({
  articleTitle,
  postCount,
  tooltip,
  onOpen,
}: {
  /** 已載入的稿件標題；null＝批次較舊、不在最近載入的清單 */
  articleTitle: string | null;
  postCount: number;
  tooltip: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={tooltip}
      className="group mt-1 flex w-full min-w-0 items-baseline gap-1 rounded text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-teal-500"
    >
      <span className="shrink-0 text-[12.5px] font-medium text-slate-500">已生成文章：</span>
      <span className="min-w-0 truncate text-[12.5px] leading-relaxed text-slate-600 underline-offset-2 group-hover:text-teal-700 group-hover:underline">
        {articleTitle ?? `打開進度看板查看（${postCount} 批）`}
      </span>
    </button>
  );
}

function OriginalLinkButton({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title="打開原文"
      aria-label="打開原文"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[rgba(13,26,45,0.12)] text-slate-500 transition-colors hover:border-teal-300 hover:text-teal-700"
    >
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path
          d="M6 3H3.5A1.5 1.5 0 0 0 2 4.5v8A1.5 1.5 0 0 0 3.5 14h8a1.5 1.5 0 0 0 1.5-1.5V10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M9 2h5v5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14 2 7.5 8.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </a>
  );
}

function HeatBadge({ heat }: { heat: number }) {
  const tone =
    heat >= 80
      ? 'border-rose-200 bg-rose-50 text-rose-700'
      : heat >= 60
        ? 'border-amber-200 bg-amber-50 text-amber-700'
        : 'border-slate-200 bg-slate-50 text-slate-500';
  return (
    <span
      title={`熱度 ${heat}`}
      className={cn(
        'inline-flex w-14 shrink-0 items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-bold tabular-nums',
        tone,
      )}
    >
      <Trash2 size={10} className="hidden" />
      🔥 {Math.round(heat)}
    </span>
  );
}

function ScoreBadge({ score }: { score: number }) {
  const value = Math.round(score);
  const tone =
    value >= 85
      ? 'border-teal-200 bg-teal-50 text-teal-700'
      : value >= 70
        ? 'border-sky-200 bg-sky-50 text-sky-700'
        : value > 0
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-slate-200 bg-slate-50 text-slate-400';
  return (
    <span
      title={value > 0 ? `LLM 話題評分 ${value}／100` : '尚未評分'}
      className={cn(
        'inline-flex w-14 shrink-0 items-center justify-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-bold tabular-nums',
        tone,
      )}
    >
      {value > 0 ? (
        <>
          <span aria-hidden="true">✨</span>
          {value}
        </>
      ) : (
        <span aria-hidden="true">—</span>
      )}
    </span>
  );
}
