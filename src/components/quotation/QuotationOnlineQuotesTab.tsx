import { useEffect, useMemo, useState } from 'react';
import { PageFilterResultBar } from '@/components/layout/PageControls';
import {
  AlertTriangle,
  FileSignature,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { AppLink } from '@/components/AppLink';
import { useEventQuotes } from '@/hooks/useEventQuotes';
import { useWebQuotes } from '@/hooks/useWebQuotes';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { useQuotationProjectTypes } from '@/hooks/useQuotationProjectTypes';
import { applyLocationHash } from '@/lib/appNavigation';
import { calcTotals, fmtC } from '@/lib/eventQuote';
import { QUOTE_STATUS_LABEL, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { quotePublic } from '@/lib/quoteEsignApi';
import { quoteEsignQuery, quoteEsignReturnTo } from '@/lib/quoteInbox';
import {
  matchesQuoteProjectScope,
  isQuoteProjectLinked,
  quoteProjectSectionForKind,
  type QuoteProjectKind,
} from '@/lib/quoteProjectGuard';
import { buildQuoteToolHash } from '@/lib/quotePrefillFromPitching';
import { allowedProjectTypesForSection } from '@/lib/quotationSectionScope';
import { buildQuotationProjectHref } from '@/lib/quotationProjectNavigation';
import { useQuotationSection } from '@/context/QuotationSectionContext';
import { fmt } from '@/lib/webQuoteTemplates';
import type { QuotationSectionModule } from '@/lib/quotationSectionScope';
import { QuoteStatusBadge } from '@/components/tools-center/quote-shared/QuoteStatusBadge';
import { QuoteMissingSchema } from '@/components/tools-center/quote-shared/QuoteMissingSchema';
import { QuoteProjectPickerDialog } from './QuoteProjectPickerDialog';

type OnlineQuoteRow = {
  id: string;
  kind: QuoteProjectKind;
  no: string;
  title: string;
  client: string;
  status: string;
  amountText: string;
  date: string;
  projectId: string | null;
};

const STATUS_OPTIONS = Object.keys(QUOTE_STATUS_LABEL) as Array<keyof typeof QUOTE_STATUS_LABEL>;

function formatUpdated(value: string | null | undefined): string {
  if (!value) return '—';
  return String(value).slice(0, 10);
}

function OnlineQuotesView({
  kind,
  rows,
  loading,
  error,
  missingSchema,
  onReload,
  onCountChange,
}: {
  kind: QuoteProjectKind;
  rows: OnlineQuoteRow[];
  loading: boolean;
  error: string | null;
  missingSchema: boolean;
  onReload: () => Promise<void> | void;
  onCountChange?: (count: number | null) => void;
}) {
  const { moduleId } = useQuotationSection();
  const { records: projects, loading: projectsLoading } = useQuotationClientProjects();
  const { types } = useQuotationProjectTypes();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showHistory, setShowHistory] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bindTarget, setBindTarget] = useState<OnlineQuoteRow | null>(null);
  const [busyId, setBusyId] = useState('');

  const section = quoteProjectSectionForKind(kind);

  const allowedTypes = useMemo(() => {
    const refs = types
      .filter((type) => type.section === section)
      .flatMap((type) => [type.id, type.code]);
    return refs.length > 0 ? refs : [...allowedProjectTypesForSection(section)];
  }, [section, types]);

  const projectById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects],
  );

  const scopedRows = useMemo(() => {
    if (projectsLoading) return rows;
    return rows.filter((row) => {
      if (!isQuoteProjectLinked(row.projectId)) return true;
      const project = projectById.get(String(row.projectId).trim());
      if (!project) return true;
      return matchesQuoteProjectScope(project, allowedTypes);
    });
  }, [rows, projectById, allowedTypes, projectsLoading]);

  useEffect(() => {
    onCountChange?.(loading ? null : scopedRows.length);
  }, [scopedRows.length, loading, onCountChange]);

  const unlinkedCount = useMemo(
    () => scopedRows.filter((row) => !isQuoteProjectLinked(row.projectId)).length,
    [scopedRows],
  );

  const visible = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return scopedRows.filter((row) => {
      if (!showHistory && normalizeQuoteStatus(row.status) === 'superseded') return false;
      if (statusFilter !== 'all' && normalizeQuoteStatus(row.status) !== statusFilter) return false;
      if (!keyword) return true;
      const project = row.projectId ? projectById.get(row.projectId.trim()) : undefined;
      const haystack = [
        row.no,
        row.title,
        row.client,
        project?.displayName,
        project?.clientName,
        project?.pitchingId,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [scopedRows, search, statusFilter, showHistory, projectById]);

  const handleBind = async (projectId: string) => {
    const target = bindTarget;
    if (!target) return;
    setBusyId(target.id);
    try {
      await quotePublic({
        action: 'staff_link_project',
        kind: target.kind,
        quote_id: target.id,
        project_id: projectId,
      });
      toast.success('已關聯客戶項目');
      setBindTarget(null);
      await onReload();
    } catch (bindError) {
      throw bindError instanceof Error ? bindError : new Error('關聯失敗');
    } finally {
      setBusyId('');
    }
  };

  if (missingSchema) return <QuoteMissingSchema />;

  const toolSubModule = kind === 'event' ? 'quote-event' : 'quote-web';
  const dateLabel = '更新日期';

  return (
    <div className="space-y-4">
      <div className="page-filter-controls flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 px-3 py-1.5 border border-border rounded-md text-sm flex-1 max-w-[280px] bg-white">
          <Search size={14} className="text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="bg-transparent border-none outline-none text-sm w-full placeholder:text-[#0d1a2d]"
            placeholder="搜尋編號、標題、客戶或項目..."
            aria-label="搜尋線上報價單"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="篩選報價狀態"
          className="px-3 py-1.5 border border-border rounded-md text-[13px] bg-white"
        >
          <option value="all">所有狀態</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {QUOTE_STATUS_LABEL[status]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="text-[12px] text-slate-500 underline"
          onClick={() => setShowHistory((value) => !value)}
        >
          {showHistory ? '隱藏已取代版本' : '顯示已取代版本'}
        </button>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="ml-auto flex items-center gap-1.5 px-3 py-2 bg-teal-600 text-white rounded-md text-[13px] font-medium hover:bg-teal-700 transition-colors active:scale-[0.97]"
        >
          <Plus size={14} /> 新增報價單
        </button>
      </div>
      <PageFilterResultBar
        filteredCount={visible.length}
        totalCount={scopedRows.length}
        onReset={() => {
          setSearch('');
          setStatusFilter('all');
          setShowHistory(false);
        }}
      />

      {unlinkedCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <AlertTriangle size={14} className="shrink-0" />
          <span>有 {unlinkedCount} 張歷史報價單未關聯客戶項目（待補綁），補綁後才能繼續編輯、發送或建立新版本。</span>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          無法載入線上報價單：{error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-10 text-center text-[13px] text-muted-foreground">
          <Loader2 size={16} className="mx-auto mb-2 animate-spin" />
          載入線上報價單中…
        </div>
      ) : visible.length === 0 ? (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card p-8 text-center">
          <p className="text-[13px] text-muted-foreground">
            {rows.length === 0 ? '尚未建立線上報價單' : '沒有符合篩選條件的報價單'}
          </p>
          <p className="text-[12px] text-muted-foreground/70 mt-1">
            按「新增報價單」先選客戶項目，再開啟報價編輯器
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-md border border-[rgba(13,26,45,0.08)] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">報價編號</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">標題</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">關聯客戶項目</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">客戶</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">狀態</th>
                  <th className="text-right text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">金額</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">{dateLabel}</th>
                  <th className="text-left text-[12px] font-medium text-muted-foreground uppercase tracking-wider px-4 py-3">操作</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const linked = isQuoteProjectLinked(row.projectId);
                  const project = row.projectId ? projectById.get(row.projectId.trim()) : undefined;
                  return (
                    <tr key={row.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-4 py-3 text-[12px] font-mono text-slate-500 whitespace-nowrap">
                        {row.no}
                      </td>
                      <td className="px-4 py-3 text-[13px] font-medium text-[#0d1a2d] max-w-[220px]">
                        <span className="line-clamp-2">{row.title}</span>
                      </td>
                      <td className="px-4 py-3 text-[13px]">
                        {linked ? (
                          project ? (
                            <a
                              href={buildQuotationProjectHref(project.id, project.status)}
                              className="font-medium text-teal-700 hover:text-teal-800"
                            >
                              {project.displayName}
                            </a>
                          ) : (
                            <span className="text-slate-500">已關聯項目</span>
                          )
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                              <AlertTriangle size={11} /> 未關聯項目（待補綁）
                            </span>
                            <button
                              type="button"
                              disabled={busyId === row.id}
                              onClick={() => setBindTarget(row)}
                              className="inline-flex items-center gap-1 text-[12px] font-medium text-teal-700 hover:underline disabled:opacity-50"
                            >
                              <Link2 size={12} /> 補綁項目
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[13px] whitespace-nowrap">{row.client}</td>
                      <td className="px-4 py-3">
                        <QuoteStatusBadge status={row.status} />
                      </td>
                      <td className="px-4 py-3 text-[13px] text-right tabular-nums whitespace-nowrap">
                        {row.amountText}
                      </td>
                      <td className="px-4 py-3 text-[13px] tabular-nums text-muted-foreground whitespace-nowrap">
                        {row.date}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <AppLink
                            module="tools-center"
                            subModule={toolSubModule}
                            query={`edit=${encodeURIComponent(row.id)}`}
                            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors inline-flex"
                            aria-label={`編輯報價單 ${row.no}`}
                            title="編輯報價"
                          >
                            <Pencil size={13} />
                          </AppLink>
                          <AppLink
                            module={moduleId}
                            subModule="quote-esign"
                            query={quoteEsignQuery({ kind: row.kind, id: row.id }, null, quoteEsignReturnTo(moduleId))}
                            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted hover:text-emerald-700 transition-colors inline-flex"
                            aria-label={`在簽署台打開 ${row.no}`}
                            title="簽署台"
                          >
                            <FileSignature size={13} />
                          </AppLink>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <QuoteProjectPickerDialog
        open={pickerOpen}
        kind={kind}
        mode="create"
        onConfirm={(projectId) => {
          setPickerOpen(false);
          applyLocationHash(buildQuoteToolHash(kind, projectId));
        }}
        onClose={() => setPickerOpen(false)}
      />

      <QuoteProjectPickerDialog
        open={!!bindTarget}
        kind={kind}
        mode="bind"
        defaultProjectId={bindTarget?.projectId ?? null}
        onConfirm={async (projectId) => {
          await handleBind(projectId);
        }}
        onClose={() => setBindTarget(null)}
      />
    </div>
  );
}

function EventOnlineQuotes({ onCountChange }: { onCountChange?: (count: number | null) => void }) {
  const state = useEventQuotes();
  const rows = useMemo<OnlineQuoteRow[]>(
    () =>
      state.quotes.map((quote) => ({
        id: quote.id || '',
        kind: 'event' as const,
        no: quote.quote_no || '—',
        title: quote.title || '未命名報價',
        client: quote.customer_name || '—',
        status: quote.status || 'draft',
        amountText: fmtC(quote.currency, calcTotals(quote).total),
        date: formatUpdated(quote.updated_at || quote.quote_date),
        projectId: quote.project_id ?? null,
      })),
    [state.quotes],
  );
  return (
    <OnlineQuotesView
      kind="event"
      rows={rows}
      loading={state.loading}
      error={state.error}
      missingSchema={state.missingSchema}
      onReload={state.reload}
      onCountChange={onCountChange}
    />
  );
}

function WebOnlineQuotes({ onCountChange }: { onCountChange?: (count: number | null) => void }) {
  const state = useWebQuotes();
  const rows = useMemo<OnlineQuoteRow[]>(
    () =>
      state.quotes.map((quote) => ({
        id: quote.id || '',
        kind: 'web' as const,
        no: quote.no || '—',
        title: quote.form.title || quote.client || '未命名報價',
        client: quote.client || '—',
        status: quote.status || 'draft',
        amountText: fmt(quote.total),
        date: formatUpdated(quote.updated_at || quote.quote_date),
        projectId: quote.project_id ?? null,
      })),
    [state.quotes],
  );
  return (
    <OnlineQuotesView
      kind="web"
      rows={rows}
      loading={state.loading}
      error={state.error}
      missingSchema={state.missingSchema}
      onReload={state.reload}
      onCountChange={onCountChange}
    />
  );
}

/** 市場項目／開發項目「報價單列表」的「線上報價單」分頁。 */
export function QuotationOnlineQuotesTab({
  moduleId,
  onCountChange,
}: {
  moduleId: QuotationSectionModule;
  onCountChange?: (count: number | null) => void;
}) {
  return moduleId === 'system-dev' ? (
    <WebOnlineQuotes onCountChange={onCountChange} />
  ) : (
    <EventOnlineQuotes onCountChange={onCountChange} />
  );
}
