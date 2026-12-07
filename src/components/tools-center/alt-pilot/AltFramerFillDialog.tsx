import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { altErrorMessage, preflightAltSync } from '@/lib/altApi.ts';
import { copyTextToClipboard } from '@/lib/altCsv.ts';
import { siteTargetSyncReadiness } from '@/lib/altSiteTargets.ts';
import { framerEditorNodeUrl, resolveAltFillTarget } from '@/lib/altFillTargets.ts';
import type {
  AltPreflightResult,
  AltRunRow,
  AltSiteTargetRow,
  AltSyncItemStatus,
} from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';

export interface AltFramerFillDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  run: AltRunRow | null;
  siteTarget: AltSiteTargetRow | null;
  suggestionIds: string[];
}

function statusTone(status: AltSyncItemStatus | string): string {
  if (status === 'ready') return 'border-teal-200 bg-[#f0fdfa] text-teal-800';
  if (status === 'conflict' || status === 'failed') return 'border-rose-200 bg-rose-50 text-rose-700';
  if (status === 'unsupported') return 'border-amber-200 bg-amber-50 text-amber-800';
  return 'border-border bg-white text-muted-foreground';
}

async function copyText(text: string, successMessage: string): Promise<void> {
  const copied = await copyTextToClipboard(text);
  if (copied) toast.success(successMessage);
  else toast.warning('剪貼簿被瀏覽器拒絕，請手動選取 ALT 複製。');
}

export function AltFramerFillDialog({
  open,
  onOpenChange,
  run,
  siteTarget,
  suggestionIds,
}: AltFramerFillDialogProps) {
  const [preflight, setPreflight] = useState<AltPreflightResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestSeq = useRef(0);

  const idsKey = suggestionIds.join('|');
  const readiness = siteTargetSyncReadiness(siteTarget);

  const loadMapping = useCallback(async () => {
    const seq = ++requestSeq.current;
    setPreflight(null);
    setError('');
    if (!run || suggestionIds.length === 0) {
      setError('沒有可定位的已批准 ALT。');
      return;
    }
    if (!readiness.ready) {
      return;
    }
    setBusy(true);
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
      setError(altErrorMessage(preflightError));
    } finally {
      if (seq === requestSeq.current) setBusy(false);
    }
  }, [run, siteTarget?.id, suggestionIds, readiness.ready]);

  useEffect(() => {
    if (!open) {
      requestSeq.current += 1;
      setPreflight(null);
      setError('');
      setBusy(false);
      return;
    }
    void loadMapping();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, idsKey, run?.id, siteTarget?.id, readiness.ready]);

  const projectBase =
    siteTarget?.framer_project_url || siteTarget?.framer_project_id || '';
  const projectUrl = siteTarget
    ? resolveAltFillTarget({
        platform: 'framer',
        pageUrl: run?.page_url || '',
        siteTarget,
      }).url
    : '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[16px]">
            <CheckCircle2 size={17} className="text-[#0D9488]" />
            填入 Framer
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed">
            開啟 Framer 對應圖層，並把 ALT 複製到剪貼簿；貼上由你在 Framer 完成。
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 max-h-[58vh] space-y-3 overflow-y-auto pr-1">
          {!readiness.ready ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              <p className="font-medium">這個站點尚未開啟 Framer 定位</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {readiness.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {busy ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-[#f8fafc] px-3 py-3 text-[12px] text-muted-foreground">
              <Loader2 size={14} className="animate-spin" />
              正在找出圖片對應的 Framer 圖層…
            </div>
          ) : null}

          {error ? (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700">
              {error}
            </div>
          ) : null}

          {preflight ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('ready'))}>
                  可定位 {preflight.summary.ready}
                </span>
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('conflict'))}>
                  衝突 {preflight.summary.conflict}
                </span>
                <span className={cn('rounded-full border px-2 py-0.5', statusTone('unsupported'))}>
                  不支援 {preflight.summary.unsupported}
                </span>
              </div>

              {preflight.blockers.length > 0 ? (
                <ul className="space-y-1 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                  {preflight.blockers.map((blocker) => (
                    <li key={blocker}>· {blocker}</li>
                  ))}
                </ul>
              ) : null}

              <div className="space-y-2">
                {preflight.items.map((item) => {
                  const nodeUrl =
                    item.external_object_id && projectBase
                      ? framerEditorNodeUrl(projectBase, item.external_object_id)
                      : '';
                  const decorative = !item.after_alt;
                  return (
                    <div
                      key={item.image_key || item.suggestion_id}
                      className="rounded-lg border border-border bg-white px-3 py-2"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#0d1a2d]" title={item.image_url}>
                          {item.filename || item.image_url.split('/').pop() || '圖片'}
                        </span>
                        <span className={cn('rounded-full border px-2 py-0.5 text-[10px]', statusTone(item.status))}>
                          {item.status}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        {item.mapping_note || item.mapping_status}
                        {item.external_object_id ? ` · node ${item.external_object_id}` : ''}
                      </p>
                      <p className="mt-1 break-words text-[12px] leading-relaxed text-[#0d1a2d]">
                        {decorative ? '（裝飾圖，ALT 留空）' : item.after_alt}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {nodeUrl ? (
                          <Button
                            asChild
                            size="sm"
                            className="h-7 gap-1 bg-[#0D9488] px-2.5 text-[11px] text-white hover:bg-[#0b8076]"
                          >
                            <a href={nodeUrl} target="_blank" rel="noreferrer">
                              <ExternalLink size={11} />
                              開啟 Framer 圖層
                            </a>
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 bg-white px-2.5 text-[11px]"
                          onClick={() => void copyText(item.after_alt || '', '已複製 ALT')}
                        >
                          <Copy size={11} />
                          複製 ALT
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <p className="text-[10px] text-muted-foreground">
                  沒有寫入 Framer；ALT 只放在剪貼簿。
                </p>
                <div className="flex items-center gap-1.5">
                  {projectUrl ? (
                    <Button
                      asChild
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5 bg-white text-[11px]"
                    >
                      <a href={projectUrl} target="_blank" rel="noreferrer">
                        <ExternalLink size={12} />
                        開啟 Framer 專案
                      </a>
                    </Button>
                  ) : null}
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
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
