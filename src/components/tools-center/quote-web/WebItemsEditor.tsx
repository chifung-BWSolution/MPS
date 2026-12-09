import { useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { fmt } from '@/lib/webQuoteTemplates';
import type { PriceItem } from '@/types/quoteResources';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

interface Props {
  items: WebQuoteItem[];
  setItems: (items: WebQuoteItem[]) => void;
  total: number;
  form: WebQuoteForm;
  setForm: (patch: Partial<WebQuoteForm>) => void;
  prices: PriceItem[];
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
  prices,
  onSplit,
  splitting,
  splitDisabled,
}: Props) {
  const [pick, setPick] = useState('');
  const update = (index: number, patch: Partial<WebQuoteItem>) => {
    setItems(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  };
  const addFromPriceList = (id: string) => {
    setPick('');
    const price = prices.find((item) => item.id === id);
    if (!price) return;
    setItems([
      ...items,
      { title: price.name, bullets: price.description || '', price: price.price || 0 },
    ]);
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
          variant="outline"
          onClick={onSplit}
          disabled={splitDisabled || splitting}
        >
          <Sparkles className="w-3.5 h-3.5 text-teal-600" />
          {splitting ? 'AI 拆分中…' : 'AI 拆分總價'}
        </Button>
      </div>

      {items.map((item, index) => (
        <div key={index} className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-4 transition hover:border-slate-400">
          <div className="flex gap-2">
            <Input
              className="font-medium"
              placeholder="例：網站設計及用戶體驗"
              value={item.title}
              onChange={(e) => update(index, { title: e.target.value })}
            />
            <Input
              className="w-32 text-right"
              type="number"
              value={item.price === 0 ? '' : item.price}
              placeholder="例：18000"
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
            placeholder="例：響應式網頁設計（電腦、平板、手機）"
          />
          <div className="mt-2 grid gap-2 md:grid-cols-3">
            <Input
              type="number"
              className="h-8 text-xs"
              placeholder="預估成本"
              value={item.cost ?? ''}
              onChange={(e) => update(index, { cost: e.target.value === '' ? undefined : Number(e.target.value) })}
            />
            <Input
              className="h-8 text-xs"
              placeholder="技術規格（客戶可見）"
              value={item.spec_note || ''}
              onChange={(e) => update(index, { spec_note: e.target.value })}
            />
            <Input
              className="h-8 text-xs"
              placeholder="內部工時（客戶不可見）"
              value={item.internal_note || ''}
              onChange={(e) => update(index, { internal_note: e.target.value })}
            />
          </div>
        </div>
      ))}

      <div className="flex gap-2">
        <Select value={pick} onValueChange={addFromPriceList}>
          <SelectTrigger className="flex-1">
            <SelectValue placeholder="從價目表選擇項目…" />
          </SelectTrigger>
          <SelectContent>
            {prices.map((price) => (
              <SelectItem key={price.id} value={price.id}>
                {price.category}｜{price.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          onClick={() => setItems([...items, { title: '', bullets: '', price: 0 }])}
        >
          <Plus className="w-4 h-4 mr-1" />新增項目
        </Button>
      </div>

      <div className={`flex justify-between text-sm px-1 ${items.length === 0 ? 'text-amber-700' : diff === 0 ? 'text-teal-700' : 'text-amber-700'}`}>
        <span>{items.length === 0 ? '尚未加入項目' : `明細合計 ${fmt(sum)}`}</span>
        <span>{items.length === 0 ? '可從價目表選擇或按 AI 拆分' : diff === 0 ? '與總價一致' : `與總價相差 ${fmt(diff)}`}</span>
      </div>

      <div className="mt-5 pt-5 border-t border-[rgba(13,26,45,0.08)]">
        <div className="text-xs text-muted-foreground mb-2">折扣（顯示於總價下方）</div>
        <div className="flex items-stretch gap-2">
          <div className="flex h-9 shrink-0 overflow-hidden rounded-md border border-[rgba(13,26,45,0.16)] text-xs">
            {([
              ['percent', '百分比 %'],
              ['amount', '金額 HK$'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setForm({ discountType: key })}
                className={`h-full whitespace-nowrap px-3 ${
                  discountType === key ? 'bg-[#0d1a2d] text-white' : 'bg-white hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Input
            type="number"
            min="0"
            className="h-9 min-w-[96px] flex-1"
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
