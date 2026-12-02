import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  failJson,
  guardMethod,
  okJson,
  readBody,
  requireAction,
  requireActor,
  requireServiceRole,
  serviceClient,
  type ContentActor,
} from "../_shared/contentAuth.ts";
import {
  HOTSPOT_MAX_NOTE_LENGTH,
  HOTSPOT_MAX_TARGETS_PER_RUN,
  HOTSPOT_MONTHLY_BUDGET_USD,
  HOTSPOT_MIN_ENGAGEMENT,
  HOTSPOT_RETENTION_DAYS,
  HOTSPOT_RUNNING_STALE_MS,
  HOTSPOT_TEST_TARGET_PREVIEW,
  HOTSPOT_TIME_BUDGET_MS,
  budgetPercent,
  clampInt,
  estimateCostUsd,
  isHotspotKind,
  itemsForKind,
  monthSpend,
  normalizeTarget,
  planBudget,
  roundTo,
  toFiniteNumber,
  type HotspotFavoriteStatus,
  type HotspotItemDraft,
  type HotspotKind,
  type HotspotRunRow,
  type HotspotSettings,
} from "../../../src/lib/hotspotRadar.ts";
import { fetchTargetItems, HotspotProviderError, resolveProvider } from "./providers/index.ts";
import { translateCaptionTexts } from "./translate.ts";
import { shouldTranslateCaption } from "../../../src/lib/hotspotTranslate.ts";
import {
  HOTSPOT_GATE_MAX_PER_SCAN,
  HOTSPOT_PROVIDER_QUOTAS,
  classifyRunOutcome,
  planQuotaReservation,
  summarizeCoverage,
  type FailureKind,
  type TargetAttempt,
} from "../../../src/lib/hotspotEditorial.ts";
import { sampleInstagramLikes } from "./public-likes.ts";
import { runEditorialGate } from "./gate.ts";
import { boardIdForSlug, listBoards, upsertBoard } from "./boards.ts";
import {
  listActiveTargetBriefs,
  listCandidateTargets,
  listTargetsByIds,
  markTargetFailed,
  markTargetFetched,
} from "./targets.ts";
import {
  finishRun,
  hasRunningRun,
  loadMonthRuns,
  pruneOldItems,
  startRun,
  trackPosts,
} from "./persist.ts";

/**
 * 熱點雷達 Edge Function（PRD §6）
 *
 * actions：
 *   scan            { target_ids?: string[] }                         write
 *   scan_all        {}                                                write
 *   test_target     { kind, value }                                   write
 *   favorite        { item_id, status?, note? }                       write
 *   unfavorite      { item_id }                                       write
 *   settings        {}                                                view
 *   update_settings { auto_daily?, monthly_budget_usd?, … }           manage_settings
 *   set_daily       { enabled: boolean }                              manage_settings
 *   create_target   { kind, value, label?, brand_id?, notes?, active? } manage_settings
 *   update_target   { id, label?, brand_id?, notes?, active? }        manage_settings
 *   delete_target   { id }                                            manage_settings
 *   cron_scan       無 action + service_role                           service_role
 *
 * 契約沿用 content-*：`{ ok, data }` / `{ ok: false, code, error }`；
 * 每次寫入前重算權限，不信任前端。
 */

type Db = ReturnType<typeof serviceClient>;

const ACTION_ADMIN_ONLY = new Set([
  "update_settings",
  "set_daily",
  "create_target",
  "update_target",
  "delete_target",
  "update_board",
]);

/** 只讀動作：任何已登入者都可以看設定、榜單與用量（PRD §9） */
const ACTION_VIEW_ONLY = new Set(["settings", "translate_captions", "boards"]);

const FAVORITE_STATUSES: readonly HotspotFavoriteStatus[] = ["saved", "used", "dropped"];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class HotspotHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "HotspotHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function fail(status: number, code: string, message: string, details?: unknown): never {
  throw new HotspotHttpError(status, code, message, details);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  const shape = error as { message?: string; details?: string; hint?: string };
  return (
    [shape?.message, shape?.details, shape?.hint].filter(Boolean).join(" · ") ||
    String(error ?? "未知錯誤")
  );
}

function isMissingSchema(message: string): boolean {
  return /42P01|PGRST205|schema cache|could not find the table|relation .* does not exist/i.test(
    message,
  );
}

function requireUuid(value: unknown, field: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!UUID_PATTERN.test(text)) fail(400, "invalid_request", `${field} 必須是 uuid`);
  return text;
}

function optionalUuid(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  return requireUuid(value, field);
}

function optionalText(value: unknown, maxLength: number, field: string): string | null {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > maxLength) {
    fail(400, "invalid_request", `${field} 最多 ${maxLength} 字`);
  }
  return text;
}

function parseTargetIds(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) fail(400, "invalid_request", "target_ids 必須是陣列");

  const ids: string[] = [];
  for (const item of value) {
    const text = typeof item === "string" ? item.trim() : "";
    if (!text) continue;
    if (!UUID_PATTERN.test(text)) fail(400, "invalid_request", "target_ids 內含非 uuid 值");
    if (!ids.includes(text)) ids.push(text);
  }

  if (ids.length === 0) fail(400, "invalid_request", "target_ids 不可為空");
  if (ids.length > HOTSPOT_MAX_TARGETS_PER_RUN) {
    fail(400, "invalid_request", `一次最多 ${HOTSPOT_MAX_TARGETS_PER_RUN} 個目標`);
  }
  return ids;
}

// ============================================================
// 設定與用量
// ============================================================

