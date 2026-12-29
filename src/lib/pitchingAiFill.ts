/**
 * Pitching Smart Fill 的輸出型別與守衛。
 *
 * 來源是 Edge Function `quote-studio / pitching_smart_fill`，但 UI 不信任 LLM：
 * 所有欄位經白名單與型別檢查，缺的或壞的直接丟棄。
 */

export type AiConfidence = 'high' | 'medium' | 'low';

export type PitchingAiField = { value: string; confidence: AiConfidence };

export type PitchingAiLineItemStatus = 'ai_suggested' | 'needs_confirmation';

export type PitchingAiLineItem = {
  name: string;
  description: string;
  quantity: number;
  unit: string;
  unit_price: number;
  est_unit_cost: number;
  status: PitchingAiLineItemStatus;
};

export type PitchingAiWarningLevel = 'info' | 'warning' | 'error';

export type PitchingAiWarning = {
  field: string;
  level: PitchingAiWarningLevel;
  message: string;
};

export type PitchingAiSummary = {
  est_income: number;
  est_expense: number;
  est_gp: number;
  est_gp_ratio: number;
};

export type PitchingAiFillResult = {
  pitching_fields: Record<string, PitchingAiField>;
  quotation_draft: {
    currency: string;
    line_items: PitchingAiLineItem[];
    estimated_summary: PitchingAiSummary;
  };
  validation_warnings: PitchingAiWarning[];
};

/** 允許 AI 回填的 Pitching 欄位；其他 key 一律忽略。 */
export const PITCHING_AI_FIELD_KEYS = [
  'client_name_zh',
  'client_name_en',
  'contact_name',
  'phone',
  'email',
  'display_name',
  'project_type',
  'inquiry_date',
  'signed_date',
  'handover_date',
  'contract_start_date',
  'contract_end_date',
  'event_time',
  'event_venue',
  'estimated_pax',
  'description',
] as const;

export type PitchingAiFieldKey = (typeof PITCHING_AI_FIELD_KEYS)[number];

const FIELD_LABELS: Record<PitchingAiFieldKey, string> = {
  client_name_zh: '客戶公司（中文）',
  client_name_en: '客戶公司（英文）',
  contact_name: '聯絡人',
  phone: '電話',
  email: '電郵',
  display_name: '提案顯示名稱',
  project_type: '項目類型',
  inquiry_date: '查詢日期',
  signed_date: '簽約日期',
  handover_date: '交付／活動日期',
  contract_start_date: '合約開始日期',
  contract_end_date: '合約結束日期',
  event_time: '活動時間',
  event_venue: '活動地點',
  estimated_pax: '預計人數',
  description: '提案描述',
};

export function pitchingAiFieldLabel(key: string, handoverLabel = '交付／活動日期'): string {
  if (key === 'handover_date') return handoverLabel;
  return FIELD_LABELS[key as PitchingAiFieldKey] ?? key;
}

const FIELD_KEY_SET = new Set<string>(PITCHING_AI_FIELD_KEYS);
const DATE_KEYS = new Set([
  'inquiry_date',
  'signed_date',
  'handover_date',
  'contract_start_date',
  'contract_end_date',
]);

export function emptyPitchingAiFill(): PitchingAiFillResult {
  return {
    pitching_fields: {},
    quotation_draft: {
      currency: 'HKD',
      line_items: [],
      estimated_summary: { est_income: 0, est_expense: 0, est_gp: 0, est_gp_ratio: 0 },
    },
    validation_warnings: [],
  };
}

function asString(value: unknown, max = 4000): string {
  if (typeof value === 'string') return value.trim().slice(0, max);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asMoney(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function normalizeConfidence(value: unknown): AiConfidence {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'low';
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function normalizePitchingAiField(
  key: string,
  raw: unknown,
): PitchingAiField | null {
  if (!FIELD_KEY_SET.has(key)) return null;
  const entry =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : { value: raw };
  const value = asString(entry.value, 4000);
  if (!value) return null;
  if (DATE_KEYS.has(key) && !isIsoDate(value)) return null;
  return { value, confidence: normalizeConfidence(entry.confidence) };
}

export function normalizePitchingAiFields(raw: unknown): Record<string, PitchingAiField> {
  const out: Record<string, PitchingAiField> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const field = normalizePitchingAiField(key, value);
    if (field) out[key] = field;
  }
  return out;
}

export function normalizePitchingAiLineItem(raw: unknown): PitchingAiLineItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const name = asString(row.name, 300);
  if (!name) return null;
  const quantity = asMoney(row.quantity) || 1;
  return {
    name,
    description: asString(row.description, 2000),
    quantity,
    unit: asString(row.unit, 20),
    unit_price: asMoney(row.unit_price),
    est_unit_cost: asMoney(row.est_unit_cost),
    status: row.status === 'needs_confirmation' ? 'needs_confirmation' : 'ai_suggested',
  };
}

/** 小計一律由前端算，不採用 LLM 給的 estimated_summary。 */
export function summarizeAiLineItems(items: ReadonlyArray<PitchingAiLineItem>): PitchingAiSummary {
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

export function normalizePitchingAiWarnings(raw: unknown): PitchingAiWarning[] {
  if (!Array.isArray(raw)) return [];
  const warnings: PitchingAiWarning[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const message = asString(row.message, 300);
    if (!message) continue;
    const level =
      row.level === 'warning' || row.level === 'error' ? row.level : ('info' as const);
    warnings.push({ field: asString(row.field, 60), level, message });
  }
  return warnings.slice(0, 10);
}

/** 把 Edge Function 回傳的原始 JSON 收斂成 UI 可用的結構。 */
export function normalizePitchingAiFill(raw: unknown): PitchingAiFillResult {
  if (!raw || typeof raw !== 'object') return emptyPitchingAiFill();
  const row = raw as Record<string, unknown>;
  const draft = (row.quotation_draft ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(draft.line_items) ? draft.line_items : [];
  const lineItems = rawItems
    .map(normalizePitchingAiLineItem)
    .filter((item): item is PitchingAiLineItem => item !== null)
    .slice(0, 30);

  return {
    pitching_fields: normalizePitchingAiFields(row.pitching_fields),
    quotation_draft: {
      currency: asString(draft.currency, 10) || 'HKD',
      line_items: lineItems,
      estimated_summary: summarizeAiLineItems(lineItems),
    },
    validation_warnings: normalizePitchingAiWarnings(row.validation_warnings),
  };
}
