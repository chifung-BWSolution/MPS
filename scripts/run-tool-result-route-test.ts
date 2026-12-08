/**
 * 工具結果頁 · 路由與結果暫存 · 純函式自測
 * 執行：node scripts/run-tool-result-route-test.ts
 */

import assert from 'node:assert/strict';

import {
  buildToolResultHash,
  createToolResultRunId,
  isToolResultRunId,
  parseToolResultRoute,
  type ToolResultRouteConfig,
} from '../src/lib/toolResultRoute.ts';
import {
  FILM_PROMPT_BASE_HASH,
  buildFilmPromptHash,
  createFilmPromptRunId,
  filmPromptKindForSubModule,
  filmPromptRouteConfig,
  isFilmPromptResultView,
  parseFilmPromptRoute,
} from '../src/lib/filmPromptRoute.ts';
import {
  CROSSPOST_BASE_HASH,
  CROSSPOST_RESULT_CACHE_SCOPE,
  buildCrosspostHash,
  createCrosspostRunId,
  isCrosspostResultView,
  isCrosspostRunId,
  parseCrosspostRoute,
} from '../src/lib/crosspostRoute.ts';
import {
  FILM_PROMPT_RESULT_CACHE_LIMIT,
  filmPromptResultKey,
  readFilmPromptResult,
  removeFilmPromptResult,
  writeFilmPromptResult,
} from '../src/lib/filmPromptResultCache.ts';
import {
  TOOL_RESULT_CACHE_LIMIT,
  readToolResult,
  removeToolResult,
  toolResultCacheKey,
  writeToolResult,
} from '../src/lib/toolResultCache.ts';

// 1. 通用路由：輸入表單與結果頁互轉 -------------------------------------------
const demoConfig: ToolResultRouteConfig = { path: 'tools-center/demo', baseHash: '#tools-center/demo' };
const runId = createToolResultRunId();
assert.ok(isToolResultRunId(runId), 'generated run id must match the storage-safe pattern');
assert.equal(new Set([runId, createToolResultRunId()]).size, 2);
assert.equal(buildToolResultHash(demoConfig), '#tools-center/demo');
assert.equal(buildToolResultHash(demoConfig, runId), `#tools-center/demo?result=${encodeURIComponent(runId)}`);
assert.deepEqual(parseToolResultRoute('#tools-center/demo', demoConfig), { view: 'compose', runId: null });
assert.deepEqual(parseToolResultRoute('#tools-center/demo?result=', demoConfig), { view: 'compose', runId: null });
assert.deepEqual(parseToolResultRoute('#tools-center/demo?result=bad!id', demoConfig), { view: 'result', runId: null });
assert.deepEqual(parseToolResultRoute('#tools-center/other?result=abcdefgh', demoConfig), { view: 'compose', runId: null });
assert.deepEqual(parseToolResultRoute('', demoConfig), { view: 'compose', runId: null });
assert.deepEqual(
  parseToolResultRoute(`#tools-center/demo?result=${runId}`, demoConfig),
  { view: 'result', runId },
);

// 2. 分鏡／聲演包裝仍保持原有網址 ---------------------------------------------
assert.equal(FILM_PROMPT_BASE_HASH.storyboard, '#tools-center/script-storyboard');
assert.equal(FILM_PROMPT_BASE_HASH.video, '#tools-center/ai-video-prompt');
assert.equal(FILM_PROMPT_BASE_HASH.vo, '#tools-center/cantonese-vo-prompt');
assert.deepEqual(parseFilmPromptRoute('#tools-center/ai-video-prompt', 'video'), { view: 'compose', runId: null });
assert.deepEqual(parseFilmPromptRoute('tools-center/cantonese-vo-prompt', 'vo'), { view: 'compose', runId: null });

const filmRunId = createFilmPromptRunId();
assert.ok(isToolResultRunId(filmRunId));
assert.equal(buildFilmPromptHash('video', filmRunId), `#tools-center/ai-video-prompt?result=${encodeURIComponent(filmRunId)}`);
assert.deepEqual(parseFilmPromptRoute(buildFilmPromptHash('video', filmRunId), 'video'), { view: 'result', runId: filmRunId });
assert.deepEqual(
  parseFilmPromptRoute(`#tools-center/cantonese-vo-prompt?result=${filmRunId}`, 'vo'),
  { view: 'result', runId: filmRunId },
);

assert.equal(filmPromptRouteConfig('video').path, 'tools-center/ai-video-prompt');
assert.equal(filmPromptKindForSubModule('script-storyboard'), 'storyboard');
assert.equal(filmPromptKindForSubModule('ai-video-prompt'), 'video');
assert.equal(filmPromptKindForSubModule('cantonese-vo-prompt'), 'vo');
assert.equal(filmPromptKindForSubModule('crosspost'), null);
assert.equal(buildFilmPromptHash('storyboard', filmRunId), `#tools-center/script-storyboard?result=${encodeURIComponent(filmRunId)}`);
assert.deepEqual(parseFilmPromptRoute(buildFilmPromptHash('storyboard', filmRunId), 'storyboard'), { view: 'result', runId: filmRunId });
assert.deepEqual(parseFilmPromptRoute('#tools-center/script-storyboard', 'storyboard'), { view: 'compose', runId: null });
assert.equal(isFilmPromptResultView('script-storyboard', buildFilmPromptHash('storyboard', filmRunId)), true);
assert.equal(isFilmPromptResultView('ai-video-prompt', buildFilmPromptHash('video', filmRunId)), true);
assert.equal(isFilmPromptResultView('cantonese-vo-prompt', buildFilmPromptHash('video', filmRunId)), false);
assert.equal(isFilmPromptResultView('ai-video-prompt', '#tools-center/ai-video-prompt'), false);