interface SettingsRow {
  id?: string;
  auto_daily?: boolean | null;
  monthly_budget_usd?: number | string | null;
  min_engagement?: number | string | null;
  items_per_target?: number | string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

const FALLBACK_SETTINGS: HotspotSettings = {
  id: "default",
  auto_daily: true,
  monthly_budget_usd: HOTSPOT_MONTHLY_BUDGET_USD,
  min_engagement: HOTSPOT_MIN_ENGAGEMENT,
  items_per_target: 20,
  updated_by: null,
  updated_at: new Date(0).toISOString(),
};

function mapSettings(row: SettingsRow | null): HotspotSettings {
  if (!row) return { ...FALLBACK_SETTINGS };
  return {
    id: String(row.id ?? "default"),
    auto_daily: row.auto_daily !== false,
    monthly_budget_usd: Math.max(0, toFiniteNumber(row.monthly_budget_usd ?? HOTSPOT_MONTHLY_BUDGET_USD)),
    min_engagement: Math.max(0, Math.floor(toFiniteNumber(row.min_engagement ?? HOTSPOT_MIN_ENGAGEMENT))),
    items_per_target: Math.min(
      50,
      Math.max(1, Math.floor(toFiniteNumber(row.items_per_target ?? 20))),
    ),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
    updated_at: String(row.updated_at ?? new Date(0).toISOString()),
  };
}

async function loadSettings(db: Db): Promise<HotspotSettings> {
  const { data, error } = await db
    .from("hotspot_settings")
    .select("*")
    .eq("id", "default")
    .maybeSingle();
  if (error) throw error;
  return mapSettings((data ?? null) as SettingsRow | null);
}

/** 香港時區的「本月起點」對應的 UTC 時間 */
function hongKongMonthStartIso(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 3_600_000);
  const monthStartUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1);
  return new Date(monthStartUtc - 8 * 3_600_000).toISOString();
}

interface UsageSnapshot {
  month_spend_usd: number;
  month_items: number;
  budget_pct: number;
}

async function loadUsage(db: Db, settings: HotspotSettings): Promise<UsageSnapshot> {
  const runs = await loadMonthRuns(db, hongKongMonthStartIso());
  const monthSpendUsd = monthSpend(runs);
  const monthItems = runs.reduce((sum, run) => sum + Math.max(0, toFiniteNumber(run.items_new)), 0);
  return {
    month_spend_usd: monthSpendUsd,
    month_items: monthItems,
    budget_pct: budgetPercent(monthSpendUsd, settings.monthly_budget_usd),
  };
}

async function readDailyStatus(db: Db): Promise<{
  enabled: boolean;
  schedule: string | null;
  jobname: string | null;
}> {
  const { data, error } = await db.rpc("hotspot_radar_daily_status");
  if (error) {
    // migration 尚未套用時不讓整個設定頁壞掉
    return { enabled: false, schedule: null, jobname: null };
  }
  const value = (data ?? null) as { enabled?: boolean; schedule?: string | null; jobname?: string | null } | null;
  return {
    enabled: value?.enabled === true,
    schedule: value?.schedule == null ? null : String(value.schedule),
    jobname: value?.jobname == null ? null : String(value.jobname),
  };
}

async function settingsPayload(db: Db): Promise<{
  settings: HotspotSettings;
  usage: UsageSnapshot;
  daily: { enabled: boolean; schedule: string | null; jobname: string | null };
}> {
  const settings = await loadSettings(db);
  const [usage, daily] = await Promise.all([loadUsage(db, settings), readDailyStatus(db)]);
  return { settings, usage, daily };
}

function mapRunRow(row: Record<string, unknown> | null): HotspotRunRow | null {
  if (!row) return null;
  const trigger = row.trigger === "cron" ? "cron" : "manual";
  const status =
    row.status === "success" || row.status === "partial" || row.status === "error"
      ? row.status
      : ("running" as const);
  return {
    id: String(row.id),
    trigger,
    status,
    targets_fetched: Math.max(0, Math.floor(toFiniteNumber(row.targets_fetched))),
    items_new: Math.max(0, Math.floor(toFiniteNumber(row.items_new))),
    items_upserted: Math.max(0, Math.floor(toFiniteNumber(row.items_upserted))),
    api_calls: Math.max(0, Math.floor(toFiniteNumber(row.api_calls))),
    cost_usd: Math.max(0, toFiniteNumber(row.cost_usd)),
    error_message: row.error_message == null ? null : String(row.error_message),
    meta: (row.meta as Record<string, unknown> | null) ?? null,
    started_at: String(row.started_at ?? ""),
    finished_at: row.finished_at == null ? null : String(row.finished_at),
    targets_attempted: Math.max(0, Math.floor(toFiniteNumber(row.targets_attempted))),
    targets_failed: Math.max(0, Math.floor(toFiniteNumber(row.targets_failed))),
    uncovered_targets: Math.max(0, Math.floor(toFiniteNumber(row.uncovered_targets))),
    coverage: Array.isArray(row.coverage)
      ? (row.coverage as HotspotRunRow["coverage"])
      : null,
    failure_summary:
      row.failure_summary && typeof row.failure_summary === "object"
        ? (row.failure_summary as Record<string, number>)
        : null,
  };
}

async function loadRun(db: Db, runId: string): Promise<HotspotRunRow | null> {
  const { data, error } = await db.from("hotspot_runs").select("*").eq("id", runId).maybeSingle();
  if (error) throw error;
  return mapRunRow((data ?? null) as Record<string, unknown> | null);
}

// ============================================================
// 抓取
// ============================================================

