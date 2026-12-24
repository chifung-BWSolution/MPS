import {
  dailyApiCounts,
  parseFocusCharges,
  sumApiCounts,
  type ApiCountPoint,
  type FocusCharge,
  type SelectedAddon,
} from "../../../src/lib/usageDashboard.ts";
import type {
  ResendDomainDayUsage,
  ResendDomainSeed,
  ResendUsageSnapshot,
} from "../../../src/lib/resendUsageEstimate.ts";
import { isResendApiKeyConfigured } from "./resend.ts";

export async function loadVercelUsage(
  from: string,
  to: string,
  warnings: string[],
  teamId: string,
  token: string,
) {
  if (!token || !teamId) {
    warnings.push("尚未設定 Vercel 連接，這次沒有 Vercel 費用。");
    return { projects: [], charges: [] as FocusCharge[] };
  }
  const [projectsResult, chargesResult] = await Promise.all([
    fetchText(`https://api.vercel.com/v9/projects?teamId=${encodeURIComponent(teamId)}&limit=100`, token),
    fetchText(
      `https://api.vercel.com/v1/billing/charges?teamId=${encodeURIComponent(teamId)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      token,
    ),
  ]);
  if (!projectsResult.ok) warnings.push(`Vercel 專案清單讀取失敗（${projectsResult.status}）。`);
  if (!chargesResult.ok) warnings.push(`Vercel 帳單讀取失敗（${chargesResult.status}）。`);
  const projects = projectsResult.ok ? vercelProjects(projectsResult.text) : [];
  const charges = chargesResult.ok ? parseFocusCharges(chargesResult.text) : [];
  return { projects, charges };
}

export async function loadSupabaseUsage(
  warnings: string[],
  orgSlug: string,
  token: string,
) {
  if (!token || !orgSlug) {
    warnings.push("尚未設定 Supabase 管理連接，這次沒有 Supabase 估算。");
    return [];
  }
  const listed = await fetchText(
    `https://api.supabase.com/v1/organizations/${encodeURIComponent(orgSlug)}/projects`,
    token,
  );
  if (!listed.ok) {
    warnings.push(`Supabase 專案清單讀取失敗（${listed.status}）。`);
    return [];
  }
  const projects = supabaseProjects(listed.text).filter((project) => !project.isBranch);
  return await mapPool(projects, 4, async (project) => {
    const [addons, counts, dailyCounts] = await Promise.all([
      fetchText(`https://api.supabase.com/v1/projects/${project.ref}/billing/addons`, token),
      fetchText(
        `https://api.supabase.com/v1/projects/${project.ref}/analytics/endpoints/usage.api-counts?interval=7day`,
        token,
      ),
      fetchText(
        `https://api.supabase.com/v1/projects/${project.ref}/analytics/endpoints/usage.api-counts?interval=1day`,
        token,
      ),
    ]);
    if (!addons.ok) warnings.push(`${project.name} 的 Compute 單價讀取失敗（${addons.status}）。`);
    if (!counts.ok) warnings.push(`${project.name} 的 API 請求數讀取失敗（${counts.status}）。`);
    if (!dailyCounts.ok) warnings.push(`${project.name} 的每日 API 請求數讀取失敗（${dailyCounts.status}）。`);
    return {
      ref: project.ref,
      name: project.name,
      region: project.region,
      addons: addons.ok ? selectedAddons(addons.text) : [],
      apiRequests7d: counts.ok ? sumApiCounts(apiCounts(counts.text)) : 0,
      apiCountsByDate: dailyCounts.ok ? dailyApiCounts(apiCounts(dailyCounts.text)) : {},
    };
  });
}

function vercelProjects(body: string): Array<{ id: string; name: string }> {
  try {
    const parsed = JSON.parse(body) as { projects?: Array<{ id?: string; name?: string }> };
    return (parsed.projects || [])
      .map((project) => ({ id: String(project.id || ""), name: String(project.name || project.id || "") }))
      .filter((project) => project.name);
  } catch {
    return [];
  }
}

function supabaseProjects(body: string): Array<{ ref: string; name: string; region: string; isBranch: boolean }> {
  try {
    const parsed = JSON.parse(body) as {
      projects?: Array<{ ref?: string; name?: string; region?: string; is_branch?: boolean }>;
    };
    return (parsed.projects || [])
      .map((project) => ({
        ref: String(project.ref || ""),
        name: String(project.name || project.ref || ""),
        region: String(project.region || ""),
        isBranch: Boolean(project.is_branch),
      }))
      .filter((project) => project.ref);
  } catch {
    return [];
  }
}

function selectedAddons(body: string): SelectedAddon[] {
  try {
    const parsed = JSON.parse(body) as { selected_addons?: SelectedAddon[] };
    return Array.isArray(parsed.selected_addons) ? parsed.selected_addons : [];
  } catch {
    return [];
  }
}

function apiCounts(body: string): ApiCountPoint[] {
  try {
    const parsed = JSON.parse(body) as { result?: ApiCountPoint[] };
    return Array.isArray(parsed.result) ? parsed.result : [];
  } catch {
    return [];
  }
}

const RESEND_USER_AGENT = "MPS-hosting-usage/1.0";

export async function loadResendUsage(
  fromDate: string,
  toDate: string,
  warnings: string[],
  apiKey: string,
): Promise<{
  ok: boolean;
  metricsOk: boolean;
  domains: ResendDomainSeed[];
  usage: ResendDomainDayUsage[];
  account: ResendUsageSnapshot | null;
}> {
  if (!isResendApiKeyConfigured(apiKey)) {
    warnings.push("尚未設定 Resend 連接，這次沒有 Resend 估算。");
    return { ok: false, metricsOk: false, domains: [], usage: [], account: null };
  }

  const [domainsResult, usageResult, sentResult, marketingResult] = await Promise.all([
    listResendDomains(apiKey),
    fetchResend(`https://api.resend.com/usage`, apiKey),
    fetchResend(metricsUrl(fromDate, toDate, ["period", "domain"]), apiKey),
    fetchResend(metricsUrl(fromDate, toDate, ["period", "domain", "broadcast"]), apiKey),
  ]);

  if (!domainsResult.ok) warnings.push(`Resend 網域清單讀取失敗（${domainsResult.status}）。`);
  if (!usageResult.ok) {
    warnings.push(
      usageResult.status === 401
        ? "Resend 用量讀取失敗，API key 需要完整權限。"
        : `Resend 用量讀取失敗（${usageResult.status}）。`,
    );
  }
  if (!sentResult.ok) warnings.push(`Resend 每日發送量讀取失敗（${sentResult.status}）。`);
  if (!marketingResult.ok) warnings.push(`Resend 行銷發送量讀取失敗（${marketingResult.status}）。`);

  const domains = domainsResult.ok ? domainsResult.domains : [];
  const account = usageResult.ok ? parseResendUsage(usageResult.text) : null;
  const sentRows = sentResult.ok ? parseMetricsRows(sentResult.text) : [];
  const marketingRows = marketingResult.ok ? parseMetricsRows(marketingResult.text) : [];
  const marketingByKey = new Map<string, number>();
  for (const row of marketingRows) {
    if (!row.domainId || !row.date) continue;
    const key = `${row.domainId}|${row.date}`;
    marketingByKey.set(key, (marketingByKey.get(key) || 0) + row.sent);
  }

  const usageMap = new Map<string, ResendDomainDayUsage>();
  for (const row of sentRows) {
    if (!row.domainId || !row.date) continue;
    const key = `${row.domainId}|${row.date}`;
    const marketingSent = marketingByKey.get(key) || 0;
    usageMap.set(key, {
      domainId: row.domainId,
      domainName: row.domainName,
      date: row.date,
      transactionalSent: Math.max(0, row.sent - marketingSent),
      marketingSent,
      receivedCount: row.received,
    });
  }
  for (const [key, marketingSent] of marketingByKey) {
    if (usageMap.has(key)) continue;
    const [domainId, date] = key.split("|");
    const named = marketingRows.find((row) => row.domainId === domainId);
    usageMap.set(key, {
      domainId,
      domainName: named?.domainName || domainId,
      date,
      transactionalSent: 0,
      marketingSent,
      receivedCount: 0,
    });
  }

  return {
    ok: domainsResult.ok,
    metricsOk: sentResult.ok,
    domains,
    usage: sentResult.ok ? [...usageMap.values()] : [],
    account,
  };
}

function metricsUrl(fromDate: string, toDate: string, dimensions: string[]): string {
  const params = new URLSearchParams({
    start_date: fromDate,
    end_date: toDate,
    timezone: "Asia/Hong_Kong",
    granularity: "daily",
    metrics: "sent,received",
    dimensions: dimensions.join(","),
  });
  return `https://api.resend.com/emails/metrics?${params.toString()}`;
}

async function listResendDomains(apiKey: string): Promise<{
  ok: boolean;
  status: number;
  domains: ResendDomainSeed[];
}> {
  const domains: ResendDomainSeed[] = [];
  let after = "";
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({ limit: "100" });
    if (after) params.set("after", after);
    const result = await fetchResend(`https://api.resend.com/domains?${params.toString()}`, apiKey);
    if (!result.ok) return { ok: false, status: result.status, domains };
    const parsed = parseDomainPage(result.text);
    domains.push(...parsed.domains);
    if (!parsed.hasMore || parsed.domains.length === 0) {
      return { ok: true, status: result.status, domains };
    }
    after = parsed.domains[parsed.domains.length - 1]?.id || "";
    if (!after) return { ok: true, status: result.status, domains };
  }
  return { ok: true, status: 200, domains };
}

function parseDomainPage(body: string): { domains: ResendDomainSeed[]; hasMore: boolean } {
  try {
    const parsed = JSON.parse(body) as {
      has_more?: boolean;
      data?: Array<{ id?: string; name?: string; region?: string }>;
    };
    return {
      hasMore: Boolean(parsed.has_more),
      domains: (parsed.data || [])
        .map((domain) => ({
          id: String(domain.id || ""),
          name: String(domain.name || domain.id || ""),
          region: String(domain.region || ""),
        }))
        .filter((domain) => domain.id && domain.name),
    };
  } catch {
    return { domains: [], hasMore: false };
  }
}

function parseResendUsage(body: string): ResendUsageSnapshot | null {
  try {
    const parsed = JSON.parse(body) as {
      emails?: { monthly?: { used?: number; limit?: number | null; sent?: number; received?: number; resets_at?: string } };
      contacts?: { used?: number; limit?: number | null };
    };
    const monthly = parsed.emails?.monthly;
    return {
      monthlyUsed: Number(monthly?.used) || 0,
      monthlyLimit: monthly?.limit == null ? null : Number(monthly.limit),
      monthlySent: Number(monthly?.sent) || 0,
      monthlyReceived: Number(monthly?.received) || 0,
      resetsAt: monthly?.resets_at ? String(monthly.resets_at) : null,
      contactsUsed: Number(parsed.contacts?.used) || 0,
      contactsLimit: parsed.contacts?.limit == null ? null : Number(parsed.contacts.limit),
    };
  } catch {
    return null;
  }
}

function parseMetricsRows(body: string): Array<{
  date: string;
  domainId: string;
  domainName: string;
  sent: number;
  received: number;
}> {
  try {
    const parsed = JSON.parse(body) as {
      data?: Array<{
        period?: string;
        domain_id?: string;
        domain_name?: string;
        sent?: number;
        received?: number;
      }>;
    };
    return (parsed.data || []).map((row) => ({
      date: String(row.period || "").slice(0, 10),
      domainId: String(row.domain_id || ""),
      domainName: String(row.domain_name || row.domain_id || ""),
      sent: Number(row.sent) || 0,
      received: Number(row.received) || 0,
    }));
  } catch {
    return [];
  }
}

async function fetchResend(url: string, token: string): Promise<{ ok: boolean; status: number; text: string }> {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": RESEND_USER_AGENT,
    },
  });
  return { ok: response.ok, status: response.status, text: await response.text() };
}

async function fetchText(url: string, token: string): Promise<{ ok: boolean; status: number; text: string }> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return { ok: response.ok, status: response.status, text: await response.text() };
}

async function mapPool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index]);
    }
  }
  const workers = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}
