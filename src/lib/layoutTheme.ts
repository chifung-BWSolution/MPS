/**
 * 版面主題：經典 / 現代。
 *
 * - 經典（classic，預設）：原本的導航與設置入口 — 各模組側欄保留自己的
 *   「設置／設定」項，設置頁住在原模組路由。
 * - 現代（modern）：本次改動 — 各模組設置集中到左下角「設置」入口，
 *   以仿工具中心的卡片牆呈現，路由搬到 `#settings/*`。
 *
 * 選擇存 localStorage；第一次進入沒有記錄時預設經典，並顯示一次介紹浮窗。
 * `resolveRoute` 會讀這裡的 active theme 決定轉址方向（React 與非 React
 * 呼叫端共用）。
 */
export type LayoutTheme = 'classic' | 'modern';

/**
 * 主題切換入口是否開放。
 *
 * 目前暫時關閉：一律使用「經典」版面，不顯示右上角的切換按鈕與首次進入
 * 的提示浮窗；「現代」版面的程式碼仍然保留，之後把這個常數改成 `true`
 * 就會恢復切換入口。
 */
export const LAYOUT_THEME_SWITCH_ENABLED = false;

export const LAYOUT_THEME_STORAGE_KEY = 'mps.layout-theme';
export const DEFAULT_LAYOUT_THEME: LayoutTheme = 'classic';

export const LAYOUT_THEME_LABELS: Record<LayoutTheme, string> = {
  classic: '經典',
  modern: '現代',
};

export function isLayoutTheme(value: unknown): value is LayoutTheme {
  return value === 'classic' || value === 'modern';
}

/** 讀取已儲存的主題；從未選擇過回傳 null（用來判斷是否顯示首次提示）。 */
export function readStoredLayoutTheme(): LayoutTheme | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(LAYOUT_THEME_STORAGE_KEY);
    return isLayoutTheme(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function writeStoredLayoutTheme(theme: LayoutTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAYOUT_THEME_STORAGE_KEY, theme);
  } catch {
    /* localStorage 不可用時只影響下次開站的記憶，不影響本次操作。 */
  }
}

let activeTheme: LayoutTheme | null = null;

/** 目前生效的主題；切換入口關閉時固定經典。 */
export function getActiveLayoutTheme(): LayoutTheme {
  if (!LAYOUT_THEME_SWITCH_ENABLED) return DEFAULT_LAYOUT_THEME;
  return activeTheme ?? readStoredLayoutTheme() ?? DEFAULT_LAYOUT_THEME;
}

/** 開站時的初始主題；切換入口關閉時忽略已儲存值。 */
export function resolveInitialLayoutTheme(): LayoutTheme {
  if (!LAYOUT_THEME_SWITCH_ENABLED) return DEFAULT_LAYOUT_THEME;
  return readStoredLayoutTheme() ?? DEFAULT_LAYOUT_THEME;
}

/** 由 AppProvider 在狀態初始化／切換時呼叫，讓 `resolveRoute` 即時跟上。 */
export function setActiveLayoutTheme(theme: LayoutTheme): void {
  activeTheme = LAYOUT_THEME_SWITCH_ENABLED ? theme : DEFAULT_LAYOUT_THEME;
}