interface ScanCounters {
  fetched: number;
  itemsNew: number;
  upserted: number;
  apiCalls: number;
  costUsd: number;
}

function emptyScan(warning: string) {
  return {
    run: null,
    status: "success" as const,
    targets_fetched: 0,
    targets_attempted: 0,
    targets_failed: 0,
    targets_remaining: 0,
    uncovered_targets: 0,
    items_new: 0,
    items_upserted: 0,
    cost_usd: 0,
    warnings: [warning],
    coverage: [],
    outcome: null,
    gate: null,
  };
}

async function assertNoRunningScan(db: Db): Promise<void> {
  const since = new Date(Date.now() - HOTSPOT_RUNNING_STALE_MS).toISOString();
  if (await hasRunningRun(db, since)) {
    fail(409, "scan_in_progress", "上一次抓取還在進行中，請稍後再試");
  }
}

/** 本輪沒有嘗試到的啟用目標，按平台分組（失敗的目標算「已嘗試」，不算未覆蓋） */
function countUncoveredByPlatform(
  briefs: readonly { id: string; platform: string }[],
  attemptedIds: ReadonlySet<string>,
): Partial<Record<string, number>> {
  const uncovered: Partial<Record<string, number>> = {};
  for (const brief of briefs) {
    if (attemptedIds.has(brief.id)) continue;
    uncovered[brief.platform] = (uncovered[brief.platform] ?? 0) + 1;
  }
  return uncovered;
}

/**
 * 一輪抓取＋判讀。
 *
 * 與 v1 的分別：
 *   - 逐個目標記錄「嘗試／成功／失敗原因」，失敗目標退避，其餘繼續輪查
 *   - 任務狀態由嘗試結果決定（全數失敗＝error、有失敗或未覆蓋＝partial），
 *     不再出現「0 個目標成功卻顯示 success」
 *   - 逐平台覆蓋寫進 run.coverage；頁面用它區分「覆蓋不足」與「本輪無新題」
 *   - 抓完之後跑一次出卡判讀（受時間預算與每輪上限所限）
 */
