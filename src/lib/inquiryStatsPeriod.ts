export const INQUIRY_PERIOD_DAYS = [30, 60, 90, 180, 360] as const;

export type InquiryPeriodDays = (typeof INQUIRY_PERIOD_DAYS)[number];

export function hongKongDate(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Hong_Kong',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addIsoDays(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function inquiryPeriodRange(days: number, end = hongKongDate(0)): { from: string; to: string } {
  return { from: addIsoDays(end, -(days - 1)), to: end };
}

export function matchingInquiryPeriod(from: string, to: string, end = hongKongDate(0)): InquiryPeriodDays | null {
  if (to !== end) return null;
  return INQUIRY_PERIOD_DAYS.find((days) => inquiryPeriodRange(days, end).from === from) ?? null;
}

export function splitInquiryDateRange(from: string, to: string, maxDays = 30): Array<{ from: string; to: string }> {
  const chunks: Array<{ from: string; to: string }> = [];
  let cursor = from;
  while (cursor <= to) {
    const chunkEnd = addIsoDays(cursor, maxDays - 1);
    const end = chunkEnd < to ? chunkEnd : to;
    chunks.push({ from: cursor, to: end });
    cursor = addIsoDays(end, 1);
  }
  return chunks;
}

export function previousInquiryPeriod(from: string, to: string): { from: string; to: string } {
  const start = Date.parse(`${from}T00:00:00Z`);
  const finish = Date.parse(`${to}T00:00:00Z`);
  const days = Math.round((finish - start) / 86400000) + 1;
  const prevTo = addIsoDays(from, -1);
  return { from: addIsoDays(prevTo, -(days - 1)), to: prevTo };
}

export function formatHkd(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(Number(amount))) return '—';
  return new Intl.NumberFormat('zh-HK', {
    style: 'currency',
    currency: 'HKD',
    maximumFractionDigits: 0,
  }).format(Number(amount));
}

export function formatCount(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('zh-HK');
}

export function formatDelta(current: number, previous: number): string {
  if (previous === 0 && current === 0) return '—';
  if (previous === 0) return '新增';
  const pct = ((current - previous) / previous) * 100;
  const rounded = Math.round(pct);
  if (rounded === 0) return '0%';
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

export function costPerInquiry(spend: number, submits: number): number | null {
  if (submits <= 0) return null;
  return spend / submits;
}
