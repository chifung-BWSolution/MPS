import { supabase } from "./supabase";

/**
 * 每日指令記錄 (developer command log) read + export contract.
 *
 * Reads go through the SECURITY DEFINER RPCs `mps_dev_command_logs_list` /
 * `mps_dev_command_logs_analytics`, which re-resolve the caller's MPS role
 * server-side; the client never sends a role. The Excel export is built by the
 * `mps-development-command-logs` Edge Function using the caller's own JWT.
 *
 * Writes (the append-only `running` → final transition) are service-role only
 * and never originate from this client.
 */

export const DEVELOPMENT_COMMAND_LOG_FUNCTION = "mps-development-command-logs";
export const COMMAND_LOG_PAGE_SIZE = 15;

export type CommandLogStatus = "running" | "completed" | "failed" | "cancelled";

export type CommandLogRow = {
  id: string;
  developerId: string;
  developerName: string;
  developerEmail: string;
  instructionText: string;
  taskReference: string | null;
  model: string | null;
  status: CommandLogStatus;
  startedAt: string;
  completedAt: string | null;
  durationSeconds: number | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  creditsUsed: number | null;
  /** Provider-metered cost in USD (e.g. opencode `cost`). */
  costUsd: number | null;
  resultSummary: string | null;
  failureReason: string | null;
  externalId: string | null;
  createdAt: string;
  businessDate: string;
};

export type CommandLogFilters = {
  from: string;
  to: string;
  developerId: string;
  status: string;
  model: string;
  search: string;
};

export const emptyCommandLogFilters: CommandLogFilters = {
  from: "",
  to: "",
  developerId: "",
  status: "",
  model: "",
  search: "",
};

export type CommandLogListResult = { rows: CommandLogRow[]; total: number };

export type CommandLogDailyStat = {
  businessDate: string;
  developerId: string;
  developerName: string;
  developerEmail: string;
  totalCommands: number;
  completedCount: number;
  failedCount: number;
  cancelledCount: number;
  runningCount: number;
  completionRate: number;
  totalCredits: number;
  totalCostUsd: number;
  totalDurationSeconds: number;
  avgCompletionSeconds: number | null;
  completionsPerHour: number;
  avgCreditPerCommand: number;
};

export type CommandLogDeveloperStat = {
  developerId: string;
  developerName: string;
  developerEmail: string;
  totalCommands: number;
  completedCount: number;
  failedCount: number;
  completionRate: number;
  avgCompletionSeconds: number | null;
  dailyAvgSeconds: number;
  totalCredits: number;
  totalCostUsd: number;
  avgCreditPerCommand: number;
  completionsPerHour: number;
  activeDays: number;
  score: number;
  rank: number;
};

export type CommandLogTopStats = {
  todayCommandCount: number;
  todayCompletedCount: number;
  todayRunningCount: number;
  todayFailedCount: number;
  todayCredits: number;
  todayCostUsd: number;
  todayDurationSeconds: number;
  monthDurationSeconds: number;
  monthCostUsd: number;
  appDurationSeconds: number;
  appCostUsd: number;
  appCommandCount: number;
  appCompletedCount: number;
};

export type CommandLogAnalytics = {
  top: CommandLogTopStats;
  filterOptions: {
    developers: Array<{ id: string; name: string; email: string }>;
    models: string[];
  };
  dailyStats: CommandLogDailyStat[];
  developers: CommandLogDeveloperStat[];
};

export const commandLogStatusLabels: Record<CommandLogStatus, string> = {
  running: "執行中",
  completed: "已完成",
  failed: "失敗",
  cancelled: "取消",
};

const commandLogErrors: Record<string, { title: string; description: string }> = {
  unavailable: { title: "暫時無法載入指令記錄", description: "請稍後再試。" },
  unauthorized: { title: "登入已過期", description: "請重新登入後再試。錯誤參考：CMD-LOG-AUTH" },
  permission_denied: { title: "沒有查看權限", description: "你的角色未獲授權查看此頁。錯誤參考：CMD-LOG-DENY" },
  load_failed: { title: "暫時無法載入指令記錄", description: "請稍後再試。錯誤參考：CMD-LOG-DB" },
  export_failed: { title: "匯出失敗", description: "未能產生統計表，請稍後再試。錯誤參考：CMD-LOG-EXP" },
  not_found: { title: "找不到該指令記錄", description: "記錄可能已被刪除，請重新載入後再試。錯誤參考：CMD-LOG-DEL-404" },
  delete_failed: { title: "刪除指令記錄失敗", description: "請稍後再試。錯誤參考：CMD-LOG-DEL" },
};

export function commandLogErrorMessage(code: string) {
  return commandLogErrors[code] ?? { title: "未能完成每日指令記錄操作", description: "請稍後再試。錯誤參考：CMD-LOG" };
}

