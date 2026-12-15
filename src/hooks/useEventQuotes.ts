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
import { isMissingQuoteColumn, legacyEventWrite } from '@/lib/quoteEsignApi';
import { requireQuoteProjectId } from '@/lib/quoteProjectGuard';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import type { EventQuote, EventQuoteRow } from '@/types/eventQuote';

const COLUMNS =
  'id,customer_name,phone,quote_date,pm,title,event_date,event_venue,currency,payload,status,created_at,updated_at';
const FULL_COLUMNS =
  `${COLUMNS},version,supersedes_id,project_id,invoice_no,receipt_no,invoice_trigger,declined_reason,quote_no`;
const LIST_LIMIT = 200;

export function useEventQuotes() {
  const [quotes, setQuotes] = useState<EventQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let { data, error: queryError } = await supabase
      .from('event_quotes')
      .select(FULL_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(LIST_LIMIT);
    if (queryError && isMissingQuoteColumn(queryError)) {
      const fallback = await supabase
        .from('event_quotes')
        .select(COLUMNS)
        .order('updated_at', { ascending: false })
        .limit(LIST_LIMIT);
      data = fallback.data as typeof data;
      queryError = fallback.error;
    }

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
      const projectId = requireQuoteProjectId(input.project_id);
      const row = { ...eventQuoteToRow(input), project_id: projectId };
      let inserted = await supabase.from('event_quotes').insert(row).select(FULL_COLUMNS).single();
      if (inserted.error && isMissingQuoteColumn(inserted.error)) {
        inserted = await supabase.from('event_quotes').insert(legacyEventWrite(row)).select(COLUMNS).single() as typeof inserted;
      }
      const { data, error: insertError } = inserted;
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
      const projectId = requireQuoteProjectId(input.project_id);
      const row = { ...eventQuoteToRow(input), project_id: projectId };
      let updated = await supabase.from('event_quotes').update(row).eq('id', input.id).select(FULL_COLUMNS).single();
      if (updated.error && isMissingQuoteColumn(updated.error)) {
        updated = await supabase
          .from('event_quotes')
          .update(legacyEventWrite(row))
          .eq('id', input.id)
          .select(COLUMNS)
          .single() as typeof updated;
      }
      const { data, error: updateError } = updated;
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
    async (source: EventQuote, targetProjectId: string): Promise<EventQuote> => {
      const projectId = requireQuoteProjectId(targetProjectId);
      const copy = normalizeEventQuote({
        ...source,
        id: undefined,
        created_at: undefined,
        updated_at: undefined,
        status: 'draft',
        title: `${source.title || '未命名報價'}（副本）`,
      });
      return createQuote({
        ...copy,
        version: 1,
        supersedes_id: null,
        project_id: projectId,
        invoice_no: null,
        receipt_no: null,
        declined_reason: null,
        quote_no: null,
      });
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
