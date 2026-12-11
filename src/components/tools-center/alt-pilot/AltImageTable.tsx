import { useState } from 'react';
import { Bot, Loader2, Sparkles } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  isRowSelectedApprovable,
  isRowSelectedToGenerate,
} from '@/lib/altActionState.ts';
import type { AltImageCandidate, AltRow } from '@/lib/altTypes.ts';
import { AltSuggestionRow } from './AltSuggestionRow';
import { imageIdentity, isSelectableRow } from './AltPilotUtils';

export interface AltImageTableProps {
  rows: AltRow[];
  selected: Set<string>;
  onToggle: (identity: string) => void;
  onToggleAll: () => void;
  onOpenDetail: (identity: string) => void;
  onCopy: (text: string) => void;
  onApprove: (id: string, alt: string, options?: { openFill?: boolean }) => void;
  onReject: (id: string) => void;
  onUnapprove: (id: string) => void;
  onRegenerate: (id: string) => void;
  onGenerateOne: (image: AltImageCandidate) => void;
  onSaveAlt: (id: string, alt: string) => void;
  onDraftChange: (id: string, alt: string) => void;
  onGenerateSelected: () => void;
  onApproveSelected: () => void;
  onRejectSelected: () => void;
  generating: boolean;
  progress: { done: number; total: number } | null;
  bulkBusy: boolean;
  busyForRow: (row: AltRow) => string | null;
  directFillEnabled?: boolean;
}

