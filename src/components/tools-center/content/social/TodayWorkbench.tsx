/**
 * 今日待辦：熱點全平台包與網站專文放在同一張工作台。
 * 審核、複製發佈、異常都從這裡進內容審核室，不再拆成兩個區。
 */

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCopy,
  Columns3,
  List,
  Loader2,
  Plus,
  Radar,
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
import { useContentArticles } from '@/hooks/useContentArticles';
import { useContentInbox } from '@/hooks/useContentInbox';
import { useContentPublishLogs } from '@/hooks/useContentPublishLogs';
import type { SocialDeskHook, SocialDeskPost, SocialDeskTarget } from '@/hooks/useSocialDesk';
import { ContentApiError, contentErrorMessage, invokeContentFunction } from '@/lib/contentApi.ts';
import { buildContentShellHash, type ContentShellRoute } from '@/lib/contentShell.ts';
import { ARTICLE_STATUS_LABEL } from '@/lib/contentState.ts';
import { socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import type { ContentNavigate } from '@/lib/contentNavigation.ts';
import type { ContentArticleListItem, ContentArticleStatus } from '@/lib/contentTypes.ts';
import { cn } from '@/lib/utils';
import { ArticleQueueView } from '../seo/ArticleQueueView';
import { QueueView } from './QueueView';
import { ContentEmptyState } from '../shell/ContentEmptyState';

type TodayTab = 'review' | 'publish' | 'issues' | 'all';

const REVIEW_POST = new Set(['pending_review', 'changes_requested']);
const PUBLISH_POST = new Set(['approved', 'scheduled', 'publishing']);
const REVIEW_ARTICLE = ['pending_review', 'changes_requested'] as const;
const ISSUE_ARTICLE = ['publish_failed', 'verify_failed'] as const;

function todayTab(value: string | null): TodayTab {
  if (value === 'publish' || value === 'issues' || value === 'all') return value;
  return 'review';
}

function articleStatusLabel(status: string): string {
  return ARTICLE_STATUS_LABEL[status as ContentArticleStatus] ?? status;
}

function platformChips(post: SocialDeskPost): string[] {
  const counts = new Map<string, number>();
  for (const target of post.targets) {
    const key = target.platform || 'other';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const chips = [...counts.entries()].map(([platform, count]) => {
    const label = socialPlatformLabel(platform);
    return count > 1 ? `${label} ×${count}` : label;
  });
  for (const article of post.site_articles) {
    chips.unshift(`官網·${article.channel_label || article.site_name}`);
  }
  return chips;
}

function groupTargets(targets: SocialDeskTarget[]): { platform: string; targets: SocialDeskTarget[] }[] {
  const buckets = new Map<string, SocialDeskTarget[]>();
  for (const target of targets) {
    const key = target.platform || 'other';
    const list = buckets.get(key);
    if (list) list.push(target);
    else buckets.set(key, [target]);
  }
  return [...buckets.entries()].map(([platform, rows]) => ({ platform, targets: rows }));
}

export function TodayWorkbench({
  shell,
  navigate,
  desk,
}: {
  shell: ContentShellRoute;
  navigate: ContentNavigate;
  desk: SocialDeskHook;
}) {
  const tab = todayTab(shell.tab);
  const seoOnly = shell.source === 'seo';
  const board = tab === 'all' && shell.view === 'board';
  const articleStatuses =
    tab === 'review' ? REVIEW_ARTICLE : tab === 'issues' ? ISSUE_ARTICLE : tab === 'publish' ? (['publishing'] as const) : null;

  const articles = useContentArticles({
    page: 1,
    siteId: seoOnly ? shell.id : null,
    statuses: articleStatuses,
  });
  const inbox = useContentInbox(true);
  const publishLogs = useContentPublishLogs();

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteUrl, setPasteUrl] = useState('');
  const [pasteSummary, setPasteSummary] = useState('');
  const [generateNow, setGenerateNow] = useState(true);
  const [publishPost, setPublishPost] = useState<SocialDeskPost | null>(null);
  const [publishUrls, setPublishUrls] = useState<Record<string, string>>({});

  const posts = desk.data?.posts ?? [];

  const reviewPosts = posts.filter((post) => REVIEW_POST.has(post.status));
  const publishPosts = posts.filter((post) => PUBLISH_POST.has(post.status));
  const failedPosts = posts.filter((post) => post.status === 'failed');

  const visibleArticles = articles.items;

  const openSocial = (postId: string) => navigate('social', 'studio', postId);
  const openArticle = (articleId: string) => navigate('seo', 'studio', articleId);

  const goTab = (next: TodayTab, view?: 'list' | 'board') => {
    const hash = buildContentShellHash({
      ...shell,
      page: 'today',
      tab: next,
      view: next === 'all' ? view ?? (shell.view === 'board' ? 'board' : 'list') : null,
      redirect: null,
    });
    if (window.location.hash !== hash) window.location.hash = hash;
  };

  const showCelebration =
    !desk.error &&
    tab !== 'issues' &&
    tab !== 'all' &&
    !desk.loading &&
    !articles.loading &&
    reviewPosts.length === 0 &&
    publishPosts.length === 0 &&
    visibleArticles.length === 0 &&
    articles.metrics.pendingReview === 0 &&
    articles.metrics.changesRequested === 0;

  const handlePaste = async () => {
    const title = pasteTitle.trim();
    if (title.length < 2) {
      toast.error('請填至少 2 個字的熱點標題');
      return;
    }
    try {
      if (!generateNow) {
        await invokeContentFunction('content-social', {
          action: 'import_events',
          events: [{ title, url: pasteUrl.trim() || null, summary: pasteSummary.trim() || null }],
        });
        await desk.refresh();
        toast.success('已加入內容熱點', { description: '還沒生成。要產稿時到內容熱點按「立即生成」。' });
      } else {
        const created = await desk.createEvent({
          title,
          url: pasteUrl.trim(),
          summary: pasteSummary.trim(),
        });
        toast.success('已加入，並開始產生內容');
        if (created.postId) {
          navigate('social', 'studio', created.postId);
        }
      }
      setPasteOpen(false);
      setPasteTitle('');
      setPasteUrl('');
      setPasteSummary('');
    } catch (thrown) {
      if (thrown instanceof ContentApiError && thrown.code === 'no_accounts') {
        toast.error('請先到賬號分組建立組與社媒賬號', {
          action: { label: '去賬號分組', onClick: () => navigate('social', 'accounts') },
        });
        return;
      }
      toast.error(contentErrorMessage(thrown) || '加入熱點失敗');
    }
  };

  const copyText = async (text: string) => {
    if (!text.trim()) {
      toast.error('這則還沒有文案');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success('已複製文案');
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '複製失敗');
    }
  };

  const confirmPublished = async (target: SocialDeskTarget) => {
    if (!publishPost) return;
    try {
      await desk.markPublished(publishPost.id, target.id, publishUrls[target.id] || '');
      toast.success(`已記下 ${socialPlatformLabel(target.platform)} 發佈`);
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '標記失敗');
    }
  };

  const retryArticle = async (articleId: string) => {
    try {
      await publishLogs.retry(articleId);
      toast.success('已送出重試');
      await articles.refresh();
    } catch (thrown) {
      toast.error(contentErrorMessage(thrown) || '重試失敗');
    }
  };

  const tabButton = (id: TodayTab, label: string, count: number | null, dim = false) => {
    const active = tab === id;
    return (
      <button
        type="button"
        onClick={() => goTab(id)}
        className={cn(
          'inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors',
          active ? 'bg-[#0d1a2d] text-white' : 'text-slate-600 hover:bg-slate-50',
          dim && !active && 'opacity-50',
        )}
      >
        {label}
        {count != null && (
          <span
            className={cn(
              'rounded px-1.5 py-0.5 text-[11px] font-bold',
              active ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-600',
            )}
          >
            {count}
          </span>
        )}
      </button>
    );
  };

  const postCards = (rows: SocialDeskPost[], mode: 'review' | 'publish' | 'issues') =>
    rows.map((post) => {
      const action =
        mode === 'review' && !REVIEW_POST.has(post.status)
          ? PUBLISH_POST.has(post.status)
            ? 'publish'
            : post.status === 'failed'
              ? 'issues'
              : 'view'
          : mode;
      return (
      <article
        key={post.id}
        className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10.5px] font-bold text-teal-700">
                熱點全平台
              </span>
              {post.group_name && (
                <span className="text-[11.5px] font-medium text-slate-500">{post.group_name}</span>
              )}
            </div>
            <h3 className="truncate text-[15px] font-bold text-[#0d1a2d]">{post.title || '未命名內容'}</h3>
            <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
              來源熱點：{post.event_title || '—'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {platformChips(post).map((chip) => (
                <span
                  key={chip}
                  className="rounded border border-[rgba(13,26,45,0.08)] bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
          {action === 'review' && (
            <Button size="sm" className="gap-1" onClick={() => openSocial(post.id)}>
              開始審核 <ArrowRight size={13} />
            </Button>
          )}
          {action === 'view' && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => openSocial(post.id)}>
              查看內容 <ArrowRight size={13} />
            </Button>
          )}
          {action === 'publish' && (
            <Button
              size="sm"
              className="gap-1"
              onClick={() => {
                setPublishPost(post);
                setPublishUrls({});
              }}
            >
              去複製與發佈 <ArrowRight size={13} />
            </Button>
          )}
          {action === 'issues' && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => openSocial(post.id)}>
              去處理 <ArrowRight size={13} />
            </Button>
          )}
        </div>
        {action === 'issues' && (
          <p className="mt-2 text-[12.5px] text-rose-700">這批發佈失敗了。打開審核室可以改稿後再送出。</p>
        )}
      </article>
    );
    });

  const articleCards = (rows: ContentArticleListItem[], mode: 'review' | 'publish' | 'issues') =>
    rows.map((item) => {
      const name = item.site?.website_name || '官網';
      const keyword = item.keyword?.keyword;
      return (
        <article
          key={item.article.id}
          className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10.5px] font-bold text-blue-700">
                  網站專文
                </span>
                <span className="text-[11.5px] font-medium text-slate-500">{name}</span>
              </div>
              <h3 className="truncate text-[15px] font-bold text-[#0d1a2d]">{item.article.title || '未命名文章'}</h3>
              <p className="mt-0.5 truncate text-[12.5px] text-muted-foreground">
                {keyword ? `關鍵字：${keyword}` : articleStatusLabel(item.article.status)}
              </p>
            </div>
            {mode === 'review' && (item.article.status === 'pending_review' || item.article.status === 'changes_requested') && (
              <Button size="sm" className="gap-1" onClick={() => openArticle(item.article.id)}>
                開始審核 <ArrowRight size={13} />
              </Button>
            )}
            {mode === 'review' && item.article.status !== 'pending_review' && item.article.status !== 'changes_requested' && (
              <Button size="sm" variant="outline" className="gap-1" onClick={() => openArticle(item.article.id)}>
                查看內容 <ArrowRight size={13} />
              </Button>
            )}
            {mode === 'publish' && (
              <Button size="sm" className="gap-1" onClick={() => openArticle(item.article.id)}>
                去複製與發佈 <ArrowRight size={13} />
              </Button>
            )}
            {mode === 'issues' && (
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={publishLogs.actingArticleId === item.article.id}
                  onClick={() => void retryArticle(item.article.id)}
                >
                  一鍵重試
                </Button>
                <Button size="sm" className="gap-1" onClick={() => openArticle(item.article.id)}>
                  去處理
                </Button>
              </div>
            )}
          </div>
          {mode === 'issues' && (
            <p className="mt-2 text-[12.5px] text-rose-700">
              {item.article.reason?.trim() || `${name} 這篇文章沒有發出去。可以重試，或打開內容看哪裡要改。`}
            </p>
          )}
        </article>
      );
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
          {tabButton('review', '待審核', reviewPosts.length + inbox.counts.pendingReview)}
          {tabButton('publish', '待我發佈', publishPosts.length + inbox.counts.manualPending)}
          {tabButton(
            'issues',
            '異常處理',
            failedPosts.length + inbox.counts.failed + inbox.counts.missingKeywords,
            failedPosts.length + inbox.counts.failed + inbox.counts.missingKeywords === 0,
          )}
          {tabButton('all', '全部內容', null)}
        </div>
        <Button size="sm" className="gap-1" onClick={() => setPasteOpen(true)}>
          <Plus size={13} /> 貼上新熱點
        </Button>
      </div>

      {tab === 'all' && (
        <div className="flex justify-end">
          <div className="inline-flex rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card">
            <button
              type="button"
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-semibold',
                !board ? 'bg-[#0d1a2d] text-white' : 'text-slate-500',
              )}
              onClick={() => goTab('all', 'list')}
            >
              <List size={12} /> 清單模式
            </button>
            <button
              type="button"
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[12px] font-semibold',
                board ? 'bg-[#0d1a2d] text-white' : 'text-slate-500',
              )}
              onClick={() => goTab('all', 'board')}
            >
              <Columns3 size={12} /> 看板模式
            </button>
          </div>
        </div>
      )}

      {desk.error && (
        <ContentEmptyState
          icon={AlertTriangle}
          tone="error"
          title="待辦暫時讀不到"
          description={desk.error}
          action={
            <Button size="sm" variant="outline" onClick={() => void desk.refresh()}>
              重新整理
            </Button>
          }
        />
      )}

      {showCelebration && (
        <ContentEmptyState
          title="今天的工作都處理完了"
          description="可以去內容熱點看看有沒有新題材。"
          action={
            <Button size="sm" className="gap-1" onClick={() => navigate('social', 'radar')}>
              <Radar size={13} /> 去逛內容熱點
            </Button>
          }
        />
      )}

      {board && <QueueView route={{ zone: 'social', page: 'queue', id: null, focus: null }} navigate={navigate} />}

      {tab === 'all' && !board && seoOnly && (
        <ArticleQueueView
          route={{ zone: 'seo', page: 'articles', id: shell.id, focus: shell.focus }}
          navigate={navigate}
        />
      )}

      {!board && !(tab === 'all' && seoOnly) && !showCelebration && (
        <div className="space-y-2">
          {(desk.loading || articles.loading) && posts.length === 0 && articles.items.length === 0 && (
            <div className="h-28 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          )}
          {tab === 'review' && !seoOnly && postCards(reviewPosts, 'review')}
          {tab === 'publish' && !seoOnly && postCards(publishPosts, 'publish')}
          {tab === 'issues' && !seoOnly && postCards(failedPosts, 'issues')}
          {tab !== 'all' && articleCards(visibleArticles, tab === 'publish' ? 'publish' : tab === 'issues' ? 'issues' : 'review')}
          {tab === 'all' && !seoOnly && (
            <>
              {postCards(
                posts.filter((post) => post.status !== 'cancelled'),
                'review',
              )}
              {articleCards(visibleArticles, 'review')}
            </>
          )}
          {tab === 'issues' && (
            <button
              type="button"
              onClick={() => navigate('seo', 'plan', null, 'missing')}
              className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-left"
            >
              <span className="text-[13px] font-semibold text-amber-900">有排程格還沒選關鍵字</span>
              <span className="text-[12.5px] font-semibold text-amber-800">去補關鍵字 →</span>
            </button>
          )}
          {tab === 'publish' && (
            <div className="flex justify-end">
              <Button
              size="sm"
              variant="outline"
              onClick={() => {
                window.location.hash = buildContentShellHash({
                  ...shell,
                  page: 'calendar',
                  tab: 'logs',
                  view: null,
                  source: null,
                  action: null,
                  type: null,
                  id: null,
                  focus: null,
                  redirect: null,
                });
              }}
            >
              查看發佈紀錄
            </Button>
            </div>
          )}
        </div>
      )}

      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>貼上新熱點</DialogTitle>
            <DialogDescription>貼上標題即可。勾選立即生成後，會直接產出待審內容。</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={pasteTitle} onChange={(event) => setPasteTitle(event.target.value)} placeholder="熱點標題" />
            <Input value={pasteUrl} onChange={(event) => setPasteUrl(event.target.value)} placeholder="來源網址（可空白）" />
            <Textarea value={pasteSummary} onChange={(event) => setPasteSummary(event.target.value)} placeholder="補充一句話（可空白）" rows={3} />
            <label className="flex items-center gap-2 text-[13px] text-slate-600">
              <input type="checkbox" checked={generateNow} onChange={(event) => setGenerateNow(event.target.checked)} />
              立即生成
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasteOpen(false)}>取消</Button>
            <Button onClick={() => void handlePaste()} disabled={desk.acting === 'create_event'}>
              {desk.acting === 'create_event' && <Loader2 size={13} className="animate-spin" />}
              加入
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(publishPost)} onOpenChange={(open) => !open && setPublishPost(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>複製文案並標記已發佈</DialogTitle>
            <DialogDescription>{publishPost?.title}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-3 overflow-y-auto">
            {publishPost && groupTargets(publishPost.targets).map((group) => (
              <section key={group.platform} className="rounded-lg border border-[rgba(13,26,45,0.08)] p-3">
                <h4 className="text-[13px] font-bold text-[#0d1a2d]">{socialPlatformLabel(group.platform)}</h4>
                <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-600">
                  {group.targets[0]?.copy_text || '尚未有文案'}
                </p>
                <div className="mt-2 space-y-2">
                  {group.targets.map((target) => (
                    <div key={target.id} className="flex flex-wrap items-center gap-2">
                      <span className="text-[12px] text-slate-500">@{target.handle || target.display_name || '帳號'}</span>
                      <Button size="sm" variant="outline" className="h-7 gap-1" onClick={() => void copyText(target.copy_text)}>
                        <ClipboardCopy size={12} /> 一鍵複製文案
                      </Button>
                      <Input
                        className="h-7 min-w-[180px] flex-1 text-[12px]"
                        placeholder="貼上已發網址"
                        value={publishUrls[target.id] ?? target.published_url ?? ''}
                        onChange={(event) => setPublishUrls((current) => ({ ...current, [target.id]: event.target.value }))}
                      />
                      <Button size="sm" className="h-7 gap-1" onClick={() => void confirmPublished(target)}>
                        <Check size={12} /> 我已發佈
                      </Button>
                    </div>
                  ))}
                </div>
              </section>
            ))}
            {publishPost && publishPost.targets.length === 0 && (
              <p className="text-[13px] text-slate-500">這批還沒有社媒賬號。可以先打開審核室看官網長文。</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
