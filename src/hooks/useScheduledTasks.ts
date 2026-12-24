import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  classifyCronFrequency,
  CRON_FREQUENCY_LABELS,
  type CronFrequencyBand,
} from '@/lib/cronFrequency';
import { describeCronSchedule } from '@/lib/describeCronSchedule';
import {
  scheduledTaskMeta,
  type ScheduledTaskCategory,
  type ScheduledTaskMeta,
} from '@/lib/scheduledTaskMeta';

export interface ScheduledTaskRow {
  jobid: number;
  jobname: string;
  schedule: string;
  active: boolean;
  last_start_time: string | null;
  last_end_time: string | null;
  last_status: string | null;
  last_message: string | null;
  run_count_24h: number;
  fail_count_24h: number;
}

export interface ScheduledTask extends ScheduledTaskRow, ScheduledTaskMeta {
  durationMs: number | null;
  failing: boolean;
  /** 給一般使用者看的香港時間說明，例如「每 2 分鐘」「每天凌晨 12:10」。 */
  scheduleLabel: string;
  frequencyBand: CronFrequencyBand;
  frequencyLabel: string;
}

function asNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 定時任務中心資料：呼叫 `scheduled_tasks_overview()` RPC（security definer，
 * 只回任務名稱／排程／最近狀態，不回 cron command）。
 * SQL 沿 runid 主鍵讀最近 7 日，避免每支任務各掃一次全表而觸發 statement timeout。
 */
export function useScheduledTasks() {
  const [rows, setRows] = useState<ScheduledTaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error: err } = await (supabase as unknown as {
        rpc: (fn: string) => Promise<{ data: unknown; error: { message: string } | null }>;
      }).rpc('scheduled_tasks_overview');
      if (err) throw new Error(err.message);
      const mapped = ((data as Record<string, unknown>[] | null) ?? []).map((row) => ({
        jobid: asNumber(row.jobid),
        jobname: String(row.jobname ?? ''),
        schedule: String(row.schedule ?? ''),
        active: Boolean(row.active),
        last_start_time: (row.last_start_time as string | null) ?? null,
        last_end_time: (row.last_end_time as string | null) ?? null,
        last_status: (row.last_status as string | null) ?? null,
        last_message: (row.last_message as string | null) ?? null,
        run_count_24h: asNumber(row.run_count_24h),
        fail_count_24h: asNumber(row.fail_count_24h),
      }));
      setRows(mapped);
      setError(null);
    } catch (e) {
      setRows([]);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const tasks = useMemo<ScheduledTask[]>(
    () =>
      rows.map((row) => {
        const meta = scheduledTaskMeta(row.jobname);
        const durationMs =
          row.last_start_time && row.last_end_time
            ? Math.max(0, new Date(row.last_end_time).getTime() - new Date(row.last_start_time).getTime())
            : null;
        const frequencyBand = classifyCronFrequency(row.schedule);
        return {
          ...row,
          ...meta,
          durationMs,
          failing: row.last_status !== null && row.last_status !== 'succeeded',
          scheduleLabel: describeCronSchedule(row.schedule),
          frequencyBand,
          frequencyLabel: CRON_FREQUENCY_LABELS[frequencyBand],
        };
      }),
    [rows],
  );

  const byCategory = useMemo(() => {
    const map = new Map<ScheduledTaskCategory, ScheduledTask[]>();
    for (const task of tasks) {
      const list = map.get(task.category) ?? [];
      list.push(task);
      map.set(task.category, list);
    }
    return map;
  }, [tasks]);

  const failing = tasks.filter((task) => task.failing);

  const setTaskActive = useCallback(
    async (jobid: number, active: boolean) => {
      try {
        const { error: err } = await (supabase as unknown as {
          rpc: (
            fn: string,
            args: Record<string, unknown>,
          ) => Promise<{ data: unknown; error: { message: string } | null }>;
        }).rpc('set_scheduled_task_active', { p_jobid: jobid, p_active: active });
        if (err) throw new Error(err.message);
        await refresh();
        return { ok: true as const };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
      }
    },
    [refresh],
  );

  return { tasks, byCategory, failing, loading, error, refresh, setTaskActive };
}
