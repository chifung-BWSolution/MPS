/**
 * 分鏡／聲演提示詞 · 結果暫存（sessionStorage）
 *
 * 薄層包住共用的 toolResultCache，把每種工具分開存放，
 * 避免分鏡與聲演的結果互相覆蓋。
 */

import {
  TOOL_RESULT_CACHE_LIMIT,
  readToolResult,
  removeToolResult,
  toolResultCacheKey,
  writeToolResult,
} from './toolResultCache.ts';
import type { FilmPromptKind } from './filmPromptRoute';

/** 同一分頁每個工具最多保留幾份結果。 */
export const FILM_PROMPT_RESULT_CACHE_LIMIT = TOOL_RESULT_CACHE_LIMIT;

function scopeOf(kind: FilmPromptKind): string {
  return `film-prompt:${kind}`;
}

export function filmPromptResultScope(kind: FilmPromptKind): string {
  return scopeOf(kind);
}

export function filmPromptResultKey(kind: FilmPromptKind, runId: string): string {
  return toolResultCacheKey(scopeOf(kind), runId);
}

/** 讀回某次生成的結果；找不到或格式不對回 null。 */
export function readFilmPromptResult(
  kind: FilmPromptKind,
  runId: string,
  storage?: Storage,
): unknown | null {
  return readToolResult(scopeOf(kind), runId, storage);
}

/** 寫入一次結果並清掉同工具最舊的幾份；成功回 true。 */
export function writeFilmPromptResult(
  kind: FilmPromptKind,
  runId: string,
  result: unknown,
  storage?: Storage,
): boolean {
  return writeToolResult(scopeOf(kind), runId, result, storage);
}

export function removeFilmPromptResult(
  kind: FilmPromptKind,
  runId: string,
  storage?: Storage,
): void {
  removeToolResult(scopeOf(kind), runId, storage);
}
