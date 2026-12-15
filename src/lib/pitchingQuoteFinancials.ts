/**
 * 報價 → Pitching 財務數字（純函數，無 IO）。
 *
 * 口徑與報價單一致：
 * - 預計收入 = 報價折扣後總額
 * - 預計支出 = 細項「內部成本」(cost) 加總，不含可選服務
 * - GP = 收入 − 支出，比率 = GP ÷ 收入
 */
import { calcTotals } from './eventQuote.ts';
import type { EventQuote, EventQuoteItem } from '../types/eventQuote.ts';
import type { WebQuote, WebQuoteItem } from '../types/webQuote.ts';

export type QuoteFinancials = {
  income: number;
  expense: number;
  gp: number;
  /** 0–1；收入為 0 時為 null。 */
  ratio: number | null;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function sumCost(items: ReadonlyArray<Pick<EventQuoteItem | WebQuoteItem, 'cost'>> | null | undefined): number {
  if (!items?.length) return 0;
  return round2(
    items.reduce((sum, item) => {
      const cost = Number(item.cost);
      return sum + (Number.isFinite(cost) ? cost : 0);
    }, 0),
  );
}

export function withGp(income: number, expense: number): QuoteFinancials {
  const safeIncome = Number.isFinite(income) ? round2(income) : 0;
  const safeExpense = Number.isFinite(expense) ? round2(expense) : 0;
  const gp = round2(safeIncome - safeExpense);
  return {
    income: safeIncome,
    expense: safeExpense,
    gp,
    ratio: safeIncome > 0 ? Math.round((gp / safeIncome) * 10000) / 10000 : null,
  };
}

export function eventQuoteFinancials(
  quote: Pick<
    EventQuote,
    'items' | 'discount_enabled' | 'discount_type' | 'discount_value'
  >,
): QuoteFinancials {
  const totals = calcTotals(quote);
  return withGp(totals.total, sumCost(quote.items));
}

export function webQuoteFinancials(
  quote: Pick<WebQuote, 'items' | 'total'>,
): QuoteFinancials {
  const itemsTotal = round2(
    (quote.items || []).reduce((sum, item) => {
      const price = Number(item.price);
      return sum + (Number.isFinite(price) ? price : 0);
    }, 0),
  );
  const total = Number(quote.total);
  const income = Number.isFinite(total) && total > 0 ? total : itemsTotal;
  return withGp(income, sumCost(quote.items));
}
