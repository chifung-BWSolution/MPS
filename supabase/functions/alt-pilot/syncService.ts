/**
 * ALT Pilot · 同步服務（preflight → sync → readback → public verify）
 *
 * 設計原則（PRD §4）：
 *   - 只有「已批准」的建議可以進入 preflight；preflight 只讀，不寫。
 *   - 寫入前驗 baseline：平台目前的 ALT 與分析時不同 → conflict，不覆蓋。
 *   - 每個項目有自己的 idempotency key；部分失敗可以逐項重試。
 *   - 寫入後平台 API 讀回，再獨立驗證公開頁；兩者分開記錄。
 *   - Framer 每頁最多 Publish 一次；有任何未解決衝突不得宣稱整頁成功。
 *
 * 所有 Framer 授權／session 沿用 `_shared/framer-mcp.ts` 與 `_shared/framer-exec.ts`，
 * Shopify token 沿用 `contentVault` AES-256-GCM，不另造授權系統。
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  buildSyncIdempotencyKey,
  buildBaselineHash,
  stableHashHex,
} from "../../../src/lib/altHash.ts";
import { normalizeForCompare, normalizeWhitespace } from "../../../src/lib/altText.ts";
import { normalizeAssetUrl } from "../../../src/lib/altUrl.ts";
import { analyzePage } from "../../../src/lib/altPageParser.ts";
import {
  buildFramerAltInventoryProgram,
  buildFramerAltReadbackProgram,
  buildFramerAltWriteProgram,
  framerPagePathOf,
  matchFramerInventoryImage,
  parseFramerAltInventory,
  parseFramerAltReadback,
  parseFramerAltWriteResult,
  type AltFramerInventory,
  type AltFramerMappingResult,
} from "../../../src/lib/altFramerPrograms.ts";
import {
  buildFramerPublishProgram,
  readFramerPublishPayload,
  type FramerPublishResult,
} from "../../../src/lib/framerPublish.ts";
import {
  asItemStatus,
  asMappingStatus,
  asPlatform,
  conflictReason,
  jobStatusAfterSync,
  resolveInitialItemStatus,
  selectPreflightCandidates,
  summarizeSyncItems,
  targetAltOf,
} from "../../../src/lib/altSync.ts";
import { siteTargetSyncReadiness } from "../../../src/lib/altSiteTargets.ts";
import type {
  AltPlatform,
  AltPreflightItem,
  AltPreflightResult,
  AltRunRow,
  AltSuggestionRow,
  AltSyncItemRow,
  AltSyncJobRow,
  AltSyncMappingMethod,
  AltSyncPublishStatus,
  AltSyncResult,
  AltSiteTargetRow,
} from "../../../src/lib/altTypes.ts";
import { unsealCredential } from "../_shared/contentVault.ts";
import { getValidFramerAccessToken, type FramerConnectionRow } from "../_shared/framer-mcp.ts";
import {
  execOnFramerProject,
  framerErrorMessage,
  type FramerSupabase,
} from "../_shared/framer-exec.ts";
import {
  preflightShopifyAlt,
  readShopifyAlt,
  searchShopifyFiles,
  listShopifyContentRecords,
  writeShopifyAlt,
  type ShopifyAltConfig,
  type ShopifyAltMapping,
  type ShopifyContentRecords,
  type ShopifyFileRecord,
} from "../_shared/contentAdapters/shopifyAlt.ts";
import { assetFilename } from "../../../src/lib/altUrl.ts";
import { fetchPageHtml } from "./guard.ts";
import { AltSyncRequestError, loadSiteTargetById, resolveSiteTargetForRun } from "./siteTargetStore.ts";

const MAX_SYNC_ITEMS = 60;
const FRAMER_SESSION_SLOT = 0;

function nowIso(): string {
  return new Date().toISOString();
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function isMissingTable(error: unknown): boolean {
  const shape = error as { code?: string; message?: string; details?: string };
  const code = String(shape?.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /relation .* does not exist|could not find the table|schema cache/i.test(
    [shape?.message, shape?.details].filter(Boolean).join(" "),
  );
}

async function loadRun(admin: SupabaseClient, runId: string): Promise<AltRunRow> {
  if (!runId) throw new AltSyncRequestError("invalid_run", "缺少 run_id", 400);
  const { data, error } = await admin.from("alt_runs").select("*").eq("id", runId).maybeSingle();
  if (error) throw error;
  if (!data) throw new AltSyncRequestError("not_found", "找不到這次 ALT 分析紀錄", 404);
  return data as AltRunRow;
}

async function loadSuggestions(admin: SupabaseClient, runId: string): Promise<AltSuggestionRow[]> {
  const { data, error } = await admin
    .from("alt_suggestions")
    .select("*")
    .eq("run_id", runId)
    .order("occurrence_index", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as AltSuggestionRow[];
}

function framerProjectOf(target: AltSiteTargetRow): { projectId: string; projectUrl: string } {
  const url = asString(target.framer_project_url).trim();
  const id =
    asString(target.framer_project_id).trim() ||
    (url.match(/projects\/([^/?#]+)/)?.[1] ?? "");
  if (!id && !url) {
    throw new AltSyncRequestError(
      "framer_project_missing",
      "站點尚未設定 Framer project ID／URL，無法同步。",
      400,
    );
  }
  return {
    projectId: id || url,
    projectUrl: url || `https://framer.com/projects/${id}`,
  };
}

async function resolveShopifySecret(
  rawSecret: string,
  fallbackShopDomain: string,
): Promise<ShopifyAltConfig> {
  const trimmed = rawSecret.trim();
  if (!trimmed) {
    throw new AltSyncRequestError("shopify_credential_missing", "Shopify Admin 憑證為空。", 400);
  }
  if (!trimmed.startsWith("{")) {
    if (!fallbackShopDomain) {
      throw new AltSyncRequestError(
        "shopify_shop_missing",
        "站點尚未設定 Shopify shop domain，無法同步。",
        400,
      );
    }
    return { shopDomain: fallbackShopDomain, token: trimmed };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch (error) {
    throw new AltSyncRequestError(
      "shopify_credential_unreadable",
      `Shopify 憑證 JSON 無法解析：${error instanceof Error ? error.message : String(error)}`,
      400,
    );
  }

  const storedShop = asString(parsed.shop)
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .split("/")[0] || "";
  const shopDomain = fallbackShopDomain || storedShop;
  if (!shopDomain) {
    throw new AltSyncRequestError(
      "shopify_shop_missing",
      "站點與憑證皆缺少 Shopify shop domain（xxx.myshopify.com），無法同步。",
      400,
    );
  }

  const directToken = asString(parsed.token).trim();
  if (directToken) {
    return { shopDomain, token: directToken };
  }

  const clientId = asString(parsed.client_id).trim();
  const clientSecret = asString(parsed.client_secret).trim();
  if (!clientId || !clientSecret) {
    throw new AltSyncRequestError(
      "shopify_credential_missing",
      "Shopify 憑證缺少 token 或 client_id／client_secret。",
      400,
    );
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
  });
  const response = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    signal: AbortSignal.timeout(15_000),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });
  const payload = (await response.json().catch(() => ({}))) as { access_token?: string };
  const exchangedToken = asString(payload?.access_token).trim();
  if (!response.ok || !exchangedToken) {
    throw new AltSyncRequestError(
      "shopify_token_exchange_failed",
      `Shopify client_credentials 換取權杖失敗（HTTP ${response.status}）。`,
      400,
    );
  }
  return { shopDomain, token: exchangedToken };
}

async function loadShopifyConfig(
  admin: SupabaseClient,
  target: AltSiteTargetRow,
): Promise<ShopifyAltConfig> {
  const targetShopDomain = asString(target.shopify_shop_domain).trim();
  if (!target.site_id) {
    throw new AltSyncRequestError(
      "shopify_site_missing",
      "站點沒有連結 webandsystem 資料，找不到 Shopify 憑證。",
      400,
    );
  }
  const { data, error } = await admin
    .from("content_site_credentials")
    .select("ciphertext")
    .eq("site_id", target.site_id)
    .eq("kind", "shopify_admin")
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) {
      throw new AltSyncRequestError(
        "shopify_credential_missing",
        "找不到 content_site_credentials，請先完成 Shopify OAuth 授權或設定憑證。",
        400,
      );
    }
    throw error;
  }
  const ciphertext = asString(data?.ciphertext);
  if (!ciphertext) {
    throw new AltSyncRequestError(
      "shopify_credential_missing",
      "尚未儲存 Shopify Admin 憑證，請複製 Shopify OAuth 授權連結到本機 Chrome 授權。",
      400,
    );
  }
  let rawSecret = "";
  try {
    rawSecret = await unsealCredential(ciphertext);
  } catch (error) {
    throw new AltSyncRequestError(
      "shopify_credential_unreadable",
      `Shopify token 無法解密（CONTENT_VAULT_KEY 可能已輪換）：${error instanceof Error ? error.message : String(error)}`,
      400,
    );
  }
  return await resolveShopifySecret(rawSecret, targetShopDomain);
}

async function withFramerProject<T>(
  admin: SupabaseClient,
  target: AltSiteTargetRow,
  program: string,
): Promise<T> {
  const { projectId, projectUrl } = framerProjectOf(target);
  const { accessToken, row } = await getValidFramerAccessToken(admin);
  const rowHolder: { row: FramerConnectionRow | null } = { row };
  const result = await execOnFramerProject({
    supabase: admin as unknown as FramerSupabase,
    accessToken,
    rowHolder,
    projectId,
    projectUrl,
    sessionSlot: FRAMER_SESSION_SLOT,
    program,
  });
  return result.payload as T;
}

interface PreparedItem {
  suggestion_id: string;
  run_id: string;
  image_key: string;
  image_url: string;
  external_object_id: string;
  external_object_type: string;
  mapping_method: AltSyncMappingMethod;
  mapping_status: ReturnType<typeof asMappingStatus>;
  mapping_note: string;
  baseline_hash: string;
  before_alt: string;
  after_alt: string;
  platform_current_alt: string;
  node_index: number;
  status: ReturnType<typeof asItemStatus>;
  error_code: string;
  error_message: string;
  idempotency_key: string;
}

function preparedItemFrom(
  suggestion: AltSuggestionRow,
  mapping: {
    mapping_status: ReturnType<typeof asMappingStatus>;
    mapping_method: AltSyncMappingMethod;
    external_object_id: string;
    external_object_type: string;
    current_alt: string;
    note: string;
    node_index?: number;
  },
  runId: string,
  pageUrl: string,
): PreparedItem {
  const beforeAlt = asString(suggestion.current_alt).trim();
  const afterAlt = targetAltOf(suggestion);
  const status = resolveInitialItemStatus({
    mappingStatus: mapping.mapping_status,
    beforeAlt,
    platformCurrentAlt: mapping.current_alt,
  });
  const isConflict = status === "conflict";
  const conflict = isConflict
    ? conflictReason({ beforeAlt, platformCurrentAlt: mapping.current_alt })
    : "";

  return {
    suggestion_id: suggestion.id,
    run_id: runId,
    image_key: asString(suggestion.image_key) || `legacy:${suggestion.id}`,
    image_url: asString(suggestion.image_url),
    external_object_id: mapping.external_object_id,
    external_object_type: mapping.external_object_type,
    mapping_method: mapping.mapping_method,
    mapping_status: mapping.mapping_status,
    mapping_note: mapping.note,
    baseline_hash: buildBaselineHash({
      imageUrl: asString(suggestion.image_url),
      currentAlt: beforeAlt,
      externalObjectId: mapping.external_object_id,
    }),
    before_alt: beforeAlt,
    after_alt: afterAlt,
    platform_current_alt: asString(mapping.current_alt),
    node_index: Math.max(0, Math.trunc(mapping.node_index ?? 0)),
    status,
    error_code: isConflict ? "baseline_conflict" : "",
    error_message: conflict,
    idempotency_key: buildSyncIdempotencyKey({
      pageUrl,
      imageKey: asString(suggestion.image_key) || suggestion.id,
      targetAlt: afterAlt,
      externalObjectId: mapping.external_object_id,
    }),
  };
}

async function mappingForSuggestion(input: {
  admin: SupabaseClient;
  target: AltSiteTargetRow;
  platform: AltPlatform;
  run: AltRunRow;
  suggestion: AltSuggestionRow;
  sameUrlCount: number;
  framerInventory: AltFramerInventory | null;
  shopifyConfig: ShopifyAltConfig | null;
  shopifyRecords: ShopifyContentRecords | null;
  shopifyFiles: ShopifyFileRecord[] | null;
}): Promise<{
  mapping_status: ReturnType<typeof asMappingStatus>;
  mapping_method: AltSyncMappingMethod;
  external_object_id: string;
  external_object_type: string;
  current_alt: string;
  note: string;
  node_index: number;
}> {
  const { platform, run, suggestion } = input;

  if (platform === "framer") {
    if (!input.framerInventory) {
      return {
        mapping_status: "unsupported",
        mapping_method: "none",
        external_object_id: "",
        external_object_type: "FramerNode",
        current_alt: "",
        note: "取不到 Framer 專案圖片清單（授權、session 或 API 限制）。",
        node_index: 0,
      };
    }
    const mapped: AltFramerMappingResult = matchFramerInventoryImage(input.framerInventory, {
      imageUrl: asString(suggestion.image_url),
      currentAlt: asString(suggestion.current_alt),
      occurrenceIndex: Number(suggestion.occurrence_index) || 0,
      pagePath: framerPagePathOf(run.page_url),
      sameUrlCount: input.sameUrlCount,
    });
    return {
      mapping_status: mapped.mapping_status,
      mapping_method: mapped.mapping_method,
      external_object_id: mapped.external_object_id,
      external_object_type: mapped.external_object_type,
      current_alt: mapped.current_alt,
      note: mapped.note,
      node_index: 0,
    };
  }

  if (platform === "shopify") {
    if (!input.shopifyConfig) {
      return {
        mapping_status: "unsupported",
        mapping_method: "none",
        external_object_id: "",
        external_object_type: "Shopify",
        current_alt: "",
        note: "尚未設定 Shopify Admin token。",
        node_index: 0,
      };
    }
    try {
      const mapped = await preflightShopifyAlt({
        config: input.shopifyConfig,
        pageUrl: run.page_url,
        imageUrl: asString(suggestion.image_url),
        occurrenceIndex: Number(suggestion.occurrence_index) || 0,
        records: input.shopifyRecords,
        files: input.shopifyFiles,
      });
      return {
        mapping_status: mapped.mapping_status,
        mapping_method: mapped.mapping_method,
        external_object_id: mapped.external_object_id,
        external_object_type: mapped.external_object_type,
        current_alt: mapped.current_alt,
        note: mapped.note,
        node_index: mapped.node_index,
      };
    } catch (error) {
      return {
        mapping_status: "unsupported",
        mapping_method: "none",
        external_object_id: "",
        external_object_type: "Shopify",
        current_alt: "",
        note: `Shopify preflight 失敗：${error instanceof Error ? error.message : String(error)}`,
        node_index: 0,
      };
    }
  }

  return {
    mapping_status: "unsupported",
    mapping_method: "none",
    external_object_id: "",
    external_object_type: "Unknown",
    current_alt: "",
    note: "這個平台暫不支援自動寫入 ALT，請用 CSV／手動指引。",
    node_index: 0,
  };
}

function jobIdempotencyKey(input: {
  runId: string;
  platform: AltPlatform;
  targetId: string;
  entries: Array<{ imageKey: string; afterAlt: string }>;
}): string {
  // 目標 ALT 也要進 key：改了 ALT 就是一次新的寫入，不能重用舊 job。
  const fingerprint = [...input.entries]
    .map((entry) => `${entry.imageKey}\u0002${entry.afterAlt}`)
    .sort()
    .join("|");
  return `job_${stableHashHex(
    [input.runId, input.platform, input.targetId, fingerprint].join("\u0001"),
  ).slice(0, 32)}`;
}

async function findJobByKey(
  admin: SupabaseClient,
  key: string,
): Promise<AltSyncJobRow | null> {
  const { data, error } = await admin
    .from("alt_sync_jobs")
    .select("*")
    .eq("idempotency_key", key)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) {
      throw new AltSyncRequestError(
        "sync_schema_missing",
        "ALT 同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。",
        500,
      );
    }
    throw error;
  }
  return (data as AltSyncJobRow | null) ?? null;
}

async function loadJobItems(admin: SupabaseClient, jobId: string): Promise<AltSyncItemRow[]> {
  const { data, error } = await admin
    .from("alt_sync_items")
    .select("*")
    .eq("job_id", jobId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as AltSyncItemRow[];
}

export async function loadJob(admin: SupabaseClient, jobId: string): Promise<AltSyncJobRow> {
  if (!jobId) throw new AltSyncRequestError("invalid_job", "缺少 job_id", 400);
  const { data, error } = await admin
    .from("alt_sync_jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();
  if (error) {
    if (isMissingTable(error)) {
      throw new AltSyncRequestError(
        "sync_schema_missing",
        "ALT 同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。",
        500,
      );
    }
    throw error;
  }
  if (!data) throw new AltSyncRequestError("not_found", "找不到這次同步紀錄", 404);
  return data as AltSyncJobRow;
}

export async function loadJobBundle(
  admin: SupabaseClient,
  jobId: string,
): Promise<{ job: AltSyncJobRow; items: AltSyncItemRow[] }> {
  const job = await loadJob(admin, jobId);
  const items = await loadJobItems(admin, jobId);
  return { job, items };
}

async function upsertPreparedItems(
  admin: SupabaseClient,
  jobId: string,
  prepared: PreparedItem[],
): Promise<void> {
  const existing = await loadJobItems(admin, jobId);
  const byKey = new Map(existing.map((item) => [asString(item.image_key), item]));

  for (const item of prepared) {
    const previous = byKey.get(item.image_key);
    const payload = {
      ...item,
      job_id: jobId,
      updated_at: nowIso(),
    };
    if (previous) {
      const alreadySynced =
        previous.status === "succeeded" &&
        normalizeForCompare(previous.after_alt) === normalizeForCompare(item.after_alt);
      if (alreadySynced) continue;
      const { error } = await admin.from("alt_sync_items").update(payload).eq("id", previous.id);
      if (error) throw error;
      continue;
    }
    const { error } = await admin.from("alt_sync_items").insert(payload);
    if (error) throw error;
  }
}

function toPreflightItem(item: AltSyncItemRow): AltPreflightItem {
  return {
    suggestion_id: asString(item.suggestion_id),
    image_key: asString(item.image_key),
    image_url: asString(item.image_url),
    filename: '',
    location: 'unknown',
    after_alt: asString(item.after_alt),
    before_alt: asString(item.before_alt),
    platform_current_alt: asString(item.platform_current_alt),
    mapping_method: (asString(item.mapping_method, 'none') as AltSyncMappingMethod) || 'none',
    mapping_status: asMappingStatus(item.mapping_status),
    mapping_note: asString(item.mapping_note),
    external_object_id: asString(item.external_object_id),
    baseline_hash: asString(item.baseline_hash),
    status: asItemStatus(item.status),
    conflict_reason: asString(item.error_message),
  };
}

function resultFromBundle(
  job: AltSyncJobRow,
  items: AltSyncItemRow[],
  publishNote = "",
): AltSyncResult {
  return {
    job_id: job.id,
    status: job.status,
    publish_status: job.publish_status as AltSyncPublishStatus,
    publish_note: publishNote,
    summary: summarizeSyncItems(items),
    items: items.map((item) => ({
      id: item.id,
      image_key: asString(item.image_key),
      status: asItemStatus(item.status),
      error_code: asString(item.error_code),
      error_message: asString(item.error_message),
      readback_alt: asString(item.readback_alt),
      readback_status:
        item.readback_status === 'matched' ||
        item.readback_status === 'mismatch' ||
        item.readback_status === 'failed' ||
        item.readback_status === 'unsupported'
          ? item.readback_status
          : 'unverified',
    })),
  };
}

/**
 * 建立（或重用）preflight：只讀平台，不寫入。
 * 重複呼叫同一批已批准的項目會得到同一個 job，避免重複寫入。
 */
