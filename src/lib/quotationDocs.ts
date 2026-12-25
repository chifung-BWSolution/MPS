export const QUOTATION_DOCS_TABLE = 'quotation_docs';
export const QUOTATION_DOCS_BUCKET = 'quotation-docs';
export const QUOTATION_DOC_MAX_SIZE_MB = 50;
export const QUOTATION_DOC_MAX_SIZE_BYTES = QUOTATION_DOC_MAX_SIZE_MB * 1024 * 1024;
export const QUOTATION_DOC_EXPIRING_SOON_DAYS = 30;

export const QUOTATION_DOC_TYPES_TABLE = 'quotation_doc_types';
export const QUOTATION_DOC_TYPE_PRESETS = ['報價單', '項目合約', '參考圖片'] as const;

/** 已簽署報價單/合約 — shows contract start/end date pickers on the docs dialog. */
export const SIGNED_QUOTATION_CONTRACT_DOC_TYPE_ID = '577a9f77-008d-45b2-90da-40c467fdc3d5';

/** 項目驗收單 — 由驗收單補章完成後自動歸檔，或由驗收單編輯器手動存檔。 */
export const ACCEPTANCE_DOC_TYPE_ID = 'b7a4e2c1-9d3f-4a6b-8c5e-1f2d3a4b5c6d';

/** 完工相片 on the client project basic-info tab. Dates are not collected. */
export const COMPLETION_PHOTO_DOC_TYPE_ID = '932c07f2-abb7-47cf-ad48-e846ce13a6c7';

/** Doc types shown on /#quotation/list (報價單 / 已簽署報價單/合約). */
export const QUOTATION_LIST_DOC_TYPE_IDS = [
  SIGNED_QUOTATION_CONTRACT_DOC_TYPE_ID,
  'd2b6c029-5850-43b5-80fd-5855b5c80699',
] as const;

export type QuotationDocTypePreset = (typeof QUOTATION_DOC_TYPE_PRESETS)[number];

export type QuotationDocType = {
  id: string;
  display: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type QuotationDocTypeInput = {
  display: string;
  isActive?: boolean;
};

export type QuotationDocExpiryStatus = 'none' | 'valid' | 'expiring' | 'expired';

export type QuotationDoc = {
  id: string;
  quotationClientProjectId: string;
  docTypeId: string;
  docTypeDisplay: string;
  fileName: string;
  fileUrl: string;
  storagePath: string;
  documentDate?: string;
  expiryDate?: string;
  fileSize?: number;
  mimeType?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
};

export type QuotationListDoc = QuotationDoc & {
  projectDisplayName: string;
  projectClientName: string;
  projectStatus: string;
};

export function isQuotationListDocType(id: string | null | undefined): boolean {
  return Boolean(id && (QUOTATION_LIST_DOC_TYPE_IDS as readonly string[]).includes(id));
}

export function isSignedQuotationContractDocType(id: string | null | undefined): boolean {
  return id === SIGNED_QUOTATION_CONTRACT_DOC_TYPE_ID;
}

export type QuotationClientProjectSelectOption = {
  value: string;
  label: string;
  keywords?: string;
};

export function formatQuotationClientProjectOptionLabel(
  displayName: string,
  clientName: string,
): string {
  const name = displayName.trim() || '—';
  const client = clientName.trim();
  if (!client || client === '—') return name;
  return `${name}（${client}）`;
}

export function toQuotationClientProjectSelectOptions(
  projects: Array<{
    id: string;
    displayName: string;
    clientName: string;
    pitchingId?: string;
  }>,
  extra?: { id: string; displayName: string; clientName: string } | null,
): QuotationClientProjectSelectOption[] {
  const seen = new Set<string>();
  const options: QuotationClientProjectSelectOption[] = [];
  const push = (project: {
    id: string;
    displayName: string;
    clientName: string;
    pitchingId?: string;
  }) => {
    const id = project.id.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    options.push({
      value: id,
      label: formatQuotationClientProjectOptionLabel(project.displayName, project.clientName),
      keywords: [project.displayName, project.clientName, project.pitchingId]
        .filter((part) => part?.trim())
        .join(' '),
    });
  };
  if (extra) push(extra);
  for (const project of projects) push(project);
  return options;
}

export type QuotationDocInput = {
  docTypeId: string;
  fileName: string;
  fileUrl: string;
  storagePath: string;
  documentDate?: string | null;
  expiryDate?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  createdBy?: string | null;
};

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'application/zip',
]);

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'zip',
]);

