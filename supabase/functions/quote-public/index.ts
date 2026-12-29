import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  failJson,
  guardMethod,
  okJson,
  readBody,
  requireActor,
  serviceClient,
  type ContentActor,
} from "../_shared/contentAuth.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import {
  resolveLiveNotificationTargets,
  scheduledNotificationGate,
} from "../_shared/system-notification-settings.ts";
import {
  BWT_STAMP_SRC,
  LINK_EXPIRED_TEXT,
  LINK_REVOKED_TEXT,
  LINK_VOID_TEXT,
  SIGNATURE_MAX_BYTES,
  addDaysIsoDate,
  buildPublicQuoteDto,
  buildQuoteEsignEmail,
  countsTowardQuoteRevenue,
  findActiveArchiveDoc,
  invoiceUnlocked,
  isQuoteKind,
  isSystemDevProjectType,
  markSupersededFileName,
  normalizeQuoteStatus,
  resolveEventStampKind,
  sha256Hex,
  stampedQuoteFileName,
  syncLineFromStoredQuote,
  syncQuoteBudget,
  type PublicAppendix,
  type PublicComment,
  type PublicSignature,
  type QuoteKind,
  type QuoteMailEvent,
} from "../../../src/lib/quoteEsign.ts";
import { isQuoteProjectLinked } from "../../../src/lib/quoteProjectGuard.ts";
import { ACCEPTANCE_DOC_TYPE_ID } from "../../../src/lib/quotationDocs.ts";

const SIGNATURE_BUCKET = "quote-signatures";
const DOCS_BUCKET = "quotation-docs";
const SIGNED_DOC_TYPE = "577a9f77-008d-45b2-90da-40c467fdc3d5";
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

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

function text(value: unknown, max = 500): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function tableFor(kind: QuoteKind): "event_quotes" | "web_quotes" | "project_acceptances" {
  if (kind === "event") return "event_quotes";
  if (kind === "acceptance") return "project_acceptances";
  return "web_quotes";
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "";
  return forwarded.split(",")[0]?.trim().slice(0, 64) || "";
}

