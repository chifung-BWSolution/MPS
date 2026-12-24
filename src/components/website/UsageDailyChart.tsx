import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import {
  convertUsd,
  type UsageChartMetric,
  type UsageCurrency,
  type UsageMetricPoint,
  type UsagePlatform,
  type UsageTrendPoint,
} from '@/lib/usageDashboard';

const moneyFormat = {
  HKD: new Intl.NumberFormat('en-HK', { style: 'currency', currency: 'HKD' }),
  USD: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }),
};

const quantityFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

const PLATFORM_COLORS: Record<UsagePlatform, string> = {
  Vercel: '#0d9488',
  Supabase: '#0d1a2d',
  Resend: '#4f46e5',
};

const USAGE_SERIES_COLORS = ['#0d9488', '#4f46e5', '#0d1a2d', '#d97706', '#e11d48', '#0284c7', '#65a30d', '#7c3aed'];

const RESEND_USAGE_ORDER = ['Transactional', 'Marketing', 'Received'];

export const USAGE_PLATFORM_FILTERS = [
  ['all', '全部'],
  ['Vercel', 'Vercel'],
  ['Supabase', 'Supabase'],
  ['Resend', 'Resend'],
] as const;

function metricsForPlatform(point: UsageTrendPoint, platform: UsagePlatform): UsageMetricPoint[] {
  if (platform === 'Supabase') return point.supabaseUsage || [];
  if (platform === 'Resend') return point.resendUsage || [];
  return point.vercelUsage || [];
}

function chartDescription(
  platform: UsagePlatform | null,
  usage: boolean,
  moneyFallback: boolean,
): string {
  if (!platform) {
    return 'Vercel 按帳單日。Supabase 按每日 Compute 與附加服務估算。Resend 按每日發送比例分攤方案費用。';
  }
  if (!usage) {
    if (platform === 'Vercel') return '只顯示 Vercel 帳單日費用。';
    if (platform === 'Supabase') return '只顯示 Supabase 每日 Compute 與附加服務估算。';
    return '只顯示 Resend 每日方案費用分攤。';
  }
  if (platform === 'Resend') return '按每日 Transactional、Marketing 與接收郵件數。';
  if (platform === 'Supabase') return '按每日 Compute 小時，以及 REST、Auth、Realtime、Storage 請求數。';
  if (moneyFallback) return '目前用量倉尚未寫入 Vercel 實際用量，先按服務費用顯示明細。同步後改為 Compute 等實際用量。';
  return '按 Vercel 帳單服務顯示每日實際用量，例如 Compute、Build CPU Minutes。';
}

function formatUsageChartValue(
  value: number,
  unit: string | undefined,
  currency: UsageCurrency,
  moneyFallback: boolean,
): string {
  if (moneyFallback || unit === 'USD' || unit === 'HKD') return moneyFormat[currency].format(value);
  const amount = quantityFormat.format(value);
  return unit ? `${amount} ${unit}` : amount;
}

function buildUsageChart(
  trend: UsageTrendPoint[],
  platform: UsagePlatform | null,
  currency: UsageCurrency,
) {
  if (!platform) {
    return { rows: [], series: [] as string[], units: {} as Record<string, string>, mixedUnits: false, moneyFallback: false };
  }
  const totals = new Map<string, number>();
  const units: Record<string, string> = {};
  const rows = trend.map((point) => {
    const row: Record<string, string | number> = { date: point.date };
    for (const metric of metricsForPlatform(point, platform)) {
      const unit = metric.unit === 'USD' ? currency : metric.unit;
      const value = metric.unit === 'USD' ? convertUsd(metric.quantity, currency) : metric.quantity;
      row[metric.name] = value;
      totals.set(metric.name, (totals.get(metric.name) || 0) + value);
      if (unit) units[metric.name] = unit;
    }
    return row;
  });
  const preferred = platform === 'Resend' ? RESEND_USAGE_ORDER : [];
  const series = [...totals.entries()]
    .filter(([, total]) => total > 0)
    .sort((a, b) => {
      const aPref = preferred.indexOf(a[0]);
      const bPref = preferred.indexOf(b[0]);
      if (aPref !== -1 || bPref !== -1) return (aPref === -1 ? 99 : aPref) - (bPref === -1 ? 99 : bPref);
      return b[1] - a[1] || a[0].localeCompare(b[0]);
    })
    .slice(0, 8)
    .map(([name]) => name);
  const unitSet = new Set(series.map((name) => units[name] || ''));
  const moneyFallback = series.length > 0 && series.every((name) => units[name] === 'USD' || units[name] === 'HKD');
  return {
    rows,
    series,
    units,
    mixedUnits: unitSet.size > 1,
    moneyFallback,
  };
}

