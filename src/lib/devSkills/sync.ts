/** Pure helpers for the weekly GitHub skill refresh. */

import { parseSkillFrontmatter, restoreSkillName } from './frontmatter.ts';
import { normalizeSkillName } from './slug.ts';
import { batchSkillPaths } from './translatePrompt.ts';
import type { DevSkillFiles } from './types.ts';

export const DEV_SKILL_SYNC_MAX_ATTEMPTS = 3;
export const DEV_SKILL_SYNC_TIME_BUDGET_MS = 90_000;
export const DEV_SKILL_SYNC_TRANSLATE_RESERVE_MS = 75_000;

const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;

export function titleFromSkillMarkdown(markdown: string, fallback: string): string {
  const heading = markdown.match(/^#\s+(.+)$/m);
  const title = (heading?.[1] || fallback).trim();
  return title.slice(0, 200) || fallback;
}

/** Monday date (YYYY-MM-DD) of the current sync week. The week starts Monday 06:00 HKT. */
export function skillSyncWeekKey(now = new Date()): string {
  const hkt = new Date(now.getTime() + HKT_OFFSET_MS);
  const day = hkt.getUTCDay();
  const hour = hkt.getUTCHours();
  let daysFromMonday = (day + 6) % 7;
  if (daysFromMonday === 0 && hour < 6) daysFromMonday = 7;
  const monday = new Date(Date.UTC(
    hkt.getUTCFullYear(),
    hkt.getUTCMonth(),
    hkt.getUTCDate() - daysFromMonday,
  ));
  return monday.toISOString().slice(0, 10);
}

export function originalSkillFilesChanged(
  stored: DevSkillFiles,
  fetched: DevSkillFiles,
): boolean {
  const storedKeys = Object.keys(stored).sort();
  const fetchedKeys = Object.keys(fetched).sort();
  if (storedKeys.length !== fetchedKeys.length) return true;
  if (storedKeys.some((key, index) => key !== fetchedKeys[index])) return true;
  return storedKeys.some((key) => stored[key] !== fetched[key]);
}

/** Remaining untranslated paths, SKILL.md first, then up to 4 other files. */
export function nextSkillSyncBatch(
  originalFiles: DevSkillFiles,
  translatedFiles: DevSkillFiles,
): string[] {
  const remaining = Object.keys(originalFiles).filter((path) => !(path in translatedFiles));
  return batchSkillPaths(remaining)[0] ?? [];
}

export function skillSyncUpdatePayload(input: {
  skillName: string;
  title: string;
  description: string;
  sourceUrl: string;
  githubSha: string;
  files: DevSkillFiles;
  originalFiles: DevSkillFiles;
}): Record<string, unknown> {
  return {
    skill_name: input.skillName,
    title: input.title,
    description: input.description,
    source_url: input.sourceUrl,
    github_sha: input.githubSha,
    files: input.files,
    original_files: input.originalFiles,
    last_github_checked_at: new Date().toISOString(),
    last_github_sync_error: null,
  };
}

export function finalizeTranslatedSkillPack(
  originalFiles: DevSkillFiles,
  translatedFiles: DevSkillFiles,
  fallbackName: string,
):
  | { ok: true; skillName: string; title: string; description: string; files: DevSkillFiles }
  | { ok: false; error: string } {
  let skillName = normalizeSkillName(fallbackName, fallbackName);
  let title = skillName;
  let description = '';

  if (originalFiles['SKILL.md']) {
    const originalFrontmatter = parseSkillFrontmatter(originalFiles['SKILL.md']);
    if (!originalFrontmatter) {
      return { ok: false, error: 'SKILL.md 缺少合法的 name frontmatter' };
    }
    skillName = normalizeSkillName(originalFrontmatter.name, fallbackName);
    description = originalFrontmatter.description;
  }

  const files = { ...translatedFiles };
  if (!files['SKILL.md']) {
    return { ok: false, error: `${skillName} 缺少譯文 SKILL.md` };
  }

  files['SKILL.md'] = restoreSkillName(files['SKILL.md'], skillName);
  const translatedFrontmatter = parseSkillFrontmatter(files['SKILL.md']);
  if (!translatedFrontmatter || translatedFrontmatter.name !== skillName) {
    return { ok: false, error: `${skillName} 譯文缺少合法 frontmatter` };
  }
  title = titleFromSkillMarkdown(files['SKILL.md'], skillName);
  description = (translatedFrontmatter.description || description).slice(0, 4000);
  if (!description.trim()) description = skillName;

  return { ok: true, skillName, title, description, files };
}
