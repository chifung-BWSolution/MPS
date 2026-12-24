/**
 * 發佈回執（M1-22、M3-11、M3-12、PRD §9.3.4–9.3.5、§12）
 *
 * 兩個分頁：
 *   1. 待回填：手動模式（publish_mode = manual）到點後產出內容包、等人工貼上並回填 live URL
 *   2. 回執紀錄：content_publish_logs（append-only，前端只讀）
 *
 * 其他重點：
 *   - 失敗文章（publish_failed / verify_failed）可重試（Edge Function content-publish retry）
 *   - 回執表格可展開「稽核」：request / response JSON、actor_id、idempotency_key
 *   - 篩選：站點、動作、結果；分頁（前端分頁，後端最多取 500 筆）
 *   - 時間一律 formatZoneDateTime(iso, 站點時區)
 */

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  DatabaseZap,
  Download,
  ExternalLink,
  FileClock,
  Loader2,
  Package,
  RefreshCw,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import type { ContentPublishAction, ContentPublishLog } from '@/lib/contentTypes.ts';
import { can } from '@/lib/contentPermissions.ts';
import { formatZoneDateTime } from '@/lib/contentFormat.ts';
import {
  articleScheduleLabel,
  useContentPublishLogs,
} from '@/hooks/useContentPublishLogs';
import type { ContentPublishArticleItem } from '@/hooks/useContentPublishLogs';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ContentEmptyState } from '../shell/ContentEmptyState';
import { ContentStatusPill } from '../shell/ContentStatusPill';
import { SiteSelect } from '../shared/SiteSelect';

type PublishLogTab = 'pending' | 'logs';

const LOG_PAGE_SIZE = 15;
const DAY_MS = 86_400_000;

type ResultFilter = 'all' | 'success' | 'failure';

const ACTION_LABEL: Record<string, string> = {
  package: '產生內容包',
  manual_done: '回填上線',
  publish: '發布',
  retry: '重試',
  verify: '上線驗證',
  approve: '批准',
  reject: '駁回',
  confirm: '確認排程',
  schedule: '排程',
  restore: '還原版本',
  delete: '遠端刪除',
};

const ACTION_OPTIONS: ContentPublishAction[] = [
  'package',
  'publish',
  'manual_done',
  'retry',
  'verify',
  'approve',
  'reject',
  'confirm',
  'schedule',
  'restore',
  'delete',
];

function actionLabel(action: string | null | undefined): string {
  if (!action) return '—';
  return ACTION_LABEL[action] ?? action;
}

