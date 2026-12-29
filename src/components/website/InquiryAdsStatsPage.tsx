import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar, PagePillGroup, PagePillRow, pagePillClass } from '@/components/layout/PageControls';
import { isSuperAdmin } from '@/lib/permissions';
import {
  INQUIRY_PERIOD_DAYS,
  formatCount,
  inquiryPeriodRange,
  matchingInquiryPeriod,
} from '@/lib/inquiryStatsPeriod';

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
  email_inquiry_submits: number;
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
  brand_list_id: string | null;
};

type InquiryGroup = 'BW' | 'FC' | 'WP';

const INQUIRY_GROUPS: InquiryGroup[] = ['BW', 'FC', 'WP'];

type MoneyCell = { amount: number | null; currency: string | null };

type SortKey = 'website_name' | 'google_spend' | 'meta_spend' | 'total_ads_cost' | 'form_submits' | 'cost_per_submit' | 'emailmeform_submits' | 'own_form_submits' | 'email_inquiry_submits';

const COLUMNS: Array<{ key: SortKey; label: string; align: 'left' | 'right'; head: string; cell: string; foot: string }> = [
  { key: 'website_name', label: '網站', align: 'left', head: 'bg-[#0d1a2d] text-white', cell: 'bg-white', foot: 'bg-[#0d1a2d] text-white' },
  { key: 'google_spend', label: 'Google Ads', align: 'right', head: 'bg-amber-700 text-white', cell: 'bg-amber-50', foot: 'bg-amber-800 text-amber-50' },
  { key: 'meta_spend', label: 'Meta Ads', align: 'right', head: 'bg-blue-700 text-white', cell: 'bg-blue-50', foot: 'bg-blue-800 text-blue-50' },
  { key: 'total_ads_cost', label: '廣告總花費', align: 'right', head: 'bg-emerald-800 text-white', cell: 'bg-emerald-50', foot: 'bg-emerald-900 text-emerald-50' },
  { key: 'form_submits', label: '表格提交', align: 'right', head: 'bg-sky-800 text-white', cell: 'bg-sky-50', foot: 'bg-sky-900 text-white' },
  { key: 'cost_per_submit', label: '每個提交', align: 'right', head: 'bg-violet-800 text-white', cell: 'bg-violet-50', foot: 'bg-violet-900 text-violet-50' },
  { key: 'emailmeform_submits', label: 'EmailMeForm', align: 'right', head: 'bg-slate-600 text-white', cell: 'bg-slate-50', foot: 'bg-slate-700 text-slate-100' },
  { key: 'own_form_submits', label: '自己的表格', align: 'right', head: 'bg-teal-800 text-white', cell: 'bg-teal-50', foot: 'bg-teal-900 text-teal-50' },
  { key: 'email_inquiry_submits', label: '電郵查詢', align: 'right', head: 'bg-violet-800 text-white', cell: 'bg-violet-50', foot: 'bg-violet-900 text-violet-50' },
];

const GROUP_BADGE: Record<InquiryGroup, string> = {
  BW: 'bg-sky-100 text-sky-800',
  FC: 'bg-amber-100 text-amber-900',
  WP: 'bg-rose-100 text-rose-800',
};

function inquiryGroup(brandCode: string | null | undefined): InquiryGroup {
  const code = (brandCode || '').trim().toUpperCase();
  if (code.startsWith('FC')) return 'FC';
  if (code.includes('WINE')) return 'WP';
  return 'BW';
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
  return formatCount(value);
}

function spendPart(amount: number | null, currency: string | null): { amount: number; currency: string } | null {
  if (!currency || currency === '多幣') return null;
  return { amount: Number(amount) || 0, currency };
}

function adsTotal(row: StatsRow): MoneyCell {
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
    amount: (google?.amount ?? 0) + (meta?.amount ?? 0),
    currency: google?.currency || meta?.currency || null,
  };
}

function costPerSubmit(row: StatsRow): MoneyCell {
  const total = adsTotal(row);
  const submits = Number(row.form_submits) || 0;
  if (total.currency === '多幣') return { amount: null, currency: '多幣' };
  if (submits <= 0 || total.amount == null || !total.currency) return { amount: null, currency: null };
  return { amount: total.amount / submits, currency: total.currency };
}

