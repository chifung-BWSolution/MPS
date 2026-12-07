/**
 * 社媒自動化裡和 Beauty100 同級的主站。
 * 學生暗瘡-護膚百科（attitude-teen.com）用這個名字顯示，不進「其他站點」。
 */

export interface PrimarySiteIdentity {
  adapter?: string | null;
  websiteName?: string | null;
  domainUrl?: string | null;
  brand?: string | null;
}

export function primarySiteIdentity(site: {
  adapter?: string | null;
  profile?: { website_name?: string | null; domain_url?: string | null; brand?: string | null } | null;
}): PrimarySiteIdentity {
  return {
    adapter: site.adapter,
    websiteName: site.profile?.website_name,
    domainUrl: site.profile?.domain_url,
    brand: site.profile?.brand,
  };
}

export function isBeauty100ContentSite(site: PrimarySiteIdentity): boolean {
  if (site.adapter === 'beauty100') return true;
  const haystack = `${site.websiteName ?? ''} ${site.domainUrl ?? ''} ${site.brand ?? ''}`.toLowerCase();
  return haystack.includes('beauty100');
}

export function isStudentAcneSite(site: PrimarySiteIdentity): boolean {
  const name = site.websiteName ?? '';
  const domain = (site.domainUrl ?? '').toLowerCase();
  return name.includes('學生暗瘡') || domain.includes('attitude-teen');
}

/** 官網站點頁與生成選單用的主站。其餘接入站仍可管理，但不當生成風格。 */
export function isPrimaryContentSite(site: PrimarySiteIdentity): boolean {
  return isBeauty100ContentSite(site) || isStudentAcneSite(site);
}

/** 生成選單與同級站點卡的顯示名。學生暗瘡不沿用網域當標題。 */
export function primarySiteLabel(site: PrimarySiteIdentity): string {
  if (isStudentAcneSite(site)) return '學生暗瘡-護膚百科';
  if (isBeauty100ContentSite(site)) return 'Beauty100';
  return (site.websiteName ?? '').trim() || '未命名站點';
}

// ============================================================
// V2：任何 active 且設定主站固定標籤的站點都可作為生成主站
//   移除只認 Beauty100／學生暗瘡的硬編碼門檻。
// ============================================================

export interface PrimarySiteCandidate {
  id: string;
  name: string;
  primary_tag: string;
  status: string;
  adapter: string;
  publish_mode: string;
}

/**
 * 可生成主站：status 不是 archived、且已設定主站固定標籤。
 * paused 站點仍可手動指定（不參與自動），由呼叫端決定是否過濾。
 */
export function isGeneratablePrimarySite(site: {
  status?: string | null;
  primary_tag?: string | null;
}): boolean {
  const status = (site.status ?? 'active').trim() || 'active';
  if (status === 'archived') return false;
  return Boolean((site.primary_tag ?? '').trim());
}

/** 由站點清單挑出可生成主站，維持輸入順序。 */
export function listGeneratablePrimarySites<
  T extends {
    website_profile_id?: string;
    id?: string;
    website_name?: string;
    name?: string;
    status?: string | null;
    primary_tag?: string | null;
    adapter?: string | null;
    publish_mode?: string | null;
    profile?: { website_name?: string | null } | null;
  },
>(sites: readonly T[]): PrimarySiteCandidate[] {
  const output: PrimarySiteCandidate[] = [];
  for (const site of sites) {
    if (!isGeneratablePrimarySite(site)) continue;
    const id = String(site.website_profile_id ?? site.id ?? '');
    if (!id) continue;
    const name =
      (site.website_name ?? site.name ?? site.profile?.website_name ?? '').trim() || id;
    output.push({
      id,
      name,
      primary_tag: String(site.primary_tag ?? '').trim(),
      status: String(site.status ?? 'active'),
      adapter: String(site.adapter ?? 'manual'),
      publish_mode: String(site.publish_mode ?? 'manual'),
    });
  }
  return output;
}
