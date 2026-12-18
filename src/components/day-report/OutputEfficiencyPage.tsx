import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import { supabase } from '@/lib/supabase';
import { isAbortError } from '@/lib/queryCache';
import { DayReportFilterBar } from '@/components/day-report/DayReportFilterBar';
import { useStaffDirectoryFilter } from '@/components/day-report/StaffDirectoryFilterSelects';
import { STAFF_FILTER_ALL } from '@/components/day-report/staffDirectoryFilter';
import { useCategoryLookup } from '@/hooks/useCategoryLookup';
import { resolveCategoryLabel } from '@/lib/workCategoryLabel';
import { parseDayReportOutput } from '@/lib/dayReportOutput';
import { formatUpToFractionDigits } from '@/lib/formatMoney';

const FINAL_STATUS = '最終稿';
const DRAFT_STATUS = '未完成初稿';
const UNASSIGNED_LABEL = '未分組';
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

type PeriodType = 'day' | 'week' | 'month';

type EntryRow = {
  id: string;
  day_report_id: string;
  staff_id: string;
  hours: number | null;
  category: string | null;
  output: unknown;
  is_ai_assisted: boolean | null;
  ai_tools: unknown;
  ai_tools_v2: unknown;
};

type StaffRow = {
  id: string;
  display_name: string | null;
  position: string | null;
  team_name: string | null;
};

