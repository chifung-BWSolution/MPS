import { supabase } from '@/lib/supabase';
import { invokeContentFunction } from '@/lib/contentApi';
import {
  acceptancePlatformForType,
  composeAcceptanceClient,
  emptyAcceptanceForm,
  resolveAcceptanceProjectType,
  todayISODate,
} from '@/lib/projectAcceptance';
import type { ProjectAcceptanceForm, ProjectAcceptanceItem } from '@/types/projectAcceptance';

export interface AcceptanceImportItem {
  title: string;
  bullets: string;
  price: number;
}

export interface AcceptanceImportDraft {
  clientCompany: string;
  contactPerson: string;
  contact: string;
  title: string;
  deliveryDate: string;
  warrantyStartDate: string;
  /** null = 文件未能識別，核對時要由使用者確認。 */
  warrantyMonths: number | null;
  projectType: string;
  sourceQuoteNo: string;
  brief: string;
  items: AcceptanceImportItem[];
}

export interface AcceptanceImportResult {
  fileName: string;
  draft: AcceptanceImportDraft;
  parser: 'acceptance' | 'web-fallback';
}

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const IMPORT_BUCKET = 'quote-imports';
const ALLOWED_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function extensionFor(file: File): string {
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  if (file.type === 'image/jpeg' || file.type === 'image/jpg') return 'jpg';
  const nameExt = file.name.split('.').pop()?.toLowerCase() || '';
  return ['pdf', 'png', 'webp', 'jpg', 'jpeg'].includes(nameExt) ? nameExt : 'pdf';
}

function cleanText(value: unknown, max = 8000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function isoOrEmpty(value: unknown): string {
  const text = cleanText(value, 40).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function normalizeItems(value: unknown): AcceptanceImportItem[] {
  if (!Array.isArray(value)) return [];
  const items: AcceptanceImportItem[] = [];
  for (const entry of value.slice(0, 60)) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const title = cleanText(row.title, 300) || cleanText(row.name, 300);
    if (!title) continue;
    const rawBullets = row.bullets;
    const bullets = Array.isArray(rawBullets)
      ? rawBullets.map((line) => cleanText(line, 500)).filter(Boolean).join('\n')
      : cleanText(rawBullets, 4000);
    const priceNumber = Number(String(row.price ?? 0).replace(/[^0-9.-]/g, ''));
    items.push({ title, bullets, price: Number.isFinite(priceNumber) ? Math.max(0, Math.round(priceNumber)) : 0 });
  }
  return items;
}

export function validateAcceptanceImportFile(file: File): string | null {
  const type = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const allowed = ALLOWED_TYPES.has(type) || ['pdf', 'jpg', 'jpeg', 'png', 'webp'].includes(ext);
  if (!allowed) return '只支援 PDF、JPG、PNG、WebP 文件';
  if (file.size > MAX_IMPORT_BYTES) return '文件超過 15MB，請先壓縮或分頁後再試';
  if (file.size <= 0) return '文件是空的';
  return null;
}

function normalizeAcceptanceResponse(raw: unknown, fileName: string): AcceptanceImportResult {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const monthsRaw = data.warranty_months;
  const monthsNumber = monthsRaw === null || monthsRaw === undefined || monthsRaw === ''
    ? null
    : Math.max(0, Math.round(Number(monthsRaw)));
  return {
    fileName,
    parser: 'acceptance',
    draft: {
      clientCompany: cleanText(data.client_company, 200),
      contactPerson: cleanText(data.contact_person, 120),
      contact: cleanText(data.contact, 200),
      title: cleanText(data.title, 300),
      deliveryDate: isoOrEmpty(data.delivery_date),
      warrantyStartDate: isoOrEmpty(data.warranty_start_date),
      warrantyMonths: monthsNumber !== null && Number.isFinite(monthsNumber) ? monthsNumber : null,
      projectType: resolveAcceptanceProjectType(data.project_type),
      sourceQuoteNo: cleanText(data.source_quote_no, 80),
      brief: cleanText(data.brief, 8000),
      items: normalizeItems(data.items),
    },
  };
}

function normalizeWebFallback(raw: unknown, fileName: string): AcceptanceImportResult {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    fileName,
    parser: 'web-fallback',
    draft: {
      clientCompany: cleanText(data.client, 200),
      contactPerson: cleanText(data.contact, 120),
      contact: cleanText(data.contact, 200),
      title: cleanText(data.title, 300),
      deliveryDate: '',
      warrantyStartDate: '',
      warrantyMonths: null,
      projectType: resolveAcceptanceProjectType(data.type),
      sourceQuoteNo: cleanText(data.no, 80),
      brief: cleanText(data.brief, 8000),
      items: normalizeItems(data.items),
    },
  };
}

/**
 * 上傳客戶文件（PDF／圖片）到 quote-imports，交由 quote-studio 的
 * acceptance_import_file 解析。若線上尚未部署新 action，才退回舊的
 * web_import_file 解析並由使用者補齊欄位。
 */
export async function uploadAndParseAcceptanceFile(file: File): Promise<AcceptanceImportResult> {
  const validation = validateAcceptanceImportFile(file);
  if (validation) throw new Error(validation);
  const path = `imports/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extensionFor(file)}`;
  const contentType = file.type === 'image/jpg' ? 'image/jpeg' : (file.type || 'application/pdf');
  try {
    const { error: uploadError } = await supabase.storage.from(IMPORT_BUCKET).upload(path, file, {
      contentType,
      upsert: false,
    });
    if (uploadError) throw new Error(`上傳文件失敗：${uploadError.message}`);
    try {
      const raw = await invokeContentFunction<unknown>('quote-studio', {
        action: 'acceptance_import_file',
        storage_path: path,
      });
      return normalizeAcceptanceResponse(raw, file.name);
    } catch (error) {
      if ((error as { code?: string })?.code !== 'unknown_action') throw error;
      const raw = await invokeContentFunction<unknown>('quote-studio', {
        action: 'web_import_file',
        storage_path: path,
      });
      return normalizeWebFallback(raw, file.name);
    }
  } finally {
    void supabase.storage.from(IMPORT_BUCKET).remove([path]);
  }
}

export function buildAcceptanceFormFromImport(
  draft: AcceptanceImportDraft,
  acceptanceNo: string,
  today = todayISODate(),
): ProjectAcceptanceForm {
  const base = emptyAcceptanceForm(today, acceptanceNo);
  const type = resolveAcceptanceProjectType(draft.projectType);
  const profile = acceptancePlatformForType(type);
  const deliveryDate = isoOrEmpty(draft.deliveryDate) || today;
  const warrantyStartDate = isoOrEmpty(draft.warrantyStartDate) || deliveryDate;
  const items: ProjectAcceptanceItem[] = draft.items.map((item) => ({
    title: item.title,
    bullets: item.bullets,
    price: Math.max(0, item.price),
    accepted: false,
  }));
  return {
    ...base,
    no: acceptanceNo,
    title: draft.title,
    clientCompany: draft.clientCompany,
    contactPerson: draft.contactPerson,
    client: composeAcceptanceClient(draft.clientCompany, draft.contactPerson),
    contact: draft.contact,
    sourceQuoteNo: draft.sourceQuoteNo,
    projectType: type,
    platformDesc: profile.platformDesc,
    deliveryDate,
    warrantyStartDate,
    warrantyMonths: draft.warrantyMonths === null ? profile.warrantyMonths : Math.max(0, Math.floor(draft.warrantyMonths)),
    brief: draft.brief,
    items,
  };
}
