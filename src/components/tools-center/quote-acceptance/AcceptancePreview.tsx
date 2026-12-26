import { forwardRef, type ReactNode } from 'react';
import {
  buildAcceptanceIntroText,
  buildAcceptanceMaintenanceSections,
  buildFinalPaymentText,
  composeAcceptanceClient,
  formatDateZh,
  resolveAcceptanceStatement,
  shouldShowAcceptanceFinalPayment,
} from '@/lib/projectAcceptance';
import type { QuotePreviewOverlay } from '@/lib/quotePublicView';
import type { ProjectAcceptanceForm } from '@/types/projectAcceptance';

const lines = (value: string) =>
  (value || '')
    .split('\n')
    .map((line) => line.replace(/^[•\-○]\s*/, '').trim())
    .filter((line) => line.length > 0);

const CHINESE_NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

function chineseIndex(index: number): string {
  // 文件第一節由「一」開始遞進；CHINESE_NUMERALS[0] 是「零」，所以索引要 +1。
  return CHINESE_NUMERALS[index + 1] || String(index + 1);
}

function isValidIsoDate(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function signedDateZh(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Hong_Kong',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(date);
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;
    if (!year || !month || !day) return '';
    return `${Number(year)}年${Number(month)}月${Number(day)}日`;
  } catch {
    return '';
  }
}

export type AcceptanceCheckboxMode = 'blank' | 'interactive' | 'checked';

interface Props {
  form: ProjectAcceptanceForm;
  overlay?: QuotePreviewOverlay;
  /** blank：線下列印空白方框；interactive：線上逐項勾選；checked：已簽署打勾。 */
  checkboxMode?: AcceptanceCheckboxMode;
  /** interactive 模式已勾選的索引（Set 或陣列）。 */
  checkedIndices?: ReadonlySet<number> | readonly number[];
  onToggleItem?: (index: number) => void;
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2
      className="mb-2.5 text-[15px] font-bold text-stone-900"
      style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
    >
      {children}
    </h2>
  );
}

function PdfBlock({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div
      data-pdf-block
      className={className}
      style={{ breakInside: 'avoid', pageBreakInside: 'avoid', ...style }}
    >
      {children}
    </div>
  );
}

/**
 * 《項目完工與交付確認單》A4 預覽 v2.0（同時餵給 html2canvas 與 PDF）。
 *
 * 版面順序：兩欄基本資料表 → 一、交付項目確認 → 二、交付保用期與維護說明
 * → 三、開發尾款支付說明（動態）→ 客戶簽署確認（純公司名抬頭、單方簽署）。
 * showAmount = false 時完全不渲染月費金額、免費贈送價值與整段開發尾款。
 */