function requireClient() {
  if (!supabase) throw new Error("unavailable");
  return supabase;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function asStatus(value: unknown): CommandLogStatus {
  return value === "completed" || value === "failed" || value === "cancelled" ? value : "running";
}

function mapRow(raw: Record<string, unknown>): CommandLogRow {
  return {
    id: asText(raw.id),
    developerId: asText(raw.developer_auth_user_id),
    developerName: asText(raw.developer_name),
    developerEmail: asText(raw.developer_email),
    instructionText: asText(raw.instruction_text),
    taskReference: raw.task_reference ? asText(raw.task_reference) : null,
    model: raw.model ? asText(raw.model) : null,
    status: asStatus(raw.status),
    startedAt: asText(raw.started_at),
    completedAt: raw.completed_at ? asText(raw.completed_at) : null,
    durationSeconds: asNumber(raw.duration_seconds),
    inputTokens: asNumber(raw.input_tokens),
    cachedInputTokens: asNumber(raw.cached_input_tokens),
    outputTokens: asNumber(raw.output_tokens),
    creditsUsed: asNumber(raw.credits_used),
    costUsd: asNumber(raw.cost_usd),
    resultSummary: raw.result_summary ? asText(raw.result_summary) : null,
    failureReason: raw.failure_reason ? asText(raw.failure_reason) : null,
    externalId: raw.external_id ? asText(raw.external_id) : null,
    createdAt: asText(raw.created_at),
    businessDate: asText(raw.business_date),
  };
}

function rpcParams(filters: CommandLogFilters) {
  return {
    p_from: filters.from || null,
    p_to: filters.to || null,
    p_developer: filters.developerId || null,
    p_status: filters.status || null,
    p_model: filters.model || null,
    p_search: filters.search.trim() || null,
  };
}

export async function getCommandLogs(
  filters: CommandLogFilters,
  page = 1,
  pageSize = COMMAND_LOG_PAGE_SIZE,
): Promise<CommandLogListResult> {
  const client = requireClient();
  const offset = Math.max(0, (page - 1) * pageSize);
  const { data, error } = await client.rpc("mps_dev_command_logs_list", {
    ...rpcParams(filters),
    p_limit: pageSize,
    p_offset: offset,
  });
  if (error) throw new Error(error.code === "42501" ? "permission_denied" : "load_failed");
  const payload = (data ?? {}) as { rows?: unknown[]; total?: unknown };
  return {
    rows: Array.isArray(payload.rows) ? payload.rows.map((row) => mapRow(row as Record<string, unknown>)) : [],
    total: Number(payload.total ?? 0) || 0,
  };
}

export async function getCommandLogAnalytics(filters: CommandLogFilters): Promise<CommandLogAnalytics> {
  const client = requireClient();
  const { data, error } = await client.rpc("mps_dev_command_logs_analytics", rpcParams(filters));
  if (error) throw new Error(error.code === "42501" ? "permission_denied" : "load_failed");
  const payload = (data ?? {}) as Record<string, unknown>;
  const top = (payload.top ?? {}) as Record<string, unknown>;
  const options = (payload.filterOptions ?? {}) as Record<string, unknown>;
  return {
    top: {
      todayCommandCount: Number(top.todayCommandCount ?? 0) || 0,
      todayCompletedCount: Number(top.todayCompletedCount ?? 0) || 0,
      todayRunningCount: Number(top.todayRunningCount ?? 0) || 0,
      todayFailedCount: Number(top.todayFailedCount ?? 0) || 0,
      todayCredits: Number(top.todayCredits ?? 0) || 0,
      todayCostUsd: Number(top.todayCostUsd ?? 0) || 0,
      todayDurationSeconds: Number(top.todayDurationSeconds ?? 0) || 0,
      monthDurationSeconds: Number(top.monthDurationSeconds ?? 0) || 0,
      monthCostUsd: Number(top.monthCostUsd ?? 0) || 0,
      appDurationSeconds: Number(top.appDurationSeconds ?? 0) || 0,
      appCostUsd: Number(top.appCostUsd ?? 0) || 0,
      appCommandCount: Number(top.appCommandCount ?? 0) || 0,
      appCompletedCount: Number(top.appCompletedCount ?? 0) || 0,
    },
    filterOptions: {
      developers: Array.isArray(options.developers)
        ? (options.developers as Array<Record<string, unknown>>).map((row) => ({
            id: asText(row.id),
            name: asText(row.name),
            email: asText(row.email),
          }))
        : [],
      models: Array.isArray(options.models) ? (options.models as unknown[]).map((model) => asText(model)).filter(Boolean) : [],
    },
    dailyStats: Array.isArray(payload.dailyStats)
      ? (payload.dailyStats as Array<Record<string, unknown>>).map((row) => ({
          businessDate: asText(row.businessDate),
          developerId: asText(row.developerId),
          developerName: asText(row.developerName),
          developerEmail: asText(row.developerEmail),
          totalCommands: Number(row.totalCommands ?? 0) || 0,
          completedCount: Number(row.completedCount ?? 0) || 0,
          failedCount: Number(row.failedCount ?? 0) || 0,
          cancelledCount: Number(row.cancelledCount ?? 0) || 0,
          runningCount: Number(row.runningCount ?? 0) || 0,
          completionRate: Number(row.completionRate ?? 0) || 0,
          totalCredits: Number(row.totalCredits ?? 0) || 0,
          totalCostUsd: Number(row.totalCostUsd ?? 0) || 0,
          totalDurationSeconds: Number(row.totalDurationSeconds ?? 0) || 0,
          avgCompletionSeconds: asNumber(row.avgCompletionSeconds),
          completionsPerHour: Number(row.completionsPerHour ?? 0) || 0,
          avgCreditPerCommand: Number(row.avgCreditPerCommand ?? 0) || 0,
        }))
      : [],
    developers: Array.isArray(payload.developers)
      ? (payload.developers as Array<Record<string, unknown>>).map((row) => ({
          developerId: asText(row.developerId),
          developerName: asText(row.developerName),
          developerEmail: asText(row.developerEmail),
          totalCommands: Number(row.totalCommands ?? 0) || 0,
          completedCount: Number(row.completedCount ?? 0) || 0,
          failedCount: Number(row.failedCount ?? 0) || 0,
          completionRate: Number(row.completionRate ?? 0) || 0,
          avgCompletionSeconds: asNumber(row.avgCompletionSeconds),
          dailyAvgSeconds: Number(row.dailyAvgSeconds ?? 0) || 0,
          totalCredits: Number(row.totalCredits ?? 0) || 0,
          totalCostUsd: Number(row.totalCostUsd ?? 0) || 0,
          avgCreditPerCommand: Number(row.avgCreditPerCommand ?? 0) || 0,
          completionsPerHour: Number(row.completionsPerHour ?? 0) || 0,
          activeDays: Number(row.activeDays ?? 0) || 0,
          score: Number(row.score ?? 0) || 0,
          rank: Number(row.rank ?? 0) || 0,
        }))
      : [],
  };
}

/**
 * Delete one 每日指令記錄 row. The `mps_dev_command_log_delete` RPC re-checks
 * the caller server-side (only `COMMAND_LOG_DELETE_EMAIL` may delete) and feeds
 * the tombstone so the importer never restores the removed record.
 */
export async function deleteCommandLog(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("mps_dev_command_log_delete", { p_id: id });
  if (!error) return;
  if (error.code === "42501") throw new Error("permission_denied");
  if (error.code === "P0002") throw new Error("not_found");
  if (error.code === "22023") throw new Error("delete_failed");
  throw new Error("delete_failed");
}

function base64ToBytes(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/** Export the filtered 每日統計／指令明細／程式員表現／APP總覽 as one Excel workbook. */
export async function saveCommandLogsExcel(filters: CommandLogFilters): Promise<void> {
  const client = requireClient();
  const { data, error } = await client.functions.invoke(DEVELOPMENT_COMMAND_LOG_FUNCTION, {
    body: { action: "export", filters },
  });
  if (error) throw new Error("export_failed");
  const payload = (data ?? {}) as { base64?: string; filename?: string; mimeType?: string };
  if (!payload.base64) throw new Error("export_failed");
  const blob = new Blob([base64ToBytes(payload.base64)], {
    type: payload.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadBlob(blob, payload.filename || "MPS 每日指令記錄.xlsx");
}

function csvCell(value: string) {
  const safeValue = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  const text = safeValue.replace(/"/g, '""');
  return `"${text}"`;
}

function csvNumber(value: number | null) {
  return value === null ? "" : String(value);
}

/** Build a UTF-8 CSV of the currently loaded 指令明細 rows. */
export function commandLogsCsv(rows: CommandLogRow[]) {
  const header = [
    "日期(香港)",
    "程式員",
    "電郵",
    "指令字眼",
    "開始時間",
    "完成時間",
    "所需時間(秒)",
    "模型",
    "狀態",
    "Credit",
    "成本(USD)",
    "結果摘要",
    "工作編號",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.businessDate,
        row.developerName,
        row.developerEmail,
        row.instructionText,
        row.startedAt,
        row.completedAt ?? "",
        csvNumber(row.durationSeconds),
        row.model ?? "",
        commandLogStatusLabels[row.status],
        csvNumber(row.creditsUsed),
        csvNumber(row.costUsd),
        row.resultSummary ?? "",
        row.taskReference ?? "",
      ]
        .map((value) => csvCell(String(value)))
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function saveCommandLogsCsv(rows: CommandLogRow[], filename = "MPS 每日指令記錄.csv") {
  const blob = new Blob([commandLogsCsv(rows)], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, filename);
}
