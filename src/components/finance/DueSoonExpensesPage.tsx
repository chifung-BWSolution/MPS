import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFinanceExpenses } from '@/hooks/useFinanceLedgers';
import {
  DUE_SOON_WINDOW_LABELS,
  DUE_SOON_WINDOWS,
  daysUntilDue,
  expenseStatusLabel,
  filterDueSoonExpenses,
  formatFinanceMoney,
  formatRemainingDays,
  nextLedgerSort,
  remainingDaysClass,
  sortDueSoonExpenses,
  summarizeDueSoonExpenses,
  type FinanceExpenseRow,
} from '@/lib/financeLedgers';
import {
  dueSoonReturnTo,
  DEFAULT_DUE_SOON_QUERY,
  readDueSoonQuery,
  syncDueSoonQueryHash,
  type DueSoonQuery,
} from '@/lib/financeLedgerQuery';
import { formatExpenseDate } from '@/lib/quotationExpenses';
import { formatLocalIsoDate } from '@/lib/quotationIncomes';
import { cn } from '@/lib/utils';
import {
  FinanceFilterSelect,
  FinancePageFrame,
  FinanceProjectLink,
  FinanceProjectTypeFilter,
  FinanceSearchInput,
  FinanceSortableTh,
  FinanceStatCard,
  financeHeaderClass,
} from '@/components/finance/FinanceListChrome';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import {
  FinanceSupplierLink,
  FinanceSupplierTypeLink,
  SupplierQuickLinks,
} from '@/components/finance/SupplierJumpLinks';

