import { applyLocationHash, buildSameOriginHref } from './appNavigation';

/**
 * 「我的項目」→ 項目詳情（#dashboard/project-detail）的網址約定。
 *
 * hash 的 `id` query 讓連結可以另開分頁或直接貼上；sessionStorage 只在舊連結
 * （沒有 `id`）時作後備，沿用原「專案策劃」的 key，避免舊工作階段失效。
 */
export const SELECTED_PROJECT_KEY = 'mps_selected_project_id';

/** Hash query for the project hub id. */
export const PROJECT_QUERY_KEY = 'id';

export const DASHBOARD_MODULE = 'dashboard';
export const PROJECT_DETAIL_SUB = 'project-detail';

function hashPathAndQuery(hash: string): { path: string; params: URLSearchParams } {
  const raw = hash.replace(/^#/, '').replace(/^\/+/, '');
  const qIndex = raw.indexOf('?');
  if (qIndex === -1) return { path: raw, params: new URLSearchParams() };
  return {
    path: raw.slice(0, qIndex),
    params: new URLSearchParams(raw.slice(qIndex + 1)),
  };
}

function isProjectDetailPath(path: string): boolean {
  const [mod, sub] = path.split('/');
  return mod === DASHBOARD_MODULE && sub === PROJECT_DETAIL_SUB;
}

function projectIdFromHash(hash: string): string | null {
  const { path, params } = hashPathAndQuery(hash);
  const id = params.get(PROJECT_QUERY_KEY)?.trim() || '';
  if (id) return id;
  const parts = path.split('/');
  if (isProjectDetailPath(path) && parts[2]?.trim()) return parts[2].trim();
  return null;
}

/** Hash path for 工作首頁 → 項目詳情, keyed by `projects.id`. */
export function buildDashboardProjectHash(projectId?: string | null): string {
  const id = (projectId ?? '').trim();
  const base = `${DASHBOARD_MODULE}/${PROJECT_DETAIL_SUB}`;
  return id ? `${base}?${PROJECT_QUERY_KEY}=${encodeURIComponent(id)}` : base;
}

/** Same-origin href that opens the project detail in a new tab. */
export function buildDashboardProjectHref(projectId?: string | null): string {
  return buildSameOriginHref(buildDashboardProjectHash(projectId));
}

export function writeSelectedDashboardProjectId(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(SELECTED_PROJECT_KEY);
    else sessionStorage.setItem(SELECTED_PROJECT_KEY, id);
  } catch {
    /* ignore */
  }
}

/** Read the project id from the hash, falling back to this tab's last selection. */
export function readSelectedDashboardProjectId(
  hash = globalThis.window?.location?.hash ?? '',
): string | null {
  const fromHash = projectIdFromHash(hash);
  if (fromHash) return fromHash;
  if (!isProjectDetailPath(hashPathAndQuery(hash).path)) return null;
  try {
    return sessionStorage.getItem(SELECTED_PROJECT_KEY);
  } catch {
    return null;
  }
}

/** Persist the project id and open its detail page.
 * @returns true when Ctrl/Cmd+click opened a new tab instead of this one
 */
export function openDashboardProjectDetail(projectId: string): boolean {
  const id = projectId.trim();
  if (!id) return false;
  writeSelectedDashboardProjectId(id);
  return applyLocationHash(buildDashboardProjectHash(id));
}
