import { canonicalizeDomainUrl } from './canonicalDomainUrl.ts';

export interface HostingProjectMatchTarget {
  id: string;
  name: string;
}

export interface WebsiteMatchTarget {
  id: string;
  websiteName: string;
  domainUrl: string;
}

export interface HostingLinkMatchResult {
  matched: Array<{ websiteProfileId: string; hostingProjectId: string }>;
  unmatched: HostingProjectMatchTarget[];
  ambiguous: Array<{ hostingProjectId: string; name: string; websiteIds: string[] }>;
}

export function normalizeHostingMatchKey(value: string | null | undefined): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0]
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
}

function domainHost(value: string): string {
  return canonicalizeDomainUrl(value);
}

function isResendHostingProject(projectId: string): boolean {
  return projectId.startsWith('resend:');
}

function resendDomainHits(projectName: string, websites: WebsiteMatchTarget[]): WebsiteMatchTarget[] {
  const host = domainHost(projectName);
  if (!host) return [];
  const exact = websites.filter((site) => domainHost(site.domainUrl) === host);
  if (exact.length > 0) return exact;
  return websites.filter((site) => {
    const siteHost = domainHost(site.domainUrl);
    return Boolean(siteHost) && host.endsWith(`.${siteHost}`);
  });
}

function websiteKeys(site: WebsiteMatchTarget): string[] {
  const keys = new Set<string>();
  const nameKey = normalizeHostingMatchKey(site.websiteName);
  const host = domainHost(site.domainUrl);
  const hostKey = normalizeHostingMatchKey(host);
  const stem = normalizeHostingMatchKey(host.split('.')[0] || '');
  if (nameKey) keys.add(nameKey);
  if (hostKey) keys.add(hostKey);
  if (stem.length >= 4) keys.add(stem);
  return [...keys];
}

function projectMatchesWebsite(projectName: string, site: WebsiteMatchTarget): boolean {
  const projectKey = normalizeHostingMatchKey(projectName);
  if (!projectKey) return false;
  for (const key of websiteKeys(site)) {
    if (!key) continue;
    if (projectKey === key) return true;
    if (key.length >= 5 && projectKey.includes(key)) return true;
  }
  return false;
}

export function matchHostingProjectsToWebsites(
  projects: HostingProjectMatchTarget[],
  websites: WebsiteMatchTarget[],
): HostingLinkMatchResult {
  const matched: HostingLinkMatchResult['matched'] = [];
  const unmatched: HostingProjectMatchTarget[] = [];
  const ambiguous: HostingLinkMatchResult['ambiguous'] = [];

  for (const project of projects) {
    if (project.id === 'vercel:unattributed' || project.id === 'resend:unattributed') continue;
    const hits = isResendHostingProject(project.id)
      ? resendDomainHits(project.name, websites)
      : websites.filter((site) => projectMatchesWebsite(project.name, site));
    if (hits.length === 1) {
      matched.push({ websiteProfileId: hits[0].id, hostingProjectId: project.id });
    } else if (hits.length > 1) {
      ambiguous.push({
        hostingProjectId: project.id,
        name: project.name,
        websiteIds: hits.map((site) => site.id),
      });
    } else {
      unmatched.push(project);
    }
  }

  return { matched, unmatched, ambiguous };
}
