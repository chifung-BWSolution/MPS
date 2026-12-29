/**
 * 報價簽署台 · 聚合資料層
 *
 * 一次讀齊 event_quotes + web_quotes + quote_shares + quote_comments，
 * 正規化成 `QuoteInboxRow` 後在記憶體分組／篩選（上限各 500 筆）。
 *
 * 部署順序顛倒時（簽署相關表未建立）只有待辦分組降級，報價列表仍可看到；
 * 兩張報價表本身缺失才顯示「功能尚未啟用」。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isMissingQuoteColumn } from '@/lib/quoteEsignApi';
import { isContentSchemaMissing } from '@/lib/contentApi';
import { quoteToolErrorMessage } from '@/lib/quoteToolErrors';
import {
  buildInboxRows,
  quoteRowKey,
  type QuoteInboxAcceptanceRow,
  type QuoteInboxEventRow,
  type QuoteInboxRow,
  type QuoteInboxWebRow,
  type QuoteShareRow,
} from '@/lib/quoteInbox';

const LIST_LIMIT = 500;

const EVENT_COLUMNS =
  'id,customer_name,title,quote_date,currency,payload,status,version,project_id,invoice_no,receipt_no,quote_no,updated_at';
const EVENT_LEGACY_COLUMNS = 'id,customer_name,title,quote_date,currency,payload,status,updated_at';

const WEB_COLUMNS =
  'id,no,client,type,total,monthly,quote_date,payload,status,version,project_id,invoice_no,receipt_no,updated_at';
const WEB_LEGACY_COLUMNS = 'id,no,client,type,total,monthly,quote_date,payload,updated_at';

const ACCEPTANCE_COLUMNS =
  'id,acceptance_no,client,title,delivery_date,show_amount,payload,status,version,project_id,updated_at';

const SHARE_COLUMNS = 'quote_kind,quote_id,token,expires_at,revoked_at,view_count,customer_email,created_at';

interface QueryLike<T> {
  data: T[] | null;
  error: unknown;
  /** 用了舊欄位清單：生命週期欄位尚未建立。 */
  legacy: boolean;
}

async function loadRows<T>(
  table: string,
  columns: string,
  legacyColumns: string,
): Promise<QueryLike<T>> {
  let result = await supabase
    .from(table)
    .select(columns)
    .order('updated_at', { ascending: false })
    .limit(LIST_LIMIT);
  let legacy = false;
  if (result.error && isMissingQuoteColumn(result.error)) {
    legacy = true;
    result = await supabase
      .from(table)
      .select(legacyColumns)
      .order('updated_at', { ascending: false })
      .limit(LIST_LIMIT);
  }
  return { data: (result.data ?? null) as T[] | null, error: result.error, legacy };
}

export interface QuoteInboxState {
  rows: QuoteInboxRow[];
  loading: boolean;
  error: string | null;
  /** 報價資料表尚未建立（整頁降級） */
  missingSchema: boolean;
  /** quote_comments 尚未建立（未讀留言數缺失，其他功能正常） */
  signingTablesMissing: boolean;
  reload: () => Promise<void>;
  /** 詳情抽屜已把客戶留言標為已讀：只清掉該列未讀數，不重抓整份清單。 */
  clearUnread: (kind: QuoteInboxRow['kind'], id: string) => void;
  lastLoadedAt: string | null;
}

