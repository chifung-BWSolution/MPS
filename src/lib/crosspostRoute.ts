/**
 * AI跨平台一稿多發 · 路由（純函式）
 *
 * 網址格式：
 *   #tools-center/crosspost                  → 輸入表單
 *   #tools-center/crosspost?result=<runId>   → 獨立結果頁
 *
 * `runId` 直接沿用每次生成的 token（歷史開啟則用 `saved-<id>`），
 * 解析與組裝沿用共用的 toolResultRoute。
 */

import {
  buildToolResultHash,
  createToolResultRunId,
  isToolResultRunId,
  parseToolResultRoute,
  type ToolResultRoute,
  type ToolResultRouteConfig,
} from './toolResultRoute.ts';

export const CROSSPOST_PATH = 'tools-center/crosspost';
export const CROSSPOST_BASE_HASH = '#tools-center/crosspost';
export const CROSSPOST_ROUTE_CONFIG: ToolResultRouteConfig = {
  path: CROSSPOST_PATH,
  baseHash: CROSSPOST_BASE_HASH,
};

/** 結果暫存在 sessionStorage 的 scope。 */
export const CROSSPOST_RESULT_CACHE_SCOPE = 'crosspost';

export type CrosspostRoute = ToolResultRoute;

export function parseCrosspostRoute(hash: string): CrosspostRoute {
  return parseToolResultRoute(hash, CROSSPOST_ROUTE_CONFIG);
}

export function buildCrosspostHash(runId?: string | null): string {
  return buildToolResultHash(CROSSPOST_ROUTE_CONFIG, runId);
}

export function isCrosspostResultView(hash: string): boolean {
  return parseCrosspostRoute(hash).view === 'result';
}

export function isCrosspostRunId(value: unknown): value is string {
  return isToolResultRunId(value);
}

export function createCrosspostRunId(): string {
  return createToolResultRunId();
}
