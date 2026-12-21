import { useEffect, useMemo, useState } from 'react';
import { Copy, FileSignature, Loader2, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppLink } from '@/components/AppLink';
import { Input } from '@/components/ui/input';
import { useQuotationClientProjects } from '@/hooks/useQuotationClientProjects';
import { calcTotals, fmtC } from '@/lib/eventQuote';
import { isPayloadLocked, normalizeQuoteStatus } from '@/lib/quoteEsign';
import { fetchUnreadCounts } from '@/lib/quoteEsignApi';
import { isQuoteProjectLinked } from '@/lib/quoteProjectGuard';
import type { EventQuote } from '@/types/eventQuote';
import { QuoteProjectPickerDialog } from '@/components/quotation/QuoteProjectPickerDialog';
import { QuoteStatusBadge } from '../quote-shared/QuoteStatusBadge';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';
import { PageFilterResultBar } from '@/components/layout/PageControls';

interface Props {
  quotes: EventQuote[];
  loading: boolean;
  missingSchema: boolean;
  error: string | null;
  onOpen: (quote: EventQuote) => void;
  onDuplicate: (quote: EventQuote, targetProjectId: string) => Promise<EventQuote>;
  onDelete: (id: string) => Promise<void>;
}

export function EventQuoteList({
  quotes,
  loading,
  missingSchema,
  error,
  onOpen,
  onDuplicate,
  onDelete,
}: Props) {
  const [search, setSearch] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [deleting, setDeleting] = useState<EventQuote | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<EventQuote | null>(null);
  const [busyId, setBusyId] = useState('');
  const { records: projects } = useQuotationClientProjects();

  useEffect(() => {
    void fetchUnreadCounts('event').then(setUnread);
  }, [quotes]);

  const visible = useMemo(
    () => (showHistory ? quotes : quotes.filter((quote) => normalizeQuoteStatus(quote.status) !== 'superseded')),
    [quotes, showHistory],
  );

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return visible;
    return visible.filter((quote) =>
      [quote.title, quote.customer_name, quote.quote_date, quote.phone, quote.quote_no]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [visible, search]);

  const handleDuplicate = async (quote: EventQuote, targetProjectId: string) => {
    setBusyId(quote.id || '');
    try {
      const copy = await onDuplicate(quote, targetProjectId);
      toast.success('已複製報價單');
      setDuplicateSource(null);
      onOpen(copy);
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async () => {
    if (!deleting?.id) return;
    try {
      await onDelete(deleting.id);
      toast.success('已刪除報價單');
      setDeleting(null);
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : '刪除失敗');
    }
  };

  if (missingSchema) return <QuoteMissingSchema />;

  return (
    <div className="space-y-4">
      <div className="page-filter-controls flex flex-wrap items-center gap-3">
      <div className="relative w-full max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input
          className="pl-9 bg-white"
          placeholder="搜尋標題、客戶或日期"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
        <button type="button" className="text-xs text-slate-500 underline" onClick={() => setShowHistory((value) => !value)}>
          {showHistory ? '隱藏已取代版本' : '顯示已取代版本'}
        </button>
      </div>
      <PageFilterResultBar
        filteredCount={filtered.length}
        totalCount={quotes.length}
        onReset={() => {
          setSearch('');
          setShowHistory(false);
        }}
      />

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] py-20 text-center text-sm text-muted-foreground">
          {quotes.length === 0 ? '還沒有報價單，按右上角開始第一張。' : '沒有符合搜尋條件的報價單。'}
        </div>
      ) : (
        <div className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white divide-y divide-slate-100 overflow-hidden">
          {filtered.map((quote) => (
            (() => {
              const linked = isQuoteProjectLinked(quote.project_id);
              const project = linked
                ? projects.find((item) => item.id === quote.project_id)
                : undefined;
              return (
            <div
              key={quote.id}
              className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50 transition-colors group"
            >
              <button
                type="button"
                onClick={() => onOpen(quote)}
                className="flex-1 min-w-0 text-left"
              >
                <p className="font-semibold text-[#0d1a2d] truncate">
                  {quote.title || '未命名報價'}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-2">
                  <QuoteStatusBadge status={quote.status} />
                  <span>v{quote.version || 1}</span>
                  <span>{quote.quote_no || '—'}</span>
                  <span>{quote.customer_name || '—'} · {quote.quote_date}</span>
                  {linked ? (
                    <span className="text-teal-700">項目：{project?.displayName || '已關聯項目'}</span>
                  ) : (
                    <span className="rounded-full bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">
                      未關聯項目
                    </span>
                  )}
                  {quote.id && unread[quote.id] ? (
                    <span className="rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{unread[quote.id]}</span>
                  ) : null}
                </p>
              </button>
              <span className="text-sm tabular-nums whitespace-nowrap">
                {fmtC(quote.currency, calcTotals(quote).total)}
              </span>
              <button
                type="button"
                onClick={() => setDuplicateSource(quote)}
                disabled={busyId === quote.id}
                className="p-2 text-slate-400 hover:text-[#0d1a2d] disabled:opacity-50"
                title="複製"
              >
                {busyId === quote.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
              {quote.id && (
                <AppLink
                  module="tools-center"
                  subModule="quote-esign"
                  query={`open=event:${quote.id}`}
                  className="p-2 text-slate-400 transition-colors hover:text-emerald-700"
                  title="在簽署台打開"
                  aria-label={`在簽署台打開 ${quote.title || '報價單'}`}
                >
                  <FileSignature className="w-4 h-4" />
                </AppLink>
              )}
              {!isPayloadLocked(normalizeQuoteStatus(quote.status)) && (
              <button
                type="button"
                onClick={() => setDeleting(quote)}
                className="p-2 text-slate-400 hover:text-destructive"
                title="刪除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              )}
            </div>
              );
            })()
          ))}
        </div>
      )}

      <QuoteConfirmDialog
        open={!!deleting}
        title="刪除報價單？"
        description={`刪除「${deleting?.title || '未命名報價'}」後無法復原。`}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleting(null)}
      />

      <QuoteProjectPickerDialog
        open={!!duplicateSource}
        kind="event"
        mode="duplicate"
        defaultProjectId={duplicateSource?.project_id ?? null}
        onConfirm={async (projectId) => {
          const source = duplicateSource;
          if (!source) return;
          await handleDuplicate(source, projectId);
        }}
        onClose={() => setDuplicateSource(null)}
      />
    </div>
  );
}
