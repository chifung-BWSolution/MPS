import { supabase } from '@/lib/supabase';
import { batchSkillPaths } from '@/lib/devSkills/translatePrompt';
import type { DevSkillFiles, DiscoveredSkillPreview, TranslatedSkillPreview } from '@/lib/devSkills/types';

export class DevSkillImportError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DevSkillImportError';
    this.code = code;
  }
}

async function invokeImport<T>(body: Record<string, unknown>, timeoutMs: number): Promise<T> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new DevSkillImportError('config_missing', '系統未設定 Supabase 連線');
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new DevSkillImportError('invalid_session', '請先登入');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/dev-skill-import`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted = error instanceof Error && error.name === 'AbortError';
    throw new DevSkillImportError(aborted ? 'timeout' : 'network_error', aborted ? '匯入逾時，請再試一次' : '無法連接匯入服務');
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 404) {
    throw new DevSkillImportError('not_deployed', '匯入服務尚未部署（dev-skill-import）');
  }

  const payload = await response.json().catch(() => null) as
    | { ok: true; data: T }
    | { ok: false; code?: string; error?: string }
    | null;
  if (!payload || payload.ok !== true) {
    throw new DevSkillImportError(
      payload && 'code' in payload && payload.code ? payload.code : 'import_failed',
      payload && 'error' in payload && payload.error ? payload.error : '匯入失敗',
    );
  }
  return payload.data;
}

export async function discoverGitHubSkills(url: string): Promise<{
  owner: string;
  repo: string;
  ref: string;
  sha: string;
  skills: DiscoveredSkillPreview[];
}> {
  return invokeImport({ action: 'discover', url }, 45_000);
}

function mergeSkill(current: TranslatedSkillPreview | undefined, part: TranslatedSkillPreview): TranslatedSkillPreview {
  const files: DevSkillFiles = { ...(current?.files ?? {}), ...part.files };
  const originalFiles: DevSkillFiles = { ...(current?.originalFiles ?? {}), ...part.originalFiles };
  const keepIdentity = Boolean(current?.files['SKILL.md']) && !part.files['SKILL.md'];
  return {
    ...(current ?? part),
    ...part,
    skillName: keepIdentity ? current!.skillName : part.skillName,
    title: keepIdentity ? current!.title : part.title,
    description: keepIdentity ? current!.description : part.description,
    files,
    originalFiles,
  };
}

/** Translate one skill at a time, a few files per request, so a large pack does not hit the function limit. */
export async function translateGitHubSkills(
  url: string,
  skills: readonly DiscoveredSkillPreview[],
  onProgress?: (message: string) => void,
): Promise<TranslatedSkillPreview[]> {
  const translated: TranslatedSkillPreview[] = [];
  for (let skillIndex = 0; skillIndex < skills.length; skillIndex += 1) {
    const skill = skills[skillIndex];
    const batches = batchSkillPaths(skill.files);
    let merged: TranslatedSkillPreview | undefined;
    let done = 0;
    for (const filePaths of batches) {
      onProgress?.(`正在翻譯 ${skill.skillName}（${done}/${skill.files.length}）`);
      const data = await invokeImport<{ skills: TranslatedSkillPreview[] }>(
        { action: 'translate', url, skillPaths: [skill.skillPath], filePaths },
        130_000,
      );
      const part = data.skills[0];
      if (!part) throw new DevSkillImportError('import_failed', `${skill.skillName} 沒有譯文`);
      merged = mergeSkill(merged, part);
      done += filePaths.length;
    }
    if (!merged?.files['SKILL.md']) {
      throw new DevSkillImportError('bad_translation', `${skill.skillName} 缺少譯文 SKILL.md`);
    }
    onProgress?.(`已翻譯 ${skill.skillName}（${skillIndex + 1}/${skills.length}）`);
    translated.push(merged);
  }
  return translated;
}