async function runScan(options: {
  body: Record<string, unknown>;
  trigger: "manual" | "cron";
}): Promise<{
  run: HotspotRunRow | null;
  status: "success" | "partial" | "error";
  targets_fetched: number;
  targets_attempted: number;
  targets_failed: number;
  targets_remaining: number;
  uncovered_targets: number;
  items_new: number;
  items_upserted: number;
  cost_usd: number;
  warnings: string[];
  coverage: unknown;
  outcome: ReturnType<typeof classifyRunOutcome> | null;
  gate: Awaited<ReturnType<typeof runEditorialGate>> | null;
}> {
  const db = serviceClient();
  const settings = await loadSettings(db);
  const usage = await loadUsage(db, settings);

  if (usage.month_spend_usd >= settings.monthly_budget_usd) {
    fail(
      402,
      "budget_blocked",
      `本月已花費 US$${usage.month_spend_usd}，達上限 US$${settings.monthly_budget_usd}，已停止抓取`,
      { month_spend_usd: usage.month_spend_usd, budget_usd: settings.monthly_budget_usd },
    );
  }

  await assertNoRunningScan(db);

  const provider = resolveProvider();
  /**
   * 免費容量預留（計劃書 §二）：
   * 付費供應商（Apify）每次執行前，先扣住「直到重置日每天基本掃描」的成本，
   * 剩下的才分配給翻頁、重抓與手動掃描；只夠基本掃描就擋下這一輪的加大用量。
   * 免費路由（單價 0）不受此限。
   */
  const isPaidProvider =
    provider.unitPricePer1000("account") > 0 || provider.unitPricePer1000("ad_keyword") > 0;
  const apifyQuotaPlan = HOTSPOT_PROVIDER_QUOTAS.find((plan) => plan.id === "apify");
  const quota =
    isPaidProvider && apifyQuotaPlan
      ? planQuotaReservation(apifyQuotaPlan, usage.month_spend_usd)
      : null;
  if (quota?.blocked) {
    fail(402, "quota_reserved", `免費額度只剩基本掃描的預留：${quota.message}`, { quota });
  }

  const requestedIds = parseTargetIds(options.body.target_ids);
  const startedAt = Date.now();

  const candidates = requestedIds
    ? await listTargetsByIds(db, requestedIds)
    : await listCandidateTargets(db, 500);

  if (requestedIds && candidates.length === 0) {
    fail(404, "target_not_found", "找不到指定的監測目標（可能已被刪除）");
  }
  const supported = candidates.filter((target) => provider.supports?.(target.kind, target.platform) !== false);
  const targets = supported.slice(0, HOTSPOT_MAX_TARGETS_PER_RUN);
  if (targets.length === 0) {
    return emptyScan(candidates.length > 0 ? "no_supported_targets" : "no_eligible_targets");
  }

  const activeBriefs = await listActiveTargetBriefs(db);
  const prices = {
    standardUsd: provider.unitPricePer1000("account"),
    adsUsd: provider.unitPricePer1000("ad_keyword"),
  };
  const plan = planBudget({
    kinds: targets.map((target) => target.kind),
    itemsPerTarget: settings.items_per_target,
    spentUsd: usage.month_spend_usd,
    budgetUsd: settings.monthly_budget_usd,
    prices,
  });

  if (plan.blocked) {
    fail(
      402,
      "budget_blocked",
      "剩餘預算不足，已停止抓取（可提高月上限或減少目標）",
      { month_spend_usd: usage.month_spend_usd, budget_usd: settings.monthly_budget_usd },
    );
  }

  const selected = targets.slice(0, plan.allowed);
  const warnings: string[] = [];
  if (plan.trimmed > 0) warnings.push(`budget_trimmed:${plan.trimmed}`);

  const runId = await startRun(db, options.trigger, {
    provider: provider.name,
    scope: requestedIds ? "selected" : "all",
    targets: selected.length,
    estimated_usd: plan.estimatedUsd,
    trimmed: plan.trimmed,
  });

  const counters: ScanCounters = { fetched: 0, itemsNew: 0, upserted: 0, apiCalls: 0, costUsd: 0 };
  const attempts: TargetAttempt[] = [];
  const fallbackPlatforms = new Map<string, HotspotTargetRecord["platform"]>();
  const failureSummary: Partial<Record<FailureKind, number>> = {};
  /** 抓取階段預算（60 秒）；判讀已拆成獨立排程（hotspot-radar-gate），各自有 150 秒可用 */
  const fetchDeadline = startedAt + HOTSPOT_TIME_BUDGET_MS;
  let timeBudgetExhausted = false;
  let fatalError: unknown = null;

  try {
    // 免費來源每平台同時只處理一個目標，保留其他工作槽給不同平台。
    const concurrency = Math.max(1, Math.min(provider.maxConcurrency ?? 1, selected.length || 1));
    const pending = [...selected];
    const busyPlatforms = new Set<HotspotTargetRecord["platform"]>();

    const worker = async (): Promise<void> => {
      while (!fatalError && pending.length > 0) {
        if (Date.now() >= fetchDeadline - 5_000) {
          timeBudgetExhausted = true;
          return;
        }
        const next = pending.findIndex((target) => provider.name !== "free" || !busyPlatforms.has(target.platform));
        if (next < 0) return;
        const [target] = pending.splice(next, 1);
        busyPlatforms.add(target.platform);

        try {
          const limit = itemsForKind(target.kind, settings.items_per_target);
          const drafts = await fetchTargetItems(provider, target, limit);
          counters.apiCalls += 1;

          const result = await trackPosts(
            db,
            target.id,
            drafts,
            provider.unitPricePer1000(target.kind),
          );
          counters.fetched += 1;
          counters.itemsNew += result.inserted;
          counters.upserted += result.inserted;
          counters.costUsd += result.costUsd;

          if (drafts.length > 0 && drafts.every((draft) => draft.platform === drafts[0].platform) &&
              drafts[0].platform !== target.platform) {
            fallbackPlatforms.set(target.id, drafts[0].platform);
          }
          attempts.push({ targetId: target.id, platform: target.platform, ok: true });
          await markTargetFetched(db, target.id).catch((error) => {
            console.warn("[hotspot-radar] 更新目標狀態失敗:", errorMessage(error));
          });
        } catch (error) {
          const message = errorMessage(error);
          warnings.push(`target_failed:${target.value}`.slice(0, 120));

          let kind: FailureKind = "unknown";
          try {
            const failure = await markTargetFailed(db, target.id, message, target.failure_count ?? 0);
            kind = failure.kind;
          } catch (recordError) {
            console.error("[hotspot-radar] 寫入失敗狀態時出錯:", errorMessage(recordError));
          }
          attempts.push({
            targetId: target.id,
            platform: target.platform,
            ok: false,
            failureKind: kind,
          });
          failureSummary[kind] = (failureSummary[kind] ?? 0) + 1;

          // 供應商層級錯誤（token 壞、被限流）不該繼續打其他目標
          if (provider.name !== "free" && error instanceof HotspotProviderError && !error.retryable) {
            fatalError = error;
            return;
          }
        } finally {
          busyPlatforms.delete(target.platform);
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (fatalError) throw fatalError;

    const attemptedIds = new Set(attempts.map((attempt) => attempt.targetId));
    const uncoveredByPlatform = countUncoveredByPlatform(
      requestedIds ? activeBriefs.filter((brief) => requestedIds.includes(brief.id)) : activeBriefs,
      attemptedIds,
    );
    const uncoveredTotal = Object.values(uncoveredByPlatform).reduce(
      (sum, value) => sum + Math.max(0, Math.floor(toFiniteNumber(value))),
      0,
    );
    const coverageAttempts = attempts.flatMap((attempt): TargetAttempt[] => {
      const fallback = fallbackPlatforms.get(attempt.targetId);
      return fallback
        ? [{ ...attempt, ok: false }, { ...attempt, platform: fallback }]
        : [attempt];
    });
    const coverage = summarizeCoverage({ attempts: coverageAttempts, uncovered: uncoveredByPlatform });
    const succeeded = attempts.filter((attempt) => attempt.ok).length;
    const failed = attempts.length - succeeded;

    // 判讀由獨立排程（hotspot-radar-gate）或手動「立即判讀」執行：
    // 掃描本身已經用掉大部分牆鐘，留在同一請求內跑判讀只會被平台中止。
    const gate = null;

    const outcome = classifyRunOutcome({
      attempted: attempts.length,
      succeeded,
      failed,
      uncovered: uncoveredTotal,
      failureKinds: Object.keys(failureSummary) as FailureKind[],
      timeBudgetExhausted,
    });

    const costUsd = roundTo(counters.costUsd, 4);
    await finishRun(db, runId, {
      status: outcome.status,
      targets_fetched: counters.fetched,
      targets_attempted: attempts.length,
      targets_failed: failed,
      uncovered_targets: uncoveredTotal,
      items_new: counters.itemsNew,
      items_upserted: counters.upserted,
      api_calls: counters.apiCalls,
      cost_usd: costUsd,
      error_message: warnings.length > 0 ? warnings.join(" · ").slice(0, 500) : null,
      coverage,
      failure_summary: failureSummary as Record<string, number>,
      meta: {
        provider: provider.name,
        scope: requestedIds ? "selected" : "all",
        trimmed: plan.trimmed,
        remaining: uncoveredTotal,
        warnings,
        time_budget_exhausted: timeBudgetExhausted,
        outcome: outcome.summary,
        complete_without_topics: outcome.completeWithoutTopics,
        quota,
        gate,
      },
    });

    const run = await loadRun(db, runId);
    return {
      run,
      status: outcome.status,
      targets_fetched: counters.fetched,
      targets_attempted: attempts.length,
      targets_failed: failed,
      targets_remaining: uncoveredTotal,
      uncovered_targets: uncoveredTotal,
      items_new: counters.itemsNew,
      items_upserted: counters.upserted,
      cost_usd: costUsd,
      warnings,
      coverage,
      outcome,
      gate,
    };
  } catch (error) {
    await finishRun(db, runId, {
      status: "error",
      targets_fetched: counters.fetched,
      targets_attempted: attempts.length,
      targets_failed: attempts.length - counters.fetched,
      items_new: counters.itemsNew,
      items_upserted: counters.upserted,
      api_calls: counters.apiCalls,
      cost_usd: roundTo(counters.costUsd, 4),
      error_message: errorMessage(error).slice(0, 500),
      failure_summary: failureSummary as Record<string, number>,
    }).catch(() => undefined);
    throw error;
  }
}

async function handleManualScan(body: Record<string, unknown>, actor: ContentActor) {
  const scan = await runScan({ body, trigger: "manual" });
  const gate = await handleRegate({}, actor);
  return { ...scan, gate };
}

async function handleCronScan() {
  const db = serviceClient();
  const settings = await loadSettings(db);

  if (!settings.auto_daily) {
    const runId = await startRun(db, "cron", { skipped: "auto_daily_off" });
    await finishRun(db, runId, {
      status: "success",
      meta: { skipped: "auto_daily_off" },
    });
    return emptyScan("auto_daily_off");
  }

  const result = await runScan({ body: {}, trigger: "cron" });

  // 保留清理失敗不影響本次抓取結果
  let pruned = 0;
  try {
    pruned = await pruneOldItems(db, HOTSPOT_RETENTION_DAYS);
  } catch (error) {
    console.error("[hotspot-radar] prune failed:", errorMessage(error));
  }

  return { ...result, pruned };
}

async function handleTestTarget(body: Record<string, unknown>) {
  const kindRaw = body.kind;
  if (!isHotspotKind(kindRaw)) fail(400, "invalid_request", "kind 不合法");

  const kind = kindRaw as HotspotKind;
  const normalized = normalizeTarget(kind, body.value);
  if (!normalized.valid) {
    return {
      valid: false,
      normalized: "",
      preview_count: 0,
      cost_usd: 0,
      run_id: null,
    };
  }

  const db = serviceClient();
  const settings = await loadSettings(db);
  const usage = await loadUsage(db, settings);

  if (usage.month_spend_usd >= settings.monthly_budget_usd) {
    fail(402, "budget_blocked", "本月已達上限，無法再測試目標", {
      month_spend_usd: usage.month_spend_usd,
      budget_usd: settings.monthly_budget_usd,
    });
  }

  const provider = resolveProvider();
  if (provider.supports && !provider.supports(kind, normalized.platform)) {
    const label = kind === "hashtag" ? "Hashtag" : kind === "ad_keyword" ? "廣告" : kind;
    fail(
      400,
      "unsupported_source",
      `目前供應商（${provider.name}）不支援${label}目標`,
    );
  }
  const drafts: HotspotItemDraft[] = await fetchTargetItems(
    provider,
    { kind, value: normalized.value },
    HOTSPOT_TEST_TARGET_PREVIEW,
  );

  const costUsd = estimateCostUsd(drafts.length, provider.unitPricePer1000(kind));
  const runId = await startRun(db, "manual", { kind: "test", provider: provider.name });
  await finishRun(db, runId, {
    status: "success",
    targets_fetched: 0,
    items_new: 0,
    items_upserted: 0,
    api_calls: 1,
    cost_usd: costUsd,
    meta: { kind: "test", normalized: normalized.value },
  });

  return {
    valid: true,
    normalized: normalized.value,
    preview_count: drafts.length,
    cost_usd: costUsd,
    run_id: runId,
  };
}

// ============================================================
// 收藏
// ============================================================

async function handleFavorite(body: Record<string, unknown>, actor: ContentActor) {
  const itemId = requireUuid(body.item_id, "item_id");
  const statusRaw = typeof body.status === "string" ? body.status.trim() : "saved";
  const status = (FAVORITE_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as HotspotFavoriteStatus)
    : null;
  if (!status) fail(400, "invalid_request", "status 只接受 saved / used / dropped");

  const noteProvided = Object.prototype.hasOwnProperty.call(body, "note");
  let note: string | null = null;
  if (noteProvided) {
    note = body.note === null || body.note === undefined ? null : String(body.note).trim() || null;
    if (note && note.length > HOTSPOT_MAX_NOTE_LENGTH) {
      fail(400, "invalid_request", `備註最多 ${HOTSPOT_MAX_NOTE_LENGTH} 字`);
    }
  }

  const db = serviceClient();
  const { data: item, error: itemError } = await db
    .from("hotspot_items")
    .select("id")
    .eq("id", itemId)
    .maybeSingle();
  if (itemError) throw itemError;
  if (!item) fail(404, "item_not_found", "找不到這則內容（可能已被清理）");

  const now = new Date().toISOString();
  const { data: existing, error: findError } = await db
    .from("hotspot_favorites")
    .select("id,status,note")
    .eq("item_id", itemId)
    .maybeSingle();
  if (findError) throw findError;

  if (existing) {
    const patch: Record<string, unknown> = {
      status,
      updated_at: now,
      ...(noteProvided ? { note } : {}),
    };
    const { error } = await db
      .from("hotspot_favorites")
      .update(patch)
      .eq("item_id", itemId);
    if (error) throw error;
  } else {
    const { error } = await db.from("hotspot_favorites").insert({
      item_id: itemId,
      status,
      note,
      created_by: actor.userId,
    });
    if (error) {
      // 兩個人同時收藏同一則內容時，先查再插會撞唯一鍵；改成重試 update，
      // 而不是把使用者的操作變成錯誤。
      if (/duplicate key|23505/i.test(errorMessage(error))) {
        const { error: retryError } = await db
          .from("hotspot_favorites")
          .update({ status, note, updated_at: now })
          .eq("item_id", itemId);
        if (retryError) throw retryError;
      } else {
        throw error;
      }
    }
  }

  const { data: favorite, error: reloadError } = await db
    .from("hotspot_favorites")
    .select("*")
    .eq("item_id", itemId)
    .single();
  if (reloadError) throw reloadError;

  return { favorite };
}

async function handleUnfavorite(body: Record<string, unknown>) {
  const itemId = requireUuid(body.item_id, "item_id");
  const db = serviceClient();
  const { error } = await db.from("hotspot_favorites").delete().eq("item_id", itemId);
  if (error) throw error;
  return { removed: true, item_id: itemId };
}

// ============================================================
// 設定
// ============================================================

async function handleSettings() {
  return settingsPayload(serviceClient());
}

async function handleUpdateSettings(body: Record<string, unknown>, actor: ContentActor) {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (Object.prototype.hasOwnProperty.call(body, "auto_daily")) {
    if (typeof body.auto_daily !== "boolean") {
      fail(400, "invalid_request", "auto_daily 必須是 boolean");
    }
    patch.auto_daily = body.auto_daily;
  }
  if (Object.prototype.hasOwnProperty.call(body, "monthly_budget_usd")) {
    const value = toFiniteNumber(body.monthly_budget_usd);
    if (value < 0 || value > 100_000) fail(400, "invalid_request", "月上限需在 0–100000 之間");
    patch.monthly_budget_usd = roundTo(value, 2);
  }
  if (Object.prototype.hasOwnProperty.call(body, "min_engagement")) {
    const value = Math.floor(toFiniteNumber(body.min_engagement));
    if (value < 0 || value > 1_000_000) fail(400, "invalid_request", "最低互動需在 0–1000000 之間");
    patch.min_engagement = value;
  }
  if (Object.prototype.hasOwnProperty.call(body, "items_per_target")) {
    const value = Math.floor(toFiniteNumber(body.items_per_target));
    if (value < 1 || value > 50) fail(400, "invalid_request", "每目標筆數需在 1–50 之間");
    patch.items_per_target = value;
  }

  if (Object.keys(patch).length <= 1) fail(400, "invalid_request", "沒有可更新的設定欄位");

  patch.updated_by = actor.userId;

  const db = serviceClient();
  const { error } = await db.from("hotspot_settings").update(patch).eq("id", "default");
  if (error) throw error;

  return settingsPayload(db);
}

async function handleSetDaily(body: Record<string, unknown>) {
  const enabled = body.enabled === true;
  const db = serviceClient();
  const { data, error } = await db.rpc("hotspot_radar_set_daily", { p_enabled: enabled });
  if (error) throw error;

  if (data && (data as { ok?: boolean }).ok === false) {
    fail(409, "job_missing", "每日自動抓取尚未建立，請先完成部署（cron migration）");
  }
  return { daily: data };
}

// ============================================================
// 目標 CRUD
// ============================================================

async function handleCreateTarget(body: Record<string, unknown>, actor: ContentActor) {
  const kindRaw = body.kind;
  if (!isHotspotKind(kindRaw)) fail(400, "invalid_request", "kind 不合法");

  const kind = kindRaw as HotspotKind;
  const normalized = normalizeTarget(kind, body.value);
  if (!normalized.valid) {
    fail(
      400,
      "invalid_request",
      kind === "account"
        ? "帳號格式不正確（IG handle、threads.com URL 或 facebook.com 專頁 URL）"
        : kind === "hashtag"
          ? "Hashtag 格式不正確（不可含空白，最多 50 字）"
          : "廣告關鍵字格式不正確（2–80 字，需含文字或數字）",
    );
  }

  const label = optionalText(body.label, 80, "label");
  const notes = optionalText(body.notes, 500, "notes");
  const brandId = optionalUuid(body.brand_id, "brand_id");
  const active = body.active === undefined ? true : body.active === true;
  const boardSlug = optionalText(body.board_slug, 60, "board_slug");

  const db = serviceClient();
  const boardId = boardSlug ? await boardIdForSlug(db, boardSlug) : null;
  if (boardSlug && !boardId) fail(400, "invalid_request", "找不到指定的榜單");

  const { data, error } = await db
    .from("hotspot_targets")
    .insert({
      kind,
      platform: normalized.platform,
      value: normalized.value,
      value_normalized: normalized.value_normalized,
      label,
      brand_id: brandId,
      notes,
      active,
      board_id: boardId,
      created_by: actor.userId,
    })
    .select("*")
    .single();

  if (error) {
    if (/duplicate key|23505/i.test(errorMessage(error))) {
      // 只有 targets 的 23505 才是「目標已存在」；其他表撞唯一鍵不該用這句文案
      if (/hotspot_targets/i.test(errorMessage(error))) {
        fail(409, "target_exists", "這個目標已經存在，不需要重複新增");
      }
      fail(409, "conflict", "資料剛被其他人更新，請重試");
    }
    throw error;
  }

  return { target: data };
}

async function handleUpdateTarget(body: Record<string, unknown>) {
  const id = requireUuid(body.id, "id");
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (Object.prototype.hasOwnProperty.call(body, "label")) {
    patch.label = optionalText(body.label, 80, "label");
  }
  if (Object.prototype.hasOwnProperty.call(body, "notes")) {
    patch.notes = optionalText(body.notes, 500, "notes");
  }
  if (Object.prototype.hasOwnProperty.call(body, "brand_id")) {
    patch.brand_id = optionalUuid(body.brand_id, "brand_id");
  }
  if (Object.prototype.hasOwnProperty.call(body, "active")) {
    if (typeof body.active !== "boolean") fail(400, "invalid_request", "active 必須是 boolean");
    patch.active = body.active;
  }

  const db = serviceClient();
  if (Object.prototype.hasOwnProperty.call(body, "board_slug")) {
    const boardSlug = optionalText(body.board_slug, 60, "board_slug");
    if (boardSlug) {
      const boardId = await boardIdForSlug(db, boardSlug);
      if (!boardId) fail(400, "invalid_request", "找不到指定的榜單");
      patch.board_id = boardId;
    } else {
      patch.board_id = null;
    }
  }

  if (Object.keys(patch).length <= 1) fail(400, "invalid_request", "沒有可更新的欄位");

  const { data, error } = await db
    .from("hotspot_targets")
    .update(patch)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) throw error;
  if (!data) fail(404, "target_not_found", "找不到這個監測目標");
  return { target: data };
}

async function handleDeleteTarget(body: Record<string, unknown>) {
  const id = requireUuid(body.id, "id");
  const db = serviceClient();
  const { error } = await db.from("hotspot_targets").delete().eq("id", id);
  if (error) throw error;
  return { deleted: true, id };
}

// ============================================================
// 入口
// ============================================================

type ActionHandler = (body: Record<string, unknown>, actor: ContentActor) => Promise<unknown>;

/**
 * 只翻譯、不改原文。
 *
 * 計劃書 §三要求「採集後保留原文，譯文另存」，所以這裡寫 `caption_translated`；
 * 若日後有人手動改了原文（caption 不再等於送來的那一份），就不覆蓋譯文。
 */
async function handleTranslateCaptions(body: Record<string, unknown>) {
  const rows = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
  const pending = rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const caption = typeof record.caption === "string" ? record.caption : "";
    if (!UUID_PATTERN.test(id) || !shouldTranslateCaption(caption)) return [];
    return [{ id, caption }];
  });
  if (pending.length === 0) return { items: [] };

  const translated = await translateCaptionTexts(pending.map((row) => row.caption));
  const db = serviceClient();
  const items: { id: string; caption_translated: string }[] = [];
  for (let index = 0; index < pending.length; index += 1) {
    const captionTranslated = translated[index];
    const row = pending[index];
    if (!captionTranslated || !row) continue;
    const { error } = await db
      .from("hotspot_items")
      .update({ caption_translated: captionTranslated })
      .eq("id", row.id)
      .eq("caption", row.caption);
    if (error) throw error;
    items.push({ id: row.id, caption_translated: captionTranslated });
  }
  return { items };
}

