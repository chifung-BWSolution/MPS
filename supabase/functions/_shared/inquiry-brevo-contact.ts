export const BREVO_BW_LIST_IDS = {
  BWL: 4,
  BWA: 5,
  BWT: 6,
  BWF: 7,
} as const;

export type BrevoBwListCode = keyof typeof BREVO_BW_LIST_IDS;

export type BrevoInquiryAnswer = {
  label: string;
  value: string | string[];
  fieldType?: string;
};

const FURNITURE = /傢俬|傢私|furniture/i;
const DESIGN_OR_ENGINEERING = /設計|工程|\bdesign\b/i;
const GIFT = /禮品|\bgifts?\b/i;
const EVENT = /活動|\bevent\b/i;
const WEB_OR_SYSTEM = /網頁|web\s*design|中小企系統|科技系統|系統開發/i;

function textOf(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean).join(" ");
  return String(value || "").trim();
}

function has(pattern: RegExp, ...parts: string[]): boolean {
  return pattern.test(parts.join("\n"));
}

/** BW 表格用網站同表格名入 list，唔跟資料庫標錯嘅品牌代碼。 */
export function brevoListForBwInquiry(formName: string, websiteName: string): {
  code: BrevoBwListCode;
  listId: number;
} {
  const form = formName || "";
  const website = websiteName || "";
  let code: BrevoBwListCode = "BWA";
  if (has(FURNITURE, form) || (has(FURNITURE, website) && !has(DESIGN_OR_ENGINEERING, form))) {
    code = "BWF";
  } else if (has(GIFT, form, website)) {
    code = "BWL";
  } else if (has(EVENT, form, website)) {
    code = "BWL";
  } else if (has(WEB_OR_SYSTEM, form, website)) {
    code = "BWT";
  }
  return { code, listId: BREVO_BW_LIST_IDS[code] };
}

export function brevoPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("852")) return digits;
  if (digits.length === 8) return `852${digits}`;
  if (digits.startsWith("00") && digits.length > 2) return digits.slice(2);
  return digits;
}

function validEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

function labelOf(label: string): string {
  return label.replace(/\*+/g, "").replace(/\s+/g, " ").trim();
}

export function brevoContactFromAnswers(answers: BrevoInquiryAnswer[]): {
  email: string;
  firstName: string;
  sms: string;
} {
  let email = "";
  let firstName = "";
  let sms = "";
  for (const answer of answers) {
    const label = labelOf(answer.label);
    const value = textOf(answer.value);
    if (!value) continue;
    if (!email && (answer.fieldType === "email" || /電郵|e-?mail/i.test(label)) && validEmail(value)) {
      email = value;
    }
    if (!firstName && /姓名|^name$/i.test(label)) firstName = value.slice(0, 200);
    if (!sms && (answer.fieldType === "phone" || /電話|whatsapp|手提/i.test(label))) {
      sms = brevoPhone(value);
    }
  }
  return { email, firstName, sms };
}
