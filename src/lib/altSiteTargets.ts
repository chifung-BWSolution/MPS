/**
 * ALT Pilot · 站點 target（純函式）
 *
 * `alt_site_targets` 保存「分析這個站點時可以抓哪些 host、真正用哪個平台、
 * 同步到哪個 project」。這裡只做正規化與安全檢查，讀寫在 Edge Function。
 */

import { hostMatches, hostOf, normalizeHost, normalizeHostList } from './altUrl.ts';
import type { AltPlatform, AltSiteTargetInput, AltSiteTargetRow } from './altTypes.ts';

/** UI 只需要的站點欄位（WebsiteProfileFull 的子集）。 */
export interface AltSiteLike {
  id: string;
  websiteName?: string;
  domainUrl?: string;
}

/**
 * 將站點主檔的 `domainUrl` 正規化為可直接填入網址框的預設 URL（補齊 https://）。
 */
export function formatSiteDefaultUrl(rawDomainUrl?: string | null): string {
  const trimmed = String(rawDomainUrl || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return '';
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

/**
 * 下拉選單主動切換站點時，右側網址框應無條件同步為新站點的預設網址（不再受舊網址網域限制）。
 */
export function resolveUrlOnSiteChange(nextSite?: Pick<AltSiteLike, 'domainUrl'> | null): string {
  return formatSiteDefaultUrl(nextSite?.domainUrl);
}

/**
 * 判斷歷史分析紀錄是否屬於指定站點：
 * - 若紀錄已明確綁定其他 `site_id`，絕不跨站誤配
 * - 若設定 `requireDomainMatch`，歷史紀錄的網域也必須屬於該站點（防止舊髒資料反覆覆蓋新站點網址）
 */
export function runMatchesSiteRecord(
  run: { site_id?: string | null; page_host?: string | null; page_url: string },
  site: { id: string; domainUrl?: string },
  options?: { requireDomainMatch?: boolean; allowedHosts?: readonly string[] },
): boolean {
  if (run.site_id && run.site_id !== site.id) return false;

  const siteHost = hostOf(site.domainUrl || '');
  const runHost = normalizeHost(run.page_host || '') || hostOf(run.page_url);
  const extraHosts = normalizeHostList(options?.allowedHosts || []);
  const candidateHosts = siteHost ? [siteHost, ...extraHosts] : extraHosts;
  const domainMatched =
    candidateHosts.length > 0 &&
    Boolean(runHost) &&
    candidateHosts.some((allowed) => hostMatches(runHost, allowed));

  if (options?.requireDomainMatch && candidateHosts.length > 0) {
    return domainMatched;
  }

  if (run.site_id && run.site_id === site.id) return true;
  return domainMatched;
}

/**
 * 站點一切換就改用新站預設關鍵詞。舊站非空 keyword 不能因為「先前有值」被留住。
 */
export function nextKeywordForSite(input: {
  previousKeyword: string;
  previousSiteId: string;
  nextSiteId: string;
  siteKeywords: readonly { keyword: string; level?: string }[];
}): string {
  const siteChanged = input.previousSiteId !== input.nextSiteId;
  if (!siteChanged && input.previousKeyword.trim()) return input.previousKeyword.trim();
  const preferred =
    input.siteKeywords.find((item) => item.level === 'level_1') || input.siteKeywords[0] || null;
  return preferred?.keyword?.trim() || '';
}

/**
 * 貼上另一個已登記站點的 URL 時，分析請求不可帶上目前畫面上的舊站關鍵詞。
 */
export function keywordPayloadForAnalyze(input: {
  keyword: string;
  selectedSiteId: string;
  matchedSiteId?: string | null;
}): string | undefined {
  if (input.matchedSiteId && input.selectedSiteId && input.matchedSiteId !== input.selectedSiteId) {
    return undefined;
  }
  const trimmed = input.keyword.trim();
  return trimmed || undefined;
}

/**
 * 由頁面 URL 找對應站點（取最長網域）。下拉選單可能停在上一個站點，
 * 但分析／批次都應以 URL 為準，避免「貼了 A 站 URL 卻被 B 站白名單擋住」。
 */
export function findSiteForUrl<T extends AltSiteLike>(
  sites: readonly T[],
  rawUrl: string,
): T | null {
  const host = hostOf(rawUrl);
  if (!host) return null;
  const matches = sites.filter((site) => site.domainUrl && hostMatches(host, hostOf(site.domainUrl)));
  if (matches.length === 0) return null;
  return matches.reduce((best, current) =>
    hostOf(current.domainUrl || '').length > hostOf(best.domainUrl || '').length ? current : best,
  );
}

const PLATFORM_ALIASES: Record<string, AltPlatform> = {
  framer: 'framer',
  shopify: 'shopify',
  wordpress: 'wordpress',
  wp: 'wordpress',
  webflow: 'webflow',
  readdy: 'readdy',
  'readdy.ai': 'readdy',
  beauty100: 'beauty100',
  next: 'next_custom',
  nextjs: 'next_custom',
  'next.js': 'next_custom',
  custom: 'next_custom',
  manual: 'manual',
  unknown: 'unknown',
  '': 'unknown',
};

export function normalizePlatform(value: unknown): AltPlatform {
  const key = String(value ?? '').trim().toLowerCase();
  return PLATFORM_ALIASES[key] ?? 'unknown';
}

/** 舊站點主檔的 platform 欄位可能是任意字串，這裡統一收斂。 */
export function platformFromSiteColumn(value: unknown): AltPlatform {
  return normalizePlatform(value);
}

function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

export function normalizeSiteTarget(row: Partial<AltSiteTargetRow> | null | undefined): AltSiteTargetRow {
  const allowed = Array.isArray(row?.allowed_hosts)
    ? row!.allowed_hosts.map((host) => String(host || ''))
    : [];
  const canonical = String(row?.canonical_url || '').trim();
  const canonicalHost = (() => {
    if (!canonical) return '';
    try {
      return normalizeHost(new URL(/^[a-z][a-z0-9+.-]*:/i.test(canonical) ? canonical : `https://${canonical}`).hostname);
    } catch {
      return '';
    }
  })();

  return {
    id: String(row?.id || ''),
    site_id: row?.site_id ? String(row.site_id) : null,
    canonical_url: canonical,
    allowed_hosts: normalizeHostList([...allowed, canonicalHost]),
    platform: normalizePlatform(row?.platform),
    framer_project_id: String(row?.framer_project_id || ''),
    framer_project_url: String(row?.framer_project_url || ''),
    shopify_shop_domain: normalizeHost(String(row?.shopify_shop_domain || '')),
    sync_enabled: asBoolean(row?.sync_enabled, false),
    framer_publish_enabled: asBoolean(row?.framer_publish_enabled, false),
    notes: String(row?.notes || ''),
    created_at: String(row?.created_at || ''),
    updated_at: String(row?.updated_at || ''),
  };
}

/**
 * 實際抓取用的 host 清單：站點 target 的 allowed hosts + canonical host +
 * 站點主檔網域。空清單代表「沒有可用白名單」，抓取會被 guard 拒絕。
 */
export function resolveSiteAllowedHosts(input: {
  target?: Pick<AltSiteTargetRow, 'allowed_hosts' | 'canonical_url'> | null;
  siteDomain?: string | null;
  envHosts?: readonly string[];
}): string[] {
  const hosts = new Set<string>();

  for (const host of normalizeHostList(input.envHosts || [])) hosts.add(host);

  const target = input.target;
  if (target) {
    for (const host of normalizeHostList(target.allowed_hosts || [])) hosts.add(host);
    const canonical = String(target.canonical_url || '').trim();
    if (canonical) {
      try {
        const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(canonical) ? canonical : `https://${canonical}`);
        const host = normalizeHost(url.hostname);
        if (host) hosts.add(host);
      } catch {
        // ignore malformed canonical
      }
    }
  }

  const siteDomain = String(input.siteDomain || '').trim();
  if (siteDomain) {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(siteDomain) ? siteDomain : `https://${siteDomain}`);
      const host = normalizeHost(url.hostname);
      if (host) hosts.add(host);
    } catch {
      // ignore malformed domain
    }
  }

  return Array.from(hosts);
}