function DueSoonTable({
  rows,
  asOf,
  returnTo,
  sortKey,
  sortDir,
  onSort,
}: {
  rows: FinanceExpenseRow[];
  asOf: string;
  returnTo: string;
  sortKey: DueSoonQuery['sort'];
  sortDir: DueSoonQuery['dir'];
  onSort: (key: DueSoonQuery['sort']) => void;
}) {
  return (
    <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              <FinanceSortableTh label="到期日" sortKey="dueDate" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="剩餘日數" sortKey="remainingDays" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="項目" sortKey="projectName" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="供應商類型" sortKey="typeLabel" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="供應商" sortKey="supplierLabel" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="應付" sortKey="billedAmount" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="實付" sortKey="paymentAmount" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="未付" sortKey="outstanding" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="狀態" sortKey="paymentStatus" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
              <FinanceSortableTh label="備註" sortKey="remarks" activeKey={sortKey} sortDir={sortDir} onSort={onSort} />
            </tr>
          </thead>
          <tbody>
            {rows.map((record) => {
              const days = daysUntilDue(record.dueDate, asOf);
              return (
                <tr key={record.id} className="border-b border-border/50 hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-3 text-[13px] text-muted-foreground tabular-nums">
                    {formatExpenseDate(record.dueDate)}
                  </td>
                  <td className={cn('px-4 py-3 text-[13px] tabular-nums', remainingDaysClass(days))}>
                    {formatRemainingDays(days)}
                  </td>
                  <td className="px-4 py-3">
                    <FinanceProjectLink
                      name={record.projectName}
                      quotationClientProjectId={record.quotationClientProjectId}
                      projectStatus={record.projectStatus}
                      websiteId={record.websiteId}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <FinanceSupplierTypeLink
                      label={record.typeLabel}
                      from="due-soon"
                      returnTo={returnTo}
                    />
                  </td>
                  <td className="px-4 py-3">
                    <FinanceSupplierLink
                      label={record.supplierLabel}
                      typeLabel={record.typeLabel}
                      from="due-soon"
                      returnTo={returnTo}
                    />
                  </td>
                  <td className="px-4 py-3 text-[13px] font-medium tabular-nums whitespace-nowrap">
                    {formatFinanceMoney(record.billedAmount)}
                  </td>
                  <td className="px-4 py-3 text-[13px] tabular-nums whitespace-nowrap">
                    {formatFinanceMoney(record.paymentAmount)}
                  </td>
                  <td className="px-4 py-3 text-[13px] font-medium tabular-nums whitespace-nowrap text-rose-700">
                    {formatFinanceMoney(record.outstanding)}
                  </td>
                  <td className="px-4 py-3 text-[13px]">{expenseStatusLabel(record.paymentStatus)}</td>
                  <td className="px-4 py-3 text-[13px] text-muted-foreground max-w-[220px] truncate">
                    {record.remarks || '—'}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={10} className={cn(financeHeaderClass, 'py-8 text-center font-normal normal-case tracking-normal')}>
                  沒有找到符合條件的即將到期支出
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DueSoonExpensesPage() {
  const { expenses, loading, error, lastSyncedAt } = useFinanceExpenses();
  const asOf = formatLocalIsoDate(new Date());
  const [query, setQuery] = useState<DueSoonQuery>(() => readDueSoonQuery());

  // 篩選與排序寫回網址，供應商跳轉的 returnTo 才能原封不動帶回。
  useEffect(() => {
    syncDueSoonQueryHash(query);
  }, [query]);

  // 由外部改動網址（貼上連結、上一頁）時重新讀取篩選；路徑不符則回到預設值。
  useEffect(() => {
    const syncFromHash = () => setQuery(readDueSoonQuery());
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  const patchQuery = useCallback((next: Partial<DueSoonQuery>) => {
    setQuery((prev) => ({ ...prev, ...next }));
  }, []);

  const filtered = useMemo(
    () =>
      filterDueSoonExpenses(expenses, {
        search: query.q,
        window: query.window,
        projectType: query.ptype,
        asOf,
      }),
    [expenses, query.q, query.window, query.ptype, asOf],
  );
  const sorted = useMemo(
    () => sortDueSoonExpenses(filtered, query.sort, query.dir, asOf),
    [filtered, query.sort, query.dir, asOf],
  );
  const stats = useMemo(() => summarizeDueSoonExpenses(expenses, asOf), [expenses, asOf]);
  const returnTo = dueSoonReturnTo(query);

  return (
    <FinancePageFrame
      title="即將到期支出"
      description="列出 expenses 表中仍未付、且到期日已過或即將到期的紀錄，預設顯示 30 日內（含逾期）。"
      lastSyncedAt={lastSyncedAt}
      error={error}
      loading={loading}
      sticky
      stats={
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <FinanceStatCard label="已逾期" value={stats.overdue} accent="text-rose-600" />
          <FinanceStatCard label="7 日內到期" value={stats.dueIn7} accent="text-amber-600" />
          <FinanceStatCard label="30 日內到期" value={stats.dueIn30} accent="text-teal-600" />
          <FinanceStatCard label="30 日內未付合計" value={formatFinanceMoney(stats.outstandingTotal)} />
        </div>
      }
      toolbar={
        <div className="flex items-center gap-3 flex-wrap">
          <FinanceSearchInput
            value={query.q}
            onChange={(value) => patchQuery({ q: value })}
            placeholder="搜尋項目、供應商、備註..."
          />
          <FinanceProjectTypeFilter
            value={query.ptype}
            onChange={(value) => patchQuery({ ptype: value as DueSoonQuery['ptype'] })}
          />
          <FinanceFilterSelect
            value={query.window}
            onChange={(value) => patchQuery({ window: value as DueSoonQuery['window'] })}
            ariaLabel="到期範圍"
          >
            {DUE_SOON_WINDOWS.map((item) => (
              <option key={item} value={item}>
                {DUE_SOON_WINDOW_LABELS[item]}
              </option>
            ))}
          </FinanceFilterSelect>
          <SupplierQuickLinks from="due-soon" returnTo={returnTo} />
          <div className="w-full">
            <PageFilterResultBar
              filteredCount={filtered.length}
              totalCount={expenses.length}
              onReset={() =>
                patchQuery({
                  q: DEFAULT_DUE_SOON_QUERY.q,
                  ptype: DEFAULT_DUE_SOON_QUERY.ptype,
                  window: DEFAULT_DUE_SOON_QUERY.window,
                })
              }
            />
          </div>
        </div>
      }
    >
      <DueSoonTable
        rows={sorted}
        asOf={asOf}
        returnTo={returnTo}
        sortKey={query.sort}
        sortDir={query.dir}
        onSort={(key) => {
          const next = nextLedgerSort(query.sort, query.dir, key);
          patchQuery({ sort: next.key, dir: next.dir });
        }}
      />
    </FinancePageFrame>
  );
}
