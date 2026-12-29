/**
 * Pitching → 報價單的純映射（無 IO）。
 *
 * 從 `quotePrefillFromPitching` 拆出來，只為讓這些規則能被 node 測試直接 import
 * ——原模組會拉 `@/lib/supabase`，node 解析不了 `@/` 別名。
 */
import { parseQuoteItems, type PitchingQuoteItem } from '../data/pitchingData.ts';
import type { EventQuote, EventQuoteItem } from '../types/eventQuote.ts';
import type { WebQuoteForm } from '../types/webQuote.ts';

export type PitchingQuotePrefill = {
  /** quotation_client_project.id，會寫進報價單的 project_id。 */
  pitchingId: string;
  /** 提案／追蹤編號，例如 BWL-B26-004。 */
  pitchingCode: string;
  /** 報價單客戶欄用：公司名優先，沒有公司名才退回聯絡人。 */
  customerName: string;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  pmName: string;
  title: string;
  description: string;
  /** quotation_project_types 的 id（新資料）或歷史 slug（舊資料）。 */
  projectTypeRef: string;
  /** 活動／交付日期（YYYY-MM-DD），來自 quotation_client_project.handover_date。 */
  eventDate: string;
  eventTime: string;
  eventVenue: string;
  estimatedPax: number | null;
  /** Pitching 的提案項目明細（含 AI 助手生成）。 */
  items: PitchingQuoteItem[];
};

/**
 * 提案項目 → 報價單項目。報價單是單行總價，這裡把「數量 × 建議單價」折算成 price，
 * 不新增數量／單價欄，也不動 PDF 版面。分類保留，否則歸到「提案項目」。
 */
export function toEventQuoteItems(items: readonly PitchingQuoteItem[]): EventQuoteItem[] {
  return items
    .filter((item) => item.name.trim())
    .map((item) => ({
      category: (item.category || '').trim() || '提案項目',
      name: item.name.trim(),
      description: item.description ?? '',
      price: Math.round(item.quantity * item.unit_price),
    }));
}

/** 活動報價草稿套預填：不覆蓋使用者已填的值，project_id 一定寫。 */
export function prefillEventQuote(base: EventQuote, prefill: PitchingQuotePrefill): EventQuote {
  const prefilledItems = toEventQuoteItems(prefill.items);
  return {
    ...base,
    customer_name: base.customer_name?.trim() ? base.customer_name : prefill.customerName,
    phone: base.phone?.trim() ? base.phone : prefill.phone,
    pm: base.pm?.trim() ? base.pm : prefill.pmName,
    title: base.title?.trim() ? base.title : prefill.title,
    overview: base.overview?.trim() ? base.overview : prefill.description,
    event_date: base.event_date?.trim() ? base.event_date : prefill.eventDate,
    event_time: base.event_time?.trim() ? base.event_time : prefill.eventTime,
    event_venue: base.event_venue?.trim() ? base.event_venue : prefill.eventVenue,
    attendees: base.attendees?.trim()
      ? base.attendees
      : prefill.estimatedPax == null
        ? base.attendees
        : `${prefill.estimatedPax} 人`,
    items: base.items.length ? base.items : prefilledItems,
    project_id: prefill.pitchingId,
  };
}

/** 開發報價表單套預填，規則同上；開發報價有獨立的 client / contact 兩欄。 */
export function prefillWebQuoteForm(
  base: WebQuoteForm,
  prefill: PitchingQuotePrefill,
): WebQuoteForm {
  return {
    ...base,
    client: base.client?.trim() ? base.client : prefill.customerName,
    contact: base.contact?.trim() ? base.contact : prefill.contactName,
    pm: base.pm?.trim() ? base.pm : prefill.pmName,
    title: base.title?.trim() ? base.title : prefill.title,
    brief: base.brief?.trim() ? base.brief : prefill.description,
  };
}

/** 把 Pitching 列上的髒資料整理成預填值；抽成純函數方便測試。 */
export function buildPitchingQuotePrefill(input: {
  id: string;
  pitching_code: string | null;
  client_name: string | null;
  display_name: string | null;
  description: string | null;
  project_types: unknown;
  assigned_pm_name: string | null;
  handover_date: string | null;
  event_time: string | null;
  event_venue: string | null;
  estimated_pax: number | null;
  quote_items: unknown;
  client?: {
    company_name_zh: string | null;
    company_name_en: string | null;
    contact_person: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  mainPmName?: string | null;
  projectTypeRef: string;
}): PitchingQuotePrefill {
  const client = input.client;
  const companyName = (client?.company_name_zh || client?.company_name_en || '').trim();
  const contactName = (client?.contact_person || '').trim();
  const phone = (client?.phone || '').trim();
  const email = (client?.email || '').trim();
  // 沒有 client_id（舊資料）才退回 client_name；它可能含電話，只當最後手段。
  const customerName = companyName || contactName || (input.client_name || '').trim();
  const displayName = (input.display_name || '').trim();
  const pmName = (input.mainPmName || '').trim() || (input.assigned_pm_name || '').trim();

  return {
    pitchingId: input.id,
    pitchingCode: (input.pitching_code || '').trim(),
    customerName,
    companyName,
    contactName,
    phone,
    email,
    pmName,
    title: displayName || customerName,
    description: (input.description || '').trim(),
    projectTypeRef: input.projectTypeRef,
    eventDate: (input.handover_date || '').slice(0, 10),
    eventTime: (input.event_time || '').trim(),
    eventVenue: (input.event_venue || '').trim(),
    estimatedPax: input.estimated_pax != null ? Number(input.estimated_pax) : null,
    items: parseQuoteItems(input.quote_items),
  };
}
