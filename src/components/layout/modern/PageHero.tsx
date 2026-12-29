import type { ReactNode } from 'react';
import { Check, Search, Sparkles } from 'lucide-react';

/**
 * 現代版面的標準頁頭（Full 變體）。
 *
 * 對應 designs/modern-redesign/design-spec-modern.md §4：
 * kicker → H1 + 圓點 + 徽章 → 說明 →（右側）搜尋／CTA → 四格數據 tile。
 * 只在 `.theme-modern` 之下使用；classic 頁面由 `PageHeader` 輸出 32px 標題與 14px 說明。
 */

export interface HeroStat {
  label: string;
  value: ReactNode;
  unit?: string;
  foot?: ReactNode;
  icon?: ReactNode;
}

export interface PageHeroProps {
  /** 頁首最上方的返回動作，例如模組內簽署台的返回鍵。 */
  backAction?: ReactNode;
  kicker?: ReactNode;
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  /** 右側主動作（按鈕、次要動作、右側註記）。 */
  actions?: ReactNode;
  /** 右側搜尋框；不傳就不顯示。 */
  search?: {
    value?: string;
    onChange?: (value: string) => void;
    placeholder?: string;
    ariaLabel?: string;
  };
  stats?: HeroStat[];
}

export function PageHero({
  backAction,
  kicker,
  title,
  badge,
  description,
  actions,
  search,
  stats,
}: PageHeroProps) {
  const hasRight = Boolean(search || actions);
  return (
    <section className="m-hero">
      <div className="m-hero-top">
        <div className="min-w-0">
          {backAction ? <div className="relative z-[1] mb-3 w-fit">{backAction}</div> : null}
          {kicker ? <span className="m-kicker">{kicker}</span> : null}
          <h1 className="m-hero-title">
            <span className="min-w-0">{title}</span>
            <span className="m-hero-dot" aria-hidden="true" />
            {badge ? (
              <span className="m-badge">
                <Check strokeWidth={2.6} aria-hidden="true" />
                {badge}
              </span>
            ) : null}
          </h1>
          {description ? <p className="m-hero-desc">{description}</p> : null}
        </div>

        {hasRight ? (
          <div className="m-hero-actions">
            {search ? (
              <label className="m-hero-search">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={search.value ?? ''}
                  onChange={(event) => search.onChange?.(event.target.value)}
                  placeholder={search.placeholder ?? '搜尋…'}
                  aria-label={search.ariaLabel ?? search.placeholder ?? '搜尋'}
                />
              </label>
            ) : null}
            {actions ? <div className="m-hero-cta-row">{actions}</div> : null}
          </div>
        ) : null}
      </div>

      {stats && stats.length > 0 ? (
        <div className="m-stats">
          {stats.map((stat) => (
            <div className="m-stat" key={stat.label}>
              <div className="m-stat-label">
                {stat.icon}
                {stat.label}
              </div>
              <div className="m-stat-value">
                {stat.value}
                {stat.unit ? <small>{stat.unit}</small> : null}
              </div>
              {stat.foot ? <div className="m-stat-foot">{stat.foot}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export interface SectionHeaderProps {
  index?: string;
  title: ReactNode;
  count?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** 例如分類色點。 */
  dotClassName?: string;
}

export function SectionHeader({
  index,
  title,
  count,
  description,
  action,
  dotClassName,
}: SectionHeaderProps) {
  return (
    <div className="m-section-head">
      <div className="min-w-0">
        <h2 className="m-section-title">
          {index ? <span className="m-section-index">{index}</span> : null}
          {dotClassName ? <span className={`h-1.5 w-1.5 rounded-full ${dotClassName}`} aria-hidden="true" /> : null}
          <span className="truncate">{title}</span>
          {count !== undefined && count !== null ? (
            <span className="m-section-count">{count}</span>
          ) : null}
        </h2>
        {description ? <p className="m-section-desc">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** 頁尾的小提示條；圖示固定用 sparkle，語氣保持低調。 */
export function ModernNote({ children }: { children: ReactNode }) {
  return (
    <div className="m-note">
      <Sparkles aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
