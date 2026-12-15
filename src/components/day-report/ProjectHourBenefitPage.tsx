import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Briefcase, Globe, ListTodo, Loader2, Monitor, Pencil, RefreshCw, Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { supabase } from '@/lib/supabase';
import { DayReportFilterBar } from '@/components/day-report/DayReportFilterBar';
import { useStaffDirectoryFilter } from '@/components/day-report/StaffDirectoryFilterSelects';
import {
  REPORT_PROJECT_KIND_LABELS,
  REPORT_PROJECT_KIND_OPTIONS,
  reportProjectKind,
  type ReportProjectKind,
  type ReportProjectKindFilter,
} from '@/lib/reportProjectKind';
import { LABOUR_RATE_LABEL, labourCost, roundHours, toHours } from '@/lib/clientProjectLabour';
import {
  computeGp,
  estimatedMoneyFor,
  formatQuotationListMoney,
  quotationListGpClass,
} from '@/lib/quotationListMoney';
import { INCOMES_TABLE } from '@/lib/quotationIncomes';
import { EXPENSE_RELATED_TYPE_PROJECT, EXPENSES_TABLE } from '@/lib/quotationExpenses';
import { pitchingStatusConfig, type PitchingStatus } from '@/data/pitchingData';
import { buildSameOriginHref } from '@/lib/appNavigation';
import { buildWebsiteDetailHref } from '@/lib/websiteNavigation';
import { quotationProjectSubModule } from '@/lib/quotationProjectNavigation';
import { buildDashboardProjectHref } from '@/lib/dashboardProjectNavigation';
import { fccAsanaTaskUrl } from '@/lib/fccAsanaDigest';

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];
const CHUNK = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PeriodType = 'day' | 'week' | 'month';

type EntryRow = {
  id: string;
  staff_id: string;
  related_id: string | null;
  related_name: string | null;
  hours: number | string | null;
};

type HubRow = {
  id: string;
  name: string;
  related_type: string;
  related_id: string | null;
  status: string | null;
  meta: { profile_type?: string } | null;
};

type StaffRow = {
  id: string;
  display_name: string | null;
  position: string | null;
  user_role: string | null;
};

type QuotationRow = {
  id: string;
  pitching_code: string | null;
  display_name: string | null;
  client_name: string | null;
  signed_date: string | null;
  status: string | null;
  assigned_pm_name: string | null;
  main_pm_id: string | null;
  project_types: string | null;
  type_section: string | null;
  estimated_income: number | string | null;
  estimated_expenses: unknown;
  main_pm: { display_name: string | null } | { display_name: string | null }[] | null;
};

type MoneyRow = {
  income: number;
  expense: number;
  estimatedGp: number | null;
};

type ProjectRow = {
  projectId: string;
  kind: ReportProjectKind;
  typeLabel: string;
  code: string;
  name: string;
  pmName: string;
  designerName: string;
  signedDate: string;
  statusLabel: string;
  people: number;
  hours: number;
  labourCost: number;
  projectReturn: number | null;
  detailHref: string | null;
};

const KIND_BADGE_CLASS: Record<ReportProjectKind, string> = {
  system: 'bg-indigo-50 text-indigo-700',
  website: 'bg-sky-50 text-sky-700',
  quotation_client: 'bg-amber-50 text-amber-700',
  vchannel: 'bg-purple-50 text-purple-700',
  asana_task: 'bg-orange-50 text-orange-700',
  manual: 'bg-slate-100 text-slate-600',
  orphan: 'bg-rose-50 text-rose-700',
};

const OTHER_STATUS_LABELS: Record<string, string> = {
  planning: '規劃中',
  active: '進行中',
  in_progress: '進行中',
  completed: '已完成',
  paused: '暫停',
  cancelled: '已取消',
  archived: '已封存',
};

const PAGE_DESCRIPTION = '按匯報關聯的項目統計所選期間的工時。人工成本 = 工時 × 內部時薪。客戶項目的項目收益 = 毛利 − 人工成本。';

