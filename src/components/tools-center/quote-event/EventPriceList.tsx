import { useState } from 'react';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { fmt } from '@/lib/eventQuote';
import type { PriceItem } from '@/types/eventQuote';
import type { PriceItemInput } from '@/hooks/useEventPriceItems';
import { QuoteConfirmDialog } from '../quote-shared/QuoteConfirmDialog';
import { QuoteMissingSchema } from '../quote-shared/QuoteMissingSchema';
import { EventPriceItemDialog } from './EventPriceItemDialog';

interface Props {
  items: PriceItem[];
  loading: boolean;
  missingSchema: boolean;
  error: string | null;
  onSave: (input: PriceItemInput) => Promise<PriceItem>;
  onDelete: (id: string) => Promise<void>;
}

export function EventPriceList({ items, loading, missingSchema, error, onSave, onDelete }: Props) {
  const [editing, setEditing] = useState<Partial<PriceItem> | null>(null);
  const [deleting, setDeleting] = useState<PriceItem | null>(null);

  if (missingSchema) return <QuoteMissingSchema />;

  const groups = items.reduce<Record<string, PriceItem[]>>((result, item) => {
    const key = item.category || '未分類';
    (result[key] = result[key] || []).push(item);
    return result;
  }, {});

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await onDelete(deleting.id);
      toast.success('已刪除價目項目');
      setDeleting(null);
    } catch (deleteError) {
      toast.error(deleteError instanceof Error ? deleteError.message : '刪除失敗');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">項目會按分類分組，可在報價編輯器一鍵加入。</p>
        <Button onClick={() => setEditing({})}>
          <Plus className="w-4 h-4 mr-1" />新增項目
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        </div>
      ) : Object.keys(groups).length === 0 ? (
        <div className="rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] py-20 text-center text-sm text-muted-foreground">
          價目表是空的，先新增第一個項目。
        </div>
      ) : (
        Object.entries(groups).map(([category, list]) => (
          <section key={category} className="space-y-2">
            <h2 className="text-xs font-semibold tracking-[0.2em] text-slate-500">{category}</h2>
            <div className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white divide-y divide-slate-100 overflow-hidden">
              {list.map((item) => (
                <div key={item.id} className="flex gap-4 px-5 py-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-[#0d1a2d]">{item.name}</p>
                    <p className="text-xs text-muted-foreground mt-1 whitespace-pre-line line-clamp-3">
                      {item.description}
                    </p>
                  </div>
                  <span className="text-sm tabular-nums whitespace-nowrap">{fmt(item.price)}</span>
                  <button
                    type="button"
                    onClick={() => setEditing(item)}
                    className="p-1 text-slate-400 hover:text-[#0d1a2d]"
                    title="編輯"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(item)}
                    className="p-1 text-slate-400 hover:text-destructive"
                    title="刪除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))
      )}

      {editing && (
        <EventPriceItemDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            const saved = await onSave(input);
            setEditing(null);
            toast.success('已儲存價目項目');
            return saved;
          }}
        />
      )}

      <QuoteConfirmDialog
        open={!!deleting}
        title="刪除價目項目？"
        description={`刪除「${deleting?.name || ''}」後無法復原。`}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}
