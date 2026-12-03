import { calcTotals, fmtC } from '@/lib/eventQuote';
import type { EventDocType, EventQuote } from '@/types/eventQuote';
import { QuoteMissingWrap } from '../quote-shared/QuoteMissingMark';

const td = 'border-r border-b border-black px-2.5 py-2 align-top';

interface Props {
  q: EventQuote;
  optional?: boolean;
  docType?: EventDocType;
}

export function EventPreviewItemsTable({ q, optional = false, docType = 'quotation' }: Props) {
  const totals = optional ? { hasDiscount: false, subtotal: 0, discount: 0, total: 0 } : calcTotals(q);
  const items = (optional ? q.optional_items : q.items) || [];
  const totalLabel = docType === 'quotation' ? '總價：' : '總額：';

  return (
    <table className="w-full border-separate border-spacing-0 border-l border-t border-black text-[12px] leading-relaxed">
      <thead>
        <tr data-block>
          <th className={`${td} text-left w-[13%]`}>項目</th>
          <th className={`${td} text-left w-[17%] font-normal`}>內容</th>
          <th className={`${td} text-left font-normal`}>詳情</th>
          <th className={`${td} text-left w-[16%] font-normal`}>價格</th>
        </tr>
      </thead>
      <tbody>
        {items.length === 0 && (
          <tr data-missing-row="true">
            {[0, 1, 2, 3].map((cell) => (
              <td key={cell} className={td}>
                <QuoteMissingWrap blank block />
              </td>
            ))}
          </tr>
        )}
        {items.map((item, index) => {
          const first = index === 0 || items[index - 1].category !== item.category;
          let span = 1;
          if (first) {
            while (index + span < items.length && items[index + span].category === item.category) {
              span += 1;
            }
          }
          return (
            <tr key={index} data-block>
              {first && (
                <td rowSpan={span} className={`${td} font-bold`}>
                  <QuoteMissingWrap blank={!item.category} block>{item.category}</QuoteMissingWrap>
                </td>
              )}
              <td className={`${td} whitespace-pre-line`}>
                <QuoteMissingWrap blank={!item.name} block>{item.name}</QuoteMissingWrap>
              </td>
              <td className={`${td} whitespace-pre-line`}>
                <QuoteMissingWrap blank={!item.description} block>{item.description}</QuoteMissingWrap>
              </td>
              <td className={td}>
                <QuoteMissingWrap
                  blank={!Number.isFinite(Number(item.price)) || Number(item.price) <= 0}
                  block
                >
                  {fmtC(q.currency, item.price)}
                </QuoteMissingWrap>
              </td>
            </tr>
          );
        })}
        {totals.hasDiscount && (
          <>
            <tr data-block><td colSpan={3} className={`${td} text-right`}>小計：</td><td className={td}>{fmtC(q.currency, totals.subtotal)}</td></tr>
            <tr data-block><td colSpan={3} className={`${td} text-right`}>折扣{q.discount_type === 'percent' ? `（${q.discount_value}%）` : ''}：</td><td className={td}>- {fmtC(q.currency, totals.discount)}</td></tr>
          </>
        )}
        {!optional && (
          <tr data-block>
            <td colSpan={3} className={`${td} text-right font-bold`}>{totalLabel}</td>
            <td className={`${td} font-bold`}>{fmtC(q.currency, totals.total)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
