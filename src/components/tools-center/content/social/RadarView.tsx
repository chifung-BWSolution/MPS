/**
 * 內容熱點（設計書 §四 模組 3；執行清單 UX-12）
 *
 * 一線運營的實際任務是「今天寫哪一條」，所以列表要能一眼讀懂：
 *   - 左側不再是兩個看不懂的數字，而是 `🔥 強烈推薦` / `👍 值得寫` / `一般`；
 *   - 標題最多兩行＋兩行摘要預覽，點摘要可原地展開；
 *   - 主按鈕 `✨ 幫我寫稿`；寫完直接 `去審核稿件 →`（Toast 也可一鍵直達）。
 */

import { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { Eye, FileUp, Plus, RefreshCw, Search, Settings2, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { tagChipClass } from '@/lib/contentTags.ts';
import { formatZoneDateTime, HONG_KONG_TIME_ZONE } from '@/lib/contentFormat.ts';
import { useSocialWorkspace } from '@/hooks/useSocialWorkspace.ts';
import type { SocialDeskEvent, SocialDeskPost } from '@/hooks/useSocialDesk.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { GenerateSiteStyleMenu, usePrimaryGenerationSites } from './GenerateSiteStyleMenu';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { RadarCsvImportDialog } from './RadarCsvImportDialog';
import { QuickPasteHotspotDialog } from './QuickPasteHotspotDialog';
import { relativeFromNow } from './socialStatus';
import { SourceSettingsSheet } from './SourceSettingsSheet';
import { invokeContentFunction } from '@/lib/contentApi.ts';

type StatusFilter = 'all' | 'open' | 'used';
type SortBy = 'newest' | 'heat' | 'score';

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'open', label: '還沒寫' },
  { id: 'used', label: '已寫過' },
];

