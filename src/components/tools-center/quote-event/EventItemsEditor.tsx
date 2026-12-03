import { useState } from 'react';
import { ArrowUp, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { EventQuoteItem, PriceItem } from '@/types/eventQuote';

interface Props {
  items: EventQuoteItem[];
  prices: PriceItem[];
  onChange: (items: EventQuoteItem[]) => void;
}

export function EventItemsEditor({ items, prices, onChange }: Props) {
  const [pick, setPick] = useState('');

  const update = (index: number, patch: Partial<EventQuoteItem>) => {
    onChange(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  };
  const remove = (index: number) => {
    onChange(items.filter((_, itemIndex) => itemIndex !== index));
  };
  const moveUp = (index: number) => {
    if (!index) return;
    const next = [...items];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    onChange(next);
  };
  const addFromList = (id: string) => {
    setPick('');
    const price = prices.find((item) => item.id === id);
    if (!price) return;
    onChange([
      ...items,
      {
        category: price.category,
        name: price.name,
        description: price.description || '',
        price: price.price || 0,
        ...(price.cost === null || price.cost === undefined ? {} : { cost: price.cost }),
      },
    ]);
  };

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={index} className="rounded-xl border border-[rgba(13,26,45,0.08)] bg-white p-3 space-y-2">
          <div className="flex gap-2">
            <Input
              className="w-28"
              placeholder="例：場地佈置"
              value={item.category}
              onChange={(e) => update(index, { category: e.target.value })}
            />
            <Input
              className="flex-1"
              placeholder="例：Backdrop"
              value={item.name}
              onChange={(e) => update(index, { name: e.target.value })}
            />
            <button
              type="button"
              onClick={() => moveUp(index)}
              className="p-2 text-slate-400 hover:text-[#0d1a2d]"
              title="上移"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => remove(index)}
              className="p-2 text-slate-400 hover:text-destructive"
              title="刪除"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <Textarea
            rows={3}
            placeholder="例：尺寸、物料、安裝及拆卸…"
            value={item.description}
            onChange={(e) => update(index, { description: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">HK$</span>
            <Input
              type="number"
              className="w-36"
              value={item.price === 0 ? '' : item.price}
              placeholder="例：5000"
              onChange={(e) => update(index, { price: Number(e.target.value) })}
            />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <Select value={pick} onValueChange={addFromList}>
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
          onClick={() => onChange([...items, { category: '', name: '', description: '', price: 0 }])}
        >
          <Plus className="w-4 h-4 mr-1" />空白項目
        </Button>
      </div>
    </div>
  );
}
