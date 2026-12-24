import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  bearerToken,
  failJson,
  guardMethod,
  isServiceRoleToken,
  okJson,
  readBody,
  requireActor,
  serviceClient,
  SUPABASE_ANON_KEY,
} from "../_shared/contentAuth.ts";
import { loadResendUsage, loadSupabaseUsage, loadVercelUsage } from "../_shared/hosting-usage-providers.ts";
import { getResendApiKey } from "../_shared/resend.ts";
import { matchHostingProjectsToWebsites } from "../../../src/lib/hostingProjectLinks.ts";
import {
  buildResendWarehouseSnapshot,
  resolveResendSyncRange,
} from "../../../src/lib/resendUsageEstimate.ts";
import {
  buildHostingWarehouseSnapshot,
  resolveHostingSyncRange,
} from "../../../src/lib/hostingUsageWarehouse.ts";

/**
 * 網站系統 · 託管用量同步。
 * 從 Vercel / Supabase / Resend API 寫入 hosting_projects 與每日費用。
 * cron 只接受 service_role；手動與過期重同步接受已登入使用者。拒絕 anon key。
 */

const VERCEL_TEAM_ID = Deno.env.get("VERCEL_TEAM_ID") || "";
const VERCEL_ACCESS_TOKEN = Deno.env.get("VERCEL_ACCESS_TOKEN") || "";
const SB_MANAGEMENT_TOKEN = Deno.env.get("SB_MANAGEMENT_TOKEN") || "";
const SB_ORG_SLUG = Deno.env.get("SB_ORG_SLUG") || "";

type TriggerSource = "cron" | "manual" | "stale";

