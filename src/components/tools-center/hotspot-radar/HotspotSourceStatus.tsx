import { Activity, Loader2, RefreshCw, ShieldQuestion, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { HotspotPlatformCoverage, HotspotRunRow } from '@/types/hotspotRadar';

/**
 * 來源狀態面板（計劃書 §二、§五）
 *
 * 要一眼分清兩件完全不同的事：
 *   - 覆蓋不足：某個平台有目標失敗或未輪到 → 這輪的「沒有新題」不可信
 *   - 本輪無新題：全部掃描完成、判讀也跑完，只是沒有合格選題
 *
 * 資料只來自 hotspot_runs（最後一次 run 的 coverage／meta），不另外推算。
 */

const PLATFORM_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  threads: 'Threads',
  youtube: 'YouTube',
};

const STATE_STYLE: Record<HotspotPlatformCoverage['state'], string> = {
  full: 'border-teal-200 bg-teal-50 text-teal-700',
  partial: 'border-amber-200 bg-amber-50 text-amber-700',
  insufficient: 'border-rose-200 bg-rose-50 text-rose-700',
};

const STATE_LABEL: Record<HotspotPlatformCoverage['state'], string> = {
  full: '完整',
  partial: '部分',
  insufficient: '覆蓋不足',
};

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return '—';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  const diff = Date.now() - time;
  if (diff < 60_000) return '剛剛';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} 分鐘前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小時前`;
  return `${Math.floor(hours / 24)} 天前`;
}

interface GateMeta {
  configured?: boolean;
  gated?: number;
  publishable?: number;
  pending?: number;
  reason?: string | null;
}

function readGateMeta(run: HotspotRunRow | null): GateMeta | null {
  const gate = run?.meta?.gate;
  if (!gate || typeof gate !== 'object') return null;
  return gate as GateMeta;
}

export function HotspotSourceStatus({
  runs,
  ungatedCount,
  loading,
  gating,
  onRefresh,
  onRegate,
}: {
  runs: readonly HotspotRunRow[];
  /** 目前未判讀的內容數（判讀模型不可用時，這個數字才說得清狀況） */
  ungatedCount: number;
  loading: boolean;
  gating: boolean;
  onRefresh: () => void;
  onRegate: () => void;
}) {
  const scanRun =
    runs.find((run) => run.meta?.kind !== 'test' && run.meta?.kind !== 'gate' && (run.coverage?.length ?? 0) > 0) ??
    runs.find((run) => run.meta?.kind !== 'test' && run.meta?.kind !== 'gate') ??
    null;
  const gateRun = runs.find((run) => run.meta?.kind === 'gate') ?? null;
  // 只信最近一次有覆蓋資料的掃描：把舊 run 的 insufficient 混進來會讓頁面永遠顯示「覆蓋不足」。
  const coverage = scanRun?.coverage ?? [];
  const gate = readGateMeta(gateRun) ?? readGateMeta(scanRun);
  const insufficient = coverage.filter((row) => row.state === 'insufficient');
  const partial = coverage.filter((row) => row.state === 'partial');
  const completeWithoutTopics =
    scanRun != null &&
    scanRun.status === 'success' &&
    insufficient.length === 0 &&
    partial.length === 0 &&
    gate != null &&
    gate.configured !== false &&
    (gate.publishable ?? 0) === 0;

  return (
    <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity size={14} className="text-teal-600" />
          <h2 className="text-[13px] font-semibold">來源狀態</h2>
          <span className="text-[11.5px] text-muted-foreground">
            上次掃描 {formatRelative(scanRun?.started_at ?? null)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-[11.5px]"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            重新整理
          </Button>
          <Button
            size="sm"
            className="h-7 gap-1 bg-teal-600 px-2 text-[11.5px] text-white hover:bg-teal-700"
            onClick={onRegate}
            disabled={gating}
            title="為尚未判讀的內容補跑品質關卡"
          >
            {gating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            立即判讀
          </Button>
        </div>
      </div>

      {scanRun && (
        <p className="mt-2 text-[12px] leading-relaxed text-slate-600">
          <span
            className={cn(
              'mr-1.5 inline-flex rounded px-1.5 py-0.5 text-[10.5px] font-semibold',
              scanRun.status === 'success'
                ? 'bg-teal-50 text-teal-700'
                : scanRun.status === 'partial'
                  ? 'bg-amber-50 text-amber-700'
                  : scanRun.status === 'error'
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-slate-100 text-slate-600',
            )}
          >
            {scanRun.status === 'success'
              ? '全數成功'
              : scanRun.status === 'partial'
                ? '部分成功'
                : scanRun.status === 'error'
                  ? '全數失敗'
                  : '執行中'}
          </span>
          {String(scanRun.meta?.outcome ?? '') ||
            `嘗試 ${scanRun.targets_attempted ?? 0}／成功 ${scanRun.targets_fetched}`}
          {scanRun.failure_summary && Object.keys(scanRun.failure_summary).length > 0
            ? `（失敗原因：${Object.entries(scanRun.failure_summary)
                .map(([kind, count]) => `${kind} ${count}`)
                .join('、')}）`
            : ''}
        </p>
      )}

      <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {coverage.length === 0 ? (
          <p className="text-[12px] text-muted-foreground">還沒有掃描紀錄。</p>
        ) : (
          coverage.map((row) => (
            <div
              key={row.platform}
              className={cn('rounded border px-2 py-1.5 text-[11.5px]', STATE_STYLE[row.state])}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {PLATFORM_LABEL[row.platform] ?? row.platform}
                </span>
                <span className="rounded bg-white/60 px-1 py-0.5 text-[10px] font-semibold">
                  {STATE_LABEL[row.state]}
                </span>
              </div>
              <div className="mt-0.5 opacity-90">
                嘗試 {row.attempted}／成功 {row.succeeded}
                {row.failed > 0 ? `／失敗 ${row.failed}` : ''}
                {row.uncovered > 0 ? `／未輪到 ${row.uncovered}` : ''}
              </div>
              {row.reasons.length > 0 && (
                <div className="mt-0.5 opacity-80">{row.reasons.join('、')}</div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-600">
        {gate ? (
          gate.configured === false ? (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <ShieldQuestion size={12} />
              判讀模型未設定（{gate.reason ?? 'llm_not_configured'}）：內容會留在「未判讀」。
            </span>
          ) : gate.reason === 'llm_unavailable' ? (
            <span className="inline-flex items-center gap-1 text-amber-700">
              <ShieldQuestion size={12} />
              判讀模型暫時不可用（供應商 503／逾時）：這輪沒有新判讀，內容留在「未判讀」（
              {ungatedCount} 則）。
            </span>
          ) : (
            <span>
              上次判讀：{gate.gated ?? 0} 則（可開稿 {gate.publishable ?? 0}）；未判讀{' '}
              {ungatedCount || (gate.pending ?? 0)} 則
            </span>
          )
        ) : (
          <span className="text-muted-foreground">
            還沒有判讀紀錄；未判讀 {ungatedCount} 則，可按「立即判讀」。
          </span>
        )}
        {insufficient.length > 0 && (
          <span className="text-rose-700">
            覆蓋不足：{insufficient.map((row) => PLATFORM_LABEL[row.platform] ?? row.platform).join('、')}。
            這輪不能當成「沒有新題」。
          </span>
        )}
        {partial.length > 0 && insufficient.length === 0 && (
          <span className="text-amber-700">
            部分平台未查完整：{partial.map((row) => PLATFORM_LABEL[row.platform] ?? row.platform).join('、')}。
          </span>
        )}
        {completeWithoutTopics && (
          <span className="text-teal-700">全部來源已查完，本輪沒有合格新題。</span>
        )}
      </div>
    </section>
  );
}
