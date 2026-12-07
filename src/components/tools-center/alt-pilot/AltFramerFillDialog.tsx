import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { altErrorMessage, preflightAltSync, runAltSync } from '@/lib/altApi.ts';
import { canSyncPreflight } from '@/lib/altSync.ts';
import { siteTargetSyncReadiness } from '@/lib/altSiteTargets.ts';
import { framerEditorNodeUrl } from '@/lib/altFillTargets.ts';
import type {
  AltPreflightItem,
  AltPreflightResult,
  AltRunRow,
  AltSiteTargetRow,
  AltSyncResult,
} from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';

export interface AltFramerFillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: AltRunRow | null;
  siteTarget: AltSiteTargetRow | null;
  suggestionIds: string[];
  canManage: boolean;
  onFilled?: () => void;
}

function statusTone(status: string): string {
  if (status === 'ready' || status === 'succeeded') return 'border-teal-200 bg-[#f0fdfa] text-teal-800';
  if (status === 'conflict' || status === 'failed') return 'border-rose-200 bg-rose-50 text-rose-700';
  if (status === 'unsupported') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-border bg-white text-muted-foreground';
}

function preflightByKey(preflight: AltPreflightResult | null): Map<string, AltPreflightItem> {
  const map = new Map<string, AltPreflightItem>();
  for (const item of preflight?.items ?? []) {
    if (item.image_key) map.set(item.image_key, item);
    if (item.suggestion_id) map.set(`suggestion:${item.suggestion_id}`, item);
  }
  return map;
}