Deno.serve(async (req) => {
  const guarded = guardMethod(req);
  if (guarded) return guarded;

  const token = bearerToken(req);
  if (SUPABASE_ANON_KEY && token === SUPABASE_ANON_KEY) {
    return failJson(401, "invalid_session", "需要登入，不接受 anon key");
  }

  const cron = isServiceRoleToken(token);
  if (!cron) {
    const actor = await requireActor(req);
    if (actor.response) return actor.response;
    if (!actor.actor || actor.actor.kind !== "user") {
      return failJson(401, "invalid_session", "需要登入");
    }
  }

  const body = await readBody<{ trigger?: unknown; backfillLinks?: unknown }>(req);
  const trigger: TriggerSource = cron
    ? "cron"
    : body.trigger === "stale"
      ? "stale"
      : "manual";
  const backfillLinks = body.backfillLinks !== false;

  const admin = serviceClient();
  const runId = `hosting_sync_${Date.now()}`;
  const startedAt = new Date().toISOString();
  await admin.from("hosting_sync_runs").insert({
    id: runId,
    status: "running",
    trigger_source: trigger,
    started_at: startedAt,
  });

  const warnings: string[] = [];
  try {
    const range = resolveHostingSyncRange();
    const resendRange = resolveResendSyncRange();
    const [vercel, supabaseProjects, resend] = await Promise.all([
      loadVercelUsage(range.from, range.to, warnings, VERCEL_TEAM_ID, VERCEL_ACCESS_TOKEN),
      loadSupabaseUsage(warnings, SB_ORG_SLUG, SB_MANAGEMENT_TOKEN),
      loadResendUsage(resendRange.fromDate, resendRange.toDate, warnings, getResendApiKey() || ""),
    ]);
    const snapshot = buildHostingWarehouseSnapshot({
      range,
      vercelProjects: vercel.projects,
      charges: vercel.charges,
      supabaseProjects,
    });
    const resendSnapshot = buildResendWarehouseSnapshot({
      range: resendRange,
      domains: resend.domains,
      usage: resend.usage,
      account: resend.account,
    });
    snapshot.projects.push(...resendSnapshot.projects);
    if (resend.metricsOk) snapshot.dailyCosts.push(...resendSnapshot.dailyCosts);
    const syncedAt = new Date().toISOString();

    const { data: existingProjects, error: existingError } = await admin
      .from("hosting_projects")
      .select("id");
    if (existingError) throw existingError;

    const activeIds = new Set(snapshot.projects.map((project) => project.id));
    if (!resend.ok) {
      for (const row of existingProjects || []) {
        const id = String(row.id);
        if (id.startsWith("resend:")) activeIds.add(id);
      }
    }
    const projectRows = snapshot.projects.map((project) => ({
      id: project.id,
      provider: project.provider,
      external_id: project.externalId,
      name: project.name,
      region: project.region,
      cost_kind: project.costKind,
      api_requests_7d: project.apiRequests7d,
      detail: project.detail,
      is_active: true,
      last_synced_at: syncedAt,
      updated_at: syncedAt,
    }));
    if (projectRows.length > 0) {
      const { error } = await admin.from("hosting_projects").upsert(projectRows, { onConflict: "id" });
      if (error) throw error;
    }

    const inactiveIds = (existingProjects || [])
      .map((row) => String(row.id))
      .filter((id) => !activeIds.has(id));
    if (inactiveIds.length > 0) {
      const { error } = await admin
        .from("hosting_projects")
        .update({ is_active: false, updated_at: syncedAt })
        .in("id", inactiveIds);
      if (error) throw error;
    }

    const dailyRows = snapshot.dailyCosts.map((row) => ({
      hosting_project_id: row.hostingProjectId,
      cost_date: row.costDate,
      cost_usd: row.costUsd,
      cost_kind: row.costKind,
      services: row.services,
      transactional_sent: row.transactionalSent || 0,
      marketing_sent: row.marketingSent || 0,
      received_count: row.receivedCount || 0,
      last_synced_at: syncedAt,
      updated_at: syncedAt,
    }));
    for (let index = 0; index < dailyRows.length; index += 500) {
      const chunk = dailyRows.slice(index, index + 500);
      const { error } = await admin
        .from("hosting_project_daily_costs")
        .upsert(chunk, { onConflict: "hosting_project_id,cost_date" });
      if (error) throw error;
    }

    let linksCreated = 0;
    let matchReport: Record<string, unknown> = {};
    if (backfillLinks) {
      const backfill = await backfillHostingLinks(admin);
      linksCreated = backfill.created;
      matchReport = backfill.report;
    }

    await admin.from("hosting_sync_runs").update({
      status: "success",
      finished_at: new Date().toISOString(),
      projects_synced: snapshot.projects.length,
      rows_upserted: dailyRows.length,
      links_created: linksCreated,
      warnings,
      meta: { range, resendRange, resendAccount: resend.account, matchReport },
    }).eq("id", runId);

    return okJson({
      runId,
      trigger,
      projectsSynced: snapshot.projects.length,
      rowsUpserted: dailyRows.length,
      linksCreated,
      warnings,
      matchReport,
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "同步失敗";
    await admin.from("hosting_sync_runs").update({
      status: "error",
      finished_at: new Date().toISOString(),
      error_message: message,
      warnings,
    }).eq("id", runId);
    return failJson(500, "sync_failed", message);
  }
});

async function backfillHostingLinks(admin: ReturnType<typeof serviceClient>) {
  const [{ data: projects, error: projectError }, { data: websites, error: websiteError }, { data: links, error: linkError }] = await Promise.all([
    admin.from("hosting_projects").select("id,name,provider,is_active").eq("is_active", true),
    admin.from("webandsystem_list").select("id,website_name,domain_url"),
    admin.from("webandsystem_hosting_projects").select("website_profile_id,hosting_project_id,link_source"),
  ]);
  if (projectError) throw projectError;
  if (websiteError) throw websiteError;
  if (linkError) throw linkError;

  const existing = new Set(
    (links || []).map((row) => `${row.website_profile_id}|${row.hosting_project_id}`),
  );
  const manualProjectIds = new Set(
    (links || [])
      .filter((row) => row.link_source === "manual")
      .map((row) => String(row.hosting_project_id)),
  );

  const match = matchHostingProjectsToWebsites(
    (projects || [])
      .map((row) => ({ id: String(row.id), name: String(row.name || "") })),
    (websites || []).map((row) => ({
      id: String(row.id),
      websiteName: String(row.website_name || ""),
      domainUrl: String(row.domain_url || ""),
    })),
  );

  const inserts = match.matched
    .filter((row) => !manualProjectIds.has(row.hostingProjectId))
    .filter((row) => !existing.has(`${row.websiteProfileId}|${row.hostingProjectId}`))
    .map((row) => ({
      website_profile_id: row.websiteProfileId,
      hosting_project_id: row.hostingProjectId,
      link_source: "auto",
    }));

  if (inserts.length > 0) {
    const { error } = await admin.from("webandsystem_hosting_projects").insert(inserts);
    if (error) throw error;
  }

  return {
    created: inserts.length,
    report: {
      matched: match.matched,
      unmatched: match.unmatched,
      ambiguous: match.ambiguous,
      skippedManual: match.matched.filter((row) => manualProjectIds.has(row.hostingProjectId)),
    },
  };
}
