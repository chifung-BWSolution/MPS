import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { calcTotals, fmtC, withTermDefaults } from '@/lib/eventQuote';
import { BANK, PROJECT_TYPES, defaultTerms, fmt } from '@/lib/webQuoteTemplates';
import type {
  EventDocType,
  EventQuote,
} from '@/types/eventQuote';
import type { QuoteGalleryImage, QuoteImageCategory } from '@/types/quoteResources';
import type { WebQuoteForm, WebQuoteItem } from '@/types/webQuote';

const FONT = 'Microsoft JhengHei';
const CELL_BORDER = { style: BorderStyle.SINGLE, size: 4, color: 'B0B7C3' };

interface DocLine {
  title: string;
  detail: string;
  price: string;
}

interface DocSection {
  heading: string;
  lines: string[];
}

interface DocModel {
  header: string;
  title: string;
  meta: Array<[string, string]>;
  overviewHeading?: string;
  overview?: string;
  items: DocLine[];
  priceLabel: string;
  totals: Array<[string, string]>;
  sections: DocSection[];
}

function textParagraph(text: string, options: { bold?: boolean; size?: number; color?: string } = {}) {
  return new Paragraph({
    children: [
      new TextRun({
        text: text || '',
        font: FONT,
        size: options.size ?? 20,
        bold: options.bold,
        color: options.color,
      }),
    ],
    spacing: { after: 80 },
  });
}

function paragraphsFromText(text: string): Paragraph[] {
  const lines = String(text || '').split('\n');
  return (lines.length ? lines : ['']).map((line) => textParagraph(line));
}

function kvTable(rows: Array<[string, string]>): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: CELL_BORDER,
      bottom: CELL_BORDER,
      left: CELL_BORDER,
      right: CELL_BORDER,
      insideHorizontal: CELL_BORDER,
      insideVertical: CELL_BORDER,
    },
    rows: rows.map(
      ([label, value]) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 26, type: WidthType.PERCENTAGE },
              shading: { fill: 'F2F5F9' },
              children: [textParagraph(label, { bold: true })],
            }),
            new TableCell({
              width: { size: 74, type: WidthType.PERCENTAGE },
              children: paragraphsFromText(value),
            }),
          ],
        }),
    ),
  });
}

function itemsTable(items: DocLine[], priceLabel: string): Table {
  const header = ['項目', '詳情', priceLabel].map(
    (label) =>
      new TableCell({
        shading: { fill: 'E8EEF5' },
        children: [textParagraph(label, { bold: true })],
      }),
  );
  const rows = items.map(
    (item) =>
      new TableRow({
        children: [
          new TableCell({ width: { size: 28, type: WidthType.PERCENTAGE }, children: paragraphsFromText(item.title) }),
          new TableCell({ width: { size: 52, type: WidthType.PERCENTAGE }, children: paragraphsFromText(item.detail) }),
          new TableCell({ width: { size: 20, type: WidthType.PERCENTAGE }, children: paragraphsFromText(item.price) }),
        ],
      }),
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: CELL_BORDER,
      bottom: CELL_BORDER,
      left: CELL_BORDER,
      right: CELL_BORDER,
      insideHorizontal: CELL_BORDER,
      insideVertical: CELL_BORDER,
    },
    rows: [new TableRow({ tableHeader: true, children: header }), ...rows],
  });
}

function totalsTable(totals: Array<[string, string]>): Table {
  return new Table({
    alignment: AlignmentType.RIGHT,
    width: { size: 48, type: WidthType.PERCENTAGE },
    borders: {
      top: CELL_BORDER,
      bottom: CELL_BORDER,
      left: CELL_BORDER,
      right: CELL_BORDER,
      insideHorizontal: CELL_BORDER,
      insideVertical: CELL_BORDER,
    },
    rows: totals.map(
      ([label, value], index) =>
        new TableRow({
          children: [
            new TableCell({
              shading: { fill: index === totals.length - 1 ? 'E8EEF5' : 'FFFFFF' },
              children: [textParagraph(label, { bold: index === totals.length - 1 })],
            }),
            new TableCell({
              shading: { fill: index === totals.length - 1 ? 'E8EEF5' : 'FFFFFF' },
              children: [textParagraph(value, { bold: index === totals.length - 1 })],
            }),
          ],
        }),
    ),
  });
}

