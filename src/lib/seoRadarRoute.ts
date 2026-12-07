/**
 * SEO 雷達 · 路由（純函式）
 *
 * 網址格式：
 *   #tools-center/seo-radar                        → 候選詞（試點完成前的預設）
 *   #tools-center/seo-radar?tab=pages&site=ws58    → 待檢視頁面
 *   #tools-center/seo-radar?tab=library&site=ws58  → 關鍵字庫 + 指定站點
 *
 * 這裡刻意只做「解析／組裝」，不碰 window；元件與測試都直接呼叫。
 */

export type SeoRadarTab = 'pages' | 'candidates' | 'library';

export const SEO_RADAR_MODULE = 'tools-center';
export const SEO_RADAR_SUBMODULE = 'seo-radar';
export const SEO_RADAR_BASE_HASH = `#${SEO_RADAR_MODULE}/${SEO_RADAR_SUBMODULE}`;

export interface SeoRadarRoute {
  tab: SeoRadarTab;
  site: string | null;
}

export const DEFAULT_SEO_RADAR_ROUTE: SeoRadarRoute = { tab: 'candidates', site: null };

export function isSeoRadarTab(value: unknown): value is SeoRadarTab {
  return value === 'pages' || value === 'candidates' || value === 'library';
}

/** 解析 hash（可帶或不帶 `#`）；任何異常都安全回落，不拋錯 */
export function parseSeoRadarRoute(hash: string): SeoRadarRoute {
  const raw = String(hash ?? '').replace(/^#/, '');
  const queryIndex = raw.indexOf('?');
  if (queryIndex < 0) return { ...DEFAULT_SEO_RADAR_ROUTE };

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw.slice(queryIndex + 1));
  } catch {
    return { ...DEFAULT_SEO_RADAR_ROUTE };
  }

  const tabParam = params.get('tab');
  const siteParam = (params.get('site') ?? '').trim();

  return {
    tab: isSeoRadarTab(tabParam) ? tabParam : 'candidates',
    site: siteParam || null,
  };
}

/** 組出完整 hash（含 `#`）；站點為空時不帶 `site` 參數 */
export function buildSeoRadarHash(tab: SeoRadarTab, site?: string | null): string {
  const safeTab: SeoRadarTab = isSeoRadarTab(tab) ? tab : 'candidates';
  const params = new URLSearchParams();
  params.set('tab', safeTab);
  const trimmedSite = (site ?? '').trim();
  if (trimmedSite) params.set('site', trimmedSite);
  return `${SEO_RADAR_BASE_HASH}?${params.toString()}`;
}
