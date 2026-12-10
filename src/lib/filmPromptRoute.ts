/**
 * 工具結果頁 · 路由（純函式）
 *
 * 網址格式（以宿主模塊為前綴；工具中心是預設宿主）：
 *   #tools-center/ai-video-prompt                     → 輸入表單
 *   #tools-center/ai-video-prompt?result=<runId>      → 獨立結果頁
 *   #tools-center/cantonese-vo-prompt                 → 輸入表單
 *   #tools-center/cantonese-vo-prompt?result=<runId>  → 獨立結果頁
 *   #tools-center/script-storyboard                   → 輸入表單
 *   #tools-center/script-storyboard?result=<runId>    → 獨立結果頁
 *
 * 同一批工具也可以掛在影片製作（`#video/...`）原地打開；
 * 路由前綴由呼叫端傳入，預設仍是工具中心。
 *
 * 結果只存在目前分頁的 sessionStorage；`runId` 用來找回同一份結果。
 * 解析與組裝沿用共用的 toolResultRoute。
 */

import {
  buildToolResultHash,
  createToolResultRunId,
  isToolResultRunId,
  parseToolResultRoute,
  type ToolResultRoute,
  type ToolResultRouteConfig,
  type ToolResultView,
} from './toolResultRoute.ts';

export type FilmPromptKind = 'storyboard' | 'video' | 'vo';
export type FilmPromptView = ToolResultView;
export type FilmPromptRoute = ToolResultRoute;

/** 工具中心裡的正式位置；保留給舊書籤與外部連結。 */
export const FILM_PROMPT_BASE_HASH: Record<FilmPromptKind, string> = {
  storyboard: '#tools-center/script-storyboard',
  video: '#tools-center/ai-video-prompt',
  vo: '#tools-center/cantonese-vo-prompt',
};

/** 工具本身在宿主模塊內的 subModule id。 */
export const FILM_PROMPT_SUB_MODULE: Record<FilmPromptKind, string> = {
  storyboard: 'script-storyboard',
  video: 'ai-video-prompt',
  vo: 'cantonese-vo-prompt',
};

const SUB_MODULE_KIND: Record<string, FilmPromptKind> = {
  'script-storyboard': 'storyboard',
  'ai-video-prompt': 'video',
  'cantonese-vo-prompt': 'vo',
};

/** 組出某個宿主模塊下的工具路由設定；預設宿主是工具中心。 */
export function filmPromptRouteConfig(
  kind: FilmPromptKind,
  hostModule: string = 'tools-center',
): ToolResultRouteConfig {
  const subModule = FILM_PROMPT_SUB_MODULE[kind];
  const path = `${hostModule}/${subModule}`;
  return { path, baseHash: `#${path}` };
}

export function isFilmPromptKind(value: unknown): value is FilmPromptKind {
  return value === 'storyboard' || value === 'video' || value === 'vo';
}

/** 由工具的 subModule 找回對應工具；其他工具回 null。 */
export function filmPromptKindForSubModule(subModule?: string | null): FilmPromptKind | null {
  if (!subModule) return null;
  return SUB_MODULE_KIND[subModule] ?? null;
}

export function isFilmPromptRunId(value: unknown): value is string {
  return isToolResultRunId(value);
}

export function parseFilmPromptRoute(
  hash: string,
  kind: FilmPromptKind,
  hostModule: string = 'tools-center',
): FilmPromptRoute {
  return parseToolResultRoute(hash, filmPromptRouteConfig(kind, hostModule));
}

export function buildFilmPromptHash(
  kind: FilmPromptKind,
  runId?: string | null,
  hostModule: string = 'tools-center',
): string {
  return buildToolResultHash(filmPromptRouteConfig(kind, hostModule), runId);
}

/** subModule 是否正停在這個工具的結果頁；供外層標題列切換版面。 */
export function isFilmPromptResultView(
  subModule: string | undefined,
  hash: string,
  hostModule: string = 'tools-center',
): boolean {
  const kind = filmPromptKindForSubModule(subModule);
  if (!kind) return false;
  return parseFilmPromptRoute(hash, kind, hostModule).view === 'result';
}

/** 產生一次性結果 id（同一份結果存在 sessionStorage 的 key）。 */
export function createFilmPromptRunId(): string {
  return createToolResultRunId();
}
