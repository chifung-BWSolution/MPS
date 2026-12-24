import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';

export interface ContentPageHeaderProps {
  title: string;
  subtitle?: string | null;
  /** 小型標籤（例如站點名稱、zone 標籤） */
  eyebrow?: ReactNode;
  /** 右側主要動作 */
  actions?: ReactNode;
  /** 標題下方的補充資訊（例如統計、篩選） */
  meta?: ReactNode;
  className?: string;
}

/**
 * 頁標題（PRD §8.1）：交給全站 `PageHeader`。
 * 全部 content 頁面共用，避免標題樣式漂移。
 */
export function ContentPageHeader({
  title,
  subtitle,
  eyebrow,
  actions,
  meta,
  className,
}: ContentPageHeaderProps) {
  const { layoutTheme } = useApp();
  const kicker = typeof eyebrow === 'string' && eyebrow.trim() ? eyebrow : '工具中心';

  return (
    <div className={cn('space-y-3', className)}>
      {layoutTheme !== 'modern' && eyebrow ? (
        <div className="mb-1.5 flex items-center gap-2 text-[12px] font-semibold text-teal-700">{eyebrow}</div>
      ) : null}
      <PageHeader
        kicker={kicker}
        title={title}
        description={subtitle || undefined}
        actions={actions}
      />
      {layoutTheme === 'modern' && eyebrow && typeof eyebrow !== 'string' ? <div>{eyebrow}</div> : null}
      {meta ? <div>{meta}</div> : null}
    </div>
  );
}
