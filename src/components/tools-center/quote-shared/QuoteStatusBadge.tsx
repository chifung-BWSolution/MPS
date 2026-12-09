import { QUOTE_STATUS_LABEL, normalizeQuoteStatus } from '@/lib/quoteEsign';

const TONE: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-600',
  sent: 'bg-amber-50 text-amber-800',
  revision: 'bg-amber-50 text-amber-800',
  customer_signed: 'bg-teal-50 text-teal-800',
  completed: 'bg-emerald-50 text-emerald-700',
  declined: 'bg-rose-50 text-rose-700',
  voided: 'bg-rose-50 text-rose-700',
  superseded: 'bg-slate-100 text-slate-500',
};

export function QuoteStatusBadge({ status }: { status?: string | null }) {
  const normalized = normalizeQuoteStatus(status);
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${TONE[normalized]}`}>
      {QUOTE_STATUS_LABEL[normalized]}
    </span>
  );
}