export function AltFramerFillDialog({
  open,
  onOpenChange,
  run,
  siteTarget,
  suggestionIds,
  canManage,
  onFilled,
}: AltFramerFillDialogProps) {
  const [preflight, setPreflight] = useState<AltPreflightResult | null>(null);
  const [result, setResult] = useState<AltSyncResult | null>(null);
  const [busy, setBusy] = useState<'preflight' | 'fill' | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const requestSeq = useRef(0);

  const idsKey = suggestionIds.join('|');
  const readiness = siteTargetSyncReadiness(siteTarget);

  const loadPreflight = useCallback(async () => {
    const seq = ++requestSeq.current;
    setPreflight(null);
    setResult(null);
    if (!run || suggestionIds.length === 0) {
      setError('沒有可填入的已批准 ALT。');
      return;
    }
    if (!readiness.ready) {
      setError('');
      return;
    }
    setBusy('preflight');
    setError('');
    setConfirmed(false);
    try {
      const data = await preflightAltSync({
        run_id: run.id,
        site_target_id: siteTarget?.id,
        suggestion_ids: suggestionIds,
      });
      if (seq !== requestSeq.current) return;
      setPreflight(data);
    } catch (preflightError) {
      if (seq !== requestSeq.current) return;
      setPreflight(null);
      setError(altErrorMessage(preflightError));
    } finally {
      if (seq === requestSeq.current) setBusy(null);
    }
  }, [run, siteTarget?.id, suggestionIds, readiness.ready]);

  useEffect(() => {
    if (!open) {
      requestSeq.current += 1;
      setPreflight(null);
      setResult(null);
      setConfirmed(false);
      setError('');
      setBusy(null);
      return;
    }
    void loadPreflight();
    // 只在開啟、目標或建議清單改變時重跑；填入成功後的 run refresh 不應清掉結果。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, idsKey, run?.id, siteTarget?.id, readiness.ready]);

  const doFill = async () => {
    if (!preflight || !canSyncPreflight(preflight)) return;
    setBusy('fill');
    setError('');
    try {
      const data = await runAltSync({
        job_id: preflight.job_id,
        confirm: true,
        // 只寫入 Framer 專案，不 Publish；Publish 由使用者在 Framer 手動做。
        publish: false,
      });
      setResult(data);
      onFilled?.();
      if (data.status === 'succeeded') toast.success('已填入 Framer；未 Publish，請在 Framer 檢查後自行發佈。');
      else if (data.status === 'partial') toast.warning('部分填入；未 Publish，請檢查失敗項目。');
      else toast.error('填入失敗；未 Publish。');
    } catch (fillError) {
      setError(altErrorMessage(fillError));
      toast.error(altErrorMessage(fillError));
    } finally {
      setBusy(null);
    }
  };

  const projectBase =
    siteTarget?.framer_project_url || siteTarget?.framer_project_id || '';
  const mapping = preflightByKey(preflight);
  const summary = preflight?.summary ?? null;
  const confirmDisabled =
    !canManage || !preflight || !canSyncPreflight(preflight) || !confirmed || Boolean(busy);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <ShieldCheck size={17} className="text-[#0D9488]" />
            填入 Framer（不發佈）
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            這會把 ALT 寫入 Framer 專案，但<strong>不會 Publish</strong>。完成後請在 Framer 檢查，
            再由你手動按 Publish。Shopify 不在這個流程內。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 max-h-[58vh] space-y-3 overflow-y-auto pr-1">
          {!readiness.ready ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              <p className="font-medium">這個站點尚未開放填入</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {readiness.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {busy === 'preflight' ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-[#f8fafc] px-3 py-3 text-[12px] text-muted-foreground">
              <Loader2 size={14} className="animate-spin" />
              正在讀取 Framer 專案並建立圖片 → 圖層映射…
            </div>
          ) : null}

          {error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700">
              {error}
            </div>
          ) : null}

          {!result && preflight ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('ready'))}>
                  可填入 {preflight.summary.ready}
                </span>
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('conflict'))}>
                  衝突 {preflight.summary.conflict}
                </span>
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('unsupported'))}>
                  不支援 {preflight.summary.unsupported}
                </span>
                <span className="text-muted-foreground">共 {preflight.summary.total} 張</span>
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

              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[720px] text-left text-[11px]">
                  <thead className="bg-[#f8fafc] text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">圖片</th>
                      <th className="px-3 py-2 font-medium">Framer 映射</th>
                      <th className="px-3 py-2 font-medium">目前 ALT</th>
                      <th className="px-3 py-2 font-medium">新 ALT</th>
                      <th className="px-3 py-2 font-medium">狀態</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preflight.items.map((item) => (
                      <tr key={item.image_key || item.suggestion_id} className="border-t border-border/60 align-top">
                        <td className="max-w-[180px] px-3 py-2">
                          <p className="truncate font-medium text-[#0d1a2d]" title={item.image_url}>
                            {item.filename || item.image_url.split('/').pop() || '圖片'}
                          </p>
                          <p className="truncate text-[10px] text-muted-foreground">{item.image_key || '—'}</p>
                        </td>
                        <td className="max-w-[190px] px-3 py-2 text-muted-foreground">
                          <span className="line-clamp-2">{item.mapping_note || item.mapping_status}</span>
                          {item.external_object_id ? (
                            <p className="mt-0.5 truncate font-mono text-[10px]" title={item.external_object_id}>
                              {item.external_object_id}
                            </p>
                          ) : null}
                        </td>
                        <td className="max-w-[150px] px-3 py-2 text-muted-foreground">
                          <span className="line-clamp-2">{item.before_alt || '（空白）'}</span>
                        </td>
                        <td className="max-w-[180px] px-3 py-2 text-[#0d1a2d]">
                          <span className="line-clamp-2">{item.after_alt || '（裝飾圖 alt=""）'}</span>
                        </td>
                        <td className="px-3 py-2">
                          <span className={cn('rounded-full border px-2 py-0.5 text-[10px]', statusTone(item.status))}>
                            {item.status}
                          </span>
                          {item.conflict_reason ? (
                            <p className="mt-1 line-clamp-2 text-[10px] text-rose-600">{item.conflict_reason}</p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <label className="flex items-start gap-2 rounded-md border border-border bg-[#f8fafc] px-3 py-2 text-[11px] text-[#0d1a2d]">
                <Checkbox
                  checked={confirmed}
                  onCheckedChange={(value) => setConfirmed(value === true)}
                  disabled={Boolean(busy) || !canManage || !canSyncPreflight(preflight)}
                  aria-label="確認填入 Framer"
                  className="mt-0.5"
                />
                <span>
                  我已核對 mapping、目前 ALT 與新 ALT，確認寫入 {preflight.summary.ready} 張；
                  這次不會 Publish，完成後由我在 Framer 手動發佈。
                  {!canManage ? '（只有管理人員可以寫入）' : ''}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 bg-white text-[11px]"
                  onClick={() => onOpenChange(false)}
                  disabled={Boolean(busy)}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 gap-1.5 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
                  onClick={() => void doFill()}
                  disabled={confirmDisabled}
                >
                  {busy === 'fill' ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                  確認填入（不發佈）
                </Button>
              </div>
            </>
          ) : null}

          {result ? (
            <div className="space-y-3">
              <div
                className={cn(
                  'rounded-md border px-3 py-2 text-[11px] leading-relaxed',
                  result.status === 'succeeded'
                    ? 'border-teal-200 bg-[#f0fdfa] text-teal-800'
                    : result.status === 'partial'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700',
                )}
              >
                {result.status === 'succeeded'
                  ? `已填入 ${result.summary.succeeded} 張；未 Publish。`
                  : result.status === 'partial'
                    ? `部分填入 ${result.summary.succeeded}/${result.summary.total}；未 Publish。`
                    : '填入失敗；未 Publish。'}
                {' '}請在 Framer 檢查 ALT 後自行按 Publish。
              </div>

              <div className="space-y-1.5">
                {result.items.map((item) => {
                  const source = mapping.get(item.image_key);
                  const nodeUrl =
                    source?.external_object_id && projectBase
                      ? framerEditorNodeUrl(projectBase, source.external_object_id)
                      : '';
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-white px-3 py-2 text-[11px]"
                    >
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px]', statusTone(item.status))}>
                        {item.status}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground" title={item.image_key}>
                        {item.image_key || item.id}
                      </span>
                      {nodeUrl ? (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 bg-white px-2 text-[10px]"
                        >
                          <a href={nodeUrl} target="_blank" rel="noreferrer">
                            <ExternalLink size={10} />
                            開啟 Framer 圖層
                          </a>
                        </Button>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {result.summary.failed > 0 || result.summary.conflict > 0 || result.summary.unsupported > 0 ? (
                <p className="flex items-start gap-1 text-[10px] text-amber-800">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                  有失敗／衝突／不支援項目；請回 ALT Pilot 查看詳情，沒有被覆蓋的項目不會自動重試。
                </p>
              ) : null}

              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  className="h-8 bg-[#0D9488] px-3 text-[11px] text-white hover:bg-[#0b8076]"
                  onClick={() => onOpenChange(false)}
                >
                  完成
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
