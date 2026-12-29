import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CANONICAL_SITE_URL } from "../../../src/lib/siteUrl.ts";
import {
  PROJECT_PROGRESS_DIGEST_BCC,
  PROJECT_PROGRESS_DIGEST_TO,
  buildProjectProgressDigestEmail,
  hongKongIsoDate,
  nextIsoDate,
  previousHongKongIsoDate,
  projectProgressDigestIdempotencyKey,
  selectDigestAddresses,
  toProjectProgressDigestRows,
  type ProjectProgressDigestSource,
} from "../../../src/lib/projectProgressDigest.ts";
import { sendResendEmail } from "../_shared/resend.ts";
import {
  markNotificationSent,
  resolveLiveNotificationTargets,
  scheduledNotificationGate,
} from "../_shared/system-notification-settings.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  Deno.env.get("SUPABASE_SERVICE_KEY") ||
  "";

const PAGE_SIZE = 1000;
const IN_CHUNK = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

type EntryRow = {
  id: string;
  staff_id: string | null;
  category: string | null;
  title: string | null;
  hours: number | string | null;
  related_id: string | null;
  progress_level: number | null;
};

type HubRow = {
  id: string;
  name: string | null;
  related_type: string | null;
  related_id: string | null;
};

type ClientProjectRow = {
  id: string;
  display_name: string | null;
  pitching_code: string | null;
  status: string | null;
  main_pm_id: string | null;
};

function json(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isServiceRole(req: Request): boolean {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const payload = token.split(".")[1];
  if (!payload) return false;
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(normalized)) as { role?: string };
    return claims.role === "service_role";
  } catch {
    return false;
  }
}

function text(value: string | null | undefined): string {
  return String(value ?? "").trim();
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders, status: 200 });
  }
  if (!isServiceRole(req)) {
    return json(403, { error: "Project progress digest requires the service role" });
  }
  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return json(500, { error: "Missing SUPABASE_URL or service role key" });
  }

  const body = await req.json().catch(() => ({})) as { dryRun?: boolean; coveredDate?: string };
  const dryRun = body.dryRun === true;
  const coveredOverride = dryRun && ISO_DATE_RE.test(text(body.coveredDate)) ? text(body.coveredDate) : "";
  const coveredDate = coveredOverride || previousHongKongIsoDate();
  const reportDate = coveredOverride ? nextIsoDate(coveredDate) : hongKongIsoDate();
  const siteOrigin = (Deno.env.get("APP_PUBLIC_URL") || CANONICAL_SITE_URL).replace(/\/$/, "");
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    if (!dryRun) {
      const gate = await scheduledNotificationGate(supabase, "project-progress-digest");
      if (gate.skip) {
        return json(200, { ok: true, sent: false, reason: gate.reason });
      }
    }
    const sources = await loadSources(supabase, coveredDate);
    const rows = toProjectProgressDigestRows(sources, siteOrigin);
    const email = buildProjectProgressDigestEmail({ reportDate, coveredDate, rows });

    if (dryRun) {
      return json(200, {
        ok: true,
        dryRun: true,
        reportDate,
        coveredDate,
        projectCount: email.projectCount,
        counts: email.counts,
        subject: email.subject,
        text: email.text,
        html: email.html,
      });
    }

    if (email.projectCount === 0) {
      return json(200, {
        ok: true,
        sent: false,
        reason: "no matching projects",
        reportDate,
        coveredDate,
        projectCount: 0,
      });
    }

    const fallbackTo = selectDigestAddresses(Deno.env.get("PROJECT_PROGRESS_DIGEST_TO"), PROJECT_PROGRESS_DIGEST_TO);
    const fallbackBcc = selectDigestAddresses(Deno.env.get("PROJECT_PROGRESS_DIGEST_BCC"), PROJECT_PROGRESS_DIGEST_BCC);
    const targets = await resolveLiveNotificationTargets(supabase, "project-progress-digest", [], fallbackTo);
    if (targets.skip) {
      return json(200, { ok: true, sent: false, reason: targets.reason });
    }
    const to = targets.to;
    const bcc = targets.bcc.length ? targets.bcc : fallbackBcc;
    if (!to.length) {
      return json(500, { error: "No project progress digest recipients" });
    }

    const sent = await sendResendEmail({
      to,
      cc: targets.cc,
      bcc,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: projectProgressDigestIdempotencyKey(coveredDate),
    });
    await markNotificationSent(supabase, "project-progress-digest");

    return json(200, {
      ok: true,
      sent: true,
      reportDate,
      coveredDate,
      projectCount: email.projectCount,
      counts: email.counts,
      id: sent.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json(502, { error: message });
  }
});

