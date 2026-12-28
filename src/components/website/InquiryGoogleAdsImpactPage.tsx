import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { isSuperAdmin } from '@/lib/permissions';
import {
  INQUIRY_PERIOD_DAYS,
  costPerInquiry,
  formatCount,
  formatHkd,
  inquiryPeriodRange,
  splitInquiryDateRange,
  type InquiryPeriodDays,
} from '@/lib/inquiryStatsPeriod';

type HourRow = {
  metric_hour: number;
  google_spend: number;
  form_submits: number;
};

const DAYPARTS = [
  { id: 'night', label: '凌晨 00:00–06:00', from: 0, to: 6 },
  { id: 'morning', label: '早上 06:00–12:00', from: 6, to: 12 },
  { id: 'afternoon', label: '下午 12:00–18:00', from: 12, to: 18 },
  { id: 'evening', label: '晚上 18:00–24:00', from: 18, to: 24 },
] as const;

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`;
}

function sumHours(rows: HourRow[], from: number, to: number) {
  return rows
    .filter((row) => row.metric_hour >= from && row.metric_hour < to)
    .reduce(
      (sum, row) => ({
        google_spend: sum.google_spend + (Number(row.google_spend) || 0),
        form_submits: sum.form_submits + (Number(row.form_submits) || 0),
      }),
      { google_spend: 0, form_submits: 0 },
    );
}

export function InquiryGoogleAdsImpactPage() {
  const { systemUser } = useAuth();
  const allowed = isSuperAdmin(systemUser?.role);
  const [periodDays, setPeriodDays] = useState<InquiryPeriodDays>(30);
  const [hourFrom, setHourFrom] = useState(6);
  const [hourTo, setHourTo] = useState(12);
  const [rows, setRows] = useState<HourRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const range = inquiryPeriodRange(periodDays);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      const result = await supabase.rpc('inquiry_google_ads_hour_compare', {
        p_from: range.from,
        p_to: range.to,
      });
      if (cancelled) return;
      if (result.error) {
        toast.error(result.error.message);
        setRows([]);
      } else {
        setRows((result.data || []) as HourRow[]);
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [allowed, range.from, range.to]);

  const selected = useMemo(() => sumHours(rows, hourFrom, hourTo), [hourFrom, hourTo, rows]);
  const spendTotal = rows.reduce((sum, row) => sum + (Number(row.google_spend) || 0), 0);
  const hasHourlySpend = spendTotal > 0;
  const chartData = rows.map((row) => ({
    label: `${String(row.metric_hour).padStart(2, '0')}:00`,
    google_spend: Number(row.google_spend) || 0,
    form_submits: Number(row.form_submits) || 0,
  }));

  const syncHourlySpend = async () => {
    setSyncing(true);
    try {
      for (const chunk of splitInquiryDateRange(range.from, range.to, 30)) {
        const result = await supabase.functions.invoke('supabase-functions-sync-google-ads', {
          body: { mode: 'hourly', date_from: chunk.from, date_to: chunk.to },
        });
        if (result.error) throw result.error;
      }
      const refreshed = await supabase.rpc('inquiry_google_ads_hour_compare', {
        p_from: range.from,
        p_to: range.to,
      });
      if (refreshed.error) throw refreshed.error;
      setRows((refreshed.data || []) as HourRow[]);
      toast.success('已同步這段日子的小時費用');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '同步小時費用失敗');
    } finally {
      setSyncing(false);
    }
  };

  if (!allowed) {
    return (
      <PageHeader kicker="網站系統" title="廣告查詢比較" description="此頁面只限 Super Admin 查看。" />
    );
  }

  return (
    <div className="flex h-[calc(100dvh-var(--app-top-h)-3rem)] flex-col gap-3 overflow-hidden">
      <PageHeader
        kicker="網站系統"
        title="廣告查詢比較"
        description="按香港時間比較一日入面唔同時段的 Google Ads 總費用和查詢量。日期快選決定用邊段日子合計。EmailMeForm 用系統收到郵件的時間，自己的表格用提交時間。"
      />
      <PagePillGroup role="tablist" aria-label="日期快選">
        {INQUIRY_PERIOD_DAYS.map((days) => {
          const active = periodDays === days;
          return (
            <button
              key={days}
              type="button"
              role="tab"
              aria-selected={active}
              aria-pressed={active}
              className={pagePillClass(active, 'bg-[#0d1a2d] text-white')}
              onClick={() => setPeriodDays(days)}
            >
              {days}日
            </button>
          );
        })}
      </PagePillGroup>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[12px] font-medium text-slate-800">
          由幾點
          <select
            className="mt-1 block h-9 rounded-md border border-slate-300 bg-white px-3 text-[13px]"
            value={hourFrom}
            onChange={(event) => {
              const next = Number(event.target.value);
              setHourFrom(next);
              if (hourTo <= next) setHourTo(Math.min(24, next + 1));
            }}
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
            ))}
          </select>
        </label>
        <label className="text-[12px] font-medium text-slate-800">
          至幾點
          <select
            className="mt-1 block h-9 rounded-md border border-slate-300 bg-white px-3 text-[13px]"
            value={hourTo}
            onChange={(event) => setHourTo(Number(event.target.value))}
          >
            {Array.from({ length: 24 }, (_, index) => index + 1)
              .filter((hour) => hour > hourFrom)
              .map((hour) => (
                <option key={hour} value={hour}>{String(hour).padStart(2, '0')}:00</option>
              ))}
          </select>
        </label>
        <p className="pb-2 text-[13px] text-slate-700">
          {range.from} 至 {range.to}，{String(hourFrom).padStart(2, '0')}:00–{String(hourTo).padStart(2, '0')}:00：
          Google Ads {loading ? '—' : formatHkd(selected.google_spend)}，
          查詢 {loading ? '—' : formatCount(selected.form_submits)}，
          每個查詢 {loading || costPerInquiry(selected.google_spend, selected.form_submits) == null
            ? '—'
            : formatHkd(costPerInquiry(selected.google_spend, selected.form_submits))}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!loading && !hasHourlySpend && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            這個日期未有按小時的 Google Ads 費用。查詢量仍可按鐘點比較。
          </p>
        )}
        <button
          type="button"
          className="h-9 rounded-md bg-[#0d1a2d] px-3 text-[13px] font-semibold text-white disabled:opacity-60"
          disabled={syncing || loading}
          onClick={() => void syncHourlySpend()}
        >
          {syncing ? '同步中…' : '同步這段日子的小時費用'}
        </button>
      </div>
      <div className="shrink-0 overflow-auto rounded-md border border-slate-200 bg-white">
        <table className="min-w-[720px] w-full border-separate border-spacing-0 text-left">
          <thead className="text-[12px] text-white">
            <tr>
              {['時段', 'Google Ads 總費用', '查詢量', '每個查詢'].map((label) => (
                <th key={label} className={`bg-[#0d1a2d] px-3 py-2 font-semibold ${label === '時段' ? '' : 'text-right'}`}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-[14px] text-slate-600">載入中…</td>
              </tr>
            )}
            {!loading && DAYPARTS.map((part) => {
              const total = sumHours(rows, part.from, part.to);
              const cost = costPerInquiry(total.google_spend, total.form_submits);
              const active = hourFrom === part.from && hourTo === part.to;
              return (
                <tr key={part.id} className={`text-[14px] ${active ? 'bg-amber-50' : 'bg-white'}`}>
                  <td className="border-t border-slate-100 px-3 py-2 font-medium text-slate-950">
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => {
                        setHourFrom(part.from);
                        setHourTo(part.to);
                      }}
                    >
                      {part.label}
                    </button>
                  </td>
                  <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums">{formatHkd(total.google_spend)}</td>
                  <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums font-semibold">{formatCount(total.form_submits)}</td>
                  <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums">{cost == null ? '—' : formatHkd(cost)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="flex min-h-[280px] flex-col rounded-md border border-slate-200 bg-white p-4">
          <h3 className="text-[14px] font-semibold text-slate-950">每小時費用與查詢</h3>
          <p className="mt-0.5 text-[12px] text-slate-600">柱是 Google Ads 費用，線是查詢量。時間是香港時間。</p>
          <div className="mt-3 min-h-0 flex-1">
            {loading ? (
              <div className="flex h-full items-center justify-center text-[13px] text-slate-600">載入中…</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="spend" tick={{ fontSize: 11 }} width={64} tickFormatter={(value) => `$${Number(value).toLocaleString('zh-HK', { maximumFractionDigits: 0 })}`} />
                  <YAxis yAxisId="inquiries" orientation="right" tick={{ fontSize: 11 }} width={40} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ fontSize: 12 }}
                    formatter={(value: number, name: string) => [
                      name === 'Google Ads 費用' ? formatHkd(value) : formatCount(value),
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                  <Bar yAxisId="spend" dataKey="google_spend" name="Google Ads 費用" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={28} />
                  <Line yAxisId="inquiries" type="monotone" dataKey="form_submits" name="查詢量" stroke="#0369a1" strokeWidth={1.75} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className="min-h-[280px] overflow-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full border-separate border-spacing-0 text-left">
            <thead className="text-[13px] text-white">
              <tr>
                {['鐘點', 'Google Ads 總費用', '查詢量', '每個查詢'].map((label) => (
                  <th key={label} className={`sticky top-0 bg-[#0d1a2d] px-3 py-2.5 font-semibold ${label === '鐘點' ? '' : 'text-right'}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-[14px] text-slate-600">載入中…</td>
                </tr>
              )}
              {!loading && rows.map((row) => {
                const spend = Number(row.google_spend) || 0;
                const submits = Number(row.form_submits) || 0;
                const cost = costPerInquiry(spend, submits);
                const active = row.metric_hour >= hourFrom && row.metric_hour < hourTo;
                return (
                  <tr key={row.metric_hour} className={`text-[14px] ${active ? 'bg-amber-50' : 'bg-white'}`}>
                    <td className="border-t border-slate-100 px-3 py-2 font-medium text-slate-950">{hourLabel(row.metric_hour)}</td>
                    <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums">{formatHkd(spend)}</td>
                    <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums">{formatCount(submits)}</td>
                    <td className="border-t border-slate-100 px-3 py-2 text-right tabular-nums">{cost == null ? '—' : formatHkd(cost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
