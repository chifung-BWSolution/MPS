import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildInquiryAutoresponderEmail,
  buildInquirySubmissionEmail,
  type InquiryEmailAnswer,
} from "../../../src/lib/inquiryFormEmail.ts";
import { formatInquiryAsanaTaskName } from "../_shared/inquiry-asana-task-name.ts";
import { brevoContactFromAnswers, brevoListForBwInquiry } from "../_shared/inquiry-brevo-contact.ts";
import { defaultFromEmail, sendResendEmail } from "../_shared/resend.ts";
import { resolveLiveNotificationTargets } from "../_shared/system-notification-settings.ts";
import { inquiryPublicUrl } from "../../../src/lib/siteUrl.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  Deno.env.get("SUPABASE_SERVICE_KEY") ||
  "";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type FieldRow = {
  id: string;
  label: string;
  field_type: string;
  required: boolean;
  placeholder: string;
  options: string[];
  file_max_count: number;
  file_max_size_mb: number;
  file_accept: string[];
};

type StoredFile = { name: string; path: string; size: number; type: string };
type SubmissionAnswer = {
  fieldId: string;
  label: string;
  value: string | string[];
  files?: StoredFile[];
};

type FormRow = {
  id: string;
  name: string;
  published: boolean;
  opens_at: string | null;
  closes_at: string | null;
  max_entries: number | null;
  one_entry_per_ip: boolean;
  notification_enabled: boolean;
  notification_recipients: string[];
  notification_reply_to_field_id: string | null;
  notification_subject: string;
  notification_show_empty_fields: boolean;
  notification_include_ip: boolean;
  notification_include_referrer: boolean;
  autoresponder_enabled: boolean;
  autoresponder_recipient_field_id: string | null;
  autoresponder_sender_name: string;
  autoresponder_reply_to: string;
  autoresponder_subject: string;
  autoresponder_message: string;
  autoresponder_include_copy: boolean;
  asana_enabled: boolean;
  asana_project_gid: string;
  asana_assignee_gid: string;
  asana_collaborator_gids: string[];
  asana_task_name_template: string;
  department: string;
};

const FILE_BUCKET = "inquiry-form-files";
const MAX_TOTAL_FILE_BYTES = 20 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/x-zip-compressed",
]);
const ALLOWED_FILE_EXTENSIONS = new Set([
  "jpg", "jpeg", "jfif", "png", "gif", "webp", "pdf",
  "doc", "docx", "xls", "xlsx", "txt", "csv", "zip",
]);

class InputError extends Error {}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function cleanText(value: unknown, max = 4000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function safeFileName(value: string): string {
  const cleaned = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return cleaned || "file";
}

async function hasBlockedFileContent(file: File): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if ((bytes[0] === 0x4d && bytes[1] === 0x5a) ||
      (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46)) {
    return true;
  }
  const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, "").trimStart().toLowerCase();
  return text.startsWith("<!doctype html") ||
    text.startsWith("<html") ||
    text.startsWith("<svg") ||
    (text.startsWith("<?xml") && text.includes("<svg"));
}

function validEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
}

function fromWithName(name: string): string | undefined {
  const cleanName = name.replace(/[\r\n<>]/g, "").trim().slice(0, 100);
  if (!cleanName) return undefined;
  const configured = defaultFromEmail();
  const bracketed = configured.match(/<([^>]+)>/);
  const email = bracketed?.[1] || configured.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)?.[0] || "";
  return validEmail(email) ? `${cleanName} <${email}>` : undefined;
}

function departmentFromAddress(senderName: string, emailDomain: string): string | undefined {
  const domain = emailDomain.trim().toLowerCase();
  const cleanName = senderName.replace(/[\r\n<>]/g, "").trim().slice(0, 100);
  if (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(domain)) {
    const email = `noreply@${domain}`;
    return cleanName ? `${cleanName} <${email}>` : email;
  }
  return fromWithName(senderName);
}

function visitorIp(req: Request): string {
  return cleanText(
    (req.headers.get("x-forwarded-for") || "").split(",")[0] ||
      req.headers.get("cf-connecting-ip") ||
      "",
    128,
  );
}

async function sha256(value: string): Promise<string> {
  if (!value) return "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function hktDate(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Hong_Kong" });
}

function jwtPayload(value: string): { role?: string; ref?: string } | null {
  const part = value.split(".")[1];
  if (!part) return null;
  try {
    const pad = part.length % 4 === 0 ? "" : "=".repeat(4 - (part.length % 4));
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/") + pad));
  } catch {
    return null;
  }
}

