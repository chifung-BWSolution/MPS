import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  dbError,
  failJson,
  guardMethod,
  okJson,
  readBody,
  requireActor,
  serviceClient,
} from "../_shared/contentAuth.ts";
import { callGeminiJson, ContentLlmError } from "../_shared/contentLlm.ts";

/**
 * 工具中心 → 活動策劃 · AI 動作
 *
 * actions：
 *   event_generate_items { prompt, priceList[] }  → { overview, items[] }
 *   dev_generate_items   { prompt, priceList[] }  → { overview, items[] }（開發模組／功能／規格）
 *   event_import_file    { storage_path }         → 完整活動報價草稿
 *   web_import_file      { storage_path }         → 完整開發報價草稿
 *   web_split_total      { type, total, brief }   → { items[] }（總和必定等於 total）
 *   pitching_smart_fill  { brief, projectType, knownFields, projectTypes, priceHints }
 *                        → { pitching_fields, quotation_draft, validation_warnings }
 *
 * 權限：只要求已登入（所有員工可用），不套 content 的 write 角色限制。
 * 契約沿用 content-*：`{ ok, data }` / `{ ok: false, code, error }`。
 */

const ACTIONS = new Set([
  "event_generate_items",
  "dev_generate_items",
  "event_import_file",
  "web_import_file",
  "acceptance_import_file",
  "web_split_total",
  "pitching_smart_fill",
  "pitching_rewrite_text",
]);

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const IMPORT_BUCKET = "quote-imports";
const ALLOWED_IMPORT_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const WEB_PROJECT_TYPES: Record<string, string> = {
  framer:
    "Framer 企業官網（例：網站啟動設計 50%、CMS、第二語言、詢盤表單、SEO 基礎、培訓及支援、網站寄存及網域、保安私隱及上線）",
  shopify:
    "Shopify 電商網站（例：網站設計及用戶體驗、網站語言、內容管理系統、網站功能、數據分析、保安、培訓支援、寄存網域、私隱合規）",
  erp:
    "ERP 營運管理系統（例：基礎平台權限 Dashboard、CRM、工單派單、報價發票、庫存、人事考勤、帳目報表、資料匯入及培訓）",
  pos:
    "POS / 會員管理系統（例：會員系統、POS 收銀、商品庫存、佣金計算、考勤、Dashboard、部署培訓）",
  booking:
    "線上預約系統（例：前端 UI/UX 約 37%、後端數據庫約 32%、通知系統整合約 13%、QA 測試及部署約 18%）",
  custom:
    "客製化系統開發（例：需求分析、UI/UX、前端、後端 API、數據庫、第三方整合、QA、部署培訓）",
};

const IMPORT_FILE_PROMPT = `這是一份過往的活動報價單（PDF 或圖片）。請完整讀取並提取內容，用原文填寫以下欄位，沒有的留空。
- title：報價單/活動標題
- customer_name、phone、quote_date（YYYY-MM-DD）、event_date、event_time、event_venue、attendees
- overview：活動核心確認事項，保留原有條列與換行
- items：每個報價項目的 category（分類）、name（內容名稱）、description（詳情，保留換行與「• 」）、price（港幣數字，不含符號）
- discount_type（percent 或 amount）、discount_value：如有折扣
- note：備註
- installments（1 或 2）、payment_1、payment_2：付款比例（百分比數字）

請只輸出 JSON 物件，欄位如上；items 為陣列，每項包含 category、name、description、price。`;

const WEB_IMPORT_PROMPT = `這是一份過往的網站或系統開發報價單（PDF 或圖片）。請完整讀取並提取內容，用原文填寫；沒有的文字留空字串，沒有的數字填 0。
- type：只能是 framer、shopify、erp、pos、booking、custom。Framer 或一般企業官網用 framer；Shopify 或網店用 shopify；ERP 或營運管理用 erp；POS、收銀或會員系統用 pos；線上預約或活動報名用 booking；其餘或無法判斷用 custom。
- title：報價單標題
- client：客戶名稱
- contact：聯絡人與電話，格式「姓名 / 電話」
- pm：項目經理
- no：報價編號（原文）
- quote_date：YYYY-MM-DD
- brief：項目概述或客戶需求，保留換行
- total：一次性開發總價（港幣數字，不含月費）
- monthly：月費（港幣數字）
- free_months：免月費月數
- years：合約年期
- monthly_desc：月費包含內容
- delivery：技術交付與維護條款，每行一條
- plan_intro：服務方案說明
- dev_desc：一次性開發費說明
- pay_deposit、pay_final、pay_monthly：首期、尾期、定期月費的付款說明
- terms：條款及細則，每行一條
- discount_type：percent 或 amount
- discount_value：折扣（百分比或金額）
- items：開發項目，每項 title（項目名稱）、bullets（細項字串陣列，不要項目符號）、price（港幣數字）

請只輸出 JSON 物件。`;