async function loadSources(
  supabase: ReturnType<typeof createClient>,
  coveredDate: string,
): Promise<ProjectProgressDigestSource[]> {
  const reportIds: string[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("day_reports")
      .select("id")
      .eq("report_date", coveredDate)
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Array<{ id: string }>;
    reportIds.push(...page.map((row) => row.id));
    if (page.length < PAGE_SIZE) break;
  }
  if (reportIds.length === 0) return [];

  const entries: EntryRow[] = [];
  for (const reportChunk of chunks(reportIds, IN_CHUNK)) {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("day_report_entries")
        .select("id, staff_id, category, title, hours, related_id, progress_level")
        .in("day_report_id", reportChunk)
        .in("progress_level", [1, 2, 3])
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as EntryRow[];
      entries.push(...page);
      if (page.length < PAGE_SIZE) break;
    }
  }

  const hubIds = [...new Set(entries.map((row) => text(row.related_id)).filter((id) => UUID_RE.test(id)))];
  if (hubIds.length === 0) return [];

  const hubs = new Map<string, HubRow>();
  for (const idChunk of chunks(hubIds, IN_CHUNK)) {
    const { data, error } = await supabase
      .from("projects")
      .select("id, name, related_type, related_id")
      .in("id", idChunk);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as HubRow[]) hubs.set(String(row.id), row);
  }

  const clientIds = [...new Set(
    [...hubs.values()]
      .filter((hub) => hub.related_type === "quotation_client" && text(hub.related_id))
      .map((hub) => text(hub.related_id)),
  )];
  const clients = new Map<string, ClientProjectRow>();
  for (const idChunk of chunks(clientIds, IN_CHUNK)) {
    const { data, error } = await supabase
      .from("quotation_client_project")
      .select("id, display_name, pitching_code, status, main_pm_id")
      .in("id", idChunk);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as ClientProjectRow[]) clients.set(String(row.id), row);
  }

  const websiteIds = [...new Set(
    [...hubs.values()]
      .filter((hub) => hub.related_type === "webandsystem" && text(hub.related_id))
      .map((hub) => text(hub.related_id)),
  )];
  const profileTypes = new Map<string, string>();
  for (const idChunk of chunks(websiteIds, IN_CHUNK)) {
    const { data, error } = await supabase
      .from("webandsystem_list")
      .select("id, profile_type")
      .in("id", idChunk);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<{ id: string; profile_type: string | null }>) {
      profileTypes.set(String(row.id), text(row.profile_type));
    }
  }

  const categoryIds = [...new Set(entries.map((row) => text(row.category)).filter(Boolean))];
  const categoryLabels = new Map<string, string>();
  if (categoryIds.length > 0) {
    const { data, error } = await supabase
      .from("day_report_type")
      .select("id, label")
      .in("id", categoryIds);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<{ id: string; label: string | null }>) {
      categoryLabels.set(String(row.id), text(row.label));
    }
  }

  const staffIds = new Set<string>();
  for (const entry of entries) {
    if (UUID_RE.test(text(entry.staff_id))) staffIds.add(text(entry.staff_id));
  }
  for (const client of clients.values()) {
    if (UUID_RE.test(text(client.main_pm_id))) staffIds.add(text(client.main_pm_id));
  }
  const staffNames = new Map<string, string>();
  for (const idChunk of chunks([...staffIds], IN_CHUNK)) {
    const { data, error } = await supabase
      .from("staffs")
      .select("id, display_name")
      .in("id", idChunk);
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Array<{ id: string; display_name: string | null }>) {
      staffNames.set(String(row.id), text(row.display_name));
    }
  }

  const sources: ProjectProgressDigestSource[] = [];
  for (const entry of entries) {
    const hub = hubs.get(text(entry.related_id));
    if (!hub) continue;
    const client = hub.related_type === "quotation_client" ? clients.get(text(hub.related_id)) : undefined;
    sources.push({
      progressLevel: Number(entry.progress_level) || 0,
      hours: Number(entry.hours) || 0,
      workLabel: categoryLabels.get(text(entry.category)) || text(entry.category),
      description: text(entry.title),
      reporterName: staffNames.get(text(entry.staff_id)) || "",
      helpNeeded: "",
      hubId: String(hub.id),
      hubName: text(hub.name),
      relatedType: text(hub.related_type),
      relatedRecordId: text(hub.related_id),
      profileType: profileTypes.get(text(hub.related_id)) || null,
      clientStatus: text(client?.status) || null,
      pitchingCode: text(client?.pitching_code) || null,
      clientName: text(client?.display_name) || null,
      mainPmName: staffNames.get(text(client?.main_pm_id)) || "",
    });
  }
  return sources;
}
