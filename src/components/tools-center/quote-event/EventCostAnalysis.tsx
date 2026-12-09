import { Input } from '@/components/ui/input';
import { calcTotals, fmtC } from '@/lib/eventQuote';
import { QUOTE_MARGIN_WARN_PERCENT, quoteMarginTone } from '@/lib/quoteEsign';
import type { EventQuote } from '@/types/eventQuote';

interface Props {
  q: EventQuote;
  set: (patch: Partial<EventQuote>) => void;
}

export function EventCostAnalysis({ q, set }: Props) {
  const items = q.items || [];
  const setCost = (index: number, value: string) => {
    set({
      items: items.map((item, itemIndex) =>
        itemIndex === index
          ? { ...item, cost: value === '' ? undefined : Number(value) }
          : item,
      ),
    });
  };

  const revenue = calcTotals(q).total;
  const cost = items.reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
  const profit = revenue - cost;
  const margin = revenue ? (profit / revenue) * 100 : 0;
  const tone = quoteMarginTone(margin);
  const pct = (part: number, whole: number) =>
    whole ? `${((part / whole) * 100).toFixed(1)}%` : '—';

  if (!items.length) return <p className="text-sm text-muted-foreground">先加入報價項目。</p>;

  return (
    <div className="text-sm">
      <div className="grid grid-cols-[1fr_80px_90px] gap-2 text-xs text-muted-foreground pb-2 border-b">
        <span>項目</span><span className="text-right">價格</span><span className="text-right">預估成本</span>
      </div>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[1fr_80px_90px] gap-2 items-center py-1.5 border-b border-slate-100">
          <span className="truncate">{item.name || '未命名'}</span>
          <span className="text-right tabular-nums">{fmtC(q.currency, Number(item.price) || 0)}</span>
          <Input
            type="number"
            className="h-8 text-right"
            value={item.cost ?? ''}
            onChange={(e) => setCost(index, e.target.value)}
          />
        </div>
      ))}
      <table className="w-full mt-4 border border-[rgba(13,26,45,0.08)] text-sm">
        <thead className="bg-slate-50 text-xs text-muted-foreground">
          <tr><th className="p-2 text-left">對比</th><th className="p-2 text-right">金額</th><th className="p-2 text-right">佔比</th></tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className="border-t"><td className="p-2">報價收入（折扣後）</td><td className="p-2 text-right">{fmtC(q.currency, revenue)}</td><td className="p-2 text-right">100%</td></tr>
          <tr className="border-t"><td className="p-2">預估總成本</td><td className="p-2 text-right">{fmtC(q.currency, cost)}</td><td className="p-2 text-right">{pct(cost, revenue)}</td></tr>
          <tr className="border-t font-semibold"><td className="p-2">預估利潤</td><td className={`p-2 text-right ${profit < 0 ? 'text-destructive' : ''}`}>{fmtC(q.currency, profit)}</td><td className="p-2 text-right">{pct(profit, revenue)}</td></tr>
        </tbody>
      </table>
      {revenue > 0 && tone === 'low' && (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
          毛利率 {margin.toFixed(1)}%，低於 {QUOTE_MARGIN_WARN_PERCENT}%
        </p>
      )}
      <p className="text-xs text-muted-foreground mt-2">此表僅供內部參考，不會出現在 PDF。</p>
    </div>
  );
}
