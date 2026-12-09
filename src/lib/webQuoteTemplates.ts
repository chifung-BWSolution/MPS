import type {
  WebProjectType,
  WebQuote,
  WebQuoteForm,
  WebQuoteItem,
  WebQuoteRow,
} from '@/types/webQuote';

export interface ProjectTypeTemplate {
  label: string;
  title: string;
  hint: string;
  monthlyDesc: string;
  days: string;
  delivery: string[];
}

export const PROJECT_TYPES: Record<WebProjectType, ProjectTypeTemplate> = {
  framer: {
    label: 'Framer 企業官網',
    title: '官方網站製作服務 書面報價單（Base：Framer）',
    hint: 'UI/UX 設計、頁數、CMS、多語言、表單、SEO、寄存、保安上線',
    monthlyDesc:
      '網域名稱、網站寄存／Framer 發布方案、SSL、定期備份。超出範圍之內容更新及功能開發另行報價。',
    days: '20–30 個工作日',
    delivery: [
      '平台形式：基於 Framer 的響應式網頁（Web-based），優化瀏覽器及手機瀏覽體驗。',
      '部署：協助於客戶指定域名進行上線。',
      '驗收與保養：正式啟動後提供 3 個月免費修改（針對系統錯誤及已確認範圍內之功能優化）。',
      '教學會議：完成設計後提供 1 次使用教學（約 1 小時）。',
      '內容責任：文案、照片及授權文件由客戶提供；本公司負責排版上稿及格式調整。',
    ],
  },
  shopify: {
    label: 'Shopify 電商網站',
    title: '官方網站及電子商務系統製作服務 書面報價單（Base：Shopify）',
    hint: '網站設計、多語言、CMS、商城功能、數據分析、保安、培訓、寄存、合規',
    monthlyDesc:
      '系統維護、Shopify 平台技術支援、安全更新、技術支援（4 小時響應）、每年最多 4 小時微調支援、數據備份報告。',
    days: '14–20 個工作日',
    delivery: [
      '平台形式：基於 Shopify 的響應式網頁版（Web-based），確保跨平台兼容性。',
      '部署：協助於客戶 Shopify 帳號進行主題安裝、客製化設定及上架部署。',
      '驗收與保養：正式啟動後提供 3 個月免費修改服務（針對系統錯誤及功能優化）。',
      '教學會議：完成設計後提供 1 次使用教學會議（約 1 小時）。',
      '產品內容：商品文字、圖片、規格由客戶提供，BW Solution 負責上架及格式調整。',
    ],
  },
  erp: {
    label: 'ERP / 營運管理系統',
    title: '營運管理系統（ERP）書面報價單',
    hint: '基礎平台與權限、CRM、工單派單、報價發票、庫存、人事考勤、報表、資料匯入',
    monthlyDesc:
      '雲端托管、數據每日備份、保安更新、Bug 修復、故障支援（一般 4 小時內回應）。',
    days: '約 7 週開發 + 1 個月保用期',
    delivery: [
      '平台形式：雲端網頁系統，電腦及手機瀏覽器可用；正式環境與測試環境分開。',
      '驗收與保用：交付上線後提供約 1 個月保用期，期間可作已確認範圍內之缺陷修正及細微調整。',
      '技術支援：在獲授權下進行必要遠端支援，一般故障目標於 4 小時內回應。',
      '教學會議：上線前集中培訓 2 節（每節約 2 小時）及操作手冊。',
      '數據擁有權：數據資產 100% 歸客戶所有，可一鍵匯出 Excel/CSV。',
    ],
  },
  pos: {
    label: 'POS / 會員管理系統',
    title: '業務綜合管理系統（POS & CRM）書面報價單',
    hint: '會員系統、POS 收銀、庫存、佣金計算、考勤、老闆 Dashboard',
    monthlyDesc:
      '7×24 系統穩定度監控與 Bug 緊急修復、雲端伺服器維護、SSL 及數據每日自動備份、系統版本日常維護與技術支援。',
    days: '分兩階段交付，約 4–6 週',
    delivery: [
      '平台形式：雲端 SaaS 系統，支援電腦、平板及手機瀏覽器。',
      '第三方服務費用：WhatsApp API、SMS、Payment Gateway 手續費等實報實銷。',
      '需求變更：超出範圍之新增功能按 Man-Hour（HKD $1,000 / 小時）另行報價。',
      '教學會議：上線前提供員工操作培訓。',
    ],
  },
  booking: {
    label: '線上預約 / 活動系統',
    title: '線上預約系統 書面報價單',
    hint: '前端 UI/UX、後端數據庫及防超賣、Email/SMS 通知、QA 測試與部署',
    monthlyDesc: '雲端伺服器維護、SSL、數據備份及 Bug 修復支援。',
    days: '約 15 個工作天',
    delivery: [
      '平台形式：響應式網頁（Mobile/Desktop）。',
      '第三方費用：SMS 發送費按實際條數實報實銷；域名及雲端伺服器費用按實際代收代付。',
      '驗收與保養：首年系統保養及 Bug Fixing 支援服務。',
      '後台管理：提供 Admin 後台，可即時查看及匯出 CSV 名單。',
    ],
  },
  custom: {
    label: '客製化系統開發',
    title: '客製化系統開發 書面報價單',
    hint: '需求分析、UI/UX、前端、後端 API、數據庫、第三方整合、QA、部署培訓',
    monthlyDesc:
      '雲端托管、備份、保安更新、故障支援（一般 4 小時內回應）、已承諾功能缺陷修正。',
    days: '約 6–8 週',
    delivery: [
      '平台形式：雲端網頁系統，電腦及手機瀏覽器可用。',
      '驗收與保用：上線後提供 1 個月保用期。',
      '技術支援：在獲授權下進行必要遠端支援。',
      '內容責任：資料、文案及舊數據由客戶提供；本公司負責設定及上線。',
    ],
  },
};

