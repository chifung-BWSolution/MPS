/**
 * 報價 → Pitching 財務同步（IO）。
 *
 * 觸發點：報價儲存後、報價簽署台狀態變更後、切換主要報價後。
 * 只寫 Pitching 的 estimated_income / estimated_expenses，不改報價內容。
 *
 * 支出處理：`source === 'quote'` 的項整批換成單一條「報價內部成本」，
 * 人工填的支出原樣保留。
 */
import { supabase } from '@/lib/supabase';
import { QUOTATION_CLIENT_PROJECT_TABLE } from '@/lib/resolveProjectHub';
import { fetchEventQuote, fetchWebQuote } from '@/lib/quoteEsignApi';
import {
  eventQuoteFinancials,
  webQuoteFinancials,
  type QuoteFinancials,
} from '@/lib/pitchingQuoteFinancials';
import type { PitchingExpenseItem, PitchingQuoteKind } from '@/data/pitchingData';

export const QUOTE_COST_EXPENSE_ID = 'quote:internal-cost';
const PITCHING_CURRENCY = 'HKD';

export type PitchingQuoteSyncResult =
  | { status: 'skipped'; reason: 'no_pitching' | 'no_quote' | 'no_primary' }
  | {
      status: 'synced';
      kind: PitchingQuoteKind;
      quoteId: string;
      financials: QuoteFinancials;
    };

type PitchingSyncRow = {
  id: string;
  primary_quote_kind: string | null;
  primary_quote_id: string | null;
  estimated_expenses: unknown;
};

function parseExpenses(raw: unknown): PitchingExpenseItem[] {
  if (Array.isArray(raw)) return raw as PitchingExpenseItem[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as PitchingExpenseItem[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function expenseItemsWithQuoteCost(
  existing: PitchingExpenseItem[],
  expense: number,
  kind: PitchingQuoteKind,
  quoteId: string,
): PitchingExpenseItem[] {
  const manual = existing.filter((item) => item.source !== 'quote');
  if (!(expense > 0)) return manual;
  return [
    ...manual,
    {
      id: QUOTE_COST_EXPENSE_ID,
      name: '報價內部成本',
      amount: expense,
      currency: PITCHING_CURRENCY,
      source: 'quote',
      quote_ref: `${kind}:${quoteId}`,
    },
  ];
}

/** 找這筆 Pitching 最新的關聯報價（兩張表比 updated_at）。 */
async function findLatestQuote(
  pitchingId: string,
): Promise<{ kind: PitchingQuoteKind; id: string } | null> {
  const [eventRes, webRes] = await Promise.all([
    supabase
      .from('event_quotes')
      .select('id,updated_at')
      .eq('project_id', pitchingId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('web_quotes')
      .select('id,updated_at')
      .eq('project_id', pitchingId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const candidates: Array<{ kind: PitchingQuoteKind; id: string; updatedAt: string }> = [];
  if (eventRes.data?.id) {
    candidates.push({ kind: 'event', id: eventRes.data.id, updatedAt: eventRes.data.updated_at || '' });
  }
  if (webRes.data?.id) {
    candidates.push({ kind: 'web', id: webRes.data.id, updatedAt: webRes.data.updated_at || '' });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { kind: candidates[0].kind, id: candidates[0].id };
}

async function quoteFinancials(
  kind: PitchingQuoteKind,
  quoteId: string,
): Promise<QuoteFinancials> {
  if (kind === 'event') {
    return eventQuoteFinancials(await fetchEventQuote(quoteId));
  }
  return webQuoteFinancials(await fetchWebQuote(quoteId));
}

/**
 * 把指定報價（或主要報價）的財務數字寫回 Pitching。
 * `explicit` 用於「剛存檔的這張報價」——它可能還不是主要報價，仍要同步。
 */
export async function syncPitchingQuoteFinancials(
  pitchingId: string,
  explicit?: { kind: PitchingQuoteKind; quoteId: string } | null,
): Promise<PitchingQuoteSyncResult> {
  const id = (pitchingId || '').trim();
  if (!id) return { status: 'skipped', reason: 'no_pitching' };

  const { data, error } = await supabase
    .from(QUOTATION_CLIENT_PROJECT_TABLE)
    .select('id,primary_quote_kind,primary_quote_id,estimated_expenses')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) return { status: 'skipped', reason: 'no_pitching' };
  const row = data as unknown as PitchingSyncRow;

  let target: { kind: PitchingQuoteKind; id: string } | null = null;
  if (explicit?.quoteId) {
    target = { kind: explicit.kind, id: explicit.quoteId };
  } else if (
    (row.primary_quote_kind === 'event' || row.primary_quote_kind === 'web') &&
    row.primary_quote_id
  ) {
    target = { kind: row.primary_quote_kind, id: row.primary_quote_id };
  } else {
    target = await findLatestQuote(id);
  }
  if (!target) return { status: 'skipped', reason: 'no_quote' };

  const financials = await quoteFinancials(target.kind, target.id);
  const nextExpenses = expenseItemsWithQuoteCost(
    parseExpenses(row.estimated_expenses),
    financials.expense,
    target.kind,
    target.id,
  );

  const { error: updateError } = await supabase
    .from(QUOTATION_CLIENT_PROJECT_TABLE)
    .update({
      estimated_income: financials.income,
      estimated_expenses: nextExpenses,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (updateError) throw new Error(updateError.message);

  return { status: 'synced', kind: target.kind, quoteId: target.id, financials };
}

/** 切換主要報價：寫指標，再以該張報價回寫財務。 */
export async function setPrimaryQuoteForPitching(
  pitchingId: string,
  kind: PitchingQuoteKind,
  quoteId: string,
): Promise<PitchingQuoteSyncResult> {
  const id = (pitchingId || '').trim();
  if (!id || !kind || !quoteId) return { status: 'skipped', reason: 'no_quote' };

  const { error } = await supabase
    .from(QUOTATION_CLIENT_PROJECT_TABLE)
    .update({
      primary_quote_kind: kind,
      primary_quote_id: quoteId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
  if (error) throw new Error(error.message);

  return syncPitchingQuoteFinancials(id, { kind, quoteId });
}
