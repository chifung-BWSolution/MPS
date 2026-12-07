/**
 * SEO 雷達 · 分頁切換（候選詞／關鍵字庫）
 *
 * 純呈現：不持有狀態，active 由網址（hash）決定，onChange 交給頁面寫回網址。
 */

import { cn } from '@/lib/utils';
import type { SeoRadarTab } from '@/lib/seoRadarRoute';

const TAB_LABEL: Record<SeoRadarTab, string> = {
  pages: '待檢視頁面',
  candidates: '候選詞',
  library: '關鍵字庫',
};

const TAB_ORDER: SeoRadarTab[] = ['pages', 'candidates', 'library'];

export interface SeoRadarTabsProps {
  active: SeoRadarTab;
  onChange: (tab: SeoRadarTab) => void;
  candidateCount: number;
  /** 尚未載入時給 null，不顯示數字 */
  pageCount: number | null;
  /** 尚未載入時給 null，不顯示數字（分頁只在切過去時才查資料） */
  libraryCount: number | null;
}

export function SeoRadarTabs({
  active,
  onChange,
  candidateCount,
  pageCount,
  libraryCount,
}: SeoRadarTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="SEO 雷達分頁"
      className="inline-flex items-center gap-1 rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-1 shadow-card"
    >
      {TAB_ORDER.map((tab) => {
        const isActive = tab === active;
        const count = tab === 'candidates' ? candidateCount : tab === 'pages' ? pageCount : libraryCount;
        return (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls={`seo-radar-panel-${tab}`}
            onClick={() => onChange(tab)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors',
              isActive
                ? 'bg-teal-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )}
          >
            {TAB_LABEL[tab]}
            {typeof count === 'number' && (
              <span
                className={cn(
                  'tabular-nums text-[11px]',
                  isActive ? 'text-white/80' : 'text-slate-400',
                )}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
