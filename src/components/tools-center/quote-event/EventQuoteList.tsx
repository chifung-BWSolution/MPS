import { useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { calcTotals, fmtC } from '@/lib/eventQuote';
import type { EventQuote } from '@/types/eventQuote';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';
import { EventImportButton } from './EventImportButton';

interface Props {
  quotes: EventQuote[];
  loading: boolean;
  missingSchema: boolean;
  error: string | null;
  onNew: () => void;
  onOpen: (quote: EventQuote) => void;
  onDuplicate: (quote: EventQuote) => Promise<EventQuote>;
  onDelete: (id: string) => Promise<void>;
  onImported: (quote: EventQuote) => Promise<void>;
}

export function EventQuoteList({
  quotes,
  loading,
  missingSchema,
  error,
  onNew,
  onOpen,
  onDuplicate,
  onDelete,
  onImported,
}: Props) {
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<EventQuote | null>(null);
  const [busyId, setBusyId] = useState('');

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return quotes;
    return quotes.filter((quote) =>
      [quote.title, quote.customer_name, quote.quote_date, quote.phone]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(keyword)),
    );
  }, [quotes, search]);

  const handleDuplicate = async (quote: EventQuote) => {
    setBusyId(quote.id || '');
    try {
      const copy = await onDuplicate(quote);
      toast.success('已複製報價單');
      onOpen(copy);
    } catch (duplicateError) {
      toast.error(duplicateError instanceof Error ? duplicateError.message : '複製失敗');
    }
    setBusyId('');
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
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            className="pl-9 bg-white"
            placeholder="搜尋標題、客戶或日期"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex-1" />
        <EventImportButton onImported={onImported} />
        <Button onClick={onNew}>
          <Plus className="w-4 h-4 mr-1" />新增報價單
        </Button>
      </div>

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
                <p className="text-xs text-muted-foreground mt-0.5">
                  {quote.customer_name || '—'} · {quote.quote_date}
                </p>
              </button>
              <span className="text-sm tabular-nums whitespace-nowrap">
                {fmtC(quote.currency, calcTotals(quote).total)}
              </span>
              <button
                type="button"
                onClick={() => void handleDuplicate(quote)}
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
              <button
                type="button"
                onClick={() => setDeleting(quote)}
                className="p-2 text-slate-400 hover:text-destructive"
                title="刪除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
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
    </div>
  );
}