/** 手動補判讀（首頁空狀態、或剛抓完還沒輪到判讀時用） */
async function handleRegate(body: Record<string, unknown>, actor: ContentActor) {
  const rawIds = Array.isArray(body.item_ids) ? body.item_ids : [];
  const itemIds = rawIds
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => UUID_PATTERN.test(value))
    .slice(0, 40);
  const limit = clampInt(body.limit, 1, 40, HOTSPOT_GATE_MAX_PER_SCAN);

  const db = serviceClient();
  // 抓取進行中時不要同時判讀同一批內容（會互相覆寫判讀欄位）
  await assertNoRunningScan(db);

  // 判讀也留一筆 run：來源狀態才看得到「上次判讀幾則、為甚麼停」
  const runId = await startRun(db, actor.kind === "service" ? "cron" : "manual", {
    kind: "gate",
    limit,
  });
  try {
    const deadlineMs = Date.now() + HOTSPOT_TIME_BUDGET_MS;
    const expired = await db.rpc("hotspot_expire_receipts");
    if (expired.error) throw expired.error;
    const sampled = itemIds.length || Deno.env.get("HOTSPOT_PROVIDER") === "mock" ? 0 :
      await sampleInstagramLikes(db).catch(error => {
        console.warn("[hotspot-radar] counter sample:", errorMessage(error));
        return 0;
      });
    const outcome = await runEditorialGate(db, {
      limit,
      deadlineMs,
      ...(itemIds.length > 0 ? { itemIds } : {}),
    });
    await finishRun(db, runId, {
      status: outcome.gated > 0 || !outcome.reason ? "success" : "partial",
      items_upserted: outcome.gated,
      meta: { kind: "gate", limit, sampled, gate: outcome },
    });
    return { ...outcome };
  } catch (error) {
    await finishRun(db, runId, {
      status: "error",
      error_message: errorMessage(error).slice(0, 500),
      meta: { kind: "gate" },
    }).catch(() => undefined);
    throw error;
  }
}

