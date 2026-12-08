import { useState } from 'react';
import { Loader2, Power } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/contentPermissions.ts';
import { useSocialAutopilot } from '@/hooks/useSocialAutopilot.ts';

function formatCountdown(iso: string | null): string {
  if (!iso) return '—';
  const delta = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(delta)) return '—';
  if (delta <= 0) return '即將開始';
  const hours = Math.floor(delta / 3_600_000);
  const minutes = Math.floor((delta % 3_600_000) / 60_000);
  return hours > 0 ? `${hours} 小時 ${minutes} 分` : `${minutes} 分`;
}

/**
 * 自動營運膠囊：緊急停止、選題窗口模式、最近一次 09:00 / 15:00 摘要。
 */
export function SocialAutopilotSwitch({ className }: { className?: string }) {
  const { systemUser } = useAuth();
  const canManage = can({ role: systemUser?.role ?? null }, 'manage_settings');
  const { enabled, loading, acting, error, mode, nextWindowAt, lastRun, setEnabled, setMode } = useSocialAutopilot();
  const [open, setOpen] = useState(false);

  const handleToggle = async (next: boolean) => {
    if (!canManage) {
      toast.error('只有管理層可以切換自動營運');
      return;
    }
    try {
      await setEnabled(next);
      toast.success(next ? '自動營運已開啟' : '已緊急停止：不再抓取或自動選題');
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '切換失敗');
    }
  };

  const rejected = lastRun?.rejected_by
    ? Object.entries(lastRun.rejected_by).map(([key, count]) => `${key} ${count}`).join('、')
    : '';

  return (
    <div className={cn('relative', className)}>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white px-3 py-1.5 shadow-card"
      >
        <Power size={13} className={enabled ? 'text-teal-600' : 'text-slate-400'} />
        <span className="text-[12px] font-semibold text-[#0d1a2d]">自動營運</span>
        <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-[1px] text-[10.5px] font-semibold', enabled ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500')}>
          <span className={cn('h-1.5 w-1.5 rounded-full', enabled ? 'bg-teal-500' : 'bg-slate-400')} />
          {loading ? '讀取中' : enabled ? (mode === 'live' ? '運行中' : '影子模式') : '已暫停'}
        </span>
        {acting && <Loader2 size={12} className="animate-spin text-slate-400" />}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-[280px] rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 text-[12px] shadow-card">
          {error ? <p className="text-rose-600">{error}</p> : null}
          <p className="font-semibold text-[#0d1a2d]">下次選題窗口 {formatCountdown(nextWindowAt)}</p>
          <p className="mt-1 text-slate-500">
            {lastRun
              ? `最近窗口：掃描 ${lastRun.scanned ?? 0}、入選 ${lastRun.selected ?? 0}、生成 ${lastRun.generated ?? 0}、失敗 ${lastRun.failed ?? 0}`
              : '還沒有選題窗口紀錄'}
          </p>
          {rejected ? <p className="mt-1 text-slate-500">淘汰：{rejected}</p> : null}
          {lastRun?.notes ? <p className="mt-1 text-slate-500">{lastRun.notes}</p> : null}
          <div className="mt-2 flex items-center justify-between gap-2">
            <span>緊急停止全部</span>
            {canManage ? (
              <Switch checked={enabled} disabled={acting || loading} onCheckedChange={(next) => void handleToggle(next)} aria-label="切換自動營運" />
            ) : (
              <span className="text-slate-400">{enabled ? '運行中' : '已暫停'}</span>
            )}
          </div>
          {canManage && (
            <div className="mt-2 flex gap-1">
              <button type="button" className={cn('rounded px-2 py-1 text-[11px] font-semibold', mode === 'shadow' ? 'bg-[#0d1a2d] text-white' : 'bg-slate-100')} onClick={() => void setMode('shadow')}>影子</button>
              <button type="button" className={cn('rounded px-2 py-1 text-[11px] font-semibold', mode === 'live' ? 'bg-[#0d1a2d] text-white' : 'bg-slate-100')} onClick={() => void setMode('live')}>正式生成</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
