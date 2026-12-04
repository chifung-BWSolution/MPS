/**
 * 工具結果頁 · 路由（純函式）
 *
 * 共用網址格式：
 *   #tools-center/<工具>                     → 輸入表單
 *   #tools-center/<工具>?result=<runId>      → 獨立結果頁
 *
 * 各工具只提供自己的 path 與 baseHash；解析與組裝都在這裡，
 * 不碰 window，方便元件與測試直接呼叫。
 */

export type ToolResultView = 'compose' | 'result';

export interface ToolResultRoute {
  view: ToolResultView;
  runId: string | null;
}

export interface ToolResultRouteConfig {
  /** hash 內的路徑，例如 `tools-center/crosspost` */
  path: string;
  /** 含 `#` 的完整入口，例如 `#tools-center/crosspost` */
  baseHash: string;
}

const RUN_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export function isToolResultRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID_PATTERN.test(value);
}

/** 解析 hash（可帶或不帶 `#`）；任何異常都安全回落成輸入表單。 */
export function parseToolResultRoute(hash: string, config: ToolResultRouteConfig): ToolResultRoute {
  const raw = String(hash ?? '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  const path = (queryIndex >= 0 ? raw.slice(0, queryIndex) : raw).replace(/^\/+/, '').replace(/\/+$/, '');
  if (path !== config.path || queryIndex < 0) {
    return { view: 'compose', runId: null };
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw.slice(queryIndex + 1));
  } catch {
    return { view: 'compose', runId: null };
  }

  const value = (params.get('result') ?? '').trim();
  if (!value) return { view: 'compose', runId: null };
  // 有 result 參數就當結果頁；runId 不合格時保留「找不到結果」的狀態。
  return { view: 'result', runId: isToolResultRunId(value) ? value : null };
}

/** 組出完整 hash（含 `#`）；沒有 runId 時回到輸入表單。 */
export function buildToolResultHash(config: ToolResultRouteConfig, runId?: string | null): string {
  const trimmed = (runId ?? '').trim();
  if (!trimmed) return config.baseHash;
  return `${config.baseHash}?result=${encodeURIComponent(trimmed)}`;
}

/** 產生一次性結果 id（同一份結果存在 sessionStorage 的 key）。 */
export function createToolResultRunId(): string {
  try {
    const uuid = globalThis.crypto?.randomUUID?.();
    if (uuid && isToolResultRunId(uuid)) return uuid;
  } catch {
    /* 舊瀏覽器沒有 randomUUID */
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `r${Date.now().toString(36)}${random}`;
}
