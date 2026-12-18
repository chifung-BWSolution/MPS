import {
  calcRemainingDays,
  formatMainPmName,
  formatProjectTypes,
  formatRelatedClientName,
  optionalIsoDate,
  PITCHING_STATUS_OPTIONS,
  type PitchingRecord,
} from '../data/pitchingData';

export type QuotationListSortKey =
  | 'inquiryDate'
  | 'remainingDays'
  | 'projectTypes'
  | 'displayName'
  | 'clientName'
  | 'mainPm'
  | 'developer'
  | 'income'
  | 'expense'
  | 'gp'
  | 'labourCost'
  | 'projectReturn'
  | 'status';

export type QuotationListSortDir = 'asc' | 'desc';

export type QuotationListSortable = Pick<
  PitchingRecord,
  'inquiryDate' | 'status' | 'projectTypeId' | 'displayName' | 'clientName' | 'mainPmName'
> & {
  developerName?: string | null;
  income?: number | null;
  expense?: number | null;
  gp?: number | null;
  labourCost?: number | null;
  projectReturn?: number | null;
};

export const QUOTATION_LIST_SORT_KEYS: QuotationListSortKey[] = [
  'inquiryDate',
  'remainingDays',
  'projectTypes',
  'displayName',
  'clientName',
  'mainPm',
  'developer',
  'income',
  'expense',
  'gp',
  'labourCost',
  'projectReturn',
  'status',
];

const DESC_SORT_KEYS: ReadonlySet<QuotationListSortKey> = new Set([
  'inquiryDate',
  'remainingDays',
  'income',
  'expense',
  'gp',
  'labourCost',
  'projectReturn',
]);

export function getQuotationListSortValue(
  record: QuotationListSortable,
  key: QuotationListSortKey,
  asOfDate?: string,
): string | number | null {
  switch (key) {
    case 'inquiryDate':
      return optionalIsoDate(record.inquiryDate) ?? null;
    case 'remainingDays':
      return calcRemainingDays(record.inquiryDate, record.status, asOfDate);
    case 'projectTypes': {
      const label = formatProjectTypes(record.projectTypeId);
      return label === '—' ? null : label;
    }
    case 'displayName':
      return record.displayName?.trim() || null;
    case 'clientName': {
      const name = formatRelatedClientName(record);
      return name === '—' ? null : name;
    }
    case 'mainPm': {
      const name = formatMainPmName(record);
      return name === '—' ? null : name;
    }
    case 'developer': {
      const name = record.developerName?.trim() || '';
      return name && name !== '—' ? name : null;
    }
    case 'income':
      return record.income ?? null;
    case 'expense':
      return record.expense ?? null;
    case 'gp':
      return record.gp ?? null;
    case 'labourCost':
      return record.labourCost ?? null;
    case 'projectReturn':
      return record.projectReturn ?? null;
    case 'status': {
      const index = PITCHING_STATUS_OPTIONS.indexOf(record.status);
      return index < 0 ? null : index;
    }
  }
}

function isEmptySortValue(value: string | number | null): boolean {
  return value == null || value === '';
}

export function compareQuotationListValues(
  a: string | number | null,
  b: string | number | null,
  dir: QuotationListSortDir,
): number {
  const aEmpty = isEmptySortValue(a);
  const bEmpty = isEmptySortValue(b);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const cmp =
    typeof a === 'number' && typeof b === 'number'
      ? a - b
      : String(a).localeCompare(String(b), 'zh-HK', { numeric: true, sensitivity: 'base' });
  return dir === 'asc' ? cmp : -cmp;
}

export function defaultQuotationListSortDir(key: QuotationListSortKey): QuotationListSortDir {
  return DESC_SORT_KEYS.has(key) ? 'desc' : 'asc';
}

export function nextQuotationListSort(
  currentKey: QuotationListSortKey,
  currentDir: QuotationListSortDir,
  clickedKey: QuotationListSortKey,
): { key: QuotationListSortKey; dir: QuotationListSortDir } {
  if (clickedKey === currentKey) {
    return { key: currentKey, dir: currentDir === 'asc' ? 'desc' : 'asc' };
  }
  return { key: clickedKey, dir: defaultQuotationListSortDir(clickedKey) };
}

export function sortQuotationListRecords<T extends QuotationListSortable>(
  records: T[],
  key: QuotationListSortKey,
  dir: QuotationListSortDir,
  asOfDate?: string,
): T[] {
  return [...records].sort((a, b) =>
    compareQuotationListValues(
      getQuotationListSortValue(a, key, asOfDate),
      getQuotationListSortValue(b, key, asOfDate),
      dir,
    ),
  );
}