async function isServiceRole(value: string): Promise<boolean> {
  if (SUPABASE_SERVICE_ROLE_KEY && value === SUPABASE_SERVICE_ROLE_KEY) return true;
  const payload = jwtPayload(value);
  if (payload?.role !== "service_role") return false;
  const ref = String(payload.ref || "");
  if (ref && SUPABASE_URL && !SUPABASE_URL.includes(ref)) return false;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const res = await fetch(`${SUPABASE_URL}/rest/v1/inquiry_forms?select=id&limit=1`, {
    headers: { apikey: anon, Authorization: `Bearer ${value}` },
  });
  return res.ok;
}

async function requireStaff(req: Request): Promise<Response | null> {
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!bearer) return json(401, { error: "請先登入" });
  if (await isServiceRole(bearer)) return null;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || SUPABASE_SERVICE_ROLE_KEY;
  const userClient = createClient(SUPABASE_URL, anon, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
  });
  const { data, error } = await userClient.auth.getUser(bearer);
  if (error || !data.user) return json(401, { error: "請先登入" });
  return null;
}

function storedAnswers(value: unknown): SubmissionAnswer[] {
  if (!Array.isArray(value)) return [];
  const answers: SubmissionAnswer[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { fieldId?: unknown; label?: unknown; value?: unknown; files?: StoredFile[] };
    const label = cleanText(row.label, 200);
    if (!label) continue;
    const raw = row.value;
    const answerValue = Array.isArray(raw)
      ? raw.map((part) => cleanText(part, 2000)).filter(Boolean)
      : cleanText(raw, 4000);
    answers.push({
      fieldId: cleanText(row.fieldId, 80),
      label,
      value: answerValue,
      files: Array.isArray(row.files) ? row.files : undefined,
    });
  }
  return answers;
}