function sourcePresentation(row: UnmatchedRow): { title: string; detail: string } {
  if (row.source_key === 'none') {
    return {
      title: '沒有來源網址',
      detail: '這些郵件沒有頁面網址。揀一個網站後，這一批會全部計入該網站。',
    };
  }
  if (row.source_key === 'email:none') {
    return {
      title: '電郵查詢（沒有來源網址）',
      detail: '這些直接寄來的查詢信沒有網站網址。揀一個網站後，這一批會全部計入該網站。',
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
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { systemUser } = useAuth();
  const [dateFrom, setDateFrom] = useState(() => inquiryPeriodRange(30).from);
  const [dateTo, setDateTo] = useState(() => inquiryPeriodRange(30).to);
  const [rows, setRows] = useState<StatsRow[]>([]);
  const [unmatched, setUnmatched] = useState<UnmatchedRow[]>([]);
  const [websites, setWebsites] = useState<WebsiteOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | InquiryGroup>('all');
  const [brandCodeById, setBrandCodeById] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState<SortKey>('form_submits');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [savingKey, setSavingKey] = useState('');
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);

  const allowed = isSuperAdmin(systemUser?.role);

  useEffect(() => {
    if (!sourceDialogOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSourceDialogOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sourceDialogOpen]);

  useEffect(() => {
    if (!allowed) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    async function loadWebsites() {
      const [siteRes, brandRes] = await Promise.all([
        supabase.from('webandsystem_list').select('id, website_name, domain_url, status, brand_list_id').order('website_name'),
        supabase.from('brand_list').select('id, brand_code'),
      ]);
      if (cancelled || siteRes.error) return;
      setWebsites(((siteRes.data || []) as WebsiteOption[]).filter((site) => site.status !== 'archived'));
      if (!brandRes.error) {
        const codes: Record<string, string> = {};
        for (const brand of (brandRes.data || []) as Array<{ id: string; brand_code: string }>) {
          codes[brand.id] = brand.brand_code;
        }
        setBrandCodeById(codes);
      }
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

  const groupByWebsite = useMemo(() => {
    const map = new Map<string, InquiryGroup>();
    for (const site of websites) {
      map.set(site.id, inquiryGroup(brandCodeById[site.brand_list_id || '']));
    }
    return map;
  }, [brandCodeById, websites]);

  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle
      ? rows.filter((row) => `${row.website_name} ${row.domain_url}`.toLowerCase().includes(needle))
      : rows;
  }, [query, rows]);

  const visible = useMemo(() => {
    const filtered = departmentFilter === 'all'
      ? searched
      : searched.filter((row) => groupByWebsite.get(row.website_id) === departmentFilter);
    const sorted = [...filtered].sort((a, b) => {
      if (sortKey === 'total_ads_cost' || sortKey === 'cost_per_submit') {
        const pick = sortKey === 'total_ads_cost' ? adsTotal : costPerSubmit;
        const left = pick(a).amount;
        const right = pick(b).amount;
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
  }, [departmentFilter, groupByWebsite, searched, sortDir, sortKey]);

  const groupCounts = useMemo(() => ({
    all: searched.length,
    BW: searched.filter((row) => groupByWebsite.get(row.website_id) === 'BW').length,
    FC: searched.filter((row) => groupByWebsite.get(row.website_id) === 'FC').length,
    WP: searched.filter((row) => groupByWebsite.get(row.website_id) === 'WP').length,
  }), [groupByWebsite, searched]);

  const unmatchedVisible = useMemo(
    () => [...unmatched].sort((a, b) => Number(b.submits || 0) - Number(a.submits || 0)),
    [unmatched],
  );

  const totals = useMemo(() => visible.reduce((sum, row) => ({
    form_submits: sum.form_submits + Number(row.form_submits || 0),
    emailmeform_submits: sum.emailmeform_submits + Number(row.emailmeform_submits || 0),
    own_form_submits: sum.own_form_submits + Number(row.own_form_submits || 0),
    email_inquiry_submits: sum.email_inquiry_submits + Number(row.email_inquiry_submits || 0),
  }), { form_submits: 0, emailmeform_submits: 0, own_form_submits: 0, email_inquiry_submits: 0 }), [visible]);

  const activePeriod = matchingInquiryPeriod(dateFrom, dateTo);

  if (!allowed) {
    return (
      <PageHeader kicker="網站系統" title="查詢統計" description="此頁面只限 Super Admin 查看。" />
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
    <div className="flex h-[calc(100dvh-var(--app-top-h)-3rem)] flex-col gap-2 overflow-hidden">
      <div className="shrink-0">
        <PageHeader
          kicker="網站系統"
          title="查詢統計"
          description="按網站列出查詢數量。表格提交包括 EmailMeForm、自己的表格和電郵查詢。廣告總花費是 Google 加 Meta。每個提交用廣告總花費除以表格提交。FC 是 Food Channels 品牌，WP 是 Wine，其餘歸 BW。"
        />
      </div>
      <PagePillRow className="shrink-0">
        <PagePillGroup role="tablist" aria-label="日期快選">
          {INQUIRY_PERIOD_DAYS.map((days) => {
            const active = activePeriod === days;
            return (
              <button
                key={days}
                type="button"
                role="tab"
                aria-selected={active}
                aria-pressed={active}
                className={pagePillClass(active, 'bg-[#0d1a2d] text-white')}
                onClick={() => {
                  const range = inquiryPeriodRange(days);
                  setDateFrom(range.from);
                  setDateTo(range.to);
                }}
              >
                {days}日
              </button>
            );
          })}
        </PagePillGroup>
        <PagePillGroup role="tablist" aria-label="品牌分類">
          {(['all', ...INQUIRY_GROUPS] as const).map((group) => {
            const active = departmentFilter === group;
            const activeClass = group === 'FC'
              ? 'bg-amber-600 text-white'
              : group === 'WP'
                ? 'bg-rose-700 text-white'
                : group === 'BW'
                  ? 'bg-sky-700 text-white'
                  : 'bg-[#0d1a2d] text-white';
            return (
              <button
                key={group}
                type="button"
                role="tab"
                aria-selected={active}
                aria-pressed={active}
                className={pagePillClass(active, activeClass)}
                onClick={() => setDepartmentFilter(group)}
              >
                {group === 'all' ? '全部' : group} {groupCounts[group]}
              </button>
            );
          })}
        </PagePillGroup>
      </PagePillRow>
      <div className={`page-filter-controls flex shrink-0 flex-wrap items-end gap-2 ${isModern ? 'm-toolbar' : ''}`}>
        <label className="text-[12px] font-medium text-slate-800">
          由
          <input
            type="date"
            className="mt-1 block h-9 rounded-md border border-slate-300 bg-white px-3 text-[13px]"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>
        <label className="text-[12px] font-medium text-slate-800">
          至
          <input
            type="date"
            className="mt-1 block h-9 rounded-md border border-slate-300 bg-white px-3 text-[13px]"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </label>
        <label className="min-w-[220px] flex-1 text-[12px] font-medium text-slate-800">
          搜尋網站
          <input
            className="mt-1 block h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-[13px]"
            value={query}
            placeholder="網站名稱或網址"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="h-9 rounded-md bg-[#0d1a2d] px-3 text-[13px] font-semibold text-white"
          onClick={() => setSourceDialogOpen(true)}
        >
          對上來源{unmatchedVisible.length > 0 ? ` ${unmatchedVisible.length}` : ''}
        </button>
      </div>
      <PageFilterResultBar
        filteredCount={visible.length}
        totalCount={rows.length}
        onReset={() => {
          setQuery('');
          setDepartmentFilter('all');
          const range = inquiryPeriodRange(30);
          setDateFrom(range.from);
          setDateTo(range.to);
        }}
      />
      <div className="min-h-0 flex-1 overflow-auto overscroll-contain rounded-md border border-slate-200 bg-white">
        <table className="min-w-[1240px] w-full border-separate border-spacing-0 text-left">
          <thead className="text-[13px] text-slate-700">
            <tr>
              {COLUMNS.map((column) => {
                const active = sortKey === column.key;
                const Icon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th key={column.key} className={`sticky top-0 z-20 whitespace-nowrap px-3 py-1.5 text-[12px] font-semibold ${column.head} ${column.align === 'right' ? 'text-right' : ''}`}>
                    <button
                      type="button"
                      className={`inline-flex h-8 items-center gap-1 whitespace-nowrap ${column.align === 'right' ? 'ml-auto' : ''}`}
                      onClick={() => sortBy(column.key)}
                    >
                      {column.label}
                      <Icon size={13} className={active ? 'text-white' : 'text-white/60'} />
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
                <td colSpan={COLUMNS.length} className="px-3 py-8 text-center text-[14px] text-slate-600">這個日期沒有廣告花費或查詢。</td>
              </tr>
            )}
            {!loading && visible.map((row) => {
              const total = adsTotal(row);
              const average = costPerSubmit(row);
              const group = groupByWebsite.get(row.website_id);
              const submits = Number(row.form_submits) || 0;
              const cells = [
                money(row.google_spend, row.google_currency),
                money(row.meta_spend, row.meta_currency),
                money(total.amount, total.currency),
                count(submits),
                money(average.amount, average.currency),
                count(row.emailmeform_submits),
                count(row.own_form_submits),
                count(row.email_inquiry_submits),
              ];
              return (
                <tr key={row.website_id || 'unknown'} className="text-[14px]">
                  <td className={`border-t border-white px-3 py-1.5 ${COLUMNS[0].cell}`}>
                    <span className="flex items-center gap-2">
                      {group && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${GROUP_BADGE[group]}`}>{group}</span>}
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-950">{row.website_name}</span>
                        {row.domain_url && <span className="block text-[12px] text-slate-500">{row.domain_url}</span>}
                      </span>
                    </span>
                  </td>
                  {cells.map((value, index) => {
                    const column = COLUMNS[index + 1];
                    const emphasize = column.key === 'total_ads_cost' || (column.key === 'form_submits' && submits > 0);
                    return (
                      <td key={column.key} className={`border-t border-white px-3 py-1.5 text-right tabular-nums ${column.cell} ${emphasize ? 'font-semibold text-slate-950' : 'text-slate-800'}`}>
                        {column.key === 'form_submits' && submits > 0
                          ? <span className="inline-block min-w-8 rounded-full bg-sky-700 px-2 py-0.5 text-white">{value}</span>
                          : value}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {!loading && visible.length > 0 && (
            <tfoot className="text-[12px] font-semibold">
              <tr>
                {[
                  `共 ${visible.length} 個網站`,
                  '各網站各自合計',
                  '品牌合計',
                  '各行各自合計',
                  count(totals.form_submits),
                  '各網站各自計算',
                  count(totals.emailmeform_submits),
                  count(totals.own_form_submits),
                  count(totals.email_inquiry_submits),
                ].map((value, index) => {
                  const column = COLUMNS[index];
                  return (
                    <td key={column.key} className={`sticky bottom-0 z-20 whitespace-nowrap px-3 py-2 ${column.foot} ${column.align === 'right' ? 'text-right' : ''}`}>
                      {value}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {sourceDialogOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSourceDialogOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unmatched-source-title"
            className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="unmatched-source-title" className="text-[18px] font-semibold tracking-tight">未能對上的來源</h2>
                <p className="mt-1 text-[13px] text-slate-600">揀網站之後，所選日期的提交會計入該網站。已對上的可以改選，或改回未對上。</p>
              </div>
              <button
                type="button"
                className="h-9 shrink-0 rounded-md border border-slate-300 px-3 text-[13px] font-medium text-slate-800"
                onClick={() => setSourceDialogOpen(false)}
              >
                關閉
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="min-w-[720px] w-full border-collapse text-left">
                <thead className="text-[12px] text-slate-700">
                  <tr>
                    <th className="sticky top-0 z-10 bg-slate-100 px-4 py-2 font-medium">來源</th>
                    <th className="sticky top-0 z-10 bg-slate-100 px-4 py-2 text-right font-medium">提交</th>
                    <th className="sticky top-0 z-10 bg-slate-100 px-4 py-2 font-medium">對上網站</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-[14px] text-slate-600">載入中…</td>
                    </tr>
                  )}
                  {!loading && unmatchedVisible.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-[14px] text-slate-600">這個日期的來源都已對上網站網域。</td>
                    </tr>
                  )}
                  {!loading && unmatchedVisible.map((row) => {
                    const presentation = sourcePresentation(row);
                    return (
                      <tr key={row.source_key} className="border-t border-slate-100 text-[14px]">
                        <td className="px-4 py-2">
                          <span className="block font-medium text-slate-950">{presentation.title}</span>
                          {presentation.detail && (
                            <span className="block break-all text-[12px] text-slate-500">{presentation.detail}</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">{count(row.submits)}</td>
                        <td className="px-4 py-2">
                          <select
                            className="h-10 w-full max-w-md rounded-md border border-slate-300 bg-white px-2 text-[13px]"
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
          </div>
        </div>
      )}
    </div>
  );
}
