import { useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import {
  AlertTriangle, Briefcase, Globe, ListTodo, Loader2,
  Monitor, Pencil, RefreshCw, Video,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { supabase } from '@/lib/supabase';
import { fetchStaffNameMap } from '@/components/day-report/staffNameLookup';
import { fetchDepartmentMap } from '@/components/day-report/departmentLookup';
import { useStaffDirectoryFilter } from '@/components/day-report/StaffDirectoryFilterSelects';
import { DayReportFilterBar } from '@/components/day-report/DayReportFilterBar';
import {
  REPORT_PROJECT_KIND_LABELS,
  REPORT_PROJECT_KIND_OPTIONS,
  reportProjectKind,
  type ReportProjectKind,
  type ReportProjectKindFilter,
} from '@/lib/reportProjectKind';

const UNASSIGNED_LABEL = '未分組';

// ============================
// Types
// ============================
type Mode = 'team' | 'personal';
type PeriodType = 'day' | 'week' | 'month';
type ProfileTypeFilter = ReportProjectKindFilter;

interface ProjectProfileLite {
  id: string;
  name: string;
  profile_type: string;
  domain_url: string | null;
  related_type: string;
}

interface EntryRow {
  id: string;
  day_report_id: string;
  staff_id: string;
  related_id: string | null;
  related_name: string | null;
  hours: number;
}

interface StaffHourRow {
  staffId: string;
  name: string;
  hours: number;
  percentage: number;
}

interface ProjectHourRow {
  projectId: string;
  name: string;
  kind: ReportProjectKind;
  hours: number;
  percentage: number;
}

interface ProjectStat {
  projectId: string;
  name: string;
  kind: ReportProjectKind;
  domainUrl: string | null;
  totalHours: number;
  staffRows: StaffHourRow[];
  entryCount: number;
}

interface PersonalStat {
  staffId: string;
  name: string;
  department: string;
  totalHours: number;
  projectRows: ProjectHourRow[];
  entryCount: number;
}

// ============================
// Date helpers
// ============================
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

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

function getDayRange(anchor: Date): { start: string; end: string } {
  const s = toDateStr(anchor);
  return { start: s, end: s };
}

function getWeekRange(anchor: Date): { start: string; end: string } {
  const start = startOfWeekMonday(anchor);
  return { start: toDateStr(start), end: toDateStr(addDays(start, 6)) };
}

function getMonthRange(anchor: Date): { start: string; end: string } {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { start: toDateStr(start), end: toDateStr(end) };
}

function getDateRange(periodType: PeriodType, anchor: Date): { start: string; end: string } {
  if (periodType === 'day') return getDayRange(anchor);
  if (periodType === 'week') return getWeekRange(anchor);
  return getMonthRange(anchor);
}

function formatPeriodLabel(periodType: PeriodType, anchor: Date): string {
  if (periodType === 'day') {
    const d = anchor;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}（${WEEKDAY_LABELS[d.getDay()]}）`;
  }
  if (periodType === 'week') {
    const { start, end } = getWeekRange(anchor);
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

function roundHours(n: number): number {
  return Math.round(n * 10) / 10;
}

const KIND_BADGE_CLASS: Record<ReportProjectKind, string> = {
  system: 'bg-indigo-50 text-indigo-700',
  website: 'bg-sky-50 text-sky-700',
  quotation_client: 'bg-amber-50 text-amber-700',
  vchannel: 'bg-purple-50 text-purple-700',
  asana_task: 'bg-orange-50 text-orange-700',
  manual: 'bg-slate-100 text-slate-600',
  orphan: 'bg-rose-50 text-rose-700',
};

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

function ProfileTypeBadge({ kind }: { kind: ReportProjectKind }) {
  return (
    <span className={cn(
      'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0',
      KIND_BADGE_CLASS[kind],
    )}>
      <KindIcon kind={kind} />
      {REPORT_PROJECT_KIND_LABELS[kind]}
    </span>
  );
}

function HoursBarRow({
  label,
  hours,
  percentage,
  badge,
}: {
  label: string;
  hours: number;
  percentage: number;
  badge?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      {badge}
      <span className="text-[13px] font-medium min-w-0 flex-1 truncate" title={label}>
        {label}
      </span>
      <div className="w-[72px] sm:w-[96px] h-2 bg-muted rounded-full overflow-hidden shrink-0">
        <div
          className="h-full bg-teal-500 rounded-full transition-all"
          style={{ width: `${Math.min(percentage, 100)}%` }}
        />
      </div>
      <span className="text-[12px] font-semibold w-[44px] text-right tabular-nums shrink-0">
        {hours}h
      </span>
      <span className="text-[11px] text-muted-foreground w-[36px] text-right tabular-nums shrink-0">
        {percentage.toFixed(0)}%
      </span>
    </div>
  );
}

// ============================
// Component
// ============================
export function ProjectAnalysis({ mode = 'team' }: { mode?: Mode }) {
  const { layoutTheme } = useApp();
  const [periodType, setPeriodType] = useState<PeriodType>('week');
  const [typeFilter, setTypeFilter] = useState<ProfileTypeFilter>('all');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [nameQuery, setNameQuery] = useState('');
  const [profiles, setProfiles] = useState<ProjectProfileLite[]>([]);
  const [asanaTaskGids, setAsanaTaskGids] = useState<Set<string>>(() => new Set());
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [staffNameById, setStaffNameById] = useState<Record<string, string>>({});
  const [departmentByStaffId, setDepartmentByStaffId] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const staffFilter = useStaffDirectoryFilter();

  const dateRange = useMemo(
    () => getDateRange(periodType, anchorDate),
    [periodType, anchorDate],
  );

  const fetchData = useCallback(async () => {
    try {
      const [{ data: projectData }, { data: reportData }, { data: asanaData }] = await Promise.all([
        supabase
          .from('projects')
          .select('id, name, related_type, meta')
          .order('name', { ascending: true }),
        supabase
          .from('day_reports')
          .select('id')
          .gte('report_date', dateRange.start)
          .lte('report_date', dateRange.end),
        supabase
          .from('asana_synced_tasks')
          .select('asana_task_gid'),
      ]);

      const mappedProfiles: ProjectProfileLite[] = ((projectData || []) as any[]).map((p) => {
        const meta = (p.meta && typeof p.meta === 'object') ? p.meta : {};
        return {
          id: p.id,
          name: p.name,
          profile_type: typeof meta.profile_type === 'string' ? meta.profile_type : '',
          domain_url: meta.domain_url ? String(meta.domain_url) : null,
          related_type: p.related_type,
        };
      });
      setProfiles(mappedProfiles);
      setAsanaTaskGids(new Set(
        ((asanaData || []) as { asana_task_gid?: string | null }[])
          .map((row) => (row.asana_task_gid || '').trim())
          .filter((gid) => /^\d{6,}$/.test(gid)),
      ));

      let entryData: EntryRow[] = [];
      if (reportData && reportData.length > 0) {
        const reportIds = reportData.map((r) => r.id);
        const chunkSize = 200;
        for (let i = 0; i < reportIds.length; i += chunkSize) {
          const chunk = reportIds.slice(i, i + chunkSize);
          const { data } = await supabase
            .from('day_report_entries')
            .select('id, day_report_id, staff_id, related_id, related_name, hours')
            .in('day_report_id', chunk)
            .not('related_id', 'is', null);
          if (data) entryData = entryData.concat(data as EntryRow[]);
        }
      }

      const staffIds = [...new Set(entryData.map((e) => e.staff_id).filter(Boolean))];
      const [nameMap, deptMap] = await Promise.all([
        fetchStaffNameMap(staffIds),
        fetchDepartmentMap(staffIds),
      ]);

      setEntries(entryData);
      setStaffNameById(nameMap);
      setDepartmentByStaffId(deptMap);
    } catch (err) {
      console.error('[ProjectAnalysis] Failed to fetch data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [dateRange.start, dateRange.end]);

  useEffect(() => {
    setLoading(true);
    fetchData();
  }, [fetchData]);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const profileById = useMemo(() => {
    const map = new Map<string, ProjectProfileLite>();
    profiles.forEach((p) => map.set(p.id, p));
    return map;
  }, [profiles]);

  const kindSourceFor = useCallback((projectId: string) => {
    const profile = profileById.get(projectId);
    if (profile) {
      return { relatedType: profile.related_type, profileType: profile.profile_type };
    }
    if (asanaTaskGids.has(projectId)) return { relatedType: 'asana_task' };
    return null;
  }, [asanaTaskGids, profileById]);

  const resolveProjectMeta = useCallback((projectId: string, relatedName: string | null | undefined) => {
    const profile = profileById.get(projectId);
    const kind = reportProjectKind(kindSourceFor(projectId));
    return {
      name: profile?.name || relatedName || projectId,
      kind,
      domainUrl: profile?.domain_url ?? null,
    };
  }, [kindSourceFor, profileById]);

  const filteredEntries = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (!staffFilter.includes(e.staff_id)) return false;
      if (q) {
        const name = (staffNameById[e.staff_id] || '').toLowerCase();
        const dept = (departmentByStaffId[e.staff_id] || '').toLowerCase();
        if (!name.includes(q) && !dept.includes(q)) return false;
      }
      const projectId = e.related_id;
      if (!projectId) return false;
      const hours = Number(e.hours) || 0;
      if (hours <= 0) return false;
      if (typeFilter === 'all') return true;
      const kind = reportProjectKind(kindSourceFor(projectId));
      return kind === typeFilter;
    });
  }, [departmentByStaffId, entries, kindSourceFor, nameQuery, staffFilter.includes, staffNameById, typeFilter]);

  const projectStats = useMemo((): ProjectStat[] => {
    const projectStaff = new Map<string, Map<string, number>>();
    const projectEntryCount = new Map<string, number>();
    const orphanNames = new Map<string, string>();

    filteredEntries.forEach((e) => {
      const projectId = e.related_id!;
      const hours = Number(e.hours) || 0;
      if (!projectStaff.has(projectId)) projectStaff.set(projectId, new Map());
      const staffMap = projectStaff.get(projectId)!;
      staffMap.set(e.staff_id, (staffMap.get(e.staff_id) || 0) + hours);
      projectEntryCount.set(projectId, (projectEntryCount.get(projectId) || 0) + 1);
      if (!profileById.has(projectId) && e.related_name) {
        orphanNames.set(projectId, e.related_name);
      }
    });

    const stats: ProjectStat[] = [];
    projectStaff.forEach((staffMap, projectId) => {
      const totalHours = roundHours(
        Array.from(staffMap.values()).reduce((s, h) => s + h, 0),
      );
      if (totalHours <= 0) return;

      const meta = resolveProjectMeta(projectId, orphanNames.get(projectId));
      const staffRows: StaffHourRow[] = Array.from(staffMap.entries())
        .map(([staffId, hours]) => {
          const rounded = roundHours(hours);
          return {
            staffId,
            name: staffNameById[staffId] || staffId,
            hours: rounded,
            percentage: totalHours > 0 ? (rounded / totalHours) * 100 : 0,
          };
        })
        .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'zh-Hant'));

      stats.push({
        projectId,
        name: meta.name,
        kind: meta.kind,
        domainUrl: meta.domainUrl,
        totalHours,
        staffRows,
        entryCount: projectEntryCount.get(projectId) || 0,
      });
    });

    return stats.sort((a, b) => b.totalHours - a.totalHours || a.name.localeCompare(b.name, 'zh-Hant'));
  }, [filteredEntries, profileById, resolveProjectMeta, staffNameById]);

  const personalStats = useMemo((): PersonalStat[] => {
    const staffProjects = new Map<string, Map<string, number>>();
    const staffEntryCount = new Map<string, number>();
    const orphanNames = new Map<string, string>();

    filteredEntries.forEach((e) => {
      const projectId = e.related_id!;
      const hours = Number(e.hours) || 0;
      if (!staffProjects.has(e.staff_id)) staffProjects.set(e.staff_id, new Map());
      const projectMap = staffProjects.get(e.staff_id)!;
      projectMap.set(projectId, (projectMap.get(projectId) || 0) + hours);
      staffEntryCount.set(e.staff_id, (staffEntryCount.get(e.staff_id) || 0) + 1);
      if (!profileById.has(projectId) && e.related_name) {
        orphanNames.set(projectId, e.related_name);
      }
    });

    const stats: PersonalStat[] = [];
    staffProjects.forEach((projectMap, staffId) => {
      const totalHours = roundHours(
        Array.from(projectMap.values()).reduce((s, h) => s + h, 0),
      );
      if (totalHours <= 0) return;

      const projectRows: ProjectHourRow[] = Array.from(projectMap.entries())
        .map(([projectId, hours]) => {
          const rounded = roundHours(hours);
          const meta = resolveProjectMeta(projectId, orphanNames.get(projectId));
          return {
            projectId,
            name: meta.name,
            kind: meta.kind,
            hours: rounded,
            percentage: totalHours > 0 ? (rounded / totalHours) * 100 : 0,
          };
        })
        .sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'zh-Hant'));

      stats.push({
        staffId,
        name: staffNameById[staffId] || staffId,
        department: departmentByStaffId[staffId] || UNASSIGNED_LABEL,
        totalHours,
        projectRows,
        entryCount: staffEntryCount.get(staffId) || 0,
      });
    });

    return stats.sort((a, b) => b.totalHours - a.totalHours || a.name.localeCompare(b.name, 'zh-Hant'));
  }, [filteredEntries, profileById, resolveProjectMeta, staffNameById, departmentByStaffId]);

  const personalGroups = useMemo(() => {
    const groups = new Map<string, PersonalStat[]>();
    personalStats.forEach((person) => {
      const dept = person.department || UNASSIGNED_LABEL;
      if (!groups.has(dept)) groups.set(dept, []);
      groups.get(dept)!.push(person);
    });

    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === UNASSIGNED_LABEL) return 1;
      if (b === UNASSIGNED_LABEL) return -1;
      return a.localeCompare(b, 'zh-Hant');
    });
  }, [personalStats]);

  const summary = useMemo(() => {
    if (mode === 'team') {
      const totalHours = roundHours(projectStats.reduce((s, p) => s + p.totalHours, 0));
      const staffSet = new Set(projectStats.flatMap((p) => p.staffRows.map((r) => r.staffId)));
      return {
        primaryLabel: '有工時項目',
        primaryValue: projectStats.length,
        totalHours,
        tertiaryLabel: '投入人員',
        tertiaryValue: staffSet.size,
      };
    }
    const totalHours = roundHours(personalStats.reduce((s, p) => s + p.totalHours, 0));
    const projectSet = new Set(personalStats.flatMap((p) => p.projectRows.map((r) => r.projectId)));
    return {
      primaryLabel: '投入人員',
      primaryValue: personalStats.length,
      totalHours,
      tertiaryLabel: '參與項目',
      tertiaryValue: projectSet.size,
    };
  }, [mode, projectStats, personalStats]);

  const empty = mode === 'team' ? projectStats.length === 0 : personalStats.length === 0;
  const showLoading = loading || !staffFilter.ready;

  return (
    <div>
      <div className={layoutTheme === 'modern' ? 'mb-5 space-y-3' : 'sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]'}>
        {layoutTheme === 'modern' ? (
          <PageHero
            kicker="工作匯報"
            title={mode === 'team' ? '項目分析' : '工作報表'}
            description={
              mode === 'team'
                ? '按項目統計人員投入工時與占比 — 可按在職狀態、BU、團隊、職位，以及項目類型篩選，支援按天／週／月。'
                : '按個人統計參與項目的工時與占比 — 依部門分組，可按在職狀態、BU、團隊、職位，以及項目類型篩選。'
            }
          />
        ) : (
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight">
                {mode === 'team' ? '項目分析' : '工作報表'}
              </h1>
              <p className="text-[13px] text-muted-foreground mt-0.5">
                {mode === 'team'
                  ? '按項目統計人員投入工時與占比 — 可按在職狀態、BU、團隊、職位，以及項目類型篩選，支援按天／週／月。'
                  : '按個人統計參與項目的工時與占比 — 依部門分組，可按在職狀態、BU、團隊、職位，以及項目類型篩選。'}
              </p>
            </div>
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
                  typeFilter === id
                    ? 'bg-teal-600 text-white'
                    : 'text-muted-foreground hover:text-[#0d1a2d]',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] text-muted-foreground hover:text-teal-700 hover:bg-teal-50 transition-colors"
          >
            <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
            重新整理
          </button>
        </div>

        <DayReportFilterBar<PeriodType>
          periods={[
            { id: 'day', label: '按天' },
            { id: 'week', label: '按週' },
            { id: 'month', label: '按月' },
          ]}
          period={periodType}
          onPeriodChange={(next) => setPeriodType(next)}
          label={formatPeriodLabel(periodType, anchorDate)}
          onPrev={() => setAnchorDate((d) => shiftAnchor(periodType, d, -1))}
          onNext={() => setAnchorDate((d) => shiftAnchor(periodType, d, 1))}
          onToday={() => setAnchorDate(new Date())}
          search={nameQuery}
          onSearchChange={setNameQuery}
          staffFilter={staffFilter}
        />
      </div>

      {showLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-[13px]">載入項目工時…</span>
        </div>
      ) : (
      <>
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm px-4 py-3">
          <p className="text-[11px] text-muted-foreground">{summary.primaryLabel}</p>
          <p className="text-[20px] font-bold tabular-nums mt-0.5">{summary.primaryValue}</p>
        </div>
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm px-4 py-3">
          <p className="text-[11px] text-muted-foreground">總工時</p>
          <p className="text-[20px] font-bold text-teal-700 tabular-nums mt-0.5">{summary.totalHours}h</p>
        </div>
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm px-4 py-3">
          <p className="text-[11px] text-muted-foreground">{summary.tertiaryLabel}</p>
          <p className="text-[20px] font-bold tabular-nums mt-0.5">{summary.tertiaryValue}</p>
        </div>
      </div>

      {empty ? (
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm py-16 text-center">
          <p className="text-[14px] text-muted-foreground">此期間暫無符合篩選的工時記錄</p>
          <p className="text-[12px] text-muted-foreground mt-1">請確認匯報項目已選擇關聯對象</p>
        </div>
      ) : mode === 'team' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {projectStats.map((project) => (
            <div
              key={project.projectId}
              className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm overflow-hidden flex flex-col"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 border-b border-[rgba(13,26,45,0.06)] bg-muted/20">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ProfileTypeBadge kind={project.kind} />
                    <h3 className="text-[15px] font-bold truncate">{project.name}</h3>
                  </div>
                  {project.domainUrl && (
                    <p className="text-[11px] text-muted-foreground truncate">{project.domainUrl}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {project.staffRows.length} 人 · {project.entryCount} 筆工作
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[20px] font-bold text-teal-700 tabular-nums">{project.totalHours}h</p>
                  <p className="text-[10px] text-muted-foreground">項目總工時</p>
                </div>
              </div>

              <div className="px-4 py-3 space-y-2.5 flex-1">
                {project.staffRows.map((row) => (
                  <HoursBarRow
                    key={row.staffId}
                    label={row.name}
                    hours={row.hours}
                    percentage={row.percentage}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {personalGroups.map(([dept, members]) => {
            const deptHours = roundHours(members.reduce((s, p) => s + p.totalHours, 0));
            return (
              <section key={dept} className="space-y-3">
                <div className="flex items-center gap-2">
                  <h4 className="text-[14px] font-bold text-[#0d1a2d]">{dept}</h4>
                  <span className="text-[11px] text-muted-foreground">
                    {members.length} 人 · {deptHours}h
                  </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {members.map((person) => (
                    <div
                      key={person.staffId}
                      className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm overflow-hidden flex flex-col"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 border-b border-[rgba(13,26,45,0.06)] bg-muted/20">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <div className="w-7 h-7 rounded-full bg-teal-100 flex items-center justify-center shrink-0">
                              <span className="text-[11px] font-bold text-teal-700">
                                {person.name.charAt(0)}
                              </span>
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-[15px] font-bold truncate">{person.name}</h3>
                              <p className="text-[11px] text-muted-foreground truncate">{person.department}</p>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {person.projectRows.length} 個項目 · {person.entryCount} 筆工作
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[20px] font-bold text-teal-700 tabular-nums">{person.totalHours}h</p>
                          <p className="text-[10px] text-muted-foreground">個人總工時</p>
                        </div>
                      </div>

                      <div className="px-4 py-3 space-y-2.5 flex-1">
                        {person.projectRows.map((row) => (
                          <HoursBarRow
                            key={row.projectId}
                            label={row.name}
                            hours={row.hours}
                            percentage={row.percentage}
                            badge={<ProfileTypeBadge kind={row.kind} />}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      </>
      )}
    </div>
  );
}