// 3. 跨平台一稿多發的路由 ------------------------------------------------------
assert.equal(CROSSPOST_BASE_HASH, '#tools-center/crosspost');
assert.deepEqual(parseCrosspostRoute('#tools-center/crosspost'), { view: 'compose', runId: null });
assert.deepEqual(parseCrosspostRoute(buildCrosspostHash(filmRunId)), { view: 'result', runId: filmRunId });
assert.deepEqual(parseCrosspostRoute('#tools-center/crosspost?result=saved-1234abcd'), { view: 'result', runId: 'saved-1234abcd' });
assert.equal(isCrosspostResultView(buildCrosspostHash(filmRunId)), true);
assert.equal(isCrosspostResultView('#tools-center/crosspost'), false);
assert.equal(isCrosspostResultView('#tools-center/ai-video-prompt?result=abcdefgh'), false);
assert.ok(isCrosspostRunId(createCrosspostRunId()));
assert.ok(isCrosspostRunId('saved-1234abcd'));

// 4. 結果暫存：只找回同一 scope + runId，並按 scope 各自保留最近數份 ------------
function createMemoryStorage(overrides: Partial<Storage> = {}): Storage {
  const map = new Map<string, string>();
  const storage = {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    ...overrides,
  };
  return storage as Storage;
}

const storage = createMemoryStorage();
const payload = { kind: 'shots', summaryZh: '測試摘要', shots: [{ shotNumber: 1 }] };
assert.equal(writeFilmPromptResult('video', filmRunId, payload, storage), true);
assert.deepEqual(readFilmPromptResult('video', filmRunId, storage), payload);
assert.equal(readFilmPromptResult('vo', filmRunId, storage), null, 'different kind must not leak the result');
assert.equal(readFilmPromptResult('video', 'another-run-id', storage), null);

const key = filmPromptResultKey('video', filmRunId);
assert.ok(key.startsWith('mps:tool-result:film-prompt:video:'));
storage.setItem(key, JSON.stringify({ version: 1, scope: 'film-prompt:video', runId: 'mismatch', savedAt: new Date().toISOString(), result: {} }));
assert.equal(readFilmPromptResult('video', filmRunId, storage), null, 'mismatched envelope is discarded');
assert.equal(storage.getItem(key), null);

storage.setItem(key, 'not json');
assert.equal(readFilmPromptResult('video', filmRunId, storage), null, 'corrupted entry is discarded');
assert.equal(storage.getItem(key), null);

// scope 隔離：跨平台暫存不會被分鏡的修剪規則清掉
assert.equal(CROSSPOST_RESULT_CACHE_SCOPE, 'crosspost');
assert.equal(writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, filmRunId, { brief: 'x' }, storage), true);
assert.deepEqual(readToolResult(CROSSPOST_RESULT_CACHE_SCOPE, filmRunId, storage), { brief: 'x' });
assert.equal(readFilmPromptResult('video', filmRunId, storage), null);

for (let index = 0; index < TOOL_RESULT_CACHE_LIMIT + 3; index += 1) {
  writeFilmPromptResult('vo', `run-${index.toString().padStart(4, '0')}`, { index }, storage);
  writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, `run-${index.toString().padStart(4, '0')}`, { index }, storage);
}

function scopeKeys(target: Storage, scope: string): string[] {
  const prefix = `mps:tool-result:${scope}:`;
  const keys: string[] = [];
  for (let index = 0; index < target.length; index += 1) {
    const entry = target.key(index);
    if (entry && entry.startsWith(prefix)) keys.push(entry);
  }
  return keys;
}

assert.equal(scopeKeys(storage, 'film-prompt:vo').length, FILM_PROMPT_RESULT_CACHE_LIMIT);
assert.equal(scopeKeys(storage, CROSSPOST_RESULT_CACHE_SCOPE).length, TOOL_RESULT_CACHE_LIMIT);
assert.equal(FILM_PROMPT_RESULT_CACHE_LIMIT, TOOL_RESULT_CACHE_LIMIT);
assert.equal(readFilmPromptResult('vo', 'run-0000', storage), null);
assert.deepEqual(readFilmPromptResult('vo', 'run-0008', storage), { index: 8 });
assert.deepEqual(readToolResult(CROSSPOST_RESULT_CACHE_SCOPE, 'run-0008', storage), { index: 8 });

removeFilmPromptResult('vo', 'run-0003', storage);
assert.equal(readFilmPromptResult('vo', 'run-0003', storage), null);
removeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, 'run-0003', storage);
assert.equal(readToolResult(CROSSPOST_RESULT_CACHE_SCOPE, 'run-0003', storage), null);

const fullStorage = createMemoryStorage({
  setItem: () => {
    throw new Error('quota exceeded');
  },
});
assert.equal(writeFilmPromptResult('video', filmRunId, payload, fullStorage), false, 'quota errors stay silent');
assert.equal(readFilmPromptResult('video', filmRunId, fullStorage), null);
assert.equal(writeToolResult(CROSSPOST_RESULT_CACHE_SCOPE, filmRunId, payload, fullStorage), false);

// 5. 沒有 Storage 時（SSR／私密模式）同樣安全 ---------------------------------
assert.equal(readFilmPromptResult('video', filmRunId, undefined), null);
assert.equal(readToolResult(CROSSPOST_RESULT_CACHE_SCOPE, filmRunId, undefined), null);
assert.equal(toolResultCacheKey('demo', 'abcdefgh').startsWith('mps:tool-result:demo:'), true);

console.log('tool result route tests passed');
