import { useEffect, useState } from 'react';
import { ImageOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TableCell, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { ALT_LOCATION_LABELS, type AltRow } from '@/lib/altTypes.ts';
import { countChars } from '@/lib/altText.ts';
import { cn } from '@/lib/utils';
import { AltDisplayStatusPill, AltIssueHint } from './AltBadges';
import { displayAlt, hasGeneratedAlt, isSelectableRow } from './AltPilotUtils';
import { altDisplayStatusOf } from './altStatus';

/** ALT 建議長度上限（字元），超過就標紅提醒，但不阻止儲存。 */
const ALT_CHAR_LIMIT = 125;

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

      <TableCell className="min-w-[280px] pt-3">
        {decorative ? (
          <div className="rounded-md border border-dashed border-border bg-[#f8fafc] px-3 py-2 text-[12px] text-muted-foreground">
            純裝飾圖片，更新時會留空，不需要文字說明。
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
              placeholder={suggestion ? '可在此修改說明' : '尚未生成說明'}
              className="min-h-[58px] resize-y bg-white pb-6 pr-14 text-[12px] leading-relaxed"
              aria-label={`${row.image.filename || '圖片'} 的建議說明`}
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
        <p
          className="mt-1 truncate text-[11px] text-muted-foreground"
          title={currentAlt || undefined}
        >
          現有說明：{currentAlt || '無'}
        </p>
      </TableCell>

      <TableCell className="w-[248px] pr-3 pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <AltDisplayStatusPill status={status} />
          {generated && suggestion && suggestion.issues.length > 0 ? (
            <AltIssueHint issues={suggestion.issues} />
          ) : null}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {approved ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 bg-white px-2.5 text-[12px]"
              onClick={onUnapprove}
              disabled={busy}
            >
              取消確認
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-7 gap-1 bg-[#0D9488] px-2.5 text-[12px] text-white hover:bg-[#0b8076]"
              onClick={() => onApprove(decorative ? '' : draft.trim(), { openFill: false })}
              disabled={approveDisabled}
              title="確認這張圖片的說明，稍後一併更新至網站"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : null}
              確認採用
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 bg-white px-2.5 text-[12px]"
            onClick={suggestion ? onRegenerate : onGenerateOne}
            disabled={busy}
            title="用目前的網頁內容重新生成一次"
          >
            {busy ? <Loader2 size={12} className="animate-spin" /> : null}
            {generated ? '重新生成' : '生成說明'}
          </Button>
        </div>

        <button
          type="button"
          className="mt-1.5 text-left text-[11px] text-[#0f766e] underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground"
          onClick={() => onMarkDecorative(!decorative)}
          disabled={busy || !suggestion}
        >
          {decorative ? '取消純裝飾標記' : '標記為純裝飾圖片（留空）'}
        </button>
      </TableCell>
    </TableRow>
  );
}
