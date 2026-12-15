import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildPreflight, executeSync } from "../alt-pilot/syncService.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders, status: 200 });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const expected = (Deno.env.get("SHOPIFY_CREDENTIAL_IMPORT_TOKEN") || "").trim();
  const provided = typeof body.token === "string" ? body.token.trim() : "";
  if (!expected || provided !== expected) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const admin = createClient(
    (Deno.env.get("SUPABASE_URL") || "").trim(),
    (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim(),
    { auth: { persistSession: false } },
  );

  const runId = typeof body.run_id === "string" ? body.run_id.trim() : "";
  const siteTargetId = typeof body.site_target_id === "string" ? body.site_target_id.trim() : "";
  const suggestionIds = Array.isArray(body.suggestion_ids)
    ? body.suggestion_ids.map((id) => String(id)).filter(Boolean)
    : [];

  try {
    const preflight = await buildPreflight(admin, {
      runId,
      siteTargetId,
      suggestionIds,
      appUserId: null,
    });
    if (!preflight.can_sync) {
      return new Response(JSON.stringify({ ok: true, data: { preflight } }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const synced = await executeSync(admin, { jobId: preflight.job_id, confirm: true, publish: true });
    return new Response(JSON.stringify({ ok: true, data: { preflight, synced } }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : JSON.stringify(error);
    return new Response(JSON.stringify({ ok: false, error: message }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
