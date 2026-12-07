/**
 * Framer team plugin API.
 *
 * This function is intentionally unauthenticated at the JWT layer: the plugin
 * runs inside Framer and has no Supabase session. Every call after `pair` must
 * carry the opaque plugin token issued by `pair`; only its SHA-256 hash is
 * stored. All table access uses the service role.
 *
 * Actions:
 *   pair       { code, project_id, project_name } -> { token, site_target_id, project_id }
 *   heartbeat  { token, project_id } -> { online, task }
 *   complete   { token, task_id, status, result, error } -> { ok }
 */

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function error(code: string, message: string, status = 400): Response {
  return json({ ok: false, code, error: message }, status);
}

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase service role env missing");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function normalizeProjectId(value: unknown): string {
  return asString(value).trim();
}

async function findSessionByToken(admin, token: string) {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const { data, error: queryError } = await admin
    .from("alt_plugin_sessions")
    .select("id, site_target_id, project_id, status, expires_at")
    .eq("token_hash", tokenHash)
    .eq("status", "paired")
    .maybeSingle();
  if (queryError) throw queryError;
  return data;
}

async function handlePair(admin, body: Record<string, unknown>): Promise<Response> {
  const code = asString(body.code).replace(/\D/g, "").slice(0, 8);
  const projectId = normalizeProjectId(body.project_id);
  if (!code) return error("missing_code", "請輸入配對碼", 400);
  if (!projectId) return error("missing_project", "取不到 Framer 專案 ID", 400);

  const { data: session, error: lookupError } = await admin
    .from("alt_plugin_sessions")
    .select("id, site_target_id, project_id, status, expires_at, token_hash")
    .eq("pairing_code", code)
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (!session) return error("invalid_code", "配對碼不正確或已使用", 404);
  if (session.status !== "pending") return error("code_used", "配對碼已使用，請在 MPS 重新產生", 409);
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    return error("code_expired", "配對碼已過期，請在 MPS 重新產生", 410);
  }
  // Framer's plugin API exposes a hashed project id, not the dashboard project id.
  // The one-time code is already bound to a site target, so accept the plugin's
  // opaque project id and store it for heartbeat matching.

  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();
  const { error: updateError } = await admin
    .from("alt_plugin_sessions")
    .update({
      project_id: projectId,
      token_hash: tokenHash,
      status: "paired",
      paired_at: now,
      last_seen_at: now,
      updated_at: now,
    })
    .eq("id", session.id);
  if (updateError) throw updateError;

  return json({
    ok: true,
    token,
    site_target_id: session.site_target_id,
    project_id: projectId,
  });
}

async function handleHeartbeat(admin, body: Record<string, unknown>): Promise<Response> {
  const token = asString(body.token).trim();
  const projectId = normalizeProjectId(body.project_id);
  if (!token) return error("missing_token", "插件尚未配對", 401);
  const session = await findSessionByToken(admin, token);
  if (!session) return error("invalid_token", "配對已失效，請在 MPS 重新配對", 401);
  if (projectId && session.project_id && projectId !== session.project_id) {
    return error("project_mismatch", "這個配對不屬於目前的 Framer 專案", 409);
  }

  const now = new Date().toISOString();
  await admin
    .from("alt_plugin_sessions")
    .update({ last_seen_at: now, updated_at: now })
    .eq("id", session.id);

  const { data: task, error: taskError } = await admin
    .from("alt_plugin_tasks")
    .select("id, payload, status, created_at")
    .eq("site_target_id", session.site_target_id)
    .in("status", ["pending", "delivered"])
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (taskError) throw taskError;

  if (task && task.status === "pending") {
    await admin
      .from("alt_plugin_tasks")
      .update({ status: "delivered", delivered_at: now })
      .eq("id", task.id);
  }

  return json({
    ok: true,
    online: true,
    site_target_id: session.site_target_id,
    task: task ? { id: task.id, payload: task.payload } : null,
  });
}

async function handleComplete(admin, body: Record<string, unknown>): Promise<Response> {
  const token = asString(body.token).trim();
  const taskId = asString(body.task_id).trim();
  const status = asString(body.status).trim();
  if (!token) return error("missing_token", "插件尚未配對", 401);
  if (!taskId) return error("missing_task", "缺少 task id", 400);
  if (!["completed", "cancelled", "failed"].includes(status)) {
    return error("invalid_status", "不支援的 task 狀態", 400);
  }
  const session = await findSessionByToken(admin, token);
  if (!session) return error("invalid_token", "配對已失效，請在 MPS 重新配對", 401);

  const now = new Date().toISOString();
  const { data: task, error: taskError } = await admin
    .from("alt_plugin_tasks")
    .select("id, site_target_id")
    .eq("id", taskId)
    .maybeSingle();
  if (taskError) throw taskError;
  if (!task) return error("task_not_found", "找不到 task", 404);
  if (task.site_target_id !== session.site_target_id) {
    return error("task_forbidden", "這個 task 不屬於目前的站點", 403);
  }

  const { error: updateError } = await admin
    .from("alt_plugin_tasks")
    .update({
      status,
      completed_at: now,
      result: body.result ?? null,
      error: asString(body.error).slice(0, 1000) || null,
    })
    .eq("id", taskId);
  if (updateError) throw updateError;

  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders, status: 200 });
  if (req.method !== "POST") return error("method_not_allowed", "只接受 POST", 405);

  try {
    const admin = adminClient();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = asString(body.action);
    if (action === "pair") return await handlePair(admin, body);
    if (action === "heartbeat") return await handleHeartbeat(admin, body);
    if (action === "complete") return await handleComplete(admin, body);
    return error("invalid_action", `未知的 action：${action || "（空白）"}`, 400);
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    return error("server_error", message, 500);
  }
});
