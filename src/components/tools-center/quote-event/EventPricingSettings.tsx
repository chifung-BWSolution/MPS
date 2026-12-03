import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { EventField } from './EventField';
import type { EventQuote } from '@/types/eventQuote';

interface Props {
  q: EventQuote;
  set: (patch: Partial<EventQuote>) => void;
}

export function EventPricingSettings({ q, set }: Props) {
  const sum = Number(q.payment_1 || 0) + (q.installments === 2 ? Number(q.payment_2 || 0) : 0);
  const pill = (value: 1 | 2) =>
    `px-4 py-1.5 text-sm rounded-full border transition-colors ${
      q.installments === value
        ? 'bg-[#0d1a2d] text-white border-[#0d1a2d]'
        : 'border-[rgba(13,26,45,0.16)] text-[#0d1a2d] hover:bg-slate-50'
    }`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-sm">報價貨幣</span>
        <select
          className="h-8 rounded-md border border-input bg-white px-2 text-sm"
          value={q.currency || 'HKD'}
          onChange={(e) => set({ currency: e.target.value as EventQuote['currency'] })}
        >
          <option value="HKD">港幣 HK$</option>
          <option value="CNY">人民幣 ￥</option>
        </select>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm">全單折扣</span>
        <Switch
          checked={!!q.discount_enabled}
          onCheckedChange={(value) => set({ discount_enabled: value })}
        />
      </div>
      {q.discount_enabled && (
        <div className="flex gap-2">
          <select
            className="h-9 rounded-md border border-input bg-white px-2 text-sm"
            value={q.discount_type}
            onChange={(e) =>
              set({ discount_type: e.target.value as EventQuote['discount_type'] })
            }
          >
            <option value="percent">百分比 %</option>
            <option value="amount">金額 {q.currency === 'CNY' ? '￥' : 'HK$'}</option>
          </select>
          <Input
            type="number"
            value={q.discount_value}
            onChange={(e) => set({ discount_value: Number(e.target.value) })}
          />
        </div>
      )}
      <EventField label="表格下方備註（留空不顯示）">
        <Textarea rows={2} value={q.note || ''} onChange={(e) => set({ note: e.target.value })} />
      </EventField>
      <div>
        <span className="block text-[11px] tracking-wider text-muted-foreground mb-2">付款期數</span>
        <div className="flex gap-2 mb-3">
          <button
            type="button"
            className={pill(1)}
            onClick={() => set({ installments: 1, payment_1: 100 })}
          >
            1 期
          </button>
          <button
            type="button"
            className={pill(2)}
            onClick={() => set({ installments: 2, payment_1: 70, payment_2: 30 })}
          >
            2 期
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <EventField label="第一期 %">
            <Input
              type="number"
              value={q.payment_1}
              onChange={(e) => set({ payment_1: Number(e.target.value) })}
            />
          </EventField>
          {q.installments === 2 && (
            <EventField label="第二期 %">
              <Input
                type="number"
                value={q.payment_2}
                onChange={(e) => set({ payment_2: Number(e.target.value) })}
              />
            </EventField>
          )}
        </div>
        {sum !== 100 && (
          <p className="text-xs text-destructive mt-2">付款百分比總和為 {sum}%，必須等於 100%</p>
        )}
      </div>
    </div>
  );
}
