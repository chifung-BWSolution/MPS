import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { QUERY_CACHE_KEYS, cachedQuery, invalidateCachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';
import { DEV_RULE_SCOPES, DEV_RULE_TYPES } from '@/lib/devRules';
import { newDevSkillSlug } from '@/lib/devSkills/slug';
import { asSkillFiles, type DevSkillRecord, type TranslatedSkillPreview } from '@/lib/devSkills/types';

const TABLE = 'dev_skills';
const SELECT_COLUMNS = 'id, slug, skill_name, title, description, source_name, source_url, github_owner, github_repo, github_path, github_ref, github_sha, files, original_files, sort_index, is_required, type, scope, last_github_checked_at, last_github_sync_error';
const SELECT_COLUMNS_BASE = 'id, slug, skill_name, title, description, source_name, source_url, github_owner, github_repo, github_path, github_ref, github_sha, files, original_files, sort_index, is_required, type, scope';

export interface DevSkillClass {
  type: string;
  scope: string;
}

function knownClass(value: DevSkillClass): string | null {
  if (!DEV_RULE_TYPES.some((item) => item.id === value.type)) return '請選擇開發類型';
  if (!DEV_RULE_SCOPES.some((item) => item.id === value.scope)) return '請選擇範圍';
  return null;
}

type DbRow = {
  id: string;
  slug: string;
  skill_name: string;
  title: string;
  description: string;
  source_name: string;
  source_url: string;
  github_owner: string;
  github_repo: string;
  github_path: string;
  github_ref: string;
  github_sha: string;
  files: unknown;
  original_files: unknown;
  sort_index: number;
  is_required: boolean;
  type: string;
  scope: string;
  last_github_checked_at?: string | null;
  last_github_sync_error?: string | null;
};

function mapRow(row: DbRow): DevSkillRecord {
  return {
    id: row.id,
    slug: row.slug,
    skillName: row.skill_name,
    title: row.title,
    description: row.description,
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    githubOwner: row.github_owner,
    githubRepo: row.github_repo,
    githubPath: row.github_path,
    githubRef: row.github_ref,
    githubSha: row.github_sha,
    files: asSkillFiles(row.files),
    originalFiles: asSkillFiles(row.original_files),
    sortIndex: row.sort_index,
    isRequired: Boolean(row.is_required),
    type: row.type,
    scope: row.scope,
    lastGithubCheckedAt: row.last_github_checked_at ?? null,
    lastGithubSyncError: row.last_github_sync_error ?? null,
  };
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function isMissingTable(error: unknown): boolean {
  return /schema cache|42P01|PGRST205|does not exist/i.test(errorText(error));
}

function writeErrorMessage(message: string): string {
  if (/schema cache|42P01|does not exist/i.test(message)) return 'Skill 資料表還沒有建立，暫時不能儲存。';
  if (/duplicate key|dev_skills_source_unique|dev_skills_slug/i.test(message)) return '這個 skill 已經存在';
  if (/dev_skills_source_url/i.test(message)) return '來源連結須以 https:// 開頭';
  if (/dev_skills_type_known/i.test(message)) return '請選擇開發類型';
  if (/dev_skills_scope_known/i.test(message)) return '請選擇範圍';
  return message;
}

async function fetchDevSkills(): Promise<DevSkillRecord[]> {
  const query = (columns: string) => supabase
    .from(TABLE)
    .select(columns)
    .order('sort_index', { ascending: true })
    .order('slug', { ascending: true });
  const first = await query(SELECT_COLUMNS);
  const missingSyncColumns = first.error && /last_github_checked_at|last_github_sync_error|PGRST204|42703/i.test(first.error.message);
  const result = missingSyncColumns ? await query(SELECT_COLUMNS_BASE) : first;
  if (result.error) throw result.error;
  return ((result.data as unknown as DbRow[] | null) ?? []).map(mapRow);
}

export function useDevSkills() {
  const cached = peekCachedQuery<DevSkillRecord[]>(QUERY_CACHE_KEYS.devSkills);
  const [skills, setSkills] = useState<DevSkillRecord[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(Boolean(cached));

  const refresh = useCallback(async (force = false) => {
    if (force) invalidateCachedQuery(QUERY_CACHE_KEYS.devSkills);
    if (!peekCachedQuery(QUERY_CACHE_KEYS.devSkills)) setLoading(true);
    try {
      const rows = await cachedQuery(QUERY_CACHE_KEYS.devSkills, fetchDevSkills);
      setError(null);
      setCanWrite(true);
      setSkills(rows);
    } catch (err) {
      if (!isAbortError(err)) {
        setCanWrite(false);
        setSkills([]);
        setError(isMissingTable(err) ? 'Skill 資料表還沒有建立。' : errorText(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const saveImported = useCallback(async (previews: TranslatedSkillPreview[], classification: DevSkillClass) => {
    const invalid = knownClass(classification);
    if (invalid) return { ok: false as const, error: invalid };
    const sortBase = skills.reduce((max, skill) => Math.max(max, skill.sortIndex), -1);
    for (const [index, preview] of previews.entries()) {
      const existing = skills.find((skill) => (
        skill.githubOwner === preview.githubOwner
        && skill.githubRepo === preview.githubRepo
        && skill.githubPath === preview.skillPath
      ));
      const payload = {
        skill_name: preview.skillName,
        title: preview.title,
        description: preview.description,
        source_name: preview.sourceName,
        source_url: preview.sourceUrl,
        github_owner: preview.githubOwner,
        github_repo: preview.githubRepo,
        github_path: preview.skillPath,
        github_ref: preview.githubRef,
        github_sha: preview.githubSha,
        files: preview.files,
        original_files: preview.originalFiles,
        updated_at: new Date().toISOString(),
      };
      if (existing) {
        const { error } = await supabase.from(TABLE).update({
          ...payload,
          type: classification.type,
          scope: classification.scope,
        }).eq('id', existing.id);
        if (error) return { ok: false as const, error: writeErrorMessage(error.message) };
      } else {
        const { error } = await supabase.from(TABLE).insert({
          ...payload,
          slug: newDevSkillSlug(preview.githubOwner, preview.githubRepo, preview.skillName),
          sort_index: sortBase + index + 1,
          is_required: false,
          type: classification.type,
          scope: classification.scope,
        });
        if (error) return { ok: false as const, error: writeErrorMessage(error.message) };
      }
    }
    invalidateCachedQuery(QUERY_CACHE_KEYS.devSkills);
    await refresh(true);
    return { ok: true as const };
  }, [refresh, skills]);

  const updateSkill = useCallback(async (id: string, patch: { isRequired?: boolean; title?: string; description?: string; type?: string; scope?: string }) => {
    if (patch.type !== undefined || patch.scope !== undefined) {
      const current = skills.find((skill) => skill.id === id);
      const invalid = knownClass({
        type: patch.type ?? current?.type ?? '',
        scope: patch.scope ?? current?.scope ?? '',
      });
      if (invalid) return { ok: false as const, error: invalid };
    }
    const { error } = await supabase
      .from(TABLE)
      .update({
        ...(patch.isRequired === undefined ? {} : { is_required: patch.isRequired }),
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.description === undefined ? {} : { description: patch.description }),
        ...(patch.type === undefined ? {} : { type: patch.type }),
        ...(patch.scope === undefined ? {} : { scope: patch.scope }),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) return { ok: false as const, error: writeErrorMessage(error.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.devSkills);
    setSkills((prev) => prev.map((skill) => (
      skill.id === id
        ? {
          ...skill,
          isRequired: patch.isRequired ?? skill.isRequired,
          title: patch.title ?? skill.title,
          description: patch.description ?? skill.description,
          type: patch.type ?? skill.type,
          scope: patch.scope ?? skill.scope,
        }
        : skill
    )));
    return { ok: true as const };
  }, []);

  const deleteSkill = useCallback(async (id: string) => {
    const { error } = await supabase.from(TABLE).delete().eq('id', id);
    if (error) return { ok: false as const, error: writeErrorMessage(error.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.devSkills);
    setSkills((prev) => prev.filter((skill) => skill.id !== id));
    return { ok: true as const };
  }, []);

  return { skills, loading, error, canWrite, refresh, saveImported, updateSkill, deleteSkill };
}
