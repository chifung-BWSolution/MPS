import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { AppLink } from '@/components/AppLink';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFilterResultBar, PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { useApp } from '@/context/AppContext';
import { localTodayIso, pitchingStatusConfig } from '@/data/pitchingData';
import { progressLevelOption, type DayReportProgressLevel } from '@/lib/dayReportWorkload';
import {
  LINE_LOAD_BAND_LABEL,
  LINE_LOAD_HEAVY_MAX,
  LINE_LOAD_LIGHT_MAX,
  LINE_LOAD_MEDIUM_MAX,
  PERSON_LOAD_BAND_LABEL,
  PERSON_LOAD_HEAVY_MAX,
  PERSON_LOAD_LIGHT_MAX,
  PERSON_LOAD_MEDIUM_MAX,
  PM_WORKLOAD_TYPE_FILTERS,
  PM_WORKLOAD_WINDOW_DAYS,
  SCHEDULE_STATE_LABEL,
  buildPmWorkload,
  workloadWindowStart,
  type PmWorkloadBoard,
  type PmWorkloadEntryInput,
  type PmWorkloadItem,
  type PmWorkloadLineBand,
  type PmWorkloadPersonBand,
  type PmWorkloadProjectInput,
  type PmWorkloadStaffInput,
  type PmWorkloadTypeFilter,
} from '@/lib/pmWorkload';
import { quotationProjectSubModule } from '@/lib/quotationProjectNavigation';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const PAGE_DESCRIPTION = '近 30 日每位同事在日報報過的項目與提案，負載按自己的工時乘工作迫切性計算。';
const CHUNK = 200;
const PAGE_SIZE = 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TYPE_BADGE: Record<string, string> = {
  bwl_event: 'BWL',
  bwt_web: '網頁',
  bwt_system: '系統',
  bwg_gift: 'BWG',
};

const LINE_BAND_CLASS: Record<PmWorkloadLineBand, string> = {
  none: 'bg-slate-100 text-slate-500',
  light: 'bg-emerald-50 text-emerald-700',
  medium: 'bg-amber-50 text-amber-700',
  heavy: 'bg-orange-50 text-orange-700',
  severe: 'bg-rose-50 text-rose-700',
};

const PERSON_BAND_CLASS: Record<PmWorkloadPersonBand, string> = {
  light: 'bg-emerald-50 text-emerald-700',
  medium: 'bg-amber-50 text-amber-700',
  heavy: 'bg-orange-50 text-orange-700',
  severe: 'bg-rose-50 text-rose-700',
};

type QuotationRow = {
  id: string;
  pitching_code: string | null;
  display_name: string | null;
  client_name: string | null;
  signed_date: string | null;
  handover_date: string | null;
  status: string | null;
  project_types: string | null;
};

type HubRow = {
  id: string;
  name: string | null;
  related_type: string | null;
  related_id: string | null;
  meta: { profile_type?: string } | null;
};

type ReportRow = { id: string };
type EntryRow = {
  staff_id: string | null;
  related_id: string | null;
  related_name: string | null;
  hours: number | string | null;
  progress_level: number | null;
  urgency_multiplier: number | string | null;
};

type StaffRow = {
  id: string;
  display_name: string | null;
  position: string | null;
};

type Snapshot = {
  asOfDate: string;
  projects: PmWorkloadProjectInput[];
  staff: PmWorkloadStaffInput[];
  entries: PmWorkloadEntryInput[];
};

