/**
 * 工具結果頁 · 結果暫存（sessionStorage）
 *
 * 結果頁是獨立網址，重新整理後仍要顯示同一份結果；但結果不應跨分頁或
 * 跨瀏覽器流傳，所以只寫入 sessionStorage，每個工具只保留最近數份。
 * 所有存取都不會拋錯；配額不足或資料損壞時當作沒有結果。
 */

const KEY_PREFIX = 'mps:tool-result:';

/** 每個工具在同一分頁最多保留幾份結果，避免 sessionStorage 被大稿塞滿。 */
export const TOOL_RESULT_CACHE_LIMIT = 6;

interface CacheEnvelope {
  version: number;
  scope: string;
  runId: string;
  savedAt: string;
  result: unknown;
}

const ENVELOPE_VERSION = 1;

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function scopePrefix(scope: string): string {
  return `${KEY_PREFIX}${scope}:`;
}

export function toolResultCacheKey(scope: string, runId: string): string {
  return `${scopePrefix(scope)}${runId}`;
}

function readEnvelope(storage: Storage, key: string): CacheEnvelope | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope> | null;
    if (!parsed || parsed.version !== ENVELOPE_VERSION) return null;
    return parsed as CacheEnvelope;
  } catch {
    return null;
  }
}

/** 讀回某次生成的結果；找不到或格式不對回 null。 */
export function readToolResult(
  scope: string,
  runId: string,
  storage?: Storage,
): unknown | null {
  const target = resolveStorage(storage);
  if (!target || !runId) return null;
  const key = toolResultCacheKey(scope, runId);
  const envelope = readEnvelope(target, key);
  if (!envelope) {
    try {
      target.removeItem(key);
    } catch {
      /* ignore */
    }
    return null;
  }
  if (envelope.scope !== scope || envelope.runId !== runId) {
    try {
      target.removeItem(key);
    } catch {
      /* ignore */
    }
    return null;
  }
  return envelope.result ?? null;
}

/** 寫入一次結果並清掉同工具最舊的幾份；成功回 true。 */
export function writeToolResult(
  scope: string,
  runId: string,
  result: unknown,
  storage?: Storage,
): boolean {
  const target = resolveStorage(storage);
  if (!target || !runId) return false;
  const key = toolResultCacheKey(scope, runId);
  const envelope: CacheEnvelope = {
    version: ENVELOPE_VERSION,
    scope,
    runId,
    savedAt: new Date().toISOString(),
    result,
  };
  try {
    target.setItem(key, JSON.stringify(envelope));
  } catch {
    return false;
  }
  pruneToolResults(target, scope);
  return true;
}

export function removeToolResult(scope: string, runId: string, storage?: Storage): void {
  const target = resolveStorage(storage);
  if (!target || !runId) return;
  try {
    target.removeItem(toolResultCacheKey(scope, runId));
  } catch {
    /* ignore */
  }
}

/** 只保留同一工具最近 TOOL_RESULT_CACHE_LIMIT 份；壞掉的項目也一併清掉。 */
function pruneToolResults(storage: Storage, scope: string): void {
  const prefix = scopePrefix(scope);
  const entries: { key: string; savedAt: number; order: number }[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (!key || !key.startsWith(prefix)) continue;
      const envelope = readEnvelope(storage, key);
      if (!envelope || envelope.scope !== scope) {
        storage.removeItem(key);
        index -= 1;
        continue;
      }
      const savedAt = Date.parse(envelope.savedAt);
      entries.push({ key, savedAt: Number.isFinite(savedAt) ? savedAt : 0, order: index });
    }
    // 同一毫秒寫入時，後面插入的算較新。
    entries.sort((left, right) => (right.savedAt - left.savedAt) || (right.order - left.order));
    for (const entry of entries.slice(TOOL_RESULT_CACHE_LIMIT)) {
      storage.removeItem(entry.key);
    }
  } catch {
    /* 配額或 Storage 被停用時不影響生成結果 */
  }
}
