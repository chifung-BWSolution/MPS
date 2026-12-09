import { Fragment, forwardRef, type ReactNode } from 'react';
import { PROJECT_TYPES, BANK, fmt, defaultTerms } from '@/lib/webQuoteTemplates';
import { quoteGalleryPublicUrl } from '@/hooks/useQuoteGallery';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/quoteResources';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';
import {
  QuoteMissingTape,
  QuoteMissingValue,
  QuoteMissingWrap,
} from '../quote-shared/QuoteMissingMark';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';

const lines = (s: string) => (s || '').split('\n').filter((x) => x.trim());

const navy = '#1f4e79';
const H = ({ children }: { children: ReactNode }) => (
  <h2 style={{ borderLeft: '4px solid #3b8fd6', color: '#1e3a5f' }} className="pl-3 text-[15px] font-bold mt-7 mb-3">{children}</h2>
);
const th = { background: navy, color: '#fff' };

interface Props {
  form: WebQuoteForm;
  items: WebQuoteItem[];
  appendixImages?: QuoteGalleryImage[];
  categories?: QuoteImageCategory[];
  overlay?: QuotePreviewOverlay;
}

/**
 * A4 開發報價預覽 —— 外觀逐行照搬原版。
 * 這個 DOM 同時餵給 html2canvas 與 A4 分頁預覽，任何樣式改動都會令 PDF 走樣。
 */
