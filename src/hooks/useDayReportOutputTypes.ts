import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { QUERY_CACHE_KEYS, cachedQuery, invalidateCachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';
import { normalizeDayReportOutputType } from '@/lib/dayReportOutput';

export const DAY_REPORT_OUTPUT_TYPE_TABLE = 'day_report_output_type';

const SELECT_COLUMNS = 'id, label, sort_order, is_active, created_at, updated_at';

export type DayReportOutputTypeRow = {
  id: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DayReportOutputTypeInput = {
  label: string;
  isActive?: boolean;
};

type DbRow = {
  id: string;
  label: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

function mapRow(row: DbRow): DayReportOutputTypeRow {
  return {
    id: row.id,
    label: row.label,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sortRows(rows: DayReportOutputTypeRow[]): DayReportOutputTypeRow[] {
  return [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label, 'zh-Hant'));
}

function messageFromError(error: string): string {
  if (/已有相同的成果類型|day_report_output_type_label|unique/i.test(error)) {
    return '已有相同的成果類型';
  }
  if (/1 至 40 字/.test(error)) return '請輸入 1 至 40 字的名稱';
  if (/仍有匯報使用此類型/.test(error)) return '仍有匯報使用此類型，請改為停用';
  return error;
}

async function fetchDayReportOutputTypes(): Promise<DayReportOutputTypeRow[]> {
  const { data, error: err } = await supabase
    .from(DAY_REPORT_OUTPUT_TYPE_TABLE)
    .select(SELECT_COLUMNS)
    .order('sort_order', { ascending: true })
    .order('label', { ascending: true });
  if (err) throw err;
  return sortRows((data as DbRow[] | null)?.map(mapRow) ?? []);
}

export function useDayReportOutputTypes() {
  const cached = peekCachedQuery<DayReportOutputTypeRow[]>(QUERY_CACHE_KEYS.dayReportOutputTypes);
  const [types, setTypes] = useState<DayReportOutputTypeRow[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (force = false) => {
    if (force) invalidateCachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes);
    if (!peekCachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes)) setLoading(true);
    try {
      const rows = await cachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes, fetchDayReportOutputTypes);
      setError(null);
      setTypes(rows);
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : String(err));
        setTypes([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addType = useCallback(async (input: DayReportOutputTypeInput) => {
    const label = normalizeDayReportOutputType(input.label);
    if (!label) return { ok: false as const, error: '請輸入 1 至 40 字的名稱' };

    const sortOrder = types.reduce((max, type) => Math.max(max, type.sortOrder), -1) + 1;
    const { data, error: insertError } = await supabase
      .from(DAY_REPORT_OUTPUT_TYPE_TABLE)
      .insert({
        label,
        is_active: input.isActive ?? true,
        sort_order: sortOrder,
      })
      .select(SELECT_COLUMNS)
      .single();

    if (insertError) return { ok: false as const, error: messageFromError(insertError.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes);
    if (data) setTypes((prev) => sortRows([...prev, mapRow(data as DbRow)]));
    return { ok: true as const };
  }, [types]);

  const updateType = useCallback(async (id: string, updates: Partial<DayReportOutputTypeInput>) => {
    const current = types.find((type) => type.id === id);
    if (!current) return { ok: false as const, error: '找不到此成果類型' };

    let nextLabel = current.label;
    if (updates.label !== undefined) {
      const label = normalizeDayReportOutputType(updates.label);
      if (!label) return { ok: false as const, error: '請輸入 1 至 40 字的名稱' };
      if (types.some((type) => type.id !== id && type.label === label)) {
        return { ok: false as const, error: '已有相同的成果類型' };
      }
      if (label !== current.label) {
        const { error: renameError } = await supabase.rpc('rename_day_report_output_type', {
          p_id: id,
          p_label: label,
        });
        if (renameError) return { ok: false as const, error: messageFromError(renameError.message) };
        nextLabel = label;
      }
    }

    const nextActive = updates.isActive ?? current.isActive;
    if (updates.isActive !== undefined && updates.isActive !== current.isActive) {
      const { error: updateError } = await supabase
        .from(DAY_REPORT_OUTPUT_TYPE_TABLE)
        .update({ is_active: updates.isActive, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (updateError) return { ok: false as const, error: messageFromError(updateError.message) };
    }

    invalidateCachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes);
    setTypes((prev) =>
      sortRows(
        prev.map((type) =>
          type.id === id
            ? { ...type, label: nextLabel, isActive: nextActive, updatedAt: new Date().toISOString() }
            : type,
        ),
      ),
    );
    return { ok: true as const };
  }, [types]);

  const reorder = useCallback(async (orderedIds: string[]) => {
    const previous = types;
    const byId = new Map(previous.map((type) => [type.id, type]));
    const next = orderedIds
      .map((id, sortOrder) => {
        const row = byId.get(id);
        return row ? { ...row, sortOrder } : null;
      })
      .filter((row): row is DayReportOutputTypeRow => !!row);
    if (next.length !== previous.length) return { ok: false as const, error: '順序不完整' };

    setTypes(next);
    const updatedAt = new Date().toISOString();
    const results = await Promise.all(
      next.map((type) =>
        supabase
          .from(DAY_REPORT_OUTPUT_TYPE_TABLE)
          .update({ sort_order: type.sortOrder, updated_at: updatedAt })
          .eq('id', type.id),
      ),
    );
    const failed = results.find((result) => result.error);
    if (failed?.error) {
      setTypes(previous);
      return { ok: false as const, error: messageFromError(failed.error.message) };
    }
    invalidateCachedQuery(QUERY_CACHE_KEYS.dayReportOutputTypes);
    return { ok: true as const };
  }, [types]);

  return { types, loading, error, refresh, addType, updateType, reorder };
}
