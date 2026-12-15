/**
 * Pitching → 報價單的預填（開單入口）。
 *
 * Pitching 與 Project 共用 quotation_client_project 一張表，報價單寫的是
 * project_id。這裡只做三件事：讀 URL 的 `?pitching=<id>`、把該筆 Pitching
 * 的客戶／PM／名稱／描述整理成預填值、判斷該開活動報價還是開發報價。
 */
import { supabase } from '@/lib/supabase';
import { QUOTATION_CLIENT_PROJECT_TABLE } from '@/lib/resolveProjectHub';
import {
  projectTypeByIdOrCode,
  resolveProjectTypeCode,
  type QuotationProjectType,
} from '@/lib/quotationProjectTypes';
import type { EventQuote } from '@/types/eventQuote';
import type { WebQuoteForm } from '@/types/webQuote';

export const PITCHING_PREFILL_PARAM = 'pitching';

export type QuoteToolKind = 'event' | 'web';

export type PitchingQuotePrefill = {
  /** quotation_client_project.id，會寫進報價單的 project_id。 */
  pitchingId: string;
  /** 提案／追蹤編號，例如 BWL-B26-004。 */
  pitchingCode: string;
  customerName: string;
  pmName: string;
  title: string;
  description: string;
  /** quotation_project_types 的 id（新資料）或歷史 slug（舊資料）。 */
  projectTypeRef: string;
};

function hashQuery(hash: string): URLSearchParams {
  const raw = (hash || '').replace(/^#/, '');
  const index = raw.indexOf('?');
  return new URLSearchParams(index === -1 ? '' : raw.slice(index + 1));
}

/** 從 hash 讀 `?pitching=<id>`。沒有就回空字串。 */
export function readPitchingPrefillId(hash?: string): string {
  const value = hash ?? (typeof window === 'undefined' ? '' : window.location.hash);
  return hashQuery(value).get(PITCHING_PREFILL_PARAM)?.trim() ?? '';
}

/** 報價工具帶預填的 hash，例如 `#tools-center/quote-event?pitching=xxx`。 */
export function buildQuoteToolHash(kind: QuoteToolKind, pitchingId: string): string {
  const id = pitchingId.trim();
  const path = kind === 'event' ? 'tools-center/quote-event' : 'tools-center/quote-web';
  return id ? `#${path}?${PITCHING_PREFILL_PARAM}=${encodeURIComponent(id)}` : `#${path}`;
}

/**
 * 專案類型決定去哪個報價工具：BWL 活動與 BWG 禮品走活動報價，BWT 走開發報價。
 * 認不出來時預設活動報價（BWL 是主要開單量）。
 */
export function quoteToolKindForProjectType(
  ref: string | null | undefined,
  types: readonly Pick<QuotationProjectType, 'id' | 'code' | 'display' | 'section'>[] = [],
): QuoteToolKind {
  const byIdOrCode = projectTypeByIdOrCode(ref, types);
  const code = (byIdOrCode?.code || resolveProjectTypeCode(ref) || '').trim().toLowerCase();
  if (!code) return 'event';
  if (code.startsWith('bwt_')) return 'web';
  if (byIdOrCode?.section === 'system-dev') return 'web';
  return 'event';
}

/** `project_types` 新舊格式都可能是單值或陣列，統一取一個非空字串。 */
function projectTypeRefOf(raw: unknown): string {
  if (Array.isArray(raw)) {
    const first = raw.find((item) => typeof item === 'string' && item.trim());
    return typeof first === 'string' ? first.trim() : '';
  }
  return typeof raw === 'string' ? raw.trim() : '';
}

type PitchingRow = {
  id: string;
  pitching_code: string | null;
  client_name: string | null;
  display_name: string | null;
  description: string | null;
  project_types: unknown;
  assigned_pm_name: string | null;
};

/** 讀一筆 Pitching 的預填值；找不到或已刪除都回 null。 */
export async function fetchPitchingQuotePrefill(
  pitchingId: string,
): Promise<PitchingQuotePrefill | null> {
  const id = pitchingId.trim();
  if (!id) return null;
  const { data, error } = await supabase
    .from(QUOTATION_CLIENT_PROJECT_TABLE)
    .select('id,pitching_code,client_name,display_name,description,project_types,assigned_pm_name')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as unknown as PitchingRow;
  const customerName = (row.client_name || '').trim();
  const displayName = (row.display_name || '').trim();
  return {
    pitchingId: row.id,
    pitchingCode: (row.pitching_code || '').trim(),
    customerName: customerName || displayName,
    pmName: (row.assigned_pm_name || '').trim(),
    title: displayName || customerName,
    description: (row.description || '').trim(),
    projectTypeRef: projectTypeRefOf(row.project_types),
  };
}

/** 活動報價草稿套預填：不覆蓋使用者已填的值，project_id 一定寫。 */
export function prefillEventQuote(base: EventQuote, prefill: PitchingQuotePrefill): EventQuote {
  return {
    ...base,
    customer_name: base.customer_name?.trim() ? base.customer_name : prefill.customerName,
    pm: base.pm?.trim() ? base.pm : prefill.pmName,
    title: base.title?.trim() ? base.title : prefill.title,
    overview: base.overview?.trim() ? base.overview : prefill.description,
    project_id: prefill.pitchingId,
  };
}

/** 開發報價表單套預填，規則同上。 */
export function prefillWebQuoteForm(
  base: WebQuoteForm,
  prefill: PitchingQuotePrefill,
): WebQuoteForm {
  return {
    ...base,
    client: base.client?.trim() ? base.client : prefill.customerName,
    pm: base.pm?.trim() ? base.pm : prefill.pmName,
    title: base.title?.trim() ? base.title : prefill.title,
    brief: base.brief?.trim() ? base.brief : prefill.description,
  };
}

/** 把指定的 hash query 參數從網址拿掉（不新增 history）。 */
export function clearQuoteToolParam(name: string): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash.replace(/^#/, '');
  const index = hash.indexOf('?');
  if (index === -1) return;
  const path = hash.slice(0, index);
  const params = new URLSearchParams(hash.slice(index + 1));
  if (!params.has(name)) return;
  params.delete(name);
  const next = params.toString() ? `${path}?${params.toString()}` : path;
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}#${next}`,
    );
  } catch {
    window.location.hash = `#${next}`;
  }
}

/** 開單後把 `?pitching=` 從網址拿掉，避免重新整理又開一張新草稿。 */
export function clearPitchingPrefillParam(): void {
  clearQuoteToolParam(PITCHING_PREFILL_PARAM);
}
