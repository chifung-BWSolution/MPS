import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { EventField } from './EventField';
import type { PriceItem } from '@/types/eventQuote';
import type { PriceItemInput } from '@/hooks/useEventPriceItems';

interface Props {
  item: Partial<PriceItem>;
  onClose: () => void;
  onSave: (input: PriceItemInput) => Promise<PriceItem>;
}

export function EventPriceItemDialog({ item, onClose, onSave }: Props) {
  const [form, setForm] = useState<PriceItemInput>({
    id: item.id,
    category: item.category || '',
    name: item.name || '',
    description: item.description || '',
    price: Number(item.price) || 0,
    cost: item.cost ?? null,
    sort_order: Number(item.sort_order) || 0,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      await onSave({
        ...form,
        category: form.category.trim(),
        name: form.name.trim(),
        price: Number(form.price) || 0,
        cost: form.cost === null || form.cost === undefined ? null : Number(form.cost) || 0,
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '儲存失敗');
    }
    setSaving(false);
  };

  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{item.id ? '編輯價目項目' : '新增價目項目'}</DialogTitle>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <EventField label="分類">
            <Input
              placeholder="如 場地佈置"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
          </EventField>
          <EventField label="內容名稱">
            <Input
              placeholder="如 Backdrop"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </EventField>
        </div>
        <EventField label="預設詳情（每行一點）">
          <Textarea
            rows={7}
            placeholder="輸入預設詳情"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </EventField>
        <div className="grid grid-cols-2 gap-3">
          <EventField label="預設價格 (HK$)">
            <Input
              type="number"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
            />
          </EventField>
          <EventField label="預估成本 (HK$，選填)">
            <Input
              type="number"
              value={form.cost ?? ''}
              onChange={(e) =>
                setForm({ ...form, cost: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
          </EventField>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button
            disabled={saving || !form.category.trim() || !form.name.trim()}
            onClick={() => void submit()}
          >
            {saving ? '儲存中…' : '儲存'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
