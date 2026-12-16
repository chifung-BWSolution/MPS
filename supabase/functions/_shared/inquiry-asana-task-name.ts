import { formatBwInquiryTitle } from "./bw-asana-mail.ts";
import { formatFccPhone } from "./fcc-asana-mail.ts";

export type InquiryNameAnswer = { label: string; value: string | string[] };

export type FccTitlePrefixes = {
  lunch: string;
  catering: string;
  fcp: string;
  consulting: string;
};

const DEFAULT_FCC: FccTitlePrefixes = {
  lunch: "FC Lunch Box",
  catering: "FC Catering",
  fcp: "FCP",
  consulting: "FC Consulting Marketing",
};

function textOf(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean).join("、");
  return String(value || "").trim();
}

function plain(value: string): string {
  return String(value || "").replace(/[:：]/g, " ").replace(/\s+/g, " ").trim();
}

function normLabel(label: string): string {
  return label.replace(/\*+/g, "").replace(/[（(][^）)]*[）)]/g, "").replace(/\s+/g, " ").trim();
}

function meaningful(value: string): string {
  const text = plain(value);
  if (!text) return "";
  if (/^[—–\-－/\\.。,，、\s]+$/.test(text)) return "";
  if (/^(沒有|無|n\/a|na|nil|none)$/i.test(text)) return "";
  return text;
}

function field(answers: InquiryNameAnswer[], labels: string[]): string {
  const wanted = new Set(labels);
  for (const answer of answers) {
    const label = normLabel(answer.label);
    if (!wanted.has(label) && !wanted.has(answer.label.trim())) continue;
    const value = meaningful(textOf(answer.value));
    if (value) return value;
  }
  return "";
}

function personName(name: string, title: string): string {
  const who = meaningful(name);
  const honor = meaningful(title);
  if (!who) return honor;
  if (!honor || who.endsWith(honor)) return who;
  if (/[\u4e00-\u9fff]$/.test(who) && /^[\u4e00-\u9fff]+$/.test(honor)) return `${who}${honor}`;
  return `${who} ${honor}`;
}

function shortBrand(websiteName: string): string {
  const source = plain(websiteName);
  const latin = source.match(/[A-Za-z][A-Za-z0-9]*/);
  return latin?.[0] || "";
}

function areaText(raw: string): string {
  const text = meaningful(raw);
  if (!text) return "";
  const number = text.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  if (!number) return text;
  return `${number[0]}尺`;
}

function uniqueParts(parts: string[]): string[] {
  const out: string[] = [];
  for (const part of parts.map(meaningful).filter(Boolean)) {
    if (out.includes(part)) continue;
    out.push(part);
  }
  return out;
}

function blob(answers: InquiryNameAnswer[]): string {
  return answers.map((answer) => textOf(answer.value)).filter(Boolean).join("\n");
}

function prefixesOf(input: Partial<FccTitlePrefixes> | undefined): FccTitlePrefixes {
  return {
    lunch: plain(input?.lunch || "") || DEFAULT_FCC.lunch,
    catering: plain(input?.catering || "") || DEFAULT_FCC.catering,
    fcp: plain(input?.fcp || "") || DEFAULT_FCC.fcp,
    consulting: plain(input?.consulting || "") || DEFAULT_FCC.consulting,
  };
}

function fcPrefix(formName: string, answers: InquiryNameAnswer[], prefixes: FccTitlePrefixes): string | null {
  const labels = answers.map((answer) => answer.label).join("\n");
  if (/設計及工程分類|商業工程分類|工程地點分類/.test(labels)) return null;
  if (/KOL|Blogger/i.test(formName)) return "KOL";
  if (/開店|工作坊|顧問/.test(formName)) return prefixes.consulting;
  if (/Event\s*\+|FCP/i.test(formName)) return prefixes.fcp;
  const source = `${formName}\n${blob(answers)}`;
  if (/正餐\s*到會|小食\s*到會/.test(source)) return prefixes.catering;
  if (/經濟飯盒|高級飯盒|下午茶餐盒/.test(source)) return prefixes.lunch;
  if (/活動策劃/.test(source)) return prefixes.fcp;
  if (/到會|飯盒|Lunch|Catering/i.test(formName)) return prefixes.catering;
  return null;
}

function joinTitle(prefix: string, parts: string[]): string {
  const tail = parts.map(plain).filter(Boolean);
  return tail.length ? `${prefix} - ${tail.join(" ")}` : prefix;
}

export function formatInquiryAsanaTaskName(input: {
  department: string;
  formName: string;
  websiteName?: string;
  answers: InquiryNameAnswer[];
  fcc?: Partial<FccTitlePrefixes>;
}): string {
  const department = String(input.department || "").trim().toUpperCase();
  const answers = input.answers || [];
  const formName = String(input.formName || "").trim();
  const name = personName(
    field(answers, ["姓名", "客人姓名", "名稱"]),
    field(answers, ["稱謂"]),
  );
  const phone = formatFccPhone(field(answers, ["聯絡電話", "手提電話", "電話", "手機", "Phone"]));
  const landline = formatFccPhone(field(answers, ["固網電話"]));
  const company = field(answers, ["公司名稱", "公司/機構名稱", "公司", "Company"]);
  const address = field(answers, ["送貨地址", "工程地點", "工程地址", "工程項目地區", "地址", "工程地區", "地區"]);
  const activity = field(answers, ["活動性質", "投資地區"]);
  const prefixes = prefixesOf(input.fcc);

  if (department === "WP") {
    const prefix = /企業品酒會|Event Services|B2B/i.test(formName)
      ? "B2B event"
      : /伙伴|Partner/i.test(formName)
      ? "Wine Partner"
      : "Wine Passions";
    return joinTitle(prefix, [name, phone, company]);
  }

  if (department === "FC") {
    const prefix = fcPrefix(formName, answers, prefixes);
    if (prefix) {
      const tail = company || (prefix === prefixes.fcp || prefix === prefixes.consulting ? activity : "");
      return joinTitle(prefix, [name, phone, tail]);
    }
  }

  if (/藝術義工/.test(formName)) {
    return joinTitle("Artist helper", [field(answers, ["姓名", "客人姓名", "名稱"]), phone]);
  }

  const place = field(answers, ["工程地區", "工程地址", "地區"]);
  const category = field(answers, ["商業工程分類", "設計及工程分類", "工程地點分類", "服務分類", "活動性質"]);
  const size = areaText(field(answers, ["工程地盤大小(平方尺)", "工程地盤大小", "工程大小(平方尺)", "工程大小"]));
  const brand = shortBrand(input.websiteName || "");
  if (place || category || size) {
    return uniqueParts([place, brand, name, phone, landline, category, size, company, address]).join(" ");
  }
  const topic = category || brand;
  return formatBwInquiryTitle({
    subject: topic,
    name,
    phone,
    landline,
    organization: company,
    address,
  });
}
