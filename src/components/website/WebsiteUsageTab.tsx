import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { fetchWebsiteHostingUsage } from '@/lib/hostingUsageApi';
import {
  convertUsd,
  roundUsd,
  USD_TO_HKD,
  type UsageCurrency,
  type UsagePeriod,
  type UsageProjectRow,
} from '@/lib/usageDashboard';
import { formatUsageMoney } from '@/components/website/UsageManagementPage';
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

export function WebsiteUsageTab({ websiteId }: { websiteId: string }) {
  const [period, setPeriod] = useState<UsagePeriod>('30d');
  const [currency, setCurrency] = useState<UsageCurrency>('HKD');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [projects, setProjects] = useState<UsageProjectRow[]>([]);
  const [shared, setShared] = useState(false);
  const [trend, setTrend] = useState<Array<{ date: string; vercelUsd: number; supabaseEstimatedUsd: number; resendEstimatedUsd: number }>>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchWebsiteHostingUsage(websiteId, period)
      .then((result) => {
        if (cancelled) return;
        setProjects(result.projects);
        setShared(result.summary.shared);
        setTrend(result.trend);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : '無法讀取用量');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [websiteId, period]);

  const totals = useMemo(() => {
    const vercelUsd = roundUsd(projects.filter((row) => row.platform === 'Vercel').reduce((sum, row) => sum + row.costUsd, 0));
    const supabaseEstimatedUsd = roundUsd(projects.filter((row) => row.platform === 'Supabase').reduce((sum, row) => sum + row.costUsd, 0));
    const resendEstimatedUsd = roundUsd(projects.filter((row) => row.platform === 'Resend').reduce((sum, row) => sum + row.costUsd, 0));
    return {
      vercelUsd,
      supabaseEstimatedUsd,
      resendEstimatedUsd,
      combinedUsd: roundUsd(vercelUsd + supabaseEstimatedUsd + resendEstimatedUsd),
    };
  }, [projects]);

  const chart = trend.map((point) => ({
    date: point.date,
    vercelUsd: convertUsd(point.vercelUsd, currency),
    supabaseEstimatedUsd: convertUsd(point.supabaseEstimatedUsd, currency),
    resendEstimatedUsd: convertUsd(point.resendEstimatedUsd, currency),
  }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PagePillGroup aria-label="日期區間">
          {PERIODS.map((item) => (
            <button key={item.id} type="button" className={pagePillClass(period === item.id)} onClick={() => setPeriod(item.id)}>
              {item.label}
            </button>
          ))}
        </PagePillGroup>
        <PagePillGroup aria-label="貨幣">
          {(['HKD', 'USD'] as const).map((item) => (
            <button key={item} type="button" className={pagePillClass(currency === item)} onClick={() => setCurrency(item)}>
              {item}
            </button>
          ))}
        </PagePillGroup>
      </div>

      <p className="text-[12px] text-muted-foreground">
        金額以 {currency} 顯示{currency === 'HKD' ? `，按固定匯率 1 USD = ${USD_TO_HKD} HKD 換算` : ''}。
        若同一個託管專案連到多個網站或系統，這裡顯示該專案的全部費用。
      </p>
      {shared ? (
        <p className="text-[12px] text-amber-800">此網站或系統連到了共用託管專案，費用沒有按網站拆分。</p>
      ) : null}
      {error ? <p className="text-[12px] text-red-600">{error}</p> : null}

      <div className="grid gap-3 md:grid-cols-4">
        <Metric label="合計" value={formatUsageMoney(totals.combinedUsd, currency)} />
        <Metric label="Vercel 實際" value={formatUsageMoney(totals.vercelUsd, currency)} />
        <Metric label="Supabase 估算" value={formatUsageMoney(totals.supabaseEstimatedUsd, currency)} />
        <Metric label="Resend 估算" value={formatUsageMoney(totals.resendEstimatedUsd, currency)} />
      </div>

      {loading ? <p className="text-[13px] text-muted-foreground">載入中…</p> : null}
      {!loading && projects.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">尚未連結託管專案。請在編輯網站/系統時選擇 Vercel、Supabase 專案或 Resend 網域。</p>
      ) : null}

      {projects.length > 0 ? (
        <>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={64} />
                <Tooltip
                  contentStyle={{ fontSize: 12 }}
                  formatter={(value: number, name: string) => [moneyFormat[currency].format(Number(value)), name]}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="supabaseEstimatedUsd" name="Supabase 估算" stackId="cost" fill="#0d1a2d" />
                <Bar dataKey="resendEstimatedUsd" name="Resend 估算" stackId="cost" fill="#4f46e5" />
                <Bar dataKey="vercelUsd" name="Vercel 實際" stackId="cost" fill="#0d9488" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead className="bg-[#0d1a2d] text-left text-white">
                <tr>
                  <th className="px-3 py-2.5 font-medium">託管專案</th>
                  <th className="px-3 py-2.5 font-medium">平台</th>
                  <th className="px-3 py-2.5 font-medium">地區</th>
                  <th className="px-3 py-2.5 text-right font-medium">費用</th>
                  <th className="px-3 py-2.5 font-medium">用量</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((row) => (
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[rgba(13,26,45,0.08)] px-3 py-2">
      <div className="text-[12px] text-muted-foreground">{label}</div>
      <div className="text-[16px] font-semibold tabular-nums text-[#0d1a2d]">{value}</div>
    </div>
  );
}
