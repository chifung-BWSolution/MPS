import { supabase } from "./supabase";

/**
 * 開發成本 (development cost) read + write + export contract.
 *
 * Reads go through the SECURITY DEFINER RPC `mps_development_cost_overview`,
 * which re-resolves the caller's MPS role server-side; the client never sends a
 * role. Rate changes go through `mps_development_cost_save_rate` (Super Admin
 * only, re-checked server-side) with revision-conflict detection. The impact
 * preview uses `mps_development_cost_preview_rate`. The Excel export is built by
 * the `mps-development-cost` Edge Function using the caller's own JWT.
 *
 * HKD labour cost and the source-tool USD cost stay strictly separate; this
 * module never combines them.
 */

export const DEVELOPMENT_COST_FUNCTION = "mps-development-cost";
export const DEVELOPMENT_COST_PAGE_SIZE = 15;

export type DevelopmentCostStatus = "priced" | "partial" | "none";
export type DevelopmentRateStatus = "current" | "scheduled" | "historical" | "superseded";
export type DevelopmentRateOperation = "create_rate" | "correct_rate" | "schedule_rate";

export type DevelopmentRateRef = {
  rate: number;
  effectiveFrom: string;
  revision: number;
};

export type DevelopmentLatestVersion = {
  revision: number;
  effectiveFrom: string;
  rate: number;
  reason: string;
  createdAt: string;
  createdByName: string;
  createdByEmail: string;
};

export type DevelopmentCostSummary = {
  monthStart: string | null;
  completedCount: number;
  missingDurationCount: number;
  durationSeconds: number;
  pricedSeconds: number;
  unpricedSeconds: number;
  labourCostHkd: number;
  toolCostUsd: number;
  toolCostCount: number;
  rateMin: number | null;
  rateMax: number | null;
  rateCount: number;
  status: DevelopmentCostStatus;
};

export type DevelopmentMonthlyRow = DevelopmentCostSummary & { monthStart: string };

export type DevelopmentRateVersion = {
  revision: number;
  effectiveFrom: string;
  rate: number;
  reason: string;
  createdAt: string;
  createdByName: string;
  createdByEmail: string;
  operation: DevelopmentRateOperation | null;
  status: DevelopmentRateStatus;
};

export type DevelopmentCostOverview = {
  currentRevision: number;
  currentRate: DevelopmentRateRef | null;
  nextScheduledRate: DevelopmentRateRef | null;
  latestVersion: DevelopmentLatestVersion | null;
  monthSummary: DevelopmentCostSummary;
  appSummary: DevelopmentCostSummary;
  monthlyRows: DevelopmentMonthlyRow[];
  monthlyTotal: number;
  earliestCompletedDate: string | null;
  earliestUnpricedDate: string | null;
  rateVersions: DevelopmentRateVersion[];
};

export type DevelopmentCostOverviewQuery = {
  page?: number;
  pageSize?: number;
  monthFrom?: string;
  monthTo?: string;
};

export type DevelopmentRateInput = {
  hourlyRateHkd: number;
  effectiveFrom: string;
  changeReason: string;
  expectedRevision: number;
};

export type DevelopmentRateImpact = {
  effectiveFrom: string;
  startDate: string | null;
  endDate: string | null;
  monthCount: number;
  completedCount: number;
  durationSeconds: number;
  currentCostHkd: number;
  proposedCostHkd: number;
  deltaHkd: number;
  isHistoricalRecalc: boolean;
};

export type DevelopmentRateSaveResult = {
  revision: number;
  operation: DevelopmentRateOperation;
  currentRate: DevelopmentRateRef;
  affected: DevelopmentRateImpact;
  audit: {
    revision: number;
    effectiveFrom: string;
    rate: number;
    reason: string;
    actorRole: string;
    createdAt: string;
  };
};

const developmentCostErrors: Record<string, { title: string; description: string }> = {
  unavailable: { title: "暫時無法載入開發成本", description: "請稍後再試。" },
  unauthorized: { title: "登入已過期", description: "請重新登入後再試。錯誤參考：DEV-COST-AUTH" },
  permission_denied: { title: "沒有權限", description: "你的 MPS 角色未獲授權執行此操作。錯誤參考：DEV-COST-DENY" },
  load_failed: { title: "暫時無法載入開發成本", description: "請稍後再試。錯誤參考：DEV-COST-DB" },
  export_failed: { title: "匯出失敗", description: "未能產生成本表，請稍後再試。錯誤參考：DEV-COST-EXP" },
  save_failed: { title: "未能儲存時薪", description: "請稍後再試。錯誤參考：DEV-COST-SAVE" },
  development_cost_revision_conflict: {
    title: "成本設定已被更新",
    description: "另一位管理員已儲存新時薪。請重新載入最新設定後再確認。",
  },
  invalid_hourly_rate: { title: "時薪無效", description: "時薪必須大於 0，且最多兩位小數。" },
  invalid_effective_from: { title: "生效日期無效", description: "請選擇有效的生效日期。" },
  invalid_change_reason: { title: "變更原因無效", description: "變更原因去除空白後須為 3 至 300 個字元。" },
};

