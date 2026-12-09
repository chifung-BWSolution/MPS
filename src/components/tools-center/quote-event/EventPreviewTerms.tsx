import { calcTotals, fmtC, withTermDefaults } from '@/lib/eventQuote';
import type { EventDocType, EventQuote } from '@/types/eventQuote';
import { StampImage } from './StampImage';
import { QuoteMissingWrap } from '../quote-shared/QuoteMissingMark';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';

const Lines = ({ text }: { text: string }) => {
  const lines = (text || '').split('\n').filter((line) => line.trim());
  if (lines.length === 0) {
    return <p><QuoteMissingWrap blank block /></p>;
  }
  return (
    <>
      {lines.map((line, index) => (
        <p key={index} className="font-normal">{line}</p>
      ))}
    </>
  );
};

export function EventPreviewTerms({
  q: raw,
  docType = 'quotation',
  overlay,
}: {
  q: EventQuote;
  docType?: EventDocType;
  overlay?: QuotePreviewOverlay;
}) {
  const q = withTermDefaults(raw);
  const { total } = calcTotals(q);
  const two = q.installments === 2;
  const isQuotation = docType === 'quotation';
  const termsHeading = isQuotation ? '細則及條款 :' : '備註 :';
  const paymentHeading =
    docType === 'invoice' ? '付款資料：' : docType === 'receipt' ? '收款資料：' : '收費：';
  const firstTiming =
    docType === 'receipt'
      ? '已收取'
      : docType === 'invoice'
        ? '發票開立後支付'
        : '此報價簽訂後即時支付，開展策劃工作';
  const secondTiming = docType === 'receipt' ? '已收取' : '活動前一天支付';
  const fullTiming =
    docType === 'receipt'
      ? '已收取'
      : docType === 'invoice'
        ? '發票開立後支付'
        : '此報價簽訂後即時支付';
  const weatherHeading = isQuotation ? '惡劣天氣改期說明：' : '其他說明：';

  return (
    <div className="text-[12px] leading-[1.9] font-bold">
      <div data-block className="pt-6">
        <p>{termsHeading}</p>
        <Lines text={q.terms_text} />
      </div>
      <div data-block className="pt-5">
        <p>{paymentHeading}</p>
        <p className="font-normal">
          {isQuotation
            ? `服務費${two ? '可分二期' : '一次性'}支付予 `
            : docType === 'invoice'
              ? '費用支付予 '
              : '款項已收取，收款主體：'}
          <QuoteMissingWrap blank={!q.payee_company}>{q.payee_company}</QuoteMissingWrap>
        </p>
        <Lines text={q.payee_bank} />
        {q.payment_method && <p className="font-normal">收款方式：{q.payment_method}</p>}
        {two ? (
          <>
            <p className="font-normal">第一期費用（{q.payment_1}%）- {firstTiming}（{fmtC(q.currency, (total * q.payment_1) / 100)}）</p>
            <p className="font-normal">第二期費用（{q.payment_2}%）- {secondTiming}（{fmtC(q.currency, (total * q.payment_2) / 100)}）</p>
          </>
        ) : (
          <p className="font-normal">全數費用（100%）- {fullTiming}（{fmtC(q.currency, total)}）</p>
        )}
      </div>
      <div data-block className="pt-5">
        <p>{weatherHeading}</p>
        <Lines text={q.weather_text} />
      </div>
      <div data-block className="pt-6">
        <div className="grid grid-cols-2 border border-black font-normal">
          <div className="h-40 flex flex-col justify-end p-2 border-r border-black">
            {overlay?.customerImageUrl ? (
              <div className="mb-1 flex flex-1 flex-col items-center justify-center">
                <img crossOrigin="anonymous" src={overlay.customerImageUrl} alt="客戶簽名" className="max-h-16 max-w-[70%] object-contain" />
                <p className="text-[10px] leading-tight text-center">
                  {overlay.customerName}{overlay.customerTitle ? ` · ${overlay.customerTitle}` : ''}
                  {overlay.signedAt ? ` · ${new Date(overlay.signedAt).toLocaleString('zh-HK')}` : ''}
                </p>
              </div>
            ) : null}
            <span>Signed on behalf of Customer</span>
          </div>
          <div className="h-40 flex flex-col justify-between p-2">
            <div className="h-[100px]">
              {q.show_stamp && <StampImage company={q.payee_company} className="h-[100px] w-[100px]" />}
            </div>
            <span>Signed on behalf of <QuoteMissingWrap blank={!q.payee_company}>{q.payee_company}</QuoteMissingWrap></span>
          </div>
        </div>
      </div>
    </div>
  );
}
