import { TrendingUp, TrendingDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageMetricCard, PageMetricGrid } from '@/components/layout/PageControls';
import { useDashboardOverviewStats } from '@/hooks/useDashboardOverviewStats';

interface StatCardProps {
  label: string;
  value: string;
  change: number | null;
  changeLabel: string;
}

function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${Number(text).toLocaleString('en-US')}h`;
}

function StatCard({ label, value, change, changeLabel }: StatCardProps) {
  const showChange = change != null;
  const isPositive = (change ?? 0) >= 0;
  return (
    <PageMetricCard
      label={label}
      value={value}
      foot={
        <span className="flex items-center justify-between gap-2">
          <span>{changeLabel}</span>
          {showChange ? (
            <span className={cn(
              'flex items-center gap-1 font-medium',
              isPositive ? 'text-teal-600' : 'text-rose-500'
            )}>
              {isPositive ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
              <span>{isPositive ? '+' : ''}{change}%</span>
            </span>
          ) : null}
        </span>
      }
    />
  );
}

export function KPIStatsGrid() {
  const {
    liveWebsiteCount,
    publishedVideoCount,
    thisMonthHours,
    hoursMomPct,
    videosMomPct,
    loading,
  } = useDashboardOverviewStats();

  if (loading) {
    return (
      <PageMetricGrid>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="m-stat-cell h-[88px] animate-pulse rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-4 py-3 shadow-card"
          />
        ))}
      </PageMetricGrid>
    );
  }

  const stats: StatCardProps[] = [
    {
      label: '網站總數',
      value: String(liveWebsiteCount),
      change: null,
      changeLabel: '目前上線',
    },
    {
      label: '影片總數',
      value: String(publishedVideoCount),
      change: videosMomPct,
      changeLabel: videosMomPct == null ? '已發佈' : '本月新發佈較上月',
    },
    {
      label: '總投入工時',
      value: formatHours(thisMonthHours),
      change: hoursMomPct,
      changeLabel: hoursMomPct == null ? '本月累計' : '較上月',
    },
  ];

  return (
    <PageMetricGrid>
      {stats.map((stat) => (
        <StatCard key={stat.label} {...stat} />
      ))}
    </PageMetricGrid>
  );
}
