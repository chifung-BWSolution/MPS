/**
 * Pitching 名下的關聯報價摘要。
 *
 * 關聯鍵是報價表的 project_id → quotation_client_project.id（Pitching 與 Project
 * 共用同一張表）。報價分 event_quotes / web_quotes 兩表，這裡一次抓齊再按
 * project_id 聚合成列表要用的張數、最新狀態與有效金額。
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
};

type QuoteRow = {
  id: string;
  status?: string | null;
  version?: number | null;
  payload?: unknown;
  updated_at?: string | null;
  quote_no?: string | null;
  no?: string | null;
  total?: number | string | null;
  monthly?: number | string | null;
  currency?: string | null;
  quote_date?: string | null;
};

export function summarizeQuoteRows(
  events: Array<QuoteRow & { project_id?: string | null }>,
  webs: Array<QuoteRow & { project_id?: string | null }>,
): Record<string, PitchingQuoteSummary> {
  const buckets = new Map<string, Array<{ kind: QuoteKind; row: QuoteRow }>>();
  const push = (kind: QuoteKind, row: QuoteRow & { project_id?: string | null }) => {
    const projectId = (row.project_id || '').trim();
    if (!projectId) return;
    const list = buckets.get(projectId) ?? [];
    list.push({ kind, row });
    buckets.set(projectId, list);
  };
  events.forEach((row) => push('event', row));
  webs.forEach((row) => push('web', row));

  const result: Record<string, PitchingQuoteSummary> = {};
  for (const [projectId, rows] of buckets) {
    let activeCount = 0;
    let signedAmount = 0;
    let latest: { kind: QuoteKind; row: QuoteRow } | null = null;
    for (const entry of rows) {
      const status = normalizeQuoteStatus(entry.row.status);
      if (status !== 'voided' && status !== 'superseded') activeCount += 1;
      if (countsTowardQuoteRevenue(status)) {
        const line = syncLineFromStoredQuote({
          id: entry.row.id,
          kind: entry.kind,
          status,
          version: entry.row.version,
          currency: entry.row.currency,
          quote_no: entry.row.quote_no,
          no: entry.row.no,
          total: entry.row.total,
          monthly: entry.row.monthly,
          payload: entry.row.payload,
        });
        signedAmount = roundMoney(
          signedAmount + toHkd(line.oneOff, quoteCurrencyToSystem(line.currency)),
        );
      }
      const stamp = entry.row.updated_at || '';
      if (!latest || stamp > (latest.row.updated_at || '')) latest = entry;
    }
    const latestStatus = latest ? normalizeQuoteStatus(latest.row.status) : null;
    result[projectId] = {
      count: rows.length,
      activeCount,
      signedAmount,
      latestStatus,
      latestKind: latest?.kind ?? null,
      latestQuoteId: latest?.row.id ?? null,
      latestQuoteNo: (latest?.row.quote_no || latest?.row.no || '').trim(),
      latestUpdatedAt: latest?.row.updated_at ?? null,
    };
  }
  return result;
}

async function fetchSummaries(projectIds: string[]): Promise<Record<string, PitchingQuoteSummary>> {
  const ids = [...new Set(projectIds.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) return {};
  const events: Array<QuoteRow & { project_id?: string | null }> = [];
  const webs: Array<QuoteRow & { project_id?: string | null }> = [];
  for (let index = 0; index < ids.length; index += IN_CHUNK) {
    const chunk = ids.slice(index, index + IN_CHUNK);
    const [eventRes, webRes] = await Promise.all([
      supabase
        .from('event_quotes')
        .select('id,project_id,status,version,quote_no,currency,payload,updated_at')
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
  return summarizeQuoteRows(events, webs);
}

/** 一次載入多筆 Pitching 的報價摘要；變更列表資料時傳入新的 id 陣列即可重抓。 */
export function usePitchingQuoteSummary(projectIds: string[] | undefined) {
  const key = useMemo(() => (projectIds ?? []).join('|'), [projectIds]);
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
    void fetchSummaries(ids)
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
  }, [key]);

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

/** 報價簽署台深連結：#tools-center/quote-esign?open=<kind>:<id>。 */
export function quoteEsignHref(kind: QuoteKind | null, quoteId: string | null): string {
  if (!kind || !quoteId) return '#tools-center/quote-esign';
  return `#tools-center/quote-esign?open=${kind}:${quoteId}`;
}
