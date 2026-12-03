/** BWT 開發報價 · 資料層 */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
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
const LIST_LIMIT = 200;

export function useWebQuotes() {
  const [quotes, setQuotes] = useState<WebQuote[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from('web_quotes')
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
      const { data, error: insertError } = await supabase
        .from('web_quotes')
        .insert(webQuoteToRow(input))
        .select(COLUMNS)
        .single();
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
      const { data, error: updateError } = await supabase
        .from('web_quotes')
        .update(webQuoteToRow(input))
        .eq('id', input.id)
        .select(COLUMNS)
        .single();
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
