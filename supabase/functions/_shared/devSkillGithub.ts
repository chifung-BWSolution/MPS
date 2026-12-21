/** GitHub tree and file reads for skill import and weekly sync. Token is optional for public repos. */

export interface GitHubTreeEntry {
  path: string;
  type: string;
  size?: number;
}

function githubHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "MPS-Dev-Skill-Import",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function decodeBase64Utf8(base64Content: string): string {
  const clean = base64Content.replace(/\s+/g, "");
  const binStr = atob(clean);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}

async function githubJson(url: string, token: string): Promise<unknown> {
  const response = await fetch(url, { headers: githubHeaders(token) });
  if (response.status === 404) throw new Error("找不到這個 GitHub 儲存庫或路徑");
  if (response.status === 403) throw new Error("GitHub 暫時拒絕讀取，請稍後再試");
  if (!response.ok) throw new Error(`GitHub 讀取失敗（${response.status}）`);
  return await response.json();
}

export async function resolveRepoRef(
  owner: string,
  repo: string,
  refHint: string | undefined,
  token: string,
): Promise<{ ref: string; sha: string }> {
  const repoJson = await githubJson(`https://api.github.com/repos/${owner}/${repo}`, token) as {
    default_branch?: string;
  };
  const ref = (refHint || repoJson.default_branch || "main").trim();
  const commit = await githubJson(
    `https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`,
    token,
  ) as { sha?: string };
  const sha = String(commit.sha || "").trim();
  if (!sha) throw new Error("讀不到這個 GitHub 版本");
  return { ref, sha };
}

export async function fetchRepoTree(
  owner: string,
  repo: string,
  sha: string,
  token: string,
): Promise<GitHubTreeEntry[]> {
  const tree = await githubJson(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(sha)}?recursive=1`,
    token,
  ) as { tree?: GitHubTreeEntry[]; truncated?: boolean };
  if (tree.truncated) throw new Error("這個儲存庫太大，請改貼某一個 skill 資料夾的網址");
  return Array.isArray(tree.tree) ? tree.tree : [];
}

export async function fetchRepoFile(
  owner: string,
  repo: string,
  path: string,
  ref: string,
  token: string,
): Promise<string> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const payload = await githubJson(
    `https://api.github.com/repos/${owner}/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`,
    token,
  ) as { encoding?: string; content?: string; type?: string };
  if (payload.type && payload.type !== "file") throw new Error(`不是檔案：${path}`);
  if (payload.encoding === "base64" && payload.content) return decodeBase64Utf8(payload.content);
  throw new Error(`讀不到檔案：${path}`);
}

export function githubToken(): string {
  return (Deno.env.get("GITHUB_TOKEN") || "").trim();
}