export const WebQuotePreview = forwardRef<HTMLDivElement, Props>(function WebQuotePreview(
  { form: f0, items, appendixImages = [], categories = [], overlay },
  ref,
) {
  const form = { ...defaultTerms(f0.type), ...f0 };
  const template = PROJECT_TYPES[form.type];
  const subtotal = items.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const discountValue = Number(form.discountValue || 0);
  const isPercent = (form.discountType || 'percent') === 'percent';
  const discount = isPercent ? Math.round((subtotal * discountValue) / 100) : discountValue;
  const total = subtotal - discount;
  const baseDate = form.date ? new Date(form.date) : new Date();
  const dateText = baseDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const expiry = new Date(baseDate);
  expiry.setDate(expiry.getDate() + 30);
  const deposit = Math.round(total * 0.7);
  const freeMonths = Number(form.freeMonths || 0);
  const hasMonthly = Number(form.monthly || 0) > 0;
  const prepay =
    hasMonthly && form.showMonthlyTotal
      ? Number(form.monthly) * Number(form.prepayMonths || 0)
      : 0;
  const catName = (id: string | null) =>
    categories.find((category) => category.id === id)?.name || '';
  const docType = form.doc_type || 'quotation';
  const docNameEn = docType === 'invoice' ? 'Invoice' : docType === 'receipt' ? 'Receipt' : 'Quotation';
  const docNameZh = docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價單';
  const docNoLabel = `${docNameEn} No.:`;
  const fallbackTitle =
    docType === 'quotation'
      ? template.title
      : template.title.replace(/書面報價單/g, `書面${docNameZh}`);
  const section2Title =
    docType === 'quotation' ? '二、核心功能開發範圍與報價' : '二、核心功能開發範圍與金額';
  const section7Title =
    docType === 'invoice'
      ? '七、付款資料及銀行賬戶資訊'
      : docType === 'receipt'
        ? '七、收款資料及銀行賬戶資訊'
        : '七、付款條款及銀行賬戶資訊';
  const priceHeader = docType === 'quotation' ? '報價 (港元)' : '金額 (港元)';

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
        <div className="font-bold text-[15px]" style={{ fontFamily: 'Georgia, serif' }}>{docNameEn} – BW Solution</div>
      </div>
      <div data-pdf-body className="pt-8">
        <div className="grid grid-cols-[110px_1fr_140px_1fr] gap-x-4 gap-y-3 text-[12px]">
          {([
            ['Client Name:', <QuoteMissingValue value={form.client} block />],
            [`${docNameEn} Date:`, <QuoteMissingValue value={form.date}>{dateText}</QuoteMissingValue>],
            ['Contact:', <QuoteMissingValue value={form.contact} block />],
            ['Project Management:', <QuoteMissingValue value={form.pm} block />],
            ['', null],
            [docNoLabel, <QuoteMissingValue value={overlay?.documentNo || form.no} block />],
          ] as Array<[string, ReactNode]>).map(([key, value], index) => (
            <Fragment key={`cell-${index}`}>
              <span style={{ color: navy }}>{key}</span>
              <span>{value}</span>
            </Fragment>
          ))}
        </div>
        <h1 className="text-center text-[18px] font-bold mt-6 pb-3" style={{ color: '#1e3a5f', borderBottom: '2px solid #334155' }}>
          <QuoteMissingWrap blank={!form.title} block className="justify-center">
            {form.title || fallbackTitle}
          </QuoteMissingWrap>
        </h1>

        <H>一、項目概述</H>
        <p className="whitespace-pre-line">
          <QuoteMissingWrap blank={!form.brief} block>{form.brief || '—'}</QuoteMissingWrap>
        </p>

        <H>{section2Title}</H>
        <table className="w-full border-collapse">
          <thead><tr><th style={th} className="p-2 text-center">項目</th><th style={th} className="p-2 w-36 text-center">{priceHeader}</th></tr></thead>
          <tbody>
            {items.length === 0 && (
              <tr data-missing-row="true" className="border border-stone-300 align-top">
                <td className="p-2 border-r border-stone-300"><QuoteMissingWrap blank block /></td>
                <td className="p-2 text-center font-bold"><QuoteMissingWrap blank block className="justify-center" /></td>
              </tr>
            )}
            {items.map((item, index) => {
              const bullets = (item.bullets || '').split('\n').filter(Boolean);
              return (
                <tr key={index} className="border border-stone-300 align-top">
                  <td className="p-2 border-r border-stone-300">
                    <div className="font-bold">
                      <QuoteMissingWrap blank={!item.title} block>{item.title}</QuoteMissingWrap>
                    </div>
                    {bullets.length > 0
                      ? bullets.map((bullet, bulletIndex) => <div key={bulletIndex}>• {bullet.replace(/^[•\-]\s*/, '')}</div>)
                      : <div className="mt-1"><QuoteMissingTape block /></div>}
                    {item.spec_note ? <div className="mt-1 text-[11px]">{item.spec_note}</div> : null}
                  </td>
                  <td className="p-2 text-center font-bold">
                    <QuoteMissingWrap
                      blank={!Number.isFinite(Number(item.price)) || Number(item.price) <= 0}
                      block
                      className="justify-center"
                    >
                      {fmt(item.price)}
                    </QuoteMissingWrap>
                  </td>
                </tr>
              );
            })}
            <tr style={{ background: '#e8f0f8' }} className="border border-stone-300"><td className="p-2 text-right font-bold">總額</td><td className="p-2 text-center font-bold" style={{ color: navy }}>{fmt(subtotal)}</td></tr>
            {discount > 0 && <tr className="border border-stone-300"><td className="p-2 text-right font-bold">折扣{isPercent ? `（${discountValue}%）` : ''}</td><td className="p-2 text-center font-bold text-red-600">- {fmt(discount)}</td></tr>}
            {discount > 0 && <tr style={{ background: '#e8f0f8' }} className="border border-stone-300"><td className="p-2 text-right font-bold">折後總額</td><td className="p-2 text-center font-bold" style={{ color: navy }}>{fmt(total)}</td></tr>}
            {prepay > 0 && <tr className="border border-stone-300 align-top"><td className="p-2 border-r border-stone-300"><div className="font-bold">次輪月費（{form.prepayMonths} 個月）</div><div>• 系統交付後，月費按半年預繳。</div></td><td className="p-2 text-center font-bold">{fmt(prepay)}</td></tr>}
            {prepay > 0 && <tr style={{ background: '#e8f0f8' }} className="border border-stone-300"><td className="p-2 text-right font-bold">總價</td><td className="p-2 text-center font-bold" style={{ color: navy }}>{fmt(total + prepay)}</td></tr>}
          </tbody>
        </table>

        <H>三、技術交付與維護條款</H>
        {lines(form.delivery).length > 0
          ? lines(form.delivery).map((line, index) => <p key={index} className="mb-1">• {line}</p>)
          : <p className="mb-1"><QuoteMissingWrap blank block /></p>}

        <H>四、服務方案與預算</H>
        {hasMonthly && (
          <p className="mb-2">
            <QuoteMissingWrap blank={!form.planIntro}>{form.planIntro}</QuoteMissingWrap>
            （合約期 {form.years} 年）
          </p>
        )}
        <table className="w-full border-collapse">
          <thead><tr><th style={{ background: '#2e3e50', color: '#fff' }} className="p-2 text-left">項目</th><th style={{ background: '#2e3e50', color: '#fff' }} className="p-2 text-left">說明</th><th style={{ background: '#2e3e50', color: '#fff' }} className="p-2 w-32">金額 (HKD)</th></tr></thead>
          <tbody>
            <tr className="border border-stone-300 align-top"><td className="p-2 font-bold">一次性開發費</td><td className="p-2"><QuoteMissingWrap blank={!form.devDesc}>{form.devDesc}</QuoteMissingWrap></td><td className="p-2 font-bold" style={{ color: navy }}>{fmt(total)}</td></tr>
            {hasMonthly && freeMonths > 0 && <tr className="border border-stone-300 align-top"><td className="p-2 font-bold">首 {freeMonths} 個月月費贈送</td><td className="p-2">免費贈送前 {freeMonths} 個月月費（價值 {fmt(freeMonths * form.monthly)}）。</td><td className="p-2 font-bold">$0</td></tr>}
            {hasMonthly && <tr className="border border-stone-300 align-top"><td className="p-2 font-bold">月費服務方案</td><td className="p-2"><QuoteMissingWrap blank={!form.monthlyDesc}>{form.monthlyDesc}</QuoteMissingWrap>{freeMonths > 0 ? `（第 ${freeMonths + 1} 個月起收取）` : ''}</td><td className="p-2 font-bold" style={{ color: navy }}>{fmt(form.monthly)}/月</td></tr>}
          </tbody>
        </table>

        <H>五、付款計劃</H>
        <table className="w-full border-collapse">
          <thead><tr>{['付款節點', '比例', '金額 (HKD)', '說明'].map((header) => <th key={header} className="p-2 text-left bg-stone-100 border border-stone-300">{header}</th>)}</tr></thead>
          <tbody>
            <tr className="border border-stone-300"><td className="p-2 font-bold">首期付款</td><td className="p-2">70%</td><td className="p-2">{fmt(deposit)}</td><td className="p-2"><QuoteMissingWrap blank={!form.payDeposit}>{form.payDeposit}</QuoteMissingWrap></td></tr>
            <tr className="border border-stone-300"><td className="p-2 font-bold">尾期付款</td><td className="p-2">30%</td><td className="p-2">{fmt(total - deposit)}</td><td className="p-2"><QuoteMissingWrap blank={!form.payFinal}>{form.payFinal}</QuoteMissingWrap></td></tr>
            {hasMonthly && <tr className="border border-stone-300"><td className="p-2 font-bold">定期月費</td><td className="p-2">—</td><td className="p-2">{fmt(form.monthly)} / 月</td><td className="p-2">{freeMonths > 0 ? `第 ${freeMonths + 1} 個月起` : '上線後'}<QuoteMissingWrap blank={!form.payMonthly}>{form.payMonthly}</QuoteMissingWrap></td></tr>}
          </tbody>
        </table>

        <H>六、條款及細則</H>
        {lines(form.terms).length === 0 && (
          <p className="mb-1"><QuoteMissingWrap blank block /></p>
        )}
        {[...lines(form.terms), `報價有效期：${dateText} 起 30 天（至 ${expiry.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}）。`].map((line, index) => <p key={index} className="mb-1"><b>{index + 1}.</b> {line}</p>)}

        <H>{section7Title}</H>
        <p className="mb-2">付款方式：(i) 以支票支付（不接受期票/本票）；(ii) 通過銀行轉帳 / 轉數快 (FPS)。</p>
        <table className="w-full border-collapse">
          <tbody>{BANK.map(([key, value]) => <tr key={key} className="border border-stone-300"><td className="p-2 font-bold w-1/2">{key}</td><td className="p-2">{value}</td></tr>)}</tbody>
        </table>

        {appendixImages.length > 0 && (
          <>
            <H>八、過往案例</H>
            <div className="grid grid-cols-2 gap-4">
              {appendixImages.map((image) => (
                <div key={image.id} className="border border-stone-300 p-2">
                  <p className="text-[11px] font-bold mb-1">
                    {catName(image.category_id)}{catName(image.category_id) ? ' ' : ''}{image.name}
                  </p>
                  <img
                    src={quoteGalleryPublicUrl(image.storage_path)}
                    crossOrigin="anonymous"
                    alt={image.name}
                    className="w-full max-h-[260px] object-contain"
                  />
                </div>
              ))}
            </div>
          </>
        )}

        <div data-pdf-block className="grid grid-cols-2 gap-10 mt-10">
          {[['BW Solution Limited', form.pm, dateText], [form.client, overlay?.customerName || '', overlay?.signedAt ? new Date(overlay.signedAt).toLocaleDateString('zh-HK') : '']].map(([company, name, date], index) => (
            <div key={index}>
              <p>同意及確認：</p>
              <p className="font-bold"><QuoteMissingWrap blank={!company} block>{company}</QuoteMissingWrap></p>
              <div className="border-b border-stone-800 h-16 mb-3 relative">
                {index === 0 && (form.stamp || overlay?.companyStamped) && <img src="/images/quotes/bw-web-stamp.png" alt="Company stamp" className="absolute left-16 -top-6 w-28 h-28 mix-blend-multiply" />}
                {index === 1 && overlay?.customerImageUrl && (
                  <img crossOrigin="anonymous" src={overlay.customerImageUrl} alt="客戶簽名" className="absolute left-1/2 -translate-x-1/2 -top-2 max-h-14 max-w-[70%] object-contain" />
                )}
              </div>
              <p>授權簽名及公司蓋章</p>
              <p>姓名：{name}{index === 1 && overlay?.customerTitle ? `（${overlay.customerTitle}）` : ''}</p>
              <p>日期：{date}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});
