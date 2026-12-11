import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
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
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isRowSelectedToGenerate } from '@/lib/altActionState.ts';
import type { AltImageCandidate, AltRow } from '@/lib/altTypes.ts';
import { imageIdentity, isSelectableRow } from './AltPilotUtils';
import { AltSuggestionRow } from './AltSuggestionRow';

export interface AltImageTableProps {
  rows: AltRow[];
  selected: Set<string>;
  onToggle: (identity: string) => void;
  onToggleAll: () => void;
  onOpenDetail: (identity: string) => void;
  onApprove: (id: string, alt: string, options?: { openFill?: boolean }) => void;
  onUnapprove: (id: string) => void;
  onRegenerate: (id: string) => void;
  onGenerateOne: (image: AltImageCandidate) => void;
  onSaveAlt: (id: string, alt: string) => void;
  onDraftChange: (id: string, alt: string) => void;
  onMarkDecorative: (id: string, decorative: boolean) => void;
  onGenerateSelected: () => void;
  generating: boolean;
  progress: { done: number; total: number } | null;
  bulkBusy: boolean;
  busyForRow: (row: AltRow) => string | null;
}

export function AltImageTable({
  rows,
  selected,
  onToggle,
  onToggleAll,
  onOpenDetail,
  onApprove,
  onUnapprove,
  onRegenerate,
  onGenerateOne,
  onSaveAlt,
  onDraftChange,
  onMarkDecorative,
  onGenerateSelected,
  generating,
  progress,
  bulkBusy,
  busyForRow,
}: AltImageTableProps) {
  const selectable = rows.filter(isSelectableRow);
  const selectedRows = selectable.filter((row) => selected.has(imageIdentity(row.image)));
  const allSelected = selectable.length > 0 && selectedRows.length === selectable.length;
  const someSelected = selectedRows.length > 0 && !allSelected;
  const selectedToGenerate = rows.filter((row) => isRowSelectedToGenerate(row, selected));
  const generatingCount = selectedToGenerate.length;

  /**
   * 一鍵生成會一次呼叫整批圖片，收費與時間都不輕，所以仍然先確認一次。
   * 文案用營運看得懂的說法，不出現任何技術名詞。
   */
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Checkbox
            checked={allSelected ? true : someSelected ? 'indeterminate' : false}
            onCheckedChange={onToggleAll}
            aria-label="全選圖片"
            disabled={selectable.length === 0 || generating || bulkBusy}
          />
          <span className="text-[12px] text-[#0d1a2d]">
            {allSelected ? '取消全選' : '全選'}
          </span>
          <span className="text-[11px] text-muted-foreground">
            已選 {selectedRows.length} / {selectable.length} 張
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 bg-[#0D9488] px-3 text-[12px] text-white hover:bg-[#0b8076]"
          onClick={() => setConfirmOpen(true)}
          disabled={generating || bulkBusy || generatingCount === 0}
          title="為勾選的圖片一次生成建議說明"
        >
          {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          一鍵生成全部說明
        </Button>
      </div>

      {generating ? (
        <div className="border-b border-border bg-[#f0fdfa] px-4 py-2">
          <div className="mb-1 flex items-center justify-between text-[11px] text-teal-800">
            <span>正在生成說明，請稍候…</span>
            <span>{progress ? `${progress.done} / ${progress.total}` : '準備中…'}</span>
          </div>
          <Progress
            value={progress && progress.total > 0 ? (progress.done / progress.total) * 100 : 8}
            className="h-1.5 bg-teal-100"
          />
        </div>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>生成 {generatingCount} 張圖片的說明？</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-[12px] leading-relaxed">
              <span className="block">
                系統會逐張看圖並參考本頁內容，為已勾選的 {generatingCount} 張圖片寫出建議說明。
                生成需要一點時間，並會用掉今日額度；結果只會填入表格，不會自動更新到網站。
              </span>
              {generatingCount > 20 ? (
                <span className="block rounded border border-amber-200 bg-amber-50 p-2 text-amber-800">
                  這次一次處理 {generatingCount} 張，需時較長。可以取消後只勾選要處理的幾張。
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                onGenerateSelected();
              }}
            >
              確認生成
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {rows.length === 0 ? (
        <div className="px-6 py-14 text-center text-[13px] text-muted-foreground">
          這次掃描沒有找到可處理的圖片。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
                <TableHead className="w-10 pl-3" aria-label="選取" />
                <TableHead className="w-[132px]">圖片預覽</TableHead>
                <TableHead className="min-w-[280px]">建議 ALT 說明</TableHead>
                <TableHead className="w-[248px] pr-3">狀態與操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const suggestion = row.suggestion;
                const identity = imageIdentity(row.image);
                return (
                  <AltSuggestionRow
                    key={identity}
                    row={row}
                    selected={selected.has(identity)}
                    onToggle={() => onToggle(identity)}
                    onOpenDetail={() => onOpenDetail(identity)}
                    onApprove={(alt, options) => suggestion && onApprove(suggestion.id, alt, options)}
                    onUnapprove={() => suggestion && onUnapprove(suggestion.id)}
                    onRegenerate={() => suggestion && onRegenerate(suggestion.id)}
                    onGenerateOne={() => onGenerateOne(row.image)}
                    onSaveAlt={(alt) => suggestion && onSaveAlt(suggestion.id, alt)}
                    onDraftChange={(alt) => suggestion && onDraftChange(suggestion.id, alt)}
                    onMarkDecorative={(decorative) =>
                      suggestion && onMarkDecorative(suggestion.id, decorative)
                    }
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