export function useQuoteInbox(options: { enabled?: boolean } = {}): QuoteInboxState {
  const enabled = options.enabled !== false;
  const [rows, setRows] = useState<QuoteInboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [signingTablesMissing, setSigningTablesMissing] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<string | null>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const alive = () => seq === loadSeq.current;
    if (!enabled) {
      setRows([]);
      setError(null);
      setMissingSchema(false);
      setSigningTablesMissing(false);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const [events, webs] = await Promise.all([
      loadRows<QuoteInboxEventRow>('event_quotes', EVENT_COLUMNS, EVENT_LEGACY_COLUMNS),
      loadRows<QuoteInboxWebRow>('web_quotes', WEB_COLUMNS, WEB_LEGACY_COLUMNS),
    ]);
    if (!alive()) return;

    if (events.error || webs.error) {
      const first = events.error ?? webs.error;
      const info = quoteToolErrorMessage(first);
      const schemaMissing = isContentSchemaMissing(first);
      setMissingSchema(schemaMissing);
      setError(schemaMissing ? null : info.message);
      setRows([]);
      setLoading(false);
      return;
    }

    // 生命週期欄位未建立時，status/version/發票號都是舊值或不存在；
    // 與其顯示一堆假「草稿」，跟報價工具一樣直接降級成「功能尚未啟用」。
    if (events.legacy || webs.legacy) {
      setMissingSchema(true);
      setSigningTablesMissing(false);
      setError(null);
      setRows([]);
      setLoading(false);
      return;
    }

    // 驗收單表可能在 migration 部署前不存在：降級為不顯示驗收單，不影響原有報價待辦。
    const acceptances = await loadRows<QuoteInboxAcceptanceRow>(
      'project_acceptances',
      ACCEPTANCE_COLUMNS,
      ACCEPTANCE_COLUMNS,
    );
    if (!alive()) return;
    const acceptanceError =
      acceptances.error && !isContentSchemaMissing(acceptances.error)
        ? quoteToolErrorMessage(acceptances.error).message
        : null;
    const acceptanceRows = acceptances.error ? [] : (acceptances.data ?? []);

    const [sharesResult, unreadResult] = await Promise.all([
      supabase
        .from('quote_shares')
        .select(SHARE_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(2000),
      supabase
        .from('quote_comments')
        .select('quote_kind,quote_id')
        .eq('author_side', 'customer')
        .is('read_at', null)
        .limit(2000),
    ]);
    if (!alive()) return;

    // 沒有 quote_shares 就沒有連結、逾期判斷同詳情抽屜（staff_context 也會失敗），
    // 整個工具直接降級；只有 quote_comments 缺失時，仍可看報價，只是少了未讀數。
    if (sharesResult.error && isContentSchemaMissing(sharesResult.error)) {
      setMissingSchema(true);
      setSigningTablesMissing(false);
      setError(null);
      setRows([]);
      setLoading(false);
      return;
    }

    setSigningTablesMissing(Boolean(unreadResult.error && isContentSchemaMissing(unreadResult.error)));

    const unreadCounts: Record<string, number> = {};
    for (const comment of (unreadResult.data ?? []) as Array<{ quote_kind: string; quote_id: string }>) {
      if (comment.quote_kind !== 'event' && comment.quote_kind !== 'web' && comment.quote_kind !== 'acceptance') continue;
      const key = quoteRowKey(comment.quote_kind, comment.quote_id);
      unreadCounts[key] = (unreadCounts[key] || 0) + 1;
    }

    setMissingSchema(false);
    setError(acceptanceError);
    setRows(
      buildInboxRows({
        events: events.data ?? [],
        webs: webs.data ?? [],
        acceptances: acceptanceRows,
        shares: (sharesResult.data ?? []) as QuoteShareRow[],
        unreadCounts,
      }),
    );
    setLastLoadedAt(new Date().toISOString());
    setLoading(false);
  }, [enabled]);

  const clearUnread = useCallback((kind: QuoteInboxRow['kind'], id: string) => {
    setRows((prev) => {
      let changed = false;
      const next = prev.map((row) => {
        if (row.kind !== kind || row.id !== id || row.unreadComments === 0) return row;
        changed = true;
        return { ...row, unreadComments: 0 };
      });
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    rows,
    loading,
    error,
    missingSchema,
    signingTablesMissing,
    reload: load,
    clearUnread,
    lastLoadedAt,
  };
}
