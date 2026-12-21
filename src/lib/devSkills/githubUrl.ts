/** Parse a public GitHub URL into owner, repo, optional ref, and optional path. */

export interface ParsedGitHubSkillUrl {
  owner: string;
  repo: string;
  ref?: string;
  path?: string;
}

const OWNER_REPO = /^[\w.-]+\/[\w.-]+$/;

export function parseGitHubSkillUrl(raw: string): ParsedGitHubSkillUrl | null {
  const trimmed = String(raw || '').trim().replace(/\.git$/i, '');
  if (!trimmed) return null;

  if (!trimmed.includes('://') && OWNER_REPO.test(trimmed)) {
    const [owner, repo] = trimmed.split('/');
    return { owner, repo };
  }

  try {
    const url = new URL(trimmed);
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    if (!owner || !repo) return null;

    let ref: string | undefined;
    let path: string | undefined;
    if ((parts[2] === 'tree' || parts[2] === 'blob') && parts[3]) {
      ref = parts[3];
      if (parts.length > 4) path = parts.slice(4).join('/');
    }
    return { owner, repo, ref, path };
  } catch {
    return null;
  }
}

export function githubSkillSourceUrl(parsed: ParsedGitHubSkillUrl, skillPath: string, ref: string): string {
  const folder = skillPath.replace(/\/+$/g, '');
  if (!folder) return `https://github.com/${parsed.owner}/${parsed.repo}`;
  return `https://github.com/${parsed.owner}/${parsed.repo}/tree/${encodeURIComponent(ref)}/${folder}`;
}