export function UsagePlatformPills({
  platform,
  onChange,
}: {
  platform: 'all' | UsagePlatform;
  onChange: (platform: 'all' | UsagePlatform) => void;
}) {
  return (
    <PagePillGroup aria-label="平台">
      {USAGE_PLATFORM_FILTERS.map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={pagePillClass(platform === id)}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </PagePillGroup>
  );
}

export function UsageDailyChart({
  trend,
  platform,
  currency,
  chartMetric,
  onChartMetricChange,
  loading,
  heightClass = 'h-[280px]',
}: {
  trend: UsageTrendPoint[];
  platform: 'all' | UsagePlatform;
  currency: UsageCurrency;
  chartMetric: UsageChartMetric;
  onChartMetricChange: (metric: UsageChartMetric) => void;
  loading?: boolean;
  heightClass?: string;
}) {
  const selectedPlatform = platform === 'all' ? null : platform;
  const showUsageChart = Boolean(selectedPlatform) && chartMetric === 'usage';
  const costTrend = useMemo(() => trend.map((point) => ({
    date: point.date,
    supabaseEstimatedUsd: convertUsd(point.supabaseEstimatedUsd, currency),
    resendEstimatedUsd: convertUsd(point.resendEstimatedUsd, currency),
    vercelUsd: convertUsd(point.vercelUsd, currency),
  })), [currency, trend]);
  const usageChart = useMemo(
    () => buildUsageChart(trend, selectedPlatform, currency),
    [currency, selectedPlatform, trend],
  );

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0d1a2d]">{showUsageChart ? '每日用量' : '每日費用'}</h2>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {chartDescription(selectedPlatform, showUsageChart, usageChart.moneyFallback)}
          </p>
        </div>
        {selectedPlatform ? (
          <PagePillGroup aria-label="圖表內容">
            {([
              ['cost', '費用'],
              ['usage', '用量'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={pagePillClass(chartMetric === id)}
                onClick={() => onChartMetricChange(id)}
              >
                {label}
              </button>
            ))}
          </PagePillGroup>
        ) : null}
      </div>
      <div className={`mt-3 ${heightClass}`}>
        {loading ? (
          <p className="py-16 text-center text-[13px] text-muted-foreground">載入中…</p>
        ) : showUsageChart ? (
          usageChart.series.length === 0 ? (
            <p className="py-16 text-center text-[13px] text-muted-foreground">這段期間沒有用量明細。</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {usageChart.mixedUnits ? (
                <LineChart data={usageChart.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={64} />
                  <Tooltip
                    contentStyle={{ fontSize: 12 }}
                    formatter={(value: number, name: string) => [
                      formatUsageChartValue(Number(value), usageChart.units[name], currency, usageChart.moneyFallback),
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {usageChart.series.map((series, index) => (
                    <Line
                      key={series}
                      type="monotone"
                      dataKey={series}
                      name={series}
                      stroke={USAGE_SERIES_COLORS[index % USAGE_SERIES_COLORS.length]}
                      dot={false}
                      strokeWidth={2}
                    />
                  ))}
                </LineChart>
              ) : (
                <BarChart data={usageChart.rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} width={64} />
                  <Tooltip
                    contentStyle={{ fontSize: 12 }}
                    formatter={(value: number, name: string) => [
                      formatUsageChartValue(Number(value), usageChart.units[name], currency, usageChart.moneyFallback),
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {usageChart.series.map((series, index) => (
                    <Bar
                      key={series}
                      dataKey={series}
                      name={series}
                      stackId="usage"
                      fill={USAGE_SERIES_COLORS[index % USAGE_SERIES_COLORS.length]}
                      radius={index === usageChart.series.length - 1 ? [3, 3, 0, 0] : undefined}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          )
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={costTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={64} />
              <Tooltip
                contentStyle={{ fontSize: 12 }}
                formatter={(value: number, name: string) => [moneyFormat[currency].format(Number(value)), name]}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {(!selectedPlatform || selectedPlatform === 'Supabase') ? (
                <Bar dataKey="supabaseEstimatedUsd" name="Supabase 估算" stackId="cost" fill={PLATFORM_COLORS.Supabase} radius={selectedPlatform ? [3, 3, 0, 0] : undefined} />
              ) : null}
              {(!selectedPlatform || selectedPlatform === 'Resend') ? (
                <Bar dataKey="resendEstimatedUsd" name="Resend 估算" stackId="cost" fill={PLATFORM_COLORS.Resend} radius={selectedPlatform ? [3, 3, 0, 0] : undefined} />
              ) : null}
              {(!selectedPlatform || selectedPlatform === 'Vercel') ? (
                <Bar dataKey="vercelUsd" name="Vercel 實際" stackId="cost" fill={PLATFORM_COLORS.Vercel} radius={[3, 3, 0, 0]} />
              ) : null}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