const SORT_OPTIONS: { id: SortBy; label: string }[] = [
  { id: 'newest', label: '最新' },
  { id: 'heat', label: '熱度' },
  { id: 'score', label: 'AI 評分' },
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

/** 熱度／AI 評分 → 一線運營看得懂的推薦等級 */
function recommendation(event: SocialDeskEvent): {
  label: string;
  tone: string;
  detail: string;
} {
  const heat = Math.round(event.heat);
  const score = Math.round(event.score);
  const detail = `熱度 ${heat} · AI 評分 ${score > 0 ? score : '尚未評分'}`;
  if (score >= 80 || heat >= 80) {
    return { label: '🔥 強烈推薦', tone: 'border-rose-200 bg-rose-50 text-rose-700', detail };
  }
  if (score >= 60 || heat >= 60) {
    return { label: '👍 值得寫', tone: 'border-amber-200 bg-amber-50 text-amber-800', detail };
  }
  return { label: '一般', tone: 'border-slate-200 bg-slate-50 text-slate-500', detail };
}

function sourceLabel(source: string): string {
  if (source === 'rss') return '系統收集';
  if (source === 'csv') return '批次匯入';
  if (source === 'hotlist') return '熱榜收集';
  return '手動貼上';
}

export function RadarView({ navigate }: ContentViewProps) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { data, loading, error, missingSchema, acting, refresh, createEvent, importEvents, generateNow } =
    useSocialWorkspace();
  const generationSites = usePrimaryGenerationSites();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('newest');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [matchByEvent, setMatchByEvent] = useState<Record<string, { score: number; status: string; reason: string | null }[]>>({});
  const [expandedSummary, setExpandedSummary] = useState<ReadonlySet<string>>(new Set());
  const [justGenerated, setJustGenerated] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void invokeContentFunction<{ matches: { event_id: string; score: number; status: string; reason: string | null }[] }>(
      'content-social',
      { action: 'list_event_matches', limit: 200 },
    ).then((result) => {
      if (cancelled) return;
      const next: Record<string, { score: number; status: string; reason: string | null }[]> = {};
      for (const match of result.matches ?? []) {
        const list = next[match.event_id] ?? [];
        list.push({ score: Number(match.score) || 0, status: match.status, reason: match.reason });
        next[match.event_id] = list;
      }
      setMatchByEvent(next);
    }).catch(() => {
      if (!cancelled) setMatchByEvent({});
    });
    return () => {
      cancelled = true;
    };
  }, [data?.events]);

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

  const openStudio = (postId: string) => navigate('social', 'studio', postId);

  const handleGenerate = async (event: SocialDeskEvent, siteIds?: readonly string[]) => {
    try {
      const result = await generateNow(event.id, undefined, siteIds);
      if (result.postId) {
        setJustGenerated((current) => ({ ...current, [event.id]: result.postId as string }));
      }
      if (result.duplicate) {
        toast.info('這條熱點與既有內容重複，已併入同一件事，不重複產稿');
        return;
      }
      if (result.created === 0) {
        toast.error('這次沒有產生分流包', {
          description:
            '所選主站底下沒有可承接的社媒分組、今日分組分流額度已滿，或站點受眾適配規則排除了這條熱點。可到「品牌與帳號」確認分組已綁定主站與帳號。',
          action: { label: '檢查分組', onClick: () => navigate('social', 'accounts') },
        });
        return;
      }
      toast.success(`已產生 ${result.created} 篇分流包`, {
        description: '主文與各分組分流已進入「審核工作室 · 待審核」。',
        action: result.postId
          ? { label: '立即去審核 →', onClick: () => openStudio(result.postId as string) }
          : { label: '去審核 →', onClick: () => navigate('social', 'studio') },
      });
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '寫稿失敗');
    }
  };

  const toggleSummary = (eventId: string) => {
    setExpandedSummary((current) => {
      const next = new Set(current);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });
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
          description="貼上一個標題，或等系統每小時自動收集；也可以匯入整批標題。"
          action={
            <Button size="sm" onClick={() => setPasteOpen(true)}>
              <Plus size={13} /> 貼上新熱點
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
          const recommendationMeta = recommendation(event);
          const busy = acting === `generate_now:${event.id}`;
          const generated = latestGeneratedPost(data?.posts ?? [], event.id);
          const generatedId = justGenerated[event.id] ?? generated?.id ?? null;
          const hasGenerated = Boolean(generatedId) || event.post_count > 0;
          const summary = (event.summary ?? '').trim();
          const summaryExpanded = expandedSummary.has(event.id);
          const cardStatus =
            generated?.status === 'changes_requested'
              ? { label: '需修改', tone: 'amber' as const }
              : generated?.status === 'published'
                ? { label: '已發佈', tone: 'teal-dark' as const }
                : hasGenerated
                  ? { label: '待審核', tone: 'amber' as const }
                  : { label: '還沒寫', tone: 'slate' as const };

          const openGenerated = () => {
            if (generatedId) openStudio(generatedId);
            else navigate('social', 'queue');
          };

          return (
            <li
              key={event.id}
              className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card transition-shadow hover:shadow-card-hover"
            >
              <div className="flex items-start gap-3">
                {/* 推薦等級（滑鼠移上才顯示詳細分數） */}
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className={cn(
                          'mt-0.5 inline-flex shrink-0 items-center rounded-md border px-2 py-1 text-[11px] font-bold',
                          recommendationMeta.tone,
                        )}
                      >
                        {recommendationMeta.label}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="text-[11px]">
                      {recommendationMeta.detail}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <p
                      className="line-clamp-2 min-w-0 flex-1 text-[14px] font-semibold leading-snug text-[#0d1a2d]"
                      title={event.title || '（未命名熱點）'}
                    >
                      {event.title || '（未命名熱點）'}
                    </p>
                    <ContentStatusPill label={cardStatus.label} tone={cardStatus.tone} className="shrink-0" />
                    {event.url ? <OriginalLinkButton url={event.url} /> : null}
                  </div>

                  {summary && (
                    <button
                      type="button"
                      onClick={() => toggleSummary(event.id)}
                      className="mt-1 block w-full text-left"
                      title={summaryExpanded ? '收起摘要' : '點一下展開完整摘要'}
                    >
                      <span
                        className={cn(
                          'text-[12px] leading-relaxed text-slate-600',
                          !summaryExpanded && 'line-clamp-2',
                        )}
                      >
                        {summary}
                      </span>
                    </button>
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="rounded border border-[rgba(13,26,45,0.08)] bg-slate-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-slate-500">
                      {sourceLabel(event.source)}
                    </span>
                    {event.matched_tags.length > 0 ? (
                      event.matched_tags.map((tag) => (
                        <span
                          key={tag}
                          className={cn(
                            'rounded-full border px-1.5 py-[1px] text-[10.5px] font-semibold',
                            tagChipClass(tag),
                          )}
                          title="熱點自動分類標籤（主站固定標籤池）"
                        >
                          {tag}
                        </span>
                      ))
                    ) : (
                      <span className="rounded-full border border-dashed border-slate-200 bg-white px-1.5 py-[1px] text-[10.5px] font-semibold text-slate-400">
                        待分類
                      </span>
                    )}
                    <span title={formatZoneDateTime(event.created_at, HONG_KONG_TIME_ZONE)}>
                      {relativeFromNow(event.created_at)}
                    </span>
                    {event.post_count > 0 && <span>已寫過 {event.post_count} 次</span>}
                    {(matchByEvent[event.id] ?? []).slice(0, 2).map((match) => (
                      <span key={`${match.status}-${match.score}`} title={match.reason ?? ''} className="text-teal-700">
                        {match.status === 'pending_confirm' ? '待確認' : match.status === 'rejected' ? '落選' : match.status === 'generated' || match.status === 'selected' ? '已入選' : '未匹配'} {Math.round(match.score)}分
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {hasGenerated && (
                    <Button
                      size="sm"
                      className="gap-1"
                      onClick={openGenerated}
                      title={generated ? `打開審核室：${generated.title}` : '到全部內容查看這批稿件'}
                    >
                      <Eye size={12} />
                      去審核稿件 →
                    </Button>
                  )}
                  <GenerateSiteStyleMenu
                    label={hasGenerated ? '再寫一篇' : '幫我寫稿'}
                    sites={generationSites}
                    busy={busy}
                    disabled={!!acting}
                    size="sm"
                    variant={hasGenerated ? 'outline' : 'default'}
                    className={cn('gap-1', hasGenerated && 'text-[11.5px]')}
                    icon={<Sparkles size={12} />}
                    onSelect={(siteId) => void handleGenerate(event, [siteId])}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-3">
      {isModern ? (
        <PageHero
          kicker="工具中心"
          title="內容熱點"
          description="系統每小時自動收集最新話題，也可以手動貼上你想寫的題目。"
        />
      ) : null}
      <div className={isModern ? 'm-toolbar flex flex-wrap items-center justify-end gap-2' : 'flex flex-wrap items-center justify-between gap-2'}>
        {isModern ? null : (
        <div>
          <h1 className="text-[17px] font-bold text-[#0d1a2d]">內容熱點</h1>
          <p className="text-[11.5px] text-muted-foreground">
            系統每小時自動收集最新話題，也可以手動貼上你想寫的題目。
          </p>
        </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setSourcesOpen(true)}>
            <Settings2 size={13} /> 來源設定
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setCsvOpen(true)}>
            <FileUp size={13} /> 批次匯入
          </Button>
          <Button size="sm" className="gap-1.5" onClick={() => setPasteOpen(true)}>
            <Plus size={13} /> 貼上新熱點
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
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜尋標題或摘要"
            className="h-8 bg-white pl-8 text-[12.5px]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-0.5">
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setStatusFilter(filter.id)}
              className={cn(
                'rounded px-2 py-1 text-[11.5px] font-semibold transition-colors',
                statusFilter === filter.id
                  ? 'bg-[#0d1a2d] text-white'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-0.5">
          <span className="px-1.5 text-[10.5px] font-semibold text-slate-400">排序</span>
          {SORT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setSortBy(option.id)}
              className={cn(
                'rounded px-2 py-1 text-[11.5px] font-semibold transition-colors',
                sortBy === option.id
                  ? 'bg-[#0d1a2d] text-white'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 text-[11.5px] text-muted-foreground">
          <span>共 {counts.total} 則</span>
          <span className="text-amber-700">還沒寫 {counts.open}</span>
          <span className="text-teal-700">已寫過 {counts.used}</span>
        </div>
      </div>

      {renderBody()}

      <SourceSettingsSheet open={sourcesOpen} onOpenChange={setSourcesOpen} />
      <QuickPasteHotspotDialog
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        busy={acting === 'create_event'}
        onSaveToLibrary={async (input) => {
          await importEvents([{ title: input.title, url: input.url ?? null, summary: input.summary ?? null }]);
        }}
        onGenerate={async (input, siteId) => {
          const created = await createEvent({ ...input, siteId });
          return { postId: created.postId };
        }}
        onOpenStudio={openStudio}
        onOpenAccounts={() => navigate('social', 'accounts')}
      />

      <RadarCsvImportDialog
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onImport={importEvents}
      />
    </div>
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
      className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[rgba(13,26,45,0.12)] text-slate-500 transition-colors hover:border-teal-300 hover:text-teal-700"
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
