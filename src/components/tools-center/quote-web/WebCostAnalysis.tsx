import { Input } from '@/components/ui/input';
import { QUOTE_MARGIN_WARN_PERCENT, quoteMarginTone } from '@/lib/quoteEsign';
import { fmt, webQuoteTotal } from '@/lib/webQuoteTemplates';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

export function WebCostAnalysis({
  items,
  form,
  setItems,
}: {
  items: WebQuoteItem[];
  form: WebQuoteForm;
  setItems: (items: WebQuoteItem[]) => void;
}) {
  const setCost = (index: number, value: string) => {
    setItems(items.map((item, itemIndex) => (
      itemIndex === index ? { ...item, cost: value === '' ? undefined : Number(value) } : item
    )));
  };
  const revenue = webQuoteTotal(form, items);
  const cost = items.reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
  const profit = revenue - cost;
  const margin = revenue ? (profit / revenue) * 100 : 0;
  const tone = quoteMarginTone(margin);
  const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '—');

  if (!items.length) return <p className="text-sm text-muted-foreground">先加入報價項目。</p>;

  return (
    <div className="text-sm">
      <div className="grid grid-cols-[1fr_80px_90px] gap-2 border-b pb-2 text-xs text-muted-foreground">
        <span>項目</span><span className="text-right">價格</span><span className="text-right">預估成本</span>
      </div>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[1fr_80px_90px] items-center gap-2 border-b border-slate-100 py-1.5">
          <span className="truncate">{item.title || '未命名'}</span>
          <span className="text-right tabular-nums">{fmt(item.price)}</span>
          <Input
            type="number"
            className="h-8 text-right"
            value={item.cost ?? ''}
            onChange={(event) => setCost(index, event.target.value)}
          />
        </div>
      ))}
      <table className="mt-4 w-full border border-[rgba(13,26,45,0.08)] text-sm">
        <thead className="bg-slate-50 text-xs text-muted-foreground">
          <tr><th className="p-2 text-left">對比</th><th className="p-2 text-right">金額</th><th className="p-2 text-right">佔比</th></tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className="border-t"><td className="p-2">報價收入（折扣後）</td><td className="p-2 text-right">{fmt(revenue)}</td><td className="p-2 text-right">100%</td></tr>
          <tr className="border-t"><td className="p-2">預估總成本</td><td className="p-2 text-right">{fmt(cost)}</td><td className="p-2 text-right">{pct(cost, revenue)}</td></tr>
          <tr className="border-t font-semibold">
            <td className="p-2">預估利潤</td>
            <td className={`p-2 text-right ${profit < 0 ? 'text-destructive' : ''}`}>{fmt(profit)}</td>
            <td className="p-2 text-right">{pct(profit, revenue)}</td>
          </tr>
        </tbody>
      </table>
      {revenue > 0 && tone === 'low' && (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800">
          毛利率 {margin.toFixed(1)}%，低於 {QUOTE_MARGIN_WARN_PERCENT}%
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">此表僅供內部參考，不會出現在 PDF。月費不計入這次一次性收入。</p>
    </div>
  );
}
