/** A skill stored in `dev_skills`. Files are Traditional Chinese. */

export type DevSkillFiles = Record<string, string>;
export type DevSkillSourceKind = 'github' | 'internal';

export interface DevSkillRecord {
  id: string;
  slug: string;
  skillName: string;
  title: string;
  description: string;
  sourceKind: DevSkillSourceKind;
  sourceName: string;
  sourceUrl: string;
  githubOwner: string;
  githubRepo: string;
  githubPath: string;
  githubRef: string;
  githubSha: string;
  files: DevSkillFiles;
  originalFiles: DevSkillFiles;
  sortIndex: number;
  isRequired: boolean;
  type: string;
  scope: string;
  lastGithubCheckedAt: string | null;
  lastGithubSyncError: string | null;
}

export interface DiscoveredSkillPreview {
  skillName: string;
  skillPath: string;
  skillFile: string;
  description: string;
  files: string[];
}

export interface TranslatedSkillPreview {
  skillName: string;
  skillPath: string;
  title: string;
  description: string;
  sourceName: string;
  sourceUrl: string;
  githubOwner: string;
  githubRepo: string;
  githubRef: string;
  githubSha: string;
  files: DevSkillFiles;
  originalFiles: DevSkillFiles;
}

export function asSkillFiles(value: unknown): DevSkillFiles {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const files: DevSkillFiles = {};
  for (const [path, contents] of Object.entries(value as Record<string, unknown>)) {
    if (typeof contents === 'string' && path.trim()) files[path] = contents;
  }
  return files;
}

export function asSkillSourceKind(value: unknown): DevSkillSourceKind {
  return value === 'internal' ? 'internal' : 'github';
}