export const PROJECT_TYPE_OPTIONS = (
  Object.entries(PROJECT_TYPES) as Array<[WebProjectType, ProjectTypeTemplate]>
).map(([value, template]) => ({ value, label: template.label }));

export const STANDARD_TERMS = [
  '知識產權：合約期滿且費用結清後，系統及網站資產歸客戶擁有。',
  '變更請求：超出原定範圍的重大變更另行報價。',
  '保密條款：雙方對合作過程中涉及的商業資訊及技術資料負有保密義務。',
  '付款責任：客戶同意按照方案的時間表支付款項。付款延遲會暫停項目，BW Solution Limited 恕不負責。',
  '內容提供：上傳之文字、圖片等內容需由客戶提供，BW Solution 負責上架及格式調整。',
];

export const BANK: Array<[string, string]> = [
  ['公司名稱', 'BW Solution Limited'],
  ['銀行', 'HSBC 匯豐銀行'],
  ['銀行賬戶', '747-216752-001'],
  ['轉數快識別碼 (FPS)', '114625023'],
];

export interface WebQuoteTerms {
  delivery: string;
  planIntro: string;
  devDesc: string;
  payDeposit: string;
  payFinal: string;
  payMonthly: string;
  terms: string;
}

export function defaultTerms(type: WebProjectType): WebQuoteTerms {
  const template = PROJECT_TYPES[type] || PROJECT_TYPES.framer;
  return {
    delivery: template.delivery.join('\n'),
    planIntro: '本項目收費結構為：開發費（一次性）+ 月費服務方案。期滿可續約。',
    devDesc: `包含上述全部核心功能開發範圍、部署及初期培訓。預計 ${template.days} 完成。`,
    payDeposit: '合約簽訂後 7 日內支付，專案正式啟動。',
    payFinal: '項目交付並驗收確認後支付。',
    payMonthly: '每年預繳，直至合約期滿。',
    terms: STANDARD_TERMS.join('\n'),
  };
}

export const fmt = (n: number | string | null | undefined): string =>
  'HK$ ' + Number(n || 0).toLocaleString('en-US');

