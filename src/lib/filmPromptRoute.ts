/**
 * 工具結果頁 · 路由（純函式）
 *
 * 網址格式：
 *   #tools-center/ai-video-prompt                     → 輸入表單
 *   #tools-center/ai-video-prompt?result=<runId>      → 獨立結果頁
 *   #tools-center/cantonese-vo-prompt                 → 輸入表單
 *   #tools-center/cantonese-vo-prompt?result=<runId>  → 獨立結果頁
 *   #tools-center/script-storyboard                   → 輸入表單
 *   #tools-center/script-storyboard?result=<runId>    → 獨立結果頁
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

export const FILM_PROMPT_BASE_HASH: Record<FilmPromptKind, string> = {
  storyboard: '#tools-center/script-storyboard',
  video: '#tools-center/ai-video-prompt',
  vo: '#tools-center/cantonese-vo-prompt',
};

const CONFIG: Record<FilmPromptKind, ToolResultRouteConfig> = {
  storyboard: { path: 'tools-center/script-storyboard', baseHash: FILM_PROMPT_BASE_HASH.storyboard },
  video: { path: 'tools-center/ai-video-prompt', baseHash: FILM_PROMPT_BASE_HASH.video },
  vo: { path: 'tools-center/cantonese-vo-prompt', baseHash: FILM_PROMPT_BASE_HASH.vo },
};

const SUB_MODULE_KIND: Record<string, FilmPromptKind> = {
  'script-storyboard': 'storyboard',
  'ai-video-prompt': 'video',
  'cantonese-vo-prompt': 'vo',
};

export function filmPromptRouteConfig(kind: FilmPromptKind): ToolResultRouteConfig {
  return CONFIG[kind];
}

export function isFilmPromptKind(value: unknown): value is FilmPromptKind {
  return value === 'storyboard' || value === 'video' || value === 'vo';
}

/** 由工具中心的 subModule 找回對應工具；其他工具回 null。 */
export function filmPromptKindForSubModule(subModule?: string | null): FilmPromptKind | null {
  if (!subModule) return null;
  return SUB_MODULE_KIND[subModule] ?? null;
}

export function isFilmPromptRunId(value: unknown): value is string {
  return isToolResultRunId(value);
}

export function parseFilmPromptRoute(hash: string, kind: FilmPromptKind): FilmPromptRoute {
  return parseToolResultRoute(hash, CONFIG[kind]);
}

export function buildFilmPromptHash(kind: FilmPromptKind, runId?: string | null): string {
  return buildToolResultHash(CONFIG[kind], runId);
}

/** subModule 是否正停在這兩個工具的結果頁；供外層標題列切換版面。 */
export function isFilmPromptResultView(subModule: string | undefined, hash: string): boolean {
  const kind = filmPromptKindForSubModule(subModule);
  if (!kind) return false;
  return parseFilmPromptRoute(hash, kind).view === 'result';
}

/** 產生一次性結果 id（同一份結果存在 sessionStorage 的 key）。 */
export function createFilmPromptRunId(): string {
  return createToolResultRunId();
}
