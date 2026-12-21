import { Calendar, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import {
  StaffDirectoryFilterSelects,
  type StaffDirectoryFilterController,
} from '@/components/day-report/StaffDirectoryFilterSelects';

export type DayReportPeriodOption<T extends string> = { id: T; label: string };

type Props<T extends string> = {
  periods: DayReportPeriodOption<T>[];
  period: T;
  onPeriodChange: (period: T) => void;
  label: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  searchClassName?: string;
  staffFilter: StaffDirectoryFilterController;
};

export function DayReportFilterBar<const T extends string>({
  periods,
  period,
  onPeriodChange,
  label,
  onPrev,
  onNext,
  onToday,
  search,
  onSearchChange,
  searchPlaceholder = '搜尋人名...',
  searchLabel = '搜尋人名',
  searchClassName = 'w-[160px]',
  staffFilter,
}: Props<T>) {
  return (
    <div className="flex flex-wrap items-center gap-3 bg-white rounded-lg border border-[rgba(13,26,45,0.08)] px-3 py-2.5 shadow-sm">
      <PagePillGroup aria-label="統計週期">
        {periods.map(({ id, label: periodLabel }) => (
          <button
            key={id}
            type="button"
            onClick={() => onPeriodChange(id)}
            className={pagePillClass(period === id)}
          >
            {periodLabel}
          </button>
        ))}
      </PagePillGroup>

      <div className="inline-flex items-center gap-1">
        <button
          type="button"
          onClick={onPrev}
          className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"
          aria-label="上一週期"
        >
          <ChevronLeft size={16} />
        </button>
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium min-w-[148px] justify-center">
          <Calendar size={14} className="text-teal-600" />
          {label}
        </span>
        <button
          type="button"
          onClick={onNext}
          className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"
          aria-label="下一週期"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      <button
        type="button"
        onClick={onToday}
        className="text-[12px] text-teal-700 hover:underline"
      >
        今天
      </button>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <StaffDirectoryFilterSelects filter={staffFilter} />
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchLabel}
            className={cn('h-8 pl-8 pr-3 border border-[rgba(13,26,45,0.12)] rounded-md text-[13px] bg-white focus:border-teal-300 focus:ring-1 focus:ring-teal-200 outline-none', searchClassName)}
          />
        </div>
      </div>
    </div>
  );
}