/** 編輯更正判斷（人工結論優先，規則重跑不得覆蓋） */
async function handleReview(body: Record<string, unknown>, actor: ContentActor) {
  const itemId = requireUuid(body.item_id, "item_id");
  const rawVerdict = body.verdict;
  const verdict =
    rawVerdict === null || rawVerdict === undefined || rawVerdict === ""
      ? null
      : rawVerdict === "publishable" ||
          rawVerdict === "needs_evidence" ||
          rawVerdict === "excluded"
        ? rawVerdict
        : null;
  if (rawVerdict !== null && rawVerdict !== undefined && rawVerdict !== "" && verdict === null) {
    fail(400, "invalid_request", "verdict 只接受 publishable / needs_evidence / excluded / null");
  }
  const noteProvided = Object.prototype.hasOwnProperty.call(body, "note");
  const note = noteProvided ? optionalText(body.note, 500, "note") : undefined;

  const db = serviceClient();
  const { data, error } = await db
    .from("hotspot_items")
    .update({
      reviewed_verdict: verdict,
      reviewed_by: actor.userId,
      reviewed_at: new Date().toISOString(),
      ...(noteProvided ? { review_note: note ?? null } : {}),
    })
    .eq("id", itemId)
    .select("id,verdict,reviewed_verdict,review_note,reviewed_at,effective_verdict")
    .maybeSingle();
  if (error) throw error;
  if (!data) fail(404, "item_not_found", "找不到這則內容（可能已被清理）");
  return { item: data };
}

