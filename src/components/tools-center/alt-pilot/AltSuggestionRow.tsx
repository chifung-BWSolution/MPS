import { useEffect, useState } from 'react';
import { ImageOff, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TableCell, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { weaveKeywordIntoAlt } from '@/lib/altActionState.ts';
import { splitGrokbotKeywordRoles } from '@/lib/altPrompt.ts';
import { countChars, truncateText } from '@/lib/altText.ts';
import { type AltRow } from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';
import { AltIssueHint, AltLocationBadge, AltRiskBadge, AltStatusPill } from './AltBadges';
import { displayAlt, formatPercent, hasGeneratedAlt, isSelectableRow } from './AltPilotUtils';
import { AltRowActions } from './AltRowActions';

export interface AltSuggestionRowProps {
  row: AltRow;
  selected: boolean;
  onToggle: () => void;
  onOpenDetail: () => void;
  onCopy: (text: string) => void;
  onApprove: (alt: string, options?: { openFill?: boolean }) => void;
  onReject: () => void;
  onUnapprove: () => void;
  onRegenerate: () => void;
  onGenerateOne: () => void;
  onSaveAlt: (alt: string) => void;
  onDraftChange: (alt: string) => void;
  busy: boolean;
  directFillEnabled?: boolean;
}

function hasHardIssue(issues: AltRow['suggestion']): boolean {
  return Boolean(issues?.issues.some((issue) => issue.severity === 'hard'));
}

export function AltSuggestionRow({
  row,
  selected,
  onToggle,
  onOpenDetail,
  onCopy,
  onApprove,
  onReject,
  onUnapprove,
  onRegenerate,
  onGenerateOne,
  onSaveAlt,
  onDraftChange,
  busy,
  directFillEnabled = false,
}: AltSuggestionRowProps) {
  const suggestion = row.suggestion;
  const failed = suggestion?.status === 'failed';
  const selectable = isSelectableRow(row);
  const [draft, setDraft] = useState(suggestion?.suggested_alt || '');
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setDraft(suggestion?.suggested_alt || '');
  }, [suggestion?.id, suggestion?.suggested_alt]);

  const savedAlt = displayAlt(suggestion);
  const generated = hasGeneratedAlt(suggestion);
  const scored = generated && suggestion?.status !== 'failed';
  const charCount = countChars(draft);
  const overLimit = charCount > 125;
  const keywordRoles = splitGrokbotKeywordRoles(suggestion?.keyword_candidates || []);
  const hotKeywords = keywordRoles.hotKeywords;
  const primaryKeyword = keywordRoles.primary;

  return (
    <TableRow className={cn(selected ? 'bg-[#f0fdfa]/60' : undefined)}>
      <TableCell className="w-10 pl-3">
        <Checkbox
          checked={selected}
          disabled={!selectable || busy}
          onCheckedChange={onToggle}
          aria-label={`選擇 ${row.image.filename || '圖片'}`}
        />
      </TableCell>

      <TableCell className="w-[64px]">
        <button
          type="button"
          onClick={onOpenDetail}
          className="block h-12 w-12 overflow-hidden rounded-md border border-border bg-[#f5f8fc]"
          aria-label="查看圖片詳情"
        >
          {thumbFailed ? (
            <span className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageOff size={16} />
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
        </button>
      </TableCell>

      <TableCell className="max-w-[190px]">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-[12px] font-medium text-[#0d1a2d]" title={row.image.filename}>
            {row.image.filename || '未命名圖片'}
          </span>
          <AltLocationBadge location={row.image.location} />
        </div>
        <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={row.image.url}>
          #{row.image.occurrenceIndex + 1} · {truncateText(row.image.url, 44)}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {row.image.localContextLimited ? (
            <span className="shrink-0 whitespace-nowrap rounded border border-amber-200 bg-amber-50 px-1 text-[9px] text-amber-800">
              上下文不足
            </span>
          ) : null}
          {row.image.decorativeReason ? (
            <span className="max-w-[150px] truncate rounded border border-border bg-[#f8fafc] px-1 text-[9px] text-muted-foreground" title={row.image.decorativeReason}>
              裝飾圖
            </span>
          ) : null}
          {suggestion && suggestion.platform_mapping_status !== 'unmapped' ? (
            <span className="rounded border border-border bg-white px-1 text-[9px] text-muted-foreground">
              {suggestion.platform_mapping_status === 'mapped'
                ? '可同步'
                : suggestion.platform_mapping_status === 'unsupported'
                  ? '不支援同步'
                  : '映射不明'}
            </span>
          ) : null}
        </div>
      </TableCell>

      <TableCell className="max-w-[170px]">
        <p className="line-clamp-2 text-[12px] leading-relaxed text-muted-foreground">
          {row.image.currentAlt || '（空白）'}
        </p>
      </TableCell>

      <TableCell className="w-[300px] align-top">
        {suggestion ? (
          <div>
            <div className="relative">
              <Textarea
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  onDraftChange(event.target.value);
                }}
                onBlur={() => {
                  const next = draft.trim();
                  if (next !== (suggestion.suggested_alt || '').trim()) onSaveAlt(next);
                }}
                rows={2}
                disabled={busy}
                placeholder={generated ? '可在此修改 ALT' : '尚未生成，或按「生成」'}
                className="min-h-[54px] resize-y bg-white pb-5 pr-12 text-[12px] leading-relaxed"
                aria-label={`${row.image.filename || '圖片'} 的建議 ALT`}
              />
              <span
                className={cn(
                  'pointer-events-none absolute bottom-1.5 right-2 text-[10px]',
                  overLimit ? 'text-rose-600' : 'text-muted-foreground',
                )}
              >
                {charCount}/125
              </span>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">尚未生成</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 bg-white px-2 text-[11px]"
              onClick={onGenerateOne}
              disabled={busy}
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
              生成
            </Button>
          </div>
        )}
        {failed && suggestion?.issues.length === 0 ? (
          <p className="mt-1 line-clamp-2 text-[10px] text-rose-600">生成失敗，可重試</p>
        ) : null}
      </TableCell>

      <TableCell className="w-[110px]">
        <div className="flex flex-col items-start gap-1">
          <div className="flex min-h-6 items-center gap-1">
            <AltStatusPill status={suggestion && generated ? suggestion.status : 'empty'} />
            {generated && suggestion && suggestion.issues.length > 0 ? (
              <AltIssueHint issues={suggestion.issues} />
            ) : null}
          </div>
          {scored && suggestion ? (
            <div className="flex h-6 items-center">
              <AltRiskBadge risk={suggestion.risk} />
            </div>
          ) : null}
        </div>
      </TableCell>

      <TableCell className="w-[70px] text-[11px] text-muted-foreground">
        <div className="flex flex-col items-start gap-1">
          <div className="flex h-6 items-center">
            {scored && suggestion ? formatPercent(suggestion.confidence) : '—'}
          </div>
          {scored && suggestion ? <div className="h-6" /> : null}
        </div>
      </TableCell>

      <TableCell className="w-[176px] pr-3">
        <AltRowActions
          hasSuggestion={Boolean(suggestion)}
          alt={draft.trim() || savedAlt}
          generated={generated}
          approved={suggestion?.status === 'approved'}
          failed={failed}
          hardIssue={hasHardIssue(suggestion)}
          busy={busy}
          directFillEnabled={directFillEnabled}
          allowEmptyApprove={Boolean(suggestion?.decorative)}
          primaryKeyword={primaryKeyword}
          hotKeywords={hotKeywords}
          competitorAlts={keywordRoles.competitorAlts}
          onOpenDetail={onOpenDetail}
          onCopy={() => onCopy(draft.trim() || savedAlt)}
          onApprove={onApprove}
          onUnapprove={onUnapprove}
          onRegenerate={onRegenerate}
          onApplyKeyword={(keyword) => {
            const next = weaveKeywordIntoAlt(draft || savedAlt, keyword);
            setDraft(next);
            onDraftChange(next);
            onSaveAlt(next);
          }}
        />
      </TableCell>
    </TableRow>
  );
}
