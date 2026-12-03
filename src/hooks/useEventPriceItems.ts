/** 報價工具共用價目表 · 資料層（scope 區分活動／開發） */

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import type { PriceItem, QuoteResourceScope } from '@/types/quoteResources';

const COLUMNS = 'id,scope,category,name,description,price,cost,sort_order,created_at,updated_at';
const LIST_LIMIT = 500;

export type PriceItemInput = Omit<
  PriceItem,
  'id' | 'scope' | 'created_at' | 'updated_at'
> & {
  id?: string;
  scope?: QuoteResourceScope;
};

export function useEventPriceItems(scope: QuoteResourceScope = 'event') {
  const [items, setItems] = useState<PriceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: queryError } = await supabase
      .from('quote_price_items')
      .select(COLUMNS)
      .eq('scope', scope)
      .order('category', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(LIST_LIMIT);

    if (queryError) {
      const info = quoteToolErrorMessage(queryError);
      setMissingSchema(info.missingSchema);
      setError(info.missingSchema ? null : info.message);
      setItems([]);
    } else {
      setMissingSchema(false);
      setItems(((data || []) as unknown as PriceItem[]).map(normalizePriceItem));
    }
    setLoading(false);
  }, [scope]);

  useEffect(() => {
    void load();
  }, [load]);

  const fail = useCallback((rawError: unknown): never => {
    const info = quoteToolErrorMessage(rawError);
    if (info.missingSchema) setMissingSchema(true);
    throw new Error(info.message);
  }, []);

  const saveItem = useCallback(
    async (input: PriceItemInput): Promise<PriceItem> => {
      const row = {
        scope: input.scope || scope,
        category: input.category.trim(),
        name: input.name.trim(),
        description: input.description || '',
        price: toAmount(input.price),
        cost: input.cost === null || input.cost === undefined ? null : toAmount(input.cost),
        sort_order: Number(input.sort_order) || 0,
      };
      if (!row.category || !row.name) throw new Error('分類及名稱不可空白');

      const query = input.id
        ? supabase.from('quote_price_items').update(row).eq('id', input.id)
        : supabase.from('quote_price_items').insert(row);
      const { data, error: saveError } = await query.select(COLUMNS).single();
      if (saveError || !data) return fail(saveError || new Error('儲存價目項目失敗'));

      const saved = normalizePriceItem(data as unknown as PriceItem);
      setItems((prev) => {
        const next = input.id
          ? prev.map((item) => (item.id === saved.id ? saved : item))
          : [...prev, saved];
        return sortItems(next);
      });
      return saved;
    },
    [fail, scope],
  );

  const deleteItem = useCallback(
    async (id: string): Promise<void> => {
      const { error: deleteError } = await supabase
        .from('quote_price_items')
        .delete()
        .eq('id', id);
      if (deleteError) fail(deleteError);
      setItems((prev) => prev.filter((item) => item.id !== id));
    },
    [fail],
  );

  return { items, loading, missingSchema, error, reload: load, saveItem, deleteItem };
}

function toAmount(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function normalizePriceItem(row: PriceItem): PriceItem {
  return {
    id: String(row.id),
    scope: row.scope === 'web' ? 'web' : 'event',
    category: String(row.category || ''),
    name: String(row.name || ''),
    description: String(row.description || ''),
    price: toAmount(row.price),
    cost: row.cost === null || row.cost === undefined ? null : toAmount(row.cost),
    sort_order: Number(row.sort_order) || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function sortItems(items: PriceItem[]): PriceItem[] {
  return [...items].sort((a, b) => {
    const byCategory = a.category.localeCompare(b.category, 'zh-Hant');
    if (byCategory !== 0) return byCategory;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return String(a.created_at || '').localeCompare(String(b.created_at || ''));
  });
}
