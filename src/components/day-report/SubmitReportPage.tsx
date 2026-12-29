import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Plus, Check, X, AlertTriangle, ChevronLeft, ChevronRight, Sparkles, Calendar,
  FileText, Zap, Bot, Trash2, MapPin, CalendarDays, Loader2, Upload, Pencil,
} from 'lucide-react';
import { DayReportOutputSummary } from '@/components/day-report/DayReportOutputSummary';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { appConfirm } from '@/lib/appDialog';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { Calendar as DayPickerCalendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  addCalendarDays,
  formatCompactWeekLabel,
  formatWeekRangeLabel,
  getTwoWeekWindow,
  parseLocalDateStr as parseWeekDateStr,
  startOfWeekSunday,
  toLocalDateStr,
} from '@/lib/sundayWeek';
import {
  categoryConfig,
  WorkCategory,
  AITool,
} from '@/data/dayReportDataV2';
import {
  DAY_REPORT_OUTPUT_FILE_ACCEPT,
  DAY_REPORT_OUTPUT_STATUSES,
  DAY_REPORT_OUTPUT_TYPES,
  type DayReportOutput,
  type DayReportOutputFile,
  type DayReportOutputStatus,
  type DayReportOutputType,
  MAX_DAY_REPORT_OUTPUT_FILE_MB,
  MAX_DAY_REPORT_OUTPUT_FILES,
  dayReportOutputFileMime,
  dayReportOutputCoreIsComplete,
  dayReportOutputCoreIsPartial,
  emptyDayReportOutput,
  isImageOutputFile,
  parseDayReportOutput,
  serializeDayReportOutput,
} from '@/lib/dayReportOutput';
import {
  DAY_REPORT_PROGRESS_LEVELS,
  DAY_REPORT_WORK_URGENCIES,
  type DayReportProgressLevel,
  type DayReportWorkUrgency,
  dayReportWorkloadSummary,
  parseDayReportProgressLevel,
  parseDayReportWorkUrgency,
  progressLevelButtonLabel,
  workUrgencyButtonLabel,
} from '@/lib/dayReportWorkload';
import {
  defaultCategoryLinkRules,
  isRelationRequired,
  linkTypeNames,
  type LinkMode,
  type LinkProjectType,
} from '@/components/day-report/WorkCategoriesManager';
import { SearchableProjectSelect } from '@/components/day-report/SearchableProjectSelect';
import { useDayReportTypes } from '@/hooks/useDayReportTypes';
import { useDayReportOutputTypes } from '@/hooks/useDayReportOutputTypes';
import { useCategoryLookup } from '@/hooks/useCategoryLookup';
import { toProjectSelectItem, useProjects } from '@/hooks/useProjects';
import { usePendingAsanaProjectSelectItems } from '@/hooks/usePendingAsanaProjectSelectItems';
import { resolveImportedAsanaDayReportTarget } from '@/lib/resolveAsanaDayReportTarget';
import {
  buildFrequentReportItems,
  partitionReportRelatedIds,
  type FrequentReportItem,
} from '@/lib/frequentReportItems';
import type { ProjectSelectItem } from '@/lib/searchableProjectSelect';
import {
  getRequiredDayHours,
  hoursEqual,
  isAbandonedEmptyDayReport,
  sumEntryHours,
  toDayReportWeekCard,
  type DayReportCompletionStatus,
  type DayReportWeekCard,
} from '@/lib/dayReportCompletion';
import { applyLocationHash } from '@/lib/appNavigation';
import { buildDayReportQuestionEmail } from '@/lib/dayReportQuestionEmail';
import { sendEmail } from '@/lib/resendApi';
import { resolveClientNotificationTargets } from '@/lib/systemNotificationSettingsClient';
import {
  buildDayReportSubmitHash,
  parseDayReportSubmitQuery,
} from '@/lib/dayReportNavigation';
import {
  resolveStaffUuid,
  staffUuidFromSession,
  type ReportFormEntry,
} from '@/services/reportLinkService';
import { RequiredMark } from '@/components/ui/required-mark';

type OfficeLocation = 'hk' | 'sz';
type HoursPreset = 'full' | 'half' | 'custom' | 'off';

type AiToolsSelection = {
  copywriting: string[];
  copywritingOther: string;
  image: string[];
  imageOther: string;
  video: string[];
  videoOther: string;
};

const EMPTY_AI_TOOLS: AiToolsSelection = {
  copywriting: [],
  copywritingOther: '',
  image: [],
  imageOther: '',
  video: [],
  videoOther: '',
};

type QuestionStaffOption = {
  id: string;
  name: string;
  email: string;
};

function isWorkEmail(value: string | null | undefined): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value ?? '').trim());
}

function clearQuestionDraft(
  setQuestionText: (value: string) => void,
  setQuestionStaffId: (value: string) => void,
  keyRef: { current: string | null },
  fingerprintRef: { current: string },
) {
  setQuestionText('');
  setQuestionStaffId('');
  keyRef.current = null;
  fingerprintRef.current = '';
}

type SavedEntry = {
  id: string;
  category: string;
  relatedId: string;
  relatedName: string;
  title: string;
  hours: number;
  output: DayReportOutput;
  progressLevel: DayReportProgressLevel | null;
  workUrgency: DayReportWorkUrgency | null;
  isAiAssisted: boolean;
  aiTools: AITool[];
  aiToolsV2: AiToolsSelection;
  sortOrder: number;
};

type DayReportHeader = {
  id: string;
  total_hours: number;
  target_hours: number;
  office_location: string | null;
  status: string | null;
  is_leave: boolean;
  is_half_day: boolean;
};

function officeFromBaseLocation(baseLocation: string | null | undefined): OfficeLocation {
  const raw = (baseLocation || '').toLowerCase();
  if (raw.includes('sz') || raw.includes('深圳') || raw.includes('shenzhen')) return 'sz';
  return 'hk';
}

function getFullDayHours(office: OfficeLocation): number {
  return office === 'sz' ? 7.5 : 8;
}

function getHalfDayHours(office: OfficeLocation): number {
  return office === 'sz' ? 4.5 : 4;
}

function inferHoursPreset(hours: number, office: OfficeLocation): HoursPreset {
  const full = getFullDayHours(office);
  const half = getHalfDayHours(office);
  if (hours === 0) return 'off';
  if (hours === half) return 'half';
  if (hours === full) return 'full';
  return 'custom';
}

function parseLocalDateStr(dateStr: string): Date {
  return parseWeekDateStr(dateStr);
}

function isSaturday(dateStr: string): boolean {
  return parseLocalDateStr(dateStr).getDay() === 6;
}

function formatDateShort(dateStr: string): string {
  const d = parseLocalDateStr(dateStr);
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return `${d.getMonth() + 1}/${d.getDate()} (${days[d.getDay()]})`;
}

function formatDateFull(dateStr: string): string {
  return parseLocalDateStr(dateStr).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });
}

function createBlankForm(): ReportFormEntry {
  return {
    category: '',
    relatedId: '',
    relatedName: '',
    title: '',
    hours: 0,
    output: emptyDayReportOutput(),
    progressLevel: null,
    workUrgency: null,
    outputFiles: [],
    isAiAssisted: false,
    aiTools: [],
    aiToolsV2: { ...EMPTY_AI_TOOLS },
  };
}

function mapDbEntry(row: Record<string, unknown>, linkMode: LinkMode): SavedEntry {
  const dropRelation = linkMode === 'none';
  return {
    id: String(row.id),
    category: String(row.category || ''),
    relatedId: dropRelation ? '' : String(row.related_id || ''),
    relatedName: dropRelation ? '' : String(row.related_name || ''),
    title: String(row.title || ''),
    hours: Number(row.hours) || 0,
    output: parseDayReportOutput(row.output),
    progressLevel: parseDayReportProgressLevel(row.progress_level),
    workUrgency: parseDayReportWorkUrgency(row.work_urgency),
    isAiAssisted: Boolean(row.is_ai_assisted),
    aiTools: (row.ai_tools || []) as AITool[],
    aiToolsV2: (row.ai_tools_v2 || { ...EMPTY_AI_TOOLS }) as AiToolsSelection,
    sortOrder: Number(row.sort_order) || 0,
  };
}

function savedToForm(entry: SavedEntry): ReportFormEntry {
  return {
    category: entry.category as WorkCategory | '',
    relatedId: entry.relatedId,
    relatedName: entry.relatedName,
    title: entry.title,
    hours: entry.hours,
    output: {
      ...entry.output,
      files: entry.output.files.map((file) => ({ ...file })),
    },
    progressLevel: entry.progressLevel,
    workUrgency: entry.workUrgency,
    outputFiles: [],
    isAiAssisted: entry.isAiAssisted,
    aiTools: [...entry.aiTools],
    aiToolsV2: { ...entry.aiToolsV2 },
  };
}

/** Survives Strict Mode remount so unmount-abandon can be cancelled. */
let pendingAbandonTimer: ReturnType<typeof setTimeout> | null = null;

const QUICK_TEMPLATES = [
  { category: 'website_design' as WorkCategory, title: '網站設計及更新', hours: 2, relatedName: '' },
  { category: 'social_media' as WorkCategory, title: '社媒內容製作', hours: 1.5, relatedName: '' },
  { category: 'video_editing' as WorkCategory, title: '影片剪輯', hours: 3, relatedName: '' },
  { category: 'article_writing' as WorkCategory, title: '文章撰寫', hours: 2, relatedName: '' },
  { category: 'client_meeting' as WorkCategory, title: '客戶會議', hours: 1, relatedName: '' },
  { category: 'paid_ads' as WorkCategory, title: '廣告投放', hours: 1.5, relatedName: '' },
];

function OutputProofChip({
  name,
  mime,
  href,
  file,
  onRemove,
}: {
  name: string;
  mime?: string;
  href?: string;
  file?: File;
  onRemove: () => void;
}) {
  const image = isImageOutputFile({ name, mime: mime || file?.type });
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !image) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, image]);
  const src = image ? (href || preview) : null;
  return (
    <div className="relative flex items-center gap-1.5 max-w-[240px] pl-1.5 pr-6 py-1 rounded-md border border-border bg-white">
      {src ? (
        <img src={src} alt="" className="w-8 h-8 object-cover rounded shrink-0" />
      ) : (
        <FileText size={14} className="text-muted-foreground shrink-0" />
      )}
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="text-[12px] text-teal-700 truncate hover:underline">{name}</a>
      ) : (
        <span className="text-[12px] text-foreground truncate">{name}</span>
      )}
      <button
        type="button"
        onClick={onRemove}
        className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center"
        aria-label="移除檔案"
      >
        <X size={9} />
      </button>
    </div>
  );
}

