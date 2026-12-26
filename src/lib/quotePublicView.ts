import { normalizeEventQuote } from './eventQuote.ts';
import type { PublicQuoteDto } from '@/lib/quoteEsign';
import { normalizeWebQuote } from './webQuoteTemplates.ts';
import type { EventQuote } from '@/types/eventQuote';
import type { QuoteGalleryImage, QuoteImageCategory, QuoteResourceScope } from '@/types/quoteResources';
import type { ProjectAcceptanceForm } from '@/types/projectAcceptance';
import type { WebQuote } from '@/types/webQuote';

export type QuotePreviewOverlay = {
  customerImageUrl?: string;
  customerName?: string;
  customerTitle?: string;
  signedAt?: string;
  companyStamped?: boolean;
  docType?: 'quotation' | 'invoice' | 'receipt';
  documentNo?: string;
};

export function overlayFromDto(dto: PublicQuoteDto, documentNo?: string): QuotePreviewOverlay {
  const customer = dto.signatures.find((item) => item.side === 'customer');
  const company = dto.signatures.some((item) => item.side === 'company') || dto.status === 'completed';
  return {
    customerImageUrl: customer?.image_url || undefined,
    customerName: customer?.signer_name,
    customerTitle: customer?.signer_title,
    signedAt: customer?.signed_at,
    companyStamped: company,
    docType: dto.doc_type,
    documentNo,
  };
}

export function eventQuoteFromPublic(dto: PublicQuoteDto): EventQuote {
  const event = dto.event;
  if (!event) throw new Error('這不是活動報價');
  return normalizeEventQuote({
    customer_name: dto.customer_name,
    phone: event.phone,
    quote_date: dto.quote_date,
    pm: dto.pm,
    title: dto.title,
    event_date: event.event_date,
    event_time: event.event_time,
    event_venue: event.event_venue,
    attendees: event.attendees,
    overview: event.overview,
    items: event.items,
    optional_items: event.optional_items,
    discount_enabled: event.discount_enabled,
    discount_type: event.discount_type,
    discount_value: event.discount_value,
    note: event.note,
    installments: event.installments,
    payment_1: event.payment_1,
    payment_2: event.payment_2,
    appendix_image_ids: dto.appendix.map((image) => image.id),
    currency: dto.currency,
    doc_type: dto.doc_type,
    terms_text: event.terms_text,
    weather_text: event.weather_text,
    payee_company: event.payee_company,
    payee_bank: event.payee_bank,
    payment_method: event.payment_method,
    show_stamp: event.show_stamp,
    status: dto.status,
    version: dto.version,
    quote_no: dto.quote_no,
    invoice_no: dto.invoice_no,
    receipt_no: dto.receipt_no,
  });
}

export function webQuoteFromPublic(dto: PublicQuoteDto): WebQuote {
  const web = dto.web;
  if (!web) throw new Error('這不是開發報價');
  return normalizeWebQuote({
    no: dto.quote_no,
    client: dto.customer_name,
    type: web.type,
    monthly: web.monthly,
    quote_date: dto.quote_date,
    status: dto.status,
    version: dto.version,
    invoice_no: dto.invoice_no,
    receipt_no: dto.receipt_no,
    form: {
      type: web.type,
      title: dto.title,
      client: dto.customer_name,
      contact: web.contact,
      no: dto.quote_no,
      date: dto.quote_date,
      pm: dto.pm,
      monthly: web.monthly,
      freeMonths: web.free_months,
      years: web.years,
      monthlyDesc: web.monthly_desc,
      delivery: web.delivery,
      planIntro: web.plan_intro,
      devDesc: web.dev_desc,
      payDeposit: web.pay_deposit,
      payFinal: web.pay_final,
      payMonthly: web.pay_monthly,
      terms: web.terms,
      brief: web.brief,
      discountType: web.discount_type,
      discountValue: web.discount_value,
      showMonthlyTotal: web.show_monthly_total,
      prepayMonths: web.prepay_months,
      stamp: web.stamp,
      appendix_image_ids: dto.appendix.map((image) => image.id),
      doc_type: dto.doc_type,
    },
    items: web.items,
  });
}

/**
 * 公開驗收單 DTO → 預覽／PDF 用的表單模型。
 * show_amount = false 時後端根本不回傳 price / total，這裡補 0 只為型別完整；
 * AcceptancePreview 會依 showAmount 完全不渲染任何金額欄位。
 */
export function acceptanceFromPublic(dto: PublicQuoteDto): ProjectAcceptanceForm {
  const a = dto.acceptance;
  if (!a) throw new Error('這不是驗收單');
  const monthly = a.monthly ?? (a.has_monthly_plan ? 1 : 0);
  return {
    no: a.no || dto.quote_no || '',
    title: a.title || dto.title || '',
    providerName: a.provider_name || 'BW Solution Limited',
    clientCompany: a.client_company || a.client || dto.customer_name || '',
    contactPerson: a.contact_person || '',
    client: a.client || dto.customer_name || '',
    contact: a.contact || '',
    pm: a.pm || dto.pm || '',
    sourceQuoteNo: a.source_quote_no || '',
    projectType: a.project_type || 'custom',
    platformDesc: a.platform_desc || '',
    deliveryDate: a.delivery_date || '',
    warrantyStartDate: a.warranty_start_date || '',
    warrantyMonths: a.warranty_months ?? 0,
    brief: a.brief || '',
    showAmount: a.show_amount === true,
    total: a.total ?? 0,
    discountType: a.discount_type === 'amount' ? 'amount' : 'percent',
    discountValue: a.discount_value ?? 0,
    monthly,
    freeMonths: a.free_months ?? 0,
    years: a.years ?? 0,
    payMonthly: a.pay_monthly || '每年預繳',
    monthlyDesc: a.monthly_desc || '',
    showFinalPayment: a.show_amount === true && a.show_final_payment === true,
    finalPercent: a.final_percent ?? 30,
    finalAmountOverride: a.final_amount ?? 0,
    payFinal: a.pay_final ?? '',
    delivery: a.delivery || '',
    acceptanceStatement: a.acceptance_statement || '',
    stamp: false,
    items: (a.items || []).map((item) => ({
      title: item.title || '',
      bullets: item.bullets || '',
      ...(item.spec_note ? { spec_note: item.spec_note } : {}),
      price: item.price ?? 0,
      accepted: item.accepted !== false,
      ...(item.acceptance_note ? { acceptance_note: item.acceptance_note } : {}),
    })),
  };
}

export function galleryFromPublic(dto: PublicQuoteDto): {
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
} {
  // 驗收單沒有附錄圖庫；型別上沿用 web scope，實際回傳空陣列。
  const scope: QuoteResourceScope = dto.kind === 'acceptance' ? 'web' : dto.kind;
  const categories: QuoteImageCategory[] = [];
  const seen = new Set<string>();
  for (const image of dto.appendix) {
    if (!image.category_id || seen.has(image.category_id)) continue;
    seen.add(image.category_id);
    categories.push({
      id: image.category_id,
      scope,
      name: image.category_name,
      sort_order: 0,
    });
  }
  return {
    categories,
    images: dto.appendix.map((image) => ({
      id: image.id,
      scope,
      category_id: image.category_id,
      name: image.name,
      storage_path: image.storage_path,
      width: null,
      height: null,
      size_bytes: null,
    })),
  };
}
