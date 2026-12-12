/**
 * Pitching 名下的關聯報價。
 *
 * 關聯鍵是報價表的 project_id → quotation_client_project.id（Pitching 與 Project
 * 共用同一張表）。報價分 event_quotes / web_quotes 兩表，這裡一次抓齊，按
 * project_id 聚合成列表要用的張數、最新狀態、有效金額，以及每張報價的明細。
 *
 * 主要報價（Primary Quote）由 Pitching 的 primary_quote_kind / primary_quote_id
 * 指定；未指定或指向已刪除的報價時，回落最新更新的一筆。
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { roundMoney, toHkd } from '@/lib/currency';
import {
  countsTowardQuoteRevenue,
  normalizeQuoteStatus,
  syncLineFromStoredQuote,
  quoteCurrencyToSystem,
  type QuoteKind,
  type QuoteStatus,
} from '@/lib/quoteEsign';
import { isAbortError } from '@/lib/queryCache';

const IN_CHUNK = 200;

/** 主要報價指標；兩欄一起有值。 */
export type PrimaryQuoteRef = { kind: QuoteKind; id: string } | null;

/** 單張報價的明細，供 Pitching 的報價清單與主要報價切換使用。 */
export type PitchingQuoteDetail = {
  id: string;
  kind: QuoteKind;
  status: QuoteStatus;
  quoteNo: string;
  title: string;
  /** 一次性金額，已換算成 HKD。 */
  amount: number;
  updatedAt: string;
  isPrimary: boolean;
  /** 已簽署／雙方完成。 */
  signed: boolean;
};

export type PitchingQuoteSummary = {
  /** 名下報價總數（含已作廢與已取代）。 */
  count: number;
  /** 仍具參考價值的張數（排除 voided / superseded）。 */
  activeCount: number;
  /** 已簽署／雙方完成的報價金額，換算成 HKD。 */
  signedAmount: number;
  latestStatus: QuoteStatus | null;
  latestKind: QuoteKind | null;
  latestQuoteId: string | null;
  latestQuoteNo: string;
  latestUpdatedAt: string | null;
  /** 每張報價，按更新時間新到舊。 */
  quotes: PitchingQuoteDetail[];
  /** 主要報價；沒有任何報價時為 null。 */
  primary: PitchingQuoteDetail | null;
};

export const EMPTY_PITCHING_QUOTE_SUMMARY: PitchingQuoteSummary = {
  count: 0,
  activeCount: 0,
  signedAmount: 0,
  latestStatus: null,
  latestKind: null,
  latestQuoteId: null,
  latestQuoteNo: '',
  latestUpdatedAt: null,
  quotes: [],
  primary: null,
};

type QuoteRow = {
  id: string;
  status?: string | null;
  version?: number | null;
  payload?: unknown;
  updated_at?: string | null;
  quote_no?: string | null;
  no?: string | null;
  title?: string | null;
  total?: number | string | null;
  monthly?: number | string | null;
  currency?: string | null;
  quote_date?: string | null;
  project_id?: string | null;
};

function titleOf(kind: QuoteKind, row: QuoteRow): string {
  if (kind === 'event') return (row.title || '').trim();
  const payload = (row.payload || {}) as { form?: { title?: unknown } };
  const formTitle = typeof payload.form?.title === 'string' ? payload.form.title.trim() : '';
  return formTitle || (row.no || '').trim();
}

/** 把一張報價折成明細；金額與 `usePitchingQuoteSummary` 的聚合口徑一致。 */
function toDetail(kind: QuoteKind, row: QuoteRow): PitchingQuoteDetail {
  const status = normalizeQuoteStatus(row.status);
  const line = syncLineFromStoredQuote({
    id: row.id,
    kind,
    status,
    version: row.version,
    currency: row.currency,
    quote_no: row.quote_no,
    no: row.no,
    total: row.total,
    monthly: row.monthly,
    payload: row.payload,
  });
  return {
    id: row.id,
    kind,
    status,
    quoteNo: (row.quote_no || row.no || '').trim(),
    title: titleOf(kind, row),
    amount: roundMoney(toHkd(line.oneOff, quoteCurrencyToSystem(line.currency))),
    updatedAt: row.updated_at || '',
    isPrimary: false,
    signed: countsTowardQuoteRevenue(status),
  };
}

/** 在報價清單裡選主要報價：指定的存在就用它，否則取最新更新的一筆。 */
export function pickPrimaryQuote(
  quotes: readonly PitchingQuoteDetail[],
  primary?: PrimaryQuoteRef,
): PitchingQuoteDetail | null {
  if (!quotes.length) return null;
  if (primary?.id) {
    const matched = quotes.find((quote) => quote.kind === primary.kind && quote.id === primary.id);
    if (matched) return matched;
  }
  return quotes[0] ?? null;
}

