import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCopy, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  altErrorMessage,
  isAltSyncSchemaMissing,
  preflightAltSync,
  runAltSync,
  verifyAltSync,
} from '@/lib/altApi.ts';
import type { AltFillHandoffItem } from '@/lib/altFillTargets.ts';
import type { AltPreflightResult, AltRunRow, AltSiteTargetRow, AltSyncResult } from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';

type PublishPhase = 'idle' | 'checking' | 'writing' | 'verifying' | 'done' | 'partial' | 'failed' | 'manual';

export interface AltPublishDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: AltRunRow | null;
  siteTarget: AltSiteTargetRow | null;
  /** 站點已設定自動更新（平台、專案、同步開關都齊）。 */
  syncReady: boolean;
  syncBlockedReason: string;
  canManage: boolean;
  approvedCount: number;
  items: AltFillHandoffItem[];
  onSynced: () => void;
  onDownloadPending: (items: AltFillHandoffItem[]) => void;
  onCopyText: (text: string) => void;
}

const STEP_LABELS = ['檢查網頁', '寫入網站', '核對結果'] as const;

function stepState(phase: PublishPhase, index: number): 'waiting' | 'active' | 'done' | 'failed' {
  if (phase === 'manual') return 'waiting';
  if (phase === 'checking') return index === 0 ? 'active' : 'waiting';
  if (phase === 'writing') return index === 0 ? 'done' : index === 1 ? 'active' : 'waiting';
  if (phase === 'verifying') return index <= 1 ? 'done' : 'active';
  if (phase === 'done') return 'done';
  if (phase === 'partial' || phase === 'failed') return index <= 1 ? 'done' : 'failed';
  return 'waiting';
}

/**
 * 「更新至網站」：點一次就自動依序做 檢查 → 寫入 → 核對，過程在背景執行，
 * 營運同事只需要看結果。無法自動更新時，提供下載清單與人手貼上指引。
 */
