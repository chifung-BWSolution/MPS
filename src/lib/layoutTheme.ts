/**
 * 版面主題：經典 / 現代。
 *
 * - 經典（classic）：原本的導航與設置入口 — 各模組側欄保留自己的
 *   「設置／設定」項，設置頁住在原模組路由。
 * - 現代（modern）：各模組設置集中到左下角「設置」入口，並套用
 *   designs/modern-redesign 的頁頭與卡片版面（`.theme-modern` 作用域）。
 *
 * 選擇存 localStorage；沒有記錄時預設經典，並顯示一次介紹浮窗。
 * 右上角仍可切到現代。儲存鍵用 v2，避免舊的自動「現代」記錄把人留在現代版面。
 * `resolveRoute` 會讀這裡的 active theme 決定轉址方向（React 與非 React
 * 呼叫端共用）。
 */
export type LayoutTheme = 'classic' | 'modern';

/**
 * 主題切換入口是否開放。
 *
 * 已開放：右上角會顯示「現代／經典」切換按鈕，第一次進入也會顯示一次說明。
 * 若要暫時收起，把這個常數改回 `false` 即可，程式碼與已選主題都會保留。
 */
export const LAYOUT_THEME_SWITCH_ENABLED = true;

export const LAYOUT_THEME_STORAGE_KEY = 'mps.layout-theme-v2';
export const DEFAULT_LAYOUT_THEME: LayoutTheme = 'classic';

/** 套在 <html> 上的 class；現代版面的所有樣式都掛在它下面。 */
export const MODERN_THEME_CLASS = 'theme-modern';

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

/** 目前生效的主題；切換入口關閉時使用預設主題。 */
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
  applyLayoutThemeToDocument(activeTheme);
}

/**
 * 把主題寫到 <html>：modern 時加 `theme-modern`，讓 index.css 只在那個
 * 作用域內套用現代 token；classic 時移除，原有樣式逐像素不變。
 */
export function applyLayoutThemeToDocument(theme: LayoutTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle(MODERN_THEME_CLASS, theme === 'modern');
  root.dataset.layoutTheme = theme;
}
