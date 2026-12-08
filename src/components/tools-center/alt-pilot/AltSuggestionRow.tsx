import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import {
  CheckCircle2,
  Copy,
  ImageOff,
  Loader2,
  Maximize2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Textarea } from '@/components/ui/textarea';
import { weaveKeywordIntoAlt } from '@/lib/altActionState.ts';
import { splitGrokbotKeywordRoles } from '@/lib/altPrompt.ts';
import { countChars, truncateText } from '@/lib/altText.ts';
import { type AltRow } from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';
import { AltIssueHint, AltLocationBadge, AltRiskBadge, AltStatusPill } from './AltBadges';
import { displayAlt, formatPercent, hasGeneratedAlt, isSelectableRow } from './AltPilotUtils';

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

function IconAction({
  label,
  onClick,
  disabled,
  className,
  children,
}: {
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn('h-7 w-7 text-muted-foreground hover:text-white', className)}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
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
  const hasKeywordInfo = Boolean(primaryKeyword) || hotKeywords.length > 0;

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
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[12px] font-medium text-[#0d1a2d]" title={row.image.filename}>
            {row.image.filename || '未命名圖片'}
          </span>
          <AltLocationBadge location={row.image.location} />
        </div>
        <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={row.image.url}>
          #{row.image.occurrenceIndex + 1} · {truncateText(row.image.url, 44)}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          {row.image.localContextLimited ? (
            <span className="rounded border border-amber-200 bg-amber-50 px-1 text-[9px] text-amber-800">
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
        <div className="flex items-center justify-end gap-0.5">
          {hasKeywordInfo ? (
            <HoverCard openDelay={80} closeDelay={180}>
              <HoverCardTrigger asChild>
                <button
                  type="button"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#0d1a2d]/15 bg-white text-[12px] font-semibold italic leading-none text-[#0d1a2d] hover:border-teal-400 hover:text-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  aria-label="主優化詞與同類圖熱搜詞"
                >
                  i
                </button>
              </HoverCardTrigger>
              <HoverCardContent
                align="end"
                side="top"
                className="w-[280px] space-y-2 p-2.5"
                onClick={(event) => event.stopPropagation()}
              >
                {primaryKeyword ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] text-muted-foreground">🎯 主優化詞</span>
                    <span
                      title={primaryKeyword.reason || primaryKeyword.keyword}
                      className="rounded-full bg-teal-700 px-1.5 py-0.5 text-[10px] font-medium text-white"
                    >
                      {primaryKeyword.keyword}
                    </span>
                  </div>
                ) : null}
                {hotKeywords.length > 0 ? (
                  <div className="flex max-h-36 flex-wrap items-center gap-1 overflow-y-auto">
                    <span className="text-[10px] text-muted-foreground">🔍 同類圖熱搜詞</span>
                    {hotKeywords.map((candidate) => {
                      const used = (draft || savedAlt).includes(candidate.keyword);
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          title={candidate.reason || candidate.keyword}
                          disabled={busy || used}
                          onClick={() => {
                            const next = weaveKeywordIntoAlt(draft || savedAlt, candidate.keyword);
                            setDraft(next);
                            onDraftChange(next);
                            onSaveAlt(next);
                          }}
                          className={
                            used
                              ? 'rounded-full border border-teal-200 bg-[#f0fdfa] px-1.5 py-0.5 text-[10px] text-teal-800'
                              : 'rounded-full border border-border bg-white px-1.5 py-0.5 text-[10px] text-[#0d1a2d] hover:border-teal-300'
                          }
                        >
                          {used ? '✓ ' : ''}
                          {candidate.keyword}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </HoverCardContent>
            </HoverCard>
          ) : null}
          <IconAction label="詳情" onClick={onOpenDetail}>
            <Maximize2 size={13} />
          </IconAction>
          <IconAction
            label="複製 ALT"
            onClick={() => onCopy(draft.trim() || savedAlt)}
            disabled={!(draft.trim() || savedAlt)}
          >
            <Copy size={13} />
          </IconAction>
          {suggestion?.status === 'approved' ? (
            <IconAction label="解除批准" onClick={onUnapprove} disabled={busy}>
              <RotateCcw size={13} />
            </IconAction>
          ) : (
            <IconAction
              label={
                suggestion?.status === 'failed'
                  ? '生成失敗，請先重新生成'
                  : hasHardIssue(suggestion)
                    ? '有硬性品質問題，修正後才可批准'
                    : generated && (Boolean(draft.trim()) || Boolean(savedAlt) || Boolean(suggestion?.decorative))
                      ? directFillEnabled
                        ? 'GrokBot 批准並自動填入（Shift+點擊僅批准）'
                        : '批准並由 GrokBot 填入（若未授權將顯示 OAuth 連結）'
                      : '尚未生成，不能批准'
              }
              onClick={(event) => onApprove(draft.trim() || savedAlt, { openFill: !event.shiftKey })}
              className={directFillEnabled ? 'text-[#0D9488] hover:bg-[#0D9488]' : undefined}
              disabled={
                busy ||
                suggestion?.status === 'failed' ||
                !generated ||
                hasHardIssue(suggestion) ||
                (!draft.trim() && !savedAlt && !suggestion?.decorative)
              }
            >
              <CheckCircle2 size={13} />
            </IconAction>
          )}
          <IconAction
            label={generated ? '重新生成' : '生成'}
            onClick={onRegenerate}
            disabled={busy || !suggestion}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
          </IconAction>
        </div>
      </TableCell>
    </TableRow>
  );
}
