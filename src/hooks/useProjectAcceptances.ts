/**
 * 開發項目驗收單 · 資料存取（Supabase）
 *
 * 依 projectId 查詢列表，提供建立／更新／刪除草稿，以及「主要報價單 → 驗收單」同步來源查詢。
 * 來源優先序：
 *   1. quotation_client_project.primary_quote_id（僅當主要報價 kind = web）
 *   2. 該 Project 最新一張已簽署（customer_signed / completed）或最新的 web_quotes
 *   3. 從未開過線上報價單 → fetchPitchingQuotePrefill(projectId) 帶入 Pitching 與客戶主檔
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isContentSchemaMissing } from '@/lib/contentApi';
import { isAbortError } from '@/lib/queryCache';
import { isUniqueViolation, webQuoteFromRow } from '@/lib/webQuoteTemplates';
import { countsTowardQuoteRevenue, normalizeQuoteStatus } from '@/lib/quoteEsign';
import type { WebQuote, WebQuoteRow } from '@/types/webQuote';
import type { PitchingQuotePrefill } from '@/lib/pitchingQuoteHandoff';
import {
  buildAcceptanceFromProject,
  buildAcceptanceFromWebQuote,
  normalizeAcceptanceRow,
  suggestAcceptanceNo,
  type AcceptanceClientRecord,
  type AcceptanceProjectPrefill,
} from '@/lib/projectAcceptance';
import type { ProjectAcceptance, ProjectAcceptanceForm, ProjectAcceptanceRow } from '@/types/projectAcceptance';

const TABLE = 'project_acceptances';
const LIST_LIMIT = 200;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : (error as { message?: string })?.message || '操作失敗';
}

async function fetchAcceptancesForProject(projectId: string): Promise<ProjectAcceptance[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select('*')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw error;
  return ((data || []) as unknown as ProjectAcceptanceRow[]).map(normalizeAcceptanceRow);
}

/** 同專案已用過的驗收單編號（僅取編號欄，供新建時建議下一個序號）。 */
export async function fetchProjectAcceptanceNos(projectId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from(TABLE)
    .select('acceptance_no')
    .eq('project_id', projectId)
    .limit(500);
  if (error) return [];
  return ((data || []) as Array<{ acceptance_no?: string | null }>)
    .map((row) => row.acceptance_no || '')
    .filter(Boolean);
}

/** 單筆驗收單（開啟既有驗收單或建立新版本後重讀）。 */
export async function fetchProjectAcceptance(id: string): Promise<ProjectAcceptance> {
  const { data, error } = await supabase.from(TABLE).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message || '找不到驗收單');
  if (!data) throw new Error('找不到驗收單');
  return normalizeAcceptanceRow(data as unknown as ProjectAcceptanceRow);
}

export interface AcceptanceSyncSource {
  form: ProjectAcceptanceForm;
  sourceQuoteId: string | null;
  /** quote = 主要／最新已簽或最新 web_quotes；project = Pitching fallback。 */
  origin: 'quote' | 'project';
}

async function loadProjectRow(projectId: string): Promise<{
  primaryKind: string | null;
  primaryId: string | null;
  displayName: string;
  handoverDate: string | null;
  clientId: string | null;
}> {
  const { data } = await supabase
    .from('quotation_client_project')
    .select('id,primary_quote_kind,primary_quote_id,display_name,handover_date,client_id')
    .eq('id', projectId)
    .maybeSingle();
  const row = (data || {}) as {
    primary_quote_kind?: string | null;
    primary_quote_id?: string | null;
    display_name?: string | null;
    handover_date?: string | null;
    client_id?: string | null;
  };
  return {
    primaryKind: row.primary_quote_kind ?? null,
    primaryId: row.primary_quote_id ?? null,
    displayName: (row.display_name || '').trim(),
    handoverDate: (row.handover_date || '').trim().slice(0, 10) || null,
    clientId: (row.client_id || '').trim() || null,
  };
}

