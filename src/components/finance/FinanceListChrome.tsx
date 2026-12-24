import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageMetricCard } from '@/components/layout/PageControls';
import { applyLocationHash, appHrefClickProps } from '@/lib/appNavigation';
import { FINANCE_PROJECT_TYPE_OPTIONS } from '@/lib/financeProjectType';
import { financeRowHref } from '@/lib/financeLedgers';
import { openQuotationProjectDetail } from '@/lib/quotationProjectNavigation';
import { buildWebsiteDetailHash } from '@/lib/websiteNavigation';

export const financeHeaderClass =
  'text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3';

export function FinancePageFrame({
  title,
  description,
  lastSyncedAt,
  error,
  loading,
  sticky = false,
  stats,
  toolbar,
  children,
}: {
  title: string;
  description: string;
  lastSyncedAt?: string | null;
  error?: string | null;
  loading: boolean;
  /** 標題、摘要與篩選列凍結在頂部，只有下方列表滾動。 */
  sticky?: boolean;
  /** 摘要卡列（放在標題與篩選列之間）。 */
  stats?: ReactNode;
  /** 搜尋／篩選／主要操作列。 */
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  void lastSyncedAt;

  const titleBlock = (
    <PageHeader
      kicker="會計財務"
      title={title}
      description={description}
    />
  );

  const header = (
    <>
      {titleBlock}
      {stats}
      {toolbar ? <div className="page-filter-controls">{toolbar}</div> : null}
    </>
  );

  return (
    <div className="space-y-6">
      {isModern ? (
        <div className="space-y-6">
          {titleBlock}
          {stats}
          {toolbar ? <div className="page-filter-controls m-toolbar">{toolbar}</div> : null}
        </div>
      ) : sticky ? (
        <div className="sticky top-[var(--app-top-h)] z-30 -mx-6 px-6 pt-1 pb-3 space-y-3 bg-[#f5f8fc]/95 backdrop-blur-sm border-b border-[rgba(13,26,45,0.06)]">
          {header}
        </div>
      ) : (
        header
      )}

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          載入失敗：{error}
        </div>
      )}

      {loading ? (
        <div className="text-[13px] text-muted-foreground py-12 text-center">載入中…</div>
      ) : (
        children
      )}
    </div>
  );
}

export function FinanceStatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string | number;
  accent?: string;
}) {
  return <PageMetricCard label={label} value={value} valueClassName={accent} />;
}

export function FinanceSearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative flex-1 min-w-[200px] max-w-sm">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={14} />
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full pl-9 pr-4 py-2 text-[13px] text-[#0d1a2d] border border-border rounded-md bg-white placeholder:text-[#0d1a2d] focus:outline-none focus:ring-1 focus:ring-teal-500"
      />
    </div>
  );
}

export function FinanceFilterSelect({
  value,
  onChange,
  children,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  ariaLabel: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
      className="text-[13px] text-[#0d1a2d] border border-border rounded-md px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
    >
      {children}
    </select>
  );
}

export function FinanceProjectTypeFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <FinanceFilterSelect value={value} onChange={onChange} ariaLabel="項目類型">
      <option value="all">全部項目類型</option>
      {FINANCE_PROJECT_TYPE_OPTIONS.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label}
        </option>
      ))}
    </FinanceFilterSelect>
  );
}

export function FinanceSortableTh<K extends string>({
  label,
  sortKey,
  activeKey,
  sortDir,
  onSort,
}: {
  label: string;
  sortKey: K;
  activeKey: K;
  sortDir: 'asc' | 'desc';
  onSort: (key: K) => void;
}) {
  const active = activeKey === sortKey;
  const Icon = active ? (sortDir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <th className={financeHeaderClass} aria-sort={ariaSort}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          'inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground transition-colors',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
        aria-label={`依${label}排序`}
      >
        <span>{label}</span>
        <Icon size={12} className={cn(active ? 'text-teal-600' : 'opacity-40')} />
      </button>
    </th>
  );
}

export function FinanceProjectLink({
  name,
  quotationClientProjectId,
  projectStatus,
  websiteId,
}: {
  name: string;
  quotationClientProjectId?: string;
  projectStatus?: string;
  websiteId?: string;
}) {
  const href = financeRowHref({ quotationClientProjectId, projectStatus, websiteId });
  if (!href) {
    return <span className="text-[14px] font-medium">{name}</span>;
  }

  return (
    <button
      type="button"
      className="text-[14px] font-medium text-left text-teal-700 hover:underline"
      {...appHrefClickProps(href, () => {
        if (quotationClientProjectId) {
          openQuotationProjectDetail(quotationClientProjectId, projectStatus);
          return;
        }
        if (websiteId) applyLocationHash(buildWebsiteDetailHash(websiteId));
      })}
    >
      {name}
    </button>
  );
}
