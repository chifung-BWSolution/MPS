import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 未填欄位的圓形「///」警示標記；只在螢幕預覽出現，生成 PDF 時會隱藏。 */
export function QuoteMissingMark({ className }: { className?: string }) {
  return (
    <span
      data-missing-mark="true"
      aria-label="未填寫"
      className={cn(
        'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-red-500 text-[7px] font-bold leading-none tracking-[-0.16em] text-red-500 align-middle',
        className,
      )}
    >
      ///
    </span>
  );
}

interface WrapProps {
  /** true = 空白，顯示紅色虛線框與 /// 標記 */
  blank: boolean;
  children?: ReactNode;
  /** 讓虛線框填滿容器（表格儲存格、標題等） */
  block?: boolean;
  className?: string;
}

/** 紅色虛線外框；有子內容時把內容一併框住（例如使用預設文案的欄位） */
export function QuoteMissingWrap({ blank, children, block = false, className }: WrapProps) {
  if (!blank) return <>{children}</>;
  return (
    <span
      className={cn(
        'quote-missing-wrap inline-flex max-w-full items-center gap-1 align-middle',
        block && 'flex w-full',
        className,
      )}
    >
      <QuoteMissingMark />
      {children === undefined || children === null ? null : (
        <span className="min-w-0">{children}</span>
      )}
    </span>
  );
}

interface ValueProps {
  value: unknown;
  children?: ReactNode;
  block?: boolean;
  className?: string;
}

/** 字串／數字空白檢查：null、undefined、空字串視為未填；0 視為已填 */
export function QuoteMissingValue({ value, children, block = false, className }: ValueProps) {
  const blank =
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '');
  return (
    <QuoteMissingWrap blank={blank} block={block} className={className}>
      {children ?? (value as ReactNode)}
    </QuoteMissingWrap>
  );
}