export function developmentCostErrorMessage(code: string) {
  return developmentCostErrors[code] ?? {
    title: "未能完成開發成本操作",
    description: "請稍後再試。錯誤參考：DEV-COST",
  };
}

function requireClient() {
  if (!supabase) throw new Error("unavailable");
  return supabase;
}

/**
 * Map a PostgREST error to a stable client code: our RPCs raise named
 * exceptions (surfaced as `message`), while generic failures only carry a
 * SQLSTATE `code` (42501 permission, otherwise load/save failure).
 */
function rpcErrorCode(error: { code?: string; message?: string } | null, fallback: string): string {
  const message = error?.message ?? "";
  if (Object.prototype.hasOwnProperty.call(developmentCostErrors, message)) return message;
  if (error?.code === "40001") return "development_cost_revision_conflict";
  if (error?.code === "42501") return "permission_denied";
  return fallback;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return fallback;
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const number = asNumber(value, Number.NaN);
  return Number.isFinite(number) ? number : null;
}

function asStatus(value: unknown): DevelopmentCostStatus {
  return value === "partial" || value === "none" ? value : "priced";
}

function asRateStatus(value: unknown): DevelopmentRateStatus {
  return value === "scheduled" || value === "historical" || value === "superseded" ? value : "current";
}

function asOperation(value: unknown): DevelopmentRateOperation | null {
  return value === "create_rate" || value === "correct_rate" || value === "schedule_rate" ? value : null;
}

function mapSummary(raw: Record<string, unknown>): DevelopmentCostSummary {
  return {
    monthStart: raw.monthStart ? asText(raw.monthStart) : null,
    completedCount: asNumber(raw.completedCount),
    missingDurationCount: asNumber(raw.missingDurationCount),
    durationSeconds: asNumber(raw.durationSeconds),
    pricedSeconds: asNumber(raw.pricedSeconds),
    unpricedSeconds: asNumber(raw.unpricedSeconds),
    labourCostHkd: asNumber(raw.labourCostHkd),
    toolCostUsd: asNumber(raw.toolCostUsd),
    toolCostCount: asNumber(raw.toolCostCount),
    rateMin: asNullableNumber(raw.rateMin),
    rateMax: asNullableNumber(raw.rateMax),
    rateCount: asNumber(raw.rateCount),
    status: asStatus(raw.status),
  };
}

function mapRateRef(value: unknown): DevelopmentRateRef | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (raw.rate === null || raw.rate === undefined) return null;
  return {
    rate: asNumber(raw.rate),
    effectiveFrom: asText(raw.effectiveFrom),
    revision: asNumber(raw.revision),
  };
}

function mapMonthlyRow(raw: Record<string, unknown>): DevelopmentMonthlyRow {
  return { ...mapSummary(raw), monthStart: asText(raw.monthStart) };
}

function mapVersion(raw: Record<string, unknown>): DevelopmentRateVersion {
  return {
    revision: asNumber(raw.revision),
    effectiveFrom: asText(raw.effectiveFrom),
    rate: asNumber(raw.rate),
    reason: asText(raw.reason),
    createdAt: asText(raw.createdAt),
    createdByName: asText(raw.createdByName),
    createdByEmail: asText(raw.createdByEmail),
    operation: asOperation(raw.operation),
    status: asRateStatus(raw.status),
  };
}

function mapImpact(raw: Record<string, unknown>): DevelopmentRateImpact {
  return {
    effectiveFrom: asText(raw.effectiveFrom),
    startDate: raw.startDate ? asText(raw.startDate) : null,
    endDate: raw.endDate ? asText(raw.endDate) : null,
    monthCount: asNumber(raw.monthCount),
    completedCount: asNumber(raw.completedCount),
    durationSeconds: asNumber(raw.durationSeconds),
    currentCostHkd: asNumber(raw.currentCostHkd),
    proposedCostHkd: asNumber(raw.proposedCostHkd),
    deltaHkd: asNumber(raw.deltaHkd),
    isHistoricalRecalc: raw.isHistoricalRecalc === true,
  };
}