function formatIso(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${match[1]}/${match[2]}/${match[3]}`;
}

function formatHours(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function uuidIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter((id) => UUID_RE.test(id)))];
}

function hubKindLabel(hub: HubRow): string {
  const related = (hub.related_type || '').toLowerCase();
  const profile = (hub.meta?.profile_type || '').toLowerCase();
  if (related === 'webandsystem') return profile === 'system' ? '系統' : '網站';
  if (related === 'vchannel') return '影片';
  if (related === 'manual') return '自訂';
  if (related === 'asana_task') return 'Asana';
  return '';
}

function uniqueIds(ids: Array<string | null | undefined>): string[] {
  return [...new Set(ids.map((id) => id?.trim() ?? '').filter(Boolean))];
}

async function selectInChunks<T>(ids: string[], load: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    rows.push(...await load(ids.slice(i, i + CHUNK)));
  }
  return rows;
}

function ProgressNote({ level }: { level: DayReportProgressLevel }) {
  const option = progressLevelOption(level);
  return (
    <div className={cn(
      'mt-0.5 text-[10px]',
      level <= 2 ? 'text-rose-700' : level === 3 ? 'text-amber-700' : 'text-emerald-700',
    )}
    >
      進度 {level} {option?.label ?? ''}
    </div>
  );
}

function LoadBadge({ load, band }: { load: number; band: PmWorkloadLineBand }) {
  return (
    <span className={cn('inline-flex min-w-[2.5rem] justify-center rounded px-1.5 py-0.5 text-[12px] font-semibold tabular-nums', LINE_BAND_CLASS[band])}>
      {band === 'none' ? LINE_LOAD_BAND_LABEL.none : formatHours(load)}
    </span>
  );
}

function ScheduleBar({ item }: { item: PmWorkloadItem }) {
  if (item.scheduleState == null) {
    return (
      <div className="min-w-[132px]">
        <span className="text-[12px] text-muted-foreground">—</span>
        {item.worstProgressLevel != null && <ProgressNote level={item.worstProgressLevel} />}
      </div>
    );
  }
  if (item.schedulePercent == null || item.scheduleState === 'missing_dates') {
    return (
      <div className="min-w-[132px]">
        <span className="text-[12px] text-muted-foreground">{SCHEDULE_STATE_LABEL.missing_dates}</span>
        {item.worstProgressLevel != null && <ProgressNote level={item.worstProgressLevel} />}
      </div>
    );
  }
  const fill = item.scheduleState === 'overdue'
    ? 'bg-rose-500'
    : item.worstProgressLevel != null && item.worstProgressLevel <= 2
      ? 'bg-amber-500'
      : item.scheduleState === 'pending'
        ? 'bg-slate-400'
        : 'bg-teal-500';
  return (
    <div className="min-w-[132px]">
      <div className="flex items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div className={cn('h-full rounded-full', fill)} style={{ width: `${item.schedulePercent}%` }} />
        </div>
        <span className="w-9 text-right text-[11px] tabular-nums text-muted-foreground">{item.schedulePercent}%</span>
      </div>
      {item.scheduleState === 'overdue' && (
        <div className="mt-0.5 text-[10px] text-rose-700">{SCHEDULE_STATE_LABEL.overdue}</div>
      )}
      {item.worstProgressLevel != null && <ProgressNote level={item.worstProgressLevel} />}
    </div>
  );
}

function ItemTitle({ item }: { item: PmWorkloadItem }) {
  const className = 'font-semibold text-[#0d1a2d] hover:text-teal-700 hover:underline';
  if (item.detail === 'quotation') {
    return (
      <AppLink
        module="quotation"
        subModule={quotationProjectSubModule(item.status)}
        query={`id=${encodeURIComponent(item.id)}`}
        className={className}
      >
        {item.name}
      </AppLink>
    );
  }
  if (item.detail === 'hub') {
    return (
      <AppLink
        module="dashboard"
        subModule="project-detail"
        query={`id=${encodeURIComponent(item.id)}`}
        className={className}
      >
        {item.name}
      </AppLink>
    );
  }
  return <div className="font-semibold text-[#0d1a2d]">{item.name}</div>;
}

function ItemName({ item }: { item: PmWorkloadItem }) {
  const badge = TYPE_BADGE[item.projectTypeCode ?? ''] || item.kindLabel;
  const status = item.side === 'pitching' && (item.status === 'initial' || item.status === 'following_up')
    ? pitchingStatusConfig[item.status]
    : null;
  return (
    <div className="min-w-[200px]">
      {(badge || status) && (
        <div className="mb-1 flex flex-wrap items-center gap-1">
          {badge && (
            <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
              {badge}
            </span>
          )}
          {status && (
            <span className={cn('inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium', status.bgColor, status.color)}>
              {status.label}
            </span>
          )}
        </div>
      )}
      <ItemTitle item={item} />
      {item.clientName && <div className="text-[11px] text-muted-foreground">{item.clientName}</div>}
      {item.side === 'pitching' && item.worstProgressLevel != null && (
        <ProgressNote level={item.worstProgressLevel} />
      )}
    </div>
  );
}

function HourCells({ item }: { item: PmWorkloadItem | null }) {
  if (!item) {
    return (
      <>
        <td className="px-3 py-3" />
        <td className="px-3 py-3" />
        <td className="px-3 py-3" />
      </>
    );
  }
  return (
    <>
      <td className="px-3 py-3 text-right tabular-nums">{formatHours(item.pmHours)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{formatHours(item.totalHours)}</td>
      <td className="px-3 py-3 text-right"><LoadBadge load={item.load} band={item.band} /></td>
    </>
  );
}

function CountStat({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <div className="min-w-0">
      <div className={cn('text-[20px] font-semibold tabular-nums leading-none', className)}>{value}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

function RulesStrip({ board }: { board: PmWorkloadBoard | null }) {
  const range = board ? `${formatIso(board.windowStart)} – ${formatIso(board.asOfDate)}` : `近 ${PM_WORKLOAD_WINDOW_DAYS} 日`;
  return (
    <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white px-3 py-2 text-[12px] leading-relaxed text-muted-foreground">
      <p>
        <span className="font-semibold text-[#0d1a2d]">列入條件。</span>
        {' '}列出 {range} 日報裡每位同事報過的項目。左欄是確認項目、已結案、網站、系統、影片、Asana 與自訂。右欄只放客戶項目狀態為初步提案或跟進中。沒有報過的項目不列出。負責人工時是這位同事自己的工時，總工時是同一項目全部同事的工時。
      </p>
      <p>
        <span className="font-semibold text-[#0d1a2d]">負載。</span>
        {' '}負載 = 該同事工時 × 迫切性乘數（未填當 ×1）：不相關與正常排期 ×1、少急 ×2、好急 ×2.5、特急 ×3。
        項目與提案：0 {LINE_LOAD_BAND_LABEL.none}、未滿 {LINE_LOAD_LIGHT_MAX} {LINE_LOAD_BAND_LABEL.light}、{LINE_LOAD_LIGHT_MAX} 至未滿 {LINE_LOAD_MEDIUM_MAX} {LINE_LOAD_BAND_LABEL.medium}、{LINE_LOAD_MEDIUM_MAX} 至未滿 {LINE_LOAD_HEAVY_MAX} {LINE_LOAD_BAND_LABEL.heavy}、{LINE_LOAD_HEAVY_MAX} 以上 {LINE_LOAD_BAND_LABEL.severe}。
        人員合計：未滿 {PERSON_LOAD_LIGHT_MAX} {PERSON_LOAD_BAND_LABEL.light}、{PERSON_LOAD_LIGHT_MAX} 至未滿 {PERSON_LOAD_MEDIUM_MAX} {PERSON_LOAD_BAND_LABEL.medium}、{PERSON_LOAD_MEDIUM_MAX} 至未滿 {PERSON_LOAD_HEAVY_MAX} {PERSON_LOAD_BAND_LABEL.heavy}、{PERSON_LOAD_HEAVY_MAX} 以上 {PERSON_LOAD_BAND_LABEL.severe}。
      </p>
      <p>
        <span className="font-semibold text-[#0d1a2d]">進度。</span>
        {' '}確認項目的進度條是簽約日至交付日的工期比例。已過交付日仍未結案算逾期。旁註是這段期間最差的進度程度（1 有明顯阻滯 … 5 非常順利）。
      </p>
    </div>
  );
}

export function PmWorkloadPage() {
  const { layoutTheme } = useApp();
  const [typeFilter, setTypeFilter] = useState<PmWorkloadTypeFilter>('all');
  const [search, setSearch] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    const asOfDate = localTodayIso();
    try {
      const windowStart = workloadWindowStart(asOfDate);
      const reportRows: ReportRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error: reportError } = await supabase
          .from('day_reports')
          .select('id')
          .gte('report_date', windowStart)
          .lte('report_date', asOfDate)
          .order('id')
          .range(from, from + PAGE_SIZE - 1);
        if (reportError) throw reportError;
        const batch = (data || []) as ReportRow[];
        reportRows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }

      const reportIds = uuidIds(reportRows.map((row) => row.id));
      const entryRows: EntryRow[] = [];
      for (let index = 0; index < reportIds.length; index += CHUNK) {
        const reportChunk = reportIds.slice(index, index + CHUNK);
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error: entryError } = await supabase
            .from('day_report_entries')
            .select('staff_id, related_id, related_name, hours, progress_level, urgency_multiplier')
            .in('day_report_id', reportChunk)
            .not('related_id', 'is', null)
            .order('id')
            .range(from, from + PAGE_SIZE - 1);
          if (entryError) throw entryError;
          const batch = (data || []) as EntryRow[];
          entryRows.push(...batch);
          if (batch.length < PAGE_SIZE) break;
        }
      }

      const relatedIds = uniqueIds(entryRows.map((row) => row.related_id));
      const relatedUuids = uuidIds(relatedIds);
      const [hubsById, hubsBySource] = await Promise.all([
        selectInChunks<HubRow>(relatedUuids, async (chunk) => {
          const { data, error: hubError } = await supabase
            .from('projects')
            .select('id, name, related_type, related_id, meta')
            .in('id', chunk);
          if (hubError) throw hubError;
          return (data || []) as HubRow[];
        }),
        selectInChunks<HubRow>(relatedUuids, async (chunk) => {
          const { data, error: hubError } = await supabase
            .from('projects')
            .select('id, name, related_type, related_id, meta')
            .in('related_id', chunk);
          if (hubError) throw hubError;
          return (data || []) as HubRow[];
        }),
      ]);
      const hubsByKey = new Map<string, HubRow>();
      for (const hub of [...hubsById, ...hubsBySource]) {
        const id = hub.id?.trim();
        if (id) hubsByKey.set(id, hub);
      }
      const hubs = [...hubsByKey.values()];
      const hubsBySourceId = new Map<string, HubRow[]>();
      for (const hub of hubs) {
        const sourceId = hub.related_id?.trim();
        if (!sourceId) continue;
        const list = hubsBySourceId.get(sourceId) ?? [];
        list.push(hub);
        hubsBySourceId.set(sourceId, list);
      }

      const quotationIds = uuidIds([
        ...relatedUuids,
        ...hubs
          .filter((hub) => hub.related_type === 'quotation_client')
          .map((hub) => hub.related_id || ''),
      ]);
      const quotations = await selectInChunks<QuotationRow>(quotationIds, async (chunk) => {
        const { data, error: quotationError } = await supabase
          .from('quotation_client_project')
          .select('id, pitching_code, display_name, client_name, signed_date, handover_date, status, project_types')
          .in('id', chunk);
        if (quotationError) throw quotationError;
        return (data || []) as QuotationRow[];
      });
      const quotationById = new Map(quotations.map((row) => [row.id, row]));

      const typeCodeById = new Map<string, string>();
      try {
        const { data: typeData, error: typeError } = await supabase
          .from('quotation_project_types')
          .select('id, code');
        if (typeError) throw typeError;
        for (const row of (typeData || []) as { id: string; code: string | null }[]) {
          const code = row.code?.trim().toLowerCase();
          if (row.id && code) typeCodeById.set(row.id, code);
        }
      } catch (typeLookupError) {
        console.error('[PmWorkload] Project type lookup failed:', typeLookupError);
      }

      const usedHubIds = new Set<string>();
      const projects: PmWorkloadProjectInput[] = [];
      for (const quotation of quotations) {
        const id = quotation.id?.trim();
        if (!id) continue;
        const linkedHubs = hubsBySourceId.get(id) ?? [];
        linkedHubs.forEach((hub) => usedHubIds.add(hub.id));
        const status = quotation.status?.trim() ?? '';
        const rawType = quotation.project_types?.trim() ?? '';
        const projectTypeCode = (rawType && typeCodeById.get(rawType)) || rawType || null;
        projects.push({
          id,
          aliasIds: uniqueIds([id, ...linkedHubs.map((hub) => hub.id)]),
          status,
          trackSchedule: status === 'confirmed',
          detail: 'quotation',
          name: (quotation.display_name || linkedHubs[0]?.name || '').trim(),
          clientName: (quotation.client_name || '').trim(),
          pitchingCode: (quotation.pitching_code || '').trim(),
          projectTypeCode,
          kindLabel: projectTypeCode ? '' : '客戶',
          signedDate: quotation.signed_date,
          handoverDate: quotation.handover_date,
        });
      }
      for (const hub of hubs) {
        if (usedHubIds.has(hub.id)) continue;
        const sourceId = hub.related_id?.trim() ?? '';
        if (sourceId && quotationById.has(sourceId)) continue;
        projects.push({
          id: hub.id,
          aliasIds: uniqueIds([hub.id, sourceId]),
          status: '',
          trackSchedule: false,
          detail: 'hub',
          name: (hub.name || '').trim(),
          clientName: '',
          pitchingCode: '',
          projectTypeCode: null,
          kindLabel: hubKindLabel(hub),
          signedDate: null,
          handoverDate: null,
        });
      }

      const staffIds = uuidIds(entryRows.map((row) => row.staff_id || ''));
      const staffRows = await selectInChunks<StaffRow>(staffIds, async (chunk) => {
        const { data, error: staffError } = await supabase
          .from('staffs')
          .select('id, display_name, position')
          .in('id', chunk);
        if (staffError) throw staffError;
        return (data || []) as StaffRow[];
      });
      const staff: PmWorkloadStaffInput[] = staffRows.flatMap((row) => {
        const id = row.id?.trim();
        if (!id) return [];
        return [{
          id,
          name: (row.display_name || '').trim(),
          position: (row.position || '').trim(),
        }];
      });
      const entries: PmWorkloadEntryInput[] = entryRows.flatMap((row) => {
        const relatedId = row.related_id?.trim() ?? '';
        if (!relatedId) return [];
        return [{
          relatedId,
          relatedName: (row.related_name || '').trim(),
          staffId: row.staff_id?.trim() ?? '',
          hours: row.hours,
          urgencyMultiplier: row.urgency_multiplier,
          progressLevel: row.progress_level,
        }];
      });

      setSnapshot({ asOfDate, projects, staff, entries });
      setError(null);
    } catch (err) {
      console.error('[PmWorkload] Failed to fetch data:', err);
      setError('負載資料載入失敗，請再試一次。');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const board = useMemo(() => {
    if (!snapshot) return null;
    return buildPmWorkload({
      projects: snapshot.projects,
      staff: snapshot.staff,
      entries: snapshot.entries,
      asOfDate: snapshot.asOfDate,
      typeFilter,
      search,
    });
  }, [search, snapshot, typeFilter]);

  const unfilteredPeopleCount = useMemo(() => {
    if (!snapshot) return 0;
    return buildPmWorkload({
      projects: snapshot.projects,
      staff: snapshot.staff,
      entries: snapshot.entries,
      asOfDate: snapshot.asOfDate,
      typeFilter: 'all',
      search: '',
    }).people.length;
  }, [snapshot]);

  const stickyClass = layoutTheme === 'modern'
    ? 'mb-5 space-y-3'
    : 'sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]';

  return (
    <div>
      <div className={stickyClass}>
        <PageHeader
          kicker="工作匯報"
          title="項目經理負載"
          description={PAGE_DESCRIPTION}
          actions={layoutTheme === 'modern' ? undefined : (
            <button
              type="button"
              onClick={() => { setRefreshing(true); void fetchData(); }}
              disabled={refreshing}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-teal-50 hover:text-teal-700"
            >
              <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
              重新整理
            </button>
          )}
        />
        <RulesStrip board={board} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PagePillGroup aria-label="項目類型">
            {PM_WORKLOAD_TYPE_FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTypeFilter(id)}
                className={pagePillClass(typeFilter === id)}
              >
                {label}
              </button>
            ))}
          </PagePillGroup>
          <div className="page-filter-controls flex items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜尋同事、客戶或項目"
              aria-label="搜尋同事、客戶或項目"
              className="h-8 w-[240px] rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 text-[12px] outline-none focus:border-teal-600"
            />
            {layoutTheme === 'modern' && (
              <button
                type="button"
                onClick={() => { setRefreshing(true); void fetchData(); }}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-teal-50 hover:text-teal-700"
              >
                <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
                重新整理
              </button>
            )}
          </div>
        </div>
        <PageFilterResultBar
          filteredCount={board?.people.length ?? 0}
          totalCount={unfilteredPeopleCount}
          onReset={() => {
            setSearch('');
            setTypeFilter('all');
          }}
        />
      </div>

      {loading && !snapshot ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-[13px]">載入項目經理負載…</span>
        </div>
      ) : (
        <div className="space-y-3">
          {error && (
            <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700">{error}</p>
          )}
          {board && (
            <>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-sm">
                  <h2 className="text-[13px] font-semibold text-[#0d1a2d]">項目</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">左欄客戶項目的工期</p>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    <CountStat label={SCHEDULE_STATE_LABEL.overdue} value={board.projectScheduleCounts.overdue} className="text-rose-700" />
                    <CountStat label={SCHEDULE_STATE_LABEL.in_progress} value={board.projectScheduleCounts.in_progress} className="text-teal-700" />
                    <CountStat label={SCHEDULE_STATE_LABEL.pending} value={board.projectScheduleCounts.pending} className="text-amber-700" />
                    <CountStat label={SCHEDULE_STATE_LABEL.missing_dates} value={board.projectScheduleCounts.missing_dates} className="text-slate-500" />
                  </div>
                </section>
                <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-sm">
                  <h2 className="text-[13px] font-semibold text-[#0d1a2d]">提案</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">按提案負載色階</p>
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    <CountStat label={LINE_LOAD_BAND_LABEL.severe} value={board.pitchingBandCounts.severe} className="text-rose-700" />
                    <CountStat label={LINE_LOAD_BAND_LABEL.heavy} value={board.pitchingBandCounts.heavy} className="text-orange-700" />
                    <CountStat label={LINE_LOAD_BAND_LABEL.medium} value={board.pitchingBandCounts.medium} className="text-amber-700" />
                    <CountStat label={LINE_LOAD_BAND_LABEL.light} value={board.pitchingBandCounts.light} className="text-emerald-700" />
                    <CountStat label={LINE_LOAD_BAND_LABEL.none} value={board.pitchingBandCounts.none} className="text-slate-500" />
                  </div>
                </section>
                <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-4 shadow-sm">
                  <h2 className="text-[13px] font-semibold text-[#0d1a2d]">總負載</h2>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">按同事合計</p>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    <CountStat label={PERSON_LOAD_BAND_LABEL.severe} value={board.personBandCounts.severe} className="text-rose-700" />
                    <CountStat label={PERSON_LOAD_BAND_LABEL.heavy} value={board.personBandCounts.heavy} className="text-orange-700" />
                    <CountStat label={PERSON_LOAD_BAND_LABEL.medium} value={board.personBandCounts.medium} className="text-amber-700" />
                    <CountStat label={PERSON_LOAD_BAND_LABEL.light} value={board.personBandCounts.light} className="text-emerald-700" />
                  </div>
                </section>
              </div>

              {board.people.length === 0 ? (
                <div className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white py-16 text-center shadow-sm">
                  <p className="text-[14px] text-muted-foreground">沒有符合條件的同事</p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1180px] border-collapse text-[13px]">
                      <thead>
                        <tr className="border-b border-[rgba(13,26,45,0.08)] text-left">
                          <th rowSpan={2} className="sticky left-0 z-20 bg-[#f4f7fb] px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">同事</th>
                          <th colSpan={5} className="bg-teal-50/70 px-3 py-2 text-[12px] font-semibold text-teal-800">項目</th>
                          <th colSpan={4} className="bg-amber-50/80 px-3 py-2 text-[12px] font-semibold text-amber-800">提案</th>
                          <th rowSpan={2} className="bg-[#f4f7fb] px-3 py-2.5 text-center text-[12px] font-semibold text-muted-foreground">總負載</th>
                        </tr>
                        <tr className="border-b border-[rgba(13,26,45,0.08)] text-left text-[12px] font-semibold text-muted-foreground">
                          <th className="bg-teal-50/40 px-3 py-2">項目</th>
                          <th className="bg-teal-50/40 px-3 py-2">進度</th>
                          <th className="bg-teal-50/40 px-3 py-2 text-right">負責人工時</th>
                          <th className="bg-teal-50/40 px-3 py-2 text-right">總工時</th>
                          <th className="bg-teal-50/40 px-3 py-2 text-right">負載</th>
                          <th className="bg-amber-50/50 px-3 py-2">提案</th>
                          <th className="bg-amber-50/50 px-3 py-2 text-right">負責人工時</th>
                          <th className="bg-amber-50/50 px-3 py-2 text-right">總工時</th>
                          <th className="bg-amber-50/50 px-3 py-2 text-right">負載</th>
                        </tr>
                      </thead>
                      <tbody>
                        {board.people.map((person, personIndex) => {
                          const span = Math.max(person.projects.length, person.pitching.length, 1);
                          const groupClass = personIndex % 2 === 0 ? 'bg-white' : 'bg-[#f7f9fc]';
                          return Array.from({ length: span }, (_, rowIndex) => {
                            const project = person.projects[rowIndex] ?? null;
                            const pitching = person.pitching[rowIndex] ?? null;
                            const last = rowIndex === span - 1;
                            return (
                              <tr
                                key={`${person.staffId}-${rowIndex}`}
                                className={cn(groupClass, last && 'border-b border-[rgba(13,26,45,0.08)]')}
                              >
                                {rowIndex === 0 && (
                                  <td rowSpan={span} className={cn('sticky left-0 z-10 w-[148px] min-w-[148px] align-top border-r border-[rgba(13,26,45,0.06)] px-3 py-3', groupClass)}>
                                    <div className="font-semibold text-[#0d1a2d]">{person.name}</div>
                                    <div className="text-[11px] text-muted-foreground">{person.position || '—'}</div>
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      {person.projects.length} 項目 · {person.pitching.length} 提案
                                    </div>
                                  </td>
                                )}
                                <td className="px-3 py-3 align-top">{project && <ItemName item={project} />}</td>
                                <td className="px-3 py-3 align-top">{project && <ScheduleBar item={project} />}</td>
                                <HourCells item={project} />
                                <td className="border-l border-[rgba(13,26,45,0.04)] px-3 py-3 align-top">{pitching && <ItemName item={pitching} />}</td>
                                <HourCells item={pitching} />
                                {rowIndex === 0 && (
                                  <td rowSpan={span} className="align-top border-l border-[rgba(13,26,45,0.06)] px-3 py-3 text-center">
                                    <div className={cn('inline-flex min-w-[4.5rem] flex-col items-center rounded px-2 py-1', PERSON_BAND_CLASS[person.band])}>
                                      <span className="text-[14px] font-semibold tabular-nums">{formatHours(person.totalLoad)}</span>
                                      <span className="text-[10px]">{PERSON_LOAD_BAND_LABEL[person.band]}</span>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            );
                          });
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-[rgba(13,26,45,0.06)] px-4 py-3 text-[12px] text-muted-foreground">
                    共 {board.people.length} 位同事。工時窗口 {formatIso(board.windowStart)} – {formatIso(board.asOfDate)}。只列出這段期間有日報工時的項目。
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
