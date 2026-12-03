import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface TapeProps {
  /** 讓警示帶填滿容器寬度（表格儲存格、區塊） */
  block?: boolean;
  /** 大區塊用的「未填寫」白底標籤 */
  label?: string;
  className?: string;
}

/** 紅色斜向警示帶；只在螢幕預覽出現，生成 PDF 時會隱藏。 */
export function QuoteMissingTape({ block = false, label, className }: TapeProps) {
  return (
    <span
      data-missing-tape="empty"
      aria-label="未填寫"
      className={cn(
        'quote-missing-tape inline-flex items-center justify-center align-middle',
        block ? 'flex w-full min-h-[20px]' : 'h-3.5 w-14',
        className,
      )}
    >
      {label ? <span className="quote-missing-label">{label}</span> : null}
    </span>
  );
}

/** 兼容舊名稱：未填欄位的短警示帶 */
export function QuoteMissingMark({ className }: { className?: string }) {
  return <QuoteMissingTape className={className} />;
}

interface WrapProps {
  /** true = 空白，顯示紅色警示帶 */
  blank: boolean;
  children?: ReactNode;
  /** 讓警示帶填滿容器（表格儲存格、標題等） */
  block?: boolean;
  className?: string;
}

/** 空白時顯示警示帶；有預設內容時把內容放在白底標籤內，外層仍顯示警示帶 */
export function QuoteMissingWrap({ blank, children, block = false, className }: WrapProps) {
  if (!blank) return <>{children}</>;

  const hasChildren =
    children !== undefined && children !== null && !(typeof children === 'string' && children === '');

  if (!hasChildren) {
    return <QuoteMissingTape block={block} className={className} />;
  }

  return (
    <span
      data-missing-tape="filled"
      className={cn(
        'quote-missing-tape inline-flex max-w-full items-center align-middle',
        block && 'flex w-full',
        className,
      )}
    >
      <span className="quote-missing-label">{children}</span>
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