export function summarizeQuoteRows(
  events: Array<QuoteRow & { project_id?: string | null }>,
  webs: Array<QuoteRow & { project_id?: string | null }>,
  primaryByProject: Record<string, PrimaryQuoteRef> = {},
): Record<string, PitchingQuoteSummary> {
  const buckets = new Map<string, PitchingQuoteDetail[]>();
  const push = (kind: QuoteKind, row: QuoteRow & { project_id?: string | null }) => {
    const projectId = (row.project_id || '').trim();
    if (!projectId) return;
    const list = buckets.get(projectId) ?? [];
    list.push(toDetail(kind, row));
    buckets.set(projectId, list);
  };
  events.forEach((row) => push('event', row));
  webs.forEach((row) => push('web', row));

  const result: Record<string, PitchingQuoteSummary> = {};
  for (const [projectId, details] of buckets) {
    const quotes = [...details].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const primary = pickPrimaryQuote(quotes, primaryByProject[projectId]);
    if (primary) {
      const index = quotes.findIndex((q) => q.id === primary.id && q.kind === primary.kind);
      if (index !== -1) quotes[index] = { ...quotes[index], isPrimary: true };
    }

    let activeCount = 0;
    let signedAmount = 0;
    for (const quote of quotes) {
      if (quote.status !== 'voided' && quote.status !== 'superseded') activeCount += 1;
      if (quote.signed) signedAmount = roundMoney(signedAmount + quote.amount);
    }

    const latest = quotes[0] ?? null;
    result[projectId] = {
      count: quotes.length,
      activeCount,
      signedAmount,
      latestStatus: latest?.status ?? null,
      latestKind: latest?.kind ?? null,
      latestQuoteId: latest?.id ?? null,
      latestQuoteNo: latest?.quoteNo ?? '',
      latestUpdatedAt: latest?.updatedAt ?? null,
      quotes,
      primary: primary ? { ...primary, isPrimary: true } : null,
    };
  }
  return result;
}

async function fetchSummaries(
  projectIds: string[],
  primaryByProject: Record<string, PrimaryQuoteRef>,
): Promise<Record<string, PitchingQuoteSummary>> {
  const ids = [...new Set(projectIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) return {};
  const events: Array<QuoteRow & { project_id?: string | null }> = [];
  const webs: Array<QuoteRow & { project_id?: string | null }> = [];
  for (let index = 0; index < ids.length; index += IN_CHUNK) {
    const chunk = ids.slice(index, index + IN_CHUNK);
    const [eventRes, webRes] = await Promise.all([
      supabase
        .from('event_quotes')
        .select('id,project_id,status,version,quote_no,title,currency,payload,updated_at')
        .in('project_id', chunk),
      supabase
        .from('web_quotes')
        .select('id,project_id,status,version,no,total,monthly,payload,updated_at')
        .in('project_id', chunk),
    ]);
    if (eventRes.error) throw new Error(eventRes.error.message);
    if (webRes.error) throw new Error(webRes.error.message);
    events.push(...((eventRes.data || []) as Array<QuoteRow & { project_id?: string | null }>));
    webs.push(...((webRes.data || []) as Array<QuoteRow & { project_id?: string | null }>));
  }
  return summarizeQuoteRows(events, webs, primaryByProject);
}

/**
 * 一次載入多筆 Pitching 的報價摘要。
 * `primaryByProject` 改變時（切換主要報價）會重算 isPrimary 與 primary。
 */
export function usePitchingQuoteSummary(
  projectIds: string[] | undefined,
  primaryByProject: Record<string, PrimaryQuoteRef> = {},
) {
  const key = useMemo(() => (projectIds ?? []).join('|'), [projectIds]);
  const primaryKey = useMemo(
    () =>
      Object.keys(primaryByProject)
        .sort()
        .map((id) => `${id}:${primaryByProject[id]?.kind ?? ''}:${primaryByProject[id]?.id ?? ''}`)
        .join(';'),
    [primaryByProject],
  );
  const [summary, setSummary] = useState<Record<string, PitchingQuoteSummary>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ids = key ? key.split('|') : [];
    if (!ids.length) {
      setSummary({});
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchSummaries(ids, primaryByProject)
      .then((next) => {
        if (cancelled) return;
        setSummary(next);
        setError(null);
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        setError(err instanceof Error ? err.message : String(err));
        setSummary({});
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // primaryByProject 由 primaryKey 表達，避免每次 render 的新物件觸發重抓。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, primaryKey]);

  return { summary, loading, error };
}

export function quoteSummaryFor(
  summary: Record<string, PitchingQuoteSummary> | undefined,
  projectId: string | null | undefined,
): PitchingQuoteSummary {
  const id = (projectId || '').trim();
  if (!id || !summary) return EMPTY_PITCHING_QUOTE_SUMMARY;
  return summary[id] ?? EMPTY_PITCHING_QUOTE_SUMMARY;
}

/** 從 Pitching 記錄組出 `primaryByProject`，給 usePitchingQuoteSummary 用。 */
export function primaryQuotesFrom(
  records: ReadonlyArray<{ id: string; primaryQuoteKind?: QuoteKind; primaryQuoteId?: string }>,
): Record<string, PrimaryQuoteRef> {
  const map: Record<string, PrimaryQuoteRef> = {};
  for (const record of records) {
    if (record.primaryQuoteKind && record.primaryQuoteId) {
      map[record.id] = { kind: record.primaryQuoteKind, id: record.primaryQuoteId };
    }
  }
  return map;
}

/** 報價簽署台深連結：#tools-center/quote-esign?open=<kind>:<id>。 */
export function quoteEsignHref(kind: QuoteKind | null, quoteId: string | null): string {
  if (!kind || !quoteId) return '#tools-center/quote-esign';
  return `#tools-center/quote-esign?open=${kind}:${quoteId}`;
}
