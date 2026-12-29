import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHero, type HeroStat, type PageHeroProps } from '@/components/layout/modern/PageHero';
import { PageMetricCard, PageMetricGrid } from '@/components/layout/PageControls';

/** 經典版面多數頁面共用的標題樣式。 */
export const CLASSIC_PAGE_TITLE_CLASS = 'text-[32px] font-bold tracking-tight';
/** 經典版面多數頁面共用的說明樣式。 */
export const CLASSIC_PAGE_DESCRIPTION_CLASS = 'mt-1 text-[14px] text-muted-foreground';

export interface PageHeaderProps {
  /** 頁首最上方的返回動作；工具中心等沒有來源頁的頁面不傳。 */
  backAction?: ReactNode;
  kicker?: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  search?: PageHeroProps['search'];
  stats?: HeroStat[];
  /** 經典版面標題下方的補充列，例如最後更新時間。現代版面改由 badge 顯示。 */
  footnote?: ReactNode;
  className?: string;
}

/**
 * 全站標準頁頭。
 *
 * - 現代：交給 `PageHero`（kicker、徽章、搜尋）；數據卡放在 hero 下方，對齊 Pitching。
 * - 經典：32px 粗體標題 + 14px muted 說明，右側可放動作。
 */
export function PageHeader({
  backAction,
  kicker,
  title,
  badge,
  description,
  actions,
  search,
  stats,
  footnote,
  className,
}: PageHeaderProps) {
  const { layoutTheme } = useApp();

  const statsBand =
    stats && stats.length > 0 ? (
      <PageMetricGrid className={cn('mt-6', stats.length === 5 && 'xl:grid-cols-5')}>
        {stats.map((stat) => (
          <PageMetricCard
            key={stat.label}
            label={stat.label}
            value={stat.value}
            icon={stat.icon}
            unit={stat.unit}
            foot={stat.foot}
          />
        ))}
      </PageMetricGrid>
    ) : null;

  if (layoutTheme === 'modern') {
    return (
      <div className={cn(className)}>
        <PageHero
          backAction={backAction}
          kicker={kicker}
          title={title}
          badge={badge}
          description={description}
          actions={actions}
          search={search}
        />
        {statsBand}
      </div>
    );
  }

  const hasRight = Boolean(actions || search);

  return (
    <div className={cn(className)}>
      <div className={hasRight ? 'flex flex-wrap items-start justify-between gap-3' : undefined}>
        <div className="min-w-0">
          {backAction ? <div className="mb-[10px] w-fit">{backAction}</div> : null}
          <h1 className={CLASSIC_PAGE_TITLE_CLASS}>{title}</h1>
          {description ? <p className={CLASSIC_PAGE_DESCRIPTION_CLASS}>{description}</p> : null}
          {badge ? <p className="mt-1 text-[13px] text-muted-foreground">{badge}</p> : null}
          {footnote ? <div className="mt-1 text-[11px] text-muted-foreground">{footnote}</div> : null}
        </div>
        {hasRight ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {search ? (
              <label className="flex h-8 w-full items-center gap-2 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 sm:w-[240px]">
                <Search size={14} className="shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={search.value ?? ''}
                  onChange={(event) => search.onChange?.(event.target.value)}
                  placeholder={search.placeholder ?? '搜尋…'}
                  aria-label={search.ariaLabel ?? search.placeholder ?? '搜尋'}
                  className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-[#0d1a2d] outline-none placeholder:text-muted-foreground"
                />
              </label>
            ) : null}
            {actions}
          </div>
        ) : null}
      </div>
      {statsBand}
    </div>
  );
}
