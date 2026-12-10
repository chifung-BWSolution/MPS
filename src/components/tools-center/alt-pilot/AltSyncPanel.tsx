import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  altErrorMessage,
  fetchAltSyncJob,
  isAltSyncSchemaMissing,
  preflightAltSync,
  retryAltSyncItem,
  runAltSync,
  verifyAltSync,
} from '@/lib/altApi.ts';
import {
  ALT_PLATFORM_LABELS,
  ALT_PUBLIC_VERIFY_LABELS,
  ALT_READBACK_STATUS_LABELS,
  ALT_SYNC_STATUS_LABELS,
  type AltGrokbotStatusResponse,
  type AltGrokbotTaskRow,
  type AltPlatform,
  type AltPreflightResult,
  type AltRunRow,
  type AltSiteTargetRow,
  type AltSyncItemRow,
  type AltSyncJobRow,
  type AltSyncResult,
} from '@/lib/altTypes.ts';
import {
  canSyncPreflight,
  formatSyncOutcome,
  preflightButtonState,
  retryButtonState,
  syncButtonState,
} from '@/lib/altSync.ts';
import { shopifyOAuthButtonVisible } from '@/lib/altActionState.ts';
import { siteTargetSyncReadiness } from '@/lib/altSiteTargets.ts';
import { cn } from '@/lib/utils';

const GROKBOT_TASK_LABELS: Record<string, string> = {
  pending: '已排隊，等待 worker',
  running: '已派發，等待／正在執行',
  succeeded: '全部成功',
  partial: '部分成功',
  failed: '失敗',
  cancelled: '已取消',
};

function grokbotTaskLabel(task: AltGrokbotTaskRow): string {
  if (task.status === 'running' && !task.claimed_at) return '已派發，等待 Bot 接手';
  if (task.status === 'running' && task.claimed_at) return '執行中';
  return GROKBOT_TASK_LABELS[task.status] || task.status;
}

export interface AltSyncPanelProps {
  run: AltRunRow | null;
  siteTarget: AltSiteTargetRow | null;
  schemaReady: boolean;
  approvedCount: number;
  canManage: boolean;
  /** 已批准、可送入 Framer 填入的 suggestion ids。 */
  approvedSuggestionIds?: string[];
  canFillFramer?: boolean;
  onFillFramer?: (suggestionIds: string[]) => void;
  grokbotStatus?: AltGrokbotStatusResponse | null;
  grokbotTask?: AltGrokbotTaskRow | null;
  onRetryGrokbotTask?: () => void;
  onCopyOAuthLink?: (provider: 'framer' | 'shopify') => void;
  /** 同步或驗證後重新載入 suggestions，讓 Drawer 的 sync_status 保持最新。 */
  onSynced?: () => void;
}

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]',
        ok
          ? 'border-teal-200 bg-[#f0fdfa] text-teal-800'
          : 'border-amber-200 bg-amber-50 text-amber-800',
      )}
    >
      {ok ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
      {label}
    </span>
  );
}

function readbackLabel(item: AltSyncItemRow): string {
  return ALT_READBACK_STATUS_LABELS[item.readback_status] || item.readback_status;
}

function publicLabel(item: AltSyncItemRow): string {
  return ALT_PUBLIC_VERIFY_LABELS[item.public_verify_status] || item.public_verify_status;
}

