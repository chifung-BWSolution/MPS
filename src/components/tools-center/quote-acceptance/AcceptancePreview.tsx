import { Fragment, forwardRef, type ReactNode } from 'react';
import { acceptanceTotals } from '@/lib/projectAcceptance';
import { fmt } from '@/lib/webQuoteTemplates';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import type { ProjectAcceptanceForm } from '@/types/projectAcceptance';

const lines = (value: string) => (value || '').split('\n').filter((line) => line.trim().length > 0);
const navy = '#1f4e79';
const th = { background: navy, color: '#fff' };

const H = ({ children }: { children: ReactNode }) => (
  <h2
    style={{ borderLeft: '4px solid #3b8fd6', color: '#1e3a5f' }}
    className="pl-3 text-[15px] font-bold mt-7 mb-3"
  >
    {children}
  </h2>
);

function displayDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface Props {
  form: ProjectAcceptanceForm;
  overlay?: QuotePreviewOverlay;
}

/**
 * 項目驗收單 A4 預覽（同時餵給 html2canvas 與 PDF）。
 *
 * showAmount = false 時：不渲染金額欄、不渲染任何小計／總額／月費／尾款區塊；
 * 標題固定為「項目交付與驗收確認單（Project Acceptance Form）」。
 */
export const AcceptancePreview = forwardRef<HTMLDivElement, Props>(function AcceptancePreview(
  { form, overlay },
  ref,
) {
  const showAmount = form.showAmount === true;
  const amounts = acceptanceTotals(form);
  const companyStamped = overlay?.companyStamped === true || form.stamp === true;
  const deliveryDateText = displayDate(form.deliveryDate);
  const signedDateText = overlay?.signedAt
    ? new Date(overlay.signedAt).toLocaleDateString('zh-HK')
    : '';

  return (
    <div
      ref={ref}
      className="bg-white text-stone-800 text-[12px] leading-relaxed"
      style={{
        width: 794,
        padding: '48px 56px',
        fontFamily: 'Arial, "PingFang HK", "Microsoft JhengHei", sans-serif',
      }}
    >
      <div data-pdf-header className="flex justify-between items-end pt-2 pb-3">
        <img src="/images/quotes/bw-web-logo.png" alt="BW Solution" className="h-12 w-auto block" />
        <div className="font-bold text-[15px]" style={{ fontFamily: 'Georgia, serif' }}>
          Project Acceptance Form – BW Solution
        </div>
      </div>

      <div data-pdf-body className="pt-8">
        <div className="grid grid-cols-[130px_1fr_140px_1fr] gap-x-4 gap-y-3 text-[12px]">
          {(
            [
              ['Client Name:', form.client || '—'],
              ['Acceptance No.:', overlay?.documentNo || form.no || '—'],
              ['Contact:', form.contact || '—'],
              ['Project Management:', form.pm || '—'],
              ['Delivery Date:', deliveryDateText],
              ['Warranty Start Date:', displayDate(form.warrantyStartDate)],
              ['Source Quotation No.:', form.sourceQuoteNo || '—'],
              ['', null],
            ] as Array<[string, ReactNode]>
          ).map(([key, value], index) => (
            <Fragment key={`acceptance-cell-${index}`}>
              <span style={{ color: navy }}>{key}</span>
              <span>{value}</span>
            </Fragment>
          ))}
        </div>

        <h1
          className="text-center text-[18px] font-bold mt-6 pb-1"
          style={{ color: '#1e3a5f', borderBottom: '2px solid #334155' }}
        >
          項目交付與驗收確認單（Project Acceptance Form）
        </h1>
        {form.title ? (
          <p className="text-center text-[13.5px] font-bold mt-2" style={{ color: navy }}>
            {form.title}
          </p>
        ) : null}

        <H>一、項目概述</H>
        <p className="whitespace-pre-line">{form.brief || '—'}</p>

        <H>二、交付項目與驗收明細</H>
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th style={th} className="p-2 text-center">交付項目</th>
              {showAmount ? <th style={th} className="p-2 w-36 text-center">金額 (港元)</th> : null}
              <th style={th} className="p-2 w-28 text-center">驗收狀態</th>
            </tr>
          </thead>
          <tbody>
            {form.items.length === 0 && (
              <tr className="border border-stone-300 align-top">
                <td className="p-2" colSpan={showAmount ? 3 : 2}>尚未填寫交付項目</td>
              </tr>
            )}
            {form.items.map((item, index) => {
              const bullets = lines(item.bullets);
              return (
                <tr key={index} className="border border-stone-300 align-top">
                  <td className="p-2 border-r border-stone-300">
                    <div className="font-bold">{item.title || '未命名項目'}</div>
                    {bullets.map((bullet, bulletIndex) => (
                      <div key={bulletIndex}>• {bullet.replace(/^[•\-]\s*/, '')}</div>
                    ))}
                    {item.spec_note ? <div className="mt-1 text-[11px]">{item.spec_note}</div> : null}
                    {item.acceptance_note ? (
                      <div className="mt-1 text-[11px]" style={{ color: '#475569' }}>
                        驗收備註：{item.acceptance_note}
                      </div>
                    ) : null}
                  </td>
                  {showAmount ? (
                    <td className="p-2 text-center font-bold align-top">{fmt(item.price)}</td>
                  ) : null}
                  <td className="p-2 text-center align-top">
                    <span
                      className="inline-block rounded px-1.5 py-0.5 text-[11px] font-bold"
                      style={{
                        background: item.accepted ? '#e6f4ea' : '#fdecec',
                        color: item.accepted ? '#1e6b3a' : '#a12a2a',
                      }}
                    >
                      {item.accepted ? '已交付驗收' : '未驗收'}
                    </span>
                  </td>
                </tr>
              );
            })}
            {showAmount && (
              <>
                <tr className="border border-stone-300">
                  <td className="p-2 text-right font-bold" colSpan={2}>項目小計</td>
                  <td className="p-2 text-center font-bold">{fmt(amounts.subtotal)}</td>
                </tr>
                {amounts.discount > 0 && (
                  <tr className="border border-stone-300">
                    <td className="p-2 text-right font-bold" colSpan={2}>
                      折扣{form.discountType === 'percent' ? `（${form.discountValue}%）` : ''}
                    </td>
                    <td className="p-2 text-center font-bold text-red-600">- {fmt(amounts.discount)}</td>
                  </tr>
                )}
                <tr style={{ background: '#e8f0f8' }} className="border border-stone-300">
                  <td className="p-2 text-right font-bold" colSpan={2}>合約總額</td>
                  <td className="p-2 text-center font-bold" style={{ color: navy }}>{fmt(amounts.total)}</td>
                </tr>
                {form.monthly > 0 && (
                  <tr className="border border-stone-300">
                    <td className="p-2 text-right font-bold" colSpan={2}>月費服務方案</td>
                    <td className="p-2 text-center font-bold" style={{ color: navy }}>{fmt(form.monthly)}／月</td>
                  </tr>
                )}
                {form.payFinal.trim() ? (
                  <tr className="border border-stone-300 align-top">
                    <td className="p-2 text-right font-bold" colSpan={2}>尾款說明</td>
                    <td className="p-2 text-left" colSpan={1}>{form.payFinal}</td>
                  </tr>
                ) : null}
              </>
            )}
          </tbody>
        </table>

        <H>三、交付與保養條款</H>
        {lines(form.delivery).length > 0 ? (
          lines(form.delivery).map((line, index) => (
            <p key={index} className="mb-1">• {line}</p>
          ))
        ) : (
          <p className="mb-1">—</p>
        )}

        <H>四、驗收確認聲明</H>
        <p className="whitespace-pre-line">{form.acceptanceStatement || '—'}</p>

        <div data-pdf-block className="grid grid-cols-2 gap-10 mt-10">
          {(
            [
              ['BW Solution Limited', form.pm || '', deliveryDateText],
              [form.client || '', overlay?.customerName || '', signedDateText],
            ] as Array<[string, string, string]>
          ).map(([company, name, date], index) => (
            <div key={index}>
              <p>同意及確認：</p>
              <p className="font-bold">{company || '—'}</p>
              <div className="border-b border-stone-800 h-16 mb-3 relative">
                {index === 0 && companyStamped && (
                  <img
                    src="/images/quotes/bw-web-stamp.png"
                    alt="Company stamp"
                    className="absolute left-16 -top-6 w-28 h-28 mix-blend-multiply"
                  />
                )}
                {index === 1 && overlay?.customerImageUrl && (
                  <img
                    crossOrigin="anonymous"
                    src={overlay.customerImageUrl}
                    alt="客戶簽名"
                    className="absolute left-1/2 -translate-x-1/2 -top-2 max-h-14 max-w-[70%] object-contain"
                  />
                )}
              </div>
              <p>授權簽名及公司蓋章</p>
              <p>
                姓名：{name || '—'}
                {index === 1 && overlay?.customerTitle ? `（${overlay.customerTitle}）` : ''}
              </p>
              <p>日期：{date || '—'}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