async function handleBoards() {
  return { boards: await listBoards(serviceClient()) };
}

async function handleUpdateBoard(body: Record<string, unknown>) {
  const result = await upsertBoard(serviceClient(), body);
  if (!result.board) {
    fail(
      400,
      result.missing.some((item) => item.includes("slug")) ? "invalid_request" : "board_incomplete",
      `榜單設定未齊：${result.missing.join("、")}`,
      { missing: result.missing },
    );
  }
  return { board: result.board };
}

const ACTION_HANDLERS: Record<string, ActionHandler> = {
  scan: (body, actor) => handleManualScan(body, actor),
  translate_captions: (body) => handleTranslateCaptions(body),
  regate: (body, actor) => handleRegate(body, actor),
  review: (body, actor) => handleReview(body, actor),
  boards: () => handleBoards(),
  update_board: (body) => handleUpdateBoard(body),
  scan_all: (_body, actor) => handleManualScan({}, actor),
  test_target: (body) => handleTestTarget(body),
  favorite: (body, actor) => handleFavorite(body, actor),
  unfavorite: (body) => handleUnfavorite(body),
  settings: () => handleSettings(),
  update_settings: (body, actor) => handleUpdateSettings(body, actor),
  set_daily: (body) => handleSetDaily(body),
  create_target: (body, actor) => handleCreateTarget(body, actor),
  update_target: (body) => handleUpdateTarget(body),
  delete_target: (body) => handleDeleteTarget(body),
};