function safeOrigin(value: unknown): string {
  const origin = text(value, 200).replace(/\/+$/, "");
  if (/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return origin;
  return "";
}

function viewLink(origin: string, token: string): string {
  return `${origin}/quote/view/${encodeURIComponent(token)}`;
}

type QuoteRow = Record<string, unknown> & {
  id: string;
  status?: string | null;
  version?: number | null;
  payload?: unknown;
  project_id?: string | null;
  pm?: string | null;
  invoice_no?: string | null;
  receipt_no?: string | null;
  invoice_trigger?: string | null;
  quote_no?: string | null;
  no?: string | null;
  title?: string | null;
  customer_name?: string | null;
  client?: string | null;
  acceptance_no?: string | null;
  source_quote_id?: string | null;
  source_quote_no?: string | null;
  delivery_date?: string | null;
  show_amount?: boolean | null;
  currency?: string | null;
  quote_date?: string | null;
  total?: number | null;
  monthly?: number | null;
  signed_method?: string | null;
  signed_upload_doc_id?: string | null;
};

type ShareRow = {
  id: string;
  quote_kind: QuoteKind;
  quote_id: string;
  token: string;
  expires_at: string;
  revoked_at: string | null;
  view_count: number;
  customer_email: string | null;
  created_by: string | null;
};

async function readQuote(admin: SupabaseClient, kind: QuoteKind, id: string): Promise<QuoteRow> {
  const { data, error } = await admin.from(tableFor(kind)).select("*").eq("id", id).maybeSingle();
  if (error) fail(500, "db_error", error.message);
  if (!data) fail(404, "not_found", "找不到報價單");
  const row = data as QuoteRow;
  // 驗收單的編號欄位叫 acceptance_no；對內統一走 quote_no，其他流程不用逐處判斷。
  if (kind === "acceptance" && !row.quote_no && row.acceptance_no) {
    return { ...row, quote_no: row.acceptance_no };
  }
  return row;
}

async function patchQuote(admin: SupabaseClient, kind: QuoteKind, id: string, patch: Record<string, unknown>) {
  const { error } = await admin.from(tableFor(kind)).update(patch).eq("id", id);
  if (error) fail(500, "db_error", error.message);
}

async function logEvent(
  admin: SupabaseClient,
  kind: QuoteKind,
  quoteId: string,
  event: string,
  actor: string,
  meta: Record<string, unknown> = {},
) {
  await admin.from("quote_events").insert({
    quote_kind: kind,
    quote_id: quoteId,
    event,
    actor,
    meta,
  });
}

async function loadShare(admin: SupabaseClient, token: string): Promise<ShareRow> {
  const { data, error } = await admin.from("quote_shares").select("*").eq("token", token).maybeSingle();
  if (error) fail(500, "db_error", error.message);
  if (!data) fail(404, "link_invalid", LINK_REVOKED_TEXT);
  return data as ShareRow;
}

function assertShareOpen(share: ShareRow) {
  if (share.revoked_at) fail(404, "link_revoked", LINK_REVOKED_TEXT);
  if (new Date(share.expires_at).getTime() < Date.now()) fail(404, "link_expired", LINK_EXPIRED_TEXT);
}

async function activeShare(admin: SupabaseClient, kind: QuoteKind, quoteId: string): Promise<ShareRow | null> {
  const { data, error } = await admin
    .from("quote_shares")
    .select("*")
    .eq("quote_kind", kind)
    .eq("quote_id", quoteId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) fail(500, "db_error", error.message);
  return (data as ShareRow | null) ?? null;
}

async function signedImageUrl(admin: SupabaseClient, path: string): Promise<string> {
  if (!path || path.startsWith("/images/")) return path;
  const { data, error } = await admin.storage.from(SIGNATURE_BUCKET).createSignedUrl(path, 60 * 15);
  if (error || !data?.signedUrl) return "";
  return data.signedUrl;
}

async function appendixFor(admin: SupabaseClient, payload: unknown): Promise<PublicAppendix[]> {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const form = record.form && typeof record.form === "object" ? (record.form as Record<string, unknown>) : {};
  const raw = Array.isArray(record.appendix_image_ids)
    ? record.appendix_image_ids
    : Array.isArray(form.appendix_image_ids)
      ? form.appendix_image_ids
      : [];
  const ids = raw.filter((id): id is string => typeof id === "string" && id.length > 0);
  if (!ids.length) return [];
  const { data } = await admin
    .from("quote_gallery_images")
    .select("id, name, category_id, storage_path")
    .in("id", ids);
  const images = (data || []) as Array<{
    id: string;
    name: string | null;
    category_id: string | null;
    storage_path: string;
  }>;
  const categoryIds = images.map((image) => image.category_id).filter((id): id is string => Boolean(id));
  const names = new Map<string, string>();
  if (categoryIds.length) {
    const { data: categories } = await admin.from("quote_image_categories").select("id, name").in("id", categoryIds);
    for (const category of (categories || []) as Array<{ id: string; name: string | null }>) {
      names.set(category.id, category.name || "");
    }
  }
  return images.map((image) => ({
    id: image.id,
    name: image.name || "",
    category_id: image.category_id,
    category_name: image.category_id ? names.get(image.category_id) || "" : "",
    storage_path: image.storage_path,
  }));
}

async function dtoFor(
  admin: SupabaseClient,
  quote: QuoteRow,
  kind: QuoteKind,
  share: ShareRow | null,
) {
  const version = Number(quote.version) || 1;
  const status = normalizeQuoteStatus(quote.status);
  const { data: comments } = await admin
    .from("quote_comments")
    .select("id, author_side, author_name, body, item_ref, created_at")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .order("created_at", { ascending: true });
  const { data: signatures } = await admin
    .from("quote_signatures")
    .select("side, signer_name, signer_title, method, signed_at, image_path")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .eq("version", version);
  const { data: versions } = await admin
    .from("quote_versions")
    .select("pdf_path, pdf_sha256, status_at_version, created_at")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .eq("version", version)
    .order("created_at", { ascending: false });
  const versionRows = (versions || []) as Array<{ pdf_path: string | null; pdf_sha256: string | null; status_at_version: string }>;
  const archived = status === "superseded"
    ? versionRows.find((row) => row.pdf_path && row.status_at_version === "completed")
      || versionRows.find((row) => row.pdf_path && row.status_at_version === "customer_signed")
    : versionRows.find((row) => row.pdf_path && row.status_at_version === status);
  const pdfUrl = archived?.pdf_path ? await signedImageUrl(admin, archived.pdf_path) : null;
  const invoiceRow = versionRows.find((row) => row.pdf_path && row.status_at_version === "invoice");
  const receiptRow = versionRows.find((row) => row.pdf_path && row.status_at_version === "receipt");
  const invoicePdfUrl = invoiceRow?.pdf_path ? await signedImageUrl(admin, invoiceRow.pdf_path) : null;
  const receiptPdfUrl = receiptRow?.pdf_path ? await signedImageUrl(admin, receiptRow.pdf_path) : null;
  const publicSignatures: PublicSignature[] = [];
  for (const row of (signatures || []) as Array<Record<string, unknown>>) {
    const side = row.side === "company" ? "company" : "customer";
    publicSignatures.push({
      side,
      signer_name: text(row.signer_name, 120),
      signer_title: text(row.signer_title, 120),
      method: text(row.method, 20),
      signed_at: text(row.signed_at, 40),
      image_url: await signedImageUrl(admin, text(row.image_path, 500)),
    });
  }
  const snapshot = await snapshotPayload(admin, kind, quote.id, version, status) ?? quote.payload;
  return buildPublicQuoteDto({
    kind,
    status,
    version,
    quoteNo: quote.quote_no || quote.acceptance_no || quote.no || "",
    expiresAt: share?.expires_at || null,
    currency: quote.currency,
    invoiceNo: quote.invoice_no || null,
    receiptNo: quote.receipt_no || null,
    payload: snapshot,
    list: {
      customerName: typeof quote.customer_name === "string" ? quote.customer_name : null,
      title: typeof quote.title === "string" ? quote.title : null,
      quoteDate: typeof quote.quote_date === "string" ? quote.quote_date : null,
      pm: typeof quote.pm === "string" ? quote.pm : null,
      client: typeof quote.client === "string" ? quote.client : null,
      no: typeof quote.no === "string" ? quote.no : null,
      total: quote.total == null ? null : Number(quote.total),
      monthly: quote.monthly == null ? null : Number(quote.monthly),
    },
    appendix: await appendixFor(admin, snapshot),
    signatures: publicSignatures,
    comments: ((comments || []) as PublicComment[]),
    pdfUrl,
    pdfSha256: archived?.pdf_sha256 || null,
    invoicePdfUrl,
    receiptPdfUrl,
    signedMethod: typeof quote.signed_method === "string" ? quote.signed_method : null,
    signedUploadDocId: typeof quote.signed_upload_doc_id === "string" ? quote.signed_upload_doc_id : null,
  });
}

async function snapshotPayload(
  admin: SupabaseClient,
  kind: QuoteKind,
  quoteId: string,
  version: number,
  status: string,
): Promise<unknown | null> {
  if (status !== "customer_signed" && status !== "completed" && status !== "superseded") return null;
  const { data } = await admin
    .from("quote_versions")
    .select("payload_snapshot, created_at")
    .eq("quote_kind", kind)
    .eq("quote_id", quoteId)
    .eq("version", version)
    .eq("status_at_version", "customer_signed")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return data?.payload_snapshot ?? null;
}

async function recipientEmails(admin: SupabaseClient, quote: QuoteRow, share: ShareRow | null): Promise<string[]> {
  const emails = new Set<string>();
  const pm = text(quote.pm, 120);
  if (pm) {
    const { data } = await admin.from("staffs").select("work_email, display_name").ilike("display_name", pm).limit(5);
    for (const row of (data || []) as Array<{ work_email: string | null }>) {
      if (row.work_email) emails.add(row.work_email.trim());
    }
  }
  if (share?.created_by) {
    const { data } = await admin.from("users").select("email").eq("id", share.created_by).maybeSingle();
    const email = (data as { email?: string | null } | null)?.email;
    if (email) emails.add(email.trim());
  }
  return [...emails].filter((email) => email.includes("@"));
}

async function notify(
  admin: SupabaseClient,
  event: QuoteMailEvent,
  quote: QuoteRow,
  kind: QuoteKind,
  share: ShareRow | null,
  origin: string,
  extra?: string,
  toCustomer = false,
) {
  const quoteNo = text(quote.quote_no || quote.no, 80);
  const title = text(quote.title, 160);
  const customerName = text(quote.customer_name || quote.client, 160);
  const link = share ? viewLink(origin, share.token) : "";
  const mail = buildQuoteEsignEmail({ event, quoteNo, title, customerName, linkUrl: link || origin, extra, kind });
  const notificationId = event === "customer_signed"
    ? "quote-customer-signed"
    : event === "declined"
      ? "quote-declined"
      : event === "comment"
        ? "quote-comment"
        : event === "expiring"
          ? "quote-share-expiring"
          : event === "completed"
            ? "quote-completed"
            : "quote-voided";
  const dynamicTo = toCustomer
    ? [share?.customer_email || ""].filter((email) => email.includes("@"))
    : await recipientEmails(admin, quote, share);
  const targets = await resolveLiveNotificationTargets(admin, notificationId, dynamicTo);
  if (targets.skip) {
    await logEvent(admin, kind, quote.id, "notify_skipped", "system", { event, reason: targets.reason || "no_recipient" });
    return;
  }
  try {
    await sendResendEmail({
      to: targets.to,
      cc: targets.cc,
      bcc: targets.bcc,
      subject: mail.subject,
      html: mail.html,
      idempotencyKey: `quote-${event}-${quote.id}-${Date.now()}`,
    });
  } catch (error) {
    await logEvent(admin, kind, quote.id, "notify_failed", "system", {
      event,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/** 香港時區的 YYYY-MM-DD；帶入 ISO 時間就以該時間為準，否則用現在。 */
function hkDate(iso?: string | null): string {
  const parsed = iso ? new Date(iso) : new Date();
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  return new Date(base.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * 報價狀態回寫 Pitching 漏斗。
 * 只前進：initial 才推 following_up；confirmed 只補 signed_date，不改更早的階段；
 * closed 是人工結束的紀錄，任何自動回寫都不碰。
 */
async function syncPitchingStage(
  admin: SupabaseClient,
  projectId: string | null | undefined,
  quoteStatus: string | null | undefined,
  signedOn?: string | null,
) {
  if (!projectId) return null;
  const status = normalizeQuoteStatus(quoteStatus);
  const target =
    status === "sent" || status === "revision"
      ? "following_up"
      : countsTowardQuoteRevenue(status)
        ? "confirmed"
        : null;
  if (!target) return null;
  const { data: project, error } = await admin
    .from("quotation_client_project")
    .select("id, status, signed_date")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !project) return null;
  const current = text((project as { status?: unknown }).status, 20) || "initial";
  if (current === "closed") return null;
  if (target === "following_up" && current !== "initial") return null;
  const patch: Record<string, unknown> = {};
  if (target === "confirmed" && current !== "confirmed") patch.status = "confirmed";
  if (target === "following_up") patch.status = "following_up";
  const existingSigned = text((project as { signed_date?: unknown }).signed_date, 40);
  if (target === "confirmed" && !existingSigned) patch.signed_date = hkDate(signedOn);
  if (Object.keys(patch).length === 0) return null;
  patch.updated_at = new Date().toISOString();
  const { error: updateError } = await admin
    .from("quotation_client_project")
    .update(patch)
    .eq("id", projectId);
  if (updateError) fail(500, "db_error", updateError.message);
  return { project_id: projectId, from: current, to: patch.status ?? current };
}

async function syncLinkedProject(admin: SupabaseClient, projectId: string | null | undefined, actor: string) {
  if (!projectId) return null;
  const { data: project, error } = await admin
    .from("quotation_client_project")
    .select("id, status, estimated_income, estimated_expenses, display_name, client_name")
    .eq("id", projectId)
    .maybeSingle();
  if (error || !project) return null;
  const { data: events } = await admin
    .from("event_quotes")
    .select("id, status, version, currency, quote_no, payload, quote_date, customer_name, title")
    .eq("project_id", projectId);
  const { data: webs } = await admin
    .from("web_quotes")
    .select("id, status, version, no, total, monthly, payload, quote_date, client")
    .eq("project_id", projectId);
  const lines = [
    ...((events || []) as QuoteRow[]).map((row) => syncLineFromStoredQuote({ ...row, kind: "event", payload: row.payload })),
    ...((webs || []) as QuoteRow[]).map((row) => syncLineFromStoredQuote({ ...row, kind: "web", payload: row.payload })),
  ];
  const current = project as {
    estimated_income: number | null;
    estimated_expenses: unknown;
    status: string;
    display_name: string | null;
    client_name: string | null;
  };
  const expenses = Array.isArray(current.estimated_expenses) ? current.estimated_expenses : [];
  const synced = syncQuoteBudget({
    currentIncome: current.estimated_income == null ? null : Number(current.estimated_income),
    expenses: expenses as never,
    quotes: lines,
  });
  const { error: updateError } = await admin
    .from("quotation_client_project")
    .update({
      estimated_income: synced.estimatedIncome,
      estimated_expenses: synced.estimatedExpenses,
      updated_at: new Date().toISOString(),
    })
    .eq("id", projectId);
  if (updateError) fail(500, "db_error", updateError.message);
  return { project: current, synced, actor };
}

async function archivePdf(
  admin: SupabaseClient,
  quote: QuoteRow,
  kind: QuoteKind,
  pdfPath: string,
  actor: string,
  options: { skipIfActive?: boolean; sinceIso?: string | null } = {},
): Promise<{ archived: boolean; error?: string }> {
  const projectId = quote.project_id;
  if (!projectId) return { archived: false, error: "project_missing" };
  const { data: project, error: projectError } = await admin
    .from("quotation_client_project")
    .select("id, status, display_name, client_name")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) return { archived: false, error: `project_query_failed: ${projectError.message}` };
  const row = project as { status?: string; display_name?: string | null; client_name?: string | null } | null;
  if (!row) return { archived: false, error: "project_not_found" };
  if (kind === "acceptance") {
    // 驗收單可能發生在專案已結案之後，confirmed / closed 都允許歸檔。
    if (row.status !== "confirmed" && row.status !== "closed") {
      return { archived: false, error: `project_status_not_eligible: ${row.status || "unknown"}` };
    }
  } else if (row.status !== "confirmed") {
    return { archived: false, error: `project_status_not_eligible: ${row.status || "unknown"}` };
  }
  const downloaded = await admin.storage.from(SIGNATURE_BUCKET).download(pdfPath);
  if (downloaded.error || !downloaded.data) {
    return { archived: false, error: `pdf_download_failed: ${downloaded.error?.message || "empty"}` };
  }
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const customer = text(quote.customer_name || quote.client || row.client_name, 80);
  const projectName = text(row.display_name || quote.title, 80);
  const fileName = stampedQuoteFileName(kind, customer, projectName);
  const prefix = kind === "event" ? "BWLQuote" : kind === "acceptance" ? "BWTAcceptance" : "BWTQuote";
  const { data: existing, error: existingError } = await admin
    .from("quotation_docs")
    .select("id, file_name, created_at, storage_path")
    .eq("quotation_client_project_id", projectId)
    .ilike("file_name", `%${prefix}%`);
  if (existingError) return { archived: false, error: `existing_docs_query_failed: ${existingError.message}` };
  const existingDocs = (existing || []) as Array<{
    id: string;
    file_name: string | null;
    created_at?: string | null;
    storage_path?: string | null;
  }>;
  // 驗收單檔名依計劃書不含編號；用 storage_path 的 acceptance_no 目錄區分同一專案的不同驗收單，
  // 避免第二張驗收單歸檔時把第一張標成歷史版本。
  const acceptanceFolder =
    kind === "acceptance"
      ? text(quote.acceptance_no || quote.quote_no, 80).replace(/[^A-Za-z0-9._-]+/g, "_") || "acceptance"
      : "";
  const acceptanceMarker = kind === "acceptance" ? `/acceptance-esign/${acceptanceFolder}/` : "";
  const relevantDocs =
    kind === "acceptance"
      ? existingDocs.filter((doc) => (doc.storage_path || "").includes(acceptanceMarker))
      : existingDocs;
  const supersedeStampedDocs = async (keepId: string): Promise<string | null> => {
    for (const doc of relevantDocs) {
      const name = doc.file_name || "";
      if (doc.id === keepId || !name.includes("(stamped).pdf")) continue;
      const { error: supersedeError } = await admin.from("quotation_docs").update({
        file_name: markSupersededFileName(name),
        updated_at: new Date().toISOString(),
      }).eq("id", doc.id);
      if (supersedeError) return supersedeError.message;
    }
    return null;
  };
  // 補章重試：只有「這個版本完成之後才建立的現行檔案」才算已歸檔；
  // 上一版留下的同名 active 文件不能當成新版本已歸檔。
  if (options.skipIfActive) {
    const active = findActiveArchiveDoc(relevantDocs, fileName, options.sinceIso);
    if (active) {
      const supersedeError = await supersedeStampedDocs(active.id);
      if (supersedeError) return { archived: false, error: `supersede_failed: ${supersedeError}` };
      return { archived: true };
    }
  }
  const storageFolder = kind === "acceptance" ? "acceptance-esign" : "quote-esign";
  const storagePath =
    kind === "acceptance"
      ? `${projectId}/${storageFolder}/${acceptanceFolder}/${crypto.randomUUID()}/${fileName}`
      : `${projectId}/${storageFolder}/${crypto.randomUUID()}/${fileName}`;
  const uploaded = await admin.storage.from(DOCS_BUCKET).upload(storagePath, bytes, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (uploaded.error) return { archived: false, error: `storage_upload_failed: ${uploaded.error.message}` };
  const publicUrl = admin.storage.from(DOCS_BUCKET).getPublicUrl(storagePath).data.publicUrl;
  const quoteDate = text(quote.quote_date, 10);
  const inserted = await admin
    .from("quotation_docs")
    .insert({
      quotation_client_project_id: projectId,
      doc_type: kind === "acceptance" ? ACCEPTANCE_DOC_TYPE_ID : SIGNED_DOC_TYPE,
      file_name: fileName,
      file_url: publicUrl,
      storage_path: storagePath,
      document_date: new Date().toISOString().slice(0, 10),
      expiry_date: kind === "acceptance" ? null : addDaysIsoDate(quoteDate, 30),
      file_size: bytes.byteLength,
      mime_type: "application/pdf",
      created_by: actor,
      updated_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    await admin.storage.from(DOCS_BUCKET).remove([storagePath]);
    return { archived: false, error: `doc_insert_failed: ${inserted.error?.message || "no_row"}` };
  }
  const insertedId = (inserted.data as { id: string }).id;
  // 新檔確定入庫後，才把舊的已簽版本標成歷史版本；中途失敗不會留下「只有舊檔被改名」的狀態。
  const supersedeError = await supersedeStampedDocs(insertedId);
  if (supersedeError) return { archived: false, error: `supersede_failed: ${supersedeError}` };
  return { archived: true };
}

async function hashStoredPdf(admin: SupabaseClient, path: string): Promise<{ hash: string; bytes: Uint8Array }> {
  const downloaded = await admin.storage.from(SIGNATURE_BUCKET).download(path);
  if (downloaded.error || !downloaded.data) fail(400, "pdf_missing", "找不到已上傳的 PDF");
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  return { hash: await sha256Hex(bytes), bytes };
}

Deno.serve(async (req) => {
  const blocked = guardMethod(req);
  if (blocked) return blocked;
  try {
    const body = await readBody<Record<string, unknown>>(req);
    const action = text(body.action, 40);
    const admin = serviceClient();
    if (!action || action === "ping") return okJson({ ready: true });

    if (action === "get") return okJson(await handleGet(admin, body));
    if (action === "comment") return okJson(await handleComment(admin, body));
    if (action === "decline") return okJson(await handleDecline(admin, body));
    if (action === "request_upload_url") return okJson(await handleUploadUrl(admin, body));
    if (action === "sign") return okJson(await handleSign(admin, req, body));
    if (action === "commit_customer_pdf") return okJson(await handleCommitPdf(admin, body, "customer_signed"));
    if (action === "remind_expiring") return okJson(await handleRemind(req, admin, body));

    const actorResult = await requireActor(req);
    if (actorResult.response || !actorResult.actor) return actorResult.response || failJson(401, "invalid_session", "需要登入");
    const actor = actorResult.actor;
    if (action === "staff_context") return okJson(await handleStaffContext(admin, body));
    if (action === "staff_send") return okJson(await handleSend(admin, actor, body));
    if (action === "staff_revoke") return okJson(await handleRevoke(admin, actor, body));
    if (action === "staff_extend") return okJson(await handleExtend(admin, actor, body));
    if (action === "staff_new_version") return okJson(await handleNewVersion(admin, actor, body));
    if (action === "staff_void") return okJson(await handleVoid(admin, actor, req, body));
    if (action === "staff_comment") return okJson(await handleStaffComment(admin, actor, body));
    if (action === "staff_mark_read") return okJson(await handleMarkRead(admin, body));
    if (action === "staff_link_project") return okJson(await handleLink(admin, actor, body));
    if (action === "staff_upload_url") return okJson(await handleStaffUpload(admin, body));
    if (action === "staff_document_upload_url") return okJson(await handleStaffDocumentUploadUrl(admin, body));
    if (action === "staff_commit_document_pdf") return okJson(await handleStaffCommitDocumentPdf(admin, actor, body));
    if (action === "staff_attach_signed_upload") return okJson(await handleAttachSignedUpload(admin, actor, body));
    if (action === "staff_counter_sign") return okJson(await handleCounterSign(admin, actor, body));
    if (action === "staff_convert_invoice" || action === "staff_convert_receipt") {
      return okJson(await handleStaffConvert(admin, actor, body, action === "staff_convert_receipt" ? "receipt" : "invoice"));
    }
    if (action === "staff_signed_pdf") return okJson(await handleSignedPdf(admin, body));
    return failJson(400, "invalid_action", "不支援的動作");
  } catch (error) {
    if (error instanceof QuoteHttpError) return failJson(error.status, error.code, error.message);
    const message = error instanceof Error ? error.message : "報價服務暫時未能處理";
    return failJson(500, "quote_public_failed", message);
  }
});

async function openShare(admin: SupabaseClient, body: Record<string, unknown>) {
  const token = text(body.token, 80);
  if (!/^[0-9a-f]{32}$/i.test(token)) fail(404, "link_invalid", LINK_REVOKED_TEXT);
  const share = await loadShare(admin, token);
  assertShareOpen(share);
  const quote = await readQuote(admin, share.quote_kind, share.quote_id);
  if (normalizeQuoteStatus(quote.status) === "voided") fail(404, "link_void", LINK_VOID_TEXT);
  return { share, quote };
}

async function handleGet(admin: SupabaseClient, body: Record<string, unknown>) {
  const { share, quote } = await openShare(admin, body);
  if (body.count_view !== false) {
    await admin
      .from("quote_shares")
      .update({
        view_count: Number(share.view_count || 0) + 1,
        last_viewed_at: new Date().toISOString(),
      })
      .eq("id", share.id);
    await logEvent(admin, share.quote_kind, quote.id, "view", "customer", {});
  }
  return dtoFor(admin, quote, share.quote_kind, share);
}

async function handleComment(admin: SupabaseClient, body: Record<string, unknown>) {
  const { share, quote } = await openShare(admin, body);
  const message = text(body.body, 4000);
  if (!message) fail(400, "invalid_comment", "請輸入留言");
  const author = text(body.author_name, 80) || "客戶";
  const itemRef = text(body.item_ref, 40) || null;
  const { error } = await admin.from("quote_comments").insert({
    quote_kind: share.quote_kind,
    quote_id: quote.id,
    author_side: "customer",
    author_name: author,
    body: message,
    item_ref: itemRef,
  });
  if (error) fail(500, "db_error", error.message);
  if (body.request_revision === true && normalizeQuoteStatus(quote.status) === "sent") {
    await patchQuote(admin, share.quote_kind, quote.id, { status: "revision" });
    quote.status = "revision";
  }
  await logEvent(admin, share.quote_kind, quote.id, "comment", author, { item_ref: itemRef });
  await notify(admin, "comment", quote, share.quote_kind, share, safeOrigin(body.origin), message);
  return dtoFor(admin, quote, share.quote_kind, share);
}

async function handleDecline(admin: SupabaseClient, body: Record<string, unknown>) {
  const { share, quote } = await openShare(admin, body);
  const status = normalizeQuoteStatus(quote.status);
  if (status === "declined") return dtoFor(admin, quote, share.quote_kind, share);
  if (status !== "sent" && status !== "revision") fail(409, "invalid_state", "這份報價現在不能拒絕");
  const reason = text(body.reason, 80);
  if (!reason) fail(400, "invalid_reason", "請選擇拒絕原因");
  const note = text(body.note, 2000);
  const declined = [reason, note].filter(Boolean).join("\n");
  await patchQuote(admin, share.quote_kind, quote.id, { status: "declined", declined_reason: declined });
  quote.status = "declined";
  await logEvent(admin, share.quote_kind, quote.id, "decline", "customer", { reason, note });
  await notify(admin, "declined", quote, share.quote_kind, share, safeOrigin(body.origin), declined);
  return dtoFor(admin, quote, share.quote_kind, share);
}

async function handleUploadUrl(admin: SupabaseClient, body: Record<string, unknown>) {
  const { share, quote } = await openShare(admin, body);
  const kind = text(body.kind, 20);
  const mime = text(body.mime, 40).toLowerCase();
  const size = Number(body.size);
  if (!Number.isFinite(size) || size <= 0) fail(400, "invalid_file", "檔案大小不正確");
  if (kind === "pdf") {
    if (normalizeQuoteStatus(quote.status) !== "customer_signed") fail(409, "invalid_state", "尚未完成客戶簽署");
    if (mime !== "application/pdf") fail(400, "invalid_file", "只接受 PDF");
    if (size > 20 * 1024 * 1024) fail(400, "invalid_file", "PDF 超過 20MB");
    const path = `pdf/${quote.id}/v${Number(quote.version) || 1}-customer.pdf`;
    return uploadTicket(admin, path);
  }
  if (kind !== "signature" && kind !== "stamp") fail(400, "invalid_file", "不支援的上傳類型");
  if (!IMAGE_MIME.has(mime)) fail(400, "invalid_file", "只接受 PNG、JPG 或 WEBP");
  if (size > SIGNATURE_MAX_BYTES) fail(400, "invalid_file", "簽名圖片超過 5MB");
  const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `sig/${share.token}/${crypto.randomUUID()}.${extension}`;
  return uploadTicket(admin, path);
}

async function uploadTicket(admin: SupabaseClient, path: string) {
  const { data, error } = await admin.storage.from(SIGNATURE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) fail(500, "upload_url_failed", error?.message || "未能建立上傳連結");
  return { path, token: data.token, signedUrl: data.signedUrl };
}

async function handleSign(admin: SupabaseClient, req: Request, body: Record<string, unknown>) {
  const { share, quote } = await openShare(admin, body);
  const version = Number(quote.version) || 1;
  const kind = share.quote_kind;
  const { data: existing } = await admin
    .from("quote_signatures")
    .select("id, signer_name, signer_title, signed_at")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .eq("version", version)
    .eq("side", "customer")
    .maybeSingle();
  if (existing || normalizeQuoteStatus(quote.status) === "customer_signed" || normalizeQuoteStatus(quote.status) === "completed") {
    return dtoFor(admin, quote, kind, share);
  }
  if (normalizeQuoteStatus(quote.status) !== "sent") fail(409, "invalid_state", "這份報價現在不能簽署");
  if (body.agreed !== true) fail(400, "agreement_required", "請勾選同意條款");
  // 驗收單：客戶必須逐項勾選全部交付項目；簽署快照保存勾選結果供留檔 PDF 顯示 [✓]。
  let signSnapshot: unknown = quote.payload || {};
  let acceptedIndices: number[] | null = null;
  if (kind === "acceptance") {
    const payloadRecord =
      quote.payload && typeof quote.payload === "object" && !Array.isArray(quote.payload)
        ? (quote.payload as Record<string, unknown>)
        : {};
    const rawItems = Array.isArray(payloadRecord.items) ? (payloadRecord.items as unknown[]) : [];
    const items = rawItems.map((item) =>
      item && typeof item === "object" && !Array.isArray(item) ? (item as Record<string, unknown>) : {}
    );
    if (!items.length) fail(409, "acceptance_items_missing", "驗收單沒有可確認的交付項目");
    if (!Array.isArray(body.accepted_indices)) {
      fail(400, "acceptance_items_required", "請先逐項確認全部交付項目，如有未完成項請按「留言」回饋");
    }
    const requested = (body.accepted_indices as unknown[]).map((value) => Number(value));
    const unique = [...new Set(requested)].filter(
      (value) => Number.isInteger(value) && value >= 0 && value < items.length,
    ).sort((a, b) => a - b);
    if (unique.length !== items.length || requested.length !== items.length) {
      fail(400, "acceptance_items_incomplete", "請先逐項確認全部交付項目，如有未完成項請按「留言」回饋");
    }
    acceptedIndices = unique;
    const acceptedSet = new Set(unique);
    signSnapshot = {
      ...payloadRecord,
      items: items.map((item, index) => ({ ...item, accepted: acceptedSet.has(index) })),
    };
  }
  const signerName = text(body.signer_name, 80);
  const signerTitle = text(body.signer_title, 80);
  if (!signerName || !signerTitle) fail(400, "invalid_signer", "請填寫姓名與職位");
  const method = text(body.method, 20);
  if (method !== "draw" && method !== "upload") fail(400, "invalid_method", "請選擇手寫或上傳印章");
  const imagePath = text(body.image_path, 500);
  if (!imagePath.startsWith(`sig/${share.token}/`)) fail(400, "invalid_file", "簽名檔路徑不正確");
  const downloaded = await admin.storage.from(SIGNATURE_BUCKET).download(imagePath);
  if (downloaded.error || !downloaded.data) fail(400, "invalid_file", "簽名檔尚未上傳");
  if (downloaded.data.size > SIGNATURE_MAX_BYTES) fail(400, "invalid_file", "簽名圖片超過 5MB");
  const signedAt = new Date().toISOString();
  const { error } = await admin.from("quote_signatures").insert({
    quote_kind: kind,
    quote_id: quote.id,
    version,
    side: "customer",
    signer_name: signerName,
    signer_title: signerTitle,
    method,
    image_path: imagePath,
    signed_at: signedAt,
    ip: clientIp(req),
    user_agent: text(req.headers.get("user-agent"), 400),
  });
  if (error) {
    if (/duplicate key/i.test(error.message)) return dtoFor(admin, quote, kind, share);
    fail(500, "db_error", error.message);
  }
  await admin.from("quote_versions").insert({
    quote_kind: kind,
    quote_id: quote.id,
    version,
    payload_snapshot: signSnapshot,
    status_at_version: "customer_signed",
  });
  await patchQuote(admin, kind, quote.id, { status: "customer_signed" });
  quote.status = "customer_signed";
  await logEvent(admin, kind, quote.id, "sign", signerName, {
    method,
    version,
    ...(acceptedIndices ? { accepted_indices: acceptedIndices } : {}),
  });
  await notify(admin, "customer_signed", quote, kind, share, safeOrigin(body.origin));
  // 驗收單不改 Pitching 階段、不改專案狀態、不觸發財務同步。
  if (quote.project_id && kind !== "acceptance") {
    await syncPitchingStage(admin, quote.project_id, "customer_signed", signedAt);
    await syncLinkedProject(admin, quote.project_id, signerName);
  }
  return dtoFor(admin, quote, kind, share);
}

async function handleCommitPdf(admin: SupabaseClient, body: Record<string, unknown>, status: "customer_signed" | "completed") {
  const { share, quote } = await openShare(admin, body);
  if (normalizeQuoteStatus(quote.status) !== "customer_signed" && status === "customer_signed") {
    fail(409, "invalid_state", "尚未完成客戶簽署");
  }
  const path = text(body.path, 500);
  const expected = `pdf/${quote.id}/v${Number(quote.version) || 1}-customer.pdf`;
  if (path !== expected) fail(400, "invalid_file", "PDF 路徑不正確");
  const { hash } = await hashStoredPdf(admin, path);
  await admin.from("quote_versions").insert({
    quote_kind: share.quote_kind,
    quote_id: quote.id,
    version: Number(quote.version) || 1,
    payload_snapshot: quote.payload || {},
    pdf_path: path,
    pdf_sha256: hash,
    status_at_version: status,
  });
  return { pdf_sha256: hash };
}

async function handleStaffConvert(
  admin: SupabaseClient,
  actor: ContentActor,
  body: Record<string, unknown>,
  docKind: "invoice" | "receipt",
) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  if (kind === "acceptance") fail(409, "invalid_state", "驗收單不支援開立發票或收據");
  const status = normalizeQuoteStatus(quote.status);
  if (!invoiceUnlocked(status, quote.invoice_trigger)) fail(409, "invoice_locked", "尚未到達可開立文件的狀態");
  const column = docKind === "invoice" ? "invoice_no" : "receipt_no";
  const current = text(quote[column], 40);
  if (current) return { [column]: current, doc_type: docKind };
  const { data, error } = await admin.rpc("next_quote_doc_no", { p_kind: docKind });
  if (error || typeof data !== "string") fail(500, "number_failed", error?.message || "取號失敗");
  await patchQuote(admin, kind, quote.id, { [column]: data });
  await logEvent(admin, kind, quote.id, "convert", actor.displayName || "staff", { doc_type: docKind, number: data });
  return { [column]: data, doc_type: docKind };
}

function requireKind(body: Record<string, unknown>): QuoteKind {
  if (!isQuoteKind(body.kind)) fail(400, "invalid_kind", "報價類型不正確");
  return body.kind;
}

function requireId(body: Record<string, unknown>): string {
  const id = text(body.quote_id, 80);
  if (!/^[0-9a-f-]{36}$/i.test(id)) fail(400, "invalid_id", "報價單 ID 不正確");
  return id;
}

async function handleStaffContext(admin: SupabaseClient, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  const share = await activeShare(admin, kind, quote.id);
  let signedUploadDoc: {
    id: string;
    file_name: string;
    file_url: string;
    document_date: string | null;
  } | null = null;
  if (kind === "acceptance" && typeof quote.signed_upload_doc_id === "string" && quote.signed_upload_doc_id) {
    const { data: doc } = await admin
      .from("quotation_docs")
      .select("id, file_name, file_url, document_date")
      .eq("id", quote.signed_upload_doc_id)
      .maybeSingle();
    if (doc) {
      const row = doc as { id: string; file_name: string | null; file_url: string | null; document_date: string | null };
      signedUploadDoc = {
        id: row.id,
        file_name: row.file_name || "",
        file_url: row.file_url || "",
        document_date: row.document_date || null,
      };
    }
  }
  return {
    quote: {
      status: normalizeQuoteStatus(quote.status),
      version: Number(quote.version) || 1,
      quote_no: quote.quote_no || quote.no || "",
      project_id: quote.project_id || null,
      invoice_no: quote.invoice_no || null,
      receipt_no: quote.receipt_no || null,
      invoice_trigger: quote.invoice_trigger || "on_completed",
      declined_reason: text((quote as { declined_reason?: string }).declined_reason, 2000),
      signed_method: quote.signed_method === "offline_upload" ? "offline_upload" : "online",
      signed_upload_doc_id: typeof quote.signed_upload_doc_id === "string" ? quote.signed_upload_doc_id : null,
    },
    share: share
      ? {
          token: share.token,
          expires_at: share.expires_at,
          customer_email: share.customer_email,
          view_count: share.view_count,
        }
      : null,
    dto: await dtoFor(admin, quote, kind, share),
    signed_upload_doc: signedUploadDoc,
  };
}

async function handleSend(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  if (normalizeQuoteStatus(quote.status) !== "draft") fail(409, "invalid_state", "只有草稿可以發送");
  if (!isQuoteProjectLinked(quote.project_id)) fail(409, "project_required", "請先關聯客戶項目再發送");
  if (kind === "acceptance") {
    const { data: linkedProject, error: projectError } = await admin
      .from("quotation_client_project")
      .select("id, status, project_type_id, project_types")
      .eq("id", quote.project_id)
      .maybeSingle();
    if (projectError) fail(500, "db_error", projectError.message);
    const projectRow = linkedProject as {
      status?: string | null;
      project_type_id?: string | null;
      project_types?: unknown;
    } | null;
    const projectStatus = projectRow?.status;
    if (projectStatus !== "confirmed" && projectStatus !== "closed") {
      fail(409, "invalid_state", "驗收單只適用於已確認或已結案的開發項目");
    }
    const legacyRefs = Array.isArray(projectRow?.project_types)
      ? projectRow.project_types.filter((ref): ref is string => typeof ref === "string" && ref.trim().length > 0)
      : [];
    const typeRefs = [
      ...new Set(
        [projectRow?.project_type_id || "", ...legacyRefs]
          .map((ref) => text(ref, 80))
          .filter(Boolean),
      ),
    ];
    if (typeRefs.length) {
      let isSystemDev = false;
      for (const typeRef of typeRefs) {
        const isUuid = /^[0-9a-f-]{36}$/i.test(typeRef);
        const typeQuery = isUuid
          ? admin.from("quotation_project_types").select("section, code").eq("id", typeRef)
          : admin.from("quotation_project_types").select("section, code").eq("code", typeRef);
        const { data: typeRow, error: typeError } = await typeQuery.maybeSingle();
        if (typeError) fail(500, "db_error", typeError.message);
        if (isSystemDevProjectType(typeRow as { section?: string | null; code?: string | null } | null)) {
          isSystemDev = true;
          break;
        }
      }
      if (!isSystemDev) fail(409, "invalid_state", "驗收單只適用於開發項目（system-dev）");
    }
  }
  const email = text(body.customer_email, 160);
  let share = await activeShare(admin, kind, quote.id);
  if (!share) {
    const { data, error } = await admin
      .from("quote_shares")
      .insert({
        quote_kind: kind,
        quote_id: quote.id,
        customer_email: email || null,
        created_by: actor.userId,
      })
      .select("*")
      .single();
    if (error || !data) fail(500, "db_error", error?.message || "未能建立連結");
    share = data as ShareRow;
  } else if (email) {
    await admin.from("quote_shares").update({ customer_email: email }).eq("id", share.id);
    share.customer_email = email;
  }
  await patchQuote(admin, kind, quote.id, { status: "sent" });
  if (kind !== "acceptance") await syncPitchingStage(admin, quote.project_id, "sent");
  await logEvent(admin, kind, quote.id, "send", actor.displayName || actor.email || "staff", { token: share.token });
  return { token: share.token, expires_at: share.expires_at };
}

async function handleRevoke(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quoteId = requireId(body);
  const share = await activeShare(admin, kind, quoteId);
  if (!share) fail(404, "link_invalid", "沒有可撤銷的連結");
  await admin.from("quote_shares").update({ revoked_at: new Date().toISOString() }).eq("id", share.id);
  await logEvent(admin, kind, quoteId, "revoke", actor.displayName || "staff", {});
  return { revoked: true };
}

async function handleExtend(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quoteId = requireId(body);
  const share = await activeShare(admin, kind, quoteId);
  if (!share) fail(404, "link_invalid", "沒有可延期的連結");
  const days = Math.min(90, Math.max(1, Math.floor(Number(body.days) || 14)));
  const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  await admin.from("quote_shares").update({ expires_at: expires, expiry_reminded_at: null }).eq("id", share.id);
  await logEvent(admin, kind, quoteId, "extend", actor.displayName || "staff", { days });
  return { expires_at: expires };
}

async function handleNewVersion(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  const status = normalizeQuoteStatus(quote.status);
  if (status === "draft" || status === "superseded") fail(409, "invalid_state", "這份報價不用另建版本");
  if (!isQuoteProjectLinked(quote.project_id)) fail(409, "project_required", "請先關聯客戶項目再建立新版本");
  const version = (Number(quote.version) || 1) + 1;
  const inserted = kind === "event"
    ? {
        customer_name: quote.customer_name || "",
        phone: (quote as { phone?: string }).phone || "",
        quote_date: quote.quote_date || "",
        pm: quote.pm || "",
        title: quote.title || "",
        event_date: (quote as { event_date?: string }).event_date || "",
        event_venue: (quote as { event_venue?: string }).event_venue || "",
        currency: quote.currency === "CNY" ? "CNY" : "HKD",
        payload: quote.payload || {},
        status: "draft",
        version,
        supersedes_id: quote.id,
        project_id: quote.project_id,
        invoice_trigger: quote.invoice_trigger || "on_completed",
        quote_no: quote.quote_no,
      }
    : kind === "acceptance"
      ? {
        acceptance_no: quote.acceptance_no || quote.quote_no || "",
        project_id: quote.project_id,
        source_quote_id: quote.source_quote_id || null,
        source_quote_no: quote.source_quote_no || null,
        client: quote.client || "",
        title: quote.title || "",
        delivery_date: quote.delivery_date || null,
        show_amount: quote.show_amount === true,
        payload: quote.payload || {},
        status: "draft",
        version,
        supersedes_id: quote.id,
      }
    : {
        no: quote.no,
        client: quote.client || "",
        type: (quote as { type?: string }).type || "custom",
        total: quote.total || 0,
        monthly: quote.monthly || 0,
        quote_date: quote.quote_date || "",
        payload: quote.payload || {},
        status: "draft",
        version,
        supersedes_id: quote.id,
        project_id: quote.project_id,
        invoice_trigger: quote.invoice_trigger || "on_completed",
      };
  const { data, error } = await admin.from(tableFor(kind)).insert(inserted).select("id").single();
  if (error || !data) fail(500, "db_error", error?.message || "未能建立新版本");
  const nextId = (data as { id: string }).id;
  const { data: previousComments } = await admin
    .from("quote_comments")
    .select("author_side, author_name, body, item_ref, read_at, created_at")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id);
  const commentRows = (previousComments || []) as Array<Record<string, unknown>>;
  if (commentRows.length) {
    const copied = await admin.from("quote_comments").insert(commentRows.map((row) => ({
      quote_kind: kind,
      quote_id: nextId,
      author_side: row.author_side,
      author_name: row.author_name,
      body: row.body,
      item_ref: row.item_ref,
      read_at: row.read_at,
      created_at: row.created_at,
    })));
    if (copied.error) fail(500, "db_error", copied.error.message);
  }
  await patchQuote(admin, kind, quote.id, { status: "superseded" });
  if (status === "sent" || status === "revision" || status === "declined") {
    await admin
      .from("quote_shares")
      .update({ quote_id: nextId })
      .eq("quote_kind", kind)
      .eq("quote_id", quote.id)
      .is("revoked_at", null);
    await logEvent(admin, kind, nextId, "resend", actor.displayName || "staff", {
      from: quote.id,
    });
  }
  await logEvent(admin, kind, quote.id, "supersede", actor.displayName || "staff", { next_id: nextId });
  if (kind !== "acceptance" && countsTowardQuoteRevenue(status) && quote.project_id) {
    await syncLinkedProject(admin, quote.project_id, actor.displayName || "staff");
  }
  return { id: nextId, version };
}

async function handleVoid(admin: SupabaseClient, actor: ContentActor, req: Request, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  const status = normalizeQuoteStatus(quote.status);
  if (status === "voided" || status === "superseded" || status === "draft") {
    fail(409, "invalid_state", "這份報價不能作廢");
  }
  const reason = text(body.reason, 2000);
  if (!reason) fail(400, "invalid_reason", "請填寫作廢原因");
  await patchQuote(admin, kind, quote.id, { status: "voided", declined_reason: reason });
  await admin
    .from("quote_shares")
    .update({ revoked_at: new Date().toISOString() })
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .is("revoked_at", null);
  const share = await loadLatestShare(admin, kind, quote.id);
  await logEvent(admin, kind, quote.id, "void", actor.displayName || "staff", { reason });
  if (share?.customer_email) {
    await notify(admin, "voided", { ...quote, status: "voided" }, kind, share, safeOrigin(body.origin), `報價單已作廢：${reason}`, true);
  }
  if (kind !== "acceptance" && countsTowardQuoteRevenue(status) && quote.project_id) {
    await syncLinkedProject(admin, quote.project_id, actor.displayName || "staff");
  }
  return { status: "voided" };
}

async function loadLatestShare(admin: SupabaseClient, kind: QuoteKind, quoteId: string): Promise<ShareRow | null> {
  const { data } = await admin
    .from("quote_shares")
    .select("*")
    .eq("quote_kind", kind)
    .eq("quote_id", quoteId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as ShareRow | null) ?? null;
}

async function handleStaffComment(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quoteId = requireId(body);
  const message = text(body.body, 4000);
  if (!message) fail(400, "invalid_comment", "請輸入留言");
  const { error } = await admin.from("quote_comments").insert({
    quote_kind: kind,
    quote_id: quoteId,
    author_side: "staff",
    author_name: actor.displayName || actor.email || "同事",
    body: message,
    item_ref: text(body.item_ref, 40) || null,
    read_at: new Date().toISOString(),
  });
  if (error) fail(500, "db_error", error.message);
  await logEvent(admin, kind, quoteId, "comment", actor.displayName || "staff", {});
  return { saved: true };
}

async function handleMarkRead(admin: SupabaseClient, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quoteId = requireId(body);
  const { error } = await admin
    .from("quote_comments")
    .update({ read_at: new Date().toISOString() })
    .eq("quote_kind", kind)
    .eq("quote_id", quoteId)
    .eq("author_side", "customer")
    .is("read_at", null);
  if (error) fail(500, "db_error", error.message);
  return { read: true };
}

async function handleLink(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  if (kind === "acceptance") fail(409, "invalid_state", "驗收單不可更改關聯專案");
  const projectId = text(body.project_id, 80);
  if (!projectId) fail(400, "project_required", "請選擇客戶項目");
  const { data: linkedProject, error: projectError } = await admin
    .from("quotation_client_project")
    .select("id")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) fail(500, "db_error", projectError.message);
  if (!linkedProject) fail(404, "not_found", "找不到客戶項目");
  const previousProjectId = (quote.project_id || "").trim();
  await patchQuote(admin, kind, quote.id, { project_id: projectId });
  await logEvent(admin, kind, quote.id, "link", actor.displayName || "staff", {
    project_id: projectId,
    previous_project_id: previousProjectId || null,
  });
  if (kind !== "acceptance" && countsTowardQuoteRevenue(normalizeQuoteStatus(quote.status))) {
    await syncLinkedProject(admin, projectId, actor.displayName || "staff");
    if (previousProjectId && previousProjectId !== projectId) {
      await syncLinkedProject(admin, previousProjectId, actor.displayName || "staff");
    }
  }
  return { project_id: projectId };
}

async function handleStaffUpload(admin: SupabaseClient, body: Record<string, unknown>) {
  const quoteId = requireId(body);
  const quote = await readQuote(admin, requireKind(body), quoteId);
  if (normalizeQuoteStatus(quote.status) !== "customer_signed") fail(409, "invalid_state", "客戶尚未簽署");
  const path = `pdf/${quote.id}/v${Number(quote.version) || 1}-completed.pdf`;
  return uploadTicket(admin, path);
}

async function assertAcceptanceProjectEligible(admin: SupabaseClient, projectId: string | null | undefined) {
  if (!isQuoteProjectLinked(projectId)) fail(409, "project_required", "驗收單必須關聯客戶項目");
  const { data: linkedProject, error: projectError } = await admin
    .from("quotation_client_project")
    .select("id, status, project_type_id, project_types")
    .eq("id", projectId)
    .maybeSingle();
  if (projectError) fail(500, "db_error", projectError.message);
  if (!linkedProject) fail(404, "not_found", "找不到客戶項目");
  const projectRow = linkedProject as {
    id: string;
    status?: string | null;
    project_type_id?: string | null;
    project_types?: unknown;
  };
  if (projectRow.status !== "confirmed" && projectRow.status !== "closed") {
    fail(409, "invalid_state", "驗收單只適用於已確認或已結案的開發項目");
  }
  const legacyRefs = Array.isArray(projectRow.project_types)
    ? projectRow.project_types.filter((ref): ref is string => typeof ref === "string" && ref.trim().length > 0)
    : [];
  const typeRefs = [
    ...new Set(
      [projectRow.project_type_id || "", ...legacyRefs]
        .map((ref) => text(ref, 80))
        .filter(Boolean),
    ),
  ];
  if (!typeRefs.length) return;
  let isSystemDev = false;
  for (const typeRef of typeRefs) {
    const isUuid = /^[0-9a-f-]{36}$/i.test(typeRef);
    const typeQuery = isUuid
      ? admin.from("quotation_project_types").select("section, code").eq("id", typeRef)
      : admin.from("quotation_project_types").select("section, code").eq("code", typeRef);
    const { data: typeRow, error: typeError } = await typeQuery.maybeSingle();
    if (typeError) fail(500, "db_error", typeError.message);
    if (isSystemDevProjectType(typeRow as { section?: string | null; code?: string | null } | null)) {
      isSystemDev = true;
      break;
    }
  }
  if (!isSystemDev) fail(409, "invalid_state", "驗收單只適用於開發項目（system-dev）");
}

/**
 * 模式 B：綁定既有系統驗收單（draft / sent / revision）並回填客戶線下簽回件。
 * - 驗證 doc_id 屬於同一 project 且 doc_type 為驗收單文件類型。
 * - 更新 signed_upload_doc_id / signed_method = offline_upload / status = completed。
 * - 曾發送過的線上連結全部撤銷（revoked_at）；寫入 upload_signed 事件。
 * - 不改專案狀態、不開立發票、不觸發 Pitching 財務同步。
 */
async function handleAttachSignedUpload(
  admin: SupabaseClient,
  actor: ContentActor,
  body: Record<string, unknown>,
) {
  if (body.kind !== undefined && body.kind !== "acceptance") {
    fail(400, "invalid_kind", "只支援驗收單綁定線下簽回件");
  }
  const quote = await readQuote(admin, "acceptance", requireId(body));
  const status = normalizeQuoteStatus(quote.status);
  if (status !== "draft" && status !== "sent" && status !== "revision") {
    fail(409, "invalid_state", "只有草稿、已發送或待修改的驗收單可以綁定線下簽回件");
  }
  const docId = text(body.doc_id, 80);
  if (!/^[0-9a-f-]{36}$/i.test(docId)) fail(400, "invalid_doc", "簽回檔案 ID 不正確");
  const { data: doc, error: docError } = await admin
    .from("quotation_docs")
    .select("id, quotation_client_project_id, doc_type, file_name")
    .eq("id", docId)
    .maybeSingle();
  if (docError) fail(500, "db_error", docError.message);
  if (!doc) fail(404, "not_found", "找不到簽回檔案");
  const docRow = doc as {
    id: string;
    quotation_client_project_id: string | null;
    doc_type: string | null;
    file_name: string | null;
  };
  if (docRow.quotation_client_project_id !== quote.project_id) {
    fail(409, "invalid_doc", "簽回檔案不屬於目前專案");
  }
  if (docRow.doc_type !== ACCEPTANCE_DOC_TYPE_ID) {
    fail(400, "invalid_doc", "簽回檔案類型必須是驗收單");
  }
  await assertAcceptanceProjectEligible(admin, quote.project_id);

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    signed_upload_doc_id: docId,
    signed_method: "offline_upload",
    status: "completed",
    updated_at: nowIso,
  };
  const requestedDate = text(body.document_date, 10);
  if (status === "draft" && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
    patch.delivery_date = requestedDate;
    const record =
      quote.payload && typeof quote.payload === "object" && !Array.isArray(quote.payload)
        ? (quote.payload as Record<string, unknown>)
        : {};
    patch.payload = {
      ...record,
      deliveryDate: requestedDate,
      warrantyStartDate: text(record.warrantyStartDate, 10) || requestedDate,
    };
  }
  await patchQuote(admin, "acceptance", quote.id, patch);
  const { error: revokeError } = await admin
    .from("quote_shares")
    .update({ revoked_at: nowIso })
    .eq("quote_kind", "acceptance")
    .eq("quote_id", quote.id)
    .is("revoked_at", null);
  if (revokeError) fail(500, "db_error", revokeError.message);
  await logEvent(admin, "acceptance", quote.id, "upload_signed", actor.displayName || actor.userId || "staff", {
    doc_id: docId,
    file_name: docRow.file_name || "",
    signed_at: nowIso,
  });
  return {
    status: "completed",
    signed_method: "offline_upload",
    signed_upload_doc_id: docId,
    doc_id: docId,
    file_name: docRow.file_name || "",
  };
}

function requireDocKind(body: Record<string, unknown>): "invoice" | "receipt" {
  const docKind = text(body.doc_type, 20);
  if (docKind !== "invoice" && docKind !== "receipt") fail(400, "invalid_doc_type", "文件類型不正確");
  return docKind;
}

async function handleStaffDocumentUploadUrl(admin: SupabaseClient, body: Record<string, unknown>) {
  const kind = requireKind(body);
  if (kind === "acceptance") fail(409, "invalid_state", "驗收單不支援開立發票或收據");
  const docKind = requireDocKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  const status = normalizeQuoteStatus(quote.status);
  if (!invoiceUnlocked(status, quote.invoice_trigger)) fail(409, "invoice_locked", "尚未到達可開立文件的狀態");
  const number = docKind === "invoice" ? quote.invoice_no : quote.receipt_no;
  if (!number) fail(409, "number_required", "請先取得文件編號");
  const version = Number(quote.version) || 1;
  const path = `pdf/${quote.id}/v${version}-${docKind}-${Date.now()}.pdf`;
  return uploadTicket(admin, path);
}

async function handleStaffCommitDocumentPdf(
  admin: SupabaseClient,
  actor: ContentActor,
  body: Record<string, unknown>,
) {
  const kind = requireKind(body);
  const docKind = requireDocKind(body);
  if (kind === "acceptance") fail(409, "invalid_state", "驗收單不支援開立發票或收據");
  const quote = await readQuote(admin, kind, requireId(body));
  const number = docKind === "invoice" ? quote.invoice_no : quote.receipt_no;
  if (!number) fail(409, "number_required", "請先取得文件編號");
  const version = Number(quote.version) || 1;
  const path = text(body.path, 500);
  const prefix = `pdf/${quote.id}/v${version}-${docKind}-`;
  if (!path.startsWith(prefix) || !path.endsWith(".pdf")) fail(400, "invalid_file", "PDF 路徑不正確");
  const { hash } = await hashStoredPdf(admin, path);
  const record = quote.payload && typeof quote.payload === "object" && !Array.isArray(quote.payload)
    ? (quote.payload as Record<string, unknown>)
    : {};
  const snapshot = {
    ...record,
    doc_type: docKind,
    ...(docKind === "invoice" ? { invoice_no: number } : { receipt_no: number }),
  };
  const { data: existing } = await admin
    .from("quote_versions")
    .select("id")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .eq("version", version)
    .eq("status_at_version", docKind)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing?.id) {
    const { error } = await admin
      .from("quote_versions")
      .update({ pdf_path: path, pdf_sha256: hash, payload_snapshot: snapshot })
      .eq("id", existing.id);
    if (error) fail(500, "db_error", error.message);
  } else {
    const { error } = await admin.from("quote_versions").insert({
      quote_kind: kind,
      quote_id: quote.id,
      version,
      payload_snapshot: snapshot,
      pdf_path: path,
      pdf_sha256: hash,
      status_at_version: docKind,
    });
    if (error) fail(500, "db_error", error.message);
  }
  await logEvent(admin, kind, quote.id, `${docKind}_pdf`, actor.displayName || "staff", {
    path,
    pdf_sha256: hash,
  });
  return { pdf_sha256: hash };
}

async function handleCounterSign(admin: SupabaseClient, actor: ContentActor, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  if (normalizeQuoteStatus(quote.status) !== "customer_signed") fail(409, "invalid_state", "客戶尚未簽署");
  const { data: existingStamp } = await admin
    .from("quote_signatures")
    .select("id")
    .eq("quote_kind", kind)
    .eq("quote_id", quote.id)
    .eq("version", Number(quote.version) || 1)
    .eq("side", "company")
    .maybeSingle();
  if (existingStamp) {
    await patchQuote(admin, kind, quote.id, { status: "completed" });
    if (quote.project_id && kind !== "acceptance") {
      await syncPitchingStage(admin, quote.project_id, "completed");
      await syncLinkedProject(admin, quote.project_id, actor.displayName || "staff");
    }
    // 上一次補章已寫入公司章但歸檔失敗時，重試補章要補做歸檔（已完成歸檔則直接略過）。
    if (kind === "acceptance" && quote.project_id) {
      const version = Number(quote.version) || 1;
      const { data: completedVersion } = await admin
        .from("quote_versions")
        .select("pdf_path, created_at")
        .eq("quote_kind", kind)
        .eq("quote_id", quote.id)
        .eq("version", version)
        .eq("status_at_version", "completed")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const completedPath = text((completedVersion as { pdf_path?: string | null } | null)?.pdf_path, 500);
      const completedAt = text((completedVersion as { created_at?: string | null } | null)?.created_at, 60) || null;
      if (!completedPath) {
        await logEvent(admin, kind, quote.id, "archive_failed", actor.displayName || "staff", {
          error: "completed_pdf_missing",
        });
        fail(500, "archive_failed", "已補章但找不到已完成的驗收單 PDF，未能歸檔，請聯繫管理員");
      }
      const archived = await archivePdf(admin, quote, kind, completedPath, actor.userId || "", {
        skipIfActive: true,
        sinceIso: completedAt,
      });
      if (!archived.archived) {
        await logEvent(admin, kind, quote.id, "archive_failed", actor.displayName || "staff", {
          error: archived.error || "unknown",
        });
        fail(500, "archive_failed", `已補章但驗收單歸檔失敗：${archived.error || "未知錯誤"}，請重試補章`);
      }
      await logEvent(admin, kind, quote.id, "counter_sign_retry", actor.displayName || "staff", {
        archived: true,
      });
    }
    return { status: "completed", pdf_sha256: null };
  }
  const path = text(body.path, 500);
  const expected = `pdf/${quote.id}/v${Number(quote.version) || 1}-completed.pdf`;
  if (path !== expected) fail(400, "invalid_file", "PDF 路徑不正確");
  const { hash } = await hashStoredPdf(admin, path);
  const version = Number(quote.version) || 1;
  const company = kind === "web" || kind === "acceptance"
    ? "BW Solution Limited"
    : resolveEventStampKind(text((quote.payload as { payee_company?: string } | null)?.payee_company, 120)) === "branding"
      ? "Branding Works Limited"
      : "BW Solution Limited";
  await admin.from("quote_versions").insert({
    quote_kind: kind,
    quote_id: quote.id,
    version,
    payload_snapshot: quote.payload || {},
    pdf_path: path,
    pdf_sha256: hash,
    status_at_version: "completed",
  });
  await admin.from("quote_signatures").insert({
    quote_kind: kind,
    quote_id: quote.id,
    version,
    side: "company",
    signer_name: actor.displayName || company,
    signer_title: "公司蓋章",
    method: "stamp",
    image_path: kind === "web" || kind === "acceptance" ? BWT_STAMP_SRC : resolveEventStampKind(company) === "branding"
      ? "/images/quotes/branding-stamp.png"
      : "/images/quotes/bw-event-stamp.png",
    ip: "",
    user_agent: "",
  });
  await patchQuote(admin, kind, quote.id, { status: "completed" });
  quote.status = "completed";
  const share = await activeShare(admin, kind, quote.id);
  await logEvent(admin, kind, quote.id, "counter_sign", actor.displayName || "staff", { pdf_sha256: hash });
  await notify(admin, "completed", quote, kind, share, safeOrigin(body.origin), undefined, true);
  if (quote.project_id) {
    if (kind !== "acceptance") {
      await syncPitchingStage(admin, quote.project_id, "completed");
      await syncLinkedProject(admin, quote.project_id, actor.displayName || "staff");
    }
    const archived = await archivePdf(admin, quote, kind, path, actor.userId || "");
    if (!archived.archived) {
      await logEvent(admin, kind, quote.id, "archive_failed", actor.displayName || "staff", {
        error: archived.error || "unknown",
      });
      if (kind === "acceptance") {
        fail(500, "archive_failed", `已補章但驗收單歸檔失敗：${archived.error || "未知錯誤"}，請重試補章`);
      }
    }
  }
  return { status: "completed", pdf_sha256: hash };
}

async function handleSignedPdf(admin: SupabaseClient, body: Record<string, unknown>) {
  const kind = requireKind(body);
  const quote = await readQuote(admin, kind, requireId(body));
  const share = await activeShare(admin, kind, quote.id);
  const dto = await dtoFor(admin, quote, kind, share);
  if (!dto.pdf_url) fail(404, "pdf_missing", "尚未有留檔 PDF");
  return {
    url: dto.pdf_url,
    sha256: dto.pdf_sha256,
    file_name: stampedQuoteFileName(kind, dto.customer_name, dto.title || dto.quote_no),
    quote_date: dto.quote_date,
    customer_name: dto.customer_name,
    title: dto.title,
  };
}

async function handleRemind(req: Request, admin: SupabaseClient, body: Record<string, unknown>) {
  const actorResult = await requireActor(req);
  if (!actorResult.actor || actorResult.actor.kind !== "service") {
    return fail(403, "forbidden", "只有排程可以寄出到期提醒");
  }
  const gate = await scheduledNotificationGate(admin, "quote-share-expiring");
  if (gate.skip) return { reminded: 0, skipped: gate.reason };
  const until = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("quote_shares")
    .select("*")
    .is("revoked_at", null)
    .is("expiry_reminded_at", null)
    .gt("expires_at", new Date().toISOString())
    .lte("expires_at", until)
    .limit(100);
  if (error) fail(500, "db_error", error.message);
  let sent = 0;
  for (const share of (data || []) as ShareRow[]) {
    const quote = await readQuote(admin, share.quote_kind, share.quote_id).catch(() => null);
    if (!quote || normalizeQuoteStatus(quote.status) === "voided") continue;
    await notify(admin, "expiring", quote, share.quote_kind, share, safeOrigin(body.origin));
    await admin.from("quote_shares").update({ expiry_reminded_at: new Date().toISOString() }).eq("id", share.id);
    sent += 1;
  }
  return { reminded: sent };
}
