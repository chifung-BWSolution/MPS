/**
 * Shopify OAuth 授權服務（供 ALT 助手產生可複製到本機 Chrome "Login" 的一次授權連結）
 *
 * Actions (POST JSON):
 *   - status: 查詢全域 SHOPIFY_CLIENT_ID 是否已設定，以及指定 site_id 是否已綁定憑證
 *   - start:  產出帶簽名 state 的 Shopify OAuth URL（複製到本機已登入 Chrome 點確認即可）
 *
 * Callback (GET):
 *   - 驗證 Shopify HMAC 與簽名 state → 換取 access_token → AES-256-GCM 加密寫入
 *     `content_site_credentials`（自動確保 `content_sites` 主檔存在）並同步更新 `alt_site_targets`
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { canManageAltPilot } from "../../../src/lib/altPermissions.ts";
import { resolveAccessRole } from "../../../src/lib/pagePermissionRoles.ts";
import { sealCredential, vaultConfigured } from "../_shared/contentVault.ts";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
const SUPABASE_SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_KEY") || "";
const SHOPIFY_CLIENT_ID = (Deno.env.get("SHOPIFY_CLIENT_ID") || "").trim();
const SHOPIFY_CLIENT_SECRET = (Deno.env.get("SHOPIFY_CLIENT_SECRET") || "").trim();
const SHOPIFY_SCOPES =
  (Deno.env.get("SHOPIFY_OAUTH_SCOPES") || "").trim() ||
  "read_files,write_files,read_content,write_content,read_products,write_products";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function htmlCallbackPage(ok: boolean, title: string, detail: string, origin: string | null): Response {
  const safeTitle = title.replace(/[<>&"]/g, "");
  const safeDetail = detail.replace(/[<>&"]/g, "");
  const postOrigin = origin || "*";
  const html = `<!doctype html><html lang="zh-HK"><head><meta charset="utf-8"><title>${safeTitle}</title></head>
<body style="font-family:system-ui,sans-serif;padding:40px;max-width:520px;margin:0 auto;color:#0d1a2d">
  <h2 style="color:${ok ? "#0D9488" : "#e11d48"}">${safeTitle}</h2>
  <p style="font-size:14px;line-height:1.6;color:#475569">${safeDetail}</p>
  <p style="font-size:12px;color:#94a3b8">現在可以關閉此分頁並回到 ALT 助手直接點擊「批准／填入」。</p>
  <script>
    try {
      if (window.opener) {
        window.opener.postMessage({ type: "mps-shopify-oauth-complete", ok: ${ok ? "true" : "false"} }, ${JSON.stringify(postOrigin)});
      }
    } catch (_) {}
  </script>
</body></html>`;
  return new Response(html, {
    status: ok ? 200 : 400,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

function adminClient(): SupabaseClient {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeShopDomain(raw: string): string {
  const host = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .split("/")[0] || "";
  if (!host) return "";
  if (/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(host)) return host;
  if (/^[a-z0-9][a-z0-9-]*$/i.test(host)) return `${host}.myshopify.com`;
  return "";
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64UrlToString(b64u: string): string {
  const padded = b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function stateSecret(): string {
  return SHOPIFY_CLIENT_SECRET || SUPABASE_SERVICE_ROLE_KEY || "mps-shopify-oauth";
}

async function hmacSha256Bytes(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return new Uint8Array(sig);
}

interface SignedShopifyState {
  nonce: string;
  exp: number;
  site_id: string;
  shop: string;
  origin: string | null;
}

async function createSignedState(payload: Omit<SignedShopifyState, "nonce" | "exp">): Promise<string> {
  const full: SignedShopifyState = {
    nonce: crypto.randomUUID(),
    exp: Date.now() + 20 * 60 * 1000,
    ...payload,
  };
  const encoded = toBase64Url(new TextEncoder().encode(JSON.stringify(full)));
  const sig = toBase64Url(await hmacSha256Bytes(stateSecret(), encoded));
  return `${encoded}.${sig}`;
}

async function verifySignedState(state: string): Promise<SignedShopifyState | null> {
  const parts = String(state || "").split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = toBase64Url(await hmacSha256Bytes(stateSecret(), encoded));
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(fromBase64UrlToString(encoded)) as SignedShopifyState;
    if (!parsed?.site_id || !parsed?.shop || Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function verifyShopifyQueryHmac(url: URL): Promise<boolean> {
  if (!SHOPIFY_CLIENT_SECRET) return false;
  const provided = (url.searchParams.get("hmac") || "").trim().toLowerCase();
  if (!provided) return false;
  const entries: Array<[string, string]> = [];
  url.searchParams.forEach((value, key) => {
    if (key !== "hmac" && key !== "signature") {
      entries.push([key, value]);
    }
  });
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  const message = entries.map(([k, v]) => `${k}=${v}`).join("&");
  const expected = toHex(await hmacSha256Bytes(SHOPIFY_CLIENT_SECRET, message));
  return expected === provided;
}

function getRedirectUri(): string {
  const custom = (Deno.env.get("SHOPIFY_OAUTH_REDIRECT_URI") || "").trim();
  if (custom) return custom;
  return `${SUPABASE_URL}/functions/v1/shopify-oauth`;
}

async function requireManager(admin: SupabaseClient, req: Request): Promise<void> {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("未登入");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new Error("登入狀態已失效，請重新登入");

  const byAuth = await admin
    .from("users")
    .select("staff_id")
    .eq("auth_user_id", data.user.id)
    .maybeSingle();
  let staffId = (byAuth.data as { staff_id?: string | null } | null)?.staff_id ?? null;
  if (!staffId && data.user.email) {
    const byEmail = await admin
      .from("users")
      .select("staff_id")
      .eq("email", data.user.email.trim().toLowerCase())
      .limit(1)
      .maybeSingle();
    staffId = (byEmail.data as { staff_id?: string | null } | null)?.staff_id ?? null;
  }
  let userRole = "";
  if (staffId) {
    const staff = await admin.from("staffs").select("user_role").eq("id", staffId).maybeSingle();
    userRole = String((staff.data as { user_role?: string | null } | null)?.user_role || "");
  }
  if (!canManageAltPilot(resolveAccessRole(userRole))) {
    throw new Error("只有管理人員可以建立 Shopify OAuth 授權連結");
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders, status: 200 });
  }

  const admin = adminClient();
  const url = new URL(req.url);

  // OAuth Callback (GET)
  if (req.method === "GET") {
    const code = (url.searchParams.get("code") || "").trim();
    const shop = normalizeShopDomain(url.searchParams.get("shop") || "");
    const stateRaw = (url.searchParams.get("state") || "").trim();
    if (!code || !shop || !stateRaw) {
      return htmlCallbackPage(false, "Shopify OAuth 參數不完整", "缺少 code、shop 或 state。", null);
    }
    const verifiedState = await verifySignedState(stateRaw);
    if (!verifiedState || verifiedState.shop !== shop) {
      return htmlCallbackPage(false, "Shopify OAuth 驗證失敗", "授權連結已過期或 shop 不符，請回 ALT 助手重新複製連結。", null);
    }
    const validHmac = await verifyShopifyQueryHmac(url);
    if (!validHmac) {
      return htmlCallbackPage(false, "Shopify HMAC 驗證失敗", "請確認 SHOPIFY_CLIENT_SECRET 設定正確。", verifiedState.origin);
    }
    if (!vaultConfigured()) {
      return htmlCallbackPage(false, "缺少 CONTENT_VAULT_KEY", "請先設定 CONTENT_VAULT_KEY 以加密保存 Shopify token。", verifiedState.origin);
    }

    const tokenResp = await fetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: SHOPIFY_CLIENT_ID,
        client_secret: SHOPIFY_CLIENT_SECRET,
        code,
      }),
    });
    const tokenPayload = (await tokenResp.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
    const accessToken = String(tokenPayload?.access_token || "").trim();
    if (!tokenResp.ok || !accessToken) {
      return htmlCallbackPage(
        false,
        "換取 Shopify Access Token 失敗",
        tokenPayload?.error_description || `HTTP ${tokenResp.status}`,
        verifiedState.origin,
      );
    }

    const sealed = await sealCredential(JSON.stringify({ token: accessToken, shop }), accessToken);

    // 確保 content_sites 主檔列存在（避免 content_site_credentials FK 23503）
    await admin
      .from("content_sites")
      .upsert(
        { website_profile_id: verifiedState.site_id, adapter: "shopify" },
        { onConflict: "website_profile_id", ignoreDuplicates: true },
      );

    const { error: credError } = await admin.from("content_site_credentials").upsert(
      {
        site_id: verifiedState.site_id,
        kind: "shopify_admin",
        ciphertext: sealed.ciphertext,
        fingerprint: sealed.fingerprint,
        status: "active",
        last_verified_at: new Date().toISOString(),
      },
      { onConflict: "site_id,kind" },
    );
    if (credError) {
      return htmlCallbackPage(false, "儲存 Shopify 憑證失敗", credError.message, verifiedState.origin);
    }

    // 同步啟用 alt_site_targets，讓批准後可立即 1–2 秒 API 直填
    const { data: existingTarget } = await admin
      .from("alt_site_targets")
      .select("id")
      .eq("site_id", verifiedState.site_id)
      .maybeSingle();
    if (existingTarget?.id) {
      await admin
        .from("alt_site_targets")
        .update({
          platform: "shopify",
          shopify_shop_domain: shop,
          sync_enabled: true,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existingTarget.id);
    } else {
      const { data: siteRow } = await admin
        .from("webandsystem_list")
        .select("domain_url")
        .eq("id", verifiedState.site_id)
        .maybeSingle();
      await admin.from("alt_site_targets").insert({
        site_id: verifiedState.site_id,
        canonical_url: String(siteRow?.domain_url || `https://${shop}`),
        platform: "shopify",
        shopify_shop_domain: shop,
        sync_enabled: true,
      });
    }

    return htmlCallbackPage(
      true,
      "Shopify 授權成功！",
      `已綁定 ${shop} 至站點 ${verifiedState.site_id}，GrokBot 現可直接秒級寫入 Shopify ALT。`,
      verifiedState.origin,
    );
  }

  if (req.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
  }

  try {
    const body = ((await req.json().catch(() => ({}))) || {}) as Record<string, unknown>;
    const action = String(body.action || "status").trim();
    const siteId = String(body.site_id || "").trim();
    const configured = Boolean(SHOPIFY_CLIENT_ID && SHOPIFY_CLIENT_SECRET);

    if (action === "status") {
      let connected = false;
      let fingerprint = "";
      if (siteId) {
        const { data } = await admin
          .from("content_site_credentials")
          .select("fingerprint, status")
          .eq("site_id", siteId)
          .eq("kind", "shopify_admin")
          .maybeSingle();
        connected = Boolean(data);
        fingerprint = String(data?.fingerprint || "");
      }
      return jsonResponse({
        ok: true,
        configured,
        connected,
        fingerprint,
        redirect_uri: getRedirectUri(),
      });
    }

    if (action === "start") {
      await requireManager(admin, req);
      if (!configured) {
        return jsonResponse(
          {
            ok: false,
            code: "shopify_oauth_not_configured",
            error:
              "尚未在 Supabase Secrets 設定 SHOPIFY_CLIENT_ID 與 SHOPIFY_CLIENT_SECRET；你也可在站點憑證存入 Dev Dashboard client_id/client_secret 或使用本機 Chrome Bridge 填入。",
          },
          400,
        );
      }
      if (!siteId) {
        return jsonResponse({ ok: false, code: "missing_site_id", error: "缺少 site_id" }, 400);
      }
      const shop = normalizeShopDomain(String(body.shop_domain || ""));
      if (!shop) {
        return jsonResponse(
          {
            ok: false,
            code: "missing_shop_domain",
            error: "請先在頁面分析或站點設定提供 xxx.myshopify.com 網域",
          },
          400,
        );
      }
      const originRaw = String(body.return_origin || "").trim();
      const origin = /^https?:\/\//i.test(originRaw) ? new URL(originRaw).origin : null;
      const state = await createSignedState({ site_id: siteId, shop, origin });
      const redirectUri = getRedirectUri();
      const authUrl = new URL(`https://${shop}/admin/oauth/authorize`);
      authUrl.searchParams.set("client_id", SHOPIFY_CLIENT_ID);
      authUrl.searchParams.set("scope", SHOPIFY_SCOPES);
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("state", state);

      return jsonResponse({
        ok: true,
        authorization_url: authUrl.href,
        redirect_uri: redirectUri,
        shop_domain: shop,
      });
    }

    return jsonResponse({ ok: false, error: `不支援的 action：${action}` }, 400);
  } catch (error) {
    return jsonResponse(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      400,
    );
  }
});
