/**
 * Magnific 圖片 API（Freepik 母公司的同名服務）。
 *
 * 全部都是非同步任務：POST 建任務 → GET 輪詢 → generated[0] 是圖片網址 → 抓回位元組。
 * 輸入圖直接吃 base64（除 remove-background 需要公開網址，所以那個端點不用）。
 *
 * 錯誤分類只做一件事：把「這家不能付／不能用」跟「真的壞了」分開，
 * 前者讓上層換一家，後者照實回報。
 */

const DEFAULT_BASE_URL = "https://api.magnific.com";
const POLL_INTERVAL_MS = 2_000;

import { readImageSize } from "./imageBytes.ts";

export type MagnificErrorCode =
  | "insufficient_credits"
  | "auth_invalid"
  | "rate_limited"
  | "not_configured"
  | "model_unavailable"
  | "blocked"
  | "timeout"
  | "upstream_error";

export class MagnificError extends Error {
  readonly code: MagnificErrorCode;

  constructor(code: MagnificErrorCode, message: string) {
    super(message);
    this.name = "MagnificError";
    this.code = code;
  }
}

export interface MagnificImageResult {
  bytes: Uint8Array;
  mimeType: string;
  width: number;
  height: number;
  provider: string;
}

export interface MagnificImageRequest {
  /** Magnific 的業務端點（不含 /v1/ai 前綴），例如 image-upscaler。 */
  path: string;
  body: Record<string, unknown>;
  /** 寫進結果的模型／端點名稱，方便審計。 */
  label: string;
  timeoutMs?: number;
}

export function magnificApiKey(): string {
  const env = (key: string) => (Deno.env.get(key) || "").trim();
  return env("MAGNIFIC_API_KEY") || env("FREEPIC_API_KEY") || env("FREEPIK_API_KEY");
}

export function magnificConfigured(): boolean {
  return Boolean(magnificApiKey());
}

function baseUrl(): string {
  return (Deno.env.get("MAGNIFIC_BASE_URL") || DEFAULT_BASE_URL).replace(/\/$/, "");
}

function classify(status: number, message: string): MagnificError {
  const text = (message || "").toString();
  if (/credit|insufficient|balance|payment|quota/i.test(text)) {
    return new MagnificError("insufficient_credits", text || "Magnific 額度不足");
  }
  if (status === 401 || status === 403) return new MagnificError("auth_invalid", text || "Magnific 金鑰無效");
  if (status === 402) return new MagnificError("insufficient_credits", text || "Magnific 額度不足（402）");
  if (status === 429) return new MagnificError("rate_limited", text || "Magnific 頻率受限");
  if (status === 404) return new MagnificError("model_unavailable", text || "Magnific 端點或模型不存在");
  if (status === 422) return new MagnificError("blocked", text || "Magnific 拒絕這張圖");
  return new MagnificError("upstream_error", text || `Magnific 呼叫失敗（HTTP ${status}）`);
}

interface TaskPayload {
  data?: {
    task_id?: string;
    status?: string;
    generated?: string[];
    error?: string;
  };
  /** style-transfer 等端點把任務放在頂層，不是 data 裡。 */
  task_id?: string;
  task_status?: string;
  status?: string;
  generated?: string[];
  message?: string;
  error?: string | { message?: string };
}

/** Magnific 各端點的回應層級不一致，這裡統一讀法。 */
function readTask(payload: TaskPayload): { taskId: string | null; status: string; generated: string[] } {
  const nested = payload.data;
  return {
    taskId: nested?.task_id || payload.task_id || null,
    status: nested?.status || payload.task_status || payload.status || "",
    generated: nested?.generated || payload.generated || [],
  };
}

