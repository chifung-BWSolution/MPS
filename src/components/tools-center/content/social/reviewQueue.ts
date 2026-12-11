/**
 * 連續審核佇列（計畫書 §四）
 *
 * 待審文章堆積時（例如 64 篇），營運人員不想「開一篇 → 返回 → 再找下一篇」。
 * 這裡用 sessionStorage 存一份有序的 article id 佇列：
 *   - `[▶ 連續審核]` 只挑「超時最久」的當第一篇（列表本來就按建立時間遞增）；
 *   - 審核頁按 `通過並下一篇` / `退回並下一篇` → 自動載入下一篇，不需要回列表；
 *   - 佇列走完給明確結束提示，並可一鍵退出連續模式。
 *
 * 只有 id 進佇列，資料一律由審核頁自己重新抓，避免畫面拿著過期快照。
 */

const QUEUE_STORAGE_KEY = 'mps.review.queue';

export interface ReviewQueueState {
  ids: string[];
  /** 目前這篇在佇列中的位置；-1 表示不在佇列裡 */
  index: number;
}

function readRaw(): ReviewQueueState | null {
  try {
    const raw = window.sessionStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReviewQueueState>;
    if (!Array.isArray(parsed.ids) || parsed.ids.length === 0) return null;
    const ids = parsed.ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (ids.length === 0) return null;
    const index = Number.isFinite(parsed.index) ? Number(parsed.index) : 0;
    return { ids, index: Math.min(Math.max(0, index), ids.length - 1) };
  } catch {
    return null;
  }
}

function write(state: ReviewQueueState | null): void {
  try {
    if (!state) window.sessionStorage.removeItem(QUEUE_STORAGE_KEY);
    else window.sessionStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 私隱模式或儲存被封鎖時，連續審核退化成「單篇審核」，不影響功能。
  }
}

/** 已按「最舊優先」排序的主文 id 清單 → 開啟佇列並回傳第一篇 */
export function startReviewQueue(ids: string[]): string | null {
  const clean = ids.filter((id) => typeof id === 'string' && id.length > 0);
  if (clean.length === 0) return null;
  write({ ids: clean, index: 0 });
  return clean[0];
}

export function readReviewQueue(): ReviewQueueState | null {
  return readRaw();
}

/** 這篇是否屬於目前的連續審核佇列（審核頁用它決定要不要顯示「下一篇」） */
export function reviewQueuePosition(articleId: string | null | undefined): {
  active: boolean;
  index: number;
  total: number;
  remaining: number;
} {
  const state = readRaw();
  const id = (articleId ?? '').trim();
  if (!state || !id) return { active: false, index: 0, total: 0, remaining: 0 };
  const index = state.ids.indexOf(id);
  if (index < 0) return { active: false, index: 0, total: 0, remaining: 0 };
  return {
    active: true,
    index: index + 1,
    total: state.ids.length,
    remaining: Math.max(0, state.ids.length - index - 1),
  };
}

/** 把目前位置往前推，回傳下一篇 id；沒有下一篇回 null 並清掉佇列。 */
export function advanceReviewQueue(currentArticleId: string): string | null {
  const state = readRaw();
  if (!state) return null;
  const index = state.ids.indexOf(currentArticleId);
  if (index < 0) return null;
  const next = state.ids[index + 1] ?? null;
  if (next) {
    write({ ids: state.ids, index: index + 1 });
    return next;
  }
  write(null);
  return null;
}

/** 使用者主動退出連續審核 */
export function clearReviewQueue(): void {
  write(null);
}