export interface AltSiteTargetValidation {
  ok: boolean;
  errors: string[];
  target: AltSiteTargetInput;
}

/** 儲存前的伺服器／前端共用驗證，避免把任意字串寫進白名單。 */
export function validateSiteTargetInput(raw: unknown): AltSiteTargetValidation {
  const errors: string[] = [];
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const canonicalUrl = String(record.canonical_url ?? '').trim();

  if (!canonicalUrl) {
    errors.push('請填寫站點 canonical URL');
  } else {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(canonicalUrl) ? canonicalUrl : `https://${canonicalUrl}`);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') errors.push('canonical URL 只支援 http / https');
    } catch {
      errors.push('canonical URL 格式不正確');
    }
  }

  const platform = normalizePlatform(record.platform);
  if (record.platform != null && String(record.platform).trim() !== '' && platform === 'unknown') {
    errors.push(`不支援的平台：${String(record.platform)}`);
  }

  const allowedHosts = normalizeHostList(
    Array.isArray(record.allowed_hosts) ? (record.allowed_hosts as unknown[]).map((item) => String(item ?? '')) : [],
  );
  for (const host of allowedHosts) {
    if (/[*]/.test(host)) errors.push('allowed hosts 不可使用萬用字元');
  }

  const framerProjectUrl = String(record.framer_project_url ?? '').trim();
  if (framerProjectUrl && !/^https?:\/\//i.test(framerProjectUrl)) {
    errors.push('Framer project URL 必須是完整網址');
  }

  const shopifyDomain = String(record.shopify_shop_domain ?? '').trim();
  if (shopifyDomain && !normalizeHost(shopifyDomain).includes('.')) {
    errors.push('Shopify shop domain 格式不正確');
  }

  return {
    ok: errors.length === 0,
    errors,
    target: {
      site_id: record.site_id == null ? null : String(record.site_id),
      canonical_url: canonicalUrl,
      allowed_hosts: allowedHosts,
      platform,
      framer_project_id: String(record.framer_project_id ?? '').trim(),
      framer_project_url: framerProjectUrl,
      shopify_shop_domain: normalizeHost(shopifyDomain),
      sync_enabled: asBoolean(record.sync_enabled, false),
      framer_publish_enabled: asBoolean(record.framer_publish_enabled, false),
      notes: String(record.notes ?? '').trim().slice(0, 500),
    },
  };
}

/** 同步前置條件：平台、project／shop、sync flag 都要齊。 */
export function siteTargetSyncReadiness(target: AltSiteTargetRow | null): {
  ready: boolean;
  reasons: string[];
} {
  if (!target) return { ready: false, reasons: ['這個站點尚未建立 ALT 站點設定（alt_site_targets）'] };
  const reasons: string[] = [];
  if (!target.sync_enabled) reasons.push('站點尚未開啟同步（sync_enabled = false）');
  if (target.platform === 'unknown') reasons.push('尚未確認真實平台');
  if (target.platform === 'framer' && !target.framer_project_id && !target.framer_project_url) {
    reasons.push('尚未設定 Framer project');
  }
  if (target.platform === 'shopify' && !target.shopify_shop_domain) {
    reasons.push('尚未設定 Shopify shop domain');
  }
  if (target.platform !== 'framer' && target.platform !== 'shopify') {
    reasons.push('這個平台暫不支援自動寫入，請用 CSV／手動指引');
  }
  return { ready: reasons.length === 0, reasons };
}
