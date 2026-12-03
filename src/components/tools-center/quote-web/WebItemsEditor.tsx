import { Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { fmt } from '@/lib/webQuoteTemplates';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

interface Props {
  items: WebQuoteItem[];
  setItems: (items: WebQuoteItem[]) => void;
  total: number;
  form: WebQuoteForm;
  setForm: (patch: Partial<WebQuoteForm>) => void;
  onSplit: () => void;
  splitting: boolean;
  splitDisabled: boolean;
}

export function WebItemsEditor({
  items,
  setItems,
  total,
  form,
  setForm,
  onSplit,
  splitting,
  splitDisabled,
}: Props) {
  const update = (index: number, patch: Partial<WebQuoteItem>) => {
    setItems(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  };
  const sum = items.reduce((acc, item) => acc + Number(item.price || 0), 0);
  const diff = Number(total || 0) - sum;
  const discountType = form.discountType || 'percent';

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          className="bg-[#1f4e79] hover:bg-[#173c5c]"
          onClick={onSplit}
          disabled={splitDisabled || splitting}
        >
          {splitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          AI 拆分總價
        </Button>
      </div>

      {items.map((item, index) => (
        <div key={index} className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-4 transition hover:border-slate-400">
          <div className="flex gap-2">
            <Input
              className="font-medium"
              value={item.title}
              onChange={(e) => update(index, { title: e.target.value })}
            />
            <Input
              className="w-32 text-right"
              type="number"
              value={item.price}
              onChange={(e) => update(index, { price: Number(e.target.value) })}
            />
            <button
              type="button"
              onClick={() => setItems(items.filter((_, itemIndex) => itemIndex !== index))}
              className="px-2 text-slate-400 hover:text-destructive"
              title="刪除項目"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <Textarea
            className="mt-2 text-xs"
            rows={3}
            value={item.bullets}
            onChange={(e) => update(index, { bullets: e.target.value })}
            placeholder="每行一個細項"
          />
        </div>
      ))}

      <button
        type="button"
        onClick={() => setItems([...items, { title: '新項目', bullets: '', price: 0 }])}
        className="w-full rounded-xl border border-dashed border-[rgba(13,26,45,0.16)] py-3 text-sm text-muted-foreground hover:bg-slate-50 flex items-center justify-center gap-2"
      >
        <Plus className="w-4 h-4" /> 新增項目
      </button>

      <div className={`flex justify-between text-sm px-1 ${diff === 0 ? 'text-teal-700' : 'text-amber-700'}`}>
        <span>明細合計 {fmt(sum)}</span>
        <span>{diff === 0 ? '與總價一致' : `與總價相差 ${fmt(diff)}`}</span>
      </div>

      <div className="mt-5 pt-5 border-t border-[rgba(13,26,45,0.08)]">
        <div className="text-xs text-muted-foreground mb-2">折扣（顯示於總價下方）</div>
        <div className="flex gap-2">
          <div className="flex rounded-md border border-[rgba(13,26,45,0.16)] overflow-hidden text-xs">
            {([
              ['percent', '百分比 %'],
              ['amount', '金額 HK$'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setForm({ discountType: key })}
                className={`px-3 py-2 ${discountType === key ? 'bg-[#0d1a2d] text-white' : 'hover:bg-slate-100'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <Input
            type="number"
            min="0"
            value={form.discountValue || ''}
            placeholder="0"
            onChange={(e) =>
              setForm({
                discountType,
                discountValue: e.target.value === '' ? '' : Number(e.target.value),
              })
            }
          />
        </div>
      </div>
    </div>
  );
}
