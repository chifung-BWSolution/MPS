import { useEffect, useState } from 'react';
import {
  ImageOff,
  Loader2,
  MoreHorizontal,
  PanelRightOpen,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TableCell, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ALT_LOCATION_LABELS, type AltRow } from '@/lib/altTypes.ts';
import { countChars } from '@/lib/altText.ts';
import { cn } from '@/lib/utils';
import { AltDisplayStatusPill, AltIssueHint } from './AltBadges';
import { displayAlt, hasGeneratedAlt, isSelectableRow, isWeakAlt } from './AltPilotUtils';
import { altDisplayStatusOf } from './altStatus';

/** ALT 建議長度上限（字元），超過就標紅提醒，但不阻止儲存。 */
const ALT_CHAR_LIMIT = 125;

/** 圓形圖示鈕：扁平淡描邊，hover 才上淡綠底。 */
const CIRCLE_BUTTON = cn(
  'h-8 w-8 shrink-0 rounded-full border border-[#0d1a2d]/12 bg-white p-0 text-[#64748b] shadow-none',
  'hover:border-[#0D9488]/45 hover:bg-[#f0fdfa] hover:text-[#0f766e]',
  'active:bg-[#dcf7f2]',
  'focus-visible:ring-2 focus-visible:ring-[#0D9488]/30 focus-visible:ring-offset-1',
  '[&_svg]:!size-[14px]',
);

export interface AltSuggestionRowProps {
  row: AltRow;
  selected: boolean;
  onToggle: () => void;
  onOpenDetail: () => void;
  onApprove: (alt: string, options?: { openFill?: boolean }) => void;
  onUnapprove: () => void;
  onRegenerate: () => void;
  onGenerateOne: () => void;
  onSaveAlt: (alt: string) => void;
  onDraftChange: (alt: string) => void;
  /** true = 標記為純裝飾圖片（留空）；false = 取消這個標記。 */
  onMarkDecorative: (decorative: boolean) => void;
  busy: boolean;
}

function hasHardIssue(suggestion: AltRow['suggestion']): boolean {
  return Boolean(suggestion?.issues.some((issue) => issue.severity === 'hard'));
}

