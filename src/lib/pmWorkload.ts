/**
 * 項目經理負載：近 30 日日報裡，每位同事報過的項目。
 * 客戶項目狀態為初步提案或跟進中時放右欄，其餘日報項目放左欄。
 * 負載 = 該同事自己的工時 × 迫切性乘數。
 */

import {
  calendarDaysBetween,
  calcClientProjectProgress,
  optionalIsoDate,
} from '../data/pitchingData';
import { roundHours } from './clientProjectLabour';
import {
  parseDayReportProgressLevel,
  type DayReportProgressLevel,
} from './dayReportWorkload';

/** Inclusive window ending on the as-of date. */
export const PM_WORKLOAD_WINDOW_DAYS = 30;

/** Line load is 0. */
export const LINE_LOAD_NONE = 0;
/** Under this value (and above 0) a line is 輕. */
export const LINE_LOAD_LIGHT_MAX = 8;
/** Under this value a line is 中; at this value it becomes 重. */
export const LINE_LOAD_MEDIUM_MAX = 20;
/** Under this value a line is 重; at this value it becomes 嚴重. */
export const LINE_LOAD_HEAVY_MAX = 40;

/** Under this value a person is 輕微. */
export const PERSON_LOAD_LIGHT_MAX = 20;
/** Under this value a person is 中等; at this value they become 較重. */
export const PERSON_LOAD_MEDIUM_MAX = 40;
/** Under this value a person is 較重; at this value they become 嚴重. */
export const PERSON_LOAD_HEAVY_MAX = 80;

export type PmWorkloadTypeFilter = 'all' | 'bwl_event' | 'bwt_web' | 'bwt_system' | 'bwg_gift';

export const PM_WORKLOAD_TYPE_FILTERS: { id: PmWorkloadTypeFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'bwl_event', label: 'BWL 活動' },
  { id: 'bwt_web', label: 'BWT-網頁' },
  { id: 'bwt_system', label: 'BWT-系統' },
  { id: 'bwg_gift', label: 'BWG-禮品' },
];

export type PmWorkloadLineBand = 'none' | 'light' | 'medium' | 'heavy' | 'severe';
export type PmWorkloadPersonBand = 'light' | 'medium' | 'heavy' | 'severe';
export type PmWorkloadScheduleState = 'overdue' | 'in_progress' | 'pending' | 'missing_dates';
export type PmWorkloadSide = 'project' | 'pitching';

export const LINE_LOAD_BAND_LABEL: Record<PmWorkloadLineBand, string> = {
  none: '無',
  light: '輕',
  medium: '中',
  heavy: '重',
  severe: '嚴重',
};

export const PERSON_LOAD_BAND_LABEL: Record<PmWorkloadPersonBand, string> = {
  light: '輕微',
  medium: '中等',
  heavy: '較重',
  severe: '嚴重',
};

export const SCHEDULE_STATE_LABEL: Record<PmWorkloadScheduleState, string> = {
  overdue: '逾期',
  in_progress: '進行中',
  pending: '待開始',
  missing_dates: '缺日期',
};

export type PmWorkloadDetail = 'quotation' | 'hub' | 'none';

export type PmWorkloadStaffInput = {
  id: string;
  name: string;
  position: string;
};

export type PmWorkloadProjectInput = {
  id: string;
  /** Hub id, source id, and any other related_id that means this same project. */
  aliasIds: string[];
  status: string;
  /** Client projects that are not open pitching get the 簽約–交付 bar. */
  trackSchedule: boolean;
  detail: PmWorkloadDetail;
  name: string;
  clientName: string;
  pitchingCode: string;
  projectTypeCode: string | null;
  kindLabel: string;
  signedDate: string | null;
  handoverDate: string | null;
};

export type PmWorkloadEntryInput = {
  relatedId: string;
  relatedName: string;
  staffId: string;
  hours: number | string | null;
  urgencyMultiplier: number | string | null;
  progressLevel: number | string | null;
};

