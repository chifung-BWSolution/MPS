import { useState, type MouseEvent, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

/** 列表頁搜尋框：36px 高。 */
export const PAGE_SEARCH_CLASS =
  'flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5';

/** 列表篩選列：未選值的文字跟已選值同一色。 */
export const PAGE_FILTER_CONTROLS_CLASS = 'page-filter-controls';

/** 列表頁下拉：36px 高。 */
export const PAGE_SELECT_CLASS =
  'h-9 w-auto min-w-[140px] max-w-[220px] shrink-0 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[13px] text-[#0d1a2d]';

/** Radix 下拉預設是 w-full；常用列要改成固定寬，才不會把整列拆開。 */
export const PAGE_SELECT_TRIGGER_CLASS =
  'h-9 w-[156px] shrink-0 bg-white px-2.5 text-[13px] text-[#0d1a2d] data-[placeholder]:text-[#0d1a2d]';

export function PageMetricGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 xl:grid-cols-4', className)}>{children}</div>;
}

export function PageMetricCard({
  label,
  value,
  valueClassName,
  icon,
  unit,
  foot,
  onClick,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  valueClassName?: string;
  icon?: ReactNode;
  unit?: ReactNode;
  foot?: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <div className="m-stat-cell-label flex items-center gap-1.5 text-[12px] text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className={cn('m-stat-cell-value mt-1 text-[22px] font-bold tabular-nums', valueClassName)}>
        {value}
        {unit ? <span className="ml-0.5 text-[12px] font-medium text-muted-foreground">{unit}</span> : null}
      </div>
      {foot ? <div className="mt-1 text-[12px] text-muted-foreground">{foot}</div> : null}
    </>
  );
  const classes = cn(
    'm-stat-cell rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 text-left shadow-card',
    onClick && 'transition-colors hover:border-teal-300',
    className,
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {body}
      </button>
    );
  }
  return <div className={classes}>{body}</div>;
}

export function PageSearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <label className={cn(PAGE_SEARCH_CLASS, className)}>
      <Search size={14} className="shrink-0 text-muted-foreground" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-[#0d1a2d] outline-none placeholder:text-[#0d1a2d]"
      />
    </label>
  );
}

/** 搜尋、最多三個常用下拉、核取方塊排成一列。 */
export function PageControlRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(PAGE_FILTER_CONTROLS_CLASS, 'flex flex-wrap items-center gap-2', className)}>{children}</div>;
}

export function PageMoreFilters({
  count,
  children,
}: {
  count: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (count <= 0) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'inline-flex h-9 items-center rounded-md border px-3 text-[13px] font-medium',
          open
            ? 'border-teal-600 bg-teal-50 text-teal-800'
            : 'border-[rgba(13,26,45,0.14)] bg-white text-[#0d1a2d]',
        )}
      >
        {open ? '收起篩選' : `更多篩選 (${count})`}
      </button>
      {open ? <div className={cn(PAGE_FILTER_CONTROLS_CLASS, 'grid w-full grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4')}>{children}</div> : null}
    </>
  );
}

/**
 * 控制區底列：左邊「n 項搜尋結果 / n 項資料」，重置固定在最右。
 * filteredCount 是目前篩選後的筆數；totalCount 是這頁載入的原始筆數。
 */
export function PageFilterResultBar({
  filteredCount,
  totalCount,
  onReset,
}: {
  filteredCount: number;
  totalCount: number;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-[12px] tabular-nums text-muted-foreground">
        {filteredCount} 項搜尋結果 / {totalCount} 項資料
      </p>
      <button
        type="button"
        onClick={onReset}
        className="ml-auto shrink-0 text-[12px] text-rose-600 hover:underline"
      >
        重置
      </button>
    </div>
  );
}

/** 同一列出現多組選項藥丸時，組與組之間用這個間距。 */
export const PAGE_PILL_ROW_CLASS = 'flex flex-wrap items-center gap-2';

/** 控制區選項藥丸的白卡外框，對齊 #marketing/ads-click-trend。 */
export const PAGE_PILL_GROUP_CLASS =
  'inline-flex w-fit max-w-full flex-wrap gap-1 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-1';

/** 控制區選項藥丸本體：px-3 py-1.5、12px、rounded。 */
export const PAGE_PILL_CLASS =
  'inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[12px] font-medium transition-colors';

export function PagePillRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn(PAGE_PILL_ROW_CLASS, className)}>{children}</div>;
}

export function PagePillGroup({
  children,
  className,
  role = 'group',
  'aria-label': ariaLabel,
  onMouseDown,
}: {
  children: ReactNode;
  className?: string;
  role?: string;
  'aria-label'?: string;
  onMouseDown?: (event: MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className={cn(PAGE_PILL_GROUP_CLASS, className)}
      role={role}
      aria-label={ariaLabel}
      onMouseDown={onMouseDown}
    >
      {children}
    </div>
  );
}

export function pagePillClass(active: boolean, activeClass?: string): string {
  return cn(
    PAGE_PILL_CLASS,
    active ? (activeClass ?? 'bg-teal-600 text-white') : 'text-muted-foreground hover:bg-muted',
  );
}
