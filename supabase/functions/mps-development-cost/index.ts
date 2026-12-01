// MPS 開發成本 (development cost) Excel export.
//
// A signed-in, approved MPS actor invokes `export`. The function re-checks the
// live MPS role through the caller's own JWT and reads the
// same `mps_development_cost_overview` RPC the page uses, so the workbook can
// never disagree with the screen. The service-role key stays in this function
// and is never used to bypass the caller's authorization.
//
// HKD 開發工時成本 and USD 來源工具成本 are written as separate columns and are
// never summed together; no FX rate is applied. No internal ids leave the
// server and the pricing scope (completed commands only, Asia/Hong_Kong) is
// stated on every sheet.

import * as XLSX from "xlsx";
import { authenticate, json, preflight, requiredEnv } from "../_shared/development-tools-auth.ts";

const MONTH_ROW_CAP = 240;

const STATUS_LABELS: Record<string, string> = {
  priced: "已完整計價",
  partial: "有未定價工時或缺少耗時",
  none: "未有記錄",
};

const VERSION_STATUS_LABELS: Record<string, string> = {
  current: "目前有效",
  scheduled: "未來排程",
  historical: "歷史",
  superseded: "已取代",
};

async function callRpc(
  name: string,
  body: Record<string, unknown>,
  authorization: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${requiredEnv("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      Authorization: authorization,
      apikey: requiredEnv("SUPABASE_ANON_KEY"),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403) throw new Error("permission_denied");
  if (!response.ok) throw new Error("database_unavailable");
  if (response.status === 204) return {};
  return (await response.json()) as Record<string, unknown>;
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
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-HK", {
    timeZone: "Asia/Hong_Kong",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(date);
}

function num(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function labour(row: Record<string, unknown>) {
  if (num(row.pricedSeconds) > 0 || num(row.rateCount) > 0) return num(row.labourCostHkd);
  if (num(row.unpricedSeconds) > 0) return "未定價";
  return num(row.completedCount) > num(row.missingDurationCount) ? 0 : "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function rateRangeLabel(row: Record<string, unknown>) {
  const count = num(row.rateCount);
  const min = row.rateMin === null || row.rateMin === undefined ? null : num(row.rateMin);
  const max = row.rateMax === null || row.rateMax === undefined ? null : num(row.rateMax);
  if (count === 0 || min === null) return "";
  if (count === 1 || max === null || min === max) return String(min);
  return `${min} – ${max}（${count} 個費率）`;
}

function sheet(headers: string[], rows: Array<Array<string | number | null>>) {
  return XLSX.utils.aoa_to_sheet([headers, ...rows]);
}

async function exportWorkbook(authorization: string) {
  const overview = await callRpc(
    "mps_development_cost_overview",
    { p_month_from: null, p_month_to: null, p_limit: MONTH_ROW_CAP, p_offset: 0 },
    authorization,
  );

  const currentRate = (overview.currentRate ?? null) as Record<string, unknown> | null;
  const nextRate = (overview.nextScheduledRate ?? null) as Record<string, unknown> | null;
  const latest = (overview.latestVersion ?? null) as Record<string, unknown> | null;
  const month = (overview.monthSummary ?? {}) as Record<string, unknown>;
  const app = (overview.appSummary ?? {}) as Record<string, unknown>;
  const monthlyRows = (overview.monthlyRows ?? []) as Array<Record<string, unknown>>;
  const versions = (overview.rateVersions ?? []) as Array<Record<string, unknown>>;
  const stamp = hkNowParts();
  const truncated = num(overview.monthlyTotal) > monthlyRows.length;

  const workbook = XLSX.utils.book_new();

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(["項目", "數值"], [
      ["計價口徑", "只計算已完成指令（status = completed）的記錄耗時，不等同員工出勤工時；業務日期按 Asia/Hong_Kong。"],
      ["幣別", "開發工時成本以 HKD 顯示；來源工具成本以 USD 顯示，兩者不相加、不設匯率。"],
      ["目前每小時成本（HKD）", currentRate ? num(currentRate.rate) : ""],
      ["目前生效日期", currentRate ? text(currentRate.effectiveFrom) : ""],
      ["下一個已排程費率（HKD）", nextRate ? num(nextRate.rate) : ""],
      ["下一個生效日期", nextRate ? text(nextRate.effectiveFrom) : ""],
      ["最後更新者", latest ? text(latest.createdByName) : ""],
      ["最後更新電郵", latest ? text(latest.createdByEmail) : ""],
      ["最後更新時間（香港）", latest ? hkStamp(latest.createdAt) : ""],
      ["本月月份", text(month.monthStart)],
      ["本月完成指令數", num(month.completedCount)],
      ["本月完成工時（秒）", num(month.durationSeconds)],
      ["本月已定價工時（秒）", num(month.pricedSeconds)],
      ["本月未定價工時（秒）", num(month.unpricedSeconds)],
      ["本月開發工時成本（HKD）", labour(month)],
      ["本月工具成本（USD）", num(month.toolCostCount) ? num(month.toolCostUsd) : ""],
      ["本月缺少耗時的完成指令", num(month.missingDurationCount)],
      ["整個 App 完成指令數", num(app.completedCount)],
      ["整個 App 完成工時（秒）", num(app.durationSeconds)],
      ["整個 App 已定價工時（秒）", num(app.pricedSeconds)],
      ["整個 App 未定價工時（秒）", num(app.unpricedSeconds)],
      ["整個 App 開發工時成本（HKD）", labour(app)],
      ["整個 App 工具成本（USD）", num(app.toolCostCount) ? num(app.toolCostUsd) : ""],
      ["整個 App 缺少耗時的完成指令", num(app.missingDurationCount)],
      ["整個 App 累計狀態", STATUS_LABELS[text(app.status)] ?? text(app.status)],
      ["最早完成指令日期", text(overview.earliestCompletedDate)],
      ["最早未定價日期", text(overview.earliestUnpricedDate)],
      ["匯出時間（香港）", `${stamp.date} ${stamp.time}`],
    ]),
    "APP成本總覽",
  );

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(
      ["月份(香港)", "完成指令", "完成工時(秒)", "已定價工時(秒)", "未定價工時(秒)", "套用時薪(HKD)", "工時成本(HKD)", "工具成本(USD)", "缺少耗時的完成指令", "未定價說明", "狀態"],
      monthlyRows.map((row) => [
        text(row.monthStart),
        num(row.completedCount),
        num(row.durationSeconds),
        num(row.pricedSeconds),
        num(row.unpricedSeconds),
        rateRangeLabel(row),
        labour(row),
        num(row.toolCostCount) === 0 ? "" : num(row.toolCostUsd),
        num(row.missingDurationCount),
        num(row.unpricedSeconds) > 0 ? "部分月份未定價，成本非完整總額" : "",
        STATUS_LABELS[text(row.status)] ?? text(row.status),
      ]),
    ),
    "每月開發成本",
  );

  XLSX.utils.book_append_sheet(
    workbook,
    sheet(
      ["Revision", "生效日期", "每小時成本(HKD)", "狀態", "變更原因", "操作者", "操作者電郵", "建立時間(香港)"],
      versions.map((row) => [
        `R${num(row.revision)}`,
        text(row.effectiveFrom),
        num(row.rate),
        VERSION_STATUS_LABELS[text(row.status)] ?? text(row.status),
        text(row.reason),
        text(row.createdByName),
        text(row.createdByEmail),
        hkStamp(row.createdAt),
      ]),
    ),
    "時薪版本",
  );

  const base64 = XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
  return {
    filename: `${stamp.date} MPS 開發成本.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    base64,
    truncated,
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return preflight(request);
  if (request.method !== "POST") return json(request, { error: "method_not_allowed" }, 405);
  try {
    await authenticate(request);
    await(request);
    const payload = (await request.json()) as Record<string, unknown>;
    if (payload.action !== "export") throw new Error("invalid_action");
    return json(request, await exportWorkbook(request.headers.get("authorization") || ""));
  } catch (error) {
    const code = error instanceof Error ? error.message : "development_cost_failed";
    const status = code === "unauthorized" || code === "auth_token_rejected" || code === "permission_denied"
      ? (code === "permission_denied" ? 403 : 401)
      : code === "auth_service_unavailable" || code === "database_unavailable"
      ? 503
      : 400;
    const publicCode = status === 400 && code !== "invalid_action" ? "development_cost_failed" : code;
    return json(request, { error: publicCode }, status);
  }
});