async function downloadDocx(model: DocModel, filename: string): Promise<void> {
  const children: Array<Paragraph | Table> = [
    textParagraph(model.header, { bold: true, size: 18, color: '5B6573' }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: model.title, font: FONT, size: 32, bold: true })],
      spacing: { before: 120, after: 240 },
    }),
  ];

  if (model.meta.length) {
    children.push(kvTable(model.meta), textParagraph(''));
  }

  if (model.overview) {
    children.push(
      new Paragraph({
        text: model.overviewHeading || '概述',
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 100 },
      }),
      ...paragraphsFromText(model.overview),
    );
  }

  if (model.items.length) {
    children.push(
      new Paragraph({
        text: '項目明細',
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 100 },
      }),
      itemsTable(model.items, model.priceLabel),
      new Paragraph({ children: [], spacing: { after: 120 } }),
      totalsTable(model.totals),
    );
  }

  for (const section of model.sections) {
    if (!section.lines.length) continue;
    children.push(
      new Paragraph({
        text: section.heading,
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 100 },
      }),
      ...section.lines.map((line) => textParagraph(line)),
    );
  }

  const docxDocument = new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11_906, height: 16_838 },
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(docxDocument);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function metaRows(rows: Array<[string, string]>): Array<[string, string]> {
  return rows.filter(([, value]) => value);
}

function lines(text: string): string[] {
  return (text || '').split('\n').filter((line) => line.trim());
}

function appendixNames(
  images: QuoteGalleryImage[],
  ids: string[],
  categories: QuoteImageCategory[],
): string[] {
  return images
    .filter((image) => ids.includes(image.id))
    .map((image) => {
      const category = categories.find((row) => row.id === image.category_id)?.name || '';
      return [category, image.name].filter(Boolean).join('｜');
    });
}

export async function exportEventQuoteDocx(
  quote: EventQuote,
  docType: EventDocType,
  images: QuoteGalleryImage[],
  categories: QuoteImageCategory[],
  filenameBase: string,
): Promise<void> {
  const q = withTermDefaults(quote);
  const totals = calcTotals(q);
  const docName = docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價';
  const totalLabel = docType === 'quotation' ? '總價' : '總額';
  const appendix = appendixNames(images, q.appendix_image_ids, categories);

  const sections: DocSection[] = [
    {
      heading: docType === 'quotation' ? '細則及條款' : '備註',
      lines: lines(q.terms_text),
    },
    {
      heading:
        docType === 'invoice' ? '付款資料' : docType === 'receipt' ? '收款資料' : '收費',
      lines: [
        `收款主體：${q.payee_company}`,
        ...lines(q.payee_bank),
        ...(q.installments === 2
          ? [
              `第一期費用（${q.payment_1}%）：${fmtC(q.currency, (totals.total * q.payment_1) / 100)}`,
              `第二期費用（${q.payment_2}%）：${fmtC(q.currency, (totals.total * q.payment_2) / 100)}`,
            ]
          : [`全數費用（100%）：${fmtC(q.currency, totals.total)}`]),
        ...(q.payment_method ? [`收款方式：${q.payment_method}`] : []),
      ],
    },
    {
      heading: docType === 'quotation' ? '惡劣天氣改期說明' : '其他說明',
      lines: lines(q.weather_text),
    },
  ];

  if (q.optional_items.length) {
    sections.push({
      heading: '可選服務',
      lines: q.optional_items.map(
        (item) => `${item.category}｜${item.name}：${fmtC(q.currency, item.price)}`,
      ),
    });
  }
  if (appendix.length) {
    sections.push({ heading: '過往案例', lines: appendix });
  }

  await downloadDocx(
    {
      header: `BW SOLUTION商業活動${docName}`,
      title: q.title || `${docName}標題`,
      meta: metaRows([
        ['Customer name', q.customer_name],
        ['Phone', q.phone],
        ['Date', q.quote_date],
        ['PM', q.pm],
        ['活動日期', q.event_date],
        ['活動時間', q.event_time],
        ['活動地點', q.event_venue],
        ['預計參與人數', q.attendees],
      ]),
      overviewHeading: '【活動核心確認事項】',
      overview: q.overview,
      items: q.items.map((item) => ({
        title: [item.category, item.name].filter(Boolean).join('｜'),
        detail: item.description,
        price: fmtC(q.currency, item.price),
      })),
      priceLabel: q.currency === 'CNY' ? '價格 (￥)' : '價格 (HK$)',
      totals: [
        ['小計', fmtC(q.currency, totals.subtotal)],
        ...(totals.hasDiscount
          ? ([['折扣', `- ${fmtC(q.currency, totals.discount)}`]] as Array<[string, string]>)
          : []),
        [totalLabel, fmtC(q.currency, totals.total)],
      ],
      sections,
    },
    `${filenameBase}.docx`,
  );
}

