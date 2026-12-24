import { useCallback, useEffect, useState } from 'react';
import { DEV_RULES } from '@/lib/devRules';
import { supabase } from '@/lib/supabase';
import { QUERY_CACHE_KEYS, cachedQuery, invalidateCachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';
import {
  newDevRuleSlug,
  normalizeDevRuleDraft,
  validateDevRuleDraft,
  type DevRuleDraft,
  type DevRuleRecord,
} from '@/lib/devRules/edit';

const TABLE = 'dev_rules';
const SELECT_COLUMNS = 'id, slug, type, scope, title, body, how_to, source_name, source_url, sort_index, is_required';

type DbRow = {
  id: string;
  slug: string;
  type: string;
  scope: string;
  title: string;
  body: string;
  how_to: string;
  source_name: string;
  source_url: string;
  sort_index: number;
  is_required: boolean;
};

function mapRow(row: DbRow): DevRuleRecord {
  return {
    id: row.id,
    slug: row.slug,
    type: row.type,
    scope: row.scope,
    title: row.title,
    body: row.body,
    howTo: row.how_to ?? '',
    sourceName: row.source_name,
    sourceUrl: row.source_url,
    sortIndex: row.sort_index,
    isRequired: Boolean(row.is_required),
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

function catalogRecords(): DevRuleRecord[] {
  return DEV_RULES.map((rule, index) => ({
    id: rule.id,
    slug: rule.id,
    type: rule.type,
    scope: rule.scope,
    title: rule.title,
    body: rule.body,
    howTo: rule.howTo ?? '',
    sourceName: rule.sourceName,
    sourceUrl: rule.sourceUrl,
    sortIndex: index,
    isRequired: rule.type === 'security',
  }));
}

function writeErrorMessage(message: string): string {
  if (/schema cache|42P01|does not exist/i.test(message)) return '資料表還沒有建立，暫時不能儲存。';
  if (/dev_rules_how_to_length/i.test(message)) return '怎樣做到請寫清楚，至少要超過 20 字';
  if (/dev_rules_body_length/i.test(message)) return '內文請寫清楚，至少要超過 20 字';
  if (/dev_rules_title/i.test(message)) return '請輸入標題';
  if (/dev_rules_source_url/i.test(message)) return '來源連結須以 https:// 開頭';
  if (/dev_rules_source_name/i.test(message)) return '請輸入來源名稱';
  if (/dev_rules_type_known|dev_rules_scope_known/i.test(message)) return '開發類型或範圍不正確';
  if (/duplicate key|dev_rules_slug/i.test(message)) return '這條規則已經存在';
  return message;
}

async function fetchDevRules(): Promise<DevRuleRecord[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select(SELECT_COLUMNS)
    .order('sort_index', { ascending: true })
    .order('slug', { ascending: true });
  if (error) throw error;
  return ((data as DbRow[] | null) ?? []).map(mapRow);
}

export function useDevRules() {
  const cached = peekCachedQuery<DevRuleRecord[]>(QUERY_CACHE_KEYS.devRules);
  const [rules, setRules] = useState<DevRuleRecord[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [canWrite, setCanWrite] = useState(Boolean(cached));

  const refresh = useCallback(async (force = false) => {
    if (force) invalidateCachedQuery(QUERY_CACHE_KEYS.devRules);
    if (!peekCachedQuery(QUERY_CACHE_KEYS.devRules)) setLoading(true);
    try {
      const rows = await cachedQuery(QUERY_CACHE_KEYS.devRules, fetchDevRules);
      setError(null);
      setCanWrite(true);
      setRules(rows);
    } catch (err) {
      if (!isAbortError(err)) {
        setCanWrite(false);
        setRules(catalogRecords());
        setError(isMissingTable(err) ? '資料表還沒有建立，暫時只能閱讀內建規則。' : errorText(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addRule = useCallback(async (draft: DevRuleDraft) => {
    const value = normalizeDevRuleDraft(draft);
    const problem = validateDevRuleDraft(value);
    if (problem) return { ok: false as const, error: problem };

    const sortIndex = rules.reduce((max, rule) => Math.max(max, rule.sortIndex), -1) + 1;
    const { data, error: insertError } = await supabase
      .from(TABLE)
      .insert({
        slug: newDevRuleSlug(),
        type: value.type,
        scope: value.scope,
        title: value.title,
        body: value.body,
        how_to: value.howTo,
        source_name: value.sourceName,
        source_url: value.sourceUrl,
        sort_index: sortIndex,
        is_required: value.isRequired,
      })
      .select(SELECT_COLUMNS)
      .single();

    if (insertError) return { ok: false as const, error: writeErrorMessage(insertError.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.devRules);
    if (data) {
      setRules((prev) => [...prev, mapRow(data as DbRow)].sort((a, b) => a.sortIndex - b.sortIndex || a.slug.localeCompare(b.slug)));
    }
    return { ok: true as const };
  }, [rules]);

  const updateRule = useCallback(async (id: string, draft: DevRuleDraft) => {
    const value = normalizeDevRuleDraft(draft);
    const problem = validateDevRuleDraft(value);
    if (problem) return { ok: false as const, error: problem };

    const { data, error: updateError } = await supabase
      .from(TABLE)
      .update({
        type: value.type,
        scope: value.scope,
        title: value.title,
        body: value.body,
        how_to: value.howTo,
        source_name: value.sourceName,
        source_url: value.sourceUrl,
        is_required: value.isRequired,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select(SELECT_COLUMNS)
      .single();

    if (updateError) return { ok: false as const, error: writeErrorMessage(updateError.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.devRules);
    if (data) {
      const next = mapRow(data as DbRow);
      setRules((prev) => prev.map((rule) => (rule.id === id ? next : rule)));
    }
    return { ok: true as const };
  }, []);

  const deleteRule = useCallback(async (id: string) => {
    const { error: deleteError } = await supabase.from(TABLE).delete().eq('id', id);
    if (deleteError) return { ok: false as const, error: writeErrorMessage(deleteError.message) };
    invalidateCachedQuery(QUERY_CACHE_KEYS.devRules);
    setRules((prev) => prev.filter((rule) => rule.id !== id));
    return { ok: true as const };
  }, []);

  return { rules, loading, error, canWrite, refresh, addRule, updateRule, deleteRule };
}
