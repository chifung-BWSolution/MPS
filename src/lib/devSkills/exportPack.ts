import {
  buildDevRuleExportPack,
  type DevRuleExportPack,
  type ExportableDevRule,
  type ExportedRuleFile,
} from '../devRules/exportPack';
import { devRulePackRevision } from '../devRules/exportPack';
import type { DevSkillFiles } from './types';

export interface ExportableDevSkill {
  slug: string;
  skillName: string;
  title: string;
  files: DevSkillFiles;
  isRequired: boolean;
  sortIndex: number;
}

export interface DevInstallPack extends DevRuleExportPack {
  skillFolders: string[];
}

function bySort(a: ExportableDevSkill, b: ExportableDevSkill): number {
  return a.sortIndex - b.sortIndex || a.slug.localeCompare(b.slug);
}

function skillFiles(skill: ExportableDevSkill): ExportedRuleFile[] {
  return Object.entries(skill.files)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([relative, contents]) => ({
      filename: `.cursor/skills/${skill.skillName}/${relative.replace(/^\/+/, '')}`,
      contents,
    }));
}

function installPrompt(ruleFiles: string[], skillFolders: string[]): string {
  const lines = [
    '這些檔案是志豐開發規則和 GitHub Skills 的繁體中文安裝包。',
    '',
  ];
  if (ruleFiles.length > 0) {
    lines.push('規則檔請寫進這個專案的 `.cursor/rules/`，只可以新增或覆蓋這次列出的檔名：');
    lines.push(...ruleFiles.map((name) => `- ${name}`));
    lines.push('');
    lines.push('不要刪除 `.cursor/rules/` 裡其他檔案。不要改寫規則內容。不要把多個規則檔合成一個。');
    lines.push('');
  }
  if (skillFolders.length > 0) {
    lines.push('Skill 請寫進這個專案的 `.cursor/skills/`，只可以新增或覆蓋這次列出的資料夾：');
    lines.push(...skillFolders.map((name) => `- .cursor/skills/${name}/`));
    lines.push('');
    lines.push('每個 skill 資料夾裡的相對路徑要保持不變。不要刪除 `.cursor/skills/` 裡其他 skill。不要改寫 skill 內容。');
    lines.push('');
  }
  lines.push('完成後列出你寫入的檔名。');
  return lines.join('\n');
}

/** Rules keep the existing chi-fung pack. Selected skills are added as `.cursor/skills/<name>/` files. */
export function buildDevInstallPack(
  rules: readonly ExportableDevRule[],
  selectedRuleSlugs: readonly string[],
  skills: readonly ExportableDevSkill[],
  selectedSkillSlugs: readonly string[],
): DevInstallPack {
  const rulePack = buildDevRuleExportPack(rules, selectedRuleSlugs);
  const selected = new Set(selectedSkillSlugs);
  const chosen = skills
    .filter((skill) => skill.isRequired || selected.has(skill.slug))
    .sort(bySort);
  const extra = chosen.flatMap(skillFiles);
  const files = [...rulePack.files, ...extra];
  const skillFolders = chosen.map((skill) => skill.skillName);
  const revision = devRulePackRevision(files.map((file) => `${file.filename}\n${file.contents}`));
  return {
    files,
    skillFolders,
    prompt: files.length > 0 ? installPrompt(rulePack.files.map((file) => file.filename), skillFolders) : '',
    revision,
  };
}
