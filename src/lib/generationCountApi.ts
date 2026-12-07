import { supabase } from '@/lib/supabase';
import {
  hkWindowStartIso,
  type GenerationCounts,
} from '@/lib/generationCounts';

const WINDOWS = [
  ['today', 1],
  ['days7', 7],
  ['days14', 14],
  ['days30', 30],
] as const;

async function countSince(table: string, startIso: string): Promise<number> {
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .gte('created_at', startIso);
  if (error) throw error;
  return count ?? 0;
}

export async function countGenerations(
  table: 'crosspost_sets' | 'copy_studio_generations',
  now = new Date(),
): Promise<GenerationCounts> {
  const entries = await Promise.all(
    WINDOWS.map(async ([key, days]) => [key, await countSince(table, hkWindowStartIso(days, now))] as const),
  );
  return {
    today: 0,
    days7: 0,
    days14: 0,
    days30: 0,
    ...Object.fromEntries(entries),
  };
}

type CopyStudioKind = 'ad' | 'hk';

const recorded = new Set<() => void>();

export function onCopyStudioGenerationRecorded(listener: () => void): () => void {
  recorded.add(listener);
  return () => recorded.delete(listener);
}

/** 文案工坊每次成功產出記一筆。模型重試不算，失敗不算。 */
export async function recordCopyStudioGeneration(kind: CopyStudioKind): Promise<void> {
  const { error } = await supabase.from('copy_studio_generations').insert({ kind });
  if (error) return;
  recorded.forEach((listener) => listener());
}
