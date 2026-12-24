import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { QUERY_CACHE_KEYS, cachedQuery, invalidateCachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';

export type OptionCategory = 'platform';

export interface SystemOption {
  id: string;
  category: OptionCategory;
  value: string;
  sortOrder: number;
}

type DbRow = {
  id: string;
  category: string;
  value: string;
  sort_order: number;
};

function mapRow(row: DbRow): SystemOption {
  return {
    id: row.id,
    category: row.category as OptionCategory,
    value: row.value,
    sortOrder: row.sort_order ?? 0,
  };
}

function sortRows(rows: SystemOption[]): SystemOption[] {
  return [...rows].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.value.localeCompare(b.value, 'zh-Hant'),
  );
}

function nextSortOrder(rows: SystemOption[], category: OptionCategory): number {
  return rows
    .filter((row) => row.category === category)
    .reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1;
}

async function fetchSystemOptions(): Promise<SystemOption[]> {
  const { data, error } = await supabase
    .from('system_options')
    .select('*')
    .eq('category', 'platform')
    .order('sort_order')
    .order('value');
  if (error) throw error;
  return sortRows(((data as DbRow[]) ?? []).map(mapRow));
}

export function useSystemOptions() {
  const cached = peekCachedQuery<SystemOption[]>(QUERY_CACHE_KEYS.systemOptions);
  const [options, setOptions] = useState<SystemOption[]>(sortRows(cached ?? []));
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (force = false) => {
    if (force) invalidateCachedQuery(QUERY_CACHE_KEYS.systemOptions);
    try {
      const rows = await cachedQuery(QUERY_CACHE_KEYS.systemOptions, fetchSystemOptions);
      setOptions(sortRows(rows));
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const byCategory = useCallback(
    (category: OptionCategory) => sortRows(options.filter(o => o.category === category)),
    [options]
  );

  const addOption = useCallback(async (category: OptionCategory, value: string, sortOrder?: number) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const nextOrder = Number.isInteger(sortOrder) ? sortOrder as number : nextSortOrder(options, category);
    const { data, error } = await supabase
      .from('system_options')
      .insert({ category, value: trimmed, sort_order: nextOrder })
      .select()
      .single();
    if (!error && data) {
      invalidateCachedQuery(QUERY_CACHE_KEYS.systemOptions);
      setOptions(prev => sortRows([...prev, mapRow(data as DbRow)]));
    }
    return error;
  }, [options]);

  const updateOption = useCallback(async (id: string, value: string, sortOrder?: number) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const patch: { value: string; updated_at: string; sort_order?: number } = {
      value: trimmed,
      updated_at: new Date().toISOString(),
    };
    if (sortOrder !== undefined) patch.sort_order = sortOrder;
    const { error } = await supabase
      .from('system_options')
      .update(patch)
      .eq('id', id);
    if (!error) {
      invalidateCachedQuery(QUERY_CACHE_KEYS.systemOptions);
      setOptions(prev => sortRows(prev.map(o => o.id === id ? { ...o, value: trimmed, sortOrder: sortOrder ?? o.sortOrder } : o)));
    }
    return error;
  }, []);

  const reorderOptions = useCallback(async (orderedIds: string[]) => {
    const previous = options;
    const byId = new Map(previous.map((option) => [option.id, option]));
    const nextCategory = orderedIds
      .map((id, index) => {
        const row = byId.get(id);
        return row ? { ...row, sortOrder: index + 1 } : null;
      })
      .filter((row): row is SystemOption => !!row);
    if (nextCategory.length !== previous.length || nextCategory.length !== orderedIds.length) {
      return { message: '順序不完整' };
    }

    setOptions(nextCategory);
    const updatedAt = new Date().toISOString();
    const results = await Promise.all(
      nextCategory.map((option) =>
        supabase
          .from('system_options')
          .update({ sort_order: option.sortOrder, updated_at: updatedAt })
          .eq('id', option.id),
      ),
    );
    const failed = results.find((result) => result.error);
    if (failed?.error) {
      setOptions(previous);
      return failed.error;
    }
    invalidateCachedQuery(QUERY_CACHE_KEYS.systemOptions);
    return null;
  }, [options]);

  const deleteOption = useCallback(async (id: string) => {
    const { error } = await supabase.from('system_options').delete().eq('id', id);
    if (!error) {
      invalidateCachedQuery(QUERY_CACHE_KEYS.systemOptions);
      setOptions(prev => prev.filter(o => o.id !== id));
    }
    return error;
  }, []);

  return { options, byCategory, loading, error, addOption, updateOption, reorderOptions, deleteOption, refresh };
}
