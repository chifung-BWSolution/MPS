import type { ReactNode } from 'react';

/**
 * 工具結果頁的共用外框。
 *
 * 結果頁是獨立網址（`?result=<runId>`）；「返回編輯」與操作按鈕都放在頁首，
 * 頁面本身直接由目錄、摘要與逐段內容開始。
 */

export const RESULT_PRIMARY_BUTTON =
  'inline-flex h-9 items-center gap-1.5 rounded-md bg-teal-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50';

export const RESULT_SECONDARY_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white px-3 text-[12px] font-medium text-[#0d1a2d]/80 transition-colors hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700 disabled:cursor-not-allowed disabled:opacity-50';

type ResultStateTone = 'loading' | 'error' | 'neutral';

const TONE_STYLES: Record<ResultStateTone, { icon: string; ring: string }> = {
  loading: { icon: 'bg-teal-50 text-teal-700', ring: 'border-[rgba(13,26,45,0.08)]' },
  error: { icon: 'bg-rose-50 text-rose-600', ring: 'border-rose-200' },
  neutral: { icon: 'bg-slate-100 text-slate-600', ring: 'border-[rgba(13,26,45,0.08)]' },
};

export function ResultStateCard({
  tone = 'neutral',
  icon,
  title,
  description,
  children,
}: {
  tone?: ResultStateTone;
  icon: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  const styles = TONE_STYLES[tone];
  return (
    <section
      role={tone === 'error' ? 'alert' : tone === 'loading' ? 'status' : undefined}
      className={`rounded-lg border bg-white p-8 shadow-card ${styles.ring}`}
    >
      <div className="mx-auto flex max-w-md flex-col items-center text-center">
        <div className={`grid h-12 w-12 place-items-center rounded-full ${styles.icon}`}>{icon}</div>
        <h2 className="mt-3 text-[16px] font-bold text-[#0d1a2d]">{title}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
        {children ? <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div> : null}
      </div>
    </section>
  );
}

export function formatResultMoment(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-HK', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** 目錄按鈕用；以 scroll-margin 預留頂部黏著列的高度。 */
export function scrollToResultSection(id: string): void {
  if (typeof document === 'undefined') return;
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** 所有結果頁 section 共用的捲動預留高度（只留固定頁首，沒有第二條工具列）。 */
export const RESULT_SECTION_OFFSET = 'scroll-mt-[calc(48px+var(--app-banner-h)+16px)]';
