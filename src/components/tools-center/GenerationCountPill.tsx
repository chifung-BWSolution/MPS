import { useRef, useState } from 'react';
import type { GenerationCountState } from '@/hooks/useGenerationCounts';

const RANGES = [
  { key: 'days7', label: '最近 7 天' },
  { key: 'days14', label: '最近 14 天' },
  { key: 'days30', label: '最近 30 天' },
] as const;

export function GenerationCountPill({ state }: { state: GenerationCountState }) {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counts = state.counts;
  const label = counts ? `今日已生成${counts.today}次` : '今日已生成…';

  const showMenu = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hideMenu = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  };

  return (
    <div className="relative" onMouseEnter={showMenu} onMouseLeave={hideMenu}>
      <span
        className="inline-flex h-7 items-center rounded-full border border-border bg-white px-2.5 text-[11px] text-muted-foreground"
        aria-label={
          counts
            ? `${label}，最近 7 天 ${counts.days7} 次，最近 14 天 ${counts.days14} 次，最近 30 天 ${counts.days30} 次`
            : label
        }
      >
        {label}
      </span>
      {open ? (
        <div
          role="status"
          className="absolute right-0 top-full z-[120] mt-1 w-max rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {state.status === 'error' || !counts ? (
            <p className="whitespace-nowrap px-2 py-1.5 text-[12px] text-muted-foreground">
              {state.status === 'error' ? '暫時未能讀取生成次數' : '正在統計'}
            </p>
          ) : (
            RANGES.map((range) => (
              <p key={range.key} className="whitespace-nowrap px-2 py-1.5 text-[12px]">
                {range.label}
                <span className="ml-3 tabular-nums">{counts[range.key]} 次</span>
              </p>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