const ACCEPTANCE_IMPORT_PROMPT = `這是一份客戶文件，可能是驗收單、交付確認單、訂單或合約（PDF 或圖片）。請完整讀取並提取以下欄位，用原文填寫；找不到的文字留空字串，找不到的日期或數字填 null。
- client_company：客戶公司名稱，只取公司名，不含聯絡人
- contact_person：客戶聯絡人
- contact：客戶聯絡方式，電話或電郵
- title：項目名稱
- delivery_date：完整交付日期，格式 YYYY-MM-DD；只找到年月日時請轉成此格式
- warranty_start_date：保用起算日，格式 YYYY-MM-DD
- warranty_months：系統保用月數，數字；文件沒有寫就填 null
- project_type：只能是 erp、pos、framer、shopify、booking、custom。ERP 用 erp，POS／收銀／會員用 pos，Framer 官網用 framer，Shopify 電商用 shopify，線上預約用 booking，其餘或無法判斷用 custom。
- source_quote_no：文件上的報價單編號或合約單號
- brief：項目概述或交付範圍摘要，保留換行
- items：交付項目，每項 title（項目名稱）、bullets（細項字串陣列，不要項目符號）、price（港幣數字，沒有填 0）

請只輸出 JSON 物件。`;

class QuoteHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "QuoteHttpError";
    this.status = status;
    this.code = code;
  }
}

function fail(status: number, code: string, message: string): never {
  throw new QuoteHttpError(status, code, message);
}