export function AltSuggestionRow({
  row,
  selected,
  onToggle,
  onOpenDetail,
  onApprove,
  onUnapprove,
  onRegenerate,
  onGenerateOne,
  onSaveAlt,
  onDraftChange,
  onMarkDecorative,
  busy,
}: AltSuggestionRowProps) {
  const suggestion = row.suggestion;
  const selectable = isSelectableRow(row);
  const [draft, setDraft] = useState(suggestion?.suggested_alt || '');
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setDraft(suggestion?.suggested_alt || '');
  }, [suggestion?.id, suggestion?.suggested_alt]);

  const status = altDisplayStatusOf(row);
  const generated = hasGeneratedAlt(suggestion);
  const decorative = Boolean(suggestion?.decorative);
  const approved = suggestion?.status === 'approved';
  const savedAlt = displayAlt(suggestion);
  const charCount = countChars(draft);
  const overLimit = charCount > ALT_CHAR_LIMIT;
  const currentAlt = (row.image.currentAlt || '').trim();
  const currentAltWeak = isWeakAlt(currentAlt);
  const hoverDetail = [row.image.filename || '未命名圖片', row.image.url].filter(Boolean).join('\n');

  const approveDisabled =
    busy ||
    !suggestion ||
    decorative === false &&
      (status === 'empty' ||
        status === 'failed' ||
        hasHardIssue(suggestion) ||
        draft.trim().length === 0);

  return (
    <TableRow className={cn('align-top', selected ? 'bg-[#f0fdfa]/60' : undefined)}>
      <TableCell className="w-10 pl-3 pt-4">
        <Checkbox
          checked={selected}
          disabled={!selectable || busy}
          onCheckedChange={onToggle}
          aria-label={`選擇 ${row.image.filename || '圖片'}`}
        />
      </TableCell>

      <TableCell className="w-[132px] pt-3">
        <button
          type="button"
          onClick={onOpenDetail}
          title={hoverDetail}
          className="group relative block h-16 w-24 overflow-hidden rounded-md border border-border bg-[#f5f8fc]"
          aria-label={`查看 ${row.image.filename || '圖片'} 詳情`}
        >
          {thumbFailed ? (
            <span className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageOff size={18} />
            </span>
          ) : (
            <img
              src={row.image.url}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={() => setThumbFailed(true)}
            />
          )}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center text-[10px] text-white opacity-0 transition-opacity group-hover:opacity-100">
            查看詳情
          </span>
        </button>
        <p className="mt-1 text-[10px] text-muted-foreground">
          {ALT_LOCATION_LABELS[row.image.location]}
        </p>
      </TableCell>

      {/* 目前網站上的 ALT：先看清現況，才知道該不該覆蓋。 */}
      <TableCell className="w-[210px] pt-3">
        <span
          className={cn(
            'inline-block max-w-full truncate rounded border px-1.5 py-0.5 align-top text-[11px]',
            currentAlt === ''
              ? 'border-dashed border-border text-muted-foreground'
              : currentAltWeak
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-border bg-[#f8fafc] text-[#334155]',
          )}
          title={currentAlt || '（空白，沒有 ALT）'}
        >
          {currentAlt || '（空白，沒有 ALT）'}
        </span>
        {currentAlt && currentAltWeak ? (
          <p className="mt-1 text-[10px] text-amber-700">ALT 品質不佳，建議重寫</p>
        ) : null}
      </TableCell>

      <TableCell className="min-w-[280px] pt-3">
        {decorative ? (
          <div className="rounded-md border border-dashed border-border bg-[#f8fafc] px-3 py-2 text-[12px] text-muted-foreground">
            純排版裝飾圖，更新時會留空，不需要 ALT。
          </div>
        ) : (
          <div className="relative">
            <Textarea
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                onDraftChange(event.target.value);
              }}
              onBlur={() => {
                const next = draft.trim();
                if (next !== (suggestion?.suggested_alt || '').trim()) onSaveAlt(next);
              }}
              rows={2}
              disabled={busy || !suggestion}
              placeholder={suggestion ? '可在此修改 ALT' : '尚未生成 ALT'}
              className="min-h-[58px] resize-y bg-white pb-6 pr-14 text-[12px] leading-relaxed"
              aria-label={`${row.image.filename || '圖片'} 的建議 ALT`}
            />
            <span
              className={cn(
                'pointer-events-none absolute bottom-1.5 right-2 text-[10px]',
                overLimit ? 'text-rose-600' : 'text-muted-foreground',
              )}
            >
              {charCount} / {ALT_CHAR_LIMIT}
            </span>
          </div>
        )}
      </TableCell>

      <TableCell className="w-[260px] pr-3 pt-3">
        {/*
          狀態與操作：藥丸收成一小行，下面固定 2×2。
          左邊兩顆圓鈕（詳情、更多），右邊兩顆方形鈕（確認採用、重新生成），
          非必要動作（標記純裝飾／取消標記）收進「更多」。
        */}
        <div className="flex min-w-0 items-center gap-1">
          <AltDisplayStatusPill status={status} compact />
          {generated && suggestion && suggestion.issues.length > 0 ? (
            <AltIssueHint issues={suggestion.issues} />
          ) : null}
        </div>

        <div className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={CIRCLE_BUTTON}
            onClick={onOpenDetail}
            title="查看詳情"
            aria-label="查看詳情"
          >
            <PanelRightOpen />
          </Button>

          {approved ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 w-full justify-center border-[#0d1a2d]/12 bg-white px-2 text-[12px] font-medium text-[#334155] shadow-none hover:bg-[#f8fafc]"
              onClick={onUnapprove}
              disabled={busy}
            >
              取消確認
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-9 w-full justify-center gap-1 bg-[#0D9488] px-2 text-[12px] font-medium text-white shadow-none hover:bg-[#0b8076]"
              onClick={() => onApprove(decorative ? '' : draft.trim(), { openFill: false })}
              disabled={approveDisabled}
              title="確認這張圖片的 ALT，稍後一併更新至網站"
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              確認採用
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={CIRCLE_BUTTON}
                disabled={busy}
                title="更多操作"
                aria-label="更多操作"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="bottom" className="w-[220px]">
              <DropdownMenuItem onSelect={onOpenDetail}>查看詳情</DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => onMarkDecorative(!decorative)}
                disabled={!suggestion || busy}
              >
                {decorative ? '取消純裝飾標記' : '標記為純排版裝飾圖（留空）'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 w-full justify-center gap-1 border-[#0d1a2d]/12 bg-white px-2 text-[12px] font-medium text-[#334155] shadow-none hover:border-[#0D9488]/45 hover:bg-[#f0fdfa] hover:text-[#0f766e]"
            onClick={suggestion ? onRegenerate : onGenerateOne}
            disabled={busy}
            title={generated ? '重新生成 ALT' : '生成 ALT'}
          >
            {busy ? (
              <Loader2 className="animate-spin" />
            ) : generated ? (
              <RefreshCw />
            ) : (
              <Sparkles />
            )}
            {generated ? '重新生成' : '生成說明'}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
