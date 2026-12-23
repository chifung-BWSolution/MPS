import {
  parseFocusCharges,
  sumApiCounts,
  type ApiCountPoint,
  type FocusCharge,
  type SelectedAddon,
} from "../../../src/lib/usageDashboard.ts";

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
    const [addons, counts] = await Promise.all([
      fetchText(`https://api.supabase.com/v1/projects/${project.ref}/billing/addons`, token),
      fetchText(
        `https://api.supabase.com/v1/projects/${project.ref}/analytics/endpoints/usage.api-counts?interval=7day`,
        token,
      ),
    ]);
    if (!addons.ok) warnings.push(`${project.name} 的 Compute 單價讀取失敗（${addons.status}）。`);
    if (!counts.ok) warnings.push(`${project.name} 的 API 請求數讀取失敗（${counts.status}）。`);
    return {
      ref: project.ref,
      name: project.name,
      region: project.region,
      addons: addons.ok ? selectedAddons(addons.text) : [],
      apiRequests7d: counts.ok ? sumApiCounts(apiCounts(counts.text)) : 0,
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