type PersonRow = {
  staffId: string;
  name: string;
  position: string;
  team: string;
  taskCount: number;
  hours: number;
  quantity: number;
  hoursPerOutput: number;
  revisionCount: number;
  aiTools: string[];
  mainCategory: string;
};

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

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatHours(n: number): string {
  const rounded = round1(n);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function collectAiLabels(aiTools: unknown, aiToolsV2: unknown, isAi: boolean, into: Set<string>) {
  const row = aiToolsV2 && typeof aiToolsV2 === 'object' ? aiToolsV2 as Record<string, unknown> : null;
  let named = false;
  if (Array.isArray(aiTools)) {
    for (const item of aiTools) {
      const name = typeof item === 'string' ? item.trim() : '';
      if (!name) continue;
      into.add(name);
      named = true;
    }
  }
  if (row) {
    for (const key of ['copywriting', 'image', 'video'] as const) {
      const items = Array.isArray(row[key]) ? row[key] as unknown[] : [];
      for (const item of items) {
        const name = typeof item === 'string' ? item.trim() : '';
        if (!name || name === '其他') continue;
        into.add(name);
        named = true;
      }
      const otherKey = `${key}Other`;
      const other = typeof row[otherKey] === 'string' ? row[otherKey].trim() : '';
      if (other) {
        into.add(other);
        named = true;
      }
    }
  }
  if (!named && isAi) into.add('AI');
}

const PAGE_DESCRIPTION = '按員工統計成果狀態為「最終稿」且成果數量大於 0 的匯報。時間/成果 = 完成總工時 ÷ 成果數量。修改次 = 成果狀態為「未完成初稿」的任務數。';

export function OutputEfficiencyPage() {
  const { layoutTheme } = useApp();
  const categoryLookup = useCategoryLookup();
  const staffFilter = useStaffDirectoryFilter();
  const [periodType, setPeriodType] = useState<PeriodType>('month');
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [nameQuery, setNameQuery] = useState('');
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [staffById, setStaffById] = useState<Record<string, StaffRow>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const requestRef = useRef(0);

  const dateRange = useMemo(
    () => getDateRange(periodType, anchorDate),
    [periodType, anchorDate],
  );

  const fetchData = useCallback(async () => {
    const requestId = ++requestRef.current;
    const stillCurrent = () => requestId === requestRef.current;
    const pageSize = 1000;
    const chunkSize = 200;

    const load = async () => {
      const reportIds: string[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase
          .from('day_reports')
          .select('id')
          .gte('report_date', dateRange.start)
          .lte('report_date', dateRange.end)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) throw error;
        const rows = data || [];
        reportIds.push(...rows.map((row) => row.id).filter(Boolean));
        if (rows.length < pageSize) break;
      }

      let entryData: EntryRow[] = [];
      for (let i = 0; i < reportIds.length; i += chunkSize) {
        const chunk = reportIds.slice(i, i + chunkSize);
        const { data, error } = await supabase
          .from('day_report_entries')
          .select('id, day_report_id, staff_id, hours, category, output, is_ai_assisted, ai_tools, ai_tools_v2')
          .in('day_report_id', chunk);
        if (error) throw error;
        if (data) entryData = entryData.concat(data as EntryRow[]);
      }

      const staffIds = [...new Set(entryData.map((row) => row.staff_id).filter(Boolean))];
      const staffMap: Record<string, StaffRow> = {};
      for (let i = 0; i < staffIds.length; i += chunkSize) {
        const chunk = staffIds.slice(i, i + chunkSize);
        const { data, error } = await supabase
          .from('staffs')
          .select('id, display_name, position, team_name')
          .in('id', chunk);
        if (error) throw error;
        (data || []).forEach((row) => {
          if (row.id) staffMap[row.id] = row;
        });
      }

      return { entryData, staffMap };
    };

    try {
      let result: Awaited<ReturnType<typeof load>>;
      try {
        result = await load();
      } catch (err) {
        // Opening this page aborts the first GET. Retry once on the generation
        // that is current after that navigation, instead of showing an empty month.
        if (!isAbortError(err) || !stillCurrent()) throw err;
        result = await load();
      }
      if (!stillCurrent()) return;
      setEntries(result.entryData);
      setStaffById(result.staffMap);
    } catch (err) {
      if (!stillCurrent() || isAbortError(err)) return;
      console.error('[OutputEfficiency] Failed to fetch data:', err);
    } finally {
      if (stillCurrent()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [dateRange.end, dateRange.start]);

  useEffect(() => {
    setLoading(true);
    void fetchData();
    return () => {
      requestRef.current += 1;
    };
  }, [fetchData]);

  const rows = useMemo((): PersonRow[] => {
    const q = nameQuery.trim().toLowerCase();
    const byStaff = new Map<string, EntryRow[]>();
    entries.forEach((entry) => {
      if (!entry.staff_id || !staffFilter.includes(entry.staff_id)) return;
      const staff = staffById[entry.staff_id];
      const name = (staff?.display_name || '').trim();
      const position = (staff?.position || '').trim();
      const team = (staff?.team_name || '').trim();
      if (q && !name.toLowerCase().includes(q) && !position.toLowerCase().includes(q) && !team.toLowerCase().includes(q)) {
        return;
      }
      const list = byStaff.get(entry.staff_id) || [];
      list.push(entry);
      byStaff.set(entry.staff_id, list);
    });

    const people: PersonRow[] = [];
    byStaff.forEach((list, staffId) => {
      const staff = staffById[staffId];
      let taskCount = 0;
      let hours = 0;
      let quantity = 0;
      let revisionCount = 0;
      const aiTools = new Set<string>();
      const categoryHours = new Map<string, { count: number; hours: number }>();

      list.forEach((entry) => {
        const output = parseDayReportOutput(entry.output);
        if (output.status === DRAFT_STATUS) revisionCount += 1;
        if (output.status !== FINAL_STATUS || !(output.quantity != null && output.quantity > 0)) return;
        taskCount += 1;
        const entryHours = Number(entry.hours) || 0;
        hours += entryHours;
        quantity += output.quantity;
        collectAiLabels(entry.ai_tools, entry.ai_tools_v2, !!entry.is_ai_assisted, aiTools);
        const category = entry.category || '';
        const current = categoryHours.get(category) || { count: 0, hours: 0 };
        current.count += 1;
        current.hours += entryHours;
        categoryHours.set(category, current);
      });

      if (taskCount === 0 || quantity <= 0) return;

      const displayHours = round1(hours);
      let mainCategory = '';
      let bestCount = -1;
      let bestHours = -1;
      categoryHours.forEach((stat, category) => {
        if (stat.count > bestCount || (stat.count === bestCount && stat.hours > bestHours)) {
          bestCount = stat.count;
          bestHours = stat.hours;
          mainCategory = category;
        }
      });

      people.push({
        staffId,
        name: (staff?.display_name || '').trim() || staffId,
        position: (staff?.position || '').trim(),
        team: (staff?.team_name || '').trim() || UNASSIGNED_LABEL,
        taskCount,
        hours: displayHours,
        quantity,
        hoursPerOutput: round2(displayHours / quantity),
        revisionCount,
        aiTools: [...aiTools],
        mainCategory: mainCategory ? resolveCategoryLabel(mainCategory, categoryLookup) : '—',
      });
    });

    return people.sort((a, b) => a.hoursPerOutput - b.hoursPerOutput || b.quantity - a.quantity || a.name.localeCompare(b.name, 'zh-Hant'));
  }, [categoryLookup, entries, nameQuery, staffById, staffFilter.includes]);

  const positionNote = staffFilter.position !== STAFF_FILTER_ALL
    ? `名單跟職位「${staffFilter.position}」。`
    : '名單跟目前的員工篩選。';

  return (
    <div>
      <div className={layoutTheme === 'modern' ? 'mb-5 space-y-3' : 'sticky top-[calc(48px+var(--app-banner-h))] z-30 -mx-6 px-6 pt-1 pb-3 mb-5 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]'}>
        {layoutTheme === 'modern' ? (
          <PageHero kicker="工作匯報" title="成果輸出效率" description={PAGE_DESCRIPTION} />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <h1 className="text-[24px] font-bold tracking-tight">成果輸出效率</h1>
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
        {layoutTheme === 'modern' && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => { setRefreshing(true); void fetchData(); }}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[12px] text-muted-foreground hover:text-teal-700 hover:bg-teal-50 transition-colors"
            >
              <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} />
              重新整理
            </button>
          </div>
        )}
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
          staffFilter={staffFilter}
        />
      </div>

      {loading || !staffFilter.ready ? (
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-[13px]">載入成果輸出效率…</span>
        </div>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm py-16 text-center">
          <p className="text-[14px] text-muted-foreground">此期間沒有成果數量大於 0、狀態為「最終稿」的匯報</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-[rgba(13,26,45,0.08)] shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-[13px]">
              <thead>
                <tr className="border-b border-[rgba(13,26,45,0.08)] bg-muted/30 text-left">
                  <th className="px-3 py-2.5 w-12 text-[12px] font-semibold text-muted-foreground">#</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">員工</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">團隊</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">任務數</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">完成總工時</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">成果數量</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">時間/成果</th>
                  <th className="px-3 py-2.5 text-right text-[12px] font-semibold text-muted-foreground">修改次</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">是否使用AI</th>
                  <th className="px-3 py-2.5 text-[12px] font-semibold text-muted-foreground">主要工作類型</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.staffId} className="border-b border-[rgba(13,26,45,0.06)] last:border-0">
                    <td className="px-3 py-3 text-muted-foreground tabular-nums">{index + 1}</td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-[#0d1a2d]">{row.name}</div>
                      {row.position && <div className="text-[12px] text-muted-foreground">{row.position}</div>}
                    </td>
                    <td className="px-3 py-3 text-[#0d1a2d]">{row.team}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.taskCount}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatHours(row.hours)}小時</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.quantity}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatUpToFractionDigits(row.hoursPerOutput, 2, { useGrouping: false })}小時/成果</td>
                    <td className="px-3 py-3 text-right tabular-nums">{row.revisionCount}</td>
                    <td className="px-3 py-3">
                      {row.aiTools.length > 0 ? (
                        <span className="text-teal-700">{row.aiTools.join('、')}</span>
                      ) : (
                        <span className="text-muted-foreground">否</span>
                      )}
                    </td>
                    <td className="px-3 py-3">{row.mainCategory}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-[12px] text-muted-foreground border-t border-[rgba(13,26,45,0.06)]">
            共 {rows.length} 人。{positionNote}工時與成果按匯報日期計入。時間/成果 = 完成總工時 ÷ 成果數量。修改次 = 成果狀態為「未完成初稿」的任務數。
          </p>
        </div>
      )}
    </div>
  );
}
