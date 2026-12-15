/** Fallback labels used before `day_report_output_type` has loaded. */
export const DAY_REPORT_OUTPUT_TYPES = [
  '設計',
  '圖片',
  '文案',
  '影片',
  '簡報',
  '文件',
  '報價',
  '網頁',
  '其他',
] as const;

export const DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH = 40;

export const DAY_REPORT_OUTPUT_STATUSES = [
  '未完成初稿',
  '已完成初稿',
  '最終稿',
] as const;

export type DayReportOutputType = string;
export type DayReportOutputStatus = (typeof DAY_REPORT_OUTPUT_STATUSES)[number];

export type DayReportOutputFile = {
  name: string;
  url: string;
  path?: string;
  mime?: string;
};

export type DayReportOutput = {
  type: DayReportOutputType | '';
  quantity: number | null;
  status: DayReportOutputStatus | '';
  files: DayReportOutputFile[];
};

export const MAX_DAY_REPORT_OUTPUT_FILES = 10;
export const MAX_DAY_REPORT_OUTPUT_FILE_MB = 20;

const OUTPUT_FILE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const ALLOWED_MIME = new Set(Object.values(OUTPUT_FILE_TYPES));

export const DAY_REPORT_OUTPUT_FILE_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/gif',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.gif',
  '.pdf',
  '.doc',
  '.docx',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
].join(',');

export function emptyDayReportOutput(): DayReportOutput {
  return { type: '', quantity: null, status: '', files: [] };
}

export function normalizeDayReportOutputType(value: string): string {
  const label = value.trim();
  if (label.length < 1 || label.length > DAY_REPORT_OUTPUT_TYPE_MAX_LENGTH) return '';
  if (/[\u0000-\u001F\u007F]/.test(label)) return '';
  return label;
}

function storedOutputType(value: string): string | null {
  return normalizeDayReportOutputType(value) || null;
}

function isOutputStatus(value: string): value is DayReportOutputStatus {
  return (DAY_REPORT_OUTPUT_STATUSES as readonly string[]).includes(value);
}

function fileExtension(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return ext;
}

export function dayReportOutputFileMime(file: File): string | null {
  const fromExt = OUTPUT_FILE_TYPES[fileExtension(file.name)];
  if (fromExt) return fromExt;
  if (file.type && ALLOWED_MIME.has(file.type)) return file.type;
  return null;
}

export function isImageOutputFile(file: { name?: string; mime?: string }): boolean {
  const mime = (file.mime || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif'].includes(fileExtension(file.name || ''));
}

function parseOutputFile(value: unknown): DayReportOutputFile | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const url = typeof row.url === 'string' ? row.url.trim() : '';
  if (!url) return null;
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : '檔案';
  const path = typeof row.path === 'string' && row.path.trim() ? row.path.trim() : undefined;
  const mime = typeof row.mime === 'string' && row.mime.trim() ? row.mime.trim() : undefined;
  return { name, url, path, mime };
}

export function parseDayReportOutput(value: unknown): DayReportOutput {
  const empty = emptyDayReportOutput();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty;
  const row = value as Record<string, unknown>;
  const typeRaw = typeof row.type === 'string' ? row.type : '';
  const statusRaw = typeof row.status === 'string' ? row.status.trim() : '';
  const quantityRaw = row.quantity;
  const quantity = typeof quantityRaw === 'number' && Number.isInteger(quantityRaw) && quantityRaw >= 0
    ? quantityRaw
    : null;
  const files = Array.isArray(row.files)
    ? row.files.map(parseOutputFile).filter((file): file is DayReportOutputFile => !!file)
    : [];
  return {
    type: storedOutputType(typeRaw) ?? '',
    quantity,
    status: isOutputStatus(statusRaw) ? statusRaw : '',
    files,
  };
}

export function serializeDayReportOutput(output: DayReportOutput): {
  type: DayReportOutputType | null;
  quantity: number | null;
  status: DayReportOutputStatus | null;
  files: DayReportOutputFile[];
} | null {
  const type = storedOutputType(output.type);
  const status = isOutputStatus(output.status) ? output.status : null;
  const quantity = output.quantity != null && Number.isInteger(output.quantity) && output.quantity >= 0
    ? output.quantity
    : null;
  const files = output.files
    .map(parseOutputFile)
    .filter((file): file is DayReportOutputFile => !!file);
  if (!type && quantity == null && !status && files.length === 0) return null;
  return { type, quantity, status, files };
}

export function dayReportOutputLabel(output: DayReportOutput): string {
  const parts: string[] = [];
  if (output.type) parts.push(output.type);
  if (output.quantity != null) parts.push(String(output.quantity));
  if (output.status) parts.push(output.status);
  return parts.join(' · ');
}

export function dayReportOutputHasContent(output: DayReportOutput): boolean {
  return !!(output.type || output.quantity != null || output.status || output.files.length > 0);
}

function dayReportOutputCoreFilledCount(output: Pick<DayReportOutput, 'type' | 'quantity' | 'status'>): number {
  const hasType = storedOutputType(output.type) != null;
  const hasQuantity = output.quantity != null && Number.isInteger(output.quantity) && output.quantity >= 0;
  const hasStatus = isOutputStatus(output.status);
  return Number(hasType) + Number(hasQuantity) + Number(hasStatus);
}

/** Type, quantity, and status are all filled. Files are separate. */
export function dayReportOutputCoreIsComplete(output: Pick<DayReportOutput, 'type' | 'quantity' | 'status'>): boolean {
  return dayReportOutputCoreFilledCount(output) === 3;
}

/** Type, quantity, and status must be filled together or left empty. Files are separate. */
export function dayReportOutputCoreIsPartial(output: Pick<DayReportOutput, 'type' | 'quantity' | 'status'>): boolean {
  const filled = dayReportOutputCoreFilledCount(output);
  return filled > 0 && filled < 3;
}