export function AltImageTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  onOpenDetail,
  onCopy,
  onApprove,
  onReject,
  onUnapprove,
  onRegenerate,
  onGenerateOne,
  onSaveAlt,
  onDraftChange,
  onGenerateSelected,
  onApproveSelected,
  onRejectSelected,
  generating,
  progress,
  bulkBusy,
  busyForRow,
  directFillEnabled = false,
}: AltImageTableProps) {
  const selectable = rows.filter(isSelectableRow);
  const selectedRows = selectable.filter((row) => selected.has(imageIdentity(row.image)));
  const allSelected = selectable.length > 0 && selectedRows.length === selectable.length;
  const someSelected = selectedRows.length > 0 && !allSelected;
  const selectedToGenerate = rows.filter((row) => isRowSelectedToGenerate(row, selected));
  const selectedApprovable = rows.filter((row) => isRowSelectedApprovable(row, selected));
  /**
   * 批量操作一律二次確認：預設全選之後，一次點擊就等於整頁的 Vision 呼叫或整批寫回，
   * 沒有確認就太容易誤觸。
   */
  const [confirmAction, setConfirmAction] = useState<'generate' | 'fill' | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const openConfirm = (action: 'generate' | 'fill') => {
    setConfirmAction(action);
    setConfirmOpen(true);
  };
  const generatingCount = selectedToGenerate.length;
  const fillingCount = selectedApprovable.length;

  return (
    <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0d1a2d]">圖片與 ALT</h2>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            生成時由 GrokBot 分析圖片主題並採集 Google「其他人也在搜」外部關鍵詞融入建議 ALT；批准時由 GrokBot 自動執行最輕量填入（裝飾圖建議{' '}
            <code className="rounded bg-[#f5f8fc] px-1">alt=""</code>）。預設全選整頁可處理的圖片，生成與填入都會先彈出確認。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-[12px]"
            onClick={onToggleAll}
            disabled={selectable.length === 0 || generating || bulkBusy}
          >
            {allSelected ? '取消全選' : '全選'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 bg-white px-3 text-[12px]"
            onClick={() => openConfirm('fill')}
            disabled={generating || bulkBusy || selectedApprovable.length === 0}
            title="先確認，再批准已有建議 ALT、且沒有硬性問題的圖片，並交由 GrokBot 填入"
          >
            {bulkBusy ? <Loader2 size={13} className="animate-spin" /> : <Bot size={13} />}
            填入ALT
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 bg-[#0D9488] px-3 text-[12px] text-white hover:bg-[#0b8076]"
            onClick={() => openConfirm('generate')}
            disabled={generating || bulkBusy || selectedToGenerate.length === 0}
            title="先確認，再對勾選的圖片呼叫 GrokBot 生成建議 ALT"
          >
            {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            生成 ALT（{selectedToGenerate.length}）
          </Button>
        </div>
      </div>

      {generating ? (
        <div className="border-b border-border bg-[#f0fdfa] px-4 py-2">
          <div className="mb-1 flex items-center justify-between text-[11px] text-teal-800">
            <span>GrokBot 正在採集 Google「其他人也在搜」關鍵詞並批次生成建議 ALT…</span>
            <span>
              {progress ? `${progress.done}/${progress.total}` : '準備中…'}
            </span>
          </div>
          <Progress
            value={progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 8}
            className="h-1.5 bg-teal-100"
          />
        </div>
      ) : null}

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open) setConfirmOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction === 'fill' ? '填入 ALT？' : '生成 ALT？'}
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-[12px] leading-relaxed">
              {confirmAction === 'fill' ? (
                <>
                  <span className="block">
                    將批准 <strong>{fillingCount}</strong>{' '}
                    張已有建議、且沒有硬性問題的圖片，並交給 GrokBot 用已登入的編輯器填入。寫入前會核對原來的 ALT，不一致就跳過。
                  </span>
                  <span className="block text-muted-foreground">
                    這個數字跟著勾選走；要改範圍請先取消勾選，再回來按「填入ALT」。
                  </span>
                </>
              ) : (
                <>
                  <span className="block">
                    將對選取的 <strong>{generatingCount}</strong> 張圖片呼叫 GrokBot：每張一次畫面分析與 Google「其他人也在搜」關鍵詞採集，分批送出（每批最多 6 張），需要一段時間並消耗今日配額。生成結果只寫入建議，不會自動批准或寫回網站。
                  </span>
                  {generatingCount > 20 ? (
                    <span className="block rounded border border-amber-200 bg-amber-50 p-2 text-amber-800">
                      這次會一次跑完整頁的 {generatingCount} 張。想中止就離開這個頁面（已完成的部分會保留，已消耗的呼叫不會退回），也可以取消後只勾你要的幾張。
                    </span>
                  ) : null}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirmAction;
                setConfirmOpen(false);
                if (action === 'fill') onApproveSelected();
                else if (action === 'generate') onGenerateSelected();
              }}
            >
              {confirmAction === 'fill' ? '確認填入' : `確認生成 ${generatingCount} 張`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {rows.length === 0 ? (
        <div className="px-6 py-14 text-center text-[13px] text-muted-foreground">
          這次分析沒有可處理的圖片。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[1080px]">
            <TableHeader>
              <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
                <TableHead className="w-10 pl-3">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    onCheckedChange={onToggleAll}
                    aria-label="全選圖片"
                    disabled={selectable.length === 0 || generating || bulkBusy}
                  />
                </TableHead>
                <TableHead className="w-[64px]">圖</TableHead>
                <TableHead className="w-[190px]">檔名／位置</TableHead>
                <TableHead className="w-[170px]">現有 ALT</TableHead>
                <TableHead className="w-[300px]">建議 ALT</TableHead>
                <TableHead className="w-[110px]">狀態／風險</TableHead>
                <TableHead className="w-[84px]">置信度</TableHead>
                <TableHead className="w-[176px] pr-3 text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const suggestion = row.suggestion;
                return (
                  <AltSuggestionRow
                    key={imageIdentity(row.image)}
                    row={row}
                    selected={selected.has(imageIdentity(row.image))}
                    onToggle={() => onToggle(imageIdentity(row.image))}
                    onOpenDetail={() => onOpenDetail(imageIdentity(row.image))}
                    onCopy={onCopy}
                    onApprove={(alt, options) => suggestion && onApprove(suggestion.id, alt, options)}
                    onReject={() => suggestion && onReject(suggestion.id)}
                    onUnapprove={() => suggestion && onUnapprove(suggestion.id)}
                    onRegenerate={() => suggestion && onRegenerate(suggestion.id)}
                    onGenerateOne={() => onGenerateOne(row.image)}
                    onSaveAlt={(alt) => suggestion && onSaveAlt(suggestion.id, alt)}
                    onDraftChange={(alt) => suggestion && onDraftChange(suggestion.id, alt)}
                    directFillEnabled={directFillEnabled}
                    busy={generating || bulkBusy || Boolean(busyForRow(row))}
                  />
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
