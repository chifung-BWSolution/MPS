export type InquiryOrigin = 'emailmeform' | 'form';

export function inquiryOrigin(value: string | null | undefined): InquiryOrigin {
  return value === 'form' ? 'form' : 'emailmeform';
}

export function inquiryOriginLabel(value: string | null | undefined): string {
  return inquiryOrigin(value) === 'form' ? '表格' : 'EmailMeForm';
}

export function inquiryOriginClass(value: string | null | undefined): string {
  return inquiryOrigin(value) === 'form' ? 'bg-sky-100 text-sky-950' : 'bg-amber-100 text-amber-950';
}