export function AltSyncPanel({
  run,
  siteTarget,
  schemaReady,
  approvedCount,
  canManage,
  approvedSuggestionIds = [],
  canFillFramer = false,
  onFillFramer,
  grokbotStatus = null,
  grokbotTask = null,
  onRetryGrokbotTask,
  onCopyOAuthLink,
  onSynced,
}: AltSyncPanelProps) {
  const [preflight, setPreflight] = useState<AltPreflightResult | null>(null);
  const [job, setJob] = useState<AltSyncJobRow | null>(null);
  const [jobItems, setJobItems] = useState<AltSyncItemRow[]>([]);
  const [syncResult, setSyncResult] = useState<AltSyncResult | null>(null);
  const [busy, setBusy] = useState<'preflight' | 'sync' | 'verify' | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // 與 Edge Function 同一套解析：站點 target 未確認平台時，用分析時偵測到的平台。
  const platform: AltPlatform =
    siteTarget?.platform && siteTarget.platform !== 'unknown'
      ? siteTarget.platform
      : run?.platform && run.platform !== 'unknown'
        ? run.platform
        : siteTarget?.platform || run?.platform || 'unknown';
  const readiness = siteTargetSyncReadiness(
    siteTarget && siteTarget.platform !== platform ? { ...siteTarget, platform } : siteTarget,
  );
  const targetReady = readiness.ready;

  useEffect(() => {
    setPreflight(null);
    setJob(null);
    setJobItems([]);
    setSyncResult(null);
    setConfirmed(false);
  }, [run?.id, siteTarget?.id]);

  const loadJob = useCallback(async (jobId: string) => {
    try {
      const bundle = await fetchAltSyncJob(jobId);
      setJob(bundle.job);
      setJobItems(bundle.items);
    } catch (error) {
      if (!isAltSyncSchemaMissing(error)) toast.error(altErrorMessage(error));
    }
  }, []);

  const doPreflight = useCallback(async () => {
    if (!run) return;
    setBusy('preflight');
    setSyncResult(null);
    setConfirmed(false);
    try {
      const data = await preflightAltSync({ run_id: run.id, site_target_id: siteTarget?.id });
      setPreflight(data);
      await loadJob(data.job_id);
      if (data.can_sync) toast.success(`preflight 完成：${data.summary.ready} 張可同步`);
      else toast.warning('preflight 完成，但目前沒有可同步項目');
    } catch (error) {
      if (isAltSyncSchemaMissing(error)) {
        toast.error('同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。');
      } else {
        toast.error(altErrorMessage(error));
      }
      setPreflight(null);
    } finally {
      setBusy(null);
    }
  }, [run, siteTarget?.id, loadJob]);

  const doSync = useCallback(async () => {
    if (!preflight) return;
    setBusy('sync');
    try {
      const data = await runAltSync({ job_id: preflight.job_id, confirm: true });
      setSyncResult(data);
      await loadJob(preflight.job_id);
      onSynced?.();
      if (data.status === 'succeeded') toast.success(formatSyncOutcome({ status: data.status, summary: data.summary, publishStatus: data.publish_status, publishNote: data.publish_note }));
      else if (data.status === 'partial') toast.warning(formatSyncOutcome({ status: data.status, summary: data.summary, publishStatus: data.publish_status, publishNote: data.publish_note }));
      else toast.error(formatSyncOutcome({ status: data.status, summary: data.summary, publishStatus: data.publish_status, publishNote: data.publish_note }));
    } catch (error) {
      toast.error(altErrorMessage(error));
      await loadJob(preflight.job_id);
    } finally {
      setBusy(null);
      setConfirmed(false);
    }
  }, [preflight, loadJob, onSynced]);

  const doRetry = useCallback(
    async (itemId: string) => {
      if (!preflight) return;
      setRetryingId(itemId);
      try {
        const data = await retryAltSyncItem({ job_id: preflight.job_id, item_id: itemId });
        setSyncResult(data);
        await loadJob(preflight.job_id);
        onSynced?.();
        toast.success('已重試單一項目');
      } catch (error) {
        toast.error(altErrorMessage(error));
      } finally {
        setRetryingId(null);
      }
    },
    [preflight, loadJob, onSynced],
  );

  const doVerify = useCallback(async () => {
    if (!preflight) return;
    setBusy('verify');
    try {
      const data = await verifyAltSync(preflight.job_id);
      setSyncResult(data);
      await loadJob(preflight.job_id);
      onSynced?.();
      toast.success(data.publish_note || '已完成驗證');
    } catch (error) {
      toast.error(altErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }, [preflight, loadJob, onSynced]);

  const preflightState = preflightButtonState({
    approvedCount,
    targetReady,
    targetReasons: readiness.reasons,
    platform,
    busy: Boolean(busy),
  });
  const syncState = syncButtonState({
    preflight,
    alreadySucceeded: job?.status === 'succeeded',
    busy: Boolean(busy),
  });
  const total = preflight?.summary.total || jobItems.length;
  const summary = syncResult?.summary || preflight?.summary || null;

  const rows = useMemo(() => {
    if (jobItems.length > 0) {
      return jobItems.map((item) => ({
        id: item.id,
        imageKey: item.image_key,
        imageUrl: item.image_url,
        before: item.before_alt,
        platformCurrent: item.platform_current_alt,
        after: item.after_alt,
        mappingStatus: item.mapping_status,
        mappingNote: item.mapping_note,
        mappingMethod: item.mapping_method,
        externalId: item.external_object_id,
        status: item.status,
        error: item.error_message,
        readback: item.readback_alt,
        readbackLabel: readbackLabel(item),
        publicLabel: publicLabel(item),
        publicAlt: item.public_verify_alt,
      }));
    }
    if (preflight) {
      return preflight.items.map((item) => ({
        id: item.suggestion_id || item.image_key,
        imageKey: item.image_key,
        imageUrl: item.image_url,
        before: item.before_alt,
        platformCurrent: item.platform_current_alt,
        after: item.after_alt,
        mappingStatus: item.mapping_status,
        mappingNote: item.mapping_note,
        mappingMethod: item.mapping_method,
        externalId: item.external_object_id,
        status: item.status,
        error: item.conflict_reason,
        readback: '',
        readbackLabel: '—',
        publicLabel: '—',
        publicAlt: '',
      }));
    }
    return [];
  }, [jobItems, preflight]);

  if (!run) return null;

  return (
    <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[#0d1a2d]">
            <CloudUpload size={15} className="text-[#0D9488]" />
            自動同步（preflight → 寫入 → 讀回 → 公開頁驗證）
          </h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            平台：{ALT_PLATFORM_LABELS[platform] || platform} · 已批准 {approvedCount} 張 ·
            寫入前一定先顯示 preflight，衝突或映射不明的項目不會被覆蓋。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onFillFramer ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 border-teal-200 bg-[#f0fdfa] text-[12px] text-teal-800 hover:bg-teal-50"
              onClick={() => onFillFramer(approvedSuggestionIds)}
              disabled={!canManage || approvedSuggestionIds.length === 0 || Boolean(busy)}
              title={
                !canManage
                  ? '只有管理人員可以交給 GrokBot 寫入'
                  : approvedSuggestionIds.length === 0
                    ? '先批准至少一張 ALT'
                    : canFillFramer
                      ? 'Framer 專案已設定，GrokBot 會優先走雲端直填'
                      : '已授權走雲端秒填；其餘排入本機 Chrome Login Bridge 或引導 OAuth'
              }
            >
              <ShieldCheck size={13} />
              GrokBot 填入
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 bg-white text-[12px]"
            onClick={() => void doPreflight()}
            disabled={!preflightState.enabled}
            title={preflightState.reason || '執行唯讀預檢'}
          >
            {busy === 'preflight' ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
            Preflight
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 bg-[#0D9488] px-3 text-[12px] text-white hover:bg-[#0b8076]"
            onClick={() => void doSync()}
            disabled={!syncState.enabled || !confirmed || !canManage}
            title={
              !canManage
                ? '只有管理人員可以自動寫入線上網站'
                : !syncState.enabled
                  ? syncState.reason
                  : !confirmed
                    ? '請先勾選確認 preflight 內容'
                    : '寫入平台並（如已開啟）Publish 一次'
            }
          >
            {busy === 'sync' ? <Loader2 size={13} className="animate-spin" /> : <CloudUpload size={13} />}
            確認同步
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 bg-white text-[12px]"
            onClick={() => void doVerify()}
            disabled={!preflight || Boolean(busy) || !canManage}
            title={canManage ? '平台 API 讀回 + 公開頁驗證' : '只有管理人員可以驗證平台寫入'}
          >
            {busy === 'verify' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            驗證讀回
          </Button>
        </div>
      </div>

      <div className="space-y-3 px-4 py-3">
        {grokbotStatus ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">GrokBot</span>
            <StatusBadge ok={grokbotStatus.framer_connected} label={grokbotStatus.framer_connected ? 'Framer 已連線' : 'Framer 未授權'} />
            <StatusBadge
              ok={grokbotStatus.shopify_site_connected}
              label={
                grokbotStatus.shopify_site_connected
                  ? 'Shopify 已連線'
                  : shopifyOAuthButtonVisible(grokbotStatus)
                    ? 'Shopify 未授權'
                    : 'Shopify 未綁定 API 憑證 · 可走本機 Chrome Bridge'
              }
            />
            <StatusBadge ok={grokbotStatus.worker_online} label={grokbotStatus.worker_online ? 'Chrome Bridge 在線' : 'Chrome Bridge 離線'} />
            {onCopyOAuthLink && !grokbotStatus.framer_connected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 bg-white px-2 text-[11px]"
                onClick={() => onCopyOAuthLink('framer')}
              >
                <KeyRound size={11} />
                複製 Framer OAuth
              </Button>
            ) : null}
            {onCopyOAuthLink && shopifyOAuthButtonVisible(grokbotStatus) && !grokbotStatus.shopify_site_connected ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 bg-white px-2 text-[11px]"
                onClick={() => onCopyOAuthLink('shopify')}
              >
                <KeyRound size={11} />
                複製 Shopify OAuth
              </Button>
            ) : null}
          </div>
        ) : null}

        {grokbotTask ? (
          <div className="rounded-md border border-border bg-[#f8fafc] px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-[#0d1a2d]">
                GrokBot 填入佇列 · {grokbotTaskLabel(grokbotTask)} · {grokbotTask.progress?.done ?? 0}/{grokbotTask.progress?.total ?? 0}
                {grokbotTask.attempts ? ` · 第 ${grokbotTask.attempts} 次` : ''}
              </p>
              {onRetryGrokbotTask ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 bg-white px-2 text-[11px]"
                  onClick={onRetryGrokbotTask}
                >
                  重新派發失敗項
                </Button>
              ) : null}
            </div>
            {(grokbotTask.last_error || grokbotTask.error) ? (
              <p className="mt-1 text-rose-700">{grokbotTask.last_error || grokbotTask.error}</p>
            ) : null}
            {Array.isArray(grokbotTask.result?.results) ? (
              <ul className="mt-1 space-y-0.5 text-muted-foreground">
                {(grokbotTask.result.results as Array<{ suggestion_id?: string; status?: string; note?: string }>)
                  .slice(0, 8)
                  .map((item) => (
                    <li key={`${item.suggestion_id || 'item'}-${item.status || ''}`}>
                      {item.status || 'unknown'}
                      {item.note ? ` · ${item.note}` : ''}
                    </li>
                  ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {!schemaReady ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            同步資料表尚未建立；請先執行 migration 20261204190000_alt_pilot_v2_sync.sql（未經批准不會自動執行）。
          </p>
        ) : null}

        {!targetReady ? (
          <ul className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            {readiness.reasons.map((reason) => (
              <li key={reason}>· {reason}</li>
            ))}
          </ul>
        ) : null}

        {preflightState.enabled === false && preflightState.reason ? (
          <p className="text-[11px] text-muted-foreground">Preflight 目前不可用：{preflightState.reason}</p>
        ) : null}

        {preflight ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge ok={preflight.can_sync} label={canSyncPreflight(preflight) ? '可同步' : '不可同步'} />
              {summary ? (
                <span className="text-[11px] text-muted-foreground">
                  共 {summary.total} 張：可同步 {summary.ready}、衝突 {summary.conflict}、不支援{' '}
                  {summary.unsupported}
                  {summary.succeeded > 0 ? `、已成功 ${summary.succeeded}` : ''}
                  {summary.failed > 0 ? `、失敗 ${summary.failed}` : ''}
                </span>
              ) : null}
              {preflight.publish_required ? (
                <span className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground">
                  寫入後 Publish 一次
                </span>
              ) : null}
            </div>

            {preflight.blockers.length > 0 ? (
              <ul className="space-y-1 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                {preflight.blockers.map((blocker) => (
                  <li key={blocker}>· {blocker}</li>
                ))}
              </ul>
            ) : null}

            {preflight.warnings.length > 0 ? (
              <ul className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                {preflight.warnings.map((warning) => (
                  <li key={warning}>· {warning}</li>
                ))}
              </ul>
            ) : null}

            {canSyncPreflight(preflight) ? (
              <label className="flex items-start gap-2 rounded-md border border-border bg-[#f8fafc] px-3 py-2 text-[11px] text-[#0d1a2d]">
                <Checkbox
                  checked={confirmed}
                  onCheckedChange={(value) => setConfirmed(value === true)}
                  disabled={Boolean(busy) || !canManage}
                  aria-label="確認 preflight 內容"
                  className="mt-0.5"
                />
                <span>
                  我已核對上面的目標物件、現有 ALT、新 ALT、衝突與不支援項目，確認要寫入{' '}
                  {preflight.summary.ready} 張{preflight.publish_required ? '並 Publish 一次' : ''}。
                  {!canManage ? '（只有管理人員可以執行）' : ''}
                </span>
              </label>
            ) : null}

            {rows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-[11px]">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="py-1 pr-2 font-medium">圖片</th>
                      <th className="py-1 pr-2 font-medium">平台現有 ALT</th>
                      <th className="py-1 pr-2 font-medium">新 ALT</th>
                      <th className="py-1 pr-2 font-medium">映射</th>
                      <th className="py-1 pr-2 font-medium">狀態</th>
                      <th className="py-1 pr-2 font-medium">讀回／公開頁</th>
                      <th className="py-1 font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const jobItem = jobItems.find((item) => item.id === row.id) || null;
                      const retryState = retryButtonState(jobItem);
                      return (
                        <tr key={row.id} className="border-t border-border/60 align-top">
                          <td className="max-w-[220px] py-1.5 pr-2">
                            <p className="truncate font-medium text-[#0d1a2d]" title={row.imageUrl}>
                              {row.imageUrl.split('/').pop() || row.imageUrl}
                            </p>
                            <p className="truncate text-[10px] text-muted-foreground" title={row.imageKey}>
                              {row.imageKey || '—'} · {row.mappingMethod}
                            </p>
                          </td>
                          <td className="max-w-[180px] py-1.5 pr-2 text-muted-foreground">
                            <span className="line-clamp-2">{row.platformCurrent || '（空白）'}</span>
                          </td>
                          <td className="max-w-[200px] py-1.5 pr-2">
                            <span className="line-clamp-2 text-[#0d1a2d]">{row.after || '（裝飾圖 alt=""）'}</span>
                          </td>
                          <td className="max-w-[200px] py-1.5 pr-2 text-muted-foreground">
                            <span className="line-clamp-2">{row.mappingNote || row.mappingStatus}</span>
                          </td>
                          <td className="py-1.5 pr-2">
                            <span
                              className={cn(
                                'rounded-full border px-2 py-0.5 text-[10px]',
                                row.status === 'succeeded'
                                  ? 'border-teal-200 bg-[#f0fdfa] text-teal-800'
                                  : row.status === 'conflict' || row.status === 'failed'
                                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                                    : row.status === 'unsupported'
                                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                                      : 'border-border bg-white text-muted-foreground',
                              )}
                            >
                              {ALT_SYNC_STATUS_LABELS[row.status] || row.status}
                            </span>
                            {row.error ? (
                              <p className="mt-1 line-clamp-2 text-[10px] text-rose-600" title={row.error}>
                                {row.error}
                              </p>
                            ) : null}
                          </td>
                          <td className="max-w-[180px] py-1.5 pr-2 text-muted-foreground">
                            <p>{row.readbackLabel}</p>
                            <p>{row.publicLabel}</p>
                            {row.publicAlt ? (
                              <p className="line-clamp-2 text-[10px]">公開頁：{row.publicAlt}</p>
                            ) : null}
                          </td>
                          <td className="py-1.5">
                            {jobItem ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 gap-1 px-2 text-[11px]"
                                onClick={() => void doRetry(jobItem.id)}
                                disabled={!retryState.enabled || retryingId === jobItem.id || !canManage}
                                title={
                                  !canManage
                                    ? '只有管理人員可以重試寫入'
                                    : retryState.reason || '重新驗 baseline 後重試'
                                }
                              >
                                {retryingId === jobItem.id ? (
                                  <Loader2 size={11} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={11} />
                                )}
                                重試
                              </Button>
                            ) : (
                              <span className="text-[10px] text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {syncResult ? (
              <p
                className={cn(
                  'rounded-md border px-3 py-2 text-[11px]',
                  syncResult.status === 'succeeded'
                    ? 'border-teal-200 bg-[#f0fdfa] text-teal-800'
                    : syncResult.status === 'partial'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700',
                )}
              >
                {formatSyncOutcome({ status: syncResult.status, summary: syncResult.summary, publishStatus: syncResult.publish_status, publishNote: syncResult.publish_note })}
              </p>
            ) : null}

            {total > 0 && rows.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">沒有同步項目。</p>
            ) : null}
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            尚未 preflight。preflight 只讀平台，不會寫入任何東西。
          </p>
        )}
      </div>
    </div>
  );
}
