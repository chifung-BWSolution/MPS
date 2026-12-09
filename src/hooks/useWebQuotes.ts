/** BWT 開發報價 · 資料層 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isMissingQuoteColumn, legacyWebWrite } from '@/lib/quoteEsignApi';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import {
  isUniqueViolation,
  normalizeWebQuote,
  webQuoteFromRow,
  webQuoteToRow,
} from '@/lib/webQuoteTemplates';
import type { WebQuote, WebQuoteRow } from '@/types/webQuote';

const COLUMNS =
  'id,no,client,type,total,monthly,quote_date,payload,created_at,updated_at';
const FULL_COLUMNS =
  `${COLUMNS},status,version,supersedes_id,project_id,invoice_no,receipt_no,invoice_trigger,declined_reason`;
const LIST_LIMIT = 200;

export function useWebQuotes() {
  const [quotes, setQuotes] = useState<WebQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    let { data, error: queryError } = await supabase
      .from('web_quotes')
      .select(FULL_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(LIST_LIMIT);
    if (queryError && isMissingQuoteColumn(queryError)) {
      const fallback = await supabase
        .from('web_quotes')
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
      setQuotes(((data || []) as WebQuoteRow[]).map(webQuoteFromRow));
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
    async (input: WebQuote): Promise<WebQuote> => {
      const row = webQuoteToRow(input);
      let inserted = await supabase.from('web_quotes').insert(row).select(FULL_COLUMNS).single();
      if (inserted.error && isMissingQuoteColumn(inserted.error)) {
        inserted = await supabase.from('web_quotes').insert(legacyWebWrite(row)).select(COLUMNS).single() as typeof inserted;
      }
      const { data, error: insertError } = inserted;
      if (insertError && isUniqueViolation(insertError)) {
        const conflict = new Error('報價編號已存在') as Error & { code?: string };
        conflict.code = '23505';
        throw conflict;
      }
      if (insertError || !data) return fail(insertError || new Error('新增報價單失敗'));
      const saved = webQuoteFromRow(data as WebQuoteRow);
      setQuotes((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [fail],
  );

  const updateQuote = useCallback(
    async (input: WebQuote): Promise<WebQuote> => {
      if (!input.id) throw new Error('缺少報價單 ID，無法更新');
      const row = webQuoteToRow(input);
      let updated = await supabase.from('web_quotes').update(row).eq('id', input.id).select(FULL_COLUMNS).single();
      if (updated.error && isMissingQuoteColumn(updated.error)) {
        updated = await supabase.from('web_quotes').update(legacyWebWrite(row)).eq('id', input.id).select(COLUMNS).single() as typeof updated;
      }
      const { data, error: updateError } = updated;
      if (updateError && isUniqueViolation(updateError)) {
        throw new Error('報價編號已存在，請改用其他編號');
      }
      if (updateError || !data) return fail(updateError || new Error('更新報價單失敗'));
      const saved = webQuoteFromRow(data as WebQuoteRow);
      setQuotes((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [fail],
  );

  const deleteQuote = useCallback(
    async (id: string): Promise<void> => {
      const { error: deleteError } = await supabase.from('web_quotes').delete().eq('id', id);
      if (deleteError) fail(deleteError);
      setQuotes((prev) => prev.filter((item) => item.id !== id));
    },
    [fail],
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
  };
}

/** 供 builder 建立新草稿時使用的空白物件（不直接寫入 DB） */
export function draftWebQuote(input: WebQuote): WebQuote {
  return normalizeWebQuote({ ...input, id: undefined });
}
