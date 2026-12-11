import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sealCredential } from "../_shared/contentVault.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeShop(value: string): string {
  return value.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
}

async function exchangeClientCredentials(shop: string, clientId: string, clientSecret: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret });
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(20000),
  });
  const payload = (await response.json().catch(() => ({}))) as { access_token?: string };
  const token = text(payload?.access_token);
  if (!response.ok || !token) throw new Error(`client_credentials exchange failed (HTTP ${response.status})`);
  return token;
}

async function verifyToken(shop: string, token: string): Promise<string> {
  const response = await fetch(`https://${shop}/admin/api/2025-10/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ query: "{ shop { name myshopifyDomain } }" }),
    signal: AbortSignal.timeout(25000),
  });
  const payload = (await response.json().catch(() => ({}))) as { data?: { shop?: { name?: string } }; errors?: unknown };
  if (!response.ok || payload?.errors || !payload?.data?.shop?.name) throw new Error(`shop query failed (HTTP ${response.status})`);
  return payload.data.shop.name;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders, status: 200 });
  if (req.method !== "POST") return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const expected = (Deno.env.get("SHOPIFY_CREDENTIAL_IMPORT_TOKEN") || "").trim();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const provided = text(body.token);
  if (!expected || provided !== expected) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
  const serviceKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const rows = Array.isArray(body.rows) ? (body.rows as Array<Record<string, unknown>>) : [];
  const results: Array<Record<string, unknown>> = [];

  for (const row of rows) {
    const siteId = text(row.site_id);
    const shop = normalizeShop(text(row.shop_domain));
    const directToken = text(row.admin_api_token);
    const clientId = text(row.client_id);
    const clientSecret = text(row.client_secret);
    const source = clientId && clientSecret ? "client_credentials" : directToken ? "token" : "none";
    try {
      if (!siteId) throw new Error("missing site_id");
      if (!shop) throw new Error("missing shop_domain");
      if (source === "none") throw new Error("missing credential");
      const { data: site, error: siteError } = await admin.from("webandsystem_list").select("id").eq("id", siteId).maybeSingle();
      if (siteError) throw siteError;
      if (!site) throw new Error("site not found");

      const token = source === "client_credentials" ? await exchangeClientCredentials(shop, clientId, clientSecret) : directToken;
      const shopName = await verifyToken(shop, token);
      const secret = source === "client_credentials"
        ? JSON.stringify({ shop, client_id: clientId, client_secret: clientSecret })
        : JSON.stringify({ shop, token });
      const sealed = await sealCredential(secret, shop);
      const now = new Date().toISOString();
      const { error: upsertError } = await admin.from("content_site_credentials").upsert({
        site_id: siteId,
        kind: "shopify_admin",
        ciphertext: sealed.ciphertext,
        fingerprint: sealed.fingerprint,
        status: "active",
        last_verified_at: now,
        updated_at: now,
      }, { onConflict: "site_id,kind" });
      if (upsertError) throw upsertError;
      results.push({ site_id: siteId, shop_domain: shop, status: "imported", shop_name: shopName, token_source: source, error: "" });
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : typeof error === "object" && error !== null
          ? JSON.stringify(error)
          : String(error);
      results.push({ site_id: siteId, shop_domain: shop, status: "failed", shop_name: "", token_source: source, error: message });
    }
  }

  return new Response(JSON.stringify({ ok: true, data: results }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