export async function buildPreflight(
  admin: SupabaseClient,
  input: {
    runId: string;
    siteTargetId?: string;
    suggestionIds?: string[];
    appUserId: string | null;
  },
): Promise<AltPreflightResult> {
  const run = await loadRun(admin, input.runId);
  const target = await resolveSiteTargetForRun(admin, {
    siteTargetId: input.siteTargetId,
    siteId: run.site_id,
  });
  if (!target) {
    throw new AltSyncRequestError(
      "no_site_target",
      "這個站點尚未建立 ALT 站點設定（alt_site_targets）。請先設定 allowed hosts、平台與同步旗標。",
      400,
    );
  }

  const platform = target.platform === "unknown" ? asPlatform(run.platform) : target.platform;
  const readiness = siteTargetSyncReadiness(
    platform !== "unknown" ? { ...target, platform } : target,
  );
  const suggestions = await loadSuggestions(admin, run.id);
  const scoped = input.suggestionIds && input.suggestionIds.length > 0
    ? suggestions.filter((suggestion) => input.suggestionIds!.includes(suggestion.id))
    : suggestions;
  const { candidates, excluded } = selectPreflightCandidates(scoped);
  if (candidates.length === 0) {
    throw new AltSyncRequestError(
      "nothing_to_sync",
      excluded.length > 0
        ? `沒有可同步的已批准項目（${excluded.length} 張未批准或映射不明）。`
        : "這次分析還沒有已批准的 ALT。",
      400,
    );
  }
  if (candidates.length > MAX_SYNC_ITEMS) {
    throw new AltSyncRequestError(
      "too_many_sync_items",
      `一次最多同步 ${MAX_SYNC_ITEMS} 張，請分批批准與 preflight。`,
      400,
    );
  }

  const warnings: string[] = [];
  const blockers: string[] = [...readiness.reasons];

  let framerInventory: AltFramerInventory | null = null;
  if (platform === "framer" && readiness.ready) {
    try {
      // 只掃目前這頁，避免大型專案把時間花在其他頁面。
      const payload = await withFramerProject<Record<string, unknown>>(
        admin,
        target,
        buildFramerAltInventoryProgram({ pagePaths: [framerPagePathOf(run.page_url)] }),
      );
      framerInventory = parseFramerAltInventory(payload);
      const probe = framerInventory.probe as { imagesFound?: unknown; assetSources?: unknown };
      if (framerInventory.images.length === 0) {
        warnings.push(
          `Framer 專案內沒有讀到任何圖片節點（probe: ${JSON.stringify(probe).slice(0, 240)}）；所有項目會標為不支援。`,
        );
      }
      for (const warning of framerInventory.warnings) warnings.push(warning);
    } catch (error) {
      warnings.push(`Framer preflight 讀取失敗：${framerErrorMessage(error)}`);
      framerInventory = null;
    }
  }

  let shopifyConfig: ShopifyAltConfig | null = null;
  let shopifyRecords: ShopifyContentRecords | null = null;
  if (platform === "shopify" && readiness.ready) {
    try {
      shopifyConfig = await loadShopifyConfig(admin, target);
      try {
        shopifyRecords = await listShopifyContentRecords(fetch, shopifyConfig);
      } catch (error) {
        warnings.push(
          `Shopify 文章／頁面清單讀取失敗（只會查 Files）：${error instanceof Error ? error.message : String(error)}`,
        );
        shopifyRecords = null;
      }
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : String(error));
      shopifyConfig = null;
    }
  }

  const sameUrlCounts = new Map<string, number>();
  for (const suggestion of candidates) {
    const key = normalizeAssetUrl(asString(suggestion.image_url));
    sameUrlCounts.set(key, (sameUrlCounts.get(key) || 0) + 1);
  }

  const fileCache = new Map<string, ShopifyFileRecord[]>();
  const prepared: PreparedItem[] = [];
  for (const suggestion of candidates) {
    let shopifyFiles: ShopifyFileRecord[] | null = null;
    if (platform === "shopify" && shopifyConfig) {
      const filename = assetFilename(asString(suggestion.image_url));
      if (filename) {
        if (!fileCache.has(filename)) {
          try {
            fileCache.set(filename, await searchShopifyFiles(fetch, shopifyConfig, filename));
          } catch (error) {
            fileCache.set(filename, []);
            warnings.push(
              `Shopify Files 查詢失敗（${filename}）：${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
        shopifyFiles = fileCache.get(filename) || [];
      }
    }

    const mapping = await mappingForSuggestion({
      admin,
      target,
      platform,
      run,
      suggestion,
      sameUrlCount: sameUrlCounts.get(normalizeAssetUrl(asString(suggestion.image_url))) || 1,
      framerInventory,
      shopifyConfig,
      shopifyRecords,
      shopifyFiles,
    });
    prepared.push(preparedItemFrom(suggestion, mapping, run.id, run.page_url));
  }

  const key = jobIdempotencyKey({
    runId: run.id,
    platform,
    targetId: target.id,
    entries: prepared.map((item) => ({ imageKey: item.image_key, afterAlt: item.after_alt })),
  });

  let job = await findJobByKey(admin, key);
  if (!job) {
    const { data, error } = await admin
      .from("alt_sync_jobs")
      .insert({
        run_id: run.id,
        site_target_id: target.id,
        site_id: run.site_id,
        page_url: run.page_url,
        platform,
        status: "preflight",
        publish_status: platform === "framer" && target.framer_publish_enabled ? "pending" : "not_required",
        idempotency_key: key,
        created_by: input.appUserId,
      })
      .select("*")
      .single();
    if (error) {
      if (isMissingTable(error)) {
        throw new AltSyncRequestError(
          "sync_schema_missing",
          "ALT 同步資料表尚未建立，請先執行 migration 20261204190000_alt_pilot_v2_sync.sql。",
          500,
        );
      }
      // 兩個使用者同時 preflight 同一批：idempotency_key 唯一鍵會撞，改用既有 job。
      if (String((error as { code?: string }).code || "") === "23505") {
        const existingJob = await findJobByKey(admin, key);
        if (existingJob) {
          job = existingJob;
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    } else {
      job = data as AltSyncJobRow;
    }
  } else if (job.status === "succeeded" || job.status === "partial") {
    const items = await loadJobItems(admin, job.id);
    return preflightFromBundle(job, items, target, [], [
      ...warnings,
      "這批 ALT 之前已同步過；為避免重複寫入，preflight 顯示既有結果。",
    ]);
  } else if (job.status === "syncing") {
    throw new AltSyncRequestError(
      "sync_in_progress",
      "這批 ALT 正在同步中；請等同步結束後再 preflight。",
      409,
    );
  } else {
    const { error } = await admin
      .from("alt_sync_jobs")
      .update({
        status: "preflight",
        platform,
        site_id: run.site_id,
        site_target_id: target.id,
        publish_status:
          platform === "framer" && target.framer_publish_enabled
            ? job.publish_status === "published"
              ? "published"
              : "pending"
            : "not_required",
        error: null,
      })
      .eq("id", job.id);
    if (error) throw error;
  }

  await upsertPreparedItems(admin, job.id, prepared);

  // 把這次 preflight 的映射寫回 alt_suggestions，Drawer 才能顯示「寫到哪個物件」，
  // 也讓下一次 preflight 有 baseline 可比。同步結果仍以 alt_sync_items 為審計來源。
  for (const item of prepared) {
    const { error } = await admin
      .from("alt_suggestions")
      .update({
        external_object_id: item.external_object_id,
        mapping_method: item.mapping_method,
        platform_mapping_status: item.mapping_status,
        baseline_hash: item.baseline_hash,
        sync_status:
          item.status === "conflict"
            ? "conflict"
            : item.status === "unsupported"
              ? "unsupported"
              : item.status === "succeeded"
                ? "synced"
                : "pending",
      })
      .eq("id", item.suggestion_id);
    if (error) console.error("[alt-pilot] persist suggestion mapping", error.message);
  }

  const { data: updatedJob, error: jobError } = await admin
    .from("alt_sync_jobs")
    .select("*")
    .eq("id", job.id)
    .single();
  if (jobError) throw jobError;
  const items = await loadJobItems(admin, job.id);

  if (excluded.length > 0) {
    warnings.push(`有 ${excluded.length} 張未批准或沒有 ALT 內容，未列入 preflight。`);
  }

  return preflightFromBundle(updatedJob as AltSyncJobRow, items, target, blockers, warnings);
}

function preflightFromBundle(
  job: AltSyncJobRow,
  items: AltSyncItemRow[],
  target: AltSiteTargetRow,
  blockers: string[],
  warnings: string[],
): AltPreflightResult {
  const summary = summarizeSyncItems(items);
  const platform = asPlatform(job.platform);
  const supportedPlatform = platform === "framer" || platform === "shopify";
  const allBlockers = [...blockers];
  if (!supportedPlatform) allBlockers.push("這個平台暫不支援自動寫入，請用 CSV／手動指引。");

  return {
    job_id: job.id,
    site_target_id: target.id,
    platform,
    page_url: job.page_url,
    publish_required: platform === "framer" && target.framer_publish_enabled,
    publish_status: job.publish_status as AltSyncPublishStatus,
    summary,
    items: items.map(toPreflightItem),
    blockers: allBlockers,
    warnings,
    can_sync: supportedPlatform && allBlockers.length === 0 && summary.ready > 0,
  };
}

async function updateJob(
  admin: SupabaseClient,
  jobId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin
    .from("alt_sync_jobs")
    .update({ ...patch, updated_at: nowIso() })
    .eq("id", jobId);
  if (error) throw error;
}

async function updateItem(
  admin: SupabaseClient,
  itemId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin
    .from("alt_sync_items")
    .update({ ...patch, updated_at: nowIso() })
    .eq("id", itemId);
  if (error) throw error;
}

async function markSuggestionSynced(
  admin: SupabaseClient,
  suggestionIds: readonly string[],
  patch: Record<string, unknown>,
): Promise<void> {
  const ids = suggestionIds.filter(Boolean);
  if (ids.length === 0) return;
  const { error } = await admin.from("alt_suggestions").update(patch).in("id", ids);
  if (error) console.error("[alt-pilot] update suggestion sync state", error);
}

interface SyncOutcome {
  ok: boolean;
  readbackAlt: string;
  errorCode: string;
  errorMessage: string;
  status: "succeeded" | "failed" | "conflict" | "unsupported";
}

function outcomeFromFramerResult(
  result: { ok: boolean; error: string; readbackAlt: string | null },
): SyncOutcome {
  if (result.ok) {
    return {
      ok: true,
      readbackAlt: result.readbackAlt || "",
      errorCode: "",
      errorMessage: "",
      status: "succeeded",
    };
  }
  const code = result.error || "framer_write_failed";
  const conflict = /baseline_(alt|url)_mismatch/.test(code);
  return {
    ok: false,
    readbackAlt: result.readbackAlt || "",
    errorCode: code,
    errorMessage: conflict
      ? "平台內容在分析後被修改（baseline 不一致），已標記衝突，不會覆蓋。"
      : `Framer 寫入失敗：${code}`,
    status: conflict ? "conflict" : "failed",
  };
}

async function publishFramerOnce(
  admin: SupabaseClient,
  target: AltSiteTargetRow,
): Promise<{ status: AltSyncPublishStatus; note: string }> {
  if (!target.framer_publish_enabled) {
    return { status: "not_required", note: "站點未開啟 Framer Publish，未自動發佈。" };
  }
  try {
    const payload = await withFramerProject<Record<string, unknown>>(
      admin,
      target,
      buildFramerPublishProgram(),
    );
    const result: FramerPublishResult = readFramerPublishPayload(payload);
    if (result.ok) {
      return {
        status: "published",
        note: result.url ? `已 Publish：${result.url}` : "已 Publish",
      };
    }
    return { status: "failed", note: `Publish 失敗：${result.error || "未知錯誤"}` };
  } catch (error) {
    return { status: "failed", note: `Publish 失敗：${framerErrorMessage(error)}` };
  }
}

/**
 * 執行同步。必須明確 confirm；只處理 ready／之前失敗且可重試的項目。
 * 部分成功會保留逐項狀態與錯誤，之後可用 retry_sync_item 重試。
 */
export async function executeSync(
  admin: SupabaseClient,
  input: { jobId: string; confirm: boolean; publish?: boolean },
): Promise<AltSyncResult> {
  if (input.confirm !== true) {
    throw new AltSyncRequestError(
      "confirm_required",
      "同步需要明確確認：請在 preflight 檢查後再按「確認同步」。",
      400,
    );
  }

  const job = await loadJob(admin, input.jobId);
  if (job.status === "succeeded") {
    const items = await loadJobItems(admin, job.id);
    return resultFromBundle(job, items, "這次同步已完成。");
  }
  if (job.status === "syncing") {
    throw new AltSyncRequestError("sync_in_progress", "這次同步正在進行中，請稍後重新整理。", 409);
  }
  if (job.status === "cancelled") {
    throw new AltSyncRequestError("sync_cancelled", "這次同步已取消。", 409);
  }

  const target = await loadSiteTargetById(admin, asString(job.site_target_id));
  if (!target) {
    throw new AltSyncRequestError(
      "no_site_target",
      "同步紀錄找不到對應的站點設定，請重新 preflight。",
      400,
    );
  }

  const platform = asPlatform(job.platform);
  const items = await loadJobItems(admin, job.id);
  const attemptable = items.filter(
    (item) => item.status === "ready" || item.status === "failed" || item.status === "pending",
  );

  await updateJob(admin, job.id, {
    status: "syncing",
    started_at: nowIso(),
    finished_at: null,
    error: null,
  });

  let publishNote = "";
  try {
    if (platform === "framer") {
      const writable: AltSyncItemRow[] = [];
      for (const item of attemptable) {
        const mapped = asMappingStatus(item.mapping_status) === "mapped";
        if (!mapped || !asString(item.external_object_id)) {
          // 不能被寫入的項目要明確標為 unsupported，否則 job 會誤判成「全部成功」。
          await updateItem(admin, item.id, {
            status: "unsupported",
            error_code: mapped ? "missing_external_object" : "mapping_not_ready",
            error_message:
              asString(item.mapping_note) ||
              (mapped ? "缺少 Framer 節點 ID。" : "平台映射不明確，未寫入。"),
            attempt_count: (Number(item.attempt_count) || 0) + 1,
          });
          continue;
        }
        writable.push(item);
      }
      if (writable.length > 0) {
        const program = buildFramerAltWriteProgram(
          writable.map((item) => ({
            nodeId: asString(item.external_object_id),
            expectedUrl: asString(item.image_url),
            expectedAlt: asString(item.platform_current_alt),
            alt: asString(item.after_alt),
          })),
        );
        let results: ReturnType<typeof parseFramerAltWriteResult> = [];
        let programError = "";
        try {
          const payload = await withFramerProject<Record<string, unknown>>(admin, target, program);
          results = parseFramerAltWriteResult(payload);
        } catch (error) {
          programError = framerErrorMessage(error);
        }

        const byNode = new Map(results.map((result) => [result.nodeId, result]));
        for (const item of writable) {
          const nodeId = asString(item.external_object_id);
          const result = byNode.get(nodeId);
          if (!result) {
            await updateItem(admin, item.id, {
              status: "failed",
              error_code: programError ? "framer_program_failed" : "framer_no_result",
              error_message: programError
                ? `Framer 寫入失敗：${programError}`
                : "Framer 沒有回傳這個節點的寫入結果；請用讀回確認。",
              attempt_count: (Number(item.attempt_count) || 0) + 1,
            });
            continue;
          }
          const outcome = outcomeFromFramerResult(result);
          await updateItem(admin, item.id, {
            status: outcome.status,
            error_code: outcome.errorCode,
            error_message: outcome.errorMessage,
            readback_alt: outcome.readbackAlt,
            readback_status: outcome.ok ? "matched" : outcome.readbackAlt ? "mismatch" : "failed",
            readback_at: outcome.ok ? nowIso() : null,
            attempt_count: (Number(item.attempt_count) || 0) + 1,
          });
        }
      }

      // 任何未解決衝突都不能宣稱整頁成功；Publish 只在全部寫入成功後執行一次。
      const afterWrite = await loadJobItems(admin, job.id);
      const unresolved = afterWrite.filter(
        (item) =>
          item.status === "conflict" ||
          item.status === "failed" ||
          item.status === "ready" ||
          item.status === "pending" ||
          item.status === "syncing",
      );
      const succeeded = afterWrite.filter((item) => item.status === "succeeded");
      const shouldPublish =
        input.publish !== false &&
        target.framer_publish_enabled &&
        succeeded.length > 0 &&
        unresolved.length === 0;
      if (shouldPublish) {
        const published = await publishFramerOnce(admin, target);
        await updateJob(admin, job.id, { publish_status: published.status });
        publishNote = published.note;
      } else if (input.publish === false && succeeded.length > 0) {
        publishNote = "使用者選擇這次不自動 Publish；請在 Framer 手動發佈或稍後再驗證。";
        await updateJob(admin, job.id, {
          publish_status: target.framer_publish_enabled ? "pending" : "not_required",
        });
      } else if (unresolved.length > 0) {
        publishNote = "有未解決的衝突或失敗項目，未執行 Publish。";
        await updateJob(admin, job.id, {
          publish_status: target.framer_publish_enabled ? "pending" : "not_required",
        });
      } else {
        publishNote = target.framer_publish_enabled
          ? "沒有成功寫入的項目，未執行 Publish。"
          : "站點未開啟 Framer Publish，未自動發佈。";
      }
    } else if (platform === "shopify") {
      const config = await loadShopifyConfig(admin, target);
      for (const item of attemptable) {
        const mapping: ShopifyAltMapping = {
          mapping_status: asMappingStatus(item.mapping_status),
          mapping_method: (asString(item.mapping_method, "none") as AltSyncMappingMethod) || "none",
          external_object_id: asString(item.external_object_id),
          external_object_type: asString(item.external_object_type),
          current_alt: asString(item.platform_current_alt),
          note: asString(item.mapping_note),
          node_index: Number(item.node_index) || 0,
          handle: "",
        };
        if (mapping.mapping_status !== "mapped") {
          await updateItem(admin, item.id, {
            status: "unsupported",
            error_code: "mapping_not_ready",
            error_message: "平台映射不明確，未寫入。",
            attempt_count: (Number(item.attempt_count) || 0) + 1,
          });
          continue;
        }
        const write = await writeShopifyAlt({
          config,
          pageUrl: job.page_url,
          imageUrl: asString(item.image_url),
          mapping,
          alt: asString(item.after_alt),
          expectedCurrentAlt: asString(item.platform_current_alt),
        });
        const conflict = write.error === "baseline_alt_mismatch";
        await updateItem(admin, item.id, {
          status: write.ok ? "succeeded" : conflict ? "conflict" : "failed",
          error_code: write.ok ? "" : write.error || "shopify_write_failed",
          error_message: write.ok
            ? ""
            : conflict
              ? "平台 ALT 在 preflight 後被修改（baseline 不一致），已標記衝突，不會覆蓋。"
              : `Shopify 寫入失敗：${write.error}`,
          readback_alt: write.readback_alt,
          readback_status: write.readback_status,
          readback_at: write.readback_status === "matched" || write.readback_status === "mismatch"
            ? nowIso()
            : null,
          attempt_count: (Number(item.attempt_count) || 0) + 1,
        });
      }
      await updateJob(admin, job.id, { publish_status: "not_required" });
      publishNote = "Shopify 不需要 Publish；寫入後已用 Admin API 讀回。";
    } else {
      throw new AltSyncRequestError(
        "platform_unsupported",
        "這個平台暫不支援自動寫入，請用 CSV／手動指引。",
        400,
      );
    }

    const finalItems = await loadJobItems(admin, job.id);
    const summary = summarizeSyncItems(finalItems);
    const { data: jobRow } = await admin.from("alt_sync_jobs").select("*").eq("id", job.id).single();
    if (!jobRow) throw new AltSyncRequestError("not_found", "同步紀錄已不存在", 404);
    const finalRow = jobRow as AltSyncJobRow;
    const status = jobStatusAfterSync({
      summary,
      publishStatus: asString(finalRow.publish_status, "not_required"),
      publishRequired: platform === "framer" && target.framer_publish_enabled,
    });
    const finishedJob: AltSyncJobRow = {
      ...finalRow,
      status,
      finished_at: nowIso(),
    };
    await updateJob(admin, job.id, {
      status,
      finished_at: finishedJob.finished_at,
      error: publishNote.slice(0, 800) || null,
    });

    const succeededItems = finalItems.filter((item) => item.status === "succeeded");
    await markSuggestionSynced(
      admin,
      succeededItems.map((item) => asString(item.suggestion_id)),
      {
        sync_status: "synced",
        synced_at: nowIso(),
      },
    );
    const failedReferences = finalItems
      .filter((item) => item.status === "conflict")
      .map((item) => asString(item.suggestion_id));
    await markSuggestionSynced(admin, failedReferences, { sync_status: "conflict" });
    const unsupportedReferences = finalItems
      .filter((item) => item.status === "unsupported")
      .map((item) => asString(item.suggestion_id));
    await markSuggestionSynced(admin, unsupportedReferences, { sync_status: "unsupported" });

    return resultFromBundle(finishedJob, finalItems, publishNote);
  } catch (error) {
    await updateJob(admin, job.id, {
      status: "failed",
      finished_at: nowIso(),
      error: (error instanceof Error ? error.message : String(error)).slice(0, 800),
    });
    throw error;
  }
}

/** 逐項重試：先重新驗 baseline，不同就標衝突，不覆蓋。 */
export async function retrySyncItem(
  admin: SupabaseClient,
  input: { jobId: string; itemId: string },
): Promise<AltSyncResult> {
  const job = await loadJob(admin, input.jobId);
  const items = await loadJobItems(admin, job.id);
  const item = items.find((row) => row.id === input.itemId);
  if (!item) throw new AltSyncRequestError("not_found", "找不到這個同步項目", 404);
  if (item.status === "succeeded") {
    return resultFromBundle(job, items, "這個項目已同步成功，不需要重試。");
  }
  if (item.status === "conflict") {
    throw new AltSyncRequestError(
      "item_conflict",
      "這個項目與平台內容衝突，請重新分析或手動處理，不自動覆蓋。",
      409,
    );
  }
  const target = await loadSiteTargetById(admin, asString(job.site_target_id));
  if (!target) throw new AltSyncRequestError("no_site_target", "找不到站點設定", 400);
  const platform = asPlatform(job.platform);
  const mappingStatus = asMappingStatus(item.mapping_status);
  if (mappingStatus !== "mapped") {
    throw new AltSyncRequestError(
      "item_unsupported",
      asString(item.mapping_note) || "平台映射不明確，不支援自動寫入。",
      400,
    );
  }

  await updateItem(admin, item.id, { status: "syncing" });

  if (platform === "framer") {
    let currentAlt = asString(item.platform_current_alt);
    try {
      const payload = await withFramerProject<Record<string, unknown>>(
        admin,
        target,
        buildFramerAltReadbackProgram([asString(item.external_object_id)]),
      );
      const readback = parseFramerAltReadback(payload)[0];
      if (readback?.found && readback.altText != null) currentAlt = readback.altText;
    } catch (error) {
      await updateItem(admin, item.id, {
        status: "failed",
        error_code: "framer_readback_failed",
        error_message: `重試前讀回失敗：${framerErrorMessage(error)}`,
        attempt_count: (Number(item.attempt_count) || 0) + 1,
      });
      const after = await loadJobItems(admin, job.id);
      return resultFromBundle(job, after);
    }

    if (normalizeForCompare(currentAlt) !== normalizeForCompare(asString(item.platform_current_alt))) {
      await updateItem(admin, item.id, {
        status: "conflict",
        error_code: "baseline_conflict",
        error_message: "平台 ALT 在 preflight 後被修改，已標記衝突。",
        platform_current_alt: currentAlt,
        attempt_count: (Number(item.attempt_count) || 0) + 1,
      });
      const after = await loadJobItems(admin, job.id);
      return resultFromBundle(job, after);
    }

    try {
      const payload = await withFramerProject<Record<string, unknown>>(
        admin,
        target,
        buildFramerAltWriteProgram([
          {
            nodeId: asString(item.external_object_id),
            expectedUrl: asString(item.image_url),
            expectedAlt: asString(item.platform_current_alt),
            alt: asString(item.after_alt),
          },
        ]),
      );
      const result = parseFramerAltWriteResult(payload)[0];
      if (!result) {
        await updateItem(admin, item.id, {
          status: "failed",
          error_code: "framer_no_result",
          error_message: "Framer 沒有回傳寫入結果。",
          attempt_count: (Number(item.attempt_count) || 0) + 1,
        });
      } else {
        const outcome = outcomeFromFramerResult(result);
        await updateItem(admin, item.id, {
          status: outcome.status,
          error_code: outcome.errorCode,
          error_message: outcome.errorMessage,
          readback_alt: outcome.readbackAlt,
          readback_status: outcome.ok ? "matched" : "mismatch",
          readback_at: outcome.ok ? nowIso() : null,
          attempt_count: (Number(item.attempt_count) || 0) + 1,
        });
      }
    } catch (error) {
      await updateItem(admin, item.id, {
        status: "failed",
        error_code: "framer_program_failed",
        error_message: `Framer 寫入失敗：${framerErrorMessage(error)}`,
        attempt_count: (Number(item.attempt_count) || 0) + 1,
      });
    }
  } else if (platform === "shopify") {
    const config = await loadShopifyConfig(admin, target);
    const mapping: ShopifyAltMapping = {
      mapping_status: mappingStatus,
      mapping_method: asString(item.mapping_method) as AltSyncMappingMethod,
      external_object_id: asString(item.external_object_id),
      external_object_type: asString(item.external_object_type),
      current_alt: asString(item.platform_current_alt),
      note: asString(item.mapping_note),
      node_index: Number(item.node_index) || 0,
      handle: "",
    };
    const write = await writeShopifyAlt({
      config,
      pageUrl: job.page_url,
      imageUrl: asString(item.image_url),
      mapping,
      alt: asString(item.after_alt),
      expectedCurrentAlt: asString(item.platform_current_alt),
    });
    const conflict = write.error === "baseline_alt_mismatch";
    await updateItem(admin, item.id, {
      status: write.ok ? "succeeded" : conflict ? "conflict" : "failed",
      error_code: write.ok ? "" : write.error || "shopify_write_failed",
      error_message: write.ok
        ? ""
        : conflict
          ? "平台 ALT 在 preflight 後被修改（baseline 不一致），已標記衝突。"
          : `Shopify 寫入失敗：${write.error}`,
      readback_alt: write.readback_alt,
      readback_status: write.readback_status,
      readback_at: write.readback_alt || write.readback_status === "mismatch" ? nowIso() : null,
      attempt_count: (Number(item.attempt_count) || 0) + 1,
    });
  } else {
    throw new AltSyncRequestError("platform_unsupported", "這個平台不支援自動寫入。", 400);
  }

  const after = await loadJobItems(admin, job.id);
  const summary = summarizeSyncItems(after);
  const status = jobStatusAfterSync({
    summary,
    publishStatus: asString(job.publish_status, "not_required"),
    publishRequired: platform === "framer" && target.framer_publish_enabled,
  });
  await updateJob(admin, job.id, { status, finished_at: nowIso() });
  return resultFromBundle({ ...job, status }, after);
}

/**
 * 驗證：平台讀回（Admin API／Framer Plugin）與公開頁驗證分開記錄。
 * 公開頁驗證需要 allowedHosts（由呼叫端載入），避免繞過網域白名單。
 */
export async function verifySync(
  admin: SupabaseClient,
  input: { jobId: string; allowedHosts: string[] },
): Promise<AltSyncResult> {
  const job = await loadJob(admin, input.jobId);
  const target = await loadSiteTargetById(admin, asString(job.site_target_id));
  const platform = asPlatform(job.platform);
  const items = await loadJobItems(admin, job.id);
  const relevant = items.filter(
    (item) => item.status === "succeeded" && asString(item.external_object_id),
  );

  if (platform === "framer" && relevant.length > 0) {
    try {
      const payload = await withFramerProject<Record<string, unknown>>(
        admin,
        target as AltSiteTargetRow,
        buildFramerAltReadbackProgram(relevant.map((item) => asString(item.external_object_id))),
      );
      const readbackByNode = new Map(
        parseFramerAltReadback(payload).map((row) => [row.nodeId, row]),
      );
      for (const item of relevant) {
        const readback = readbackByNode.get(asString(item.external_object_id));
        if (!readback || !readback.found) {
          await updateItem(admin, item.id, { readback_status: "failed", readback_at: nowIso() });
          continue;
        }
        const matched =
          normalizeForCompare(readback.altText || "") === normalizeForCompare(asString(item.after_alt));
        await updateItem(admin, item.id, {
          readback_alt: readback.altText || "",
          readback_status: matched ? "matched" : "mismatch",
          readback_at: nowIso(),
        });
      }
    } catch (error) {
      for (const item of relevant) {
        await updateItem(admin, item.id, {
          readback_status: "failed",
          error_code: "framer_readback_failed",
          error_message: `平台讀回失敗：${framerErrorMessage(error)}`,
          readback_at: nowIso(),
        });
      }
    }
  }

  if (platform === "shopify" && target && relevant.length > 0) {
    try {
      const config = await loadShopifyConfig(admin, target);
      for (const item of relevant) {
        const mapping: ShopifyAltMapping = {
          mapping_status: asMappingStatus(item.mapping_status),
          mapping_method: asString(item.mapping_method) as AltSyncMappingMethod,
          external_object_id: asString(item.external_object_id),
          external_object_type: asString(item.external_object_type),
          current_alt: asString(item.platform_current_alt),
          note: asString(item.mapping_note),
          node_index: Number(item.node_index) || 0,
          handle: "",
        };
        const read = await readShopifyAlt({
          config,
          pageUrl: job.page_url,
          imageUrl: asString(item.image_url),
          mapping,
        });
        const matched =
          read.ok && normalizeForCompare(read.alt) === normalizeForCompare(asString(item.after_alt));
        await updateItem(admin, item.id, {
          readback_alt: read.alt,
          readback_status: matched ? "matched" : read.ok ? "mismatch" : "failed",
          readback_at: nowIso(),
        });
      }
    } catch (error) {
      for (const item of relevant) {
        await updateItem(admin, item.id, {
          readback_status: "failed",
          error_code: "shopify_readback_failed",
          error_message: `平台讀回失敗：${error instanceof Error ? error.message : String(error)}`,
          readback_at: nowIso(),
        });
      }
    }
  }

  // 公開頁驗證：重新抓頁，用 URL + occurrence 找到對應圖片，再比對 alt。
  let publicNote = "";
  if (relevant.length > 0) {
    try {
      const suggestions = job.run_id ? await loadSuggestions(admin, job.run_id) : [];
      const occurrenceBySuggestion = new Map(
        suggestions.map((suggestion) => [suggestion.id, Number(suggestion.occurrence_index) || 0]),
      );
      const fetched = await fetchPageHtml(job.page_url, input.allowedHosts);
      const analysis = analyzePage(fetched.html, fetched.finalUrl, { imageLimit: 500 });
      const images = analysis.images;
      for (const item of relevant) {
        const sameUrl = images.filter(
          (image) => normalizeAssetUrl(image.url) === normalizeAssetUrl(asString(item.image_url)),
        );
        const occurrence = occurrenceBySuggestion.get(asString(item.suggestion_id)) ?? 0;
        const image = sameUrl[Math.min(occurrence, Math.max(0, sameUrl.length - 1))];
        if (!image) {
          await updateItem(admin, item.id, {
            public_verify_status: "failed",
            public_verify_alt: "",
            public_verified_at: nowIso(),
          });
          continue;
        }
        const matched =
          normalizeForCompare(image.currentAlt) === normalizeForCompare(asString(item.after_alt));
        await updateItem(admin, item.id, {
          public_verify_status: matched ? "matched" : "mismatch",
          public_verify_alt: image.currentAlt,
          public_verified_at: nowIso(),
        });
      }
    } catch (error) {
      publicNote = `公開頁驗證失敗：${error instanceof Error ? error.message : String(error)}`;
      for (const item of relevant) {
        await updateItem(admin, item.id, {
          public_verify_status: "failed",
          public_verified_at: nowIso(),
        });
      }
    }
  }

  const after = await loadJobItems(admin, job.id);
  return resultFromBundle(job, after, publicNote || "已分開記錄平台讀回與公開頁驗證。");
}
