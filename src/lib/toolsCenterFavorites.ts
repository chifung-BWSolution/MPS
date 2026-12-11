/**
 * 工具中心的「我的收藏」：本機儲存（localStorage），跟「最近使用」同一套做法。
 *
 * 不進資料庫的理由：收藏是個人偏好，跨裝置同步沒有明確需求，
 * 先做成前端狀態，之後要上雲再換掉這一個檔案即可。
 */

const STORAGE_KEY = 'mps.tools-center.favorites.v1';
export const TOOLS_CENTER_FAVORITES_EVENT = 'mps:tools-center-favorites';

function safeParse(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

export function readFavoriteToolIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    return safeParse(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function writeFavoriteToolIds(ids: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    /* 私密模式或配額不足時靜默失敗：收藏只是偏好，不該擋住使用 */
  }
  window.dispatchEvent(new Event(TOOLS_CENTER_FAVORITES_EVENT));
}

export function toggleFavoriteTool(toolId: string): string[] {
  const current = readFavoriteToolIds();
  const next = current.includes(toolId)
    ? current.filter((id) => id !== toolId)
    : [...current, toolId];
  writeFavoriteToolIds(next);
  return next;
}

export function isFavoriteTool(toolId: string): boolean {
  return readFavoriteToolIds().includes(toolId);
}
