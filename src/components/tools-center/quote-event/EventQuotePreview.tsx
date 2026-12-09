import { forwardRef } from 'react';
import type {
  EventDocType,
  EventQuote,
  QuoteGalleryImage,
  QuoteImageCategory,
} from '@/types/eventQuote';
import { EventPreviewItemsTable } from './EventPreviewItemsTable';
import { EventPreviewTerms } from './EventPreviewTerms';
import { quoteGalleryPublicUrl } from '@/hooks/useQuoteGallery';
import {
  QuoteMissingValue,
  QuoteMissingWrap,
} from '../quote-shared/QuoteMissingMark';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';

const sans = { fontFamily: 'Arial, "PingFang HK", "Microsoft JhengHei", sans-serif' };

interface Props {
  q: EventQuote;
  images: QuoteGalleryImage[];
  categories: QuoteImageCategory[];
  docType?: EventDocType;
  overlay?: QuotePreviewOverlay;
}

/**
 * A4 活動報價預覽 —— 外觀逐行照搬原版。
 * 這個 DOM 直接餵給 html2canvas 生成 PDF，任何樣式改動都會令 PDF 走樣。
 */
export const EventQuotePreview = forwardRef<HTMLDivElement, Props>(function EventQuotePreview(
  { q, images, categories, docType = 'quotation', overlay },
  ref,
) {
  const catName = (id: string | null) =>
    categories.find((category) => category.id === id)?.name || '';
  const appendix = images.filter((image) => (q.appendix_image_ids || []).includes(image.id));
  const info = [
    ['活動日期', q.event_date],
    ['活動時間', q.event_time],
    ['活動地點', q.event_venue],
    ['預計參與人數', q.attendees],
  ] as const;
  const docName = docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價';
  const headerTitle = `BW SOLUTION商業活動${docName}`;
  const fallbackTitle = `${docName}標題`;
  const introText =
    docType === 'invoice'
      ? '以下為本次活動的發票明細。'
      : docType === 'receipt'
        ? '以下為本次活動的收款收據。'
        : 'Thank you for using the services of BW SOLUTION. Here are the details of our cooperation project.';
  const totalWord = docType === 'quotation' ? '總價' : '總額';

  return (
    <div
      ref={ref}
      className="w-[794px] min-h-[1123px] flex flex-col bg-white text-black shadow-[0_20px_60px_-20px_rgba(0,0,0,0.25)]"
      style={sans}
    >
      <div data-pdf="header" className="flex items-center justify-between px-[72px] pt-12 pb-6 bg-white">
        <img src="/images/quotes/bw-event-logo.png" alt="BW Solution" className="h-[42px] w-auto" />
        <div className="text-right">
          <p className="text-[19px] font-bold">{headerTitle}</p>
          <p className="text-[11px] mt-1">公關活動｜企業酒會｜開業儀式｜發佈會</p>
          {overlay?.documentNo ? <p className="text-[11px] mt-1">{overlay.documentNo}</p> : null}
        </div>
      </div>

      <div data-pdf="body" className="flex-1 px-[72px] pb-8 bg-white">
        <div data-block className="text-[12px] pt-2">
          <div className="grid grid-cols-[110px_1fr_90px_110px] gap-x-4 border-b border-black py-2">
            <span>customer name:</span>
            <span><QuoteMissingValue value={q.customer_name} block /></span>
            <span>date:</span>
            <span><QuoteMissingValue value={q.quote_date} block /></span>
          </div>
          <div className="grid grid-cols-[110px_1fr_90px_110px] gap-x-4 border-b border-black py-2">
            <span>phone:</span>
            <span><QuoteMissingValue value={q.phone} block /></span>
            <span>PM:</span>
            <span><QuoteMissingValue value={q.pm} block /></span>
          </div>
          <p className="py-2">{introText}</p>
        </div>
        <h1 data-block className="text-center text-[18px] font-bold underline underline-offset-4 py-8">
          <QuoteMissingWrap blank={!q.title.trim()} block className="justify-center">
            {q.title || fallbackTitle}
          </QuoteMissingWrap>
        </h1>
        <div data-block className="text-[12px] leading-[2] pb-4">
          {info.map(([key, value]) => (
            <p key={key} data-missing-row={!value ? 'true' : undefined}>
              {key}：<QuoteMissingValue value={value} />
            </p>
          ))}
        </div>
        {q.overview && (
          <div data-block className="text-[12px] leading-[1.9] pb-5">
            <p>【活動核心確認事項】</p>
            <p className="whitespace-pre-line mt-2">{q.overview}</p>
          </div>
        )}
        <EventPreviewItemsTable q={q} docType={docType} />
        {q.note && <p data-block className="text-[12px] pt-4 whitespace-pre-line">{q.note}</p>}
        {(q.optional_items || []).length > 0 && (
          <div className="pt-8">
            <p data-block className="text-[12px] font-bold underline pb-1">可選服務：</p>
            <p data-block className="text-[12px] pb-3">以下為可選額外服務，不包含在上方{totalWord}內。如需額外服務，請聯絡PM（{q.pm || '項目經理'}）進行確認。</p>
            <EventPreviewItemsTable q={q} optional docType={docType} />
          </div>
        )}
        <EventPreviewTerms q={{ ...q, show_stamp: q.show_stamp || overlay?.companyStamped === true }} docType={docType} overlay={overlay} />
        {appendix.length > 0 && (
          <div className="pt-8">
            <p data-block className="text-[12px] font-bold underline pb-3">過往案例：</p>
            {appendix.filter((_, index) => index % 2 === 0).map((_, rowIndex) => (
              <div key={rowIndex} data-block className="grid grid-cols-2 gap-4 pb-5">
                {appendix.slice(rowIndex * 2, rowIndex * 2 + 2).map((image) => (
                  <div key={image.id}>
                    <p className="text-[12px] font-bold pb-2">{catName(image.category_id)}{catName(image.category_id) ? ' ' : ''}{image.name}</p>
                    <img src={quoteGalleryPublicUrl(image.storage_path)} crossOrigin="anonymous" alt={image.name} className="w-full max-h-[320px] object-contain" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div data-pdf="footer" className="px-[72px] pt-3 pb-8 text-right text-[11px] pr-[120px] bg-white">
        bwsolution.com&nbsp;&nbsp;|&nbsp;&nbsp;BW Business Consultant (Since 2009)
      </div>
    </div>
  );
});
