import { calcTotals, withTermDefaults } from '@/lib/eventQuote';
import { BANK, PROJECT_TYPES, defaultTerms, fmt } from '@/lib/webQuoteTemplates';
import type { EventDocType, EventQuote } from '@/types/eventQuote';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

type Cell = string | number;
type Row = Cell[];

async function writeWorkbook(rows: Row[], sheetName: string, filename: string, widths: number[]) {
  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = widths.map((width) => ({ wch: width }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, filename);
}

export async function exportEventQuoteXlsx(
  quote: EventQuote,
  docType: EventDocType,
  filenameBase: string,
): Promise<void> {
  const q = withTermDefaults(quote);
  const totals = calcTotals(q);
  const docName = docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價';
  const totalLabel = docType === 'quotation' ? '總價' : '總額';

  const rows: Row[] = [
    [`BW SOLUTION商業活動${docName}`],
    ['標題', q.title],
    ['Customer name', q.customer_name],
    ['Phone', q.phone],
    ['Date', q.quote_date],
    ['PM', q.pm],
    ['活動日期', q.event_date],
    ['活動時間', q.event_time],
    ['活動地點', q.event_venue],
    ['預計參與人數', q.attendees],
    ['貨幣', q.currency],
    [],
    ['項目', '內容', '詳情', '價格'],
    ...q.items.map((item): Row => [
      item.category,
      item.name,
      item.description,
      Number(item.price) || 0,
    ]),
    [],
    ['小計', totals.subtotal],
    ...(totals.hasDiscount ? ([['折扣', totals.discount]] as Row[]) : []),
    [totalLabel, totals.total],
    [],
    [docType === 'quotation' ? '細則及條款' : '備註', q.terms_text],
    ['收款主體', q.payee_company],
    ['銀行資料', q.payee_bank],
    ['收款方式', q.payment_method],
    [docType === 'quotation' ? '惡劣天氣改期說明' : '其他說明', q.weather_text],
    ['付款期數', q.installments],
    ['第一期 %', q.payment_1],
    ['第二期 %', q.payment_2],
  ];

  if (q.optional_items.length) {
    rows.push([], ['可選服務'], ['項目', '內容', '詳情', '價格']);
    q.optional_items.forEach((item) => {
      rows.push([item.category, item.name, item.description, Number(item.price) || 0]);
    });
  }

  await writeWorkbook(rows, docName, `${filenameBase}.xlsx`, [20, 24, 50, 14]);
}

export async function exportWebQuoteXlsx(
  form: WebQuoteForm,
  items: WebQuoteItem[],
  filenameBase: string,
): Promise<void> {
  const f = { ...defaultTerms(form.type), ...form };
  const template = PROJECT_TYPES[f.type];
  const docType = f.doc_type || 'quotation';
  const docNameZh = docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價單';
  const fallbackTitle =
    docType === 'quotation'
      ? template.title
      : template.title.replace(/書面報價單/g, `書面${docNameZh}`);
  const subtotal = items.reduce((sum, item) => sum + Number(item.price || 0), 0);
  const discountValue = Number(f.discountValue || 0);
  const isPercent = (f.discountType || 'percent') === 'percent';
  const discount = isPercent ? Math.round((subtotal * discountValue) / 100) : discountValue;
  const total = subtotal - discount;
  const hasMonthly = Number(f.monthly || 0) > 0;

  const rows: Row[] = [
    [`BW Solution – ${docType === 'invoice' ? 'Invoice' : docType === 'receipt' ? 'Receipt' : 'Quotation'}`],
    ['標題', f.title || fallbackTitle],
    ['客戶名稱', f.client],
    ['報價日期', f.date],
    ['聯絡人 / 電話', f.contact],
    ['項目經理', f.pm],
    ['報價編號', f.no],
    ['項目概述', f.brief],
    [],
    ['項目', '詳情', '金額 (HKD)'],
    ...items.map((item): Row => [item.title, item.bullets, Number(item.price) || 0]),
    [],
    ['總額', subtotal],
    ...(discount > 0 ? ([['折扣', discount]] as Row[]) : []),
    ['折後總額', total],
    [],
    ['三、技術交付與維護條款', f.delivery],
    ['四、服務方案說明', f.planIntro],
    ['一次性開發費說明', f.devDesc],
    ...(hasMonthly
      ? ([
          ['月費 (HKD)', Number(f.monthly) || 0],
          ['免月費月數', Number(f.freeMonths) || 0],
          ['合約年期', Number(f.years) || 0],
          ['月費包含內容', f.monthlyDesc],
        ] as Row[])
      : []),
    ['五、首期付款說明', f.payDeposit],
    ['五、尾期付款說明', f.payFinal],
    ['五、定期月費說明', f.payMonthly],
    ['六、條款及細則', f.terms],
    ['七、付款資料'],
    ...BANK.map(([label, value]): Row => [label, value]),
    [],
    ['月費', fmt(f.monthly)],
  ];

  await writeWorkbook(rows, docNameZh, `${filenameBase}.xlsx`, [24, 50, 16]);
}
