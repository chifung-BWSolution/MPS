import { supabase } from '@/lib/supabase';
import { isUuid } from '@/lib/crosspost';

export type FilmPromptKind = 'storyboard' | 'video' | 'vo';

export interface FilmPromptRecord {
  id: string;
  kind: FilmPromptKind;
  title: string;
  input: unknown;
  result: unknown;
  provider: 'grok' | 'gemini' | 'deepseek' | null;
  model: string | null;
  createdAt: string;
  createdByName: string | null;
}

export interface SaveFilmPromptInput {
  kind: FilmPromptKind;
  title: string;
  input: unknown;
  result: unknown;
  provider: 'grok' | 'gemini' | 'deepseek' | null;
  model: string | null;
  createdBy?: string | null;
  createdByName?: string | null;
}

export class FilmPromptHistoryError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FilmPromptHistoryError';
    this.code = code;
  }
}

export function isMissingFilmPromptTable(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null | undefined;
  if (!candidate) return false;
  if (candidate.code === '42P01' || candidate.code === 'PGRST205') return true;
  const message = String(candidate.message || '').toLowerCase();
  return (
    message.includes('does not exist')
    || message.includes('schema cache')
    || message.includes('undefined table')
    || message.includes('找不到')
  );
}

interface FilmPromptRow {
  id: string;
  kind: string;
  title: string;
  input: unknown;
  result: unknown;
  llm_provider: string | null;
  llm_model: string | null;
  created_by_name: string | null;
  created_at: string;
}

function defaultFilmPromptTitle(kind: FilmPromptKind): string {
  if (kind === 'storyboard') return '未命名腳本分鏡';
  if (kind === 'video') return '未命名分鏡';
  return '未命名旁白';
}

function mapRow(row: FilmPromptRow): FilmPromptRecord | null {
  if (row.kind !== 'storyboard' && row.kind !== 'video' && row.kind !== 'vo') return null;
  const provider =
    row.llm_provider === 'grok' || row.llm_provider === 'gemini' || row.llm_provider === 'deepseek'
      ? row.llm_provider
      : null;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title?.trim() || defaultFilmPromptTitle(row.kind),
    input: row.input,
    result: row.result,
    provider,
    model: row.llm_model?.trim() || null,
    createdAt: row.created_at,
    createdByName: row.created_by_name?.trim() || null,
  };
}

export async function listFilmPromptGenerations(kind: FilmPromptKind, limit = 50): Promise<FilmPromptRecord[]> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const { data, error } = await supabase
    .from('film_prompt_generations')
    .select('id, kind, title, input, result, llm_provider, llm_model, created_by_name, created_at')
    .eq('kind', kind)
    .order('created_at', { ascending: false })
    .limit(safeLimit);
  if (error) throw error;
  return ((data ?? []) as FilmPromptRow[]).map(mapRow).filter((row): row is FilmPromptRecord => Boolean(row));
}

export async function saveFilmPromptGeneration(input: SaveFilmPromptInput): Promise<{ id: string; createdAt: string }> {
  const title = input.title.trim() || defaultFilmPromptTitle(input.kind);
  const { data, error } = await supabase
    .from('film_prompt_generations')
    .insert({
      kind: input.kind,
      title,
      input: input.input,
      result: input.result,
      llm_provider: input.provider,
      llm_model: input.model?.trim() || null,
      created_by: isUuid(input.createdBy) ? input.createdBy : null,
      created_by_name: input.createdByName?.trim() || null,
    })
    .select('id, created_at')
    .single();
  if (error || !data) {
    const missing = isMissingFilmPromptTable(error);
    throw new FilmPromptHistoryError(
      missing ? 'table_missing' : 'save_failed',
      missing ? '歷史資料表尚未建立；本次結果仍可複製或下載' : (error?.message || '未能寫入生成紀錄'),
    );
  }
  const row = data as { id: string; created_at?: string };
  return { id: String(row.id), createdAt: String(row.created_at || new Date().toISOString()) };
}

export async function deleteFilmPromptGeneration(id: string): Promise<void> {
  const { error } = await supabase.from('film_prompt_generations').delete().eq('id', id);
  if (error) throw error;
}
