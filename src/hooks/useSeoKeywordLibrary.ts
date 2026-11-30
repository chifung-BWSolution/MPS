/**
 * SEO 雷達 · 關鍵字庫資料層
 *
 * 只是把既有的 `useContentKeywords` 包一層，補上「批次刪除」。
 * 刻意不改 content 模組的 hook，避免影響內容自動化。
 *
 * 刪除安全性：
 *   - `seo_keywords` 的 RLS 已允許 authenticated DELETE
 *   - `content_articles.keyword_id` / `content_slots.keyword_id` 都是 ON DELETE SET NULL
 *     → 已生成的文章會保留，只會斷開關聯
 */

import { useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useContentKeywords } from './useContentKeywords';

export interface RemoveKeywordsResult {
  removed: number;
  error: string | null;
}

export function useSeoKeywordLibrary(siteId: string | null) {
  const { refresh, ...rest } = useContentKeywords(siteId);

  const removeKeywords = useCallback(
    async (ids: string[]): Promise<RemoveKeywordsResult> => {
      const unique = [...new Set(ids.map((id) => String(id ?? '').trim()).filter(Boolean))];
      if (unique.length === 0) return { removed: 0, error: null };

      const { data, error } = await supabase
        .from('seo_keywords')
        .delete()
        .in('id', unique)
        .select('id');

      if (error) return { removed: 0, error: error.message };

      await refresh();
      return { removed: (data ?? []).length, error: null };
    },
    [refresh],
  );

  return { ...rest, refresh, removeKeywords };
}