function readAction(body: Record<string, unknown>, actor: ContentActor): string {
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (action) return action;
  // cron 以 service_role 呼叫且不帶 body → 視為 cron_scan
  if (actor.kind === "service") return "cron_scan";
  return fail(400, "unknown_action", "缺少 action");
}

Deno.serve(async (req: Request) => {
  const methodGuard = guardMethod(req);
  if (methodGuard) return methodGuard;

  try {
    const actorResult = await requireActor(req);
    if (actorResult.response) return actorResult.response;
    const actor = actorResult.actor;
    if (!actor) return failJson(401, "invalid_session", "Invalid session");

    const body = await readBody<Record<string, unknown>>(req);
    const action = readAction(body, actor);

    if (action === "cron_scan") {
      const denied = requireServiceRole(req);
      if (denied) return denied;
      return okJson(await handleCronScan());
    }

    const permission = ACTION_ADMIN_ONLY.has(action)
      ? "manage_settings"
      : ACTION_VIEW_ONLY.has(action)
        ? "view"
        : "write";
    const forbidden = requireAction(actor, permission);
    if (forbidden) return forbidden;

    const handler = ACTION_HANDLERS[action];
    if (!handler) return failJson(400, "unknown_action", `未知的動作：${action}`);

    return okJson(await handler(body, actor));
  } catch (error) {
    if (error instanceof HotspotHttpError) {
      return failJson(error.status, error.code, error.message, error.details);
    }
    if (error instanceof HotspotProviderError) {
      return failJson(error.status, error.code, error.message);
    }

    const message = errorMessage(error);
    if (isMissingSchema(message)) {
      return failJson(500, "schema_missing", "熱點雷達資料表尚未建立，請先套用 migration");
    }
    if (/duplicate key|23505/i.test(message)) {
      if (/hotspot_targets/i.test(message)) {
        return failJson(409, "target_exists", "這個目標已經存在，不需要重複新增");
      }
      if (/hotspot_favorites/i.test(message)) {
        return failJson(409, "favorite_conflict", "這則內容的收藏狀態剛被其他人更新，請重試");
      }
      return failJson(409, "conflict", "資料剛被其他人更新，請重試");
    }

    console.error("[hotspot-radar] unhandled error:", message);
    return failJson(500, "internal_error", "處理請求時發生未預期的錯誤");
  }
});