export type PmWorkloadItem = {
  id: string;
  side: PmWorkloadSide;
  detail: PmWorkloadDetail;
  name: string;
  clientName: string;
  pitchingCode: string;
  projectTypeCode: string | null;
  kindLabel: string;
  status: string;
  pmHours: number;
  totalHours: number;
  load: number;
  band: PmWorkloadLineBand;
  schedulePercent: number | null;
  scheduleState: PmWorkloadScheduleState | null;
  worstProgressLevel: DayReportProgressLevel | null;
};

export type PmWorkloadPerson = {
  staffId: string;
  name: string;
  position: string;
  projects: PmWorkloadItem[];
  pitching: PmWorkloadItem[];
  projectLoad: number;
  pitchingLoad: number;
  totalLoad: number;
  band: PmWorkloadPersonBand;
};

export type PmWorkloadBoard = {
  asOfDate: string;
  windowStart: string;
  people: PmWorkloadPerson[];
  projectScheduleCounts: Record<PmWorkloadScheduleState, number>;
  pitchingBandCounts: Record<PmWorkloadLineBand, number>;
  personBandCounts: Record<PmWorkloadPersonBand, number>;
};

export function workloadWindowStart(asOfDate: string): string {
  const asOf = optionalIsoDate(asOfDate);
  if (!asOf) return asOfDate;
  const [year, month, day] = asOf.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - (PM_WORKLOAD_WINDOW_DAYS - 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function lineLoadBand(load: number): PmWorkloadLineBand {
  if (!(load > LINE_LOAD_NONE)) return 'none';
  if (load < LINE_LOAD_LIGHT_MAX) return 'light';
  if (load < LINE_LOAD_MEDIUM_MAX) return 'medium';
  if (load < LINE_LOAD_HEAVY_MAX) return 'heavy';
  return 'severe';
}

export function personLoadBand(load: number): PmWorkloadPersonBand {
  if (!(load >= PERSON_LOAD_LIGHT_MAX)) return 'light';
  if (load < PERSON_LOAD_MEDIUM_MAX) return 'medium';
  if (load < PERSON_LOAD_HEAVY_MAX) return 'heavy';
  return 'severe';
}

/** 0 before 簽約, 100 on or after 交付, otherwise elapsed ÷ span. */
export function schedulePercent(
  signedDate: string | null | undefined,
  handoverDate: string | null | undefined,
  asOfDate: string,
): number | null {
  const start = optionalIsoDate(signedDate);
  const end = optionalIsoDate(handoverDate);
  const today = optionalIsoDate(asOfDate);
  if (!start || !end || !today) return null;
  if (today < start) return 0;
  if (today >= end) return 100;
  const span = calendarDaysBetween(start, end);
  const elapsed = calendarDaysBetween(start, today);
  if (span == null || elapsed == null || span <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((elapsed / span) * 100)));
}

/** Confirmed and past 交付 is 逾期. Missing dates stay 缺日期. */
export function projectScheduleState(
  signedDate: string | null | undefined,
  handoverDate: string | null | undefined,
  asOfDate: string,
): PmWorkloadScheduleState {
  const progress = calcClientProjectProgress(
    optionalIsoDate(signedDate),
    optionalIsoDate(handoverDate),
    asOfDate,
  );
  if (progress === 'pending') return 'pending';
  if (progress === 'in_progress') return 'in_progress';
  if (progress === 'completed') return 'overdue';
  return 'missing_dates';
}

function finiteNumber(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function hoursOf(value: number | string | null | undefined): number {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0) return 0;
  return parsed;
}

/** Missing or unusable multipliers count as ×1. */
export function workloadMultiplier(value: number | string | null | undefined): number {
  const parsed = finiteNumber(value);
  if (parsed == null || parsed <= 0) return 1;
  return parsed;
}

function isPitchingStatus(status: string): boolean {
  return status === 'initial' || status === 'following_up';
}

function compareLoadThenName(a: { load: number; name: string }, b: { load: number; name: string }): number {
  return b.load - a.load || a.name.localeCompare(b.name, 'zh-Hant');
}

function sumLoad(items: readonly PmWorkloadItem[]): number {
  return roundHours(items.reduce((sum, item) => sum + item.load, 0));
}

function matchesType(code: string | null, typeFilter: PmWorkloadTypeFilter): boolean {
  if (typeFilter === 'all') return true;
  return (code ?? '').trim().toLowerCase() === typeFilter;
}

function matchesSearch(personName: string, item: Pick<PmWorkloadItem, 'name' | 'clientName' | 'pitchingCode'>, query: string): boolean {
  if (!query) return true;
  if (personName.toLowerCase().includes(query)) return true;
  return [item.name, item.clientName, item.pitchingCode].some((part) => part.toLowerCase().includes(query));
}

function blankProject(id: string, name: string): PmWorkloadProjectInput {
  return {
    id,
    aliasIds: [id],
    status: '',
    trackSchedule: false,
    detail: 'none',
    name,
    clientName: '',
    pitchingCode: '',
    projectTypeCode: null,
    kindLabel: '',
    signedDate: null,
    handoverDate: null,
  };
}

export function buildPmWorkload(input: {
  projects: readonly PmWorkloadProjectInput[];
  staff?: readonly PmWorkloadStaffInput[];
  entries: readonly PmWorkloadEntryInput[];
  asOfDate: string;
  typeFilter?: PmWorkloadTypeFilter;
  search?: string;
}): PmWorkloadBoard {
  const asOfDate = optionalIsoDate(input.asOfDate) ?? input.asOfDate;
  const typeFilter = input.typeFilter ?? 'all';
  const search = (input.search ?? '').trim().toLowerCase();
  const aliasToId = new Map<string, string>();
  const projectsById = new Map<string, PmWorkloadProjectInput>();

  for (const project of input.projects) {
    const id = project.id.trim();
    if (!id || projectsById.has(id)) continue;
    const stored: PmWorkloadProjectInput = {
      ...project,
      id,
      status: project.status.trim(),
      name: project.name.trim(),
      clientName: project.clientName.trim(),
      pitchingCode: project.pitchingCode.trim(),
      projectTypeCode: project.projectTypeCode?.trim().toLowerCase() || null,
      kindLabel: project.kindLabel.trim(),
    };
    projectsById.set(id, stored);
    for (const alias of [id, ...project.aliasIds]) {
      const key = alias.trim();
      if (!key || aliasToId.has(key)) continue;
      aliasToId.set(key, id);
    }
  }

  const staffById = new Map<string, PmWorkloadStaffInput>();
  for (const person of input.staff ?? []) {
    const id = person.id.trim();
    if (id) staffById.set(id, person);
  }

  type ProjectTotals = { totalHours: number; worst: DayReportProgressLevel | null };
  type OwnTotals = { hours: number; rawLoad: number };
  const totals = new Map<string, ProjectTotals>();
  const ownByStaff = new Map<string, Map<string, OwnTotals>>();

  for (const entry of input.entries) {
    const relatedId = entry.relatedId.trim();
    const staffId = entry.staffId.trim();
    if (!relatedId || !staffId) continue;
    let projectId = aliasToId.get(relatedId);
    if (!projectId) {
      const name = entry.relatedName.trim() || relatedId;
      projectsById.set(relatedId, blankProject(relatedId, name));
      aliasToId.set(relatedId, relatedId);
      projectId = relatedId;
    } else {
      const known = projectsById.get(projectId);
      const reportedName = entry.relatedName.trim();
      if (known && known.detail === 'none' && reportedName && (known.name === known.id || !known.name)) {
        known.name = reportedName;
      }
    }
    const hours = hoursOf(entry.hours);
    const total = totals.get(projectId) ?? { totalHours: 0, worst: null };
    total.totalHours += hours;
    const level = parseDayReportProgressLevel(entry.progressLevel);
    if (level != null && (total.worst == null || level < total.worst)) total.worst = level;
    totals.set(projectId, total);
    if (hours <= 0) continue;
    const byProject = ownByStaff.get(staffId) ?? new Map<string, OwnTotals>();
    const mine = byProject.get(projectId) ?? { hours: 0, rawLoad: 0 };
    mine.hours += hours;
    mine.rawLoad += hours * workloadMultiplier(entry.urgencyMultiplier);
    byProject.set(projectId, mine);
    ownByStaff.set(staffId, byProject);
  }

  const drafts = new Map<string, { name: string; position: string; projects: PmWorkloadItem[]; pitching: PmWorkloadItem[] }>();
  for (const [staffId, byProject] of ownByStaff) {
    const person = staffById.get(staffId);
    const personName = person?.name.trim() || '未命名';
    const position = person?.position.trim() || '';
    for (const [projectId, mine] of byProject) {
      const project = projectsById.get(projectId);
      const total = totals.get(projectId);
      if (!project || !total) continue;
      const pitching = isPitchingStatus(project.status);
      const item: PmWorkloadItem = {
        id: project.id,
        side: pitching ? 'pitching' : 'project',
        detail: project.detail,
        name: project.name || project.pitchingCode || '未命名項目',
        clientName: project.clientName,
        pitchingCode: project.pitchingCode,
        projectTypeCode: project.projectTypeCode,
        kindLabel: project.kindLabel,
        status: project.status,
        pmHours: roundHours(mine.hours),
        totalHours: roundHours(total.totalHours),
        load: roundHours(mine.rawLoad),
        band: 'none',
        schedulePercent: !pitching && project.trackSchedule
          ? schedulePercent(project.signedDate, project.handoverDate, asOfDate)
          : null,
        scheduleState: !pitching && project.trackSchedule
          ? projectScheduleState(project.signedDate, project.handoverDate, asOfDate)
          : null,
        worstProgressLevel: total.worst,
      };
      item.band = lineLoadBand(item.load);
      if (!matchesType(item.projectTypeCode, typeFilter)) continue;
      if (!matchesSearch(personName, item, search)) continue;
      const draft = drafts.get(staffId) ?? { name: personName, position, projects: [], pitching: [] };
      if (pitching) draft.pitching.push(item);
      else draft.projects.push(item);
      drafts.set(staffId, draft);
    }
  }

  const projectScheduleCounts: Record<PmWorkloadScheduleState, number> = {
    overdue: 0,
    in_progress: 0,
    pending: 0,
    missing_dates: 0,
  };
  const pitchingBandCounts: Record<PmWorkloadLineBand, number> = {
    none: 0,
    light: 0,
    medium: 0,
    heavy: 0,
    severe: 0,
  };
  const personBandCounts: Record<PmWorkloadPersonBand, number> = {
    light: 0,
    medium: 0,
    heavy: 0,
    severe: 0,
  };

  const people: PmWorkloadPerson[] = [];
  for (const [staffId, draft] of drafts) {
    draft.projects.sort(compareLoadThenName);
    draft.pitching.sort(compareLoadThenName);
    const projectLoad = sumLoad(draft.projects);
    const pitchingLoad = sumLoad(draft.pitching);
    const totalLoad = roundHours(projectLoad + pitchingLoad);
    const band = personLoadBand(totalLoad);
    for (const item of draft.projects) {
      if (item.scheduleState) projectScheduleCounts[item.scheduleState] += 1;
    }
    for (const item of draft.pitching) pitchingBandCounts[item.band] += 1;
    personBandCounts[band] += 1;
    people.push({
      staffId,
      name: draft.name,
      position: draft.position,
      projects: draft.projects,
      pitching: draft.pitching,
      projectLoad,
      pitchingLoad,
      totalLoad,
      band,
    });
  }
  people.sort((a, b) => b.totalLoad - a.totalLoad || a.name.localeCompare(b.name, 'zh-Hant'));

  return {
    asOfDate,
    windowStart: workloadWindowStart(asOfDate),
    people,
    projectScheduleCounts,
    pitchingBandCounts,
    personBandCounts,
  };
}
