import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  bearerToken,
  failJson,
  guardMethod,
  okJson,
  readBody,
  requireActor,
  serviceClient,
  SUPABASE_ANON_KEY,
} from "../_shared/contentAuth.ts";
import { isUsagePeriod, resolveUsageRange } from "../../../src/lib/usageDashboard.ts";
import {
  buildUsageDashboardFromWarehouse,
  parseHostingProvider,
  type HostingDailyCostRecord,
  type HostingProjectRecord,
} from "../../../src/lib/hostingUsageWarehouse.ts";

/**
 * 網站系統 · 用量管理。
 * 讀取已同步的託管用量倉。即時 Vercel / Supabase / Resend 拉取改由 sync-hosting-usage 負責。
 * verify_jwt = false：登入 token 是 ES256。函式內 requireActor()，拒絕 anon key。
 */

Deno.serve(async (req) => {
  const guarded = guardMethod(req);
  if (guarded) return guarded;

  const token = bearerToken(req);
  if (SUPABASE_ANON_KEY && token === SUPABASE_ANON_KEY) {
    return failJson(401, "invalid_session", "需要登入，不接受 anon key");
  }
  const actor = await requireActor(req);
  if (actor.response) return actor.response;
  if (!actor.actor) return failJson(401, "invalid_session", "需要登入");

  const body = await readBody<{ period?: unknown }>(req);
  const period = isUsagePeriod(body.period) ? body.period : "30d";
  const range = resolveUsageRange(period);
  const admin = serviceClient();

  const [{ data: projects, error: projectError }, { data: daily, error: dailyError }, { data: runs, error: runError }] = await Promise.all([
    admin.from("hosting_projects").select("id,provider,external_id,name,region,cost_kind,api_requests_7d,detail,is_active"),
    admin
      .from("hosting_project_daily_costs")
      .select("hosting_project_id,cost_date,cost_usd,cost_kind,services,transactional_sent,marketing_sent,received_count")
      .gte("cost_date", range.dates[0])
      .lte("cost_date", range.dates[range.dates.length - 1]),
    admin
      .from("hosting_sync_runs")
      .select("finished_at,warnings,status")
      .eq("status", "success")
      .order("finished_at", { ascending: false })
      .limit(1),
  ]);
  if (projectError) return failJson(500, "load_failed", projectError.message);
  if (dailyError) return failJson(500, "load_failed", dailyError.message);
  if (runError) return failJson(500, "load_failed", runError.message);

  const warnings = Array.isArray(runs?.[0]?.warnings) ? runs[0].warnings.map(String) : [];
  if (!runs?.[0]) warnings.push("尚未同步託管用量。請先執行同步。");

  return okJson(buildUsageDashboardFromWarehouse({
    range,
    generatedAt: runs?.[0]?.finished_at || new Date().toISOString(),
    projects: (projects || []).map((row): HostingProjectRecord => ({
      id: String(row.id),
      provider: parseHostingProvider(row.provider),
      externalId: String(row.external_id || ""),
      name: String(row.name || row.id),
      region: String(row.region || ""),
      costKind: row.cost_kind === "estimated" ? "estimated" : "billed",
      apiRequests7d: Number(row.api_requests_7d) || 0,
      detail: String(row.detail || ""),
      isActive: row.is_active !== false,
    })),
    dailyCosts: (daily || []).map((row): HostingDailyCostRecord => ({
      hostingProjectId: String(row.hosting_project_id),
      costDate: String(row.cost_date).slice(0, 10),
      costUsd: Number(row.cost_usd) || 0,
      costKind: row.cost_kind === "estimated" ? "estimated" : "billed",
      services: Array.isArray(row.services) ? row.services as HostingDailyCostRecord["services"] : [],
      transactionalSent: Number(row.transactional_sent) || 0,
      marketingSent: Number(row.marketing_sent) || 0,
      receivedCount: Number(row.received_count) || 0,
    })),
    warnings,
  }));
});
