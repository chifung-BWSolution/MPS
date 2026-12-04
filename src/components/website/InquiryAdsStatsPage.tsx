import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { isSuperAdmin } from '@/lib/permissions';

type StatsRow = {
  website_id: string;
  website_name: string;
  domain_url: string;
  google_spend: number | null;
  google_currency: string | null;
  meta_spend: number | null;
  meta_currency: string | null;
  form_submits: number;
  emailmeform_submits: number;
  own_form_submits: number;
};

type UnmatchedRow = {
  source_key: string;
  sample_label: string;
  submits: number;
  website_id: string | null;
};

type WebsiteOption = {
  id: string;
  website_name: string;
  domain_url: string | null;
  status: string | null;
};

type SortKey = 'website_name' | 'google_spend' | 'meta_spend' | 'form_submits' | 'cost_per_submit' | 'emailmeform_submits' | 'own_form_submits';

const COLUMNS: Array<{ key: SortKey; label: string; align: 'left' | 'right' }> = [
  { key: 'website_name', label: '網站', align: 'left' },
  { key: 'google_spend', label: 'Google Ads', align: 'right' },
  { key: 'meta_spend', label: 'Meta Ads', align: 'right' },
  { key: 'form_submits', label: '表格提交', align: 'right' },
  { key: 'cost_per_submit', label: '每個提交', align: 'right' },
  { key: 'emailmeform_submits', label: 'EmailMeForm', align: 'right' },
  { key: 'own_form_submits', label: '自己的表格', align: 'right' },
];

function hongKongDate(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function money(amount: number | null, currency: string | null): string {
  if (!currency) return '—';
  if (currency === '多幣') return '多幣';
  const value = Number(amount) || 0;
  try {
    return new Intl.NumberFormat('zh-HK', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency} ${Math.round(value).toLocaleString('zh-HK')}`;
  }
}

function count(value: number): string {
  return Number(value || 0).toLocaleString('zh-HK');
}

function spendPart(amount: number | null, currency: string | null): { amount: number; currency: string } | null {
  if (!currency || currency === '多幣') return null;
  return { amount: Number(amount) || 0, currency };
}

function costPerSubmit(row: StatsRow): { amount: number | null; currency: string | null } {
  const submits = Number(row.form_submits) || 0;
  if (submits <= 0) return { amount: null, currency: null };
  if (row.google_currency === '多幣' || row.meta_currency === '多幣') {
    return { amount: null, currency: '多幣' };
  }
  const google = spendPart(row.google_spend, row.google_currency);
  const meta = spendPart(row.meta_spend, row.meta_currency);
  if (google && meta && google.currency !== meta.currency) {
    return { amount: null, currency: '多幣' };
  }
  if (!google && !meta) return { amount: null, currency: null };
  return {
    amount: ((google?.amount ?? 0) + (meta?.amount ?? 0)) / submits,
    currency: google?.currency || meta?.currency || null,
  };
}

function sourcePresentation(row: UnmatchedRow): { title: string; detail: string } {
  if (row.source_key === 'none') {
    return {
      title: '沒有來源網址',
      detail: '這些郵件沒有頁面網址。揀一個網站後，這一批會全部計入該網站。',
    };
  }
  if (row.source_key.startsWith('emf:')) {
    const formId = row.source_key.slice(4);
    return {
      title: row.sample_label.trim() || 'EmailMeForm 表格',
      detail: `https://www.emailmeform.com/builder/form/${formId}`,
    };
  }
  if (row.source_key.startsWith('host:')) {
    return {
      title: row.source_key.slice(5),
      detail: row.sample_label.trim(),
    };
  }
  return { title: row.source_key, detail: '' };
}

