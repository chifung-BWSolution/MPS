// MPS 每日指令記錄 (developer command log).
//
// Two clearly separated callers:
//
//   1. Ingestion — the external development/AI tool that observes a command
//      posts `ingest_start` / `ingest_complete` with the shared secret header
//      `x-mps-dev-log-secret`. It never carries a MPS session; the developer is
//      resolved from MPS staff server-side and the client never sends a role,
//      auth id or display name. The service-role key stays in this function.
//
//   2. Reads / export — a signed-in, approved MPS actor invokes `export`, which
//      re-checks the live MPS role against the user's own JWT before reading.
//
// Commands are append-only: start opens a `running` row, complete closes it
// exactly once; a finalised row can never be rewritten through this API.

import * as XLSX from "xlsx";
import {
  authenticate,
  json,
  preflight,
  requiredEnv,
} from "../_shared/development-tools-auth.ts";

const SECRET_HEADER = "x-mps-dev-log-secret";
const MAX_EXPORT_ROWS = 2000;

const STATUS_LABELS: Record<string, string> = {
  running: "執行中",
  completed: "已完成",
  failed: "失敗",
  cancelled: "取消",
};

type Filters = {
  p_from: string | null;
  p_to: string | null;
  p_developer: string | null;
  p_status: string | null;
  p_model: string | null;
  p_search: string | null;
};

