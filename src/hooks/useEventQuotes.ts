/**
 * BWL 活動報價 · 資料層
 *
 * 讀寫直接走 supabase-js（RLS），高頻表單儲存不繞 Edge Function。
 * 資料表未建立時 missingSchema=true，頁面顯示「功能尚未啟用」而非白屏。
 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  eventQuoteFromRow,
  eventQuoteToRow,
  normalizeEventQuote,
} from '@/lib/eventQuote';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import type { EventQuote, EventQuoteRow } from '@/types/eventQuote';

const COLUMNS =
  'id,customer_name,phone,quote_date,pm,title,event_date,event_venue,currency,payload,status,created_at,updated_at';
const LIST_LIMIT = 200;

export function useEventQuotes() {
  const [quotes, setQuotes] = useState<EventQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from('event_quotes')
      .select(COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(LIST_LIMIT);

    if (queryError) {
      const info = quoteToolErrorMessage(queryError);
      setMissingSchema(info.missingSchema);
      setError(info.missingSchema ? null : info.message);
      setQuotes([]);
    } else {
      setMissingSchema(false);
      setQuotes(((data || []) as EventQuoteRow[]).map(eventQuoteFromRow));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const fail = useCallback((rawError: unknown): never => {
    const info = quoteToolErrorMessage(rawError);
    if (info.missingSchema) setMissingSchema(true);
    throw new Error(info.message);
  }, []);

  const createQuote = useCallback(
    async (input: EventQuote): Promise<EventQuote> => {
      const { data, error: insertError } = await supabase
        .from('event_quotes')
        .insert(eventQuoteToRow(input))
        .select(COLUMNS)
        .single();
      if (insertError || !data) return fail(insertError || new Error('新增報價單失敗'));
      const saved = eventQuoteFromRow(data as EventQuoteRow);
      setQuotes((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [fail],
  );

  const updateQuote = useCallback(
    async (input: EventQuote): Promise<EventQuote> => {
      if (!input.id) throw new Error('缺少報價單 ID，無法更新');
      const { data, error: updateError } = await supabase
        .from('event_quotes')
        .update(eventQuoteToRow(input))
        .eq('id', input.id)
        .select(COLUMNS)
        .single();
      if (updateError || !data) return fail(updateError || new Error('更新報價單失敗'));
      const saved = eventQuoteFromRow(data as EventQuoteRow);
      setQuotes((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [fail],
  );

  const deleteQuote = useCallback(
    async (id: string): Promise<void> => {
      const { error: deleteError } = await supabase
        .from('event_quotes')
        .delete()
        .eq('id', id);
      if (deleteError) fail(deleteError);
      setQuotes((prev) => prev.filter((item) => item.id !== id));
    },
    [fail],
  );

  const duplicateQuote = useCallback(
    async (source: EventQuote): Promise<EventQuote> => {
      const copy = normalizeEventQuote({
        ...source,
        id: undefined,
        created_at: undefined,
        updated_at: undefined,
        title: `${source.title || '未命名報價'}（副本）`,
      });
      return createQuote(copy);
    },
    [createQuote],
  );

  return {
    quotes,
    loading,
    missingSchema,
    error,
    reload: load,
    createQuote,
    updateQuote,
    deleteQuote,
    duplicateQuote,
  };
}