export function InquiryAdsStatsPage() {
  const { userInfo, systemUser } = useAuth();
  const [dateFrom, setDateFrom] = useState(() => hongKongDate(-29));
  const [dateTo, setDateTo] = useState(() => hongKongDate(0));
  const [rows, setRows] = useState<StatsRow[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedRow[]>([]);
  const [websites, setWebsites] = useState<WebsiteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('form_submits');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [savingKey, setSavingKey] = useState('');

  const allowed = isSuperAdmin(userInfo?.role_tag, systemUser?.position);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    async function loadWebsites() {
      const { data, error } = await supabase
        .from('webandsystem_list')
        .select('id, website_name, domain_url, status')
        .order('website_name');
      if (cancelled || error) return;
      setWebsites(((data || []) as WebsiteOption[]).filter((site) => site.status !== 'archived'));
    }
    void loadWebsites();
    return () => {
      cancelled = true;
    };
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    async function load() {
      setLoading(true);
      const [stats, sources] = await Promise.all([
        supabase.rpc('inquiry_website_period_stats', { p_from: dateFrom, p_to: dateTo }),
        supabase.rpc('inquiry_unmatched_referrers', { p_from: dateFrom, p_to: dateTo }),
      ]);
      if (cancelled) return;
      if (stats.error) {
        toast.error(stats.error.message);
        setRows([]);
      } else {
        setRows((stats.data || []) as StatsRow[]);
      }
      if (sources.error) {
        toast.error(sources.error.message);
        setUnmatched([]);
      } else {
        setUnmatched((sources.data || []) as UnmatchedRow[]);
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [allowed, dateFrom, dateTo]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? rows.filter((row) => `${row.website_name} ${row.domain_url}`.toLowerCase().includes(needle))
      : rows;
    const sorted = [...filtered].sort((a, b) => {
      if (sortKey === 'cost_per_submit') {
        const left = costPerSubmit(a).amount;
        const right = costPerSubmit(b).amount;
        if (left == null && right == null) return 0;
        if (left == null) return 1;
        if (right == null) return -1;
        return sortDir === 'asc' ? left - right : right - left;
      }
      const left = a[sortKey];
      const right = b[sortKey];
      const gap = typeof left === 'string' || typeof right === 'string'
        ? String(left || '').localeCompare(String(right || ''), 'zh-Hant')
        : (Number(left) || 0) - (Number(right) || 0);
      return sortDir === 'asc' ? gap : -gap;
    });
    return sorted;
  }, [query, rows, sortDir, sortKey]);

  const unmatchedVisible = useMemo(
    () => [...unmatched].sort((a, b) => Number(b.submits || 0) - Number(a.submits || 0)),
    [unmatched],
  );

  const totals = useMemo(() => visible.reduce((sum, row) => ({
    form_submits: sum.form_submits + Number(row.form_submits || 0),
    emailmeform_submits: sum.emailmeform_submits + Number(row.emailmeform_submits || 0),
    own_form_submits: sum.own_form_submits + Number(row.own_form_submits || 0),
  }), { form_submits: 0, emailmeform_submits: 0, own_form_submits: 0 }), [visible]);

  if (!allowed) {
    return (
      <div className="space-y-4">
        <h1 className="text-[32px] font-bold tracking-tight">查詢統計</h1>
        <p className="text-[14px] text-muted-foreground">此頁面只限 Super Admin 查看。</p>
      </div>
    );
  }

  const sortBy = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortKey(key);
    setSortDir(key === 'website_name' ? 'asc' : 'desc');
  };

  const assignSource = async (sourceKey: string, websiteId: string) => {
    const previous = unmatched.find((row) => row.source_key === sourceKey)?.website_id ?? null;
    setUnmatched((current) => current.map((row) => (
      row.source_key === sourceKey ? { ...row, website_id: websiteId || null } : row
    )));
    setSavingKey(sourceKey);
    const result = websiteId
      ? await supabase.from('inquiry_referrer_website_map').upsert({
        source_key: sourceKey,
        website_id: websiteId,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'source_key' })
      : await supabase.from('inquiry_referrer_website_map').delete().eq('source_key', sourceKey);
    setSavingKey('');
    if (result.error) {
      setUnmatched((current) => current.map((row) => (
        row.source_key === sourceKey ? { ...row, website_id: previous } : row
      )));
      toast.error(result.error.message);
      return;
    }
    const [stats, sources] = await Promise.all([
      supabase.rpc('inquiry_website_period_stats', { p_from: dateFrom, p_to: dateTo }),
      supabase.rpc('inquiry_unmatched_referrers', { p_from: dateFrom, p_to: dateTo }),
    ]);
    if (stats.error) toast.error(stats.error.message);
    else setRows((stats.data || []) as StatsRow[]);
    if (sources.error) toast.error(sources.error.message);
    else setUnmatched((sources.data || []) as UnmatchedRow[]);
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[32px] font-bold tracking-tight">查詢統計</h1>
        <p className="mt-1 max-w-3xl text-[14px] leading-6 text-muted-foreground">
          每個網站在所選日期的 Google Ads 花費、Meta Ads 花費，以及表格提交。每個提交是該行 Google 加 Meta 的花費，除以表格提交。Google 用已對上該網站的廣告活動。Meta 用網站所屬品牌的廣告合計，同一品牌的網站會看到同一個 Meta 數字，所以每個提交亦包含成個品牌的 Meta 花費。
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[13px] font-medium text-slate-800">
          由
          <input
            type="date"
            className="mt-1 block h-11 rounded-md border border-slate-300 bg-white px-3 text-[14px]"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>
        <label className="text-[13px] font-medium text-slate-800">
          至
          <input
            type="date"
            className="mt-1 block h-11 rounded-md border border-slate-300 bg-white px-3 text-[14px]"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </label>
        <label className="min-w-[220px] flex-1 text-[13px] font-medium text-slate-800">
          搜尋網站
          <input
            className="mt-1 block h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-[14px]"
            value={query}
            placeholder="網站名稱或網址"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
        <table className="min-w-[980px] w-full border-collapse text-left">
          <thead className="bg-slate-50 text-[13px] text-slate-700">
            <tr>
              {COLUMNS.map((column) => {
                const active = sortKey === column.key;
                const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th key={column.key} className={`px-3 py-2 font-medium ${column.align === 'right' ? 'text-right' : ''}`}>
                    <button
                      type="button"
                      className={`inline-flex min-h-11 items-center gap-1 ${column.align === 'right' ? 'ml-auto' : ''}`}
                      onClick={() => sortBy(column.key)}
                    >
                      {column.label}
                      <Icon size={14} className={active ? 'text-sky-700' : 'text-slate-400'} />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-[14px] text-slate-600">載入中…</td>
              </tr>
            )}
            {!loading && visible.length === 0 && (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-[14px] text-slate-600">這個日期沒有廣告花費或表格提交。</td>
              </tr>
            )}
            {!loading && visible.map((row) => {
              const average = costPerSubmit(row);
              return (
                <tr key={row.website_id || 'unknown'} className="border-t border-slate-100 text-[14px]">
                  <td className="px-3 py-2">
                    <span className="block font-medium text-slate-950">{row.website_name}</span>
                    {row.domain_url && <span className="block text-[12px] text-slate-500">{row.domain_url}</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(row.google_spend, row.google_currency)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(row.meta_spend, row.meta_currency)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{count(row.form_submits)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(average.amount, average.currency)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(row.emailmeform_submits)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(row.own_form_submits)}</td>
                </tr>
              );
            })}
          </tbody>
          {!loading && visible.length > 0 && (
            <tfoot className="border-t border-slate-200 bg-slate-50 text-[13px] font-semibold text-slate-900">
              <tr>
                <td className="px-3 py-2">共 {visible.length} 個網站</td>
                <td className="px-3 py-2 text-right text-slate-500">各網站各自合計</td>
                <td className="px-3 py-2 text-right text-slate-500">品牌合計</td>
                <td className="px-3 py-2 text-right tabular-nums">{count(totals.form_submits)}</td>
                <td className="px-3 py-2 text-right text-slate-500">各網站各自計算</td>
                <td className="px-3 py-2 text-right tabular-nums">{count(totals.emailmeform_submits)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{count(totals.own_form_submits)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <section className="space-y-2">
        <h2 className="text-[18px] font-semibold tracking-tight">未能對上的來源</h2>
        <p className="max-w-3xl text-[14px] leading-6 text-muted-foreground">
          來源網址不是網站列表裡的網域時，會先歸入「未能對上網站」。在這裡揀網站之後，這個日期範圍的提交會計入該網站。已對上的可以改選，或改回未對上。
        </p>
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="min-w-[720px] w-full border-collapse text-left">
            <thead className="bg-slate-50 text-[13px] text-slate-700">
              <tr>
                <th className="px-3 py-2 font-medium">來源</th>
                <th className="px-3 py-2 text-right font-medium">提交</th>
                <th className="px-3 py-2 font-medium">對上網站</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-[14px] text-slate-600">載入中…</td>
                </tr>
              )}
              {!loading && unmatchedVisible.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-[14px] text-slate-600">這個日期的來源都已對上網站網域。</td>
                </tr>
              )}
              {!loading && unmatchedVisible.map((row) => {
                const presentation = sourcePresentation(row);
                return (
                  <tr key={row.source_key} className="border-t border-slate-100 text-[14px]">
                    <td className="px-3 py-2">
                      <span className="block font-medium text-slate-950">{presentation.title}</span>
                      {presentation.detail && (
                        <span className="block max-w-xl break-all text-[12px] text-slate-500">{presentation.detail}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{count(row.submits)}</td>
                    <td className="px-3 py-2">
                      <select
                        className="h-11 w-full max-w-md rounded-md border border-slate-300 bg-white px-3 text-[14px]"
                        value={row.website_id || ''}
                        disabled={savingKey === row.source_key}
                        onChange={(event) => void assignSource(row.source_key, event.target.value)}
                      >
                        <option value="">未對上</option>
                        {websites.map((site) => (
                          <option key={site.id} value={site.id}>
                            {site.website_name}{site.domain_url ? ` · ${site.domain_url}` : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
