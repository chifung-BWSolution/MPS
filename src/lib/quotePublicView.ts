import { normalizeEventQuote } from '@/lib/eventQuote';
import type { PublicQuoteDto } from '@/lib/quoteEsign';
import { normalizeWebQuote } from '@/lib/webQuoteTemplates';
import type { EventQuote } from '@/types/eventQuote';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/quoteResources';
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

export function galleryFromPublic(dto: PublicQuoteDto): {
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
} {
  const categories: QuoteImageCategory[] = [];
  const seen = new Set<string>();
  for (const image of dto.appendix) {
    if (!image.category_id || seen.has(image.category_id)) continue;
    seen.add(image.category_id);
    categories.push({
      id: image.category_id,
      scope: dto.kind,
      name: image.category_name,
      sort_order: 0,
    });
  }
  return {
    categories,
    images: dto.appendix.map((image) => ({
      id: image.id,
      scope: dto.kind,
      category_id: image.category_id,
      name: image.name,
      storage_path: image.storage_path,
      width: null,
      height: null,
      size_bytes: null,
    })),
  };
}
