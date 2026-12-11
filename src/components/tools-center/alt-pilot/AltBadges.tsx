import { AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  ALT_LOCATION_LABELS,
  ALT_RISK_LABELS,
  ALT_SUGGESTION_STATUS_LABELS,
  type AltImageLocation,
  type AltIssue,
  type AltRisk,
  type AltSuggestionStatus,
} from '@/lib/altTypes.ts';
import { cn } from '@/lib/utils';
import {
  ALT_DISPLAY_STATUS_ICON,
  ALT_DISPLAY_STATUS_META,
  type AltDisplayStatus,
} from './altStatus';

const STATUS_CLASS: Record<AltSuggestionStatus | 'empty', string> = {
  empty: 'border-slate-200 bg-slate-50 text-slate-500',
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  approved: 'border-teal-200 bg-teal-50 text-teal-700',
  rejected: 'border-slate-200 bg-slate-100 text-slate-500',
  exported: 'border-blue-200 bg-blue-50 text-blue-700',
  failed: 'border-rose-200 bg-rose-50 text-rose-700',
};

const RISK_CLASS: Record<AltRisk, string> = {
  low: 'border-teal-200 bg-teal-50 text-teal-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-700',
  high: 'border-rose-200 bg-rose-50 text-rose-700',
};

export function AltStatusPill({
  status,
  className,
}: {
  status: AltSuggestionStatus | 'empty';
  className?: string;
}) {
  const label = status === 'empty' ? '尚未生成' : ALT_SUGGESTION_STATUS_LABELS[status];
  return (
    <Badge
      variant="outline"
      className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_CLASS[status], className)}
    >
      {label}
    </Badge>
  );
}

/**
 * 營運版狀態標籤（設計書 4.2）。
 * 顯示的是「這個人接下來要做甚麼」，不是系統內部的 status 值。
 *
 * compact：表格列裡只留一行，用短標籤與 10px 字級；完整說明留在 title 與詳情抽屜。
 */
export function AltDisplayStatusPill({
  status,
  className,
  compact = false,
}: {
  status: AltDisplayStatus;
  className?: string;
  compact?: boolean;
}) {
  const meta = ALT_DISPLAY_STATUS_META[status];
  return (
    <span
      title={`${compact ? meta.label : ''}${compact ? '：' : ''}${meta.hint}`}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border font-medium',
        compact
          ? 'px-1.5 py-px text-[10px] leading-4'
          : 'px-2 py-0.5 text-[11px] leading-5',
        meta.className,
        className,
      )}
    >
      <span aria-hidden className={cn('shrink-0', compact && 'text-[9px]')}>
        {ALT_DISPLAY_STATUS_ICON[status]}
      </span>
      <span className="truncate">{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

export function AltRiskBadge({ risk, className }: { risk: AltRisk; className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', RISK_CLASS[risk], className)}
    >
      {ALT_RISK_LABELS[risk]}
    </Badge>
  );
}

export function AltLocationBadge({ location }: { location: AltImageLocation }) {
  return (
    // shrink-0 + whitespace-nowrap：檔名很長時，badge 不能被壓成一欄直排的「頁／首」。
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded border border-border bg-[#f5f8fc] px-1.5 py-0.5 text-[10px] leading-4 text-muted-foreground">
      {ALT_LOCATION_LABELS[location]}
    </span>
  );
}

export function AltIssueHint({ issues }: { issues: AltIssue[] }) {
  if (!issues || issues.length === 0) return null;
  const hard = issues.filter((issue) => issue.severity === 'hard');
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex h-5 w-5 items-center justify-center rounded-full',
            hard.length > 0 ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600',
          )}
        >
          <AlertTriangle size={12} />
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[280px] text-left">
        <ul className="space-y-1">
          {issues.slice(0, 4).map((issue, index) => (
            <li key={`${issue.id}-${index}`} className="text-[11px] leading-snug">
              {issue.message}
            </li>
          ))}
          {issues.length > 4 ? (
            <li className="text-[11px] opacity-70">＋{issues.length - 4} 項</li>
          ) : null}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}
