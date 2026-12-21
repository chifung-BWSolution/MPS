/** Find Agent Skill folders in a GitHub tree. One folder with SKILL.md is one skill. */

export interface GitHubTreeEntry {
  path: string;
  type: 'blob' | 'tree' | string;
  size?: number;
}

export interface DiscoveredSkill {
  skillName: string;
  skillPath: string;
  skillFile: string;
  files: string[];
}

const TEXT_EXT = /\.(md|yaml|yml|json|txt)$/i;
const SKIP_DIR = /(^|\/)(\.git|node_modules|dist|test|tests|__tests__)(\/|$)/i;
const SKIP_FILE = /(^|\/)(CHANGELOG\.md|LICENSE|LICENSE\.md)$/i;
const SKILL_FILE = /(^|\/)SKILL\.md$/i;
const MAX_FILES_PER_SKILL = 80;
const MAX_FILE_BYTES = 200_000;

const KNOWN_PREFIXES = [
  '',
  'skills/',
  '.cursor/skills/',
  '.claude/skills/',
  '.agents/skills/',
];

function normalizePath(path: string): string {
  return path.replace(/^\/+|\/+$/g, '');
}

function parentDir(path: string): string {
  const normalized = normalizePath(path);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? '' : normalized.slice(0, index);
}

function folderName(skillPath: string, repo: string): string {
  if (!skillPath) return repo;
  const parts = skillPath.split('/');
  return parts[parts.length - 1] || repo;
}

export function isSkillTextFile(path: string, size?: number): boolean {
  const normalized = normalizePath(path);
  if (!normalized || SKIP_DIR.test(normalized) || SKIP_FILE.test(normalized)) return false;
  if (!TEXT_EXT.test(normalized)) return false;
  if (typeof size === 'number' && size > MAX_FILE_BYTES) return false;
  return true;
}

function underHint(path: string, hint: string): boolean {
  if (!hint) return true;
  return path === hint || path.startsWith(`${hint}/`);
}

function isKnownSkillLocation(skillPath: string, pathHint: string): boolean {
  if (pathHint) {
    if (skillPath === pathHint || skillPath.startsWith(`${pathHint}/`) || pathHint.startsWith(`${skillPath}/`) || pathHint === `${skillPath}/SKILL.md`) {
      return true;
    }
  }
  if (!skillPath) return true;
  return KNOWN_PREFIXES.some((prefix) => {
    if (!prefix) return false;
    if (!skillPath.startsWith(prefix)) return false;
    const rest = skillPath.slice(prefix.length);
    return Boolean(rest) && !rest.includes('/');
  });
}

export function discoverSkillsFromTree(
  entries: readonly GitHubTreeEntry[],
  options: { repo: string; pathHint?: string },
): DiscoveredSkill[] {
  const pathHint = normalizePath(options.pathHint || '').replace(/\/SKILL\.md$/i, '');
  const blobs = entries.filter((entry) => entry.type === 'blob');
  const skillFiles = blobs
    .map((entry) => normalizePath(entry.path))
    .filter((path) => SKILL_FILE.test(path) && underHint(path, pathHint) && !SKIP_DIR.test(path));

  const skills: DiscoveredSkill[] = [];
  for (const skillFile of skillFiles) {
    const skillPath = parentDir(skillFile);
    if (!isKnownSkillLocation(skillPath, pathHint) && pathHint !== skillPath && pathHint !== skillFile) {
      if (pathHint) continue;
      if (skillPath.includes('/')) continue;
    }
    const prefix = skillPath ? `${skillPath}/` : '';
    const files = blobs
      .filter((entry) => {
        const path = normalizePath(entry.path);
        if (skillPath) {
          if (path !== skillFile && !path.startsWith(prefix)) return false;
        } else if (path.includes('/')) {
          return false;
        }
        return isSkillTextFile(path, entry.size);
      })
      .map((entry) => normalizePath(entry.path))
      .sort((a, b) => a.localeCompare(b));

    if (!files.includes(skillFile) || files.length > MAX_FILES_PER_SKILL) continue;
    skills.push({
      skillName: folderName(skillPath, options.repo).toLowerCase(),
      skillPath,
      skillFile,
      files,
    });
  }

  const unique = new Map<string, DiscoveredSkill>();
  for (const skill of skills) unique.set(skill.skillPath || '.', skill);
  return [...unique.values()].sort((a, b) => a.skillPath.localeCompare(b.skillPath));
}

export function relativeSkillFiles(skill: DiscoveredSkill): string[] {
  const prefix = skill.skillPath ? `${skill.skillPath}/` : '';
  return skill.files.map((path) => (prefix && path.startsWith(prefix) ? path.slice(prefix.length) : path));
}
