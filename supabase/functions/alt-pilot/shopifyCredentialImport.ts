import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sealCredential } from "../_shared/contentVault.ts";

interface ImportRow {
  site_id?: string;
  shop_domain?: string;
  admin_api_token?: string;
  client_id?: string;
  client_secret?: string;
}

export interface ShopifyCredentialImportResult {
  site_id: string;
  shop_domain: string;
  status: "imported" | "failed";
  shop_name: string;
  token_source: "token" | "client_credentials" | "none";
  error: string;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeShop(value: string): string {
  return value.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
}

async function exchangeClientCredentials(shopDomain: string, clientId: string, clientSecret: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });
  const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = (await response.json().catch(() => ({}))) as { access_token?: string };
  const token = text(payload?.access_token);
  if (!response.ok || !token) {
    throw new Error(`client_credentials exchange failed (HTTP ${response.status})`);
  }
  return token;
}

async function verifyShopifyToken(shopDomain: string, token: string): Promise<string> {
  const response = await fetch(`https://${shopDomain}/admin/api/2025-10/graphql.json`, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: "{ shop { name myshopifyDomain } }" }),
    signal: AbortSignal.timeout(25_000),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    data?: { shop?: { name?: string; myshopifyDomain?: string } };
    errors?: unknown;
  };
  if (!response.ok || payload?.errors || !payload?.data?.shop?.name) {
    throw new Error(`shop query failed (HTTP ${response.status})`);
  }
  return payload.data.shop.name;
}

export async function importShopifyCredentials(
  admin: SupabaseClient,
  rows: ImportRow[],
): Promise<ShopifyCredentialImportResult[]> {
  const results: ShopifyCredentialImportResult[] = [];
  for (const row of rows) {
    const siteId = text(row.site_id);
    const shopDomain = normalizeShop(text(row.shop_domain));
    const directToken = text(row.admin_api_token);
    const clientId = text(row.client_id);
    const clientSecret = text(row.client_secret);
    const tokenSource = clientId && clientSecret ? "client_credentials" : directToken ? "token" : "none";
    try {
      if (!siteId) throw new Error("missing site_id");
      if (!shopDomain) throw new Error("missing shop_domain");
      if (tokenSource === "none") throw new Error("missing admin_api_token or client_id/client_secret");

      const { data: site, error: siteError } = await admin
        .from("webandsystem_list")
        .select("id")
        .eq("id", siteId)
        .maybeSingle();
      if (siteError) throw siteError;
      if (!site) throw new Error("site not found in webandsystem_list");

      const token = tokenSource === "client_credentials"
        ? await exchangeClientCredentials(shopDomain, clientId, clientSecret)
        : directToken;
      const shopName = await verifyShopifyToken(shopDomain, token);

      const secret = tokenSource === "client_credentials"
        ? JSON.stringify({ shop: shopDomain, client_id: clientId, client_secret: clientSecret })
        : JSON.stringify({ shop: shopDomain, token });
      const sealed = await sealCredential(secret, shopDomain);

      const now = new Date().toISOString();
      const { error: upsertError } = await admin
        .from("content_site_credentials")
        .upsert({
          site_id: siteId,
          kind: "shopify_admin",
          ciphertext: sealed.ciphertext,
          fingerprint: sealed.fingerprint,
          status: "active",
          last_verified_at: now,
          updated_at: now,
        }, { onConflict: "site_id,kind" });
      if (upsertError) throw upsertError;

      results.push({
        site_id: siteId,
        shop_domain: shopDomain,
        status: "imported",
        shop_name: shopName,
        token_source: tokenSource,
        error: "",
      });
    } catch (error) {
      results.push({
        site_id: siteId,
        shop_domain: shopDomain,
        status: "failed",
        shop_name: "",
        token_source: tokenSource,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}