export function todayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function quotePrefix(date: string): string {
  const [year, month] = (date || todayISO()).split('-');
  return `QUO${(year || '').slice(2)}${month || ''}`;
}

/**
 * QUO + YYMM + 序號。取同期最大序號 +1；資料庫 unique 約束仍是最後防線。
 * 例：QUO2612-001、QUO2612-002
 */
export function suggestWebQuoteNo(existingNos: readonly string[], date = todayISO()): string {
  const prefix = quotePrefix(date);
  const pattern = new RegExp(`^${prefix}(?:-(\\d+))?$`);
  let max = 0;
  for (const no of existingNos) {
    const match = pattern.exec(String(no || '').trim());
    if (!match) continue;
    const sequence = match[1] ? Number(match[1]) : 0;
    if (Number.isFinite(sequence) && sequence > max) max = sequence;
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function emptyWebQuoteForm(date = todayISO(), no = ''): WebQuoteForm {
  return {
    type: 'framer',
    title: '',
    client: '',
    contact: '',
    no: no || suggestWebQuoteNo([], date),
    date,
    pm: '',
    total: 0,
    brief: '',
    monthly: 0,
    freeMonths: 0,
    years: 3,
    monthlyDesc: PROJECT_TYPES.framer.monthlyDesc,
    ...defaultTerms('framer'),
    discountType: 'percent',
    discountValue: 0,
    showMonthlyTotal: false,
    prepayMonths: '',
    stamp: false,
    appendix_image_ids: [],
    doc_type: 'quotation',
  };
}

export function webQuoteSubtotal(items: readonly WebQuoteItem[]): number {
  return items.reduce((sum, item) => sum + Number(item.price || 0), 0);
}

export function webQuoteDiscount(
  form: Pick<WebQuoteForm, 'discountType' | 'discountValue'>,
  subtotal: number,
): number {
  const value = Number(form.discountValue || 0);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return form.discountType === 'amount' ? value : Math.round((subtotal * value) / 100);
}

export function webQuoteTotal(
  form: Pick<WebQuoteForm, 'discountType' | 'discountValue'>,
  items: readonly WebQuoteItem[],
): number {
  const subtotal = webQuoteSubtotal(items);
  return Math.max(0, subtotal - webQuoteDiscount(form, subtotal));
}

function asString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isProjectType(value: unknown): value is WebProjectType {
  return typeof value === 'string' && value in PROJECT_TYPES;
}

function normalizeForm(raw: unknown): WebQuoteForm {
  const base = emptyWebQuoteForm();
  if (!raw || typeof raw !== 'object') return base;
  const row = raw as Record<string, unknown>;
  const type = isProjectType(row.type) ? row.type : 'framer';
  const terms = defaultTerms(type);
  const appendix = Array.isArray(row.appendix_image_ids)
    ? row.appendix_image_ids.filter((id): id is string => typeof id === 'string')
    : [];
  return {
    type,
    title: asString(row.title),
    client: asString(row.client),
    contact: asString(row.contact),
    no: asString(row.no, base.no),
    date: asString(row.date, base.date),
    pm: asString(row.pm, base.pm),
    total: asNumber(row.total, base.total),
    brief: asString(row.brief),
    monthly: asNumber(row.monthly, base.monthly),
    freeMonths: asNumber(row.freeMonths),
    years: asNumber(row.years, base.years),
    monthlyDesc: asString(row.monthlyDesc, PROJECT_TYPES[type].monthlyDesc),
    delivery: asString(row.delivery, terms.delivery),
    planIntro: asString(row.planIntro, terms.planIntro),
    devDesc: asString(row.devDesc, terms.devDesc),
    payDeposit: asString(row.payDeposit, terms.payDeposit),
    payFinal: asString(row.payFinal, terms.payFinal),
    payMonthly: asString(row.payMonthly, terms.payMonthly),
    terms: asString(row.terms, terms.terms),
    discountType: row.discountType === 'amount' ? 'amount' : 'percent',
    discountValue:
      row.discountValue === '' || row.discountValue === undefined || row.discountValue === null
        ? 0
        : Math.max(0, asNumber(row.discountValue)),
    showMonthlyTotal: row.showMonthlyTotal === true,
    prepayMonths:
      row.prepayMonths === '' || row.prepayMonths === undefined || row.prepayMonths === null
        ? ''
        : Math.max(0, asNumber(row.prepayMonths)),
    stamp: row.stamp === true,
    appendix_image_ids: appendix,
    doc_type:
      row.doc_type === 'invoice'
        ? 'invoice'
        : row.doc_type === 'receipt'
          ? 'receipt'
          : 'quotation',
  };
}

export function normalizeWebQuoteItem(raw: unknown): WebQuoteItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const cost = row.cost;
  const spec = asString(row.spec_note).trim();
  const internal = asString(row.internal_note).trim();
  return {
    title: asString(row.title),
    bullets: asString(row.bullets),
    price: Math.max(0, asNumber(row.price)),
    ...(cost === undefined || cost === null || cost === '' ? {} : { cost: Math.max(0, asNumber(cost)) }),
    ...(spec ? { spec_note: spec } : {}),
    ...(internal ? { internal_note: internal } : {}),
  };
}

export function normalizeWebQuote(raw: unknown): WebQuote {
  const base = emptyWebQuoteForm();
  if (!raw || typeof raw !== 'object') {
    return { no: base.no, client: '', type: 'framer', total: 0, monthly: 0, quote_date: base.date, form: base, items: [] };
  }
  const row = raw as Record<string, unknown>;
  const form = normalizeForm(row.form);
  const items = Array.isArray(row.items)
    ? row.items.map(normalizeWebQuoteItem).filter((item): item is WebQuoteItem => item !== null)
    : [];
  return {
    id: typeof row.id === 'string' && row.id ? row.id : undefined,
    no: asString(row.no, form.no),
    client: asString(row.client, form.client),
    type: isProjectType(row.type) ? row.type : form.type,
    total: asNumber(row.total, webQuoteTotal(form, items)),
    monthly: asNumber(row.monthly, form.monthly),
    quote_date: asString(row.quote_date, form.date),
    form,
    items,
    created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

export interface WebQuoteImportDraft {
  type?: string;
  title?: string;
  client?: string;
  contact?: string;
  pm?: string;
  no?: string;
  quote_date?: string;
  brief?: string;
  total?: number;
  monthly?: number;
  free_months?: number;
  years?: number;
  monthly_desc?: string;
  delivery?: string;
  plan_intro?: string;
  dev_desc?: string;
  pay_deposit?: string;
  pay_final?: string;
  pay_monthly?: string;
  terms?: string;
  discount_type?: string;
  discount_value?: number;
  items?: unknown[];
}

function filled(value: string | undefined, fallback: string): string {
  const text = (value || '').trim();
  return text || fallback;
}

/** 把 AI 讀到的過往開發報價整理成可直接儲存的草稿。編號撞車時改派新號。 */
export function webQuoteFromImport(
  data: WebQuoteImportDraft | null | undefined,
  options: { fileName: string; existingNos: readonly string[] },
): WebQuote {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(data?.quote_date || '')
    ? String(data?.quote_date)
    : todayISO();
  const type: WebProjectType = isProjectType(data?.type) ? data.type : 'custom';
  const terms = defaultTerms(type);
  const base = emptyWebQuoteForm(date, suggestWebQuoteNo(options.existingNos, date));
  const requestedNo = (data?.no || '').trim();
  const no = requestedNo && !options.existingNos.includes(requestedNo) ? requestedNo : base.no;
  const items = (Array.isArray(data?.items) ? data.items : [])
    .map(normalizeWebQuoteItem)
    .filter((item): item is WebQuoteItem => item !== null && item.title.trim() !== '');
  const statedTotal = Math.max(0, Number(data?.total) || 0);
  const years = Number(data?.years);
  const form: WebQuoteForm = {
    ...base,
    type,
    title: (data?.title || '').trim() || options.fileName.replace(/\.[^.]+$/, '') || '未命名報價',
    client: (data?.client || '').trim(),
    contact: (data?.contact || '').trim(),
    pm: (data?.pm || '').trim(),
    no,
    date,
    total: statedTotal || webQuoteSubtotal(items),
    brief: data?.brief || '',
    monthly: Math.max(0, Number(data?.monthly) || 0),
    freeMonths: Math.max(0, Number(data?.free_months) || 0),
    years: Number.isFinite(years) && years > 0 ? years : base.years,
    monthlyDesc: filled(data?.monthly_desc, PROJECT_TYPES[type].monthlyDesc),
    delivery: filled(data?.delivery, terms.delivery),
    planIntro: filled(data?.plan_intro, terms.planIntro),
    devDesc: filled(data?.dev_desc, terms.devDesc),
    payDeposit: filled(data?.pay_deposit, terms.payDeposit),
    payFinal: filled(data?.pay_final, terms.payFinal),
    payMonthly: filled(data?.pay_monthly, terms.payMonthly),
    terms: filled(data?.terms, terms.terms),
    discountType: data?.discount_type === 'amount' ? 'amount' : 'percent',
    discountValue: Math.max(0, Number(data?.discount_value) || 0),
  };
  return normalizeWebQuote({
    no,
    client: form.client,
    type,
    monthly: form.monthly,
    quote_date: date,
    form,
    items,
  });
}

export function webQuoteFromRow(row: WebQuoteRow): WebQuote {
  const payload =
    row.payload && typeof row.payload === 'object'
      ? (row.payload as Record<string, unknown>)
      : {};
  const quote = normalizeWebQuote({
    ...payload,
    id: row.id,
    no: row.no,
    client: row.client ?? (payload.form as Record<string, unknown> | undefined)?.client,
    type: row.type ?? (payload.form as Record<string, unknown> | undefined)?.type,
    total: row.total,
    monthly: row.monthly,
    quote_date: row.quote_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
  // 列表欄位是索引來源，覆寫回 form，避免 payload 與欄位不一致。
  // 注意：total 是折扣後金額（衍生值），form.total 是「開發總價」輸入值，兩者不可互換。
  return {
    ...quote,
    no: row.no,
    client: row.client ?? quote.form.client,
    quote_date: row.quote_date ?? quote.form.date,
    form: {
      ...quote.form,
      no: row.no,
      client: row.client ?? quote.form.client,
      date: row.quote_date || quote.form.date,
      type: isProjectType(row.type) ? row.type : quote.form.type,
      monthly: quote.form.monthly,
    },
    status: typeof row.status === 'string' && row.status ? row.status : 'draft',
    version: Number(row.version) || 1,
    supersedes_id: row.supersedes_id ?? null,
    project_id: row.project_id ?? null,
    invoice_no: row.invoice_no ?? null,
    receipt_no: row.receipt_no ?? null,
    invoice_trigger: row.invoice_trigger || 'on_completed',
    declined_reason: row.declined_reason ?? null,
  };
}

export function webQuoteToRow(quote: WebQuote) {
  const form = quote.form;
  return {
    no: quote.no.trim(),
    client: form.client || '',
    type: form.type,
    total: webQuoteTotal(form, quote.items),
    monthly: Number(form.monthly) || 0,
    quote_date: form.date || quote.quote_date || todayISO(),
    payload: { form, items: quote.items },
    status: quote.status || 'draft',
    version: quote.version || 1,
    supersedes_id: quote.supersedes_id || null,
    project_id: quote.project_id || null,
    invoice_no: quote.invoice_no || null,
    receipt_no: quote.receipt_no || null,
    invoice_trigger: quote.invoice_trigger || 'on_completed',
    declined_reason: quote.declined_reason || null,
  };
}

/** PostgreSQL unique violation（Supabase 回傳 code 23505） */
export function isUniqueViolation(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  return (
    shape?.code === '23505' ||
    /duplicate key value|unique constraint/i.test(
      [shape?.message, shape?.details].filter(Boolean).join(' '),
    )
  );
}