function asTrimmedString(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function asFiniteNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 模型偶爾把金額寫成 "HK$1,200"／"1,200"，先清掉非數字字元再轉 */
function asMoney(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const cleaned = value.replace(/[^0-9.-]/g, "");
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x2000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function normalizeMime(blobType: string, path: string): string {
  const declared = (blobType || "").split(";")[0].trim().toLowerCase();
  if (declared === "image/jpg") return "image/jpeg";
  if (declared && declared !== "application/octet-stream" && declared !== "binary/octet-stream") {
    return declared;
  }
  const extension = path.split(".").pop()?.toLowerCase() || "";
  if (extension === "pdf") return "application/pdf";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  return "";
}

interface NormalizedQuoteItem {
  category: string;
  name: string;
  description: string;
  price: number;
}

function normalizeItem(raw: unknown): NormalizedQuoteItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const name = asTrimmedString(item.name, 300);
  if (!name) return null;
  return {
    category: asTrimmedString(item.category, 120),
    name,
    description: asTrimmedString(item.description, 4_000),
    price: Math.max(0, Math.round(asMoney(item.price))),
  };
}

async function handleEventGenerateItems(body: Record<string, unknown>): Promise<unknown> {
  const prompt = asTrimmedString(body.prompt, 3_000);
  if (!prompt) fail(400, "invalid_prompt", "請輸入 3000 字以內的活動需求");

  const priceList = Array.isArray(body.priceList) ? body.priceList.slice(0, 150) : [];
  const refs = priceList
    .map((entry) => {
      const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      return `${asTrimmedString(row.category, 40)}｜${asTrimmedString(row.name, 60)}｜HK$${Math.max(0, Math.round(asMoney(row.price)))}`;
    })
    .join("\n");

  const result = await callGeminiJson<{ overview?: unknown; items?: unknown }>({
    prompt: `你是香港活動公司 BW SOLUTION 的資深項目經理，用繁體中文（香港用語）撰寫商業活動報價單。
根據以下活動需求，生成：
1. overview：【活動核心確認事項】內容，2-4 條，每條以「• 」開頭，格式如「• 活動屬性：...」，用換行分隔。
2. items：報價項目清單，每項包含 category（項目分類，如 場地佈置、餐飲到會、工作人員、音響設備）、name（內容名稱）、description（詳情，多行，每行以「• 」開頭，包含尺寸、數量、安裝運輸拆卸等專業細節）、price（港幣數字）。
如價目表有相近項目，優先參考其名稱與價格。

活動需求：
${prompt}

現有價目表（分類｜名稱｜價格）：
${refs || "（無）"}

請只輸出 JSON 物件：{"overview":"...","items":[{"category":"...","name":"...","description":"...","price":0}]}`,
    temperature: 0.7,
  });

  const rawItems = Array.isArray(result.data?.items) ? result.data.items : [];
  const items = rawItems
    .map(normalizeItem)
    .filter((item): item is NormalizedQuoteItem => item !== null)
    .slice(0, 30);

  return {
    overview: asTrimmedString(result.data?.overview, 4_000),
    items,
  };
}

async function handleDevGenerateItems(body: Record<string, unknown>): Promise<unknown> {
  const prompt = asTrimmedString(body.prompt, 3_000);
  if (!prompt) fail(400, "invalid_prompt", "請輸入 3000 字以內的開發需求");

  const priceList = Array.isArray(body.priceList) ? body.priceList.slice(0, 150) : [];
  const refs = priceList
    .map((entry) => {
      const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      return `${asTrimmedString(row.category, 40)}｜${asTrimmedString(row.name, 60)}｜HK$${Math.max(0, Math.round(asMoney(row.price)))}`;
    })
    .join("\n");

  const result = await callGeminiJson<{ overview?: unknown; items?: unknown }>({
    prompt: `你是香港 BW Solution 技術公司的資深系統分析師，用繁體中文（香港用語）撰寫網站／系統開發項目的提案清單。
根據以下開發需求，生成：
1. overview：【開發範圍摘要】2-4 條，每條以「• 」開頭，說明系統目標、使用者角色、整合範圍或交付限制。
2. items：開發提案項目，每項包含 category（開發分類，如 後台模組、前台功能、API 整合、資料庫、權限角色、測試部署，不可用場地佈置、餐飲到會、音響設備等活動字眼）、name（功能項目名稱）、description（規格說明，多行，每行以「• 」開頭，包含欄位、流程、權限、驗收條件等），price（港幣建議單價）。
只處理網站、應用程式、後台或系統開發，不要生成任何活動策劃、場地佈置、禮品或實體活動項目。
如價目表有相近項目，優先參考其名稱與價格。

開發需求：
${prompt}

現有價目表（分類｜名稱｜價格）：
${refs || "（無）"}

請只輸出 JSON 物件：{"overview":"...","items":[{"category":"...","name":"...","description":"...","price":0}]}`,
    temperature: 0.5,
  });

  const rawItems = Array.isArray(result.data?.items) ? result.data.items : [];
  const items = rawItems
    .map(normalizeItem)
    .filter((item): item is NormalizedQuoteItem => item !== null)
    .slice(0, 30);

  return {
    overview: asTrimmedString(result.data?.overview, 4_000),
    items,
  };
}

function asIsoDate(value: unknown): string {
  const text = asTrimmedString(value, 40);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function stripBullet(line: string): string {
  return line.replace(/^(?:[•\-*・]\s*)+/, "").trim();
}

function linesFrom(value: unknown, maxLength: number): string {
  const lines = Array.isArray(value)
    ? value.map((line) => stripBullet(asTrimmedString(line, 500)))
    : asTrimmedString(value, maxLength).split("\n").map((line) => stripBullet(line));
  return lines.filter(Boolean).join("\n").slice(0, maxLength);
}

async function loadImportFile(storagePath: string): Promise<{ mimeType: string; data: string }> {
  if (
    !storagePath ||
    storagePath.startsWith("/") ||
    storagePath.includes("..") ||
    storagePath.includes("\\")
  ) {
    fail(400, "invalid_file", "檔案路徑無效");
  }

  const admin = serviceClient();
  const { data: blob, error } = await admin.storage
    .from(IMPORT_BUCKET)
    .download(storagePath);
  if (error || !blob) {
    fail(400, "file_not_found", `無法讀取檔案：${error ? dbError(error) : "檔案不存在"}`);
  }
  if (blob.size <= 0) fail(400, "invalid_file", "檔案是空的");
  if (blob.size > MAX_IMPORT_BYTES) {
    fail(413, "file_too_large", "檔案超過 15MB 上限，請先壓縮或分頁後再匯入");
  }

  const mimeType = normalizeMime(blob.type, storagePath);
  if (!ALLOWED_IMPORT_MIME.has(mimeType)) {
    fail(415, "unsupported_file", "只支援 PDF、JPG、PNG、WEBP 格式");
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { mimeType, data: toBase64(bytes) };
}

interface NormalizedWebImportItem {
  title: string;
  bullets: string;
  price: number;
}

function normalizeWebImportItem(raw: unknown): NormalizedWebImportItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const title = asTrimmedString(item.title, 300) || asTrimmedString(item.name, 300);
  if (!title) return null;
  return {
    title,
    bullets: linesFrom(item.bullets, 4_000) || linesFrom(item.description, 4_000),
    price: Math.max(0, Math.round(asMoney(item.price))),
  };
}

async function handleEventImportFile(body: Record<string, unknown>): Promise<unknown> {
  const file = await loadImportFile(asTrimmedString(body.storage_path, 512));
  const result = await callGeminiJson<Record<string, unknown>>({
    prompt: IMPORT_FILE_PROMPT,
    files: [file],
    temperature: 0.2,
    timeoutMs: 120_000,
  });

  const rawItems = Array.isArray(result.data.items) ? result.data.items : [];
  const items = rawItems
    .map(normalizeItem)
    .filter((item): item is NormalizedQuoteItem => item !== null)
    .slice(0, 60);

  const installments = asFiniteNumber(result.data.installments) === 1 ? 1 : 2;
  return {
    title: asTrimmedString(result.data.title, 300),
    customer_name: asTrimmedString(result.data.customer_name, 200),
    phone: asTrimmedString(result.data.phone, 80),
    quote_date: asTrimmedString(result.data.quote_date, 40),
    event_date: asTrimmedString(result.data.event_date, 80),
    event_time: asTrimmedString(result.data.event_time, 80),
    event_venue: asTrimmedString(result.data.event_venue, 300),
    attendees: asTrimmedString(result.data.attendees, 80),
    overview: asTrimmedString(result.data.overview, 8_000),
    note: asTrimmedString(result.data.note, 4_000),
    discount_type: result.data.discount_type === "amount" ? "amount" : "percent",
    discount_value: Math.max(0, asMoney(result.data.discount_value)),
    installments,
    payment_1: installments === 1
      ? 100
      : Math.max(0, asFiniteNumber(result.data.payment_1) || 70),
    payment_2: installments === 1
      ? 0
      : Math.max(0, asFiniteNumber(result.data.payment_2) || 30),
    items,
  };
}

async function handleWebImportFile(body: Record<string, unknown>): Promise<unknown> {
  const file = await loadImportFile(asTrimmedString(body.storage_path, 512));
  const result = await callGeminiJson<Record<string, unknown>>({
    prompt: WEB_IMPORT_PROMPT,
    files: [file],
    temperature: 0.2,
    timeoutMs: 120_000,
  });
  const data = result.data || {};
  const typeRaw = asTrimmedString(data.type, 40).toLowerCase();
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems
    .map(normalizeWebImportItem)
    .filter((item): item is NormalizedWebImportItem => item !== null)
    .slice(0, 60);

  return {
    type: typeRaw in WEB_PROJECT_TYPES ? typeRaw : "custom",
    title: asTrimmedString(data.title, 300),
    client: asTrimmedString(data.client, 200),
    contact: asTrimmedString(data.contact, 200),
    pm: asTrimmedString(data.pm, 120),
    no: asTrimmedString(data.no, 80),
    quote_date: asIsoDate(data.quote_date),
    brief: asTrimmedString(data.brief, 8_000),
    total: Math.max(0, Math.round(asMoney(data.total))),
    monthly: Math.max(0, Math.round(asMoney(data.monthly))),
    free_months: Math.max(0, Math.round(asFiniteNumber(data.free_months))),
    years: Math.max(0, Math.round(asFiniteNumber(data.years))),
    monthly_desc: linesFrom(data.monthly_desc, 4_000),
    delivery: linesFrom(data.delivery, 8_000),
    plan_intro: asTrimmedString(data.plan_intro, 4_000),
    dev_desc: asTrimmedString(data.dev_desc, 4_000),
    pay_deposit: asTrimmedString(data.pay_deposit, 2_000),
    pay_final: asTrimmedString(data.pay_final, 2_000),
    pay_monthly: asTrimmedString(data.pay_monthly, 2_000),
    terms: linesFrom(data.terms, 8_000),
    discount_type: data.discount_type === "amount" ? "amount" : "percent",
    discount_value: Math.max(0, asMoney(data.discount_value)),
    items,
  };
}

async function handleAcceptanceImportFile(body: Record<string, unknown>): Promise<unknown> {
  const file = await loadImportFile(asTrimmedString(body.storage_path, 512));
  const result = await callGeminiJson<Record<string, unknown>>({
    prompt: ACCEPTANCE_IMPORT_PROMPT,
    files: [file],
    temperature: 0.2,
    timeoutMs: 120_000,
  });
  const data = result.data || {};
  const typeRaw = asTrimmedString(data.project_type, 40).toLowerCase();
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items = rawItems
    .map(normalizeWebImportItem)
    .filter((item): item is NormalizedWebImportItem => item !== null)
    .slice(0, 60);
  const monthsRaw = data.warranty_months;
  const monthsText = typeof monthsRaw === "number"
    ? String(monthsRaw)
    : typeof monthsRaw === "string"
      ? monthsRaw.trim()
      : "";
  const monthsDigits = monthsText.replace(/[^0-9.-]/g, "");
  const monthsNumber = !monthsDigits || !Number.isFinite(Number(monthsDigits))
    ? null
    : Math.max(0, Math.round(Number(monthsDigits)));

  return {
    client_company: asTrimmedString(data.client_company, 200),
    contact_person: asTrimmedString(data.contact_person, 120),
    contact: asTrimmedString(data.contact, 200),
    title: asTrimmedString(data.title, 300),
    delivery_date: asIsoDate(data.delivery_date),
    warranty_start_date: asIsoDate(data.warranty_start_date),
    warranty_months: monthsNumber,
    project_type: typeRaw in WEB_PROJECT_TYPES ? typeRaw : "custom",
    source_quote_no: asTrimmedString(data.source_quote_no, 80),
    brief: asTrimmedString(data.brief, 8_000),
    items,
  };
}

async function handleWebSplitTotal(body: Record<string, unknown>): Promise<unknown> {
  const type = asTrimmedString(body.type, 40);
  const typeHint = WEB_PROJECT_TYPES[type];
  if (!typeHint) fail(400, "invalid_type", "未知的專案類型");

  const total = asFiniteNumber(body.total);
  if (!Number.isFinite(total) || total < 1_000 || total > 5_000_000) {
    fail(400, "invalid_total", "總價必須介乎 HK$1,000 至 HK$5,000,000");
  }

  const brief = asTrimmedString(body.brief, 2_000);
  const result = await callGeminiJson<{ items?: unknown }>({
    prompt: `你是香港 BW Solution 技術公司的報價專家。請將一次性開發總價 HK$${total} 拆分成 5–9 個合理細項。
專案類型：${typeHint}
客戶需求：${brief || "（未提供，按該類型常見範圍）"}
規則：
- 使用繁體中文，項目名稱專業，每項 3–6 個細項描述（bullets，每行一點，不加符號）。
- 主要設計/開發項目佔最大比重，輔助項目（培訓、寄存、保安、SEO）價格偏低合理，參考香港市場行情，不可昂貴突兀。
- 每項價格為 500 的倍數，總和必須剛好等於 ${total}。

請只輸出 JSON 物件：{"items":[{"title":"...","bullets":["..."],"price":0}]}`,
    temperature: 0.7,
  });

  const rawItems = Array.isArray(result.data?.items) ? result.data.items : [];
  const items = rawItems
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const title = asTrimmedString(row.title, 300);
      if (!title) return null;
      const bullets = Array.isArray(row.bullets)
        ? row.bullets.map((line) => asTrimmedString(line, 500)).filter(Boolean)
        : asTrimmedString(row.bullets, 2_000)
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
      return {
        title,
        bullets: bullets.join("\n"),
        price: Math.max(0, Math.round(asMoney(row.price) / 500) * 500),
      };
    })
    .filter((item): item is { title: string; bullets: string; price: number } => item !== null);

  if (!items.length) fail(502, "llm_error", "AI 未能拆分項目，請再試一次");

  // 最大項補差額，令總和剛好等於 total（與原版一致）。
  const diff = total - items.reduce((sum, item) => sum + item.price, 0);
  let largest = items[0];
  for (const item of items) {
    if (item.price > largest.price) largest = item;
  }
  largest.price += diff;
  if (largest.price <= 0) {
    fail(502, "llm_error", "AI 拆分結果不合理（最大項補差額後非正數），請再試一次");
  }

  return { items };
}