function prettyJson(value: unknown): string {
  if (value == null) return '{}';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function readStringField(source: unknown, keys: readonly string[]): string | null {
  if (!source || typeof source !== 'object') return null;
  const record = source as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** 失敗原因：優先 response.error／message，其次 request.reason，最後 HTTP 狀態 */
function logFailureReason(log: ContentPublishLog): string | null {
  const fromResponse = readStringField(log.response, [
    'error',
    'error_message',
    'message',
    'reason',
    'detail',
  ]);
  if (fromResponse) return fromResponse;
  const fromRequest = readStringField(log.request, ['reason', 'error', 'message']);
  if (fromRequest) return fromRequest;
  if (typeof log.http_status === 'number' && log.http_status >= 400) {
    return `HTTP ${log.http_status}`;
  }
  const response = (log.response ?? {}) as Record<string, unknown>;
  if (response.ok === false) return '回應 ok = false（未附錯誤訊息）';
  return null;
}

/** 成功的判定：沒有 HTTP 錯誤、response.ok 不是 false、且沒有錯誤字串 */
function logSucceeded(log: ContentPublishLog): boolean {
  if (typeof log.http_status === 'number' && log.http_status >= 400) return false;
  if ((log.response as Record<string, unknown> | null)?.ok === false) return false;
  return logFailureReason(log) == null;
}

/**
 * 重試次數：
 *   1. 優先讀 Edge Function 寫入的 attempts／retry_count（不同實作欄位名可能不同）
 *   2. 找不到就退回「同一篇文章的 retry 回執數」（append-only 資料可如實數出來）
 */
function readRetryCount(log: ContentPublishLog, allLogs: readonly ContentPublishLog[]): number | null {
  for (const source of [log.response, log.request]) {
    if (!source || typeof source !== 'object') continue;
    const record = source as Record<string, unknown>;
    for (const key of ['attempts', 'attempt', 'retry_count', 'retries', 'retryCount']) {
      const value = record[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
    }
  }
  if (log.article_id && log.action !== 'retry') {
    const retryLogs = allLogs.filter(
      (candidate) => candidate.article_id === log.article_id && candidate.action === 'retry',
    ).length;
    if (retryLogs > 0) return retryLogs;
  }
  return null;
}

export function PublishLogView({
  navigate,
  initialTab = 'pending',
}: ContentViewProps & { initialTab?: PublishLogTab }) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { systemUser } = useAuth();
  const role = systemUser?.role ?? null;
  const canWrite = can({ role }, 'write');
  const canApprove = can({ role }, 'approve');

  const {
    logs,
    pendingItems,
    failedItems,
    loading,
    error,
    missingSchema,
    refresh,
    retry,
    manualDone,
    buildPackage,
    signPackageUrl,
    actingArticleId,
  } = useContentPublishLogs();

  const [tab, setTab] = useState<PublishLogTab>(initialTab);
  /** 只有明確要求「待我發佈」的舊路由才保留二層頁籤（排期頁進來是純紀錄） */
  const showPendingTab = initialTab === 'pending';
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState<'all' | ContentPublishAction>('all');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all');
  const [page, setPage] = useState(1);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [signingArticleId, setSigningArticleId] = useState<string | null>(null);
  const [buildingArticleId, setBuildingArticleId] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [selectedSiteId, actionFilter, resultFilter]);

  const filteredLogs = useMemo(
    () =>
      logs.filter((log) => {
        if (selectedSiteId && log.site_id !== selectedSiteId) return false;
        if (actionFilter !== 'all' && log.action !== actionFilter) return false;
        if (resultFilter === 'success' && !logSucceeded(log)) return false;
        if (resultFilter === 'failure' && logSucceeded(log)) return false;
        return true;
      }),
    [actionFilter, logs, resultFilter, selectedSiteId],
  );

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / LOG_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageLogs = filteredLogs.slice(
    (currentPage - 1) * LOG_PAGE_SIZE,
    currentPage * LOG_PAGE_SIZE,
  );

  const success24h = useMemo(
    () =>
      logs.filter(
        (log) => Date.now() - new Date(log.created_at).getTime() <= DAY_MS && logSucceeded(log),
      ).length,
    [logs],
  );

  const failureReasonOf = useCallback(
    (item: ContentPublishArticleItem): string | null => {
      const latestFailure = logs.find(
        (log) => log.article_id === item.article.id && !logSucceeded(log),
      );
      return (
        item.article.reason ||
        (latestFailure ? logFailureReason(latestFailure) : null) ||
        null
      );
    },
    [logs],
  );

  const handleDownloadPackage = useCallback(
    async (item: ContentPublishArticleItem) => {
      const packagePath = item.article.package_path;
      if (!packagePath) {
        toast.error('這篇文章還沒有內容包，請等發布工作產生。');
        return;
      }
      setSigningArticleId(item.article.id);
      try {
        const signedUrl = await signPackageUrl(packagePath);
        window.open(signedUrl, '_blank', 'noopener,noreferrer');
        toast.success('已產生內容包下載連結（1 小時內有效）');
      } catch (thrown) {
        toast.error(thrown instanceof Error ? thrown.message : '無法下載內容包');
      } finally {
        setSigningArticleId(null);
      }
    },
    [signPackageUrl],
  );

  const handleBuildPackage = useCallback(
    async (item: ContentPublishArticleItem) => {
      if (!canApprove) {
        toast.error('沒有產生內容包的權限', {
          description: '產生內容包屬於 approve 權限：需要總編輯或管理層。',
        });
        return;
      }
      setBuildingArticleId(item.article.id);
      try {
        const result = await buildPackage(item.article.id);
        toast.success('內容包已產生', {
          description: `${result.filename} · 連結 1 小時內有效`,
        });
        if (result.signed_url) {
          window.open(result.signed_url, '_blank', 'noopener,noreferrer');
        }
      } catch (thrown) {
        toast.error(thrown instanceof Error ? thrown.message : '產生內容包失敗');
      } finally {
        setBuildingArticleId(null);
      }
    },
    [buildPackage, canApprove],
  );

  const handleManualDone = useCallback(    async (item: ContentPublishArticleItem) => {
      const articleId = item.article.id;
      const liveUrl = (urlDrafts[articleId] ?? '').trim();
      if (!liveUrl) {
        toast.error('請先貼上這篇文章的上線 URL。');
        return;
      }
      try {
        await manualDone(articleId, liveUrl);
        setUrlDrafts((drafts) => {
          const next = { ...drafts };
          delete next[articleId];
          return next;
        });
        toast.success('已回填上線 URL，狀態更新為「已手動上線」（manual_done）');
      } catch (thrown) {
        toast.error(thrown instanceof Error ? thrown.message : '回填失敗');
      }
    },
    [manualDone, urlDrafts],
  );

  const handleRetry = useCallback(
    async (item: ContentPublishArticleItem) => {
      try {
        await retry(item.article.id);
        toast.success('已重新排入發布佇列，稍後重新整理可看結果。');
      } catch (thrown) {
        toast.error(thrown instanceof Error ? thrown.message : '重試失敗');
      }
    },
    [retry],
  );


  const renderPendingTab = () => {
    if (loading) {
      return (
        <div className="space-y-2" aria-busy="true" aria-label="載入待回填清單">
          <div className="h-28 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          <div className="h-28 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        </div>
      );
    }

    if (pendingItems.length === 0 && failedItems.length === 0) {
      return (
        <ContentEmptyState
          icon={CheckCircle2}
          title="沒有待回填的文章"
          description="手動複製發佈的網站文章到點、內容包產生後會出現在這裡。貼上官網後回填網址，狀態即轉為「已手動發佈」；自動發佈的站點不需要回填。"
          action={
            <Button size="sm" variant="outline" onClick={() => navigate('seo', 'articles')}>
              前往網站文章
            </Button>
          }
        />
      );
    }

    return (
      <div className="space-y-4">
        {pendingItems.length === 0 ? (
          <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 text-[12px] text-muted-foreground shadow-card">
            目前沒有待回填的文章；下方是發布／驗證失敗、需要處理的項目。
          </div>
        ) : (
          <div className="space-y-2">
            {pendingItems.map((item) => (
              <PendingManualCard
                key={item.article.id}
                item={item}
                canWrite={canWrite}
                acting={actingArticleId === item.article.id}
                signing={signingArticleId === item.article.id}
                building={buildingArticleId === item.article.id}
                canApprove={canApprove}
                urlDraft={urlDrafts[item.article.id] ?? ''}
                onUrlDraftChange={(value) =>
                  setUrlDrafts((drafts) => ({ ...drafts, [item.article.id]: value }))
                }
                onDownload={() => void handleDownloadPackage(item)}
                onBuildPackage={() => void handleBuildPackage(item)}
                onSubmit={() => void handleManualDone(item)}
                onOpenStudio={() => navigate('seo', 'studio', item.article.id)}
              />
            ))}
          </div>
        )}

        {failedItems.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="text-rose-600" />
              <h3 className="text-[13px] font-semibold text-[#0d1a2d]">失敗待處理</h3>
              <span className="text-[12px] text-muted-foreground">
                {failedItems.length} 篇，重試會重新排入發布佇列
              </span>
            </div>
            {failedItems.map((item) => (
              <FailedArticleCard
                key={item.article.id}
                item={item}
                failureReason={failureReasonOf(item)}
                canApprove={canApprove}
                acting={actingArticleId === item.article.id}
                onRetry={() => void handleRetry(item)}
                onOpenStudio={() => navigate('seo', 'studio', item.article.id)}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderLogsTab = () => {
    if (loading) {
      return (
        <div className="space-y-2" aria-busy="true" aria-label="載入回執紀錄">
          <div className="h-10 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
          <div className="h-72 animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card" />
        </div>
      );
    }

    if (logs.length === 0) {
      return (
        <ContentEmptyState
          icon={FileClock}
          title="還沒有發佈紀錄"
          description="批准、發佈、內容包、回填、驗證等動作發生後，都會自動記在這裡。"
        />
      );
    }

    return (
      <div className="space-y-2.5">
        <div className="page-filter-controls flex flex-wrap items-center gap-2">
          <SiteSelect
            value={selectedSiteId}
            onChange={setSelectedSiteId}
            allowAll
            placeholder="全部站點"
            className="w-[200px]"
          />
          <Select
            value={resultFilter}
            onValueChange={(value) => setResultFilter(value as ResultFilter)}
          >
            <SelectTrigger className="h-8 w-[140px] bg-white text-[12px]">
              <SelectValue placeholder="結果" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部結果</SelectItem>
              <SelectItem value="success">成功</SelectItem>
              <SelectItem value="failure">失敗</SelectItem>
            </SelectContent>
          </Select>
          {canApprove && (
            <Select
              value={actionFilter}
              onValueChange={(value) => setActionFilter(value as 'all' | ContentPublishAction)}
            >
              <SelectTrigger className="h-8 w-[150px] bg-white text-[12px]">
                <SelectValue placeholder="動作" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部動作</SelectItem>
                {ACTION_OPTIONS.map((action) => (
                  <SelectItem key={action} value={action}>
                    {actionLabel(action)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <span className="text-[11.5px] text-muted-foreground">
            第 {currentPage}／{totalPages} 頁
          </span>
          <Button size="sm" variant="ghost" className="ml-auto h-8 gap-1 text-[11.5px]" onClick={() => void refresh()}>
            <RefreshCw size={12} />
            重新整理
          </Button>
        </div>
        <PageFilterResultBar
          filteredCount={filteredLogs.length}
          totalCount={logs.length}
          onReset={() => {
            setSelectedSiteId(null);
            setActionFilter('all');
            setResultFilter('all');
          }}
        />

        <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-[12px]">
              <thead className="bg-slate-50/80 text-[11px] text-muted-foreground">
                <tr>
                  <th className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2 text-left font-medium">時間</th>
                  <th className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2 text-left font-medium">內容標題</th>
                  <th className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2 text-left font-medium">發佈管道／站點</th>
                  <th className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2 text-left font-medium">結果</th>
                  <th className="border-b border-[rgba(13,26,45,0.06)] px-3 py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {pageLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-muted-foreground">
                      沒有符合條件的紀錄。
                    </td>
                  </tr>
                ) : (
                  pageLogs.map((log) => {
                    const expanded = expandedLogId === log.id;
                    const failureReason = logFailureReason(log);
                    const succeeded = logSucceeded(log);
                    const retryCount = readRetryCount(log, logs);
                    const busy = actingArticleId === log.article_id;
                    return (
                      <Fragment key={log.id}>
                        <tr className={cn('border-t border-slate-100 align-top', expanded && 'bg-slate-50/70')}>
                          <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                            {formatZoneDateTime(log.created_at, log.siteTimezone)}
                          </td>
                          <td className="max-w-[280px] px-3 py-2">
                            {log.article_id ? (
                              <button
                                type="button"
                                onClick={() => navigate('seo', 'studio', log.article_id as string)}
                                className="line-clamp-2 text-left font-medium text-teal-800 underline decoration-teal-200 underline-offset-2 hover:text-teal-900"
                                title="打開這篇文章的審核室"
                              >
                                {log.articleTitle || '（未命名文章）'}
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                            <span className="mt-0.5 block text-[10.5px] text-slate-400">
                              {actionLabel(log.action)}
                            </span>
                          </td>
                          <td className="max-w-[180px] px-3 py-2">
                            <span className="block truncate text-slate-700">
                              {log.siteName ?? log.site_id ?? '—'}
                            </span>
                            {log.url ? (
                              <a
                                href={log.url}
                                target="_blank"
                                rel="noreferrer noopener"
                                className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] text-teal-700 hover:underline"
                                title={log.url}
                              >
                                看已發佈的頁面 <ExternalLink size={9} />
                              </a>
                            ) : null}
                          </td>
                          <td className="max-w-[280px] px-3 py-2">
                            {succeeded ? (
                              <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-emerald-700">
                                <CheckCircle2 size={12} /> 發佈成功
                              </span>
                            ) : (
                              <span className="inline-flex items-start gap-1 text-[11.5px] font-semibold text-rose-700">
                                <XCircle size={12} className="mt-[1px] shrink-0" />
                                <span className="line-clamp-2" title={failureReason ?? undefined}>
                                  發佈失敗：{failureReason || '沒有留下原因'}
                                </span>
                              </span>
                            )}
                            {retryCount != null && retryCount > 0 && (
                              <span className="mt-0.5 block text-[10.5px] text-slate-400">
                                已重試 {retryCount} 次
                              </span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {log.url && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 gap-1 px-1.5 text-[10.5px]"
                                  asChild
                                >
                                  <a href={log.url} target="_blank" rel="noreferrer noopener">
                                    開啟網頁 <ExternalLink size={10} />
                                  </a>
                                </Button>
                              )}
                              {!succeeded && log.article_id && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 gap-1 px-1.5 text-[10.5px]"
                                  disabled={busy}
                                  onClick={() => {
                                    void (async () => {
                                      try {
                                        await retry(log.article_id as string);
                                        toast.success('已重新排入發佈佇列');
                                      } catch (thrown) {
                                        toast.error(
                                          thrown instanceof Error ? thrown.message : '重試失敗',
                                        );
                                      }
                                    })();
                                  }}
                                >
                                  {busy ? (
                                    <Loader2 size={10} className="animate-spin" />
                                  ) : (
                                    <RotateCcw size={10} />
                                  )}
                                  一鍵重試
                                </Button>
                              )}
                              {canApprove && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-6 gap-0.5 px-1.5 text-[10px] text-slate-400 hover:text-slate-600"
                                  onClick={() => setExpandedLogId(expanded ? null : log.id)}
                                  title="技術人員查錯用"
                                >
                                  {expanded ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                                  技術日誌
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {expanded && canApprove && (
                          <tr className="border-t border-slate-100 bg-slate-50/70">
                            <td colSpan={5} className="px-3 py-3">
                              <div className="grid gap-3 lg:grid-cols-2">
                                <div>
                                  <div className="mb-1 text-[11px] font-semibold text-slate-700">
                                    送出內容（request）
                                  </div>
                                  <pre className="max-h-52 overflow-auto rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] leading-relaxed text-slate-700">
                                    {prettyJson(log.request)}
                                  </pre>
                                </div>
                                <div>
                                  <div className="mb-1 text-[11px] font-semibold text-slate-700">
                                    站點回應（response）
                                  </div>
                                  <pre className="max-h-52 overflow-auto rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] leading-relaxed text-slate-700">
                                    {prettyJson(log.response)}
                                  </pre>
                                </div>
                                <div className="grid grid-cols-1 gap-1 text-[11px] text-slate-600 sm:grid-cols-2 lg:col-span-2">
                                  <div className="truncate">
                                    HTTP 狀態：<span className="font-mono">{log.http_status ?? '—'}</span>
                                  </div>
                                  <div className="truncate">
                                    耗時：<span className="font-mono">{log.duration_ms == null ? '—' : `${log.duration_ms} ms`}</span>
                                  </div>
                                  <div className="truncate">
                                    站點文章 id：<span className="font-mono">{log.external_id ?? '—'}</span>
                                  </div>
                                  <div className="truncate">
                                    操作者：<span className="font-mono">{log.actor_id ?? '—'}</span>
                                  </div>
                                  <div className="truncate">
                                    冪等鍵：<span className="font-mono">{log.idempotency_key ?? '—'}</span>
                                  </div>
                                  <div className="truncate">
                                    紀錄 id：<span className="font-mono">{log.id}</span>
                                  </div>
                                  <div className="truncate">
                                    article_id：<span className="font-mono">{log.article_id ?? '—'}</span>
                                  </div>
                                  <div className="truncate">
                                    site_id：<span className="font-mono">{log.site_id ?? '—'}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 text-[11.5px] text-muted-foreground">
            <span>紀錄只供查閱，不會被修改。</span>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={currentPage <= 1}
                onClick={() => setPage((previous) => Math.max(1, previous - 1))}
              >
                <ChevronLeft size={13} />
                上一頁
              </Button>
              <span className="px-1 tabular-nums">
                {currentPage}／{totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((previous) => Math.min(totalPages, previous + 1))}
              >
                下一頁
                <ChevronRight size={13} />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderBody = () => {
    if (missingSchema) {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description="發佈紀錄需要的資料表還沒建立。請先執行 migration 後重新載入。"
        />
      );
    }

    if (error) {
      return (
        <ContentEmptyState
          icon={AlertOctagon}
          tone="error"
          title="發佈紀錄載入失敗"
          description={error}
          action={
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              <RefreshCw size={13} />
              重新載入
            </Button>
          }
        />
      );
    }

    // 只有明確要求「待我發佈」的舊路由才保留二層頁籤；排期頁進來直接是純紀錄
    if (!showPendingTab) {
      return (
        <div className="space-y-2">
          <p className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-3 py-1.5 text-[11.5px] text-muted-foreground shadow-card">
            這裡是每一筆發佈的流水帳。要處理「待我發佈」的內容，請到「今日待辦」用發佈助手。
          </p>
          {renderLogsTab()}
        </div>
      );
    }

    return (
      <Tabs value={tab} onValueChange={(value) => setTab(value as 'pending' | 'logs')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="pending" className="gap-1.5">
              待我發佈
              <span
                className={cn(
                  'rounded-full px-1.5 text-[10px] font-semibold',
                  pendingItems.length > 0
                    ? 'bg-blue-100 text-blue-700'
                    : 'bg-slate-100 text-slate-500',
                )}
              >
                {pendingItems.length}
              </span>
              {failedItems.length > 0 && (
                <span className="rounded-full bg-rose-100 px-1.5 text-[10px] font-semibold text-rose-700">
                  失敗 {failedItems.length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5">
              發佈紀錄
              <span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-semibold text-slate-500">
                {logs.length}
              </span>
            </TabsTrigger>
          </TabsList>
          <p className="text-[11px] text-muted-foreground">
            展開任一列看詳細；技術日誌只有管理層看得到。
          </p>
        </div>
        <TabsContent value="pending">{renderPendingTab()}</TabsContent>
        <TabsContent value="logs">{renderLogsTab()}</TabsContent>
      </Tabs>
    );
  };

  return (
    <div className="space-y-3">
      <PageHeader
        kicker="工具中心"
        title="發佈紀錄"
        description="每一篇文章什麼時候發、發到哪裡、成功還是失敗，都在這裡。"
      />
      <div className={isModern ? 'm-toolbar flex flex-wrap items-start justify-end gap-2' : 'flex flex-wrap items-start justify-end gap-2'}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] text-muted-foreground">
            符合 {filteredLogs.length} 筆 · 近 24 小時成功 {success24h}
          </span>
          <Button size="sm" variant="outline" className="gap-1" onClick={() => void refresh()} disabled={loading}>
            {loading ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            重新整理
          </Button>
        </div>
      </div>

      {renderBody()}
    </div>
  );
}

interface PendingManualCardProps {
  item: ContentPublishArticleItem;
  canWrite: boolean;
  canApprove: boolean;
  acting: boolean;
  signing: boolean;
  building: boolean;
  urlDraft: string;
  onUrlDraftChange: (value: string) => void;
  onDownload: () => void;
  onBuildPackage: () => void;
  onSubmit: () => void;
  onOpenStudio: () => void;
}

function PendingManualCard({
  item,
  canWrite,
  canApprove,
  acting,
  signing,
  building,
  urlDraft,
  onUrlDraftChange,
  onDownload,
  onBuildPackage,
  onSubmit,
  onOpenStudio,
}: PendingManualCardProps) {
  const { article, siteName, siteTimezone } = item;
  const hasPackage = Boolean(article.package_path);
  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ContentStatusPill machine="article" status={article.status} />
            <span className="text-[12px] text-muted-foreground">{siteName ?? article.site_id}</span>
            <span className="text-[12px] text-muted-foreground">· {siteTimezone}</span>
          </div>
          <h3 className="mt-1 truncate text-[14px] font-semibold text-[#0d1a2d]">
            {article.title || '（無標題）'}
          </h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            排定時間：{articleScheduleLabel(item)}
            {article.slug ? ` · slug: ${article.slug}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!hasPackage && (
            <Button
              size="sm"
              onClick={onBuildPackage}
              disabled={!canApprove || building}
              title={
                canApprove
                  ? '立即產生內容包（HTML + 圖片 + meta + README，zip）'
                  : '只有總編輯／管理層可以產生內容包'
              }
            >
              {building ? <Loader2 size={13} className="animate-spin" /> : <Package size={13} />}
              產生內容包
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={onDownload}
            disabled={!hasPackage || signing}
            title={hasPackage ? '以 1 小時簽名 URL 下載內容包' : '內容包尚未產生'}
          >
            {signing ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
            下載內容包
          </Button>
          <Button size="sm" variant="outline" onClick={onOpenStudio}>
            <ExternalLink size={13} />
            開啟工作室
          </Button>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <FileClock size={12} />
          內容包：
          {hasPackage ? (
            <span className="font-mono text-slate-600" title={article.package_path ?? ''}>
              {article.package_path}
            </span>
          ) : (
            <span className="text-amber-700">
              尚未產生（可按「產生內容包」立即產出，或等發布工作到點自動產生）
            </span>
          )}
        </span>
        {article.live_url && (
          <span className="inline-flex items-center gap-1">
            live URL：
            <a
              href={article.live_url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-teal-700 underline"
            >
              {article.live_url}
            </a>
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        <div className="min-w-[260px] flex-1">
          <label className="mb-1 block text-[11px] font-medium text-slate-600">
            貼上這篇文章的上線 URL 後回填
          </label>
          <Input
            className="h-9 bg-white text-[13px]"
            placeholder="https://example.com/blog/article-slug"
            value={urlDraft}
            disabled={!canWrite || acting}
            onChange={(event) => onUrlDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && canWrite && !acting) onSubmit();
            }}
          />
        </div>
        <Button size="sm" onClick={onSubmit} disabled={!canWrite || acting || urlDraft.trim().length === 0}>
          {acting ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
          回填上線 URL
        </Button>
        {!canWrite && (
          <span className="text-[11px] text-amber-700">
            你的角色沒有回填權限（需要生成／編輯權限）。
          </span>
        )}
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        手動模式不會自動呼叫站點 API：貼上後回填即可，狀態為「已手動上線」（manual_done），不計入自動發布漏斗。
      </p>
    </div>
  );
}

interface FailedArticleCardProps {
  item: ContentPublishArticleItem;
  failureReason: string | null;
  canApprove: boolean;
  acting: boolean;
  onRetry: () => void;
  onOpenStudio: () => void;
}

function FailedArticleCard({
  item,
  failureReason,
  canApprove,
  acting,
  onRetry,
  onOpenStudio,
}: FailedArticleCardProps) {
  const { article, siteName, siteTimezone } = item;
  return (
    <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <ContentStatusPill machine="article" status={article.status} />
            <span className="text-[12px] text-muted-foreground">{siteName ?? article.site_id}</span>
            <span className="text-[12px] text-muted-foreground">· {siteTimezone}</span>
          </div>
          <h3 className="mt-1 truncate text-[14px] font-semibold text-[#0d1a2d]">
            {article.title || '（無標題）'}
          </h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            最近更新：{formatZoneDateTime(article.updated_at, siteTimezone)}
            {article.scheduled_publish_at
              ? ` · 排定 ${formatZoneDateTime(article.scheduled_publish_at, siteTimezone)}`
              : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={onRetry}
            disabled={!canApprove || acting}
            title={canApprove ? '重新排入發布佇列' : '重試需要批准權限'}
          >
            {acting ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
            重試
          </Button>
          <Button size="sm" variant="outline" onClick={onOpenStudio}>
            <ExternalLink size={13} />
            開啟工作室
          </Button>
        </div>
      </div>
      <div className="mt-2 flex items-start gap-1.5 rounded-md border border-rose-200 bg-white/70 px-2 py-1.5 text-[11px] leading-relaxed text-rose-800">
        <AlertTriangle size={13} className="mt-0.5 shrink-0" />
        <span>
          失敗原因：{failureReason || '未記錄（可展開回執紀錄的稽核查看 response）'}
        </span>
      </div>
      {!canApprove && (
        <p className="mt-1 text-[11px] text-amber-700">你的角色沒有批准／重試權限。</p>
      )}
    </div>
  );
}