async function retryInquiryAsana(
  db: ReturnType<typeof createClient>,
  jobId: string,
): Promise<Response> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return json(400, { error: "缺少紀錄" });
  const { data: claimed, error: claimError } = await db
    .from("asana_mail_jobs")
    .update({ status: "processing", error: null })
    .eq("id", jobId)
    .eq("status", "error")
    .is("asana_task_gid", null)
    .select("id, gmail_message_id, site_name")
    .maybeSingle();
  if (claimError) return json(500, { error: claimError.message });
  if (!claimed) return json(409, { error: "這筆紀錄已經處理，或不可以重試" });

  const fail = async (message: string, status = 400) => {
    await db.from("asana_mail_jobs").update({ status: "error", error: message }).eq("id", jobId).eq("status", "processing");
    return json(status, { error: message });
  };

  try {
    const messageId = String(claimed.gmail_message_id || "");
    const submissionId = messageId.startsWith("form:") ? messageId.slice(5) : "";
    if (!/^[0-9a-f-]{36}$/i.test(submissionId)) return await fail("這筆不是表格回覆，不能在這裡重試");

    const { data: submission, error: submissionError } = await db
      .from("inquiry_form_submissions")
      .select("id, form_id, link_id, answers, visitor_ip, referrer")
      .eq("id", submissionId)
      .maybeSingle();
    if (submissionError) return await fail(submissionError.message, 500);
    if (!submission) return await fail("找不到原來的表格回覆");

    const { data: formData, error: formError } = await db
      .from("inquiry_forms")
      .select("id, name, department, asana_enabled, asana_project_gid, asana_assignee_gid, asana_collaborator_gids")
      .eq("id", submission.form_id)
      .maybeSingle();
    if (formError) return await fail(formError.message, 500);
    const form = formData as FormRow | null;
    if (!form?.asana_enabled) return await fail("這份表格未啟用 Asana");
    const project = cleanText(form.asana_project_gid, 32);
    const assignee = cleanText(form.asana_assignee_gid, 32);
    if (!/^\d+$/.test(project) || !/^\d+$/.test(assignee)) return await fail("未設定 Asana 專案或負責人");
    if (!asanaToken()) return await fail("未設定 Asana token，不會開 task", 500);

    let websiteName = cleanText(claimed.site_name);
    let slug = "";
    if (submission.link_id) {
      const { data: link } = await db
        .from("inquiry_form_links")
        .select("slug, webandsystem_list(website_name)")
        .eq("id", submission.link_id)
        .maybeSingle();
      const joined = Array.isArray(link?.webandsystem_list) ? link.webandsystem_list[0] : link?.webandsystem_list;
      websiteName = cleanText(joined?.website_name) || websiteName;
      slug = cleanText(link?.slug);
    }
    const department = form.department === "FC" || form.department === "WP" || form.department === "BW" ? form.department : "BW";
    const { data: hostRow } = await db
      .from("inquiry_public_hosts")
      .select("host")
      .eq("department", department)
      .maybeSingle();
    const publicHost = cleanText(hostRow?.host);
    const linkPath = slug && publicHost ? inquiryPublicUrl(slug, publicHost) : "";
    const answers = storedAnswers(submission.answers);
    const { data: rule } = await db
      .from("asana_mail_rules")
      .select("workspace_gid, lunch_title_prefix, catering_title_prefix, fcp_title_prefix, consulting_title_prefix")
      .eq("code", "fcc")
      .maybeSingle();
    const workspace = cleanText(rule?.workspace_gid, 32);
    if (!/^\d+$/.test(workspace)) return await fail("找不到 Asana workspace", 500);

    const tokenAnswers = answers.map((answer) => ({ label: answer.label, value: answer.value }));
    const taskName = formatInquiryAsanaTaskName({
      department: form.department,
      formName: form.name,
      websiteName,
      answers: tokenAnswers,
      fcc: {
        lunch: rule?.lunch_title_prefix,
        catering: rule?.catering_title_prefix,
        fcp: rule?.fcp_title_prefix,
        consulting: rule?.consulting_title_prefix,
      },
    }).replace(/[\r\n]+/g, " ").trim() || form.name;
    const answerNotes = tokenAnswers
      .map((answer) => `${answer.label}: ${(Array.isArray(answer.value) ? answer.value.join("、") : answer.value) || "—"}`)
      .join("\n");
    const taskNotes = [
      form.name,
      websiteName ? `網站：${websiteName}` : "",
      linkPath ? `表格連結：${linkPath}` : "",
      `來源頁面：${cleanText(submission.referrer, 1000) || "沒有"}`,
      `訪客 IP：${cleanText(submission.visitor_ip, 128) || "沒有"}`,
    ].filter(Boolean).concat(["", answerNotes]).join("\n");

    const asanaTaskGid = await createAsanaTask({
      workspace,
      project,
      name: taskName,
      notes: taskNotes,
      assignee,
      followers: [...new Set((form.asana_collaborator_gids || [])
        .map((gid) => cleanText(gid, 32))
        .filter((gid) => /^\d+$/.test(gid) && gid !== assignee))],
    });

    const failedFiles: string[] = [];
    for (const answer of answers) {
      for (const file of answer.files || []) {
        if (!file?.path) continue;
        try {
          const { data: blob, error: downloadError } = await db.storage.from(FILE_BUCKET).download(file.path);
          if (downloadError || !blob) throw downloadError || new Error("下載失敗");
          await attachAsanaFile(asanaTaskGid, new File([blob], safeFileName(file.name), { type: file.type || blob.type }), safeFileName(file.name));
        } catch {
          failedFiles.push(safeFileName(file.name || "file"));
        }
      }
    }
    const asanaError = failedFiles.length > 0 ? `task 已開，未能上傳：${failedFiles.join("、")}` : "";
    const { error: jobError } = await db.from("asana_mail_jobs").update({
      status: "created",
      asana_task_gid: asanaTaskGid,
      asana_project_gid: project,
      task_name: taskName,
      notes: taskNotes,
      error: asanaError || null,
    }).eq("id", jobId);
    await db.from("inquiry_form_submissions").update({
      asana_task_gid: asanaTaskGid,
      asana_error: asanaError || null,
    }).eq("id", submissionId);
    if (jobError) return json(200, { success: true, taskName, taskGid: asanaTaskGid, warning: `task 已開，未能更新紀錄：${jobError.message}` });
    return json(200, { success: true, taskName, taskGid: asanaTaskGid, warning: asanaError });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db.from("asana_mail_jobs").update({ status: "error", error: message }).eq("id", jobId).eq("status", "processing");
    return json(500, { error: message || "重試失敗" });
  }
}

function brevoApiKey(): string {
  return Deno.env.get("BREVO_API_KEY")?.trim() || "";
}