export function SubmitReportPage() {
  const { projects: masterProjects } = useProjects({ activeOnly: true });
  const pendingAsanaItems = usePendingAsanaProjectSelectItems();
  const { types: dynamicTypes } = useDayReportTypes();
  const { types: outputTypeRows } = useDayReportOutputTypes();
  const categoryLookup = useCategoryLookup();
  const { systemUser } = useAuth();

  const [office, setOffice] = useState<OfficeLocation>('hk');
  const [viewQuery, setViewQuery] = useState(parseDayReportSubmitQuery);
  const [selfStaffId, setSelfStaffId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => (
    parseDayReportSubmitQuery().date || toLocalDateStr(new Date())
  ));
  const [laterWeekSunday, setLaterWeekSunday] = useState<string>(() => {
    const date = parseDayReportSubmitQuery().date;
    return toLocalDateStr(startOfWeekSunday(date ? parseWeekDateStr(date) : new Date()));
  });
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);

  const [form, setForm] = useState<ReportFormEntry>(createBlankForm);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const outputFileInputRef = useRef<HTMLInputElement | null>(null);

  const [targetHours, setTargetHours] = useState<number>(8);
  const [hoursPreset, setHoursPreset] = useState<HoursPreset>('full');
  const [savedTargetHours, setSavedTargetHours] = useState<number>(8);
  const [savedHoursPreset, setSavedHoursPreset] = useState<HoursPreset>('full');
  const fullDayHours = getFullDayHours(office);
  const halfDayHours = getHalfDayHours(office);

  const [isSavingTask, setIsSavingTask] = useState(false);
  const [isUpdatingHours, setIsUpdatingHours] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeletingEntryId, setIsDeletingEntryId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [questionText, setQuestionText] = useState('');
  const [questionStaffId, setQuestionStaffId] = useState('');
  const [questionStaffOptions, setQuestionStaffOptions] = useState<QuestionStaffOption[]>([]);
  const [questionStaffLoaded, setQuestionStaffLoaded] = useState(false);
  const questionEmailKeyRef = useRef<string | null>(null);
  const questionEmailFingerprintRef = useRef('');
  const [existingReportId, setExistingReportId] = useState<string | null>(null);
  const [savedEntries, setSavedEntries] = useState<SavedEntry[]>([]);
  const [isLoadingExisting, setIsLoadingExisting] = useState(true);

  const [currentStaffId, setCurrentStaffId] = useState<string | null>(() => parseDayReportSubmitQuery().staffId);
  const [currentStaffName, setCurrentStaffName] = useState<string>('');
  const [staffIdResolved, setStaffIdResolved] = useState(() => !!parseDayReportSubmitQuery().staffId);
  const readOnly = !!viewQuery.staffId && (!selfStaffId || viewQuery.staffId !== selfStaffId);
  const allowCreateRef = useRef(true);
  allowCreateRef.current = !readOnly;

  const [dbReports, setDbReports] = useState<DayReportWeekCard[]>([]);
  const [isLoadingDbReports, setIsLoadingDbReports] = useState(true);

  const skipEnsureKeyRef = useRef<string | null>(null);
  const openSeqRef = useRef(0);
  const officeRef = useRef(office);
  officeRef.current = office;

  type CurrentReportSnap = {
    id: string | null;
    staffId: string | null;
    date: string;
    isLeave: boolean;
  };
  const currentReportRef = useRef<CurrentReportSnap>({
    id: null,
    staffId: null,
    date: '',
    isLeave: false,
  });

  const todayStr = toLocalDateStr(new Date());
  const currentWeekSunday = toLocalDateStr(startOfWeekSunday(new Date()));
  const weekWindow = useMemo(
    () => getTwoWeekWindow(parseLocalDateStr(laterWeekSunday)),
    [laterWeekSunday],
  );
  const isCurrentWeekWindow = laterWeekSunday === currentWeekSunday;
  const selectedDateIsSat = isSaturday(selectedDate);
  const selectedDateIsSun = parseLocalDateStr(selectedDate).getDay() === 0;
  const isDayOff = hoursPreset === 'off' || targetHours === 0;
  const targetHoursDirty = targetHours !== savedTargetHours || hoursPreset !== savedHoursPreset;
  const isTodaySelected = selectedDate === todayStr;
  const isFutureSelected = selectedDate > todayStr;

  const resolveLinkRule = useCallback((category: string): { mode: LinkMode; types: LinkProjectType[] } => {
    const dyn = dynamicTypes.find(t => t.id === category);
    if (dyn) return { mode: dyn.linkMode, types: dyn.linkMode === 'none' ? [] : dyn.linkTypes };
    return defaultCategoryLinkRules[category as WorkCategory] ?? { mode: 'none', types: [] };
  }, [dynamicTypes]);

  const getRelatedItems = useCallback((rule: { mode: LinkMode; types: LinkProjectType[] }): ProjectSelectItem[] => {
    if (rule.mode === 'none' || rule.types.length === 0) return [];
    const allowed = new Set<string>(rule.types);
    const projects = masterProjects
      .filter(p => allowed.has(p.relatedType))
      .map(toProjectSelectItem)
      .filter((item): item is ProjectSelectItem => item != null);
    if (!allowed.has('asana_task')) return projects;
    return [...projects, ...pendingAsanaItems];
  }, [masterProjects, pendingAsanaItems]);

  const applyHoursPreset = useCallback((preset: HoursPreset, officeLoc: OfficeLocation = office) => {
    setHoursPreset(preset);
    if (preset === 'full') setTargetHours(getFullDayHours(officeLoc));
    else if (preset === 'half') setTargetHours(getHalfDayHours(officeLoc));
    else if (preset === 'off') setTargetHours(0);
    else if (preset === 'custom') {
      setTargetHours((prev) => {
        if (prev === 0 || prev === getHalfDayHours(officeLoc) || prev === getFullDayHours(officeLoc)) {
          return getFullDayHours(officeLoc);
        }
        return prev;
      });
    }
  }, [office]);

  const resetForm = useCallback(() => {
    setForm(createBlankForm());
    setEditingEntryId(null);
    setFormError(null);
    clearQuestionDraft(setQuestionText, setQuestionStaffId, questionEmailKeyRef, questionEmailFingerprintRef);
  }, []);

  const applyHeader = useCallback((report: DayReportHeader, staffId: string, date: string) => {
    const loadedOffice = (report.office_location as OfficeLocation) || officeRef.current;
    if (report.office_location === 'hk' || report.office_location === 'sz') {
      setOffice(loadedOffice);
    }
    const hours = Number(report.target_hours);
    const preset = report.is_leave ? 'off' : inferHoursPreset(hours, loadedOffice);
    setTargetHours(hours);
    setHoursPreset(preset);
    setSavedTargetHours(hours);
    setSavedHoursPreset(preset);
    setExistingReportId(report.id);
    currentReportRef.current = {
      id: report.id,
      staffId,
      date,
      isLeave: !!report.is_leave,
    };
  }, []);

  const loadEntries = useCallback(async (reportId: string): Promise<SavedEntry[]> => {
    const { data, error } = await supabase
      .from('day_report_entries')
      .select('*')
      .eq('day_report_id', reportId)
      .order('sort_order', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map((row) => {
      const category = String(row.category || '');
      return mapDbEntry(row as Record<string, unknown>, resolveLinkRule(category).mode);
    });
  }, [resolveLinkRule]);

  const upsertLocalDbReport = useCallback((
    header: DayReportHeader,
    date: string,
    entryHours: number,
  ) => {
    const next = toDayReportWeekCard({
      id: header.id,
      report_date: date,
      total_hours: header.total_hours,
      target_hours: header.target_hours,
      status: header.status,
      is_leave: header.is_leave,
    }, entryHours);
    setDbReports((prev) => {
      const idx = prev.findIndex((r) => r.id === header.id || r.report_date === date);
      if (idx === -1) return [...prev, next];
      const copy = prev.slice();
      copy[idx] = next;
      return copy;
    });
  }, []);

  const loadDbReports = useCallback(async (opts?: { silent?: boolean }) => {
    if (!currentStaffId) {
      setIsLoadingDbReports(false);
      return;
    }
    if (!opts?.silent) setIsLoadingDbReports(true);
    try {
      const { data, error } = await supabase
        .from('day_reports')
        .select('id, report_date, total_hours, target_hours, status, is_leave, day_report_entries(hours)')
        .eq('staff_id', currentStaffId)
        .gte('report_date', weekWindow.windowStart)
        .lte('report_date', weekWindow.windowEnd);

      if (error) {
        console.error('[SubmitReport] Error loading dbReports:', error);
      }
      setDbReports((data || []).map((r) => {
        const entries = (r as { day_report_entries?: Array<{ hours?: number | null }> }).day_report_entries || [];
        return toDayReportWeekCard({
          id: r.id,
          report_date: r.report_date,
          total_hours: r.total_hours,
          target_hours: r.target_hours,
          status: r.status,
          is_leave: r.is_leave,
        }, sumEntryHours(entries));
      }));
    } catch (err) {
      console.error('[SubmitReport] Exception loading dbReports:', err);
    } finally {
      if (!opts?.silent) setIsLoadingDbReports(false);
    }
  }, [currentStaffId, weekWindow.windowStart, weekWindow.windowEnd]);

  const retotalReport = useCallback(async (reportId: string, entries: SavedEntry[]) => {
    const sum = entries.reduce((s, e) => s + (e.hours || 0), 0);
    const ot = isDayOff ? 0 : Math.max(0, sum - fullDayHours);
    const { error } = await supabase
      .from('day_reports')
      .update({
        total_hours: sum,
        ot_hours: ot,
        status: 'submitted',
      })
      .eq('id', reportId);
    if (error) throw new Error(error.message);
    upsertLocalDbReport({
      id: reportId,
      total_hours: sum,
      target_hours: targetHours,
      office_location: office,
      status: 'submitted',
      is_leave: isDayOff,
      is_half_day: hoursPreset === 'half',
    }, selectedDate, sum);
    await loadDbReports({ silent: true });
  }, [fullDayHours, hoursPreset, isDayOff, loadDbReports, office, selectedDate, targetHours, upsertLocalDbReport]);

  const selectReportWithEntries = useCallback(async (
    staffId: string,
    date: string,
  ): Promise<{ header: DayReportHeader; entries: SavedEntry[] } | null> => {
    const mapEntries = (rows: Record<string, unknown>[] | null | undefined) =>
      (rows || [])
        .map((entry) => mapDbEntry(entry, resolveLinkRule(String(entry.category || '')).mode))
        .sort((a, b) => a.sortOrder - b.sortOrder);

    const { data, error } = await supabase
      .from('day_reports')
      .select('id, total_hours, target_hours, office_location, status, is_leave, is_half_day, day_report_entries(*)')
      .eq('staff_id', staffId)
      .eq('report_date', date)
      .maybeSingle();

    if (error) {
      const { data: header, error: headerError } = await supabase
        .from('day_reports')
        .select('id, total_hours, target_hours, office_location, status, is_leave, is_half_day')
        .eq('staff_id', staffId)
        .eq('report_date', date)
        .maybeSingle();
      if (headerError) throw new Error(headerError.message);
      if (!header) return null;
      return { header: header as DayReportHeader, entries: await loadEntries(header.id) };
    }

    if (!data) return null;
    const row = data as DayReportHeader & { day_report_entries?: Record<string, unknown>[] };
    return { header: row, entries: mapEntries(row.day_report_entries) };
  }, [loadEntries, resolveLinkRule]);

  const insertReport = useCallback(async (staffId: string, date: string): Promise<DayReportHeader> => {
    const currentOffice = officeRef.current;
    const { data: staffRow, error: staffError } = await supabase
      .from('staffs')
      .select('otc_staff_id')
      .eq('id', staffId)
      .maybeSingle();
    if (staffError) throw new Error(staffError.message);
    const payload = {
      staff_id: staffId,
      otc_staff_id: staffRow?.otc_staff_id ?? null,
      report_date: date,
      total_hours: 0,
      target_hours: getFullDayHours(currentOffice),
      ot_hours: 0,
      is_leave: false,
      is_half_day: false,
      office_location: currentOffice,
      is_weekend: isSaturday(date) || parseLocalDateStr(date).getDay() === 0,
      status: 'submitted',
      submitted_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('day_reports')
      .insert(payload)
      .select('id, total_hours, target_hours, office_location, status, is_leave, is_half_day')
      .single();
    if (error) {
      if (error.code === '23505') {
        const existing = await selectReportWithEntries(staffId, date);
        if (existing) return existing.header;
      }
      throw new Error(error.message);
    }
    return data as DayReportHeader;
  }, [selectReportWithEntries]);

  const deleteEmptyReportById = useCallback(async (reportId: string, staffId: string) => {
    const [{ count, error: countError }, { data: header, error: headerError }] = await Promise.all([
      supabase
        .from('day_report_entries')
        .select('id', { count: 'exact', head: true })
        .eq('day_report_id', reportId),
      supabase
        .from('day_reports')
        .select('is_leave, is_half_day, target_hours')
        .eq('id', reportId)
        .eq('staff_id', staffId)
        .maybeSingle(),
    ]);
    if (countError) {
      console.error('[SubmitReport] abandon entry count failed:', countError);
      return false;
    }
    if (headerError) {
      console.error('[SubmitReport] abandon header lookup failed:', headerError);
      return false;
    }
    if (!isAbandonedEmptyDayReport(header, count ?? 0)) return false;
    const { error } = await supabase
      .from('day_reports')
      .delete()
      .eq('id', reportId)
      .eq('staff_id', staffId);
    if (error) {
      console.error('[SubmitReport] abandon delete failed:', error);
      return false;
    }
    setDbReports((prev) => prev.filter((r) => r.id !== reportId));
    return true;
  }, []);

  const abandonEmptyReport = useCallback(async (snapshot: CurrentReportSnap) => {
    if (!allowCreateRef.current) return;
    if (!snapshot.id || !snapshot.staffId) return;
    if (snapshot.isLeave) return;
    const deleted = await deleteEmptyReportById(snapshot.id, snapshot.staffId);
    if (deleted && currentReportRef.current.id === snapshot.id) {
      currentReportRef.current = {
        id: null,
        staffId: snapshot.staffId,
        date: snapshot.date,
        isLeave: false,
      };
      setExistingReportId(null);
      setSavedEntries([]);
    }
  }, [deleteEmptyReportById]);

  const openDate = useCallback(async (staffId: string, date: string) => {
    const seq = ++openSeqRef.current;
    const key = `${staffId}:${date}`;
    if (skipEnsureKeyRef.current === key) {
      setExistingReportId(null);
      setSavedEntries([]);
      setIsLoadingExisting(false);
      return;
    }
    setIsLoadingExisting(true);
    setFormError(null);
    resetForm();
    try {
      const existing = await selectReportWithEntries(staffId, date);
      if (seq !== openSeqRef.current) return;
      if (existing) {
        applyHeader(existing.header, staffId, date);
        setSavedEntries(existing.entries);
        upsertLocalDbReport(existing.header, date, sumEntryHours(existing.entries));
      } else if (!allowCreateRef.current) {
        currentReportRef.current = { id: null, staffId, date, isLeave: false };
        setExistingReportId(null);
        setSavedEntries([]);
      } else {
        const report = await insertReport(staffId, date);
        if (seq !== openSeqRef.current) {
          if (currentReportRef.current.id !== report.id) {
            await abandonEmptyReport({
              id: report.id,
              staffId,
              date,
              isLeave: !!report.is_leave,
            });
          }
          return;
        }
        applyHeader(report, staffId, date);
        setSavedEntries([]);
        upsertLocalDbReport(report, date, 0);
      }
      void loadDbReports({ silent: true });
    } catch (err) {
      if (seq !== openSeqRef.current) return;
      console.error('[SubmitReport] ensure day report failed:', err);
      setFormError(err instanceof Error ? err.message : '無法載入或建立當日匯報');
      setExistingReportId(null);
      setSavedEntries([]);
    } finally {
      if (seq === openSeqRef.current) setIsLoadingExisting(false);
    }
  }, [
    abandonEmptyReport,
    applyHeader,
    insertReport,
    loadDbReports,
    resetForm,
    selectReportWithEntries,
    upsertLocalDbReport,
  ]);

  useEffect(() => {
    const sync = () => setViewQuery(parseDayReportSubmitQuery());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (!viewQuery.date) return;
    setSelectedDate(viewQuery.date);
    setLaterWeekSunday((sunday) => {
      const window = getTwoWeekWindow(parseWeekDateStr(sunday));
      if (viewQuery.date! >= window.windowStart && viewQuery.date! <= window.windowEnd) return sunday;
      return toLocalDateStr(startOfWeekSunday(parseWeekDateStr(viewQuery.date!)));
    });
  }, [viewQuery.date]);

  useEffect(() => {
    if (!systemUser) {
      setSelfStaffId(null);
      if (!viewQuery.staffId) setStaffIdResolved(false);
      return;
    }
    if (!viewQuery.staffId) setCurrentStaffName(systemUser.display_name);
    const sessionId = staffUuidFromSession(systemUser);
    if (sessionId) {
      setSelfStaffId(sessionId);
      setStaffIdResolved(true);
      return;
    }
    let aborted = false;
    void resolveStaffUuid(systemUser, { refreshFromLogin: true }).then((realId) => {
      if (aborted) return;
      setSelfStaffId(realId);
      setStaffIdResolved(true);
    });
    return () => { aborted = true; };
  }, [systemUser, viewQuery.staffId]);

  useEffect(() => {
    const id = viewQuery.staffId || selfStaffId;
    setCurrentStaffId(id);
    if (viewQuery.staffId) setStaffIdResolved(true);
  }, [viewQuery.staffId, selfStaffId]);

  useEffect(() => {
    const id = viewQuery.staffId;
    if (!id) return;
    let cancelled = false;
    void supabase
      .from('staffs')
      .select('display_name')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data?.display_name) setCurrentStaffName(data.display_name);
      });
    return () => { cancelled = true; };
  }, [viewQuery.staffId]);

  useEffect(() => {
    clearQuestionDraft(setQuestionText, setQuestionStaffId, questionEmailKeyRef, questionEmailFingerprintRef);
  }, [selectedDate]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('staffs')
          .select('id, display_name, chinese_name, full_name, work_email, status, termination_date')
          .order('display_name', { ascending: true });
        if (cancelled) return;
        if (error) {
          console.warn('[SubmitReport] active staff lookup failed:', error.message);
          setQuestionStaffLoaded(true);
          return;
        }
        const options = (data || [])
          .filter((row) => (row.status || '').toLowerCase() === 'active' && !row.termination_date && isWorkEmail(row.work_email))
          .map((row) => ({
            id: row.id,
            name: (row.display_name || row.chinese_name || row.full_name || '未命名').trim() || '未命名',
            email: String(row.work_email || '').trim(),
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
        setQuestionStaffOptions(options);
        setQuestionStaffLoaded(true);
      } catch (err) {
        if (cancelled) return;
        console.warn('[SubmitReport] active staff lookup failed:', err instanceof Error ? err.message : err);
        setQuestionStaffLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const officeInitializedRef = useRef(false);
  useEffect(() => {
    if (!systemUser || officeInitializedRef.current) return;
    officeInitializedRef.current = true;
    const derived = officeFromBaseLocation(systemUser.office);
    setOffice(derived);
    if (!viewQuery.staffId) applyHoursPreset('full', derived);
  }, [systemUser, applyHoursPreset, viewQuery.staffId]);

  useEffect(() => {
    loadDbReports();
  }, [loadDbReports]);

  const openDateRef = useRef(openDate);
  openDateRef.current = openDate;

  useEffect(() => {
    if (!currentStaffId) {
      if (staffIdResolved) setIsLoadingExisting(false);
      return;
    }
    const key = `${currentStaffId}:${selectedDate}`;
    if (skipEnsureKeyRef.current && skipEnsureKeyRef.current !== key) {
      skipEnsureKeyRef.current = null;
    }
    void openDateRef.current(currentStaffId, selectedDate);
  }, [currentStaffId, selectedDate, staffIdResolved, readOnly]);

  const abandonEmptyReportRef = useRef(abandonEmptyReport);
  abandonEmptyReportRef.current = abandonEmptyReport;

  useEffect(() => {
    if (pendingAbandonTimer != null) {
      clearTimeout(pendingAbandonTimer);
      pendingAbandonTimer = null;
    }
    const onPageHide = () => {
      openSeqRef.current += 1;
      void abandonEmptyReportRef.current({ ...currentReportRef.current });
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      const snapshot = { ...currentReportRef.current };
      pendingAbandonTimer = setTimeout(() => {
        pendingAbandonTimer = null;
        openSeqRef.current += 1;
        void abandonEmptyReportRef.current(snapshot);
      }, 0);
    };
  }, []);

  const selectDate = (date: string) => {
    if (date === selectedDate) {
      if (!existingReportId && currentStaffId && allowCreateRef.current) {
        skipEnsureKeyRef.current = null;
        void openDate(currentStaffId, date);
      }
      return;
    }
    const previous = { ...currentReportRef.current };
    currentReportRef.current = {
      id: null,
      staffId: currentStaffId,
      date,
      isLeave: false,
    };
    if (allowCreateRef.current) void abandonEmptyReport(previous);
    setSelectedDate(date);
    if (viewQuery.staffId) {
      applyLocationHash(buildDayReportSubmitHash(viewQuery.staffId, date));
    }
  };

  const [recentFrequentItems, setRecentFrequentItems] = useState<FrequentReportItem[]>([]);

  const loadRecentFrequentItems = useCallback(async () => {
    if (!currentStaffId) {
      setRecentFrequentItems([]);
      return;
    }
    try {
      const today = new Date();
      const start = new Date(today);
      start.setDate(start.getDate() - 89);
      const toStr = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

      const { data: reports, error: reportErr } = await supabase
        .from('day_reports')
        .select('id')
        .eq('staff_id', currentStaffId)
        .eq('is_leave', false)
        .gte('report_date', toStr(start))
        .lte('report_date', toStr(today));

      type EntryRow = {
        related_id: string | null;
        related_name: string | null;
        category: string;
        hours: number | null;
        created_at: string | null;
      };
      let entryRows: EntryRow[] = [];

      if (reports && reports.length > 0) {
        const reportIds = reports.map(r => r.id);
        for (let i = 0; i < reportIds.length; i += 200) {
          const chunk = reportIds.slice(i, i + 200);
          const { data, error } = await supabase
            .from('day_report_entries')
            .select('related_id, related_name, category, hours, created_at')
            .in('day_report_id', chunk);
          if (!error && data) entryRows = entryRows.concat(data as EntryRow[]);
        }
      } else if (reportErr) {
        const { data } = await supabase
          .from('day_report_entries')
          .select('related_id, related_name, category, hours, created_at')
          .eq('staff_id', currentStaffId)
          .order('created_at', { ascending: false })
          .limit(300);
        entryRows = (data || []) as EntryRow[];
      }

      const relatedIds = entryRows
        .filter(e => !!e.category && resolveLinkRule(e.category).mode !== 'none')
        .map(e => (e.related_id || '').trim())
        .filter(Boolean);
      const { projectIds, asanaTaskGids } = partitionReportRelatedIds(relatedIds);
      const nameById = new Map<string, string>();
      for (let i = 0; i < projectIds.length; i += 200) {
        const chunk = projectIds.slice(i, i + 200);
        const { data: projectRows, error } = await supabase
          .from('projects')
          .select('id, name')
          .in('id', chunk);
        if (error) {
          console.warn('[SubmitReport] project name lookup failed:', error.message);
          break;
        }
        (projectRows || []).forEach(row => {
          const name = ((row.name as string) || '').trim();
          if (row.id && name) nameById.set(row.id as string, name);
        });
      }
      for (let i = 0; i < asanaTaskGids.length; i += 200) {
        const chunk = asanaTaskGids.slice(i, i + 200);
        const { data: asanaRows, error } = await supabase
          .from('asana_synced_tasks')
          .select('asana_task_gid, display_name')
          .in('asana_task_gid', chunk);
        if (error) {
          console.warn('[SubmitReport] asana name lookup failed:', error.message);
          break;
        }
        (asanaRows || []).forEach((row) => {
          const record = row as { asana_task_gid?: string | null; display_name?: string | null };
          const gid = String(record.asana_task_gid || '').trim();
          const name = String(record.display_name || '').trim();
          if (gid && name) nameById.set(gid, name);
        });
      }

      setRecentFrequentItems(buildFrequentReportItems(
        entryRows.map(entry => ({
          relatedId: entry.related_id,
          relatedName: entry.related_name,
          category: entry.category,
          hours: entry.hours,
          createdAt: entry.created_at,
        })),
        nameById,
        (category) => resolveLinkRule(category).mode,
      ));
    } catch (err) {
      console.error('[SubmitReport] Exception loading frequent items:', err);
      setRecentFrequentItems([]);
    }
  }, [currentStaffId, resolveLinkRule]);

  useEffect(() => {
    if (!currentStaffId || readOnly) {
      setRecentFrequentItems([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void loadRecentFrequentItems();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [currentStaffId, loadRecentFrequentItems, readOnly]);

  const totalHours = savedEntries.reduce((sum, e) => sum + (e.hours || 0), 0);
  const otHours = Math.max(0, totalHours - fullDayHours);
  const isOT = totalHours > fullDayHours;
  const hoursMatch = hoursEqual(totalHours, targetHours);
  const isReportComplete = hoursMatch || isDayOff;
  const nextEntryHours = editingEntryId
    ? totalHours - (savedEntries.find((e) => e.id === editingEntryId)?.hours ?? 0) + (form.hours || 0)
    : totalHours + (form.hours || 0);
  const hoursExceedTarget = !isDayOff && (
    (totalHours > targetHours && !hoursEqual(totalHours, targetHours))
    || (!editingEntryId && form.hours > 0 && nextEntryHours > targetHours && !hoursEqual(nextEntryHours, targetHours))
  );
  const aiUsedInEntries = savedEntries.some(e =>
    e.isAiAssisted
    || e.aiToolsV2.copywriting.length > 0
    || e.aiToolsV2.image.length > 0
    || e.aiToolsV2.video.length > 0
    || !!e.aiToolsV2.copywritingOther
    || !!e.aiToolsV2.imageOther
    || !!e.aiToolsV2.videoOther,
  );

  const formLinkRule = form.category ? resolveLinkRule(form.category) : { mode: 'none' as const, types: [] as LinkProjectType[] };
  const formMissingRelated = isRelationRequired(formLinkRule.mode) && !form.relatedId;
  const outputRequired = !!form.category && dynamicTypes.some(t => t.id === form.category && t.outputRequired);
  const outputTypeOptions = useMemo(() => {
    const active = outputTypeRows.filter((type) => type.isActive).map((type) => type.label);
    const base = outputTypeRows.length > 0 ? active : [...DAY_REPORT_OUTPUT_TYPES];
    const current = form.output.type;
    if (current && !base.includes(current)) return [current, ...base];
    return base;
  }, [outputTypeRows, form.output.type]);
  const outputCorePartial = !outputRequired && dayReportOutputCoreIsPartial(form.output);
  const outputCoreMissing = outputRequired && !dayReportOutputCoreIsComplete(form.output);
  const outputCoreBlocked = outputCorePartial || outputCoreMissing;
  const workloadMissing = form.progressLevel == null || form.workUrgency == null;
  const canSaveTask = !!form.category && form.hours > 0 && !formMissingRelated && !outputCoreBlocked && !workloadMissing && !!existingReportId && !isSavingTask && !isLoadingExisting && (!isReportComplete || !!editingEntryId) && (!hoursExceedTarget || !!editingEntryId);

  const updateForm = <K extends keyof ReportFormEntry>(field: K, value: ReportFormEntry[K]) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  const fillForm = (next: ReportFormEntry) => {
    setEditingEntryId(null);
    setForm(next);
    setFormError(null);
  };

  const buildEntryPayload = (entry: ReportFormEntry, files: DayReportOutputFile[], sortOrder: number) => {
    const linkMode = resolveLinkRule(entry.category).mode;
    const hasRelation = linkMode !== 'none';
    const aiUsed = entry.aiToolsV2.copywriting.length > 0
      || entry.aiToolsV2.image.length > 0
      || entry.aiToolsV2.video.length > 0
      || !!entry.aiToolsV2.copywritingOther
      || !!entry.aiToolsV2.imageOther
      || !!entry.aiToolsV2.videoOther;
    return {
      category: entry.category,
      related_id: hasRelation ? (entry.relatedId || null) : null,
      related_name: hasRelation ? (entry.relatedName || null) : null,
      title: entry.title || '',
      hours: entry.hours,
      output: serializeDayReportOutput({ ...entry.output, files }),
      progress_level: entry.progressLevel,
      work_urgency: entry.workUrgency,
      is_ai_assisted: aiUsed,
      ai_tools: entry.aiTools.length > 0 ? entry.aiTools : null,
      ai_tools_v2: aiUsed ? entry.aiToolsV2 : null,
      sort_order: sortOrder,
    };
  };

  const uploadFormFiles = async (reportId: string): Promise<DayReportOutputFile[]> => {
    const files = form.outputFiles || [];
    if (files.length === 0) return [];
    const uploaded: DayReportOutputFile[] = [];
    for (const file of files) {
      const mime = dayReportOutputFileMime(file);
      if (!mime) throw new Error(`${file.name} 格式不支援`);
      const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
      const path = `${reportId}/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from('day-report-images').upload(path, file, {
        upsert: false,
        contentType: mime,
      });
      if (error) throw new Error(`${file.name} 上傳失敗：${error.message}`);
      const { data: urlData } = supabase.storage.from('day-report-images').getPublicUrl(path);
      if (!urlData?.publicUrl) throw new Error(`${file.name} 上傳失敗`);
      uploaded.push({ name: file.name, url: urlData.publicUrl, path, mime });
    }
    return uploaded;
  };

  const refreshSavedEntries = async (reportId: string) => {
    const next = await loadEntries(reportId);
    setSavedEntries(next);
    await retotalReport(reportId, next);
    void loadRecentFrequentItems();
  };

  const handleSaveTask = async () => {
    if (!currentStaffId || !existingReportId) {
      setFormError('無法識別當前用戶或當日匯報，請重新選擇日期。');
      return;
    }
    if (isReportComplete && !editingEntryId) {
      setFormError('工作匯報已完成，無法再新增任務。');
      return;
    }
    if (hoursExceedTarget && !editingEntryId) {
      setFormError('已超出目標工時，無法再新增任務。');
      return;
    }
    if (!form.category || !(form.hours > 0)) {
      setFormError('請選擇工作類別並填寫工時。');
      return;
    }
    if (formMissingRelated) {
      setFormError('請選擇關聯項目。');
      return;
    }
    if (outputRequired && !dayReportOutputCoreIsComplete(form.output)) {
      setFormError('此工作類型必須填寫成果類型、成果數量及成果狀態。');
      return;
    }
    if (dayReportOutputCoreIsPartial(form.output)) {
      setFormError('成果類型、成果數量、成果狀態須全部填寫。');
      return;
    }
    if (form.progressLevel == null || form.workUrgency == null) {
      setFormError('請選擇項目進度程度及工作迫切性。');
      return;
    }
    const question = questionText.trim();
    const questionRecipient = questionStaffOptions.find((staff) => staff.id === questionStaffId) ?? null;
    if ((question.length > 0) !== Boolean(questionRecipient)) {
      setFormError(question ? '請選擇要接收疑問的同事。' : '請填寫疑問內容。');
      return;
    }

    setIsSavingTask(true);
    setFormError(null);
    try {
      if (question && questionRecipient) {
        const asker = questionStaffOptions.find((staff) => staff.id === currentStaffId);
        const askerName = currentStaffName.trim() || asker?.name || '同事';
        const askerEmail = asker?.email || '';
        const workTitle = form.title.trim();
        const relatedName = form.relatedName.trim();
        const fingerprint = [
          selectedDate,
          questionRecipient.id,
          questionRecipient.email,
          askerName,
          askerEmail,
          question,
          workTitle,
          relatedName,
        ].join('\u0001');
        if (questionEmailFingerprintRef.current !== fingerprint || !questionEmailKeyRef.current) {
          questionEmailFingerprintRef.current = fingerprint;
          questionEmailKeyRef.current = `day-report-question/${currentStaffId}/${selectedDate}/${crypto.randomUUID()}`;
        }
        const mail = buildDayReportQuestionEmail({
          askerName,
          askerEmail,
          reportDate: selectedDate,
          question,
          workTitle,
          relatedName,
        });
        try {
          const targets = await resolveClientNotificationTargets('day-report-question', [questionRecipient.email]);
          if (targets.skip) throw new Error(targets.reason === 'disabled' ? '日報疑問電郵已停用' : '沒有收件人');
          await sendEmail({
            to: targets.to,
            cc: targets.cc,
            bcc: targets.bcc,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            replyTo: askerEmail || undefined,
            idempotencyKey: questionEmailKeyRef.current,
          });
        } catch (err) {
          const detail = err instanceof Error ? err.message : '請重試';
          throw new Error(`疑問電郵未能寄出：${detail}`);
        }
      }
      const resolved = await resolveImportedAsanaDayReportTarget(form.relatedId, form.relatedName);
      if (resolved.retargeted) {
        toast.info('此 Asana 項目已成為客戶項目，工時將記入該客戶項目');
      }
      const entryForSave = resolved.retargeted
        ? { ...form, relatedId: resolved.relatedId, relatedName: resolved.relatedName }
        : form;
      const uploaded = await uploadFormFiles(existingReportId);
      const files = [...form.output.files, ...uploaded];
      if (editingEntryId) {
        const current = savedEntries.find(e => e.id === editingEntryId);
        const { error } = await supabase
          .from('day_report_entries')
          .update(buildEntryPayload(entryForSave, files, current?.sortOrder ?? 0))
          .eq('id', editingEntryId)
          .eq('day_report_id', existingReportId);
        if (error) throw new Error(error.message);
      } else {
        const nextOrder = savedEntries.reduce((max, e) => Math.max(max, e.sortOrder), -1) + 1;
        const { error } = await supabase
          .from('day_report_entries')
          .insert({
            day_report_id: existingReportId,
            staff_id: currentStaffId,
            ...buildEntryPayload(entryForSave, files, nextOrder),
          });
        if (error) throw new Error(error.message);
      }
      await refreshSavedEntries(existingReportId);
      if (question && questionRecipient) toast.success(`已把疑問寄給 ${questionRecipient.name}`);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '儲存任務失敗，請重試。');
    } finally {
      setIsSavingTask(false);
    }
  };

  const handleEditEntry = (entry: SavedEntry) => {
    setEditingEntryId(entry.id);
    setForm(savedToForm(entry));
    setFormError(null);
  };

  const handleDeleteEntry = async (entry: SavedEntry) => {
    if (!existingReportId) return;
    if (!(await appConfirm(`確定刪除「${entry.title || '未命名任務'}」？`))) return;
    setIsDeletingEntryId(entry.id);
    setFormError(null);
    try {
      const { error } = await supabase
        .from('day_report_entries')
        .delete()
        .eq('id', entry.id)
        .eq('day_report_id', existingReportId);
      if (error) throw new Error(error.message);
      if (editingEntryId === entry.id) resetForm();
      await refreshSavedEntries(existingReportId);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '刪除任務失敗，請重試。');
    } finally {
      setIsDeletingEntryId(null);
    }
  };

  const hoursSaveSeqRef = useRef(0);
  const handleUpdateTargetHours = useCallback(async () => {
    if (readOnly || !existingReportId) return;
    if (hoursPreset === 'custom' && !(targetHours > 0)) return;
    const seq = ++hoursSaveSeqRef.current;
    setIsUpdatingHours(true);
    setFormError(null);
    try {
      const { error } = await supabase
        .from('day_reports')
        .update({
          target_hours: targetHours,
          is_leave: isDayOff,
          is_half_day: hoursPreset === 'half',
          ot_hours: isDayOff ? 0 : Math.max(0, totalHours - fullDayHours),
          status: 'submitted',
        })
        .eq('id', existingReportId);
      if (error) throw new Error(error.message);
      if (seq !== hoursSaveSeqRef.current) return;
      setSavedTargetHours(targetHours);
      setSavedHoursPreset(hoursPreset);
      currentReportRef.current = {
        ...currentReportRef.current,
        isLeave: isDayOff,
      };
      upsertLocalDbReport({
        id: existingReportId,
        total_hours: totalHours,
        target_hours: targetHours,
        office_location: office,
        status: 'submitted',
        is_leave: isDayOff,
        is_half_day: hoursPreset === 'half',
      }, selectedDate, totalHours);
      await loadDbReports({ silent: true });
    } catch (err) {
      if (seq !== hoursSaveSeqRef.current) return;
      setFormError(err instanceof Error ? err.message : '更新目標工時失敗，請重試。');
    } finally {
      if (seq === hoursSaveSeqRef.current) setIsUpdatingHours(false);
    }
  }, [
    existingReportId,
    fullDayHours,
    hoursPreset,
    isDayOff,
    loadDbReports,
    office,
    readOnly,
    selectedDate,
    targetHours,
    totalHours,
    upsertLocalDbReport,
  ]);

  useEffect(() => {
    if (readOnly || !existingReportId || isLoadingExisting || !targetHoursDirty) return;
    if (hoursPreset === 'custom' && !(targetHours > 0)) return;
    const delay = hoursPreset === 'custom' ? 450 : 80;
    const timer = window.setTimeout(() => {
      void handleUpdateTargetHours();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    existingReportId,
    handleUpdateTargetHours,
    hoursPreset,
    isLoadingExisting,
    readOnly,
    targetHours,
    targetHoursDirty,
  ]);

  const switchOffice = async (next: OfficeLocation) => {
    if (readOnly) return;
    setOffice(next);
    if (hoursPreset === 'full') setTargetHours(getFullDayHours(next));
    else if (hoursPreset === 'half') setTargetHours(getHalfDayHours(next));
    if (!existingReportId) return;
    const { error } = await supabase
      .from('day_reports')
      .update({
        office_location: next,
      })
      .eq('id', existingReportId);
    if (error) {
      setFormError(error.message);
    }
  };

  const handleDeleteReport = async () => {
    if (!existingReportId || !currentStaffId || isTodaySelected) return;
    const dateLabel = formatDateFull(selectedDate);
    if (!(await appConfirm(`確定要刪除 ${dateLabel} 的整份匯報嗎？\n此日期內的所有任務記錄將一併刪除，而且無法復原。`))) {
      return;
    }
    setIsDeleting(true);
    setFormError(null);
    try {
      const { error } = await supabase
        .from('day_reports')
        .delete()
        .eq('id', existingReportId)
        .eq('staff_id', currentStaffId);
      if (error) throw new Error(error.message);
      skipEnsureKeyRef.current = `${currentStaffId}:${selectedDate}`;
      currentReportRef.current = {
        id: null,
        staffId: currentStaffId,
        date: selectedDate,
        isLeave: false,
      };
      setExistingReportId(null);
      setSavedEntries([]);
      resetForm();
      applyHoursPreset('full', office);
      setSavedTargetHours(getFullDayHours(office));
      setSavedHoursPreset('full');
      setDbReports((prev) => prev.filter((r) => r.id !== existingReportId));
      await loadDbReports({ silent: true });
      void loadRecentFrequentItems();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '刪除匯報失敗，請重試。');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleOutputFileSelect = (files: FileList | null) => {
    if (!files) return;
    const existing = form.outputFiles || [];
    const kept = form.output.files.length;
    const room = MAX_DAY_REPORT_OUTPUT_FILES - kept - existing.length;
    const errors: string[] = [];
    const valid: File[] = [];
    for (const file of Array.from(files)) {
      if (!dayReportOutputFileMime(file)) {
        errors.push(`${file.name} 格式不支援（只接受圖片、PDF、Word）`);
        continue;
      }
      if (file.size > MAX_DAY_REPORT_OUTPUT_FILE_MB * 1024 * 1024) {
        errors.push(`${file.name} 超過 ${MAX_DAY_REPORT_OUTPUT_FILE_MB}MB`);
        continue;
      }
      if (valid.length >= room) {
        errors.push(`最多 ${MAX_DAY_REPORT_OUTPUT_FILES} 個檔案`);
        break;
      }
      valid.push(file);
    }
    if (valid.length > 0) updateForm('outputFiles', [...existing, ...valid]);
    if (errors.length) setFormError(errors.join('；'));
  };

  type WeekDateCard = {
    date: string;
    label: string;
    isToday: boolean;
    isFuture: boolean;
    isSat: boolean;
    isSun: boolean;
    fillStatus: DayReportCompletionStatus;
    reportedHours: number;
    requiredHours: number;
  };

  const buildWeekDateCard = useCallback((dateStr: string): WeekDateCard => {
    const d = parseLocalDateStr(dateStr);
    const dbReport = dbReports.find(r => (r.report_date ? r.report_date.substring(0, 10) : '') === dateStr);
    return {
      date: dateStr,
      label: formatDateShort(dateStr),
      isToday: dateStr === todayStr,
      isFuture: dateStr > todayStr,
      isSat: isSaturday(dateStr),
      isSun: d.getDay() === 0,
      fillStatus: dbReport?.fillStatus ?? 'missing',
      reportedHours: dbReport ? dbReport.entryHours : 0,
      requiredHours: dbReport ? getRequiredDayHours(dbReport) : 0,
    };
  }, [dbReports, todayStr]);

  const laterWeekDates = useMemo(() => weekWindow.later.dates.map(buildWeekDateCard), [weekWindow.later.dates, buildWeekDateCard]);
  const earlierWeekDates = useMemo(() => weekWindow.earlier.dates.map(buildWeekDateCard), [weekWindow.earlier.dates, buildWeekDateCard]);
  const availableDates = useMemo(() => [...earlierWeekDates, ...laterWeekDates], [laterWeekDates, earlierWeekDates]);
  const weekPickerRange = useMemo(() => ({
    from: parseLocalDateStr(weekWindow.windowStart),
    to: parseLocalDateStr(weekWindow.windowEnd),
  }), [weekWindow.windowStart, weekWindow.windowEnd]);

  const shiftWeekWindow = useCallback((dir: -1 | 1) => {
    const nextSunday = addCalendarDays(parseLocalDateStr(laterWeekSunday), dir * 7);
    setLaterWeekSunday(toLocalDateStr(nextSunday));
  }, [laterWeekSunday]);

  const resetToCurrentWeeks = useCallback(() => {
    setLaterWeekSunday(currentWeekSunday);
    setWeekPickerOpen(false);
  }, [currentWeekSunday]);

  const applyWeekFromDate = useCallback((date: Date) => {
    setLaterWeekSunday(toLocalDateStr(startOfWeekSunday(date)));
    setWeekPickerOpen(false);
  }, []);

  const renderDateCard = (d: WeekDateCard) => {
    const isWorkday = !d.isSun;
    const needsReport = isWorkday && !d.isSat && !d.isFuture;
    const isComplete = d.fillStatus === 'complete';
    const isIncomplete = d.fillStatus === 'incomplete';
    const isMissing = needsReport && d.fillStatus === 'missing' && !isLoadingDbReports;
    return (
      <button
        key={d.date}
        type="button"
        onClick={() => selectDate(d.date)}
        className={cn(
          'px-1.5 py-2 rounded-lg border text-[13px] font-medium transition-all relative flex flex-col items-center gap-1',
          selectedDate === d.date
            ? isIncomplete
              ? 'bg-amber-50 border-amber-400 text-amber-800 shadow-sm ring-2 ring-amber-200'
              : 'bg-teal-50 border-teal-400 text-teal-800 shadow-sm ring-2 ring-teal-200'
            : isComplete
              ? 'bg-teal-50/50 border-teal-200 text-teal-700'
              : isIncomplete
                ? 'bg-amber-50/50 border-amber-200 text-amber-700'
                : d.isSun
                  ? 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                  : d.isSat
                    ? 'bg-amber-50/30 border-amber-200 text-amber-600 hover:bg-amber-50'
                    : isMissing
                      ? 'bg-rose-50/40 border-rose-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300'
                      : 'bg-white border-border hover:border-teal-300 hover:bg-teal-50/30',
        )}
      >
        <span className={cn('text-[13px]', d.isToday && 'font-bold')}>{d.label}</span>
        <div className="flex items-center gap-0.5 flex-wrap justify-center min-h-[18px]">
          {d.isToday && <span className="text-[12px] px-1 py-0 rounded bg-teal-100 text-teal-700 font-semibold">今天</span>}
          {d.isFuture && <span className="text-[12px] px-1 py-0 rounded bg-sky-100 text-sky-700">未來</span>}
          {d.isSat && <span className="text-[12px] px-1 py-0 rounded bg-amber-100 text-amber-600">六</span>}
          {d.isSun && <span className="text-[12px] px-1 py-0 rounded bg-gray-100 text-gray-500">日</span>}
        </div>
        {isComplete ? (
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-[15px] font-bold text-teal-600">{d.reportedHours}h</span>
            <span className="text-[12px] px-1.5 py-0 rounded-full font-medium bg-teal-100 text-teal-700">✓ 已完成</span>
          </div>
        ) : isIncomplete ? (
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-[15px] font-bold text-amber-600">
              {d.reportedHours}h{d.requiredHours > 0 ? `/${d.requiredHours}h` : ''}
            </span>
            <span className="text-[12px] px-1.5 py-0 rounded-full font-medium bg-amber-100 text-amber-700">未完成</span>
          </div>
        ) : isLoadingDbReports ? (
          <span className="text-[12px] text-muted-foreground">...</span>
        ) : isMissing ? (
          <span className="text-[12px] text-rose-500 font-medium">未匯報</span>
        ) : (
          <span className="text-[12px] min-h-[15px]">&nbsp;</span>
        )}
      </button>
    );
  };

  const completedDays = availableDates.filter(d => d.fillStatus === 'complete');
  const incompleteDays = availableDates.filter(d => d.fillStatus === 'incomplete');
  const workdays = availableDates.filter(d => !d.isSun && !d.isSat && !d.isFuture);
  const missingDays = workdays.filter(d => d.fillStatus === 'missing');
  const totalReportedHours = [...completedDays, ...incompleteDays].reduce((s, d) => s + d.reportedHours, 0);

  return (
    <div className="space-y-4">
      {readOnly && (
        <div className="px-4 py-2.5 rounded-lg border border-sky-200 bg-sky-50 text-[13px] text-sky-800">
          正在查看 <strong>{currentStaffName || '此同事'}</strong> 在 {formatDateFull(selectedDate)} 的匯報。
        </div>
      )}
      <div className="bg-gradient-to-r from-teal-50/80 to-white rounded-lg border border-teal-100 px-5 py-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <MapPin size={14} className="text-teal-600" />
              <span className="text-[14px] font-semibold text-teal-700">辦公室：</span>
              {readOnly ? (
                <span className="text-[14px] font-medium text-teal-800">
                  {office === 'hk' ? '🇭🇰 香港' : '🇨🇳 深圳'}
                </span>
              ) : (
              <div className="flex items-center gap-0.5 p-0.5 bg-teal-100/60 rounded-md">
                <button
                  type="button"
                  onClick={() => void switchOffice('hk')}
                  className={cn('px-3 py-1.5 rounded text-[14px] font-medium transition-all', office === 'hk' ? 'bg-white shadow-sm text-teal-800' : 'text-teal-600 hover:text-teal-800')}
                >
                  🇭🇰 香港
                </button>
                <button
                  type="button"
                  onClick={() => void switchOffice('sz')}
                  className={cn('px-3 py-1.5 rounded text-[14px] font-medium transition-all', office === 'sz' ? 'bg-white shadow-sm text-teal-800' : 'text-teal-600 hover:text-teal-800')}
                >
                  🇨🇳 深圳
                </button>
              </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <FileText size={14} className="text-teal-600" />
              <span className="text-[14px] font-semibold text-teal-700">📝 工作匯報</span>
            </div>
          </div>
        </div>
        <p className="text-[13px] text-teal-600/70 mt-2">
          {office === 'hk' ? '🇭🇰 香港辦公室' : '🇨🇳 深圳辦公室'} ·
          {readOnly
            ? '可按週切換，查看此同事各日匯報'
            : '可按週瀏覽並補交未匯報的工作日（含週六加班），亦可點選未來日期預先填寫'}
        </p>
      </div>

      <div className="space-y-3">
        <div className="bg-white rounded-lg border border-border/60 px-4 py-3">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <CalendarDays size={14} className="text-teal-600" />
            <span className="text-[14px] font-bold text-foreground">選擇匯報日期</span>
            <span className="text-[13px] text-muted-foreground">（本週與上週 · 週日至週六）</span>
            <div className="ml-auto flex items-center gap-3 text-[13px] text-muted-foreground">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-teal-500 inline-block" /> 已完成</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500 inline-block" /> 未完成</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-400 inline-block" /> 未匯報</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-300 inline-block" /> 假日/週末</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 mb-3">
            <button type="button" onClick={() => shiftWeekWindow(-1)} className="p-1.5 rounded-md hover:bg-muted text-muted-foreground" aria-label="上一週">
              <ChevronLeft size={16} />
            </button>
            <Popover open={weekPickerOpen} onOpenChange={setWeekPickerOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium min-w-[200px] justify-center px-2.5 py-1.5 rounded-md border border-teal-200 bg-teal-50/40 text-teal-800 hover:bg-teal-50 transition-colors"
                >
                  <Calendar size={14} className="text-teal-600" />
                  {formatWeekRangeLabel(weekWindow.windowStart, weekWindow.windowEnd)}
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start" onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
                <div className="px-3 pt-3 pb-1">
                  <p className="text-[12px] font-medium text-[#0d1a2d]">選擇週範圍</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">週日–週六 · 點選任一日期即可跳至該週並開始填寫（含未來日期）</p>
                </div>
                <DayPickerCalendar
                  mode="single"
                  required
                  weekStartsOn={0}
                  numberOfMonths={2}
                  selected={parseLocalDateStr(weekWindow.later.end)}
                  onDayClick={(date) => {
                    applyWeekFromDate(date);
                    selectDate(toLocalDateStr(date));
                  }}
                  defaultMonth={parseLocalDateStr(weekWindow.windowStart)}
                  modifiers={{ weekRange: weekPickerRange }}
                  modifiersClassNames={{ weekRange: 'bg-teal-100 text-teal-900' }}
                />
                <div className="flex items-center justify-between gap-2 px-3 pb-3">
                  <button type="button" className="text-[12px] text-teal-700 hover:underline" onClick={resetToCurrentWeeks}>重設為本週及上週</button>
                  <button type="button" className="text-[12px] text-muted-foreground hover:text-[#0d1a2d]" onClick={() => setWeekPickerOpen(false)}>關閉</button>
                </div>
              </PopoverContent>
            </Popover>
            <button
              type="button"
              onClick={() => shiftWeekWindow(1)}
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground"
              aria-label="下一週"
            >
              <ChevronRight size={16} />
            </button>
            {!isCurrentWeekWindow && (
              <button type="button" onClick={resetToCurrentWeeks} className="text-[12px] text-teal-700 hover:underline">回到本週</button>
            )}
          </div>

          <div className="grid grid-cols-[3.5rem_1fr] gap-x-2 gap-y-2 mb-2 items-start">
            <span />
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] text-muted-foreground">
              {['日', '一', '二', '三', '四', '五', '六'].map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="pt-1 leading-tight">
              <div className="text-[12px] font-semibold text-muted-foreground">{isCurrentWeekWindow ? '上週' : '前週'}</div>
              <div className="text-[10px] text-muted-foreground">{formatCompactWeekLabel(weekWindow.earlier.start, weekWindow.earlier.end)}</div>
            </div>
            <div className={cn('grid grid-cols-7 gap-1.5', isLoadingDbReports && 'opacity-50 pointer-events-none')}>
              {earlierWeekDates.map(renderDateCard)}
            </div>
            <div className="pt-1 leading-tight">
              <div className="text-[12px] font-semibold text-teal-700">{isCurrentWeekWindow ? '本週' : '該週'}</div>
              <div className="text-[10px] text-muted-foreground">{formatCompactWeekLabel(weekWindow.later.start, weekWindow.later.end)}</div>
            </div>
            <div className={cn('grid grid-cols-7 gap-1.5', isLoadingDbReports && 'opacity-50 pointer-events-none')}>
              {laterWeekDates.map(renderDateCard)}
            </div>
          </div>

          {isLoadingDbReports && (
            <div className="flex items-center justify-center py-2">
              <Loader2 size={16} className="animate-spin text-teal-600 mr-2" />
              <span className="text-[14px] text-muted-foreground">載入匯報狀態...</span>
            </div>
          )}

          <div className="flex items-center gap-4 mt-2 pt-2 border-t border-border/30 text-[13px]">
            <span className="text-muted-foreground">
              兩週完成率：<strong className="text-teal-700">{completedDays.filter(d => workdays.some(w => w.date === d.date)).length}/{workdays.length}</strong> 工作日
            </span>
            <span className="text-muted-foreground">
              累計：<strong className="text-teal-700">{totalReportedHours}h</strong>
            </span>
            <span className="text-muted-foreground">
              已完成：<strong className="text-teal-700">{completedDays.length}</strong>
            </span>
            {incompleteDays.length > 0 && (
              <span className="text-amber-600 font-medium">{incompleteDays.length} 天未完成</span>
            )}
            {missingDays.length > 0 && (
              <span className="text-rose-500 font-medium">⚠️ {missingDays.length} 天未匯報</span>
            )}
          </div>

          {isFutureSelected && (
            <div className="mt-2.5 px-3 py-2 rounded-md text-[14px] font-medium flex items-center gap-2 bg-sky-50 text-sky-700 border border-sky-200">
              <Calendar size={12} />
              {formatDateShort(selectedDate)} 尚未到，可預先填寫此日匯報
            </div>
          )}
          {(selectedDateIsSat || selectedDateIsSun) && (
            <div className={cn(
              'mt-2.5 px-3 py-2 rounded-md text-[14px] font-medium flex items-center gap-2',
              selectedDateIsSun ? 'bg-gray-50 text-gray-600 border border-gray-200' :
                'bg-amber-50 text-amber-700 border border-amber-200',
            )}>
              <AlertTriangle size={12} />
              {selectedDateIsSat && `${formatDateShort(selectedDate)} 為星期六，此日工作可如常匯報（無最低工時要求）`}
              {selectedDateIsSun && `${formatDateShort(selectedDate)} 為星期日，此日工作全部計為加班（OT）`}
            </div>
          )}
        </div>

        <div className="bg-white rounded-lg border border-border/60 px-4 py-3">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <Check size={14} className="text-teal-600" />
              <span className="text-[14px] font-bold text-foreground">當日任務</span>
              <span className="text-[13px] text-muted-foreground">{formatDateShort(selectedDate)}</span>
            </div>
            {savedEntries.length > 0 && (
              <span className="text-[13px] text-teal-700 font-medium">{savedEntries.length} 項 · {totalHours}h</span>
            )}
          </div>
          {isLoadingExisting ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 size={18} className="animate-spin text-teal-600 mr-2" />
              <span className="text-[14px] text-muted-foreground">載入當日任務...</span>
            </div>
          ) : !existingReportId ? (
            <p className="text-[13px] text-muted-foreground py-6 text-center">
              {readOnly ? '此日尚未提交匯報' : '此日沒有匯報記錄。再點一次日期即可重新建立。'}
            </p>
          ) : savedEntries.length === 0 ? (
            <p className="text-[13px] text-muted-foreground py-6 text-center">
              {readOnly ? '此日尚未填寫工作項目' : '此日尚未新增任務'}
            </p>
          ) : (
            <div className="space-y-2">
              {savedEntries.map((entry) => {
                const config = categoryLookup[entry.category] || {
                  bg: 'bg-gray-50',
                  color: 'text-gray-600',
                  icon: '📋',
                  label: entry.category,
                };
                const editing = editingEntryId === entry.id;
                const workloadSummary = dayReportWorkloadSummary(entry.progressLevel, entry.workUrgency);
                return (
                  <div
                    key={entry.id}
                    className={cn(
                      'flex items-start gap-3 px-3 py-2.5 rounded-lg border',
                      editing ? 'border-teal-300 bg-teal-50/40' : 'border-border/60 bg-white',
                    )}
                  >
                    <span className={cn('text-[12px] px-1.5 py-0.5 rounded shrink-0 mt-0.5', config.bg, config.color)}>
                      {config.icon} {config.label}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-[14px] font-medium text-foreground truncate">
                        {entry.relatedName || '—'} · {entry.hours}h
                      </p>
                      <p className="text-[12px] text-muted-foreground truncate">{entry.title || '未命名任務'}</p>
                      <DayReportOutputSummary value={entry.output} variant="inline" />
                      {workloadSummary && (
                        <p className="text-[12px] text-muted-foreground truncate">{workloadSummary}</p>
                      )}
                    </div>
                    {!readOnly && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditEntry(entry)}
                        className="flex items-center gap-1 px-2 py-1 rounded-md text-[13px] text-teal-700 hover:bg-teal-50"
                      >
                        <Pencil size={12} /> 編輯
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        disabled={isDeletingEntryId === entry.id}
                        className="flex items-center gap-1 px-2 py-1 rounded-md text-[13px] text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {isDeletingEntryId === entry.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                        刪除
                      </button>
                    </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {recentFrequentItems.length > 0 && (
          <div className="bg-white rounded-lg border border-border/60 px-4 py-3">
            <div className="flex items-center gap-2 mb-2.5">
              <Sparkles size={14} className="text-amber-500" />
              <span className="text-[14px] font-bold text-foreground">常用匯報項目</span>
              <span className="text-[13px] text-muted-foreground">（根據你的歷史匯報自動推薦，點擊填入下方表單）</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {recentFrequentItems.map((item) => {
                const config = categoryLookup[item.category] || {
                  bg: 'bg-gray-50',
                  color: 'text-gray-600',
                  icon: '📋',
                  label: item.category,
                };
                const systemLabel = item.relatedName?.trim() ? item.relatedName : 'N/A';
                const isNoRelation = resolveLinkRule(item.category).mode === 'none' || systemLabel === 'N/A';
                return (
                  <button
                    key={`${item.relatedId || 'none'}__${item.category}`}
                    type="button"
                    onClick={() => {
                      const relatedId = isNoRelation ? '' : item.relatedId;
                      const relatedName = isNoRelation ? '' : item.relatedName;
                      fillForm({
                        ...createBlankForm(),
                        category: item.category,
                        relatedId,
                        relatedName,
                        title: relatedName,
                        hours: Math.round((item.totalHours / item.count) * 2) / 2,
                      });
                    }}
                    className="flex items-start gap-2 px-3 py-2.5 rounded-lg border text-left transition-all hover:shadow-sm hover:scale-[1.01] bg-white border-border/60 hover:border-teal-300 hover:bg-teal-50/20"
                  >
                    <span className={cn('text-[12px] px-1.5 py-0.5 rounded shrink-0 mt-0.5', config.bg, config.color)}>{config.icon}</span>
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-medium text-foreground truncate">{config.label}</div>
                      <div className="text-[12px] text-muted-foreground truncate">{systemLabel} · {item.count}次 · {item.totalHours}h</div>
                    </div>
                    <Plus size={12} className="text-teal-500 shrink-0 mt-1" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-border/60 shrink-0">
              <span className="text-[14px] font-medium text-muted-foreground">{formatDateShort(selectedDate)}</span>
              {selectedDateIsSun && <span className="text-[12px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-medium">OT 日</span>}
              {selectedDateIsSat && <span className="text-[12px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-600 font-medium">星期六</span>}
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-rose-50 border-2 border-rose-300 flex-wrap min-w-0">
              <span className="text-[13px] font-semibold text-rose-700 shrink-0">目標工時：</span>
              {readOnly ? (
                <span className="text-[13px] font-medium text-rose-800">
                  {isDayOff ? '放假 (0h)' : `${targetHours}h`}
                </span>
              ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                {([
                  { id: 'full' as const, label: `全日 (${fullDayHours === 7.5 ? '7.5' : '8'}h)` },
                  { id: 'half' as const, label: `半日 (${halfDayHours}h)` },
                  { id: 'custom' as const, label: '自訂工作時數' },
                  { id: 'off' as const, label: '放假 (0h)' },
                ]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyHoursPreset(opt.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[13px] font-medium border transition-all',
                      hoursPreset === opt.id
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
                {hoursPreset === 'custom' && (
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="16"
                    value={targetHours || ''}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setHoursPreset('custom');
                      setTargetHours(isNaN(val) ? 0 : Math.round(val * 2) / 2);
                    }}
                    className="w-16 px-2 py-1 border border-rose-200 rounded-md text-[13px] bg-white"
                  />
                )}
                {isUpdatingHours && (
                  <span className="inline-flex items-center gap-1 text-[12px] text-rose-500">
                    <Loader2 size={12} className="animate-spin" />
                    儲存中
                  </span>
                )}
              </div>
              )}
            </div>

            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white border border-border/60">
              <span className="text-[13px] text-muted-foreground">已填</span>
              <span className={cn(
                'text-[16px] font-bold',
                hoursMatch || isDayOff ? 'text-teal-600' :
                  totalHours > 0 ? 'text-rose-500' : 'text-gray-400',
              )}>
                {totalHours}h
                {!isDayOff && (isOT || (selectedDateIsSun && totalHours > 0)) && (
                  <span className="text-[13px] font-normal ml-1">
                    OT {selectedDateIsSun ? `+${totalHours}h` : `+${otHours}h`}
                  </span>
                )}
              </span>
              {!isDayOff && (
                <div className="w-24 h-2.5 bg-muted rounded-full overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      hoursMatch ? 'bg-teal-500' :
                        selectedDateIsSun ? 'bg-amber-500' :
                          isOT ? 'bg-amber-500' :
                            totalHours >= targetHours ? 'bg-teal-500' : 'bg-rose-400',
                    )}
                    style={{ width: `${Math.min((totalHours / Math.max(targetHours, 1)) * 100, 100)}%` }}
                  />
                </div>
              )}
              {!isDayOff && !hoursMatch && totalHours > 0 && (
                <span className="text-[13px] text-rose-500 font-medium">
                  {totalHours < targetHours ? `差 ${(targetHours - totalHours).toFixed(1)}h` : `超出 ${(totalHours - targetHours).toFixed(1)}h`}
                </span>
              )}
              {isDayOff && <span className="text-[13px] text-slate-600 font-medium">放假日</span>}
              {aiUsedInEntries && (
                <span className="flex items-center gap-1 text-[13px] px-2 py-1 rounded-full bg-purple-50 text-purple-700 font-medium">
                  <Bot size={11} /> AI 輔助
                </span>
              )}
            </div>

            {existingReportId && !isTodaySelected && !readOnly && (
              <button
                type="button"
                onClick={() => void handleDeleteReport()}
                disabled={isDeleting}
                title="刪除整份匯報"
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2 rounded-lg border text-[14px] font-medium transition-all',
                  isDeleting
                    ? 'bg-gray-50 text-gray-400 border-gray-200 cursor-not-allowed'
                    : 'bg-white text-rose-600 border-rose-300 hover:bg-rose-50 hover:border-rose-400',
                )}
              >
                {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {isDeleting ? '刪除中...' : '刪除匯報'}
              </button>
            )}
          </div>

          {!readOnly && (
          <>
          <div className="bg-white rounded-lg border border-border/60 px-4 py-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="flex items-center gap-1 text-[14px] font-medium text-muted-foreground shrink-0">
                <Zap size={11} className="text-amber-500" />快速填入：
              </span>
              {QUICK_TEMPLATES.map((tpl, idx) => {
                const config = categoryLookup[tpl.category];
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => fillForm({
                      ...createBlankForm(),
                      category: tpl.category,
                      relatedName: tpl.relatedName,
                      title: tpl.title,
                      hours: tpl.hours,
                    })}
                    className={cn(
                      'flex items-center gap-1 px-2.5 py-1.5 rounded-md border text-[14px] hover:shadow-sm transition-all',
                      config?.bg, config?.color, 'border-current/20 hover:scale-[1.02]',
                    )}
                  >
                    <span>{config?.icon}</span>
                    <span className="font-medium">{tpl.title}</span>
                    <span className="opacity-60">+</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 rounded-lg border border-border/60 bg-white shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <span className="flex items-center gap-2">
                {editingEntryId
                  ? <Pencil size={14} className="text-amber-500" />
                  : <Plus size={14} className="text-amber-500" />}
                <span className="text-[14px] font-bold text-foreground">任務記錄</span>
              </span>
              {editingEntryId && (
                <button type="button" onClick={resetForm} className="text-[13px] text-muted-foreground hover:text-foreground">
                  取消編輯
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5 mb-3">
              <div className="lg:col-span-2">
                <label className="text-[13px] font-semibold text-muted-foreground block mb-1">工作類別<RequiredMark /></label>
                <select
                  value={form.category}
                  onChange={(e) => {
                    const newCategory = e.target.value;
                    const nextRule = newCategory
                      ? resolveLinkRule(newCategory)
                      : { mode: 'none' as const, types: [] as LinkProjectType[] };
                    const allowedIds = new Set(getRelatedItems(nextRule).map(item => item.id));
                    setForm(prev => {
                      const keep = nextRule.mode !== 'none' && !!prev.relatedId && allowedIds.has(prev.relatedId);
                      return {
                        ...prev,
                        category: newCategory,
                        relatedId: keep ? prev.relatedId : '',
                        relatedName: keep ? prev.relatedName : '',
                      };
                    });
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-md text-[15px] bg-white focus:ring-2 focus:ring-teal-200 focus:border-teal-400 transition-all"
                >
                  <option value="">選擇類別...</option>
                  {(dynamicTypes.length > 0
                    ? dynamicTypes.filter(t => t.isActive)
                    : Object.entries(categoryConfig).map(([k, v]) => ({ id: k, icon: v.icon, label: v.label }))
                  ).map(t => (<option key={t.id} value={t.id}>{t.icon} {t.label}</option>))}
                </select>
              </div>
              <div className="md:col-span-2 lg:col-span-5">
                {(() => {
                  const required = isRelationRequired(formLinkRule.mode);
                  const typeNames = linkTypeNames(formLinkRule.types);
                  const label = formLinkRule.mode === 'optional' ? '關聯項目（選填）' : '關聯項目';
                  const placeholder = formLinkRule.mode === 'optional'
                    ? (typeNames ? `可選：搜尋${typeNames}...` : '可選：搜尋項目...')
                    : (typeNames ? `搜尋${typeNames}...` : '搜尋項目...');
                  return (
                    <>
                      <label className="text-[13px] font-semibold text-muted-foreground block mb-1">
                        {label}
                        {required ? <RequiredMark /> : null}
                      </label>
                      {formLinkRule.mode === 'none' ? (
                        <SearchableProjectSelect items={[]} value="" onChange={() => {}} disabled={true} />
                      ) : (
                        <SearchableProjectSelect
                          items={getRelatedItems(formLinkRule)}
                          value={form.relatedId}
                          onChange={(id, name) => {
                            setForm(prev => ({ ...prev, relatedId: id, relatedName: name }));
                          }}
                          disabled={!form.category}
                          placeholder={placeholder}
                          className={required && !form.relatedId ? 'border-amber-200 bg-amber-50/20' : undefined}
                        />
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="lg:col-span-1">
                <label className="text-[13px] font-semibold text-muted-foreground block mb-1">工時(h)<RequiredMark /></label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="12"
                  value={form.hours || ''}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    updateForm('hours', isNaN(val) ? 0 : Math.round(val * 2) / 2);
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-md text-[15px]"
                  placeholder="0"
                />
              </div>
            </div>
            <div className="mb-3">
              <label className="text-[13px] font-semibold text-muted-foreground block mb-1">工作內容<RequiredMark /></label>
              <textarea
                value={form.title}
                onChange={(e) => updateForm('title', e.target.value)}
                rows={3}
                className="w-full px-2.5 py-2 border border-border rounded-md text-[15px] resize-y leading-relaxed"
                placeholder="簡述工作內容...（可換行）"
              />
            </div>

            <div className="mb-3">
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[13px] font-semibold text-muted-foreground block mb-1">成果類型{outputRequired ? <RequiredMark /> : null}</label>
                <select
                  value={form.output.type}
                  onChange={(e) => {
                    const type = e.target.value as DayReportOutputType | '';
                    setForm((prev) => ({ ...prev, output: { ...prev.output, type } }));
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-md text-[15px] bg-white"
                >
                  <option value="">選擇類型</option>
                  {outputTypeOptions.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[13px] font-semibold text-muted-foreground block mb-1">成果數量{outputRequired ? <RequiredMark /> : null}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={form.output.quantity ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setForm((prev) => {
                      if (raw === '') return { ...prev, output: { ...prev.output, quantity: null } };
                      const quantity = Number(raw);
                      if (!Number.isInteger(quantity) || quantity < 0) return prev;
                      return { ...prev, output: { ...prev.output, quantity } };
                    });
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-md text-[15px]"
                  placeholder="0"
                />
              </div>
              <div>
                <label className="text-[13px] font-semibold text-muted-foreground block mb-1">成果狀態{outputRequired ? <RequiredMark /> : null}</label>
                <select
                  value={form.output.status}
                  onChange={(e) => {
                    const status = e.target.value as DayReportOutputStatus | '';
                    setForm((prev) => ({ ...prev, output: { ...prev.output, status } }));
                  }}
                  className="w-full px-2.5 py-2 border border-border rounded-md text-[15px] bg-white"
                >
                  <option value="">選擇狀態</option>
                  {DAY_REPORT_OUTPUT_STATUSES.map((status) => (
                    <option key={status} value={status}>{status}</option>
                  ))}
                </select>
              </div>
            </div>
            {outputCoreMissing && (
              <p className="mt-1.5 text-[12px] text-amber-700">此工作類型必須填寫成果類型、成果數量及成果狀態。成果證明仍可選填。</p>
            )}
            {outputCorePartial && (
              <p className="mt-1.5 text-[12px] text-amber-700">成果類型、成果數量、成果狀態須全部填寫。</p>
            )}
            </div>

            <div className="mb-3">
              <label className="text-[13px] font-semibold text-muted-foreground block mb-1">成果證明（選填）</label>
              <input
                ref={outputFileInputRef}
                type="file"
                accept={DAY_REPORT_OUTPUT_FILE_ACCEPT}
                multiple
                className="hidden"
                onChange={(e) => handleOutputFileSelect(e.target.files)}
                onClick={(e) => { (e.target as HTMLInputElement).value = ''; }}
              />
              <div
                className="flex items-center gap-2 px-2.5 py-2 border border-dashed border-border rounded-md cursor-pointer hover:bg-muted/30 transition-colors select-none bg-white"
                onClick={() => outputFileInputRef.current?.click()}
              >
                <Upload size={14} className="text-muted-foreground shrink-0" />
                <span className="text-[13px] text-muted-foreground">
                  上傳截圖、圖片、PDF 或 Word（每個 ≤{MAX_DAY_REPORT_OUTPUT_FILE_MB}MB，最多 {MAX_DAY_REPORT_OUTPUT_FILES} 個）
                </span>
                {(form.output.files.length + form.outputFiles.length) > 0 && (
                  <span className="ml-auto text-[12px] font-medium text-teal-600 shrink-0">
                    {form.output.files.length + form.outputFiles.length} / {MAX_DAY_REPORT_OUTPUT_FILES}
                  </span>
                )}
              </div>
              {(form.output.files.length > 0 || form.outputFiles.length > 0) && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {form.output.files.map((file, fileIdx) => (
                    <OutputProofChip
                      key={`saved-${file.url}-${fileIdx}`}
                      name={file.name}
                      mime={file.mime}
                      href={file.url}
                      onRemove={() => setForm((prev) => ({
                        ...prev,
                        output: {
                          ...prev.output,
                          files: prev.output.files.filter((_, i) => i !== fileIdx),
                        },
                      }))}
                    />
                  ))}
                  {form.outputFiles.map((file, fileIdx) => (
                    <OutputProofChip
                      key={`new-${file.name}-${fileIdx}-${file.size}`}
                      name={file.name}
                      mime={file.type}
                      file={file}
                      onRemove={() => setForm((prev) => ({
                        ...prev,
                        outputFiles: prev.outputFiles.filter((_, i) => i !== fileIdx),
                      }))}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="mb-3 space-y-2.5">
              <div className="flex flex-col gap-1.5 lg:flex-row lg:items-start lg:gap-3">
                <label className="text-[13px] font-semibold text-muted-foreground shrink-0 lg:w-[6.75rem] lg:pt-1">
                  項目進度程度<RequiredMark />
                </label>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="項目進度程度">
                  {DAY_REPORT_PROGRESS_LEVELS.map((option) => {
                    const selected = form.progressLevel === option.level;
                    return (
                      <button
                        key={option.level}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => updateForm('progressLevel', option.level)}
                        className={cn(
                          'px-2.5 py-1 rounded-full text-[13px] font-medium border transition-all',
                          selected
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-white text-foreground border-border hover:border-teal-300 hover:bg-teal-50/60',
                        )}
                      >
                        {progressLevelButtonLabel(option.level)}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-col gap-1.5 lg:flex-row lg:items-start lg:gap-3">
                <label className="text-[13px] font-semibold text-muted-foreground shrink-0 lg:w-[6.75rem] lg:pt-1">
                  工作迫切性<RequiredMark />
                </label>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="工作迫切性">
                  {DAY_REPORT_WORK_URGENCIES.map((option) => {
                    const selected = form.workUrgency === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => updateForm('workUrgency', option.id)}
                        className={cn(
                          'px-2.5 py-1 rounded-full text-[13px] font-medium border transition-all',
                          selected
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'bg-white text-foreground border-border hover:border-teal-300 hover:bg-teal-50/60',
                        )}
                      >
                        {workUrgencyButtonLabel(option.id)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mb-3">
              <div className="flex flex-col gap-1.5 lg:flex-row lg:items-start lg:gap-3">
                <label htmlFor="day-report-question" className="text-[13px] font-semibold text-muted-foreground shrink-0 lg:w-[6.75rem] lg:pt-1">
                  疑問提出
                </label>
                <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-start">
                  <textarea
                    id="day-report-question"
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    rows={3}
                    className="min-w-0 flex-1 px-2.5 py-2 border border-border rounded-md text-[15px] resize-y leading-relaxed"
                    placeholder="輸入想問同事的問題...（可換行）"
                  />
                  <div className="w-full md:w-56 shrink-0">
                    <label htmlFor="day-report-question-staff" className="sr-only">接收疑問的同事</label>
                    <select
                      id="day-report-question-staff"
                      value={questionStaffId}
                      onChange={(e) => setQuestionStaffId(e.target.value)}
                      className="w-full px-2.5 py-2 border border-border rounded-md text-[15px] bg-white"
                    >
                      <option value="">選擇同事...</option>
                      {questionStaffOptions.map((staff) => {
                        const sharedName = questionStaffOptions.some((other) => other.id !== staff.id && other.name === staff.name);
                        return (
                          <option key={staff.id} value={staff.id}>
                            {sharedName ? `${staff.name}（${staff.email}）` : staff.name}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              </div>
              <p className="mt-1.5 text-[12px] text-muted-foreground lg:pl-[7.5rem]">
                選填。填了疑問並選擇在職員工後，送出這筆任務會把問題電郵給該同事，不會寫入匯報。
              </p>
              {questionStaffLoaded && questionStaffOptions.length === 0 && (
                <p className="mt-1 text-[12px] text-amber-700 lg:pl-[7.5rem]">沒有可選的在職員工。名單只包括在職而且有工作電郵的同事。</p>
              )}
              {((questionText.trim().length > 0) !== (questionStaffId.length > 0)) && (
                <p className="mt-1 text-[12px] text-amber-700 lg:pl-[7.5rem]">
                  {questionText.trim() ? '請選擇要接收疑問的同事。' : '請填寫疑問內容。'}
                </p>
              )}
            </div>

            <div className="mb-3 p-3 rounded-md bg-purple-50/50 border border-purple-100">
              <div className="flex items-center gap-1.5 mb-2.5">
                <Bot size={13} className="text-purple-600" />
                <span className="text-[14px] font-bold text-purple-700">AI 工具</span>
              </div>
              <div className="mb-2">
                <span className="text-[13px] font-semibold text-purple-600 block mb-1.5">1. 文案工具：</span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {['Perplexity', 'Grok', 'Gemini', 'Deepseek', '豆包', 'Claude', 'GPT', 'Skywork'].map((tool) => (
                    <label key={tool} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.aiToolsV2.copywriting.includes(tool)}
                        onChange={(e) => {
                          const tools = e.target.checked
                            ? [...form.aiToolsV2.copywriting, tool]
                            : form.aiToolsV2.copywriting.filter(t => t !== tool);
                          updateForm('aiToolsV2', { ...form.aiToolsV2, copywriting: tools });
                        }}
                        className="rounded w-3 h-3 accent-purple-500"
                      />
                      <span className="text-[13px] text-purple-700">{tool}</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.aiToolsV2.copywriting.includes('其他')}
                      onChange={(e) => {
                        const tools = e.target.checked
                          ? [...form.aiToolsV2.copywriting, '其他']
                          : form.aiToolsV2.copywriting.filter(t => t !== '其他');
                        updateForm('aiToolsV2', {
                          ...form.aiToolsV2,
                          copywriting: tools,
                          copywritingOther: e.target.checked ? form.aiToolsV2.copywritingOther : '',
                        });
                      }}
                      className="rounded w-3 h-3 accent-purple-500"
                    />
                    <span className="text-[13px] text-purple-700">其他:</span>
                  </label>
                  {form.aiToolsV2.copywriting.includes('其他') && (
                    <input
                      value={form.aiToolsV2.copywritingOther}
                      onChange={(e) => {
                        if (e.target.value.length <= 30) {
                          updateForm('aiToolsV2', { ...form.aiToolsV2, copywritingOther: e.target.value });
                        }
                      }}
                      className="px-2 py-0.5 border border-purple-200 rounded text-[13px] w-28 bg-white"
                      placeholder="自定義工具..."
                      maxLength={30}
                    />
                  )}
                </div>
              </div>
              <div className="mb-2">
                <span className="text-[13px] font-semibold text-purple-600 block mb-1.5">2. 圖片工具：</span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {['Magnific(Freepik)', 'Genspark (Image2)', 'Gemini (Nano banana)', 'Skywork'].map((tool) => (
                    <label key={tool} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.aiToolsV2.image.includes(tool)}
                        onChange={(e) => {
                          const tools = e.target.checked
                            ? [...form.aiToolsV2.image, tool]
                            : form.aiToolsV2.image.filter(t => t !== tool);
                          updateForm('aiToolsV2', { ...form.aiToolsV2, image: tools });
                        }}
                        className="rounded w-3 h-3 accent-purple-500"
                      />
                      <span className="text-[13px] text-purple-700">{tool}</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.aiToolsV2.image.includes('其他')}
                      onChange={(e) => {
                        const tools = e.target.checked
                          ? [...form.aiToolsV2.image, '其他']
                          : form.aiToolsV2.image.filter(t => t !== '其他');
                        updateForm('aiToolsV2', {
                          ...form.aiToolsV2,
                          image: tools,
                          imageOther: e.target.checked ? form.aiToolsV2.imageOther : '',
                        });
                      }}
                      className="rounded w-3 h-3 accent-purple-500"
                    />
                    <span className="text-[13px] text-purple-700">其他:</span>
                  </label>
                  {form.aiToolsV2.image.includes('其他') && (
                    <input
                      value={form.aiToolsV2.imageOther}
                      onChange={(e) => {
                        if (e.target.value.length <= 30) {
                          updateForm('aiToolsV2', { ...form.aiToolsV2, imageOther: e.target.value });
                        }
                      }}
                      className="px-2 py-0.5 border border-purple-200 rounded text-[13px] w-28 bg-white"
                      placeholder="自定義工具..."
                      maxLength={30}
                    />
                  )}
                </div>
              </div>
              <div>
                <span className="text-[13px] font-semibold text-purple-600 block mb-1.5">3. 影片工具：</span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  {['Capcut', 'Seedance', 'Kling', 'Magnific AI'].map((tool) => (
                    <label key={tool} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.aiToolsV2.video.includes(tool)}
                        onChange={(e) => {
                          const tools = e.target.checked
                            ? [...form.aiToolsV2.video, tool]
                            : form.aiToolsV2.video.filter(t => t !== tool);
                          updateForm('aiToolsV2', { ...form.aiToolsV2, video: tools });
                        }}
                        className="rounded w-3 h-3 accent-purple-500"
                      />
                      <span className="text-[13px] text-purple-700">{tool}</span>
                    </label>
                  ))}
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.aiToolsV2.video.includes('其他')}
                      onChange={(e) => {
                        const tools = e.target.checked
                          ? [...form.aiToolsV2.video, '其他']
                          : form.aiToolsV2.video.filter(t => t !== '其他');
                        updateForm('aiToolsV2', {
                          ...form.aiToolsV2,
                          video: tools,
                          videoOther: e.target.checked ? form.aiToolsV2.videoOther : '',
                        });
                      }}
                      className="rounded w-3 h-3 accent-purple-500"
                    />
                    <span className="text-[13px] text-purple-700">其他:</span>
                  </label>
                  {form.aiToolsV2.video.includes('其他') && (
                    <input
                      value={form.aiToolsV2.videoOther}
                      onChange={(e) => {
                        if (e.target.value.length <= 30) {
                          updateForm('aiToolsV2', { ...form.aiToolsV2, videoOther: e.target.value });
                        }
                      }}
                      className="px-2 py-0.5 border border-purple-200 rounded text-[13px] w-28 bg-white"
                      placeholder="自定義工具..."
                      maxLength={30}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
          </>
          )}

          <div className="flex flex-col gap-2 pt-4 border-t border-border/40 bg-white rounded-lg px-5 py-4 border border-border/60 shadow-sm sticky bottom-0">
            {formError && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-rose-700 text-[14px] font-medium">
                <AlertTriangle size={12} />
                {formError}
              </div>
            )}
            {currentStaffId && (
              <div className="text-[13px] text-muted-foreground">
                {readOnly ? '匯報人' : '提交者'}：<span className="font-medium text-teal-700">{currentStaffName || currentStaffId}</span>
              </div>
            )}
            {!readOnly && (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => void handleSaveTask()}
                disabled={!canSaveTask || (isReportComplete && !editingEntryId) || (hoursExceedTarget && !editingEntryId)}
                className={cn(
                  'px-6 py-2.5 rounded-md text-[16px] font-medium text-white active:scale-[0.97] transition-all shadow-sm flex items-center gap-2',
                  isReportComplete && !editingEntryId
                    ? 'bg-green-600 text-white opacity-50 cursor-not-allowed shadow-none'
                    : hoursExceedTarget && !editingEntryId
                      ? 'bg-rose-600 text-white opacity-50 cursor-not-allowed shadow-none'
                      : canSaveTask
                        ? 'bg-teal-600 hover:bg-teal-700'
                        : 'bg-gray-300 cursor-not-allowed',
                )}
              >
                {isSavingTask && <Loader2 size={14} className="animate-spin" />}
                {isSavingTask
                  ? '儲存中...'
                  : editingEntryId
                    ? '更新任務'
                    : isReportComplete
                      ? '工作匯報已完成'
                      : hoursExceedTarget
                        ? '超出目標工時'
                        : '新增任務'}
              </button>
            </div>
            )}
          </div>
      </div>
    </div>
  );
}