export function optionalIsoDate(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, 10);
}

/** Storage keys must be S3-safe ASCII. The original display name is stored separately. */
export function sanitizeFileName(name: string): string {
  const trimmed = name.trim() || 'file';
  const lastDot = trimmed.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < trimmed.length - 1;
  const rawBase = hasExt ? trimmed.slice(0, lastDot) : trimmed;
  const rawExt = hasExt ? trimmed.slice(lastDot + 1) : '';

  const base = rawBase
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const ext = rawExt.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '');
  const cleaned = ext ? `${base || 'file'}.${ext}` : base || 'file';
  return cleaned.slice(0, 180) || 'file';
}

export function fileExtension(name: string): string {
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? '';
}

export function isAllowedQuotationDocFile(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  if (file.size > QUOTATION_DOC_MAX_SIZE_BYTES) {
    return `檔案不可超過 ${QUOTATION_DOC_MAX_SIZE_MB}MB`;
  }
  const ext = fileExtension(file.name);
  if (file.type && ALLOWED_MIME_TYPES.has(file.type)) return null;
  if (ext && ALLOWED_EXTENSIONS.has(ext)) return null;
  return '不支援此檔案格式（可用 PDF、圖片、Word、Excel、PowerPoint、ZIP）';
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDocDate(iso: string | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${y}/${m}/${d}`;
}

export function quotationDocStoragePath(projectId: string, fileName: string, uniqueId: string): string {
  return `${projectId.trim()}/${uniqueId}/${sanitizeFileName(fileName)}`;
}

export function quotationDocExpiryStatus(
  expiryDate: string | undefined,
  today = new Date().toISOString().slice(0, 10),
): QuotationDocExpiryStatus {
  const expiry = optionalIsoDate(expiryDate);
  if (!expiry) return 'none';
  if (expiry < today) return 'expired';
  const limit = addDaysIso(today, QUOTATION_DOC_EXPIRING_SOON_DAYS);
  if (expiry <= limit) return 'expiring';
  return 'valid';
}

export function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function validateQuotationDocDates(
  documentDate: string | undefined,
  expiryDate: string | undefined,
): string | null {
  const start = optionalIsoDate(documentDate);
  const end = optionalIsoDate(expiryDate);
  if (start && end && end < start) return '到期日不可早於文件日期';
  return null;
}

export function validateContractDates(
  startDate: string | undefined,
  endDate: string | undefined,
): string | null {
  const start = optionalIsoDate(startDate);
  const end = optionalIsoDate(endDate);
  if (start && end && end < start) return '合約結束日期不可早於開始日期';
  return null;
}

export function contractDatesFromProject(
  project?: { contractStartDate?: string; contractEndDate?: string } | null,
): { contractStartDate: string; contractEndDate: string } {
  return {
    contractStartDate: optionalIsoDate(project?.contractStartDate) ?? '',
    contractEndDate: optionalIsoDate(project?.contractEndDate) ?? '',
  };
}

export function signedContractProjectDates(draft: {
  docTypeId: string;
  contractStartDate: string;
  contractEndDate: string;
}): { contractStartDate: string; contractEndDate: string } | null {
  if (!isSignedQuotationContractDocType(draft.docTypeId)) return null;
  return {
    contractStartDate: draft.contractStartDate,
    contractEndDate: draft.contractEndDate,
  };
}

export function isImageDoc(mimeType: string | undefined, fileName: string): boolean {
  if (mimeType?.startsWith('image/')) return true;
  return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(fileExtension(fileName));
}

export function isCompletionPhotoDoc(docTypeId: string | null | undefined): boolean {
  return docTypeId === COMPLETION_PHOTO_DOC_TYPE_ID;
}

/** 完工相片 in upload order, oldest first — the order used by the preview window. */
export function completionPhotosFromDocs<T extends { docTypeId: string; createdAt: string }>(
  rows: readonly T[],
): T[] {
  return rows
    .filter((row) => isCompletionPhotoDoc(row.docTypeId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Images only. Completion photos do not use document or expiry dates. */
export function completionPhotoFileError(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  if (!isImageDoc(file.type, file.name)) return '請上傳圖片（JPG、PNG、WebP、GIF）';
  return isAllowedQuotationDocFile(file);
}