const PITCHING_FIELD_KEYS = [
  "client_name_zh",
  "client_name_en",
  "contact_name",
  "phone",
  "email",
  "display_name",
  "project_type",
  "inquiry_date",
  "signed_date",
  "handover_date",
  "contract_start_date",
  "contract_end_date",
  "event_time",
  "event_venue",
  "estimated_pax",
  "description",
] as const;

const DATE_FIELD_KEYS = new Set([
  "inquiry_date",
  "signed_date",
  "handover_date",
  "contract_start_date",
  "contract_end_date",
]);

type AiConfidence = "high" | "medium" | "low";

type PitchingAiField = { value: string; confidence: AiConfidence };

type PitchingAiLineItem = {
  name: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  est_unit_cost: number;
  status: "ai_suggested" | "needs_confirmation";
};

function normalizeConfidence(raw: unknown): AiConfidence {
  return raw === "high" || raw === "medium" || raw === "low" ? raw : "low";
}

function normalizePitchingFields(raw: unknown): Record<string, PitchingAiField> {
  const out: Record<string, PitchingAiField> = {};
  if (!raw || typeof raw !== "object") return out;
  const row = raw as Record<string, unknown>;
  for (const key of PITCHING_FIELD_KEYS) {
    const entry = row[key];
    if (entry == null) continue;
    const obj =
      typeof entry === "object" && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : { value: entry };
    const rawValue = asTrimmedString(obj.value, 4_000);
    if (!rawValue) continue;
    if (DATE_FIELD_KEYS.has(key)) {
      const iso = asIsoDate(rawValue);
      if (!iso) continue;
      out[key] = { value: iso, confidence: normalizeConfidence(obj.confidence) };
      continue;
    }
    out[key] = { value: rawValue, confidence: normalizeConfidence(obj.confidence) };
  }
  return out;
}

