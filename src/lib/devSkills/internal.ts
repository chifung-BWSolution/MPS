/** Validation for skills added by hand at #super-admin/dev-rules. */

import { parseSkillFrontmatter } from './frontmatter';
import { normalizeSkillName } from './slug';
import type { DevSkillFiles } from './types';

export const INTERNAL_SKILL_SOURCE_NAME = '志豐內部';
export const INTERNAL_SKILL_SOURCE_KIND = 'internal' as const;
export const GITHUB_SKILL_SOURCE_KIND = 'github' as const;

export type DevSkillSourceKind = typeof GITHUB_SKILL_SOURCE_KIND | typeof INTERNAL_SKILL_SOURCE_KIND;

export interface InternalSkillDraft {
  skillName: string;
  title: string;
  description: string;
  type: string;
  scope: string;
  skillMarkdown: string;
  extraFiles: { path: string; contents: string }[];
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const EXTRA_PATH = /^(?!.*\.\.)(?!\/)[A-Za-z0-9._/-]+\.(md|txt|json|ya?ml)$/i;

export function isInternalSkill(sourceKind: string | null | undefined): boolean {
  return sourceKind === INTERNAL_SKILL_SOURCE_KIND;
}

export function emptyInternalSkillDraft(type: string, scope: string): InternalSkillDraft {
  return {
    skillName: '',
    title: '',
    description: '',
    type,
    scope,
    skillMarkdown: '---\nname: \ndescription: \n---\n\n# \n',
    extraFiles: [],
  };
}

export function filesFromInternalDraft(draft: InternalSkillDraft): DevSkillFiles {
  const files: DevSkillFiles = { 'SKILL.md': draft.skillMarkdown };
  for (const file of draft.extraFiles) {
    const path = file.path.trim().replace(/^\/+/, '');
    if (!path || path === 'SKILL.md') continue;
    files[path] = file.contents;
  }
  return files;
}

export function extraFilesFromSkillFiles(files: DevSkillFiles): { path: string; contents: string }[] {
  return Object.entries(files)
    .filter(([path]) => path !== 'SKILL.md')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, contents]) => ({ path, contents }));
}

export function validateInternalSkillDraft(draft: InternalSkillDraft): string | null {
  const skillName = draft.skillName.trim();
  if (!NAME_PATTERN.test(skillName)) return 'Skill 名稱須為小寫字母、數字和連字號';
  if (!draft.title.trim()) return '請填標題';
  if (draft.title.trim().length > 200) return '標題太長';
  if (!draft.description.trim()) return '請填說明';
  if (draft.description.trim().length > 4000) return '說明太長';
  const parsed = parseSkillFrontmatter(draft.skillMarkdown);
  if (!parsed) return 'SKILL.md 須有合法的 YAML frontmatter';
  if (normalizeSkillName(parsed.name, parsed.name) !== skillName) {
    return 'SKILL.md 的 name 須與 Skill 名稱相同';
  }
  if (!parsed.description.trim()) return 'SKILL.md 須有 description';
  const seen = new Set<string>(['SKILL.md']);
  for (const file of draft.extraFiles) {
    const path = file.path.trim().replace(/^\/+/, '');
    if (!path && !file.contents.trim()) continue;
    if (!EXTRA_PATH.test(path) || path.includes('//')) return '其他檔案路徑不正確';
    if (seen.has(path)) return '檔案路徑不可重複';
    seen.add(path);
  }
  return null;
}