function asText(value: unknown, max = 20000): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.slice(0, max);
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function asDateOrNull(value: unknown): string | null {
  const text = asText(value, 40);
  if (!text) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

function filtersFrom(payload: Record<string, unknown>): Filters {
  const filters = (payload.filters ?? {}) as Record<string, unknown>;
  return {
    p_from: asDateOrNull(filters.from),
    p_to: asDateOrNull(filters.to),
    p_developer: asText(filters.developerId, 40),
    p_status: asText(filters.status, 20),
    p_model: asText(filters.model, 200),
    p_search: asText(filters.search, 200),
  };
}

function serviceHeaders() {
  const key = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  return { Authorization: `Bearer ${key}`, apikey: key, "Content-Type": "application/json" };
}

function userHeaders(request: Request) {
  return {
    Authorization: request.headers.get("authorization") || "",
    apikey: requiredEnv("SUPABASE_ANON_KEY"),
    "Content-Type": "application/json",
  };
}

const KNOWN_ERRORS = new Set([
  "unauthorized",
  "auth_token_rejected",
  "auth_service_unavailable",
  "database_unavailable",
  "invalid_action",
  "invalid_records",
  "too_many_records",
  "developer_email_required",
  "developer_email_invalid",
  "instruction_text_required",
  "instruction_text_too_long",
  "unknown_developer",
  "command_log_id_required",
  "command_log_not_found",
  "command_log_already_final",
  "developer_mismatch",
  "invalid_command_status",
  "invalid_credits",
  "result_summary_too_long",
  "failure_reason_too_long",
  "permission_denied",
]);

async function callRpc(
  name: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${requiredEnv("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let message = "";
    try {
      const parsed = (await response.json()) as { message?: string };
      message = typeof parsed.message === "string" ? parsed.message : "";
    } catch {
      // Non-JSON error body → generic code.
    }
    if (KNOWN_ERRORS.has(message)) throw new Error(message);
    if (response.status === 401 || response.status === 403) throw new Error("permission_denied");
    throw new Error("database_unavailable");
  }
  if (response.status === 204) return {};
  return (await response.json()) as Record<string, unknown>;
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

function hasIngestSecret(request: Request) {
  const expected = Deno.env.get("MPS_DEV_COMMAND_LOG_SECRET");
  if (!expected) return false;
  const provided = request.headers.get(SECRET_HEADER) || "";
  return provided.length > 0 && safeEqual(provided, expected);
}

function normalizeImportRecord(value: unknown) {
  const row = (value ?? {}) as Record<string, unknown>;
  return {
    externalId: asText(row.externalId, 200),
    developerEmail: asText(row.developerEmail, 320) ?? "",
    instructionText: asText(row.instructionText, 20000) ?? "",
    taskReference: asText(row.taskReference, 300),
    model: asText(row.model, 200),
    status: asText(row.status, 20),
    startedAt: asText(row.startedAt, 40),
    completedAt: asText(row.completedAt, 40),
    inputTokens: asNumberOrNull(row.inputTokens),
    cachedInputTokens: asNumberOrNull(row.cachedInputTokens),
    outputTokens: asNumberOrNull(row.outputTokens),
    creditsUsed: asNumberOrNull(row.creditsUsed),
    costUsd: asNumberOrNull(row.costUsd),
    resultSummary: asText(row.resultSummary, 5000),
    failureReason: asText(row.failureReason, 2000),
  };
}

async function ingest(payload: Record<string, unknown>) {
  const action = String(payload.action || "");
  if (action === "ingest_import") {
    const records = Array.isArray(payload.records) ? payload.records : [];
    if (!records.length) throw new Error("invalid_records");
    if (records.length > 500) throw new Error("too_many_records");
    return callRpc(
      "mps_dev_command_log_import",
      { p_records: records.map(normalizeImportRecord) },
      serviceHeaders(),
    );
  }
  if (action === "ingest_start") {
    return callRpc(
      "mps_dev_command_log_start",
      {
        p_developer_email: asText(payload.developerEmail, 320) ?? "",
        p_instruction_text: asText(payload.instructionText, 20000) ?? "",
        p_task_reference: asText(payload.taskReference, 300),
        p_model: asText(payload.model, 200),
      },
      serviceHeaders(),
    );
  }
  if (action === "ingest_complete") {
    return callRpc(
      "mps_dev_command_log_complete",
      {
        p_id: asText(payload.id, 40) ?? "",
        p_developer_email: asText(payload.developerEmail, 320) ?? "",
        p_status: asText(payload.status, 20) ?? "",
        p_input_tokens: asNumberOrNull(payload.inputTokens),
        p_cached_input_tokens: asNumberOrNull(payload.cachedInputTokens),
        p_output_tokens: asNumberOrNull(payload.outputTokens),
        p_credits_used: asNumberOrNull(payload.credits),
        p_result_summary: asText(payload.resultSummary, 5000),
        p_failure_reason: asText(payload.failureReason, 2000),
        p_completed_at: asText(payload.completedAt, 40),
      },
      serviceHeaders(),
    );
  }
  throw new Error("invalid_action");
}

function hkNowParts() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}:${get("second")}` };
}

function hkStamp(value: unknown) {
  const text = asText(value, 40);
  if (!text) return "";
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return new Intl.DateTimeFormat("zh-HK", {
    timeZone: "Asia/Hong_Kong",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(date);
}

function filterLabel(filters: Filters) {
  const parts: string[] = [];
  if (filters.p_from || filters.p_to) parts.push(`日期 ${filters.p_from ?? "最早"} 至 ${filters.p_to ?? "最新"}`);
  if (filters.p_developer) parts.push("指定程式員");
  if (filters.p_status) parts.push(`狀態 ${STATUS_LABELS[filters.p_status] ?? filters.p_status}`);
  if (filters.p_model) parts.push(`模型 ${filters.p_model}`);
  if (filters.p_search) parts.push(`關鍵字 ${filters.p_search}`);
  return parts.length ? parts.join("；") : "全部記錄";
}

function sheet(headers: string[], rows: Array<Array<string | number | null>>) {
  return XLSX.utils.aoa_to_sheet([headers, ...rows]);
}

async function exportWorkbook(request: Request, payload: Record<string, unknown>) {
  const filters = filtersFrom(payload);
  const headers = userHeaders(request);
  const analytics = await callRpc("mps_dev_command_logs_analytics", { ...filters }, headers);
  const list = (await callRpc(
    "mps_dev_command_logs_list",
    { ...filters, p_limit: MAX_EXPORT_ROWS, p_offset: 0 },
    headers,
  )) as { rows?: Array<Record<string, unknown>>; total?: number };

  const top = (analytics.top ?? {}) as Record<string, unknown>;
  const dailyStats = (analytics.dailyStats ?? []) as Array<Record<string, unknown>>;
  const developers = (analytics.developers ?? []) as Array<Record<string, unknown>>;
  const rows = (list.rows ?? []) as Array<Record<string, unknown>>;
  const stamp = hkNowParts();

  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(["項目", "數值"], [
      ["今日指令數", Number(top.todayCommandCount ?? 0)],
      ["今日已完成指令數", Number(top.todayCompletedCount ?? 0)],
      ["今日執行中指令數", Number(top.todayRunningCount ?? 0)],
      ["今日失敗指令數", Number(top.todayFailedCount ?? 0)],
      ["今日使用 Credit", Number(top.todayCredits ?? 0)],
      ["今日成本（USD）", Number(top.todayCostUsd ?? 0)],
      ["今日開發總時間（秒）", Number(top.todayDurationSeconds ?? 0)],
      ["本月開發總時間（秒）", Number(top.monthDurationSeconds ?? 0)],
      ["本月成本（USD）", Number(top.monthCostUsd ?? 0)],
      ["整個 APP 累計開發時間（秒）", Number(top.appDurationSeconds ?? 0)],
      ["整個 APP 累計成本（USD）", Number(top.appCostUsd ?? 0)],
      ["整個 APP 累計指令數", Number(top.appCommandCount ?? 0)],
      ["整個 APP 累計完成指令數", Number(top.appCompletedCount ?? 0)],
      ["匯出時間（香港）", `${stamp.date} ${stamp.time}`],
      ["套用篩選", filterLabel(filters)],
    ]),
    "APP總覽",
  );

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(
      ["日期(香港)", "程式員", "電郵", "指令總數", "完成", "失敗", "取消", "執行中", "完成率", "每日 Credit", "每日成本(USD)", "每日總時間(秒)", "平均完成時間(秒)", "每小時完成量", "平均每條 Credit"],
      dailyStats.map((row) => [
        String(row.businessDate ?? ""),
        String(row.developerName ?? ""),
        String(row.developerEmail ?? ""),
        Number(row.totalCommands ?? 0),
        Number(row.completedCount ?? 0),
        Number(row.failedCount ?? 0),
        Number(row.cancelledCount ?? 0),
        Number(row.runningCount ?? 0),
        (Number(row.completionRate ?? 0) * 100).toFixed(2) + "%",
        Number(row.totalCredits ?? 0),
        Number(row.totalCostUsd ?? 0),
        Number(row.totalDurationSeconds ?? 0),
        row.avgCompletionSeconds === null || row.avgCompletionSeconds === undefined ? "" : Number(row.avgCompletionSeconds),
        Number(row.completionsPerHour ?? 0),
        Number(row.avgCreditPerCommand ?? 0),
      ]),
    ),
    "每日統計",
  );

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(
      ["日期(香港)", "程式員", "電郵", "指令字眼", "開始時間", "完成時間", "所需時間(秒)", "模型", "狀態", "Credit", "成本(USD)", "輸入 Token", "快取輸入 Token", "輸出 Token", "結果摘要", "失敗原因", "工作編號"],
      rows.map((row) => [
        String(row.business_date ?? ""),
        String(row.developer_name ?? ""),
        String(row.developer_email ?? ""),
        String(row.instruction_text ?? ""),
        hkStamp(row.started_at),
        hkStamp(row.completed_at),
        row.duration_seconds === null || row.duration_seconds === undefined ? "" : Number(row.duration_seconds),
        String(row.model ?? ""),
        STATUS_LABELS[String(row.status ?? "")] ?? String(row.status ?? ""),
        row.credits_used === null || row.credits_used === undefined ? "" : Number(row.credits_used),
        row.cost_usd === null || row.cost_usd === undefined ? "" : Number(row.cost_usd),
        row.input_tokens === null || row.input_tokens === undefined ? "" : Number(row.input_tokens),
        row.cached_input_tokens === null || row.cached_input_tokens === undefined ? "" : Number(row.cached_input_tokens),
        row.output_tokens === null || row.output_tokens === undefined ? "" : Number(row.output_tokens),
        String(row.result_summary ?? ""),
        String(row.failure_reason ?? ""),
        String(row.task_reference ?? ""),
      ]),
    ),
    "指令明細",
  );

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(
      ["排名", "程式員", "電郵", "完成指令數", "指令總數", "完成率", "平均完成時間(秒)", "每日平均工作時間(秒)", "總 Credit", "總成本(USD)", "每條平均 Credit", "每小時完成指令數", "活躍日數", "失敗次數", "工作表現分數"],
      developers.map((row) => [
        Number(row.rank ?? 0),
        String(row.developerName ?? ""),
        String(row.developerEmail ?? ""),
        Number(row.completedCount ?? 0),
        Number(row.totalCommands ?? 0),
        (Number(row.completionRate ?? 0) * 100).toFixed(2) + "%",
        row.avgCompletionSeconds === null || row.avgCompletionSeconds === undefined ? "" : Number(row.avgCompletionSeconds),
        Number(row.dailyAvgSeconds ?? 0),
        Number(row.totalCredits ?? 0),
        Number(row.totalCostUsd ?? 0),
        Number(row.avgCreditPerCommand ?? 0),
        Number(row.completionsPerHour ?? 0),
        Number(row.activeDays ?? 0),
        Number(row.failedCount ?? 0),
        Number(row.score ?? 0),
      ]),
    ),
    "程式員表現",
  );

  const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
  return {
    filename: `${stamp.date} MPS 每日指令記錄.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64,
    truncated: (list.total ?? 0) > rows.length,
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return preflight(request);
  if (request.method !== "POST") return json(request, { error: "method_not_allowed" }, 405);
  try {
    const payload = (await request.json()) as Record<string, unknown>;
    if (hasIngestSecret(request)) {
      const result = await ingest(payload);
      if (result && typeof result === "object" && "error" in result) {
        throw new Error(String((result as { error: unknown }).error));
      }
      return json(request, result);
    }
    await authenticate(request);
    await(request);
    if (payload.action !== "export") throw new Error("invalid_action");
    return json(request, await exportWorkbook(request, payload));
  } catch (error) {
    const code = error instanceof Error ? error.message : "command_log_failed";
    const status = code === "unauthorized" || code === "auth_token_rejected" || code === "permission_denied"
      ? (code === "permission_denied" ? 403 : 401)
      : code === "unknown_developer" || code === "command_log_not_found"
      ? 404
      : code === "auth_service_unavailable" || code === "database_unavailable"
      ? 503
      : 400;
    return json(request, { error: KNOWN_ERRORS.has(code) ? code : "command_log_failed" }, status);
  }
});