/** 客戶主檔（純公司名、聯絡人、聯絡方式）；沒有 client_id 或查不到時回 null。 */
async function loadClientRecord(clientId: string | null): Promise<AcceptanceClientRecord | null> {
  if (!clientId) return null;
  const { data, error } = await supabase
    .from('quotation_client_list')
    .select('company_name_zh,company_name_en,contact_person,phone,email')
    .eq('id', clientId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as AcceptanceClientRecord;
}

/**
 * 查詢來源主要報價單：主要報價（web）優先；否則最新已簽署／最新的 web_quotes。
 * 沒有線上報價單時回 null（呼叫端退回 Pitching prefill）。
 */
export async function fetchAcceptanceSourceQuote(projectId: string): Promise<WebQuote | null> {
  const project = await loadProjectRow(projectId);
  if (project.primaryKind === 'web' && project.primaryId) {
    const { data, error } = await supabase
      .from('web_quotes')
      .select('*')
      .eq('id', project.primaryId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (!error && data) return webQuoteFromRow(data as unknown as WebQuoteRow);
  }
  const { data, error } = await supabase
    .from('web_quotes')
    .select('*')
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error || !data?.length) return null;
  const rows = (data as unknown as WebQuoteRow[]).map((row) => ({
    row,
    quote: webQuoteFromRow(row),
  }));
  const signed = rows.find((item) => countsTowardQuoteRevenue(normalizeQuoteStatus(item.row.status)));
  return (signed || rows[0]).quote;
}

/** 給定專案與編號，組出新建或重新同步用的表單（同步欄位不含既有驗收單獨有設定）。 */
export async function fetchAcceptanceSyncSource(
  projectId: string,
  acceptanceNo: string,
  options: { deliveryDate?: string; warrantyStartDate?: string } = {},
): Promise<AcceptanceSyncSource> {
  const project = await loadProjectRow(projectId);
  const clientRecord = await loadClientRecord(project.clientId);
  const deliveryDate = options.deliveryDate || project.handoverDate || undefined;
  const quote = await fetchAcceptanceSourceQuote(projectId);
  if (quote) {
    return {
      form: buildAcceptanceFromWebQuote(quote, {
        acceptanceNo,
        ...options,
        deliveryDate,
        clientRecord,
      }),
      sourceQuoteId: quote.id ?? null,
      origin: 'quote',
    };
  }
  let prefill: PitchingQuotePrefill | null = null;
  try {
    const { fetchPitchingQuotePrefill } = await import('@/lib/quotePrefillFromPitching');
    prefill = await fetchPitchingQuotePrefill(projectId);
  } catch {
    prefill = null;
  }
  const source: AcceptanceProjectPrefill = prefill
    ? {
        ...prefill,
        companyName: prefill.companyName || clientRecord?.company_name_zh || clientRecord?.company_name_en || '',
        contactName: prefill.contactName || clientRecord?.contact_person || '',
        phone: prefill.phone || clientRecord?.phone || '',
        email: prefill.email || clientRecord?.email || '',
      }
    : {
        title: project.displayName,
        companyName: clientRecord?.company_name_zh || clientRecord?.company_name_en || '',
        contactName: clientRecord?.contact_person || '',
        phone: clientRecord?.phone || '',
        email: clientRecord?.email || '',
        items: [],
      };
  return {
    form: buildAcceptanceFromProject(source, { acceptanceNo, ...options, deliveryDate }),
    sourceQuoteId: null,
    origin: 'project',
  };
}

function toRowFields(form: ProjectAcceptanceForm) {
  return {
    acceptance_no: form.no.trim(),
    source_quote_no: form.sourceQuoteNo.trim() || null,
    client: form.client,
    title: form.title,
    delivery_date: form.deliveryDate || null,
    show_amount: form.showAmount === true,
    payload: form,
  };
}

export function useProjectAcceptances(projectId: string | null | undefined, reloadKey?: number) {
  const [acceptances, setAcceptances] = useState<ProjectAcceptance[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingSchema, setMissingSchema] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    const id = (projectId || '').trim();
    if (!id) {
      setAcceptances([]);
      setLoading(false);
      setError(null);
      setMissingSchema(false);
      return;
    }
    setLoading(true);
    try {
      // 頁面切換或 REST GET 逾時會由 supabaseBoundedFetch 主動 abort；
      // 這類 AbortError 不是資料錯誤，重試一次後才顯示友善的超時訊息。
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const rows = await fetchAcceptancesForProject(id);
          if (seq !== seqRef.current) return;
          setAcceptances(rows);
          setMissingSchema(false);
          setError(null);
          return;
        } catch (err) {
          if (seq !== seqRef.current) return;
          if (isAbortError(err)) {
            if (attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 350));
              if (seq !== seqRef.current) return;
              continue;
            }
            setMissingSchema(false);
            setError('載入逾時，請稍後重試');
            return;
          }
          if (isContentSchemaMissing(err)) {
            setMissingSchema(true);
            setError(null);
          } else {
            setError(errorMessage(err));
          }
          setAcceptances([]);
          return;
        }
      }
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
    return () => {
      // 元件卸載或重新載入時令舊請求的結果失效。
      seqRef.current += 1;
    };
  }, [load, reloadKey]);

  const createAcceptance = useCallback(
    async (
      form: ProjectAcceptanceForm,
      targetProjectId: string,
      sourceQuoteId: string | null = null,
    ): Promise<ProjectAcceptance> => {
      const project = targetProjectId.trim();
      if (!project) throw new Error('驗收單必須關聯客戶項目');
      if (!form.no.trim()) throw new Error('請填寫驗收單編號');
      const { data, error: insertError } = await supabase
        .from(TABLE)
        .insert({
          ...toRowFields(form),
          project_id: project,
          source_quote_id: sourceQuoteId,
          status: 'draft',
          version: 1,
        })
        .select('*')
        .single();
      if (insertError) {
        if (isUniqueViolation(insertError)) {
          const conflict = new Error('驗收單編號已存在，請改用其他編號') as Error & { code?: string };
          conflict.code = '23505';
          throw conflict;
        }
        throw new Error(insertError.message || '建立驗收單失敗');
      }
      const saved = normalizeAcceptanceRow(data as unknown as ProjectAcceptanceRow);
      setAcceptances((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [],
  );

  const updateAcceptance = useCallback(
    async (
      acceptance: ProjectAcceptance,
      form: ProjectAcceptanceForm,
      options?: { sourceQuoteId?: string | null },
    ): Promise<ProjectAcceptance> => {
      if (!acceptance.id) throw new Error('缺少驗收單 ID，無法更新');
      if (!form.no.trim()) throw new Error('請填寫驗收單編號');
      const patch: Record<string, unknown> = { ...toRowFields(form), updated_at: new Date().toISOString() };
      if (options && 'sourceQuoteId' in options) patch.source_quote_id = options.sourceQuoteId ?? null;
      const { data, error: updateError } = await supabase
        .from(TABLE)
        .update(patch)
        .eq('id', acceptance.id)
        .select('*')
        .single();
      if (updateError) {
        if (isUniqueViolation(updateError)) throw new Error('驗收單編號已存在，請改用其他編號');
        throw new Error(updateError.message || '儲存驗收單失敗');
      }
      const saved = normalizeAcceptanceRow(data as unknown as ProjectAcceptanceRow);
      setAcceptances((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      return saved;
    },
    [],
  );

  const deleteAcceptance = useCallback(async (id: string): Promise<void> => {
    const { error: deleteError } = await supabase.from(TABLE).delete().eq('id', id);
    if (deleteError) throw new Error(deleteError.message || '刪除驗收單失敗');
    setAcceptances((prev) => prev.filter((item) => item.id !== id));
  }, []);

  return {
    acceptances,
    loading,
    missingSchema,
    error,
    reload: load,
    createAcceptance,
    updateAcceptance,
    deleteAcceptance,
    suggestNo: () => suggestAcceptanceNo(acceptances.map((item) => item.acceptanceNo)),
  };
}
