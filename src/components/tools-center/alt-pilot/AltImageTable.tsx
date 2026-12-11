import { useMemo, useState } from 'react';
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
import { cn } from '@/lib/utils';
import { imageIdentity, isSelectableRow, isWeakAlt } from './AltPilotUtils';
import { altDisplayStatusOf } from './altStatus';
import { AltSuggestionRow } from './AltSuggestionRow';

type AltTableFilter = 'all' | 'missing' | 'check' | 'review' | 'confirmed';

const FILTERS: Array<{ key: AltTableFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'missing', label: '未寫 ALT' },
  { key: 'check', label: '建議人手檢查' },
  { key: 'review', label: '待確認' },
  { key: 'confirmed', label: '已確認' },
];

export interface AltImageTableProps {
  rows: AltRow[];
  selected: Set<string>;
  onToggle: (identity: string) => void;
  /** 全選／取消全選「目前篩選看得到的」可處理圖片。 */
  onToggleAll: (identities: string[]) => void;
  onOpenDetail: (identity: string) => void;
  onApprove: (id: string, alt: string, options?: { openFill?: boolean }) => void;
  onUnapprove: (id: string) => void;
  onRegenerate: (id: string) => void;
  onGenerateOne: (image: AltImageCandidate) => void;
  onSaveAlt: (id: string, alt: string) => void;
  onDraftChange: (id: string, alt: string) => void;
  onMarkDecorative: (id: string, decorative: boolean) => void;
  onGenerateSelected: () => void;
  /** 批次確認：把所有「已生成且非建議人手檢查」的 ALT 一次設為已確認。 */
  onApproveConfirmed?: () => void;
  confirmingAll?: boolean;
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
  onApproveConfirmed,
  confirmingAll = false,
  generating,
  progress,
  bulkBusy,
  busyForRow,
}: AltImageTableProps) {
  const [filter, setFilter] = useState<AltTableFilter>('all');

  const counts = useMemo(() => {
    let missing = 0;
    let check = 0;
    let review = 0;
    let confirmed = 0;
    for (const row of rows) {
      if (isWeakAlt(row.image.currentAlt)) missing += 1;
      const status = altDisplayStatusOf(row);
      if (status === 'check') check += 1;
      else if (status === 'review') review += 1;
      else if (status === 'ready' || status === 'updated') confirmed += 1;
    }
    return { all: rows.length, missing, check, review, confirmed };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filter === 'all') return rows;
    return rows.filter((row) => {
      if (filter === 'missing') return isWeakAlt(row.image.currentAlt);
      const status = altDisplayStatusOf(row);
      if (filter === 'check') return status === 'check';
      if (filter === 'review') return status === 'review';
      return status === 'ready' || status === 'updated';
    });
  }, [rows, filter]);

  const selectable = visibleRows.filter(isSelectableRow);
  const selectedRows = selectable.filter((row) => selected.has(imageIdentity(row.image)));
  const allSelected = selectable.length > 0 && selectedRows.length === selectable.length;
  const someSelected = selectedRows.length > 0 && !allSelected;
  const selectedToGenerate = rows.filter((row) => isRowSelectedToGenerate(row, selected));
  const generatingCount = selectedToGenerate.length;
  const confirmableCount = rows.filter(
    (row) =>
      row.suggestion != null &&
      row.suggestion.status !== 'approved' &&
      row.suggestion.status !== 'rejected' &&
      (row.suggestion.decorative || row.suggestion.suggested_alt.trim().length > 0) &&
      altDisplayStatusOf(row) !== 'check' &&
      altDisplayStatusOf(row) !== 'updated',
  ).length;

  /**
   * 一鍵生成會一次呼叫整批圖片，收費與時間都不輕，所以仍然先確認一次。
   * 文案用營運看得懂的說法，不出現任何技術名詞。
   */
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
      {/* 篩選：先聚焦問題圖片，不必在幾十張圖裡找。 */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setFilter(item.key)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors',
              filter === item.key
                ? 'border-teal-300 bg-[#f0fdfa] font-medium text-[#0f766e]'
                : 'border-[rgba(13,26,45,0.08)] bg-white text-[#334155] hover:border-[rgba(13,26,45,0.16)]',
            )}
          >
            {item.label}
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {counts[item.key]}
            </span>
          </button>
        ))}
        <span className="ml-auto text-[11px] text-muted-foreground">
          顯示 {visibleRows.length} / {rows.length} 張
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Checkbox
            checked={allSelected ? true : someSelected ? 'indeterminate' : false}
            onCheckedChange={() =>
              onToggleAll(selectable.map((row) => imageIdentity(row.image)))
            }
            aria-label="全選需要處理的圖片"
            disabled={selectable.length === 0 || generating || bulkBusy}
          />
          <span className="text-[12px] text-[#0d1a2d]">
            {allSelected ? '取消全選' : '全選需要處理的'}
          </span>
          <span className="text-[11px] text-muted-foreground">
            已選 {selectedRows.length} / {selectable.length} 張
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onApproveConfirmed ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 bg-white px-3 text-[12px]"
              onClick={onApproveConfirmed}
              disabled={confirmingAll || generating || bulkBusy || confirmableCount === 0}
              title="把已生成、且不需要人手檢查的 ALT 一次確認採用"
            >
              {confirmingAll ? <Loader2 size={13} className="animate-spin" /> : null}
              批次確認採用（{confirmableCount}）
            </Button>
          ) : null}

          <Button
            type="button"
            size="sm"
            className="h-8 gap-1.5 bg-[#0D9488] px-3 text-[12px] text-white hover:bg-[#0b8076]"
            onClick={() => setConfirmOpen(true)}
            disabled={generating || bulkBusy || generatingCount === 0}
            title="為勾選的圖片一次生成建議 ALT"
          >
            {generating ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            生成勾選的 ALT（{generatingCount}）
          </Button>
        </div>
      </div>

      {generating ? (
        <div className="border-b border-border bg-[#f0fdfa] px-4 py-2">
          <div className="mb-1 flex items-center justify-between text-[11px] text-teal-800">
            <span>正在生成 ALT，請稍候…</span>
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
            <AlertDialogTitle>生成 {generatingCount} 張圖片的 ALT？</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-[12px] leading-relaxed">
              <span className="block">
                系統會逐張看圖並參考本頁內容，為已勾選的 {generatingCount} 張圖片寫出建議 ALT。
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

      {visibleRows.length === 0 ? (
        <div className="px-6 py-14 text-center text-[13px] text-muted-foreground">
          {rows.length === 0 ? '這次掃描沒有找到可處理的圖片。' : '這個篩選條件下沒有圖片。'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[1140px]">
            <TableHeader>
              <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
                <TableHead className="w-10 pl-3" aria-label="選取" />
                <TableHead className="w-[132px]">圖片</TableHead>
                <TableHead className="w-[210px]">目前網站上的 ALT</TableHead>
                <TableHead className="min-w-[280px]">建議 ALT</TableHead>
                <TableHead className="w-[260px] pr-3">狀態與操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.map((row) => {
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