export const AcceptancePreview = forwardRef<HTMLDivElement, Props>(function AcceptancePreview(
  { form, overlay, checkboxMode = 'blank', checkedIndices, onToggleItem },
  ref,
) {
  const showAmount = form.showAmount === true;
  const companyStamped = overlay?.companyStamped === true || form.stamp === true;
  const deliveryDateZh = (isValidIsoDate(form.deliveryDate) ? formatDateZh(form.deliveryDate) : '') || '—';
  const signedDate = signedDateZh(overlay?.signedAt) || deliveryDateZh;
  const clientCompany = (form.clientCompany || form.client || '').trim();
  const clientDisplay = composeAcceptanceClient(form.clientCompany || form.client || '', form.contactPerson || '');
  const statement = resolveAcceptanceStatement(form);
  const introText = buildAcceptanceIntroText(form);
  const maintenance = buildAcceptanceMaintenanceSections(form, showAmount);
  const finalPaymentText = showAmount && shouldShowAcceptanceFinalPayment(form)
    ? buildFinalPaymentText({ ...form, showAmount: true })
    : '';
  const checkedSet: ReadonlySet<number> =
    checkedIndices instanceof Set
      ? checkedIndices
      : new Set<number>(Array.isArray(checkedIndices) ? checkedIndices : []);

  const visibleSections: Array<'items' | 'maintenance' | 'final' | 'signature'> = ['items'];
  if (maintenance.length > 0) visibleSections.push('maintenance');
  if (finalPaymentText) visibleSections.push('final');
  visibleSections.push('signature');
  const sectionNumber = (key: 'items' | 'maintenance' | 'final' | 'signature') =>
    chineseIndex(visibleSections.indexOf(key));
  const isChecked = (index: number, accepted: boolean) =>
    checkboxMode === 'checked' ? accepted : checkboxMode === 'interactive' ? checkedSet.has(index) : false;

  return (
    <div
      ref={ref}
      className="bg-white text-stone-800 text-[12.5px] leading-relaxed"
      style={{
        width: 794,
        padding: '36px 56px 48px',
        fontFamily: 'Arial, "PingFang HK", "Microsoft JhengHei", sans-serif',
      }}
    >
      {/* 頁眉：PDF 引擎每頁重複繪製 */}
      <div data-pdf-header className="flex items-end justify-between pb-1">
        <img src="/images/quotes/bw-web-logo.png" alt="BW Solution" className="h-12 w-auto block" />
        <div
          className="font-bold text-[15px] text-stone-900"
          style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
        >
          Project Acceptance Form
        </div>
      </div>

      <div data-pdf-body className="pt-5">
        <h1 className="text-center text-[21px] font-bold tracking-wide text-stone-900 mb-5">
          項目完工與交付確認單
        </h1>

        {/* 基本資料表（2 欄灰框） */}
        <PdfBlock>
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th className="w-[138px] border border-stone-300 bg-stone-100 px-3 py-2 text-left font-semibold text-stone-800">
                  項目
                </th>
                <th className="border border-stone-300 bg-stone-100 px-3 py-2 text-left font-semibold text-stone-800">
                  內容
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['服務提供方', form.providerName || '—'],
                  ['客戶名稱', clientDisplay || '—'],
                  ['聯絡方式', form.contact || '—'],
                  ['項目名稱', form.title || '—'],
                  ['合約單號', form.sourceQuoteNo || '—'],
                  ['完整交付日期', deliveryDateZh],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <tr key={label}>
                  <td className="border border-stone-300 px-3 py-1.5 align-top text-stone-700">{label}</td>
                  <td className="border border-stone-300 px-3 py-1.5 align-top font-medium text-stone-900">{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PdfBlock>

        {/* 一、交付項目確認 */}
        <PdfBlock className="mt-6">
          <SectionHeading>
            {sectionNumber('items')}、交付項目確認（請客戶逐項勾選確認）
          </SectionHeading>
          <p className="text-[12.5px] leading-[1.8] text-stone-800">{introText}</p>
        </PdfBlock>

        <div className="mt-2.5 space-y-2.5">
          {form.items.map((item, index) => {
            const bullets = lines(item.bullets);
            const checked = isChecked(index, item.accepted === true);
            const notes = [
              (item.spec_note || '').trim(),
              (item.acceptance_note || '').trim(),
            ].filter(Boolean);
            return (
              <PdfBlock key={index} className="pl-1">
                <div className="flex items-start gap-1 text-[13px] leading-[1.7] text-stone-900">
                  <span className="shrink-0">•</span>
                  {checkboxMode === 'interactive' ? (
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!onToggleItem}
                      onChange={() => onToggleItem?.(index)}
                      aria-label={`確認交付項目 ${index + 1}`}
                      className="mt-[3px] h-[13px] w-[13px] shrink-0 cursor-pointer accent-teal-700"
                    />
                  ) : (
                    <span className="shrink-0 whitespace-pre font-mono text-[12px] leading-[1.85] text-stone-700">
                      {checked ? '[✓]' : '[  ]'}
                    </span>
                  )}
                  <span className="font-medium">
                    {index + 1}. {item.title || '—'}
                  </span>
                </div>
                {bullets.length > 0 && (
                  <div className="mt-0.5 space-y-0.5 pl-6">
                    {bullets.map((bullet, bulletIndex) => (
                      <p key={bulletIndex} className="text-[12.5px] leading-[1.75] text-stone-700">
                        ○ {bullet}
                      </p>
                    ))}
                  </div>
                )}
                {notes.length > 0 && (
                  <div className="mt-0.5 space-y-0.5 pl-6 text-[11px] leading-[1.65] text-stone-500">
                    {notes.map((note, noteIndex) => (
                      <p key={noteIndex}>{note}</p>
                    ))}
                  </div>
                )}
              </PdfBlock>
            );
          })}
        </div>

        {/* 二、交付保用期與維護說明（動態顯隱與重編） */}
        {maintenance.length > 0 && (
          <div>
            {maintenance.map((section, index) => (
              <PdfBlock key={`${section.title}-${index}`} className={index === 0 ? 'mt-6' : 'mt-3'}>
                {index === 0 && (
                  <SectionHeading>{sectionNumber('maintenance')}、交付保用期與維護說明</SectionHeading>
                )}
                <h3 className="text-[13px] font-bold leading-[1.75] text-stone-900">
                  {index + 1}. {section.title}
                </h3>
                {(section.paragraphs || []).map((paragraph, paragraphIndex) => (
                  <p
                    key={paragraphIndex}
                    className="whitespace-pre-line pl-4 text-[12.5px] leading-[1.8] text-stone-800"
                  >
                    {paragraph}
                  </p>
                ))}
                {(section.bullets || []).length > 0 && (
                  <div className="space-y-1 pl-4">
                    {(section.bullets || []).map((bullet, bulletIndex) => (
                      <p key={bulletIndex} className="text-[12.5px] leading-[1.8] text-stone-800">
                        ○ {bullet}
                      </p>
                    ))}
                  </div>
                )}
              </PdfBlock>
            ))}
          </div>
        )}

        {/* 開發尾款支付說明（動態） */}
        {finalPaymentText && (
          <PdfBlock className="mt-6">
            <SectionHeading>{sectionNumber('final')}、開發尾款支付說明</SectionHeading>
            <p className="whitespace-pre-line text-[12.5px] leading-[1.8] text-stone-800">{finalPaymentText}</p>
          </PdfBlock>
        )}

        {/* 客戶簽署確認（整個區塊不可分頁） */}
        <PdfBlock className="mt-6">
          <SectionHeading>{sectionNumber('signature')}、客戶簽署確認</SectionHeading>
          <p className="whitespace-pre-line text-[12.5px] leading-[1.8] text-stone-800">{statement}</p>

          <div className="mt-5 flex items-stretch justify-between gap-6">
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-medium leading-[1.8] text-stone-800">客戶代表簽名及公司蓋章：</p>
              <p className="mt-1 text-[13px] font-bold leading-[1.8] text-stone-900">
                For and on behalf of {clientCompany || '—'}
              </p>
              <div className="relative h-[92px] w-full">
                {overlay?.customerImageUrl && (
                  <img
                    crossOrigin="anonymous"
                    src={overlay.customerImageUrl}
                    alt="客戶簽名"
                    className="absolute left-4 bottom-1 max-h-[86px] max-w-[70%] object-contain"
                  />
                )}
              </div>
              <p className="text-[12.5px] leading-[1.9] text-stone-800">
                簽署人姓名：
                {overlay?.customerName
                  ? `${overlay.customerName}${overlay.customerTitle ? `（${overlay.customerTitle}）` : ''}`
                  : '__________________________'}
              </p>
              <p className="text-[12.5px] leading-[1.9] text-stone-800">日期：{signedDate || '__________________________'}</p>
            </div>

            {companyStamped && (
              <div className="w-[205px] shrink-0 border-l border-stone-300 pl-5">
                <p className="text-[12px] font-semibold leading-[1.8] text-stone-800">BW Solution Limited</p>
                <p className="text-[11.5px] leading-[1.8] text-stone-500">公司蓋章欄</p>
                <div className="relative h-[86px] w-full">
                  <img
                    crossOrigin="anonymous"
                    src="/images/quotes/bw-web-stamp.png"
                    alt="BW Solution Limited 公司章"
                    className="absolute left-1/2 top-0 h-[86px] w-[86px] -translate-x-1/2 object-contain mix-blend-multiply"
                  />
                </div>
                <p className="text-[11.5px] leading-[1.8] text-stone-500">公司蓋章</p>
              </div>
            )}
          </div>
        </PdfBlock>
      </div>
    </div>
  );
});
