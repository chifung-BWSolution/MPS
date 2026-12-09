import { supabase } from '@/lib/supabase';
import { invokeContentFunction } from '@/lib/contentApi';
import { eventQuoteFromRow } from '@/lib/eventQuote';
import { webQuoteFromRow } from '@/lib/webQuoteTemplates';
import type { EventQuote } from '@/types/eventQuote';
import type { WebQuote } from '@/types/webQuote';
import type { PublicQuoteDto, QuoteKind } from '@/lib/quoteEsign';

const SIGNATURE_BUCKET = 'quote-signatures';

export function isMissingQuoteColumn(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const text = [shape?.message, shape?.details].filter(Boolean).join(' ');
  return shape?.code === 'PGRST204' || /column .* does not exist|schema cache/i.test(text);
}

const EVENT_LIFECYCLE = [
  'version',
  'supersedes_id',
  'project_id',
  'invoice_no',
  'receipt_no',
  'invoice_trigger',
  'declined_reason',
  'quote_no',
] as const;

const WEB_LIFECYCLE = [
  'status',
  'version',
  'supersedes_id',
  'project_id',
  'invoice_no',
  'receipt_no',
  'invoice_trigger',
  'declined_reason',
] as const;

export function legacyEventWrite(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  for (const key of EVENT_LIFECYCLE) delete copy[key];
  return copy;
}

export function legacyWebWrite(row: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...row };
  for (const key of WEB_LIFECYCLE) delete copy[key];
  return copy;
}

export function quotePublic<T>(body: Record<string, unknown>): Promise<T> {
  return invokeContentFunction<T>('quote-public', body);
}

export async function uploadQuoteFile(path: string, token: string, file: Blob, contentType: string): Promise<void> {
  const { error } = await supabase.storage.from(SIGNATURE_BUCKET).uploadToSignedUrl(path, token, file, {
    contentType,
  });
  if (error) throw new Error(error.message);
}

export async function fetchEventQuote(id: string): Promise<EventQuote> {
  const full =
    'id,customer_name,phone,quote_date,pm,title,event_date,event_venue,currency,payload,status,created_at,updated_at,version,supersedes_id,project_id,invoice_no,receipt_no,invoice_trigger,declined_reason,quote_no';
  let result = await supabase.from('event_quotes').select(full).eq('id', id).single();
  if (result.error && isMissingQuoteColumn(result.error)) {
    result = await supabase
      .from('event_quotes')
      .select('id,customer_name,phone,quote_date,pm,title,event_date,event_venue,currency,payload,status,created_at,updated_at')
      .eq('id', id)
      .single();
  }
  if (result.error || !result.data) throw new Error(result.error?.message || '找不到報價單');
  return eventQuoteFromRow(result.data);
}

export async function fetchWebQuote(id: string): Promise<WebQuote> {
  const full =
    'id,no,client,type,total,monthly,quote_date,payload,created_at,updated_at,status,version,supersedes_id,project_id,invoice_no,receipt_no,invoice_trigger,declined_reason';
  let result = await supabase.from('web_quotes').select(full).eq('id', id).single();
  if (result.error && isMissingQuoteColumn(result.error)) {
    result = await supabase
      .from('web_quotes')
      .select('id,no,client,type,total,monthly,quote_date,payload,created_at,updated_at')
      .eq('id', id)
      .single();
  }
  if (result.error || !result.data) throw new Error(result.error?.message || '找不到報價單');
  return webQuoteFromRow(result.data);
}

export async function fetchUnreadCounts(kind: QuoteKind): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('quote_comments')
    .select('quote_id')
    .eq('quote_kind', kind)
    .eq('author_side', 'customer')
    .is('read_at', null);
  if (error) return {};
  const counts: Record<string, number> = {};
  for (const row of (data || []) as Array<{ quote_id: string }>) {
    counts[row.quote_id] = (counts[row.quote_id] || 0) + 1;
  }
  return counts;
}

export type SignedPdfTicket = {
  url: string;
  sha256: string | null;
  file_name: string;
  quote_date: string;
  customer_name: string;
  title: string;
};

export async function fetchProjectSignedPdf(projectId: string): Promise<SignedPdfTicket | null> {
  const event = await supabase
    .from('event_quotes')
    .select('id')
    .eq('project_id', projectId)
    .eq('status', 'completed')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!event.error && event.data?.id) {
    return quotePublic<SignedPdfTicket>({ action: 'staff_signed_pdf', kind: 'event', quote_id: event.data.id });
  }
  const web = await supabase
    .from('web_quotes')
    .select('id')
    .eq('project_id', projectId)
    .eq('status', 'completed')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!web.error && web.data?.id) {
    return quotePublic<SignedPdfTicket>({ action: 'staff_signed_pdf', kind: 'web', quote_id: web.data.id });
  }
  return null;
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export type { PublicQuoteDto };