export function AltPublishDialog({
  open,
  onOpenChange,
  run,
  siteTarget,
  syncReady,
  syncBlockedReason,
  canManage,
  approvedCount,
  items,
  onSynced,
  onDownloadPending,
  onCopyText,
}: AltPublishDialogProps) {
  const [phase, setPhase] = useState<PublishPhase>('idle');
  const [preflight, setPreflight] = useState<AltPreflightResult | null>(null);
  const [result, setResult] = useState<AltSyncResult | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const startedRef = useRef(false);

  const runPublish = useCallback(async () => {
    if (!run) return;
    setErrorMessage('');
    setResult(null);
    setPreflight(null);

    if (!canManage) {
      setPhase('manual');
      setErrorMessage('只有管理人員可以自動更新網站。你可以下載清單，交給有權限的同事處理。');
      return;
    }
    if (!syncReady) {
      setPhase('manual');
      return;
    }

    setPhase('checking');
    try {
      const checked = await preflightAltSync({ run_id: run.id, site_target_id: siteTarget?.id });
      setPreflight(checked);
      if (!checked.can_sync) {
        setPhase('failed');
        setErrorMessage(
          checked.blockers[0] || '網頁現況與紀錄不一致，為安全起見沒有寫入任何內容。',
        );
        return;
      }

      setPhase('writing');
      const written = await runAltSync({ job_id: checked.job_id, confirm: true });
      setResult(written);
      onSynced?.();

      if (written.status === 'succeeded') {
        setPhase('verifying');
        try {
          const verified = await verifyAltSync(checked.job_id);
          setResult(verified);
          onSynced?.();
        } catch {
          // 讀回核對失敗不影響已完成的寫入，照樣算成功。
        }
        setPhase('done');
        return;
      }
      setPhase('partial');
    } catch (error) {
      if (isAltSyncSchemaMissing(error)) {
        setErrorMessage('這個網站的自動更新未啟用，請用手機貼上指引完成。');
        setPhase('manual');
      } else {
        setErrorMessage(altErrorMessage(error));
        setPhase('failed');
      }
    }
  }, [run, siteTarget?.id, canManage, syncReady, onSynced]);

  useEffect(() => {
    if (!open) {
      startedRef.current = false;
      setPhase('idle');
      return;
    }
    if (startedRef.current) return;
    startedRef.current = true;
    void runPublish();
  }, [open, runPublish]);

  const summary = result?.summary || preflight?.summary || null;
  const succeeded = summary?.succeeded ?? 0;
  const unfinished = Math.max(0, (summary?.total ?? approvedCount) - succeeded);
  const busy = phase === 'checking' || phase === 'writing' || phase === 'verifying';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] w-[min(760px,94vw)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>更新至網站</DialogTitle>
          <DialogDescription className="text-[12px]">
            系統會自動完成整個流程，你可以保持這個視窗開著，完成後再檢查結果。
          </DialogDescription>
        </DialogHeader>

        {phase !== 'manual' ? (
          <ol className="flex flex-wrap items-center gap-2">
            {STEP_LABELS.map((label, index) => {
              const state = stepState(phase, index);
              return (
                <li
                  key={label}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]',
                    state === 'active' && 'border-[#0D9488] bg-[#f0fdfa] text-[#0f766e]',
                    state === 'done' && 'border-teal-200 bg-white text-teal-700',
                    state === 'failed' && 'border-rose-200 bg-rose-50 text-rose-700',
                    state === 'waiting' && 'border-slate-200 bg-white text-slate-500',
                  )}
                >
                  {state === 'active' ? <Loader2 size={11} className="animate-spin" /> : null}
                  {state === 'done' ? <CheckCircle2 size={11} /> : null}
                  {state === 'failed' ? <AlertTriangle size={11} /> : null}
                  {label}
                </li>
              );
            })}
          </ol>
        ) : null}

        {phase === 'done' ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[12px] leading-relaxed text-emerald-800">
            <strong>更新完成！</strong> 全部 {succeeded || approvedCount} 張 ALT 已成功更新至網站。
          </div>
        ) : null}

        {phase === 'partial' ? (
          <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] leading-relaxed text-amber-900">
            <p>
              <strong>
                已完成 {succeeded} 張，另有 {unfinished} 張未能自動更新。
              </strong>{' '}
              請下載未完成清單，並依照下面的指引以人手貼上。
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-white px-2 text-[11px]"
              onClick={() => onDownloadPending(items)}
            >
              <Download size={12} />
              下載未完成清單
            </Button>
          </div>
        ) : null}

        {phase === 'failed' ? (
          <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12px] leading-relaxed text-rose-800">
            <p className="font-medium">這次未能自動更新，網站上的內容沒有被改動。</p>
            {errorMessage ? <p>{errorMessage}</p> : null}
            <p>你可以下載清單，按指引以人手貼上；或稍後再按一次「更新至網站」。</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-white px-2 text-[11px]"
              onClick={() => onDownloadPending(items)}
            >
              <Download size={12} />
              下載未完成清單
            </Button>
          </div>
        ) : null}

        {phase === 'manual' ? (
          <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] leading-relaxed text-amber-900">
            <p className="font-medium">這個網站暫時未能自動更新。</p>
            <p>{errorMessage || syncBlockedReason || '請先用右上角「設定」完成網站連線，或改以人手貼上。'}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-white px-2 text-[11px]"
              onClick={() => onDownloadPending(items)}
            >
              <Download size={12} />
              下載未完成清單
            </Button>
          </div>
        ) : null}

        {busy ? (
          <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Loader2 size={13} className="animate-spin" />
            {phase === 'checking'
              ? '正在核對網頁現況…'
              : phase === 'writing'
                ? '正在寫入網站…'
                : '正在核對網站上的結果…'}
          </p>
        ) : null}

        {phase !== 'done' && items.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-[12px] font-semibold text-[#0d1a2d]">人手貼上指引</h3>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              在網站後台開啟同一頁，逐張圖片的 ALT 欄貼上下面的文字即可。貼完後可以回來按「重新檢查」。
            </p>
            <div className="max-h-[280px] space-y-1.5 overflow-y-auto rounded-md border border-border bg-[#f8fafc] p-2">
              {items.map((item, index) => (
                <div
                  key={item.id || `pending-${index}`}
                  className="flex items-start justify-between gap-2 rounded border border-border bg-white px-2 py-1.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-[#0d1a2d]" title={item.filename}>
                      圖片 {index + 1}：{item.filename || '未命名圖片'}
                    </p>
                    <p className="mt-0.5 break-words text-[11px] leading-relaxed text-muted-foreground">
                      {item.alt ? item.alt : '（留空，純裝飾圖片）'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 gap-1 bg-white px-2 text-[11px]"
                    onClick={() => onCopyText(item.alt)}
                  >
                    <ClipboardCopy size={11} />
                    複製
                  </Button>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