function normalizePitchingLineItem(raw: unknown): PitchingAiLineItem | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = asTrimmedString(row.item_name ?? row.name, 300);
  if (!name) return null;
  const quantity = Math.max(0, Math.round(asMoney(row.qty ?? row.quantity)));
  const unitPrice = Math.max(0, Math.round(asMoney(row.unit_price)));
  const estCost = Math.max(0, Math.round(asMoney(row.est_unit_cost)));
  return {
    name,
    description: asTrimmedString(row.description, 2_000),
    quantity: quantity || 1,
    unit: asTrimmedString(row.unit, 20),
    unit_price: unitPrice,
    est_unit_cost: estCost,
    status: row.status === "needs_confirmation" ? "needs_confirmation" : "ai_suggested",
  };
}

function summarizeDraft(items: PitchingAiLineItem[]) {
  const income = items.reduce((sum, item) => sum + item.quantity * item.unit_price, 0);
  const expense = items.reduce((sum, item) => sum + item.quantity * item.est_unit_cost, 0);
  const gp = income - expense;
  return {
    est_income: Math.round(income),
    est_expense: Math.round(expense),
    est_gp: Math.round(gp),
    est_gp_ratio: income > 0 ? Math.round((gp / income) * 1000) / 1000 : 0,
  };
}

