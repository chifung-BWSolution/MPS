import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const expected = (Deno.env.get("ALT_PROBE_CALLBACK_TOKEN") || "").trim();
  if (!expected) return json({ ok: false, error: "callback token not configured" }, 503);

  const body = await req.json().catch(() => null) as {
    token?: string;
    batch_id?: string;
    results?: Array<Record<string, unknown>>;
  } | null;
  if (!body || body.token !== expected) return json({ ok: false, error: "unauthorized" }, 401);

  const batchId = String(body.batch_id || "").trim();
  if (!batchId) return json({ ok: false, error: "missing batch_id" }, 400);
  const results = Array.isArray(body.results) ? body.results.slice(0, 50) : [];
  if (results.length === 0) return json({ ok: true, inserted: 0 });

  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !key) return json({ ok: false, error: "supabase env missing" }, 503);
  const admin = createClient(url, key);

  const rows = results.map((item) => ({
    batch_id: batchId,
    site_id: String(item.site_id || "").slice(0, 200),
    platform: String(item.platform || "").slice(0, 40),
    page_url: String(item.page_url || "").slice(0, 2000),
    admin_url: String(item.admin_url || "").slice(0, 2000),
    status: String(item.status || "unknown").slice(0, 60),
    note: String(item.note || "").slice(0, 1000),
    current_alt: String(item.current_alt || "").slice(0, 500),
  }));

  const { error } = await admin.from("alt_probe_results").insert(rows);
  if (error) return json({ ok: false, error: error.message }, 500);
  return json({ ok: true, inserted: rows.length });
});