function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function startOfWeekMonday(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

function getDateRange(periodType: PeriodType, anchor: Date): { start: string; end: string } {
  if (periodType === 'day') {
    const s = toDateStr(anchor);
    return { start: s, end: s };
  }
  if (periodType === 'week') {
    const start = startOfWeekMonday(anchor);
    return { start: toDateStr(start), end: toDateStr(addDays(start, 6)) };
  }
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { start: toDateStr(start), end: toDateStr(end) };
}

function formatPeriodLabel(periodType: PeriodType, anchor: Date): string {
  if (periodType === 'day') {
    return `${anchor.getFullYear()}/${anchor.getMonth() + 1}/${anchor.getDate()}（${WEEKDAY_LABELS[anchor.getDay()]}）`;
  }
  if (periodType === 'week') {
    const { start, end } = getDateRange('week', anchor);
    const s = parseDateStr(start);
    const e = parseDateStr(end);
    return `${s.getFullYear()}/${s.getMonth() + 1}/${s.getDate()} – ${e.getMonth() + 1}/${e.getDate()}`;
  }
  return `${anchor.getFullYear()}年${anchor.getMonth() + 1}月`;
}

function shiftAnchor(periodType: PeriodType, anchor: Date, delta: number): Date {
  if (periodType === 'day') return addDays(anchor, delta);
  if (periodType === 'week') return addDays(anchor, delta * 7);
  return new Date(anchor.getFullYear(), anchor.getMonth() + delta, 1);
}

function formatHours(n: number): string {
  const rounded = roundHours(n);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatSignedDate(value: string | null | undefined): string {
  const iso = (value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  return iso.replace(/-/g, '/');
}

function estimatedExpenseItems(raw: unknown): Array<{ id?: string; amount: number; notes?: string; quote_ref?: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as { id?: string; amount?: unknown; notes?: string; quote_ref?: string };
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) return [];
    return [{ id: row.id, amount, notes: row.notes, quote_ref: row.quote_ref }];
  });
}

function projectDetailHref(hub: HubRow | undefined, quotation: QuotationRow | undefined, projectId: string): string | null {
  const relatedId = hub?.related_id?.trim() || '';
  if (hub?.related_type === 'quotation_client' && relatedId) {
    const page = quotationProjectSubModule(quotation?.status || undefined);
    const section = quotation?.type_section === 'system-dev' ? 'system-dev' : 'quotation';
    return buildSameOriginHref(`${section}/${page}?id=${encodeURIComponent(relatedId)}`);
  }
  if (hub?.related_type === 'webandsystem' && relatedId) {
    const page = hub.meta?.profile_type === 'system' ? 'system-list' : 'list';
    return buildWebsiteDetailHref(relatedId, page);
  }
  if (!hub && /^\d{6,}$/.test(projectId)) return fccAsanaTaskUrl(projectId);
  if (hub?.id) return buildDashboardProjectHref(hub.id);
  return null;
}

function embedName(value: QuotationRow['main_pm']): string {
  if (!value) return '';
  const row = Array.isArray(value) ? value[0] : value;
  return (row?.display_name || '').trim();
}

function isDesigner(staff: StaffRow | undefined): boolean {
  if (!staff) return false;
  if (staff.user_role === 'designer') return true;
  return /設計|designer/i.test(staff.position || '');
}

function isProjectManager(staff: StaffRow | undefined): boolean {
  if (!staff) return false;
  if (staff.user_role === 'project_manager') return true;
  return /\bPM\b|項目經理|專案經理|project manager/i.test(staff.position || '');
}

function statusLabel(kind: ReportProjectKind, quotationStatus: string, hubStatus: string): string {
  const clientStatus = (quotationStatus || (kind === 'quotation_client' ? hubStatus : '')).trim();
  if (kind === 'quotation_client' && clientStatus in pitchingStatusConfig) {
    return pitchingStatusConfig[clientStatus as PitchingStatus].label;
  }
  const raw = (kind === 'quotation_client' ? clientStatus : hubStatus).trim();
  if (!raw) return '—';
  return OTHER_STATUS_LABELS[raw] || raw;
}