function normalizeValidationWarnings(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const row = entry as Record<string, unknown>;
      const message = asTrimmedString(row.message, 300);
      if (!message) return null;
      const level = row.level === "warning" || row.level === "error" ? row.level : "info";
      return {
        field: asTrimmedString(row.field, 60),
        level,
        message,
      };
    })
    .filter((entry): entry is { field: string; level: string; message: string } => entry !== null)
    .slice(0, 10);
}

async function handlePitchingSmartFill(body: Record<string, unknown>): Promise<unknown> {
  const brief = asTrimmedString(body.brief, 8_000);
  if (!brief) fail(400, "invalid_brief", "請貼上客戶對話或需求內容（8000 字以內）");

  const projectType = asTrimmedString(body.projectType, 120);
  const projectTypes = Array.isArray(body.projectTypes) ? body.projectTypes.slice(0, 40) : [];
  const typeRefs = projectTypes
    .map((entry) => {
      const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      const label = asTrimmedString(row.display ?? row.label, 80);
      const code = asTrimmedString(row.code ?? row.id, 80);
      return label && code ? `${code}｜${label}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const hints = Array.isArray(body.priceHints) ? body.priceHints.slice(0, 60) : [];
  const hintLines = hints
    .map((entry) => {
      const row = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
      const name = asTrimmedString(row.name, 120);
      if (!name) return "";
      const min = Math.round(asMoney(row.min));
      const median = Math.round(asMoney(row.median));
      const max = Math.round(asMoney(row.max));
      const sample = Math.round(asMoney(row.sample));
      return `${asTrimmedString(row.category, 40) || "—"}｜${name}｜HK$${min} / ${median} / ${max}（樣本 ${sample}）`;
    })
    .filter(Boolean)
    .join("\n");

  const knownRaw =
    body.knownFields && typeof body.knownFields === "object"
      ? (body.knownFields as Record<string, unknown>)
      : {};
  const knownLines = Object.entries(knownRaw)
    .map(([key, value]) => {
      const text = asTrimmedString(value, 300);
      return text ? `- ${key}：${text}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const result = await callGeminiJson<{
    pitching_fields?: unknown;
    quotation_draft?: unknown;
    validation_warnings?: unknown;
  }>({
    prompt: `你是香港營銷公司 BW SOLUTION 的資深項目經理。請從以下客戶對話／Email／Brief 擷取 Pitching（提案）欄位，並拆解報價項目。

輸出 JSON 物件，只包含以下三個鍵：

1. pitching_fields：每個欄位是 {"value": 字串, "confidence": "high" | "medium" | "low"}。只能使用下列鍵，沒有提到的就不要輸出：
   - client_name_zh（客戶公司中文名）、client_name_en（英文名）
   - contact_name（聯絡人）、phone、email
   - display_name（提案顯示名稱，例如「BWG 2026 週年晚宴貴賓禮品提案」）
   - project_type（必須是以下類型清單中的 code）
   - inquiry_date、signed_date、handover_date、contract_start_date、contract_end_date（一律 YYYY-MM-DD）
   - event_time（例如「18:00 - 22:30」）、event_venue、estimated_pax（純數字字串）
   - description（潤飾後的提案描述，繁體中文，保留關鍵數量、規格、交付要求）

2. quotation_draft：{"currency":"HKD","line_items":[...]}。每項：
   - item_name（項目名稱）、description（規格細節）
   - qty（數量，數字）、unit（單位，如 個、套、次、lot）
   - unit_price（建議單價，港幣整數）、est_unit_cost（預估內部成本，港幣整數）
   - status：資料充分用 "ai_suggested"；數量或成本靠推測用 "needs_confirmation"
   若 Brief 有提到數量，優先用 Brief 的數字；沒有提到才用常見預設值並標 needs_confirmation。
   若有歷史價格區間，單價要落在區間內；偏離要在 validation_warnings 說明。

3. validation_warnings：陣列，每項 {"field": 欄位名, "level": "info" | "warning" | "error", "message": 繁體中文說明}。例如交期過短、數量缺漏、單價偏離歷史區間。沒有就輸出空陣列。

嚴格規則：
- 只輸出 JSON，不要 markdown 或說明文字。
- 不確定的欄位寧可不輸出，不要編造電話、電郵、日期。
- 金額一律港幣整數，不含符號。

項目類型清單（code｜名稱）：
${typeRefs || "（未提供）"}

目前 Pitching 已填欄位（可作為補全依據，不要矛盾）：
${knownLines || "（無）"}

歷史同類型報價區間（分類｜項目｜最低 / 中位 / 最高（樣本數））：
${hintLines || "（無歷史資料，請依一般行情估算）"}

客戶對話／需求：
${brief}`,
    temperature: 0.3,
  });

  const pitchingFields = normalizePitchingFields(result.data?.pitching_fields);
  const draft = (result.data?.quotation_draft ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(draft.line_items) ? draft.line_items : [];
  const lineItems = rawItems
    .map(normalizePitchingLineItem)
    .filter((item): item is PitchingAiLineItem => item !== null)
    .slice(0, 30);

  return {
    pitching_fields: pitchingFields,
    quotation_draft: {
      currency: "HKD",
      line_items: lineItems,
      estimated_summary: summarizeDraft(lineItems),
    },
    validation_warnings: normalizeValidationWarnings(result.data?.validation_warnings),
  };
}

async function handlePitchingRewriteText(body: Record<string, unknown>): Promise<unknown> {
  const text = asTrimmedString(body.text, 8_000);
  if (!text) fail(400, "invalid_text", "請先輸入提案描述");

  const mode =
    body.mode === "condense" ? "condense" : body.mode === "items" ? "items" : "expand";
  const instruction =
    mode === "condense"
      ? `把以下提案描述精簡成 3-5 條重點，每條一行、以「• 」開頭，刪掉重複與客套，保留數量、日期、規格、交付要求等可執行細節。`
      : mode === "items"
        ? `根據以下提案描述，列出報價細項草稿。每行一項，格式「• 項目名稱｜數量 單位｜HK$ 單價」，只列描述中能推斷的項目，不確定數量或單價就不要填數字，改寫「待確認」。不要加總價。`
        : `把以下提案描述擴寫成完整、專業的繁體中文（香港用語）提案描述。保留原有事實與數字，補上客戶需求、交付範圍、時間地點、注意事項，不要編造客戶未提及的規格或價格。`;

  const result = await callGeminiJson<{ text?: unknown }>({
    prompt: `你是香港營銷公司 BW SOLUTION 的資深項目經理。${instruction}

只輸出 JSON 物件：{"text":"改寫後的內容"}
不要 markdown、不要標題、不要解釋。

原文：
${text}`,
    temperature: 0.4,
  });

  const rewritten = asTrimmedString(result.data?.text, 8_000);
  if (!rewritten) fail(502, "llm_error", "AI 未能改寫，請再試一次");
  return { text: rewritten };
}

Deno.serve(async (req: Request) => {
  const methodGuard = guardMethod(req);
  if (methodGuard) return methodGuard;

  try {
    const actorResult = await requireActor(req);
    if (actorResult.response) return actorResult.response;
    if (!actorResult.actor) return failJson(401, "invalid_session", "Invalid session");

    const body = await readBody<Record<string, unknown>>(req);
    const action = asTrimmedString(body.action, 80);
    if (!ACTIONS.has(action)) {
      return failJson(400, "unknown_action", `未知的動作：${action || "（空白）"}`);
    }

    switch (action) {
      case "event_generate_items":
        return okJson(await handleEventGenerateItems(body));
      case "dev_generate_items":
        return okJson(await handleDevGenerateItems(body));
      case "event_import_file":
        return okJson(await handleEventImportFile(body));
      case "web_import_file":
        return okJson(await handleWebImportFile(body));
      case "acceptance_import_file":
        return okJson(await handleAcceptanceImportFile(body));
      case "web_split_total":
        return okJson(await handleWebSplitTotal(body));
      case "pitching_smart_fill":
        return okJson(await handlePitchingSmartFill(body));
      case "pitching_rewrite_text":
        return okJson(await handlePitchingRewriteText(body));
      default:
        return failJson(400, "unknown_action", `未知的動作：${action}`);
    }
  } catch (error) {
    if (error instanceof QuoteHttpError) {
      return failJson(error.status, error.code, error.message);
    }
    if (error instanceof ContentLlmError) {
      const status = error.code === "llm_not_configured" ? 500 : 502;
      return failJson(status, error.code, error.message);
    }
    console.error("[quote-studio] unhandled error:", error);
    return failJson(500, "internal_error", "處理請求時發生未預期的錯誤");
  }
});
