import { useMemo, useState } from 'react';
import { Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PROJECT_TYPES, fmt } from '@/lib/webQuoteTemplates';
import type { WebQuote } from '@/types/webQuote';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';

interface Props {
  quotes: WebQuote[];
  loading: boolean;
  missingSchema: boolean;
  error: string | null;
  onNew: () => void;
  onOpen: (quote: WebQuote) => void;
  onDelete: (id: string) => Promise<void>;
}

export function WebQuoteList({
  quotes,
  loading,
  missingSchema,
  error,
  onNew,
  onOpen,
  onDelete,
}: Props) {
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<WebQuote | null>(null);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return quotes;
    return quotes.filter((quote) =>
      [quote.client, quote.no].some((value) => String(value || '').toLowerCase().includes(keyword)),
    );
  }, [quotes, search]);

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
            placeholder="搜尋客戶名稱或報價編號"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex-1" />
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
          {quotes.length === 0 ? '尚未有已儲存的報價單。' : '沒有符合搜尋條件的報價單。'}
        </div>
      ) : (
        <div className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white divide-y divide-slate-100 overflow-hidden">
          {filtered.map((quote) => (
            <div key={quote.id} className="flex items-center gap-4 px-5 py-4 hover:bg-slate-50">
              <button
                type="button"
                onClick={() => onOpen(quote)}
                className="flex-1 min-w-0 grid grid-cols-2 md:grid-cols-[120px_1fr_160px_130px_110px] gap-3 items-center text-sm text-left"
              >
                <span className="font-mono text-slate-500">{quote.no}</span>
                <span className="font-semibold text-[#0d1a2d] truncate">
                  {quote.client || '（未填客戶）'}
                </span>
                <span className="text-muted-foreground truncate">
                  {PROJECT_TYPES[quote.type]?.label || quote.type}
                </span>
                <span className="md:text-right tabular-nums">{fmt(quote.total)}</span>
                <span className="md:text-right text-muted-foreground">{quote.quote_date || quote.form.date}</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleting(quote)}
                className="text-slate-400 hover:text-destructive p-1"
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
        description={`刪除 ${deleting?.no || ''}（${deleting?.client || '未填客戶'}）後無法復原。`}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