function KindIcon({ kind }: { kind: ReportProjectKind }) {
  const props = { size: 10 };
  if (kind === 'system') return <Monitor {...props} />;
  if (kind === 'website') return <Globe {...props} />;
  if (kind === 'quotation_client') return <Briefcase {...props} />;
  if (kind === 'vchannel') return <Video {...props} />;
  if (kind === 'asana_task') return <ListTodo {...props} />;
  if (kind === 'manual') return <Pencil {...props} />;
  return <AlertTriangle {...props} />;
}

function uuidIds(ids: string[]): string[] {
  return ids.filter((id) => UUID_RE.test(id.trim()));
}

async function selectInChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const rows: T[] = [];
  for (let i = 0; i < unique.length; i += CHUNK) {
    rows.push(...await load(unique.slice(i, i + CHUNK)));
  }
  return rows;
}

export function ProjectHourBenefitPage() {
  const { layoutTheme } = useApp();
  const staffFilter = useStaffDirectoryFilter();
  const [periodType, setPeriodType] = useState<PeriodType>('month');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [typeFilter, setTypeFilter] = useState<ReportProjectKindFilter>('all');
  const [nameQuery, setNameQuery] = useState('');
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [hubs, setHubs] = useState<Record<string, HubRow>>({});
  const [staffById, setStaffById] = useState<Record<string, StaffRow>>({});
  const [quotations, setQuotations] = useState<Record<string, QuotationRow>>({});
  const [moneyByQuotation, setMoneyByQuotation] = useState<Record<string, MoneyRow>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const dateRange = useMemo(
    () => getDateRange(periodType, anchorDate),
    [periodType, anchorDate],
  );

  const fetchData = useCallback(async () => {
    try {
      const { data: reportData, error: reportError } = await supabase
        .from('day_reports')
        .select('id')
        .gte('report_date', dateRange.start)
        .lte('report_date', dateRange.end);
      if (reportError) throw reportError;

      const reportIds = (reportData || []).map((row) => row.id).filter(Boolean);
      const entryData = await selectInChunks<EntryRow>(reportIds, async (chunk) => {
        const { data, error } = await supabase
          .from('day_report_entries')
          .select('id, staff_id, related_id, related_name, hours')
          .in('day_report_id', chunk)
          .not('related_id', 'is', null);
        if (error) throw error;
        return (data || []) as EntryRow[];
      });

      const projectIds = uuidIds(entryData.map((row) => row.related_id || ''));
      const staffIds = uuidIds(entryData.map((row) => row.staff_id));
      const [hubRows, staffRows] = await Promise.all([
        selectInChunks<HubRow>(projectIds, async (chunk) => {
          const { data, error } = await supabase
            .from('projects')
            .select('id, name, related_type, related_id, status, meta')
            .in('id', chunk);
          if (error) throw error;
          return (data || []) as HubRow[];
        }),
        selectInChunks<StaffRow>(staffIds, async (chunk) => {
          const { data, error } = await supabase
            .from('staffs')
            .select('id, display_name, position, user_role')
            .in('id', chunk);
          if (error) throw error;
          return (data || []) as StaffRow[];
        }),
      ]);

      const hubMap: Record<string, HubRow> = {};
      hubRows.forEach((row) => { if (row.id) hubMap[row.id] = row; });
      const staffMap: Record<string, StaffRow> = {};
      staffRows.forEach((row) => { if (row.id) staffMap[row.id] = row; });

      const quotationMap: Record<string, QuotationRow> = {};
      const money: Record<string, MoneyRow> = {};
      try {
        const quotationIds = hubRows
          .filter((row) => row.related_type === 'quotation_client')
          .map((row) => row.related_id || '');
        const quotationRows = await selectInChunks<QuotationRow>(quotationIds, async (chunk) => {
          const { data, error } = await supabase
            .from('quotation_client_project')
            .select('id, pitching_code, display_name, client_name, signed_date, status, project_types, assigned_pm_name, main_pm_id, estimated_income, estimated_expenses, main_pm:staffs!main_pm_id(display_name)')
            .in('id', chunk);
          if (error) throw error;
          return (data || []) as QuotationRow[];
        });
        quotationRows.forEach((row) => {
          if (row.id) quotationMap[row.id] = { ...row, type_section: null };
        });
        try {
          const typeIds = uuidIds(quotationRows.map((row) => row.project_types || ''));
          const typeRows = await selectInChunks<{ id: string; section: string | null }>(typeIds, async (chunk) => {
            const { data, error } = await supabase
              .from('quotation_project_types')
              .select('id, section')
              .in('id', chunk);
            if (error) throw error;
            return data || [];
          });
          const sectionByType = new Map(typeRows.map((row) => [row.id, row.section || '']));
          Object.values(quotationMap).forEach((row) => {
            row.type_section = sectionByType.get(row.project_types || '') || null;
          });
        } catch (typeError) {
          console.error('[ProjectHourBenefit] Project type lookup failed:', typeError);
        }

        const quotationHubIds = uuidIds(hubRows
          .filter((row) => row.related_type === 'quotation_client')
          .map((row) => row.id));
        const [incomeRows, expenseRows] = await Promise.all([
          selectInChunks<{ quotation_client_project_id: string | null; billed_amount: number | string | null }>(quotationIds, async (chunk) => {
            const { data, error } = await supabase
              .from(INCOMES_TABLE)
              .select('quotation_client_project_id, billed_amount')
              .in('quotation_client_project_id', chunk);
            if (error) throw error;
            return data || [];
          }),
          selectInChunks<{ related_id: string | null; billed_amount: number | string | null }>(quotationHubIds, async (chunk) => {
            const { data, error } = await supabase
              .from(EXPENSES_TABLE)
              .select('related_id, billed_amount')
              .eq('related_type', EXPENSE_RELATED_TYPE_PROJECT)
              .in('related_id', chunk);
            if (error) throw error;
            return data || [];
          }),
        ]);

        const expenseByHub = new Map<string, number>();
        expenseRows.forEach((row) => {
          const id = row.related_id?.trim();
          if (!id) return;
          expenseByHub.set(id, (expenseByHub.get(id) || 0) + (Number(row.billed_amount) || 0));
        });
        const incomeByQuotation = new Map<string, number>();
        incomeRows.forEach((row) => {
          const id = row.quotation_client_project_id?.trim();
          if (!id) return;
          incomeByQuotation.set(id, (incomeByQuotation.get(id) || 0) + (Number(row.billed_amount) || 0));
        });

        quotationRows.forEach((row) => {
          const hubId = hubRows.find((hub) => hub.related_type === 'quotation_client' && hub.related_id === row.id)?.id || '';
          const estimatedIncomeRaw = row.estimated_income == null || row.estimated_income === ''
            ? null
            : Number(row.estimated_income);
          const estimated = estimatedMoneyFor({
            estimatedIncome: estimatedIncomeRaw != null && Number.isFinite(estimatedIncomeRaw) ? estimatedIncomeRaw : null,
            estimatedExpenses: estimatedExpenseItems(row.estimated_expenses),
          });
          money[row.id] = {
            income: incomeByQuotation.get(row.id) || 0,
            expense: hubId ? (expenseByHub.get(hubId) || 0) : 0,
            estimatedGp: estimated.gp,
          };
        });
      } catch (moneyError) {
        console.error('[ProjectHourBenefit] Project money lookup failed:', moneyError);
      }

      setEntries(entryData);
      setHubs(hubMap);
      setStaffById(staffMap);
      setQuotations(quotationMap);
      setMoneyByQuotation(money);
    } catch (err) {
      console.error('[ProjectHourBenefit] Failed to fetch data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateRange.end, dateRange.start]);

  useEffect(() => {
    setLoading(true);
    void fetchData();
  }, [fetchData]);

  const rows = useMemo((): ProjectRow[] => {
    const q = nameQuery.trim().toLowerCase();
    const byProject = new Map<string, EntryRow[]>();
    entries.forEach((entry) => {
      const projectId = entry.related_id?.trim();
      if (!projectId || !entry.staff_id || !staffFilter.includes(entry.staff_id)) return;
      if (toHours(entry.hours) <= 0) return;
      const list = byProject.get(projectId) || [];
      list.push(entry);
      byProject.set(projectId, list);
    });

    const result: ProjectRow[] = [];
    byProject.forEach((list, projectId) => {
      const hub = hubs[projectId];
      const quotationId = hub?.related_type === 'quotation_client' ? (hub.related_id || '') : '';
      const quotation = quotationId ? quotations[quotationId] : undefined;
      const profileType = typeof hub?.meta?.profile_type === 'string' ? hub.meta.profile_type : '';
      const kind = reportProjectKind(hub
        ? { relatedType: hub.related_type, profileType }
        : (/^\d{6,}$/.test(projectId) ? { relatedType: 'asana_task' } : null));
      if (typeFilter !== 'all' && kind !== typeFilter) return;

      const hoursByStaff = new Map<string, number>();
      let rawHours = 0;
      let fallbackName = '';
      list.forEach((entry) => {
        const hours = toHours(entry.hours);
        rawHours += hours;
        hoursByStaff.set(entry.staff_id, (hoursByStaff.get(entry.staff_id) || 0) + hours);
        if (!fallbackName && entry.related_name) fallbackName = entry.related_name.trim();
      });
      const hours = roundHours(rawHours);
      if (hours <= 0) return;

      const topNamed = (match: (staff: StaffRow | undefined) => boolean) => {
        let bestId = '';
        let bestHours = -1;
        hoursByStaff.forEach((staffHours, staffId) => {
          if (!match(staffById[staffId])) return;
          if (staffHours > bestHours) {
            bestHours = staffHours;
            bestId = staffId;
          }
        });
        return (staffById[bestId]?.display_name || '').trim();
      };

      const storedPm = embedName(quotation?.main_pm) || (quotation?.assigned_pm_name || '').trim();
      const pmName = (storedPm && storedPm !== '—' ? storedPm : '') || topNamed(isProjectManager) || '—';
      const designerName = topNamed(isDesigner) || '—';
      const code = (quotation?.pitching_code || '').trim();
      const name = (quotation?.display_name || hub?.name || fallbackName || projectId).trim();
      const clientName = (quotation?.client_name || '').trim();
      const quotationStatus = (quotation?.status || '').trim();
      const label = statusLabel(kind, quotationStatus, hub?.status || '');
      const money = quotationId ? moneyByQuotation[quotationId] : undefined;
      const cost = labourCost(hours);
      let projectReturn: number | null = null;
      if (quotation && money && (quotationStatus === 'confirmed' || quotationStatus === 'closed')) {
        projectReturn = computeGp(computeGp(money.income, money.expense), cost);
      } else if (quotation && money?.estimatedGp != null) {
        projectReturn = computeGp(money.estimatedGp, cost);
      }

      const searchable = [code, name, clientName, pmName, designerName, label, REPORT_PROJECT_KIND_LABELS[kind]]
        .join(' ')
        .toLowerCase();
      if (q && !searchable.includes(q)) return;

      result.push({
        projectId,
        kind,
        typeLabel: REPORT_PROJECT_KIND_LABELS[kind],
        code,
        name,
        pmName,
        designerName,
        signedDate: formatSignedDate(quotation?.signed_date),
        statusLabel: label,
        people: hoursByStaff.size,
        hours,
        labourCost: cost,
        projectReturn,
        detailHref: projectDetailHref(hub, quotation, projectId),
      });
    });

    return result.sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'zh-Hant'));
  }, [entries, hubs, moneyByQuotation, nameQuery, quotations, staffById, staffFilter.includes, typeFilter]);

  return (
    <div>
      <div className={layoutTheme === 'modern' ? 'mb-5 space-y-3' : 'sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]'}>
        {layoutTheme === 'modern' ? (
          <PageHero kicker="工作匯報" title="項目工時效益" description={PAGE_DESCRIPTION} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight">項目工時效益</h1>
              <p className="text-[13px] text-muted-foreground mt-0.5">{PAGE_DESCRIPTION}</p>
            </div>
            <button
              type="button"
              onClick={() => { setRefreshing(true); void fetchData(); }}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] text-muted-foreground hover:text-teal-700 hover:bg-teal-50 transition-colors shrink-0"
            >
              <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
              重新整理
            </button>
          </div>
        )}
        <div className={layoutTheme === 'modern' ? 'm-toolbar flex flex-wrap items-center justify-between gap-3' : 'flex flex-wrap items-center justify-between gap-3'}>
          <div className="inline-flex flex-wrap rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-0.5">
            {REPORT_PROJECT_KIND_OPTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTypeFilter(id)}
                className={cn(
                  'px-3 py-1 rounded text-[12px] font-medium transition-colors',
                  typeFilter === id ? 'bg-teal-600 text-white' : 'text-muted-foreground hover:text-[#0d1a2d]',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {layoutTheme === 'modern' && (
            <button
              type="button"
              onClick={() => { setRefreshing(true); void fetchData(); }}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] text-muted-foreground hover:text-teal-700 hover:bg-teal-50 transition-colors"
            >
              <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
              重新整理
            </button>
          )}
        </div>
        <DayReportFilterBar<PeriodType>
          periods={[
            { id: 'day', label: '按天' },
            { id: 'week', label: '按週' },
            { id: 'month', label: '按月' },
          ]}
          period={periodType}
          onPeriodChange={setPeriodType}
          label={formatPeriodLabel(periodType, anchorDate)}
          onPrev={() => setAnchorDate((d) => shiftAnchor(periodType, d, -1))}
          onNext={() => setAnchorDate((d) => shiftAnchor(periodType, d, 1))}
          onToday={() => setAnchorDate(new Date())}
          search={nameQuery}
          onSearchChange={setNameQuery}
          searchPlaceholder="搜尋項目、PM..."
          searchLabel="搜尋項目"
          searchClassName="w-[200px]"
          staffFilter={staffFilter}
        />
      </div>

      {loading || !staffFilter.ready ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-[13px]">載入項目工時效益…</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm py-16 text-center">
          <p className="text-[14px] text-muted-foreground">此期間沒有已關聯項目的匯報工時</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-[13px]">
              <thead>
                <tr className="border-b border-[rgba(13,26,45,0.08)] bg-muted/30 text-left">
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">類型</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">名稱</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">主要PM</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">主要設計師</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">簽回日期</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">階段 / 狀態</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">人數</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">工時</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">人工成本</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">項目收益</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.projectId} className="border-b border-[rgba(13,26,45,0.06)] last:border-0">
                    <td className="px-3 py-3">
                      <span className={cn('inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap', KIND_BADGE_CLASS[row.kind])}>
                        <KindIcon kind={row.kind} />
                        {row.typeLabel}
                      </span>
                    </td>
                    <td className="px-3 py-3 min-w-[220px]">
                      {row.detailHref ? (
                        <a
                          href={row.detailHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block hover:text-teal-700"
                        >
                          {row.code && <div className="text-[11px] text-muted-foreground">{row.code}</div>}
                          <div className="font-semibold text-[#0d1a2d] hover:text-teal-700 hover:underline">{row.name}</div>
                        </a>
                      ) : (
                        <>
                          {row.code && <div className="text-[11px] text-muted-foreground">{row.code}</div>}
                          <div className="font-semibold text-[#0d1a2d]">{row.name}</div>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{row.pmName}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{row.designerName}</td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">{row.signedDate}</td>
                    <td className="px-3 py-3 whitespace-nowrap">{row.statusLabel}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.people}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatHours(row.hours)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatQuotationListMoney(row.labourCost)}</td>
                    <td className={cn('px-3 py-3 text-right tabular-nums', quotationListGpClass(row.projectReturn))}>
                      {row.projectReturn == null ? '—' : formatQuotationListMoney(row.projectReturn)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-[12px] text-muted-foreground border-t border-[rgba(13,26,45,0.06)]">
            共 {rows.length} 個項目。工時按匯報日期計入。人工成本 = 工時 × {LABOUR_RATE_LABEL}。確認項目與已結案的項目收益 = 實際收入 − 實際支出 − 本表人工成本；其餘客戶項目用預計毛利 − 本表人工成本。收入與支出是項目累計。主要設計師是本期工時最多的設計師。
          </p>
        </div>
      )}
    </div>
  );
}