async function addBwInquiryToBrevo(input: {
  email: string;
  firstName: string;
  sms: string;
  listId: number;
}): Promise<void> {
  const key = brevoApiKey();
  if (!key) throw new Error("未設定 Brevo API key");
  if (!input.email) throw new Error("沒有電郵，未加入 Brevo");
  const attributes: Record<string, string> = {};
  if (input.firstName) attributes.FIRSTNAME = input.firstName;
  if (input.sms) {
    attributes.SMS = input.sms;
    attributes.WHATSAPP = input.sms;
  }
  const body: Record<string, unknown> = {
    updateEnabled: true,
    listIds: [input.listId],
    attributes,
    email: input.email,
  };
  const res = await fetch("https://api.brevo.com/v3/contacts", {
    method: "POST",
    headers: {
      "api-key": key,
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (res.ok || res.status === 204) return;
  const text = await res.text();
  let message = text.slice(0, 300);
  try {
    const payload = JSON.parse(text) as { message?: string };
    if (payload.message) message = payload.message;
  } catch {
    /* keep the raw snippet */
  }
  throw new Error(message || "加入 Brevo 失敗");
}

function asanaToken(): string {
  return Deno.env.get("ASANA_FCC_ACCESS_TOKEN")?.trim() || Deno.env.get("ASANA_ACCESS_TOKEN")?.trim() || "";
}

async function createAsanaTask(input: {
  workspace: string;
  project: string;
  name: string;
  notes: string;
  assignee: string;
  followers: string[];
}): Promise<string> {
  const token = asanaToken();
  if (!token) throw new Error("未設定 Asana token，不會開 task");
  const data: Record<string, unknown> = {
    workspace: input.workspace,
    projects: [input.project],
    name: input.name.slice(0, 500) || "新表格回覆",
    notes: input.notes.slice(0, 60000),
    due_on: hktDate(),
  };
  if (input.assignee) data.assignee = input.assignee;
  if (input.followers.length) data.followers = input.followers;
  const res = await fetch("https://app.asana.com/api/1.0/tasks", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
  });
  const payload = await res.json() as { data?: { gid?: string }; errors?: Array<{ message?: string }> };
  if (!res.ok || !payload.data?.gid) throw new Error(payload.errors?.[0]?.message || "建立 Asana task 失敗");
  return payload.data.gid;
}

async function attachAsanaFile(taskGid: string, file: File, name: string): Promise<void> {
  const token = asanaToken();
  if (!token) throw new Error("未設定 Asana token，未能上傳附件");
  const body = new FormData();
  body.append("parent", taskGid);
  body.append("file", file, name);
  const res = await fetch("https://app.asana.com/api/1.0/attachments", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body,
  });
  const payload = await res.json() as { errors?: Array<{ message?: string }> };
  if (!res.ok) throw new Error(payload.errors?.[0]?.message || "上傳 Asana 附件失敗");
}

function answerValue(answers: SubmissionAnswer[], fieldId: string | null): string {
  if (!fieldId) return "";
  const answer = answers.find((item) => item.fieldId === fieldId);
  if (!answer || Array.isArray(answer.value)) return "";
  return answer.value.trim();
}

function validateAnswers(
  fields: FieldRow[],
  rawAnswers: Record<string, unknown>,
  rawFiles: Map<string, File[]>,
): SubmissionAnswer[] {
  const snapshot: SubmissionAnswer[] = [];
  for (const field of fields) {
    if (field.field_type === "section") continue;
    if (field.field_type === "hidden") {
      snapshot.push({
        fieldId: field.id,
        label: field.label,
        value: cleanText(field.placeholder),
      });
      continue;
    }

    if (field.field_type === "file") {
      const files = rawFiles.get(field.id) || [];
      const requestedCount = Number(field.file_max_count);
      const maxCount = requestedCount === 0 ? 0 : Math.min(20, Math.max(1, requestedCount || 3));
      const maxBytes = Math.min(20, Math.max(1, Number(field.file_max_size_mb) || 10)) * 1024 * 1024;
      const configuredTypes = (field.file_accept || []).filter((type) => ALLOWED_FILE_TYPES.has(type));
      if (field.required && files.length === 0) throw new InputError(`請上傳：${field.label}`);
      if (maxCount > 0 && files.length > maxCount) throw new InputError(`${field.label}最多只可上傳 ${maxCount} 個檔案`);
      for (const file of files) {
        const extension = file.name.toLowerCase().split(".").pop() || "";
        if (file.size > maxBytes) throw new InputError(`${file.name}超過 ${field.file_max_size_mb || 10} MB 上限`);
        const configuredTypeAllowed = configuredTypes.length === 0 ||
          configuredTypes.includes(file.type) ||
          (file.type === "application/x-zip-compressed" && configuredTypes.includes("application/zip"));
        if (
          !ALLOWED_FILE_TYPES.has(file.type) ||
          !ALLOWED_FILE_EXTENSIONS.has(extension) ||
          !configuredTypeAllowed
        ) {
          throw new InputError(`${file.name}的檔案格式不接受`);
        }
      }
      snapshot.push({ fieldId: field.id, label: field.label, value: files.map((file) => safeFileName(file.name)) });
      continue;
    }

    const raw = rawAnswers[field.id];
    if (field.field_type === "checkboxes") {
      const values = Array.isArray(raw)
        ? raw.map((item) => cleanText(item, 500)).filter(Boolean).slice(0, 30)
        : [];
      if (field.required && values.length === 0) throw new Error(`請填寫：${field.label}`);
      if (values.some((value) => !field.options.includes(value))) {
        throw new Error(`選項不在清單內：${field.label}`);
      }
      snapshot.push({ fieldId: field.id, label: field.label, value: values });
      continue;
    }

    const value = cleanText(raw);
    if ((field.required || field.field_type === "terms") && !value) {
      throw new Error(`請填寫：${field.label}`);
    }
    if ((field.field_type === "checkbox" || field.field_type === "terms") && value && value !== "yes") {
      throw new Error(`答案格式不正確：${field.label}`);
    }
    if (field.field_type === "email" && value && !validEmail(value)) {
      throw new Error(`電郵格式不正確：${field.label}`);
    }
    if (field.field_type === "number" && value && !/^-?\d+(\.\d+)?$/.test(value)) {
      throw new Error(`請填數字：${field.label}`);
    }
    if (field.field_type === "date" && value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error(`請填日期：${field.label}`);
    }
    if (field.field_type === "website" && value) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error();
      } catch {
        throw new Error(`網址格式不正確：${field.label}`);
      }
    }
    if ((field.field_type === "select" || field.field_type === "radio") && value && !field.options.includes(value)) {
      throw new Error(`選項不在清單內：${field.label}`);
    }
    snapshot.push({ fieldId: field.id, label: field.label, value });
  }
  if (snapshot.length === 0) throw new Error("這份表格未有欄位");
  return snapshot;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return json(500, { error: "Server is not configured" });

  const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const uploadedPaths: string[] = [];
  let submissionStored = false;
  try {
    let body: {
      linkId?: string;
      answers?: Record<string, unknown>;
      startedAt?: number;
      website?: string;
      referrer?: string;
      action?: string;
      jobId?: string;
    };
    const rawFiles = new Map<string, File[]>();
    const contentType = req.headers.get("content-type") || "";
    if (contentType.toLowerCase().includes("multipart/form-data")) {
      const multipart = await req.formData();
      const payload = multipart.get("payload");
      if (typeof payload !== "string") throw new InputError("答案格式不正確");
      try {
        body = JSON.parse(payload);
      } catch {
        throw new InputError("答案格式不正確");
      }
      let totalFileBytes = 0;
      for (const [key, value] of multipart.entries()) {
        if (!key.startsWith("file:") || !(value instanceof File)) continue;
        const fieldId = key.slice(5);
        if (!/^[0-9a-f-]{36}$/i.test(fieldId)) throw new InputError("檔案欄位不正確");
        totalFileBytes += value.size;
        if (totalFileBytes > MAX_TOTAL_FILE_BYTES) throw new InputError("全部檔案合共不可超過 20 MB");
        rawFiles.set(fieldId, [...(rawFiles.get(fieldId) || []), value]);
      }
    } else {
      body = await req.json();
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("答案格式不正確");
    if (body.action === "retry") {
      const denied = await requireStaff(req);
      if (denied) return denied;
      return await retryInquiryAsana(db, cleanText(body.jobId, 80));
    }
    const linkKey = cleanText(body.linkId, 80);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(linkKey);
    const isSlug = /^[a-z0-9][a-z0-9_-]{4,79}$/.test(linkKey.toLowerCase());
    if (!isUuid && !isSlug) return json(400, { error: "這條連結不正確" });

    // Honeypot bots get a harmless success so they do not retry.
    if (cleanText(body.website, 200)) return json(200, { success: true });
    const elapsed = Date.now() - Number(body.startedAt || 0);
    if (!Number.isFinite(elapsed) || elapsed < 1200 || elapsed > 43_200_000) {
      return json(400, { error: "請重新載入表格再送出" });
    }
    if (!body.answers || typeof body.answers !== "object" || Array.isArray(body.answers)) {
      return json(400, { error: "答案格式不正確" });
    }

    const linkQuery = db
      .from("inquiry_form_links")
      .select("id, form_id, website_id, slug, webandsystem_list(website_name, domain_url)");
    const { data: link, error: linkError } = isUuid
      ? await linkQuery.eq("id", linkKey).maybeSingle()
      : await linkQuery.eq("slug", linkKey.toLowerCase()).maybeSingle();
    if (linkError) throw linkError;
    if (!link) return json(404, { error: "找不到這份表格" });

    const { data: formData, error: formError } = await db
      .from("inquiry_forms")
      .select("*")
      .eq("id", link.form_id)
      .single();
    if (formError) throw formError;
    const form = formData as FormRow;
    const now = new Date();
    if (!form.published) return json(409, { error: "這份表格已停用" });
    if (form.opens_at && now < new Date(form.opens_at)) return json(409, { error: "這份表格尚未開始接受回覆" });
    if (form.closes_at && now >= new Date(form.closes_at)) return json(409, { error: "這份表格已停止接受回覆" });

    const { count: total, error: countError } = await db
      .from("inquiry_form_submissions")
      .select("id", { count: "exact", head: true })
      .eq("form_id", form.id);
    if (countError) throw countError;
    if (form.max_entries && (total || 0) >= form.max_entries) {
      return json(409, { error: "這份表格已收滿回覆" });
    }

    const ip = visitorIp(req);
    const ipHash = await sha256(ip);
    if (ipHash) {
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const { count: recent } = await db
        .from("inquiry_form_submissions")
        .select("id", { count: "exact", head: true })
        .eq("form_id", form.id)
        .eq("visitor_ip_hash", ipHash)
        .gte("created_at", minuteAgo);
      if ((recent || 0) >= 3) return json(429, { error: "送出太頻密，請稍後再試" });
      if (form.one_entry_per_ip) {
        const { count: previous } = await db
          .from("inquiry_form_submissions")
          .select("id", { count: "exact", head: true })
          .eq("form_id", form.id)
          .eq("visitor_ip_hash", ipHash);
        if ((previous || 0) > 0) return json(409, { error: "每位訪客只可以送出一次" });
      }
    }

    const { data: fieldsData, error: fieldsError } = await db
      .from("inquiry_form_fields")
      .select("id, label, field_type, required, placeholder, options, file_max_count, file_max_size_mb, file_accept")
      .eq("form_id", form.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (fieldsError) throw fieldsError;
    const fields = (fieldsData || []) as FieldRow[];
    const fileFieldIds = new Set(fields.filter((field) => field.field_type === "file").map((field) => field.id));
    if ([...rawFiles.keys()].some((fieldId) => !fileFieldIds.has(fieldId))) {
      throw new InputError("檔案欄位不正確");
    }
    const answers = validateAnswers(fields, body.answers, rawFiles);
    const referrer = cleanText(req.headers.get("referer") || body.referrer, 1000);
    const userAgent = cleanText(req.headers.get("user-agent"), 500);
    const storedIp = form.notification_include_ip || form.asana_enabled ? ip : null;
    const submissionId = crypto.randomUUID();

    for (const field of fields.filter((item) => item.field_type === "file")) {
      const files = rawFiles.get(field.id) || [];
      const stored: StoredFile[] = [];
      for (const file of files) {
        if (await hasBlockedFileContent(file)) throw new InputError(`${file.name}的檔案內容不接受`);
        const name = safeFileName(file.name);
        const path = `${form.id}/${submissionId}/${field.id}/${crypto.randomUUID()}-${name}`;
        const { error: uploadError } = await db.storage.from(FILE_BUCKET).upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(path);
        stored.push({ name, path, size: file.size, type: file.type });
      }
      const answer = answers.find((item) => item.fieldId === field.id);
      if (answer) answer.files = stored;
    }

    const { data: submission, error: insertError } = await db
      .from("inquiry_form_submissions")
      .insert({
        id: submissionId,
        form_id: form.id,
        link_id: link.id,
        answers,
        visitor_ip_hash: ipHash || null,
        visitor_ip: storedIp,
        referrer: referrer || null,
        user_agent: userAgent || null,
      })
      .select("id, created_at")
      .single();
    if (insertError) throw insertError;
    submissionStored = true;

    const joinedWebsite = Array.isArray(link.webandsystem_list)
      ? link.webandsystem_list[0]
      : link.webandsystem_list;
    const websiteName = cleanText(joinedWebsite?.website_name);
    const websiteDomain = cleanText(joinedWebsite?.domain_url);
    const department = form.department === "FC" || form.department === "WP" || form.department === "BW"
      ? form.department
      : "BW";
    const { data: hostRow } = await db
      .from("inquiry_public_hosts")
      .select("host, email_domain")
      .eq("department", department)
      .maybeSingle();
    const publicHost = cleanText(hostRow?.host);
    const emailDomain = cleanText(hostRow?.email_domain);
    const slug = cleanText(link.slug);
    const linkPath = slug && publicHost ? inquiryPublicUrl(slug, publicHost) : "";
    const submittedAt = new Date(submission.created_at).toLocaleString("zh-HK", {
      timeZone: "Asia/Hong_Kong",
      hour12: false,
    });
    const emailAnswers: InquiryEmailAnswer[] = [];
    for (const answer of answers) {
      const links: { name: string; url: string }[] = [];
      const unavailableFileNames: string[] = [];
      for (const file of answer.files || []) {
        try {
          const { data: signed } = await db.storage.from(FILE_BUCKET).createSignedUrl(file.path, 7 * 24 * 60 * 60);
          if (signed?.signedUrl) links.push({ name: file.name, url: signed.signedUrl });
          else unavailableFileNames.push(file.name);
        } catch {
          unavailableFileNames.push(file.name);
        }
      }
      emailAnswers.push({
        label: answer.label,
        value: answer.files?.length ? unavailableFileNames : answer.value,
        files: links,
      });
    }
    let notificationError = "";
    let autoresponderError = "";

    if (form.notification_enabled && (form.notification_recipients || []).length > 0) {
      try {
        const targets = await resolveLiveNotificationTargets(db, "inquiry-form-submission", form.notification_recipients || []);
        if (!targets.skip) {
          const mail = buildInquirySubmissionEmail({
            formName: form.name,
            websiteName,
            websiteDomain,
            linkPath,
            answers: emailAnswers,
            subjectTemplate: form.notification_subject,
            showEmptyFields: form.notification_show_empty_fields,
            submittedAt,
            visitorIp: form.notification_include_ip ? ip : "",
            referrer,
          });
          const replyTo = answerValue(answers, form.notification_reply_to_field_id);
          await sendResendEmail({
            to: targets.to,
            cc: targets.cc,
            bcc: targets.bcc,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
            from: departmentFromAddress(form.name, emailDomain),
            replyTo: validEmail(replyTo) ? replyTo : undefined,
            idempotencyKey: `inquiry-notification/${submission.id}`,
          });
        }
      } catch (error) {
        notificationError = error instanceof Error ? error.message : String(error);
      }
    }

    if (form.autoresponder_enabled) {
      const recipient = answerValue(answers, form.autoresponder_recipient_field_id);
      if (validEmail(recipient)) {
        try {
          const targets = await resolveLiveNotificationTargets(db, "inquiry-form-autoresponder", [recipient]);
          if (!targets.skip) {
            const mail = buildInquiryAutoresponderEmail({
              formName: form.name,
              websiteName,
              websiteDomain,
              answers: emailAnswers,
              senderName: form.autoresponder_sender_name,
              subjectTemplate: form.autoresponder_subject,
              messageTemplate: form.autoresponder_message,
              includeCopy: form.autoresponder_include_copy,
            });
            await sendResendEmail({
              to: targets.to,
              cc: targets.cc,
              bcc: targets.bcc,
              subject: mail.subject,
              html: mail.html,
              text: mail.text,
              from: departmentFromAddress(form.autoresponder_sender_name || form.name, emailDomain),
              replyTo: validEmail(form.autoresponder_reply_to) ? form.autoresponder_reply_to : undefined,
              idempotencyKey: `inquiry-autoresponder/${submission.id}`,
            });
          }
        } catch (error) {
          autoresponderError = error instanceof Error ? error.message : String(error);
        }
      } else {
        autoresponderError = "自動回覆的收件人欄位沒有有效電郵";
      }
    }

    let asanaTaskGid = "";
    let asanaError = "";
    let taskName = form.name;
    let taskNotes = "";
    const project = cleanText(form.asana_project_gid, 32);
    if (form.asana_enabled) {
      const assignee = cleanText(form.asana_assignee_gid, 32);
      if (!/^\d+$/.test(project) || !/^\d+$/.test(assignee)) {
        asanaError = "未設定 Asana 專案或負責人";
      } else if (!asanaToken()) {
        asanaError = "未設定 Asana token，不會開 task";
      } else {
        try {
          const { data: rule } = await db
            .from("asana_mail_rules")
            .select("workspace_gid, lunch_title_prefix, catering_title_prefix, fcp_title_prefix, consulting_title_prefix")
            .eq("code", "fcc")
            .maybeSingle();
          const workspace = cleanText(rule?.workspace_gid, 32);
          if (!/^\d+$/.test(workspace)) throw new Error("找不到 Asana workspace");
          const tokenAnswers = answers.map((answer) => ({ label: answer.label, value: answer.value }));
          taskName = formatInquiryAsanaTaskName({
            department: form.department,
            formName: form.name,
            websiteName,
            answers: tokenAnswers,
            fcc: {
              lunch: rule?.lunch_title_prefix,
              catering: rule?.catering_title_prefix,
              fcp: rule?.fcp_title_prefix,
              consulting: rule?.consulting_title_prefix,
            },
          }).replace(/[\r\n]+/g, " ").trim() || form.name;
          const answerNotes = tokenAnswers
            .map((answer) => `${answer.label}: ${(Array.isArray(answer.value) ? answer.value.join("、") : answer.value) || "—"}`)
            .join("\n");
          taskNotes = [
            form.name,
            websiteName ? `網站：${websiteName}` : "",
            linkPath ? `表格連結：${linkPath}` : "",
            `來源頁面：${referrer || "沒有"}`,
            `訪客 IP：${ip || "沒有"}`,
          ].filter(Boolean).concat(["", answerNotes]).join("\n");
          asanaTaskGid = await createAsanaTask({
            workspace,
            project,
            name: taskName,
            notes: taskNotes,
            assignee,
            followers: [...new Set((form.asana_collaborator_gids || [])
              .map((gid) => cleanText(gid, 32))
              .filter((gid) => /^\d+$/.test(gid) && gid !== assignee))],
          });
          const failedFiles: string[] = [];
          for (const answer of answers) {
            const uploads = rawFiles.get(answer.fieldId) || [];
            for (const file of uploads) {
              try {
                await attachAsanaFile(asanaTaskGid, file, safeFileName(file.name));
              } catch {
                failedFiles.push(safeFileName(file.name));
              }
            }
          }
          if (failedFiles.length > 0) asanaError = `task 已開，未能上傳：${failedFiles.join("、")}`;
        } catch (error) {
          asanaError = error instanceof Error ? error.message : String(error);
        }
      }
    }

    if (form.asana_enabled) {
      const department = cleanText(form.department, 8);
      const ruleCode = department === "FC" ? "fcc" : department === "WP" ? "wp" : "bw";
      const receivedOn = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date());
      const { error: jobError } = await db.from("asana_mail_jobs").insert({
        rule_code: ruleCode,
        gmail_message_id: `form:${submission.id}`,
        subject: form.name,
        received_on: receivedOn,
        status: asanaTaskGid ? "created" : "error",
        route: "form",
        asana_task_gid: asanaTaskGid || null,
        asana_project_gid: /^\d+$/.test(project) ? project : null,
        task_name: taskName || form.name,
        notes: taskNotes || form.name,
        error: asanaError || null,
        origin: "form",
        site_name: websiteName,
      });
      if (jobError && !asanaError) asanaError = `task 已處理，未能寫入查詢紀錄：${jobError.message}`;
    }

    let brevoListCode = "";
    let brevoError = "";
    if (department === "BW") {
      const list = brevoListForBwInquiry(form.name, websiteName);
      brevoListCode = list.code;
      const contact = brevoContactFromAnswers(answers.map((answer) => ({
        label: answer.label,
        value: answer.value,
        fieldType: fields.find((field) => field.id === answer.fieldId)?.field_type || "",
      })));
      if (!contact.email) {
        brevoError = "沒有電郵，未加入 Brevo";
      } else {
        try {
          await addBwInquiryToBrevo({ ...contact, listId: list.listId });
        } catch (error) {
          brevoError = error instanceof Error ? error.message : String(error);
        }
      }
    }

    if (notificationError || autoresponderError || asanaTaskGid || asanaError || brevoListCode || brevoError) {
      await db
        .from("inquiry_form_submissions")
        .update({
          notification_error: notificationError || null,
          autoresponder_error: autoresponderError || null,
          asana_task_gid: asanaTaskGid || null,
          asana_error: asanaError || null,
          brevo_list_code: brevoListCode || null,
          brevo_error: brevoError || null,
        })
        .eq("id", submission.id);
    }

    return json(200, { success: true, submissionId: submission.id });
  } catch (error) {
    if (!submissionStored && uploadedPaths.length > 0) {
      await db.storage.from(FILE_BUCKET).remove(uploadedPaths);
    }
    const message = error instanceof Error ? error.message : String(error);
    return json(error instanceof InputError || /請填|格式|選項|欄位/.test(message) ? 400 : 500, {
      error: message || "送出失敗",
    });
  }
});
