/** `#talent/kol-profile?id=<kol_profile.id>` — KOL 檔案頁。 */

export const KOL_PROFILE_MODULE = 'talent';
export const KOL_PROFILE_SUB = 'kol-profile';

const KOL_PROFILE_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** List views that have their own sidebar entry and can be the profile's「返回」target. */
const PROFILE_FROM = new Set(['food', 'beauty', 'new-beauty']);

function hashParts(hash: string): { path: string; params: URLSearchParams } {
  const raw = hash.replace(/^#/, '').replace(/^\/+/, '');
  const qIndex = raw.indexOf('?');
  if (qIndex < 0) return { path: raw, params: new URLSearchParams() };
  return {
    path: raw.slice(0, qIndex),
    params: new URLSearchParams(raw.slice(qIndex + 1)),
  };
}

function isProfilePath(path: string): boolean {
  return path === `${KOL_PROFILE_MODULE}/${KOL_PROFILE_SUB}`;
}

export function kolProfileQuery(id: string, from?: string | null): string {
  const params = new URLSearchParams();
  params.set('id', id.trim());
  if (from && PROFILE_FROM.has(from)) params.set('from', from);
  return params.toString();
}

export function readKolProfileId(hash = globalThis.window?.location?.hash ?? ''): string | null {
  const { path, params } = hashParts(hash);
  if (!isProfilePath(path)) return null;
  const id = params.get('id')?.trim() ?? '';
  return KOL_PROFILE_ID_RE.test(id) ? id : null;
}

export function readKolProfileFrom(hash = globalThis.window?.location?.hash ?? ''): string | null {
  const { path, params } = hashParts(hash);
  if (!isProfilePath(path)) return null;
  const from = params.get('from')?.trim() ?? '';
  return PROFILE_FROM.has(from) ? from : null;
}

export function kolProfileBackTarget(from: string | null): { module: 'talent'; subModule: string; label: string } {
  if (from === 'food') return { module: 'talent', subModule: 'kol-food', label: '返回美食KOL' };
  if (from === 'beauty') return { module: 'talent', subModule: 'kol-beauty', label: '返回美容KOL' };
  if (from === 'new-beauty') return { module: 'talent', subModule: 'kol-new-beauty', label: '返回新美容KOL' };
  return { module: 'talent', subModule: 'kol-list', label: '返回全部KOL' };
}

/**
 * Workspace「新加入KOL」used to open `#talent/kol-list?id=`.
 * Those links now land on the profile page. Returns the replacement hash without `#`.
 */
export function legacyKolListProfileRedirectHash(hash: string): string | null {
  const { path, params } = hashParts(hash);
  if (path !== 'talent/kol-list') return null;
  const id = params.get('id')?.trim() ?? '';
  if (!KOL_PROFILE_ID_RE.test(id)) return null;
  return `${KOL_PROFILE_MODULE}/${KOL_PROFILE_SUB}?id=${encodeURIComponent(id)}`;
}

/** Rewrite a legacy list-detail hash in place. Returns true when a redirect was issued. */
export function redirectLegacyKolListProfileHash(
  hash = globalThis.window?.location?.hash ?? '',
): boolean {
  const next = legacyKolListProfileRedirectHash(hash);
  if (!next || typeof globalThis.window === 'undefined') return false;
  const current = hash.replace(/^#/, '').replace(/^\/+/, '');
  if (current === next) return false;
  globalThis.window.location.replace(`#${next}`);
  return true;
}