export async function exportWebQuoteDocx(
  form: WebQuoteForm,
  items: WebQuoteItem[],
  images: QuoteGalleryImage[],
  categories: QuoteImageCategory[],
  filenameBase: string,
): Promise<void> {
  const f = { ...defaultTerms(form.type), ...form };
  const template = PROJECT_TYPES[f.type];
  const docType = f.doc_type || 'quotation';
  const docNameEn =
    docType === 'invoice' ? 'Invoice' : docType === 'receipt' ? 'Receipt' : 'Quotation';
  const docNameZh =
    docType === 'invoice' ? '發票' : docType === 'receipt' ? '收據' : '報價單';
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
  const freeMonths = Number(f.freeMonths || 0);
  const appendix = appendixNames(images, f.appendix_image_ids, categories);

  const sections: DocSection[] = [
    { heading: '三、技術交付與維護條款', lines: lines(f.delivery) },
    {
      heading: '四、服務方案與預算',
      lines: [
        ...(hasMonthly ? [f.planIntro, `合約期：${f.years} 年`] : []),
        f.devDesc,
        ...(hasMonthly
          ? [
              `月費：${fmt(f.monthly)}／月`,
              `免月費月數：${freeMonths}`,
              `月費包含：${f.monthlyDesc}`,
            ]
          : []),
      ].filter(Boolean),
    },
    {
      heading: '五、付款計劃',
      lines: [f.payDeposit, f.payFinal, ...(hasMonthly ? [f.payMonthly] : [])].filter(Boolean),
    },
    { heading: '六、條款及細則', lines: lines(f.terms) },
    {
      heading: '七、付款資料',
      lines: BANK.map(([label, value]) => `${label}：${value}`),
    },
  ];
  if (appendix.length) {
    sections.push({ heading: '八、過往案例', lines: appendix });
  }

  await downloadDocx(
    {
      header: `BW Solution – ${docNameEn}`,
      title: f.title || fallbackTitle,
      meta: metaRows([
        ['Client Name', f.client],
        [`${docNameEn} Date`, f.date],
        ['Contact', f.contact],
        ['Project Management', f.pm],
        [`${docNameEn} No.`, f.no],
      ]),
      overviewHeading: '一、項目概述',
      overview: f.brief,
      items: items.map((item) => ({
        title: item.title,
        detail: item.bullets,
        price: fmt(item.price),
      })),
      priceLabel: docType === 'quotation' ? '報價 (HKD)' : '金額 (HKD)',
      totals: [
        ['總額', fmt(subtotal)],
        ...(discount > 0 ? ([['折扣', `- ${fmt(discount)}`]] as Array<[string, string]>) : []),
        ['折後總額', fmt(total)],
      ],
      sections,
    },
    `${filenameBase}.docx`,
  );
}
