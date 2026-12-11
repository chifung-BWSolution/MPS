/**
 * 工具中心「最近使用」。
 *
 * 只存在這台瀏覽器（localStorage），不進資料庫，也不跨帳號共享：
 * 它只是側欄的快捷入口，不是使用紀錄。最多保留 3 項。
 */

const STORAGE_KEY = 'mps.tools-center.recent-tools';
export const TOOLS_CENTER_RECENT_LIMIT = 3;
/** 側欄靠這個事件即時更新，不必等下一次路由重繪。 */
export const TOOLS_CENTER_RECENT_EVENT = 'mps:tools-center-recent';

function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readRecentToolIds(): string[] {
  const storage = safeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string').slice(0, TOOLS_CENTER_RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** 記錄一次開啟；回傳更新後的清單（最新在最前）。 */
export function recordRecentTool(toolId: string): string[] {
  const next = [toolId, ...readRecentToolIds().filter((id) => id !== toolId)].slice(
    0,
    TOOLS_CENTER_RECENT_LIMIT,
  );
  const storage = safeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* 額度用盡或私密模式：忽略，不影響工具本身。 */
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(TOOLS_CENTER_RECENT_EVENT));
  }
  return next;
}
