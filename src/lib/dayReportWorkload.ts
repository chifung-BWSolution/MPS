/** 提交匯報：項目進度程度與工作迫切性。乘數供之後的工作量負載報告使用。 */

export const DAY_REPORT_PROGRESS_LEVELS = [
  { level: 1, label: '有明顯阻滯' },
  { level: 2, label: '有問題,有機會解決' },
  { level: 3, label: '一般，按計劃進行' },
  { level: 4, label: '大致順利' },
  { level: 5, label: '非常順利' },
] as const;

export type DayReportProgressLevel = (typeof DAY_REPORT_PROGRESS_LEVELS)[number]['level'];

export const DAY_REPORT_WORK_URGENCIES = [
  { id: 'unrelated', label: '不相關', multiplier: 1 },
  { id: 'scheduled', label: '正常排期', multiplier: 1 },
  { id: 'slight', label: '少急 - 3-4天要輸出', multiplier: 2 },
  { id: 'urgent', label: '好急 - 3天內輸出', multiplier: 2.5 },
  { id: 'critical', label: '特急 - 要1-2天輸出', multiplier: 3 },
] as const;

export type DayReportWorkUrgency = (typeof DAY_REPORT_WORK_URGENCIES)[number]['id'];

const PROGRESS_LEVELS = new Set<number>(DAY_REPORT_PROGRESS_LEVELS.map((item) => item.level));
const WORK_URGENCIES = new Set<string>(DAY_REPORT_WORK_URGENCIES.map((item) => item.id));

export function parseDayReportProgressLevel(value: unknown): DayReportProgressLevel | null {
  const level = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isInteger(level) || !PROGRESS_LEVELS.has(level)) return null;
  return level as DayReportProgressLevel;
}

export function parseDayReportWorkUrgency(value: unknown): DayReportWorkUrgency | null {
  if (typeof value !== 'string') return null;
  const id = value.trim();
  if (!WORK_URGENCIES.has(id)) return null;
  return id as DayReportWorkUrgency;
}

export function progressLevelOption(level: number | null | undefined) {
  return DAY_REPORT_PROGRESS_LEVELS.find((item) => item.level === level) ?? null;
}

export function workUrgencyOption(id: string | null | undefined) {
  return DAY_REPORT_WORK_URGENCIES.find((item) => item.id === id) ?? null;
}

export function progressLevelButtonLabel(level: DayReportProgressLevel): string {
  const option = progressLevelOption(level);
  return option ? `${option.level} ${option.label}` : '';
}

/** 1 倍不標示；其餘顯示 x2、x2.5、x3。 */
export function formatWorkloadMultiplier(multiplier: number): string {
  return `x${multiplier}`;
}

export function workUrgencyButtonLabel(id: DayReportWorkUrgency): string {
  const option = workUrgencyOption(id);
  if (!option) return '';
  if (option.multiplier === 1) return option.label;
  return `${option.label} ${formatWorkloadMultiplier(option.multiplier)}`;
}

export function dayReportWorkloadSummary(
  progressLevel: number | null | undefined,
  workUrgency: string | null | undefined,
): string {
  const progress = progressLevelOption(parseDayReportProgressLevel(progressLevel));
  const urgencyId = parseDayReportWorkUrgency(workUrgency);
  const parts: string[] = [];
  if (progress) parts.push(`進度 ${progress.level} ${progress.label}`);
  if (urgencyId) parts.push(workUrgencyButtonLabel(urgencyId));
  return parts.join(' · ');
}
