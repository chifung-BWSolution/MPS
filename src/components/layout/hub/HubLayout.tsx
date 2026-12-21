import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SectionHeader } from '@/components/layout/modern/PageHero';
import { PagePillGroup, pagePillClass } from '@/components/layout/PageControls';
import { cn } from '@/lib/utils';

/**
 * 「系統設定」與「工具中心」共用的 Hub 版面元件（設計書 §2）。
 *
 * 兩個模組的主畫面都是同一套構成：Hero（用 PageHero）→ 藥丸列 →
 * 分段卡片。這裡只抽後兩者與卡片容器，Hero 與 KPI 帶沿用 PageHero，
 * 避免同一份頁頭在兩個模組各寫一次。
 */

export interface HubPill {
  id: string;
  label: string;
  count: number;
  icon?: LucideIcon;
  /** 未選中時的圖示色；選中一律白字。 */
  tone?: string;
}

export function HubPillBar({
  pills,
  value,
  onChange,
  ariaLabel,
}: {
  pills: HubPill[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}) {
  return (
    <PagePillGroup aria-label={ariaLabel}>
      {pills.map((pill) => {
        const Icon = pill.icon;
        const pressed = value === pill.id;
        return (
          <button
            key={pill.id}
            type="button"
            className={pagePillClass(pressed)}
            aria-pressed={pressed}
            onClick={() => onChange(pill.id)}
          >
            {Icon ? <Icon aria-hidden="true" size={14} style={!pressed && pill.tone ? { color: pill.tone } : undefined} /> : null}
            {pill.label}
            <span className={cn(pressed ? 'text-white/80' : 'text-muted-foreground')}>{pill.count}</span>
          </button>
        );
      })}
    </PagePillGroup>
  );
}

export function HubSection({
  index,
  title,
  count,
  description,
  dotClassName,
  action,
  children,
}: {
  index?: string;
  title: ReactNode;
  count?: ReactNode;
  description?: ReactNode;
  dotClassName?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="m-section">
      <SectionHeader
        index={index}
        title={title}
        count={count}
        description={description}
        dotClassName={dotClassName}
        action={action}
      />
      {children}
    </section>
  );
}

/** 卡片網格：設定頁與工具頁共用三欄，窄螢幕自動降為兩欄、一欄。 */
export function HubCardGrid({ children }: { children: ReactNode }) {
  return <div className="m-grid m-grid-3">{children}</div>;
}

export function HubEmpty({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div role="status" className="m-empty">
      <p className="text-[13px] font-medium text-[#0d1a2d]">{title}</p>
      {description ? <p className="mt-1 text-[12px] text-muted-foreground">{description}</p> : null}
      {action ? <div className="m-empty-actions">{action}</div> : null}
    </div>
  );
}
