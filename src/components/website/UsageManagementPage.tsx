import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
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
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/PageHeader';
import {
  PageFilterResultBar,
  PagePillGroup,
  PageSearchField,
  pagePillClass,
} from '@/components/layout/PageControls';
import { fetchUsageDashboard } from '@/lib/usageDashboardApi';
import {
  convertUsd,
  USD_TO_HKD,
  type UsageChartMetric,
  type UsageCurrency,
  type UsageDashboardData,
  type UsageMetricPoint,
  type UsagePeriod,
  type UsagePlatform,
  type UsageTrendPoint,
} from '@/lib/usageDashboard';
import { cn } from '@/lib/utils';

const PERIODS: Array<{ id: UsagePeriod; label: string }> = [
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
  { id: 'month', label: '本月' },
];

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

export function formatUsageMoney(amountUsd: number, currency: UsageCurrency): string {
  return moneyFormat[currency].format(convertUsd(amountUsd, currency));
}

function formatShare(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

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

export function UsageManagementPage() {
  const [period, setPeriod] = useState<UsagePeriod>('30d');
  const [currency, setCurrency] = useState<UsageCurrency>('HKD');
  const [platform, setPlatform] = useState<'all' | UsagePlatform>('all');
  const [chartMetric, setChartMetric] = useState<UsageChartMetric>('cost');
  const [search, setSearch] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<UsageDashboardData | null>(null);
  const didInitialLoad = useRef(false);
  const lastRevision = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const refreshIfStale = !didInitialLoad.current;
    const forceSync = revision !== lastRevision.current;
    didInitialLoad.current = true;
    lastRevision.current = revision;
    setLoading(true);
    setError('');
    fetchUsageDashboard(period, { refreshIfStale, forceSync })
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setData(null);
        setError(cause instanceof Error ? cause.message : '無法讀取用量');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [period, revision]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data?.projects || []).filter((row) => {
      if (platform !== 'all' && row.platform !== platform) return false;
      if (!query) return true;
      return [row.name, row.platform, row.region, row.detail, row.usageLabel]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [data, platform, search]);

  const selectedPlatform = platform === 'all' ? null : platform;
  const showUsageChart = Boolean(selectedPlatform) && chartMetric === 'usage';

  const costTrend = useMemo(() => (data?.trend || []).map((point) => ({
    date: point.date,
    supabaseEstimatedUsd: convertUsd(point.supabaseEstimatedUsd, currency),
    resendEstimatedUsd: convertUsd(point.resendEstimatedUsd, currency),
    vercelUsd: convertUsd(point.vercelUsd, currency),
  })), [currency, data]);

  const usageChart = useMemo(
    () => buildUsageChart(data?.trend || [], selectedPlatform, currency),
    [currency, data, selectedPlatform],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        kicker="網站系統"
        title="用量管理"
        description={`資料來自已同步的託管用量倉。Vercel 是帳單實際金額。Supabase 先按目前 Compute 與附加服務單價估算，組織方案月費和發票金額要等 Management API v2 開放。Resend 按目前每月 USD 60 方案，以各網域 Transactional 與 Marketing 發送比例估算。金額以 ${currency} 顯示${currency === 'HKD' ? `，按固定匯率 1 USD = ${USD_TO_HKD} HKD 換算` : ''}。`}
        actions={(
          <Button
            type="button"
            variant="outline"
            onClick={() => setRevision((value) => value + 1)}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            同步用量
          </Button>
        )}
        stats={data ? [
          { label: '合計', value: formatUsageMoney(data.totals.combinedUsd, currency), foot: 'Vercel 實際 + Supabase / Resend 估算' },
          { label: 'Supabase', value: formatUsageMoney(data.totals.supabaseEstimatedUsd, currency), foot: 'Compute / Add-on 估算' },
          { label: 'Resend', value: formatUsageMoney(data.totals.resendEstimatedUsd, currency), foot: '方案費用按發送比例估算' },
          { label: 'Vercel', value: formatUsageMoney(data.totals.vercelUsd, currency), foot: '帳單實際金額' },
          { label: '專案', value: data.totals.projectCount, unit: '個', foot: data.period.label },
        ] : undefined}
        footnote={data ? `更新於 ${new Date(data.generatedAt).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' })}` : undefined}
      />

      <div className="flex flex-wrap items-center gap-2">
        <PagePillGroup aria-label="日期區間">
          {PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={pagePillClass(period === item.id)}
              onClick={() => setPeriod(item.id)}
            >
              {item.label}
            </button>
          ))}
        </PagePillGroup>
        <PagePillGroup aria-label="貨幣">
          {(['HKD', 'USD'] as const).map((item) => (
            <button
              key={item}
              type="button"
              className={pagePillClass(currency === item)}
              onClick={() => setCurrency(item)}
            >
              {item}
            </button>
          ))}
        </PagePillGroup>
        <PagePillGroup aria-label="平台">
          {([
            ['all', '全部'],
            ['Vercel', 'Vercel'],
            ['Supabase', 'Supabase'],
            ['Resend', 'Resend'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={pagePillClass(platform === id)}
              onClick={() => {
                setPlatform(id);
                if (id === 'all') setChartMetric('cost');
              }}
            >
              {label}
            </button>
          ))}
        </PagePillGroup>
        <PageSearchField
          value={search}
          onChange={setSearch}
          placeholder="搜尋專案 / 平台 / 地區…"
          ariaLabel="搜尋專案、平台或地區"
        />
      </div>

      {error ? <p className="text-[12px] text-red-600">{error}</p> : null}
      {data?.warnings.length ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          {data.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        </div>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
        <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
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
                    onClick={() => setChartMetric(id)}
                  >
                    {label}
                  </button>
                ))}
              </PagePillGroup>
            ) : null}
          </div>
          <div className="mt-3 h-[280px]">
            {loading && !data ? (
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
        </section>

        <div className="grid gap-3">
          <BreakdownCard title="Supabase 估算" rows={data?.supabaseBreakdown || []} currency={currency} empty="這段期間沒有可估算的 Compute 或附加服務。" />
          <BreakdownCard title="Resend 估算" rows={data?.resendBreakdown || []} currency={currency} empty="這段期間沒有可估算的 Resend 方案費用。" />
          <BreakdownCard title="Vercel 實際" rows={data?.vercelBreakdown || []} currency={currency} empty="這段期間沒有 Vercel 帳單。" />
        </div>
      </div>

      <section className="overflow-hidden rounded-md border border-[rgba(13,26,45,0.08)] bg-white shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-[rgba(13,26,45,0.06)] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0d1a2d]">專案費用</h2>
            <p className="mt-0.5 text-[12px] text-muted-foreground">依目前篩選，費用由高到低。</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="bg-[#0d1a2d] text-left text-white">
              <tr>
                <th className="px-3 py-2.5 font-medium">專案</th>
                <th className="px-3 py-2.5 font-medium">平台</th>
                <th className="px-3 py-2.5 font-medium">地區</th>
                <th className="px-3 py-2.5 text-right font-medium">費用</th>
                <th className="px-3 py-2.5 font-medium">用量</th>
                <th className="px-3 py-2.5 text-right font-medium">佔合計</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">載入中…</td>
                </tr>
              ) : null}
              {!loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">沒有符合的專案。</td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-slate-100">
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[#0d1a2d]">{row.name}</div>
                    {row.detail ? <div className="text-[12px] text-muted-foreground">{row.detail}</div> : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={cn(
                      'inline-flex rounded px-2 py-0.5 text-[12px]',
                      row.platform === 'Supabase'
                        ? 'bg-teal-50 text-teal-800'
                        : row.platform === 'Resend'
                          ? 'bg-indigo-50 text-indigo-800'
                          : 'bg-slate-100 text-slate-700',
                    )}
                    >
                      {row.platform}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{row.region || '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    <div>{formatUsageMoney(row.costUsd, currency)}</div>
                    <div className="text-[11px] text-muted-foreground">{row.costKind === 'billed' ? '實際' : '估算'}</div>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{row.usageLabel}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatShare(row.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3">
          <PageFilterResultBar
            filteredCount={rows.length}
            totalCount={data?.projects.length || 0}
            onReset={() => {
              setSearch('');
              setPlatform('all');
              setChartMetric('cost');
              setPeriod('30d');
              setCurrency('HKD');
            }}
          />
        </div>
      </section>
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
  currency,
  empty,
}: {
  title: string;
  rows: Array<{ name: string; costUsd: number }>;
  currency: UsageCurrency;
  empty: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.costUsd, 0);
  return (
    <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-[#0d1a2d]">{title}</h2>
        <span className="text-[13px] font-medium tabular-nums">{formatUsageMoney(total, currency)}</span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-[12px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.slice(0, 8).map((row) => (
            <li key={row.name} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="min-w-0 truncate text-[#0d1a2d]">{row.name}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{formatUsageMoney(row.costUsd, currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
