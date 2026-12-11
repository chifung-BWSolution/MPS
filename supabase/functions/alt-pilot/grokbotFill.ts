/**
 * ALT Pilot · GrokBot 填入。
 * 所有平台先交給雲端 Grok Bot，用它已登入的工作階段操作編輯器。
 * webhook 沒有設定或連不上時，才改由本機 Chrome Bridge 模擬操作。
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildGrokBotCloudFillBody,
  inferAltFillPlatform,
  resolveAltFillTarget,
  resolveGrokbotEditorUrl,
  resolveGrokbotFillRoute,
} from "../../../src/lib/altFillTargets.ts";
import { buildSyncIdempotencyKey, stableHashHex } from "../../../src/lib/altHash.ts";
import { canManageAltPilot } from "../../../src/lib/altPermissions.ts";
import { targetAltOf } from "../../../src/lib/altSync.ts";
import type {
  AltGrokbotFillItemPayload,
  AltGrokbotFillItemResult,
  AltGrokbotFillResponse,
  AltGrokbotFillTaskPayload,
  AltGrokbotStatusResponse,
  AltGrokbotTaskRow,
  AltPlatform,
  AltRunRow,
  AltSiteTargetRow,
  AltSuggestionRow,
} from "../../../src/lib/altTypes.ts";
import { loadFramerConnection } from "../_shared/framer-mcp.ts";
import { loadSiteTargetById, resolveSiteTargetForRun } from "./siteTargetStore.ts";
import { buildPreflight, executeSync } from "./syncService.ts";

const WORKER_ONLINE_WINDOW_MS = 90 * 1000;

function isMissingTable(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const code = String(shape?.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /relation .* does not exist|could not find the table|schema cache/i.test(
    [shape?.message, shape?.details].filter(Boolean).join(" "),
  );
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

async function readWorkerHeartbeat(admin: SupabaseClient): Promise<{
  online: boolean;
  workerId: string;
  profileName: string;
  lastSeenAt: string;
}> {
  const cutoff = new Date(Date.now() - WORKER_ONLINE_WINDOW_MS).toISOString();
  try {
    const { data, error } = await admin
      .from("alt_grokbot_workers")
      .select("worker_id, profile_name, last_seen_at, status")
      .gte("last_seen_at", cutoff)
      .neq("status", "offline")
      .order("last_seen_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) {
      return { online: false, workerId: "", profileName: "Login", lastSeenAt: "" };
    }
    return {
      online: true,
      workerId: asString(data.worker_id),
      profileName: asString(data.profile_name, "Login"),
      lastSeenAt: asString(data.last_seen_at),
    };
  } catch {
    return { online: false, workerId: "", profileName: "Login", lastSeenAt: "" };
  }
}

async function isFramerOAuthConnected(admin: SupabaseClient): Promise<boolean> {
  try {
    const conn = await loadFramerConnection(admin);
    return Boolean(conn?.access_token || conn?.refresh_token);
  } catch {
    return false;
  }
}

async function hasShopifyCredential(admin: SupabaseClient, siteId: string | null): Promise<boolean> {
  if (!siteId) return false;
  try {
    const { data, error } = await admin
      .from("content_site_credentials")
      .select("id")
      .eq("site_id", siteId)
      .eq("kind", "shopify_admin")
      .maybeSingle();
    if (error) return false;
    return Boolean(data?.id);
  } catch {
    return false;
  }
}

export async function getGrokbotStatus(
  admin: SupabaseClient,
  params: { siteId?: string | null; runId?: string | null },
): Promise<AltGrokbotStatusResponse> {
  let effectiveSiteId = (params.siteId || "").trim() || null;
  let shopDomain = "";
  if (params.runId) {
    const { data: runRow } = await admin
      .from("alt_runs")
      .select("site_id, platform_meta")
      .eq("id", params.runId)
      .maybeSingle();
    if (runRow) {
      effectiveSiteId = effectiveSiteId || (runRow.site_id ? String(runRow.site_id) : null);
      const meta = runRow.platform_meta as { shopify_shop_domain?: string } | null;
      shopDomain = asString(meta?.shopify_shop_domain).trim();
    }
  }
  if (!shopDomain && effectiveSiteId) {
    const { data: targetRow } = await admin
      .from("alt_site_targets")
      .select("shopify_shop_domain")
      .eq("site_id", effectiveSiteId)
      .maybeSingle();
    shopDomain = asString(targetRow?.shopify_shop_domain).trim();
  }

  const [worker, framerConnected, shopifySiteConnected] = await Promise.all([
    readWorkerHeartbeat(admin),
    isFramerOAuthConnected(admin),
    hasShopifyCredential(admin, effectiveSiteId),
  ]);

  const shopifyOAuthConfigured = Boolean(
    (Deno.env.get("SHOPIFY_CLIENT_ID") || "").trim() &&
      (Deno.env.get("SHOPIFY_CLIENT_SECRET") || "").trim(),
  );
  const cloudConfigured = Boolean(
    (Deno.env.get("GROK_BOT_FILL_WEBHOOK_URL") || "").trim() &&
      (Deno.env.get("GROK_BOT_FILL_WEBHOOK_TOKEN") || "").trim(),
  );

  return {
    worker_online: worker.online,
    cloud_configured: cloudConfigured,
    worker_id: worker.workerId,
    profile_name: worker.profileName,
    last_seen_at: worker.lastSeenAt,
    framer_connected: framerConnected,
    shopify_oauth_configured: shopifyOAuthConfigured,
    shopify_site_connected: shopifySiteConnected,
    shopify_shop_domain: shopDomain,
  };
}

async function ensureShopifyTargetEnabled(
  admin: SupabaseClient,
  run: AltRunRow,
  existingTarget: AltSiteTargetRow | null,
  shopDomain: string,
): Promise<AltSiteTargetRow | null> {
  if (existingTarget) {
    if (existingTarget.sync_enabled && existingTarget.shopify_shop_domain === shopDomain) {
      return existingTarget;
    }
    const { data, error } = await admin
      .from("alt_site_targets")
      .update({
        platform: "shopify",
        shopify_shop_domain: shopDomain,
        sync_enabled: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingTarget.id)
      .select("*")
      .single();
    if (!error && data) return data as AltSiteTargetRow;
    return existingTarget;
  }

  if (!run.site_id) return null;
  const { data, error } = await admin
    .from("alt_site_targets")
    .insert({
      site_id: run.site_id,
      canonical_url: run.page_url,
      platform: "shopify",
      shopify_shop_domain: shopDomain,
      sync_enabled: true,
    })
    .select("*")
    .single();
  if (error || !data) return null;
  return data as AltSiteTargetRow;
}

async function loadManualPublishUrl(admin: SupabaseClient, siteId: string | null): Promise<string> {
  const id = asString(siteId);
  if (!id) return "";
  const { data, error } = await admin
    .from("content_sites")
    .select("manual_publish_url")
    .eq("website_profile_id", id)
    .maybeSingle();
  if (error) return "";
  return asString((data as { manual_publish_url?: string } | null)?.manual_publish_url);
}

function editorUrlFor(params: {
  platform: AltPlatform;
  run: AltRunRow;
  siteTarget: AltSiteTargetRow | null;
  manualPublishUrl?: string | null;
}): string {
  const editor = resolveGrokbotEditorUrl({
    platform: params.platform,
    pageUrl: params.run.page_url,
    siteTarget: params.siteTarget,
    runMeta: params.run.platform_meta ?? null,
    manualPublishUrl: params.manualPublishUrl,
  });
  return editor || resolveAltFillTarget({
    platform: params.platform,
    pageUrl: params.run.page_url,
    siteTarget: params.siteTarget,
    runMeta: params.run.platform_meta ?? null,
  }).url;
}

async function enqueueBridgeFillTask(params: {
  admin: SupabaseClient;
  run: AltRunRow;
  platform: AltPlatform;
  siteTarget: AltSiteTargetRow | null;
  suggestions: AltSuggestionRow[];
  publish: boolean;
  appUserId: string | null;
  manualPublishUrl?: string | null;
}): Promise<{ taskId: string; results: AltGrokbotFillItemResult[] }> {
  const { admin, run, platform, siteTarget, suggestions, publish, appUserId } = params;
  const adminUrl = editorUrlFor(params);

  const items: AltGrokbotFillItemPayload[] = suggestions.map((suggestion) => {
    const afterAlt = targetAltOf(suggestion);
    const imageKey = asString(suggestion.image_key) || suggestion.id;
    return {
      suggestion_id: suggestion.id,
      image_key: imageKey,
      image_url: asString(suggestion.image_url),
      filename: asString(suggestion.filename),
      dom_path: asString(suggestion.dom_path),
      before_alt: asString(suggestion.current_alt),
      after_alt: afterAlt,
      decorative: Boolean(suggestion.decorative),
      idempotency_key: buildSyncIdempotencyKey({
        pageUrl: run.page_url,
        imageKey,
        targetAlt: afterAlt,
        externalObjectId: asString(suggestion.external_object_id) || "bridge",
      }),
    };
  });

  const batchIdempotencyKey = stableHashHex(
    `fill|${run.id}|${items.map((item) => item.idempotency_key).sort().join(",")}`,
  );

  // 冪等去重：同批尚在 pending/running 時直接複用既有 task
  const { data: existingTask, error: lookupError } = await admin
    .from("alt_grokbot_tasks")
    .select("id")
    .eq("idempotency_key", batchIdempotencyKey)
    .in("status", ["pending", "running"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lookupError && isMissingTable(lookupError)) {
    throw new Error("alt_grokbot_tasks 資料表尚未建立，請先執行 migration 20261208143000_alt_grokbot.sql。");
  }

  let taskId = asString(existingTask?.id);
  if (!taskId) {
    const payload: AltGrokbotFillTaskPayload = {
      platform,
      site_id: run.site_id,
      site_url: siteTarget?.canonical_url || run.page_url,
      admin_url: adminUrl || run.page_url,
      page_url: run.page_url,
      publish,
      items,
    };
    const { data: created, error: insertError } = await admin
      .from("alt_grokbot_tasks")
      .insert({
        kind: "fill_alt",
        run_id: run.id,
        site_id: run.site_id,
        site_target_id: siteTarget?.id ?? null,
        platform,
        page_url: run.page_url,
        status: "pending",
        idempotency_key: batchIdempotencyKey,
        payload,
        progress: { done: 0, total: items.length },
        created_by: appUserId,
      })
      .select("id")
      .single();
    if (insertError) throw insertError;
    taskId = asString(created?.id);
  }

  await admin
    .from("alt_suggestions")
    .update({ sync_status: "pending" })
    .in("id", suggestions.map((row) => row.id));

  const results: AltGrokbotFillItemResult[] = items.map((item) => ({
    suggestion_id: item.suggestion_id,
    image_key: item.image_key,
    status: "queued",
    note: "已派發至本機 Chrome \"Login\" Bridge 等待填入",
  }));

  return { taskId, results };
}

async function dispatchCloudGrokBot(
  admin: SupabaseClient,
  params: {
    run: AltRunRow;
    platform: AltPlatform;
    siteTarget: AltSiteTargetRow | null;
    suggestions: AltSuggestionRow[];
    publish: boolean;
    appUserId: string | null;
    manualPublishUrl?: string | null;
  },
): Promise<AltGrokbotFillResponse> {
  const { run, platform, siteTarget, suggestions, publish, appUserId } = params;
  const adminUrl = editorUrlFor(params);
  const body = buildGrokBotCloudFillBody({
    platform,
    pageUrl: run.page_url,
    adminUrl: adminUrl || run.page_url,
    siteUrl: siteTarget?.canonical_url || run.page_url,
    publish,
    items: suggestions.map((suggestion) => ({
      suggestion_id: suggestion.id,
      filename: asString(suggestion.filename),
      image_url: asString(suggestion.image_url),
      before_alt: asString(suggestion.current_alt),
      after_alt: targetAltOf(suggestion),
      decorative: Boolean(suggestion.decorative),
    })),
  });
  const webhookUrl = (Deno.env.get("GROK_BOT_FILL_WEBHOOK_URL") || "").trim();
  const webhookToken = (Deno.env.get("GROK_BOT_FILL_WEBHOOK_TOKEN") || "").trim();
  const results: AltGrokbotFillItemResult[] = suggestions.map((row) => ({
    suggestion_id: row.id,
    image_key: asString(row.image_key) || row.id,
    status: "failed",
    note: "雲端 Grok Bot 尚未接受這次填入",
  }));
  if (!webhookUrl || !webhookToken) {
    return {
      route: "grok_bot_cloud",
      platform,
      status: "failed",
      task_id: null,
      job_id: null,
      oauth_provider: null,
      oauth_url: null,
      worker_online: false,
      summary: { total: suggestions.length, synced: 0, queued: 0, conflict: 0, failed: suggestions.length },
      results,
      message: "雲端 Grok Bot 的 webhook 尚未設定（GROK_BOT_FILL_WEBHOOK_URL / GROK_BOT_FILL_WEBHOOK_TOKEN）。",
    };
  }

  // Task-first：先建立持久化任務，再派發。這樣 webhook 失敗、worker 休眠或
  // callback 遺失時，頁面仍然有 task 可以顯示「排隊／失敗／超時」。
  const { data: pendingTask, error: pendingError } = await admin
    .from("alt_grokbot_tasks")
    .insert({
      kind: "fill_alt",
      run_id: run.id,
      site_id: run.site_id,
      site_target_id: siteTarget?.id ?? null,
      platform,
      page_url: run.page_url,
      status: "pending",
      payload: { ...body, context: body.context.slice(0, 4000) },
      progress: { done: 0, total: suggestions.length },
      attempts: 0,
      created_by: appUserId,
    })
    .select("id")
    .maybeSingle();
  if (pendingError || !pendingTask?.id) {
    return {
      route: "grok_bot_cloud",
      platform,
      status: "failed",
      task_id: null,
      job_id: null,
      oauth_provider: null,
      oauth_url: null,
      worker_online: false,
      summary: { total: suggestions.length, synced: 0, queued: 0, conflict: 0, failed: suggestions.length },
      results,
      message: `建立 Grok Bot 任務失敗：${pendingError?.message || "沒有 task id"}`,
    };
  }

  const taskId = String(pendingTask.id);
  const callbackUrl = `${(Deno.env.get("SUPABASE_URL") || "").replace(/\/$/, "")}/functions/v1/alt-pilot`;
  const dispatchBody = {
    ...body,
    task_id: taskId,
    callback_url: callbackUrl,
    callback_token: webhookToken,
    context: [
      body.context,
      "",
      "[完成後必要] 用終端機 POST 到以下 callback_url，body 必須包含：",
      `callback_url=${callbackUrl}`,
      `callback_token=${webhookToken}`,
      `task_id=${taskId}`,
      '{"task_id":"' + taskId + '","results":[{"suggestion_id":"...","image_key":"...","status":"synced|conflict|failed","note":"..."}]}',
      `Authorization: Bearer ${webhookToken}`,
      "callback 失敗時也要在 chat 回報 callback_failed，不要靜默成功。",
    ].join("\n"),
  };

  let response: Response;
  try {
    response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${webhookToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(dispatchBody),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const now = new Date().toISOString();
    await admin
      .from("alt_grokbot_tasks")
      .update({
        status: "failed",
        last_error: `dispatch_failed: ${message.slice(0, 300)}`,
        completed_at: now,
        updated_at: now,
      })
      .eq("id", taskId);
    return {
      route: "grok_bot_cloud",
      platform,
      status: "failed",
      task_id: taskId,
      job_id: null,
      oauth_provider: null,
      oauth_url: null,
      worker_online: false,
      summary: { total: suggestions.length, synced: 0, queued: 0, conflict: 0, failed: suggestions.length },
      results,
      message: `雲端 Grok Bot 沒有連上：${message.slice(0, 160)}`,
    };
  }

  const accepted = response.status >= 200 && response.status < 300;
  const note = accepted ? "已排隊，等待 Grok Bot 接手" : `Webhook 派發失敗（HTTP ${response.status}）`;
  const queuedResults: AltGrokbotFillItemResult[] = suggestions.map((row) => ({
    suggestion_id: row.id,
    image_key: asString(row.image_key) || row.id,
    status: accepted ? "queued" : "failed",
    note,
  }));
  const now = new Date().toISOString();
  if (accepted) {
    const deadline = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await admin
      .from("alt_grokbot_tasks")
      .update({
        status: "running",
        dispatched_at: now,
        deadline_at: deadline,
        attempts: 1,
        updated_at: now,
      })
      .eq("id", taskId);
    await admin
      .from("alt_suggestions")
      .update({ sync_status: "pending" })
      .in("id", suggestions.map((row) => row.id));
  } else {
    await admin
      .from("alt_grokbot_tasks")
      .update({
        status: "failed",
        last_error: `dispatch_failed: HTTP ${response.status}`,
        completed_at: now,
        updated_at: now,
      })
      .eq("id", taskId);
  }
  return {
    route: "grok_bot_cloud",
    platform,
    status: accepted ? "queued" : "failed",
    task_id: taskId,
    job_id: null,
    oauth_provider: null,
    oauth_url: null,
    worker_online: false,
    summary: {
      total: suggestions.length,
      synced: 0,
      queued: accepted ? suggestions.length : 0,
      conflict: 0,
      failed: accepted ? 0 : suggestions.length,
    },
    results: queuedResults,
    message: accepted
      ? `已排隊（task ${taskId.slice(0, 8)}），等待 Grok Bot 接手；完成前會保持「已派發／執行中」。`
      : note,
  };
}

export async function executeGrokbotFill(
  admin: SupabaseClient,
  params: {
    runId: string;
    suggestionIds: string[];
    siteTargetId?: string;
    publish?: boolean;
    enqueueOffline?: boolean;
    appUserId: string | null;
    roleTag: string | null;
  },
): Promise<AltGrokbotFillResponse> {
  if (!canManageAltPilot(params.roleTag)) {
    throw new Error("只有管理人員可以透過 GrokBot 自動填入線上網站。");
  }
  if (!params.runId) throw new Error("缺少 run_id");
  const ids = Array.from(new Set(params.suggestionIds.map((id) => String(id || "").trim()).filter(Boolean)));
  if (ids.length === 0) throw new Error("請至少選擇一張已批准的圖片。");

  const { data: runData, error: runError } = await admin
    .from("alt_runs")
    .select("*")
    .eq("id", params.runId)
    .maybeSingle();
  if (runError) throw runError;
  if (!runData) throw new Error("找不到這次 ALT 分析紀錄。");
  const run = runData as AltRunRow;

  const { data: suggestionRows, error: suggestionError } = await admin
    .from("alt_suggestions")
    .select("*")
    .eq("run_id", run.id)
    .in("id", ids);
  if (suggestionError) throw suggestionError;
  const suggestions = ((suggestionRows || []) as AltSuggestionRow[]).filter(
    (row) => row.status === "approved",
  );
  if (suggestions.length === 0) {
    throw new Error("沒有可填入的已批准 ALT 建議。");
  }

  let siteTarget: AltSiteTargetRow | null = params.siteTargetId
    ? await loadSiteTargetById(admin, params.siteTargetId)
    : await resolveSiteTargetForRun(admin, {
        siteId: run.site_id,
        siteTargetId: run.site_target_id ?? null,
      });

  const platform = inferAltFillPlatform({
    siteTarget,
    runMeta: run.platform_meta ?? null,
    runPlatform: run.platform ?? null,
  });

  const shopDomain =
    asString(siteTarget?.shopify_shop_domain).trim() ||
    asString(run.platform_meta?.shopify_shop_domain).trim();
  const framerProjectConfigured = Boolean(
    asString(siteTarget?.framer_project_id).trim() ||
      asString(siteTarget?.framer_project_url).trim(),
  );

  const [worker, framerConnected, shopifyCredentialConnected, manualPublishUrl] = await Promise.all([
    readWorkerHeartbeat(admin),
    isFramerOAuthConnected(admin),
    hasShopifyCredential(admin, run.site_id),
    loadManualPublishUrl(admin, run.site_id),
  ]);

  const decision = resolveGrokbotFillRoute({
    platform,
    framerProjectConfigured,
    framerConnected,
    shopifyShopConfigured: Boolean(shopDomain),
    shopifyCredentialConnected,
    workerOnline: worker.online,
    enqueueOffline: params.enqueueOffline,
  });

  if (decision.route === "grok_bot_cloud") {
    const cloud = await dispatchCloudGrokBot(admin, {
      run,
      platform,
      siteTarget,
      suggestions,
      publish: true,
      appUserId: params.appUserId,
      manualPublishUrl,
    });
    if (cloud.status !== "failed" || (!worker.online && !params.enqueueOffline)) {
      return cloud;
    }
    const queued = await enqueueBridgeFillTask({
      admin,
      run,
      platform,
      siteTarget,
      suggestions,
      publish: true,
      appUserId: params.appUserId,
      manualPublishUrl,
    });
    return {
      route: "chrome_login_bridge",
      platform,
      status: "queued",
      task_id: queued.taskId,
      job_id: null,
      oauth_provider: null,
      oauth_url: null,
      worker_online: worker.online,
      summary: { total: suggestions.length, synced: 0, queued: suggestions.length, conflict: 0, failed: 0 },
      results: queued.results,
      message: `雲端 Grok Bot 未能啟動，已改由本機 Chrome Bridge 在已登入的編輯器填入（${suggestions.length} 張）。`,
    };
  }

  // Tier 1：Framer OAuth MCP / Shopify OAuth API 秒級直填
  if (decision.route === "framer_oauth_mcp" || decision.route === "shopify_oauth_api") {
    try {
      if (decision.route === "shopify_oauth_api") {
        siteTarget = await ensureShopifyTargetEnabled(admin, run, siteTarget, shopDomain);
      }
      if (!siteTarget) {
        throw new Error("無法自動建立站點同步目標設定。");
      }

      const preflight = await buildPreflight(admin, {
        runId: run.id,
        siteTargetId: siteTarget.id,
        suggestionIds: suggestions.map((row) => row.id),
        appUserId: params.appUserId,
      });

      if (preflight.can_sync) {
        const synced = await executeSync(admin, {
          jobId: preflight.job_id,
          confirm: true,
          publish: true,
        });
        const itemByKey = new Map(synced.items.map((item) => [item.image_key, item]));
        const results: AltGrokbotFillItemResult[] = suggestions.map((row) => {
          const key = asString(row.image_key) || row.id;
          const syncedItem = itemByKey.get(key);
          const mappedStatus: AltGrokbotFillItemResult["status"] =
            syncedItem?.status === "succeeded"
              ? "synced"
              : syncedItem?.status === "conflict"
                ? "conflict"
                : "failed";
          return {
            suggestion_id: row.id,
            image_key: key,
            status: mappedStatus,
            note:
              syncedItem?.error_message ||
              (mappedStatus === "synced" ? "已透過雲端 API 直填完成" : "未能自動映射此圖"),
          };
        });
        const summary = {
          total: results.length,
          synced: results.filter((r) => r.status === "synced").length,
          queued: 0,
          conflict: results.filter((r) => r.status === "conflict").length,
          failed: results.filter((r) => r.status === "failed").length,
        };
        return {
          route: decision.route,
          platform,
          status:
            summary.synced === summary.total
              ? "succeeded"
              : summary.synced > 0
                ? "partial"
                : "failed",
          task_id: null,
          job_id: preflight.job_id,
          oauth_provider: null,
          oauth_url: null,
          worker_online: worker.online,
          summary,
          results,
          message:
            summary.synced === summary.total
              ? `GrokBot 已透過 ${decision.route === "framer_oauth_mcp" ? "Framer OAuth" : "Shopify API"} 直填 ${summary.synced} 張 ALT。`
              : `GrokBot 直填 ${summary.synced}/${summary.total} 張（衝突 ${summary.conflict}、失敗 ${summary.failed}）。`,
        };
      }

      // 若雲端 preflight 找不到對應圖層，且本機 Bridge 在線，自動降級交給本機 Chrome "Login" 填
      if (worker.online) {
        const queued = await enqueueBridgeFillTask({
          admin,
          run,
          platform,
          siteTarget,
          suggestions,
          publish: true,
          appUserId: params.appUserId,
          manualPublishUrl,
        });
        return {
          route: "chrome_login_bridge",
          platform,
          status: "queued",
          task_id: queued.taskId,
          job_id: preflight.job_id,
          oauth_provider: null,
          oauth_url: null,
          worker_online: true,
          summary: { total: suggestions.length, synced: 0, queued: suggestions.length, conflict: 0, failed: 0 },
          results: queued.results,
          message: `雲端 API 未定位到部分圖層，已自動派發給本機 Chrome "Login" Bridge 執行填入（${suggestions.length} 張）。`,
        };
      }

      return {
        route: decision.route,
        platform,
        status: "failed",
        task_id: null,
        job_id: preflight.job_id,
        oauth_provider: null,
        oauth_url: null,
        worker_online: false,
        summary: { total: suggestions.length, synced: 0, queued: 0, conflict: preflight.summary.conflict, failed: suggestions.length },
        results: suggestions.map((row) => ({
          suggestion_id: row.id,
          image_key: asString(row.image_key) || row.id,
          status: "failed",
          note: preflight.blockers[0] || "沒有可寫入的平台圖層或資源",
        })),
        message: preflight.blockers[0] || "雲端 API 預檢未找到可寫入項目。",
      };
    } catch (tier1Error) {
      if (worker.online) {
        const queued = await enqueueBridgeFillTask({
          admin,
          run,
          platform,
          siteTarget,
          suggestions,
          publish: true,
          appUserId: params.appUserId,
          manualPublishUrl,
        });
        return {
          route: "chrome_login_bridge",
          platform,
          status: "queued",
          task_id: queued.taskId,
          job_id: null,
          oauth_provider: null,
          oauth_url: null,
          worker_online: true,
          summary: { total: suggestions.length, synced: 0, queued: suggestions.length, conflict: 0, failed: 0 },
          results: queued.results,
          message: `雲端 API 失敗（${tier1Error instanceof Error ? tier1Error.message : String(tier1Error)}），已轉交本機 Chrome "Login" Bridge 填入。`,
        };
      }
      throw tier1Error;
    }
  }

  // Tier 2：本機 Chrome "Login" Bridge 佇列
  if (decision.route === "chrome_login_bridge") {
    const queued = await enqueueBridgeFillTask({
      admin,
      run,
      platform,
      siteTarget,
      suggestions,
      publish: true,
      appUserId: params.appUserId,
      manualPublishUrl,
    });
    return {
      route: "chrome_login_bridge",
      platform,
      status: "queued",
      task_id: queued.taskId,
      job_id: null,
      oauth_provider: decision.oauthProvider,
      oauth_url: null,
      worker_online: worker.online,
      summary: { total: suggestions.length, synced: 0, queued: suggestions.length, conflict: 0, failed: 0 },
      results: queued.results,
      message: decision.reason,
    };
  }

  // Tier 3：尚未 OAuth 授權且本機 Bridge 離線 → 回傳明確引導（OAuth 連結按鈕 / 降級交接）
  return {
    route: "handoff_fallback",
    platform,
    status: decision.oauthProvider ? "oauth_required" : "failed",
    task_id: null,
    job_id: null,
    oauth_provider: decision.oauthProvider,
    oauth_url: null,
    worker_online: false,
    summary: { total: suggestions.length, synced: 0, queued: 0, conflict: 0, failed: 0 },
    results: suggestions.map((row) => ({
      suggestion_id: row.id,
      image_key: asString(row.image_key) || row.id,
      status: "failed",
      note: decision.reason,
    })),
    message: decision.reason,
  };
}

export async function getGrokbotTask(
  admin: SupabaseClient,
  taskId: string,
): Promise<AltGrokbotTaskRow | null> {
  if (!taskId) return null;
  const { data, error } = await admin
    .from("alt_grokbot_tasks")
    .select("*")
    .eq("id", taskId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return (data as AltGrokbotTaskRow | null) ?? null;
}

/**
 * Grok Bot routine 完成後回寫。以 suggestion_id 去重，terminal task 不再覆寫。
 * 只接受 fill_alt，避免 probe / 其他任務被誤寫。
 */
