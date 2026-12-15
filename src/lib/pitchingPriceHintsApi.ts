/**
 * 從資料庫撈同類型專案的歷史報價項目，整理成價格區間給 AI 估價參考。
 *
 * 關聯路徑：quotation_client_project.project_types（text[]）→ 報價表 project_id。
 * 讀不到就回空陣列，不讓估價流程因歷史資料缺失而失敗。
 */
import { supabase } from '@/lib/supabase';
import { QUOTATION_CLIENT_PROJECT_TABLE } from '@/lib/resolveProjectHub';
import { buildPriceHints, type PriceHint, type PriceHintSample } from '@/lib/pitchingPriceHints';

const PROJECT_LIMIT = 200;
const QUOTE_LIMIT = 300;

function itemsFromPayload(payload: unknown): Array<{ name?: unknown; category?: unknown; price?: unknown }> {
  if (!payload || typeof payload !== 'object') return [];
  const items = (payload as Record<string, unknown>).items;
  return Array.isArray(items) ? items : [];
}

/** 依項目類型取歷史價格區間；沒有資料或查詢失敗都回空陣列。 */
export async function fetchPriceHintsForProjectType(
  projectTypeRef: string,
  options: { minSamples?: number; maxItems?: number } = {},
): Promise<PriceHint[]> {
  const ref = (projectTypeRef || '').trim();
  if (!ref) return [];

  try {
    const { data: projects, error: projectError } = await supabase
      .from(QUOTATION_CLIENT_PROJECT_TABLE)
      .select('id')
      .contains('project_types', [ref])
      .limit(PROJECT_LIMIT);
    if (projectError) return [];

    const ids = (projects ?? [])
      .map((row) => (row as { id?: string }).id)
      .filter((id): id is string => Boolean(id));
    if (!ids.length) return [];

    const [eventRes, webRes] = await Promise.all([
      supabase
        .from('event_quotes')
        .select('id,payload')
        .in('project_id', ids)
        .limit(QUOTE_LIMIT),
      supabase
        .from('web_quotes')
        .select('id,payload')
        .in('project_id', ids)
        .limit(QUOTE_LIMIT),
    ]);

    const samples: PriceHintSample[] = [];
    for (const row of [...(eventRes.data ?? []), ...(webRes.data ?? [])] as Array<{
      payload?: unknown;
    }>) {
      for (const item of itemsFromPayload(row.payload)) {
        samples.push({
          name: typeof item.name === 'string' ? item.name : String(item.name ?? ''),
          category: typeof item.category === 'string' ? item.category : '',
          price: Number(item.price),
        });
      }
    }

    return buildPriceHints(samples, options);
  } catch {
    return [];
  }
}
