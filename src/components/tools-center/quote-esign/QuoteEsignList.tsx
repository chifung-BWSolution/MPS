import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import { QUOTE_STATUSES, QUOTE_STATUS_LABEL } from '@/lib/quoteEsign';
import {
  filterInboxRows,
  type QuoteInboxKindFilter,
  type QuoteInboxListFilter,
  type QuoteInboxProjectFilter,
  type QuoteInboxRow,
  type QuoteInboxSort,
  type QuoteInboxStatusFilter,
} from '@/lib/quoteInbox';
import { QUOTE_KIND_BADGE_META, QuoteEsignRow, type QuoteEsignProjectInfo } from './QuoteEsignRow';

const PAGE_SIZE = 50;

const KIND_PILLS: Array<{
  value: QuoteInboxKindFilter;
  label: string;
  idleClassName: string;
  activeClassName: string;
}> = [
  {
    value: 'all',
    label: '全部',
    idleClassName: 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50',
    activeClassName: 'border-[#0d1a2d] bg-[#0d1a2d] text-white',
  },
  {
    value: 'event',
    label: QUOTE_KIND_BADGE_META.event.label,
    idleClassName: `${QUOTE_KIND_BADGE_META.event.className} hover:brightness-[0.98]`,
    activeClassName: 'border-amber-600 bg-amber-600 text-white',
  },
  {
    value: 'web',
    label: QUOTE_KIND_BADGE_META.web.label,
    idleClassName: `${QUOTE_KIND_BADGE_META.web.className} hover:brightness-[0.98]`,
    activeClassName: 'border-cyan-700 bg-cyan-700 text-white',
  },
  {
    value: 'acceptance',
    label: QUOTE_KIND_BADGE_META.acceptance.label,
    idleClassName: `${QUOTE_KIND_BADGE_META.acceptance.className} hover:brightness-[0.98]`,
    activeClassName: 'border-fuchsia-700 bg-fuchsia-700 text-white',
  },
];

const PROJECT_OPTIONS: Array<{ value: QuoteInboxProjectFilter; label: string }> = [
  { value: 'all', label: '全部關聯' },
  { value: 'linked', label: '已關聯專案' },
  { value: 'unlinked', label: '未關聯專案' },
];

const SORT_OPTIONS: Array<{ value: QuoteInboxSort; label: string }> = [
  { value: 'updated', label: '最近更新' },
  { value: 'quote_date', label: '報價日期' },
  { value: 'amount', label: '金額（高→低）' },
];

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-9 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[12px] text-[#0d1a2d] outline-none transition-colors hover:border-teal-200 focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function QuoteEsignList({
  rows,
  loading,
  onOpen,
  projectFilter,
  projectById,
}: {
  rows: QuoteInboxRow[];
  loading: boolean;
  onOpen: (row: QuoteInboxRow) => void;
  projectFilter?: string | null;
  projectById?: Map<string, QuoteEsignProjectInfo>;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<QuoteInboxKindFilter>('all');
  const [status, setStatus] = useState<QuoteInboxStatusFilter>('all');
  const [project, setProject] = useState<QuoteInboxProjectFilter>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<QuoteInboxSort>('updated');
  const [page, setPage] = useState(1);

  const scopedRows = useMemo(
    () => (projectFilter ? rows.filter((row) => row.projectId === projectFilter) : rows),
    [rows, projectFilter],
  );

  const filter: QuoteInboxListFilter = { search, kind, status, project, from, to, sort };
  const filtered = useMemo(() => filterInboxRows(scopedRows, filter), [scopedRows, search, kind, status, project, from, to, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  useEffect(() => {
    setPage(1);
  }, [search, kind, status, project, from, to, sort, projectFilter]);

  const reset = () => {
    setSearch('');
    setKind('all');
    setStatus('all');
    setProject('all');
    setFrom('');
    setTo('');
  };

  return (
    <div className="space-y-4">
      <div className="page-filter-controls flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="h-9 bg-white pl-9"
            placeholder="搜尋客戶、標題或文件編號"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-[#0d1a2d]"
              aria-label="清除搜尋"
            >
              <X size={13} />
            </button>
          )}
        </div>
        <FilterSelect
          label="狀態"
          value={status}
          options={[
            { value: 'all', label: '全部狀態' },
            ...QUOTE_STATUSES.map((value) => ({ value, label: QUOTE_STATUS_LABEL[value] })),
          ]}
          onChange={(value) => setStatus(value as QuoteInboxStatusFilter)}
        />
        <FilterSelect label="專案" value={project} options={PROJECT_OPTIONS} onChange={(value) => setProject(value as QuoteInboxProjectFilter)} />
        <FilterSelect label="排序" value={sort} options={SORT_OPTIONS} onChange={(value) => setSort(value as QuoteInboxSort)} />
        <label className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(13,26,45,0.14)] bg-white px-2.5 text-[12px] text-slate-600">
          日期
          <input
            type="date"
            aria-label="開始日期"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="bg-transparent text-[12px] outline-none"
          />
          <span className="text-slate-400">–</span>
          <input
            type="date"
            aria-label="結束日期"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="bg-transparent text-[12px] outline-none"
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="報價種類">
          {KIND_PILLS.map((option) => {
            const active = kind === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setKind(option.value)}
                className={`inline-flex h-6 items-center rounded border px-2 text-[11px] font-bold leading-none transition-colors ${
                  active ? option.activeClassName : option.idleClassName
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        <div className="ml-auto">
          <PageFilterResultBar
            filteredCount={filtered.length}
            totalCount={scopedRows.length}
            onReset={reset}
          />
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center rounded-xl border border-[rgba(13,26,45,0.08)] bg-white py-20">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] py-20 text-center text-sm text-muted-foreground">
          {scopedRows.length === 0 ? '還沒有報價單，先到報價工具建立第一張。' : '沒有符合篩選條件的報價單。'}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-[rgba(13,26,45,0.08)] bg-white divide-y divide-slate-100">
            {visible.map((row) => (
              <QuoteEsignRow
                key={`${row.kind}:${row.id}`}
                row={row}
                onOpen={onOpen}
                actionLabel="查看"
                project={row.projectId ? projectById?.get(row.projectId) ?? null : null}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted-foreground">
            <span>
              顯示 {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + visible.length}，共 {filtered.length} 張
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                  className="h-8 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 text-[12px] disabled:opacity-40"
                >
                  上一頁
                </button>
                <span>
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                  className="h-8 rounded-md border border-[rgba(13,26,45,0.12)] bg-white px-2.5 text-[12px] disabled:opacity-40"
                >
                  下一頁
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
