export type InquiryOrigin = 'emailmeform' | 'form' | 'email';

export function inquiryOrigin(value: string | null | undefined): InquiryOrigin {
  if (value === 'form') return 'form';
  if (value === 'email') return 'email';
  return 'emailmeform';
}

export function inquiryOriginLabel(value: string | null | undefined): string {
  const origin = inquiryOrigin(value);
  if (origin === 'form') return '表格';
  if (origin === 'email') return '電郵查詢';
  return 'EmailMeForm';
}

export function inquiryOriginClass(value: string | null | undefined): string {
  const origin = inquiryOrigin(value);
  if (origin === 'form') return 'bg-sky-100 text-sky-950';
  if (origin === 'email') return 'bg-violet-100 text-violet-950';
  return 'bg-amber-100 text-amber-950';
}