function errorText(payload: TaskPayload): string {
  if (typeof payload.error === "string") return payload.error;
  if (payload.error && typeof payload.error === "object") return payload.error.message || "";
  if (payload.message) {
    // Magnific 的驗證錯誤只回 "Validation error"，真正原因在 details / errors 裡；
    // 不帶出來就只會看到一句廢話。
    const extra = (payload as Record<string, unknown>).details
      ?? (payload as Record<string, unknown>).errors
      ?? (payload as Record<string, unknown>).invalid_params;
    return extra ? `${payload.message}：${JSON.stringify(extra).slice(0, 400)}` : payload.message;
  }
  return "";
}

function isFinished(status: string): boolean {
  return /completed|succeed|success|finished/i.test(status);
}

function isFailed(status: string): boolean {
  return /failed|error|cancel/i.test(status);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 送一次 Magnific 任務並等它完成，回傳圖片位元組。 */
export async function runMagnificImage(request: MagnificImageRequest): Promise<MagnificImageResult> {
  const key = magnificApiKey();
  if (!key) throw new MagnificError("not_configured", "缺少 MAGNIFIC_API_KEY");

  const timeoutMs = request.timeoutMs ?? 90_000;
  const deadline = Date.now() + timeoutMs;
  const url = `${baseUrl()}/v1/ai/${request.path}`;

  const created = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-magnific-api-key": key },
    body: JSON.stringify(request.body),
  });
  const createdPayload = (await created.json().catch(() => ({}))) as TaskPayload;
  if (!created.ok) throw classify(created.status, errorText(createdPayload));

  const createdTask = readTask(createdPayload);
  if (!createdTask.taskId) {
    // 少數端點會同步回圖；有的話直接用。
    const inline = createdTask.generated[0];
    if (!inline) {
      throw new MagnificError(
        "upstream_error",
        `Magnific 沒有回傳任務編號：${JSON.stringify(createdPayload).slice(0, 300)}`,
      );
    }
    return fetchImage(inline, request.label);
  }

  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const polled = await fetch(`${url}/${encodeURIComponent(createdTask.taskId)}`, {
      headers: { "x-magnific-api-key": key },
    });
    const payload = (await polled.json().catch(() => ({}))) as TaskPayload;
    if (!polled.ok) throw classify(polled.status, errorText(payload));

    const polled2 = readTask(payload);
    const status = polled2.status;
    const generated = polled2.generated[0];
    if (generated && (isFinished(status) || !status)) return fetchImage(generated, request.label);
    if (isFailed(status)) {
      throw new MagnificError(
        "upstream_error",
        payload.data?.error || errorText(payload) || `Magnific 任務失敗（${status}）`,
      );
    }
  }

  throw new MagnificError("timeout", "Magnific 任務超時，請稍後重試或改用其他模型");
}

async function fetchImage(url: string, label: string): Promise<MagnificImageResult> {
  const response = await fetch(url);
  if (!response.ok) throw new MagnificError("upstream_error", `取回 Magnific 結果失敗（${response.status}）`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const mimeType = response.headers.get("content-type")?.split(";")[0] || "image/png";
  const size = readImageSize(bytes);
  return {
    bytes,
    mimeType,
    width: size?.width || 0,
    height: size?.height || 0,
    provider: `Magnific ${label}`,
  };
}

/** scale_factor 只收 2x / 4x / 8x / 16x。 */
export function magnificScale(value: number): string {
  if (value >= 16) return "16x";
  if (value >= 8) return "8x";
  if (value >= 4) return "4x";
  return "2x";
}

/** 介面用的優化類型 → Magnific 的 optimized_for。 */
export function magnificOptimize(value: string): string {
  const map: Record<string, string> = {
    standard: "standard",
    portraits: "soft_portraits",
    food: "hard_portraits",
    art: "art_n_illustration",
    film: "films_n_photography",
  };
  return map[value] || "standard";
}

/** 介面用的光影風格 → Magnific 的 style。 */
export function magnificLightStyle(value: string): string {
  const map: Record<string, string> = {
    standard: "standard",
    darker: "darker_but_realistic",
    clean: "clean",
    brighter: "brighter",
  };
  return map[value] || "standard";
}