export async function recordGrokbotTaskResult(
  admin: SupabaseClient,
  input: {
    taskId: string;
    results: Array<{
      suggestion_id?: string;
      image_key?: string;
      status?: string;
      note?: string;
    }>;
  },
): Promise<{
  task_id: string;
  status: string;
  progress: { done: number; total: number };
  results: AltGrokbotFillItemResult[];
}> {
  const taskId = asString(input.taskId).trim();
  if (!taskId) throw new Error("缺少 task_id");
  const task = await getGrokbotTask(admin, taskId);
  if (!task) throw new Error("找不到 Grok Bot 任務");
  if (task.kind !== "fill_alt") throw new Error("這個任務不是 ALT 填入任務");

  const existing = Array.isArray(task.result?.results)
    ? (task.result.results as AltGrokbotFillItemResult[])
    : [];
  const lateRetry =
    task.status === "failed" &&
    existing.length === 0 &&
    ["worker_timeout", "dispatch_timeout"].includes(asString(task.last_error).trim());
  const terminal = ["succeeded", "partial", "failed", "cancelled"].includes(task.status) && !lateRetry;
  if (terminal) {
    return {
      task_id: task.id,
      status: task.status,
      progress: task.progress || { done: 0, total: 0 },
      results: existing,
    };
  }

  const normalized: AltGrokbotFillItemResult[] = [];
  for (const item of input.results) {
    const suggestionId = asString(item.suggestion_id).trim();
    if (!suggestionId) continue;
    const status: AltGrokbotFillItemResult["status"] =
      item.status === "synced" ? "synced" : item.status === "conflict" ? "conflict" : "failed";
    normalized.push({
      suggestion_id: suggestionId,
      image_key: asString(item.image_key).trim() || suggestionId,
      status,
      note: asString(item.note).slice(0, 300),
    });
  }
  if (normalized.length === 0) throw new Error("callback 沒有有效結果");

  for (const item of normalized) {
    await admin
      .from("alt_suggestions")
      .update({ sync_status: item.status })
      .eq("id", item.suggestion_id);
  }

  const synced = normalized.filter((item) => item.status === "synced").length;
  const conflict = normalized.filter((item) => item.status === "conflict").length;
  const failed = normalized.filter((item) => item.status === "failed").length;
  const status = failed === normalized.length
    ? "failed"
    : synced === normalized.length
      ? "succeeded"
      : "partial";
  const now = new Date().toISOString();
  const lastError =
    normalized.find((item) => item.status === "conflict")?.note ||
    normalized.find((item) => item.status === "failed")?.note ||
    null;

  await admin
    .from("alt_grokbot_tasks")
    .update({
      status,
      progress: { done: normalized.length, total: normalized.length },
      result: { results: normalized, conflict },
      error: lastError,
      last_error: lastError,
      claimed_at: task.claimed_at || now,
      completed_at: now,
      updated_at: now,
    })
    .eq("id", task.id);

  return {
    task_id: task.id,
    status,
    progress: { done: normalized.length, total: normalized.length },
    results: normalized,
  };
}
