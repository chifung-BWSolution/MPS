import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Pause,
  Play,
  PlayCircle,
  RefreshCw,
  Search,
  Timer,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { useScheduledTasks, type ScheduledTask } from '@/hooks/useScheduledTasks';
import { CRON_FREQUENCY_LABELS, type CronFrequencyBand } from '@/lib/cronFrequency';
import { SCHEDULED_TASK_CATEGORY_LABELS } from '@/lib/scheduledTaskMeta';
import { cn } from '@/lib/utils';

type StatusFilter = 'all' | 'active' | 'inactive' | 'failing';
type FrequencyFilter = 'all' | CronFrequencyBand;

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('zh-HK', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms} 毫秒`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

function formatRunStatus(status: string | null): string {
  if (!status) return '—';
  if (status === 'succeeded') return '成功';
  if (status === 'failed') return '失敗';
  return status;
}

function StatusPill({ task }: { task: ScheduledTask }) {
  if (!task.active) return <span className="pill neutral">停用</span>;
  if (task.failing) return <span className="pill danger">失敗</span>;
  if (task.last_status === null) return <span className="pill neutral">未執行</span>;
  return <span className="pill ok">成功</span>;
}

export function ScheduledTasksPage() {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { tasks, loading, error, refresh, setTaskActive } = useScheduledTasks();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [frequencyFilter, setFrequencyFilter] = useState<FrequencyFilter>('all');
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [updatingJob, setUpdatingJob] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (statusFilter === 'active' && !task.active) return false;
      if (statusFilter === 'inactive' && task.active) return false;
      if (statusFilter === 'failing' && !task.failing) return false;
      if (frequencyFilter !== 'all' && task.frequencyBand !== frequencyFilter) return false;
      if (!needle) return true;
      return `${task.label} ${task.jobname} ${task.description} ${task.scheduleLabel} ${task.frequencyLabel}`
        .toLowerCase()
        .includes(needle);
    });
  }, [frequencyFilter, query, statusFilter, tasks]);

  const selected = filtered.find((task) => task.jobname === selectedJob) ?? filtered[0] ?? null;
  const failingCount = tasks.filter((task) => task.failing).length;

  const handleToggleActive = async (task: ScheduledTask) => {
    const nextActive = !task.active;
    setUpdatingJob(task.jobid);
    const result = await setTaskActive(task.jobid, nextActive);
    setUpdatingJob(null);
    if (!result.ok) {
      toast.error(nextActive ? '啟用任務失敗' : '停用任務失敗', { description: result.error });
      return;
    }
    toast.success(nextActive ? `已啟用「${task.label}」` : `已停用「${task.label}」`);
  };
  const activeCount = tasks.filter((task) => task.active).length;
  const runs24h = tasks.reduce((total, task) => total + task.run_count_24h, 0);
  const frequencyCounts = {
    under_1d: tasks.filter((task) => task.frequencyBand === 'under_1d').length,
    '1_to_7d': tasks.filter((task) => task.frequencyBand === '1_to_7d').length,
    over_7d: tasks.filter((task) => task.frequencyBand === 'over_7d').length,
    unknown: tasks.filter((task) => task.frequencyBand === 'unknown').length,
  };

  return (
    <div
      className={cn(
        'flex flex-col',
        isModern
          ? 'xl:-mx-[26px] xl:-mt-5 xl:-mb-11 xl:h-[calc(100dvh-var(--app-top-h))] xl:overflow-hidden xl:px-[26px] xl:pb-4 xl:pt-5'
          : 'xl:-mx-6 xl:-mt-6 xl:-mb-6 xl:h-[calc(100dvh-var(--app-top-h))] xl:overflow-hidden xl:px-6 xl:pb-4 xl:pt-6',
      )}
    >
      <div className="shrink-0 space-y-4">
      <PageHeader
        kicker="系統設定 · 營運自動化"
        title="定時任務中心"
        badge={`${tasks.length} 個任務 · ${failingCount} 個需注意`}
        description="所有自動執行的工作集中在這裡：幾時跑、上次有沒有跑成、花了多久、失敗原因，以及最近 24 小時跑了幾次。"
        search={{
          value: query,
          onChange: setQuery,
          placeholder: '搜尋任務、Edge Function 或說明…',
          ariaLabel: '搜尋定時任務',
        }}
        actions={
          <button
            type="button"
            onClick={() => void refresh()}
            className="m-btn m-btn-ghost"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            重新整理
          </button>
        }
        stats={[
          {
            label: '啟用中',
            icon: <Clock aria-hidden="true" />,
            value: activeCount,
            unit: `／${tasks.length}`,
            foot: <span>{tasks.length - activeCount} 個停用</span>,
          },
          {
            label: '最近 24 小時',
            icon: <Activity aria-hidden="true" />,
            value: runs24h,
            unit: '次',
            foot: <span>成功 {runs24h - tasks.reduce((total, task) => total + task.fail_count_24h, 0)} 次</span>,
          },
          {
            label: '失敗任務',
            icon: <AlertTriangle aria-hidden="true" />,
            value: failingCount,
            unit: '個',
            foot: <span>最近一次未成功</span>,
          },
          {
            label: '任務分類',
            icon: <PlayCircle aria-hidden="true" />,
            value: new Set(tasks.map((task) => task.category)).size,
            unit: '類',
            foot: <span>廣告／分析／內容／財務／人事</span>,
          },
        ]}
      />

      <PagePillGroup aria-label="篩選任務狀態">
        {([
          ['all', `全部 (${tasks.length})`],
          ['active', `啟用 (${activeCount})`],
          ['inactive', `停用 (${tasks.length - activeCount})`],
          ['failing', `失敗 (${failingCount})`],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={pagePillClass(statusFilter === value)}
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
          >
            {label}
          </button>
        ))}
      </PagePillGroup>

      <div className="space-y-2">
        <p className="text-[11px] font-bold text-muted-foreground">呼叫頻率</p>
        <PagePillGroup aria-label="篩選呼叫頻率">
          {(
            [
              ['all', `全部 (${tasks.length})`],
              ['under_1d', `${CRON_FREQUENCY_LABELS.under_1d} (${frequencyCounts.under_1d})`],
              ['1_to_7d', `${CRON_FREQUENCY_LABELS['1_to_7d']} (${frequencyCounts['1_to_7d']})`],
              ['over_7d', `${CRON_FREQUENCY_LABELS.over_7d} (${frequencyCounts.over_7d})`],
              ...(frequencyCounts.unknown > 0
                ? ([['unknown', `${CRON_FREQUENCY_LABELS.unknown} (${frequencyCounts.unknown})`]] as Array<
                    [FrequencyFilter, string]
                  >)
                : []),
            ] as Array<[FrequencyFilter, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={pagePillClass(frequencyFilter === value)}
              aria-pressed={frequencyFilter === value}
              onClick={() => setFrequencyFilter(value)}
            >
              {label}
            </button>
          ))}
        </PagePillGroup>
      </div>

      {error ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] leading-6 text-amber-800">
          無法讀取定時任務：{error}
          <br />
          請確認已套用 <span className="font-mono">20261221043402_scheduled_tasks_history_retention.sql</span>，且目前帳戶具備管理層或系統開發權限。
        </div>
      ) : null}
      </div>

      <div className="mt-4 grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[360px_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
        <section className="m-card flex flex-col overflow-hidden xl:min-h-0 xl:h-full" aria-label="任務清單">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
            <h2 className="text-[12.5px] font-bold">任務清單</h2>
            <span className="m-tag">{filtered.length} / {tasks.length}</span>
          </div>

          {loading && tasks.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">載入任務…</p>
          ) : filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-[12px] text-muted-foreground">找不到符合條件的任務。</p>
          ) : (
            <div className="max-h-[min(420px,50dvh)] space-y-1 overflow-y-auto overscroll-contain p-2 xl:max-h-none xl:min-h-0 xl:flex-1">
              {filtered.map((task) => {
                const isActive = selected?.jobname === task.jobname;
                return (
                  <button
                    key={task.jobname}
                    type="button"
                    onClick={() => setSelectedJob(task.jobname)}
                    aria-pressed={isActive}
                    className={cn(
                      'w-full rounded-lg border px-3 py-2.5 text-left transition-colors',
                      isActive
                        ? 'border-teal-300 bg-teal-50/70'
                        : 'border-transparent hover:border-[rgba(13,26,45,0.1)] hover:bg-[#f7fafc]',
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={cn(
                          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
                          isActive ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500',
                        )}
                      >
                        <Clock size={14} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[12.5px] font-semibold">{task.label}</span>
                          <StatusPill task={task} />
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] font-medium text-teal-700">
                          {task.scheduleLabel} · {task.frequencyLabel} · {SCHEDULED_TASK_CATEGORY_LABELS[task.category]}
                        </span>
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-[rgba(13,26,45,0.06)] pt-1.5 text-[10px] text-muted-foreground">
                      <span>上次 {formatDateTime(task.last_start_time)} · {formatDuration(task.durationMs)}</span>
                      <span>近 24 小時 {task.run_count_24h} 次</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="space-y-4 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain" aria-label="任務詳情">
          {selected ? (
            <>
              <div className="m-card overflow-hidden">
                <div className="border-b border-[rgba(13,26,45,0.07)] px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[18px] font-bold tracking-tight">{selected.label}</h2>
                    <StatusPill task={selected} />
                    <span className="m-tag">{selected.frequencyLabel}</span>
                    <span className="m-tag">{SCHEDULED_TASK_CATEGORY_LABELS[selected.category]}</span>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-6 text-muted-foreground">{selected.description}</p>
                  <p className="mt-1 text-[12px] leading-6 text-teal-800">{selected.scheduleLabel}</p>
                </div>
                <div className="grid gap-2.5 p-4 sm:grid-cols-3">
                  <div className="rounded-lg border border-[rgba(13,26,45,0.07)] bg-[#f8fbfd] px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground">
                      <Clock size={12} /> 排程
                    </div>
                    <p className="mt-1 text-[13px] font-semibold leading-5">{selected.scheduleLabel}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">香港時間</p>
                  </div>
                  <div className="rounded-lg border border-[rgba(13,26,45,0.07)] bg-[#f8fbfd] px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground">
                      <Activity size={12} /> 上次執行
                    </div>
                    <p className="mt-1 text-[12px] font-semibold">{formatDateTime(selected.last_start_time)}</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      {formatDuration(selected.durationMs)} · {formatRunStatus(selected.last_status)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[rgba(13,26,45,0.07)] bg-[#f8fbfd] px-3 py-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-muted-foreground">
                      <Timer size={12} /> 最近 24 小時
                    </div>
                    <p className="mt-1 text-[12px] font-semibold">{selected.run_count_24h} 次</p>
                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                      失敗 {selected.fail_count_24h} 次
                    </p>
                  </div>
                </div>
                {selected.last_message ? (
                  <div className="px-4 pb-4">
                    <div
                      className={cn(
                        'rounded-lg border px-3 py-2 text-[11.5px] leading-6',
                        selected.failing
                          ? 'border-rose-200 bg-rose-50 text-rose-800'
                          : 'border-[rgba(13,26,45,0.08)] bg-[#f8fbfd] text-[#334a61]',
                      )}
                    >
                      <span className="font-semibold">最近訊息：</span>
                      {selected.last_message}
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 border-t border-[rgba(13,26,45,0.07)] bg-[#fbfdff] px-4 py-2.5">
                  <button type="button" className="m-btn m-btn-ghost m-btn-sm" onClick={() => void refresh()}>
                    <RefreshCw size={12} /> 重新整理狀態
                  </button>
                  <button
                    type="button"
                    className={selected.active ? 'm-btn m-btn-ghost m-btn-sm text-rose-600' : 'm-btn m-btn-primary m-btn-sm'}
                    disabled={updatingJob === selected.jobid}
                    onClick={() => void handleToggleActive(selected)}
                  >
                    {selected.active ? <Pause size={12} /> : <Play size={12} />}
                    {updatingJob === selected.jobid
                      ? '更新中…'
                      : selected.active
                        ? '停用任務'
                        : '啟用任務'}
                  </button>
                  <span className="text-[10.5px] text-muted-foreground">
                    啟用或停用會立即生效。若要馬上重跑，請由系統開發在後台手動觸發。
                  </span>
                </div>
              </div>

              <div className="m-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[rgba(13,26,45,0.07)] px-4 py-3">
                  <h3 className="flex items-center gap-1.5 text-[12px] font-bold">
                    <Search size={13} /> 排程來源
                  </h3>
                  <span className="m-tag">{selected.jobname}</span>
                </div>
                <div className="space-y-2 px-4 py-3 text-[11.5px] leading-6 text-muted-foreground">
                  <p>
                    這些工作由系統按上面的時間自動執行。最近一次的結果顯示在上方。內部指令不會出現在這個頁面。
                  </p>
                  <p>若需要立刻重跑，請由系統開發在後台手動觸發。</p>
                </div>
              </div>
            </>
          ) : (
            <div className="m-card px-5 py-10 text-center text-[12.5px] text-muted-foreground">
              尚無任務資料。
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