export async function getDevelopmentCostOverview(
  query: DevelopmentCostOverviewQuery = {},
): Promise<DevelopmentCostOverview> {
  const client = requireClient();
  const pageSize = query.pageSize ?? DEVELOPMENT_COST_PAGE_SIZE;
  const page = Math.max(1, query.page ?? 1);
  const { data, error } = await client.rpc("mps_development_cost_overview", {
    p_month_from: query.monthFrom || null,
    p_month_to: query.monthTo || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) throw new Error(rpcErrorCode(error, "load_failed"));
  const payload = (data ?? {}) as Record<string, unknown>;
  const latest = payload.latestVersion as Record<string, unknown> | null | undefined;
  return {
    currentRevision: asNumber(payload.currentRevision),
    currentRate: mapRateRef(payload.currentRate),
    nextScheduledRate: mapRateRef(payload.nextScheduledRate),
    latestVersion: latest
      ? {
          revision: asNumber(latest.revision),
          effectiveFrom: asText(latest.effectiveFrom),
          rate: asNumber(latest.rate),
          reason: asText(latest.reason),
          createdAt: asText(latest.createdAt),
          createdByName: asText(latest.createdByName),
          createdByEmail: asText(latest.createdByEmail),
        }
      : null,
    monthSummary: mapSummary((payload.monthSummary ?? {}) as Record<string, unknown>),
    appSummary: mapSummary((payload.appSummary ?? {}) as Record<string, unknown>),
    monthlyRows: Array.isArray(payload.monthlyRows)
      ? (payload.monthlyRows as Array<Record<string, unknown>>).map(mapMonthlyRow)
      : [],
    monthlyTotal: asNumber(payload.monthlyTotal),
    earliestCompletedDate: payload.earliestCompletedDate ? asText(payload.earliestCompletedDate) : null,
    earliestUnpricedDate: payload.earliestUnpricedDate ? asText(payload.earliestUnpricedDate) : null,
    rateVersions: Array.isArray(payload.rateVersions)
      ? (payload.rateVersions as Array<Record<string, unknown>>).map(mapVersion)
      : [],
  };
}

export async function previewDevelopmentRate(input: DevelopmentRateInput): Promise<DevelopmentRateImpact> {
  const client = requireClient();
  const { data, error } = await client.rpc("mps_development_cost_preview_rate", {
    p_hourly_rate_hkd: input.hourlyRateHkd,
    p_effective_from: input.effectiveFrom,
    p_expected_revision: input.expectedRevision,
  });
  if (error) throw new Error(rpcErrorCode(error, "load_failed"));
  return mapImpact((data ?? {}) as Record<string, unknown>);
}

export async function saveDevelopmentRate(input: DevelopmentRateInput): Promise<DevelopmentRateSaveResult> {
  const client = requireClient();
  const { data, error } = await client.rpc("mps_development_cost_save_rate", {
    p_hourly_rate_hkd: input.hourlyRateHkd,
    p_effective_from: input.effectiveFrom,
    p_change_reason: input.changeReason.trim(),
    p_expected_revision: input.expectedRevision,
  });
  if (error) throw new Error(rpcErrorCode(error, "save_failed"));
  const payload = (data ?? {}) as Record<string, unknown>;
  const current = mapRateRef(payload.currentRate);
  if (!current) throw new Error("save_failed");
  return {
    revision: asNumber(payload.revision),
    operation: asOperation(payload.operation) ?? "create_rate",
    currentRate: current,
    affected: mapImpact((payload.affected ?? {}) as Record<string, unknown>),
    audit: (() => {
      const audit = (payload.audit ?? {}) as Record<string, unknown>;
      return {
        revision: asNumber(audit.revision),
        effectiveFrom: asText(audit.effectiveFrom),
        rate: asNumber(audit.rate),
        reason: asText(audit.reason),
        actorRole: asText(audit.actorRole),
        createdAt: asText(audit.createdAt),
      };
    })(),
  };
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

/** Export the overview, monthly rows and rate versions as one Excel workbook. */
export async function saveDevelopmentCostExcel(): Promise<void> {
  const client = requireClient();
  const { data, error } = await client.functions.invoke(DEVELOPMENT_COST_FUNCTION, {
    body: { action: "export" },
  });
  if (error) throw new Error("export_failed");
  const payload = (data ?? {}) as { base64?: string; filename?: string; mimeType?: string };
  if (!payload.base64) throw new Error("export_failed");
  const blob = new Blob([base64ToBytes(payload.base64)], {
    type: payload.mimeType || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  downloadBlob(blob, payload.filename || "MPS 開發成本.xlsx");
}
