import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { QUERY_CACHE_KEYS, cachedQuery, invalidateCachedQuery, isAbortError, peekCachedQuery } from '@/lib/queryCache';
import { PITCHING_CURRENCY, optionalIsoDate, parseQuoteItems, parseUserEditedFields, type PitchingExpenseItem, type PitchingQuoteItem, type PitchingRecord, type PitchingStatus } from '@/data/pitchingData';
import { parseMediaPublications } from '@/lib/mediaPublications';
import { parseProjectSla, type ProjectSla } from '@/lib/projectSla';
import { parseServicePeriods, type ServicePeriods } from '@/lib/servicePeriods';
import { resolveProjectTypeUuid } from '@/hooks/useQuotationProjectTypes';

/** Supabase table shared by Pitching and Project pages */
export const QUOTATION_CLIENT_PROJECT_TABLE = 'quotation_client_project';

type ClientListEmbed = {
  company_name_en: string | null;
  company_name_zh: string | null;
} | null;

type StaffEmbed = {
  display_name: string | null;
} | null;

type WebsiteEmbed = {
  website_name: string | null;
  domain_url: string | null;
  profile_type: string | null;
} | null;

type DbRow = {
  id: string;
  asana_task_gid: string | null;
  asana_project_gid: string | null;
  asana_project_name: string | null;
  pitching_code: string | null;
  client_id: string | null;
  client_name: string | null;
  display_name: string;
  inquiry_date: string;
  signed_date: string | null;
  handover_date: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  service_periods: ServicePeriods | null;
  description: string | null;
  project_types: string | null;
  event_time: string | null;
  event_venue: string | null;
  estimated_pax: number | null;
  quote_items: unknown;
  primary_quote_kind: string | null;
  primary_quote_id: string | null;
  user_edited_fields: unknown;
  ai_suggested_fields: unknown;
  assigned_pm: string | null;
  assigned_pm_name: string | null;
  main_pm_id: string | null;
  main_pm?: StaffEmbed;
  status: string;
  asana_link: string | null;
  webandsystem_list_id: string | null;
  notes: string | null;
  estimated_income: number | null;
  estimated_expenses: PitchingExpenseItem[] | null;
  sla: ProjectSla | null;
  media_publications: unknown;
  created_at: string;
  updated_at: string;
  quotation_client_list?: ClientListEmbed;
  webandsystem_list?: WebsiteEmbed;
};

function clientNamesFromEmbed(embed: ClientListEmbed | undefined): {
  companyNameEn?: string;
  companyNameZh?: string;
} {
  if (!embed) return {};
  return {
    companyNameEn: embed.company_name_en ?? undefined,
    companyNameZh: embed.company_name_zh ?? undefined,
  };
}

function parseExpenses(raw: unknown): PitchingExpenseItem[] {
  if (raw == null) return [];
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      return [];
    }
  } else {
    return [];
  }
  return items
    .filter((item): item is PitchingExpenseItem => {
      return (
        item != null &&
        typeof item === 'object' &&
        typeof (item as PitchingExpenseItem).id === 'string' &&
        typeof (item as PitchingExpenseItem).name === 'string' &&
        typeof (item as PitchingExpenseItem).amount === 'number'
      );
    })
    .map((item) => ({
      id: item.id,
      name: item.name,
      amount: item.amount,
      currency: item.currency || PITCHING_CURRENCY,
      notes: item.notes,
      source: item.source === 'quote' || item.source === 'manual' ? item.source : undefined,
      quote_ref: typeof item.quote_ref === 'string' ? item.quote_ref : undefined,
    }));
}

function mapRow(row: DbRow): PitchingRecord {
  const status = (['initial', 'following_up', 'confirmed', 'closed'].includes(row.status)
    ? row.status
    : 'initial') as PitchingStatus;

  return {
    id: row.id,
    pitchingId: row.pitching_code || row.id,
    clientId: row.client_id ?? undefined,
    clientName: row.client_name || '—',
    displayName: row.display_name,
    ...clientNamesFromEmbed(row.quotation_client_list),
    inquiryDate: String(row.inquiry_date).slice(0, 10),
    signedDate: optionalIsoDate(row.signed_date),
    handoverDate: optionalIsoDate(row.handover_date),
    contractStartDate: optionalIsoDate(row.contract_start_date),
    contractEndDate: optionalIsoDate(row.contract_end_date),
    servicePeriods: parseServicePeriods(row.service_periods),
    description: row.description ?? undefined,
    projectTypeId: row.project_types || '',
    eventTime: (row.event_time || '').trim() || undefined,
    eventVenue: (row.event_venue || '').trim() || undefined,
    estimatedPax: row.estimated_pax != null ? Number(row.estimated_pax) : undefined,
    quoteItems: parseQuoteItems(row.quote_items),
    primaryQuoteKind:
      row.primary_quote_kind === 'event' || row.primary_quote_kind === 'web'
        ? row.primary_quote_kind
        : undefined,
    primaryQuoteId: (row.primary_quote_id || '').trim() || undefined,
    userEditedFields: parseUserEditedFields(row.user_edited_fields),
    aiSuggestedFields: parseUserEditedFields(row.ai_suggested_fields),
    asanaTaskGid: row.asana_task_gid ?? undefined,
    asanaProjectGid: row.asana_project_gid ?? undefined,
    asanaProjectName: row.asana_project_name ?? undefined,
    assignedPm: row.assigned_pm || '',
    assignedPmName: row.assigned_pm_name || '—',
    mainPmId: row.main_pm_id || undefined,
    mainPmName: row.main_pm?.display_name?.trim() || undefined,
    status,
    asanaLink: row.asana_link ?? undefined,
    webandsystemListId: row.webandsystem_list_id ?? undefined,
    webandsystemName: row.webandsystem_list?.website_name ?? undefined,
    webandsystemDomainUrl: row.webandsystem_list?.domain_url ?? undefined,
    notes: row.notes ?? undefined,
    estimatedIncome: row.estimated_income != null ? Number(row.estimated_income) : undefined,
    estimatedExpenses: parseExpenses(row.estimated_expenses),
    sla: parseProjectSla(row.sla),
    mediaPublications: parseMediaPublications(row.media_publications),
    followUps: [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Fields updatable from Pitching / Project detail page. */
export type QuotationClientProjectUpdate = Partial<
  Pick<
    PitchingRecord,
    | 'clientId'
    | 'clientName'
    | 'displayName'
    | 'inquiryDate'
    | 'signedDate'
    | 'handoverDate'
    | 'contractStartDate'
    | 'contractEndDate'
    | 'servicePeriods'
    | 'description'
    | 'projectTypeId'
    | 'eventTime'
    | 'eventVenue'
    | 'estimatedPax'
    | 'quoteItems'
    | 'primaryQuoteKind'
    | 'primaryQuoteId'
    | 'userEditedFields'
    | 'aiSuggestedFields'
    | 'assignedPmName'
    | 'mainPmId'
    | 'mainPmName'
    | 'asanaLink'
    | 'webandsystemListId'
    | 'status'
    | 'notes'
    | 'estimatedIncome'
    | 'estimatedExpenses'
    | 'sla'
    | 'mediaPublications'
  >
>;

/** Load all client projects from quotation_client_project (Pitching + Project pages). */
async function fetchQuotationClientProjects(): Promise<PitchingRecord[]> {
  const { data, error: err } = await supabase
    .from(QUOTATION_CLIENT_PROJECT_TABLE)
    .select('*, quotation_client_list ( company_name_zh, company_name_en ), main_pm:staffs!main_pm_id ( display_name ), webandsystem_list ( website_name, domain_url, profile_type )')
    .order('inquiry_date', { ascending: false });
  if (err) throw err;
  return ((data as DbRow[] | null) ?? []).map(mapRow);
}

export function useQuotationClientProjects() {
  const cached = peekCachedQuery<PitchingRecord[]>(QUERY_CACHE_KEYS.quotationClientProjects);
  const [records, setRecords] = useState<PitchingRecord[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    const latest = cached?.map((r) => r.updatedAt).filter(Boolean).sort().pop();
    return latest ?? null;
  });

  const refresh = useCallback(async (force = false) => {
    if (force) invalidateCachedQuery(QUERY_CACHE_KEYS.quotationClientProjects);
    if (!peekCachedQuery(QUERY_CACHE_KEYS.quotationClientProjects)) setLoading(true);
    try {
      const mapped = await cachedQuery(
        QUERY_CACHE_KEYS.quotationClientProjects,
        fetchQuotationClientProjects,
        30_000,
      );
      setError(null);
      setRecords(mapped);
      const latest = mapped.map((r) => r.updatedAt).filter(Boolean).sort().pop();
      setLastSyncedAt(latest ?? null);
    } catch (err) {
      if (!isAbortError(err)) {
        setError(err instanceof Error ? err.message : String(err));
        setRecords([]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addRecord = useCallback(
    async (
      data: Omit<PitchingRecord, 'id' | 'pitchingId' | 'followUps' | 'createdAt' | 'updatedAt'> & {
        pitchingId?: string;
        asanaSectionName?: string;
      },
    ) => {
      const id = `pitch_${Date.now()}`;
      const now = new Date().toISOString();
      const projectType = await projectTypeIdForWrite(data.projectTypeId);
      if (projectType.error) return { data: null, error: projectType.error };
      const row = {
        id,
        client_id: data.clientId?.trim() || null,
        client_name: data.clientName || null,
        display_name: data.displayName,
        inquiry_date: data.inquiryDate,
        signed_date: optionalIsoDate(data.signedDate) ?? null,
        handover_date: optionalIsoDate(data.handoverDate) ?? null,
        contract_start_date: optionalIsoDate(data.contractStartDate) ?? null,
        contract_end_date: optionalIsoDate(data.contractEndDate) ?? null,
        service_periods: parseServicePeriods(data.servicePeriods),
        description: data.description ?? null,
        project_types: projectType.id,
        event_time: data.eventTime?.trim() || null,
        event_venue: data.eventVenue?.trim() || null,
        estimated_pax:
          data.estimatedPax == null || !Number.isFinite(Number(data.estimatedPax))
            ? null
            : Math.max(0, Math.round(Number(data.estimatedPax))),
        quote_items: data.quoteItems?.length ? data.quoteItems : null,
        assigned_pm: data.assignedPm || null,
        assigned_pm_name: data.assignedPmName || '',
        main_pm_id: data.mainPmId?.trim() || null,
        status: data.status,
        asana_task_gid: data.asanaTaskGid?.trim() || null,
        asana_project_gid: data.asanaProjectGid?.trim() || null,
        asana_project_name: data.asanaProjectName?.trim() || null,
        asana_section_name: data.asanaSectionName?.trim() || null,
        asana_link: data.asanaLink ?? null,
        webandsystem_list_id: data.webandsystemListId?.trim() || null,
        notes: data.notes ?? null,
        created_at: now,
        updated_at: now,
      };
      const { data: inserted, error: err } = await supabase
        .from(QUOTATION_CLIENT_PROJECT_TABLE)
        .insert(row)
        .select('id, pitching_code, created_at, updated_at')
        .single();
      const record: PitchingRecord = {
        ...data,
        projectTypeId: projectType.id ?? undefined,
        id: inserted?.id ?? id,
        pitchingId: inserted?.pitching_code || data.pitchingId || inserted?.id || id,
        mainPmName: data.mainPmName || (data.mainPmId ? data.assignedPmName : undefined),
        followUps: [],
        createdAt: inserted?.created_at ?? now,
        updatedAt: inserted?.updated_at ?? now,
      };
      if (!err) {
        invalidateCachedQuery(QUERY_CACHE_KEYS.quotationClientProjects);
        setRecords((prev) => [record, ...prev]);
      }
      return { data: err ? null : record, error: err };
    },
    [],
  );

  const updateStatus = useCallback(async (id: string, status: PitchingStatus) => {
    const now = new Date().toISOString();
    const { error: err } = await supabase
      .from(QUOTATION_CLIENT_PROJECT_TABLE)
      .update({ status, updated_at: now })
      .eq('id', id);

    if (!err) {
      invalidateCachedQuery(QUERY_CACHE_KEYS.quotationClientProjects);
      setRecords((prev) =>
        prev.map((r) => (r.id === id ? { ...r, status, updatedAt: now } : r)),
      );
    }
    return { error: err };
  }, []);

  const updateRecord = useCallback(async (id: string, data: QuotationClientProjectUpdate) => {
    const now = new Date().toISOString();
    const row: Record<string, unknown> = { updated_at: now };
    if (data.clientId !== undefined) row.client_id = data.clientId?.trim() || null;
    if (data.clientName !== undefined) row.client_name = data.clientName || null;
    if (data.displayName !== undefined) row.display_name = data.displayName;
    if (data.inquiryDate !== undefined) row.inquiry_date = data.inquiryDate;
    if (data.signedDate !== undefined) row.signed_date = optionalIsoDate(data.signedDate) ?? null;
    if (data.handoverDate !== undefined) row.handover_date = optionalIsoDate(data.handoverDate) ?? null;
    if (data.contractStartDate !== undefined) {
      row.contract_start_date = optionalIsoDate(data.contractStartDate) ?? null;
    }
    if (data.contractEndDate !== undefined) {
      row.contract_end_date = optionalIsoDate(data.contractEndDate) ?? null;
    }
    if (data.servicePeriods !== undefined) row.service_periods = parseServicePeriods(data.servicePeriods);
    if (data.description !== undefined) row.description = data.description || null;
    if (data.eventTime !== undefined) row.event_time = data.eventTime?.trim() || null;
    if (data.eventVenue !== undefined) row.event_venue = data.eventVenue?.trim() || null;
    if (data.estimatedPax !== undefined) {
      row.estimated_pax =
        data.estimatedPax == null || !Number.isFinite(Number(data.estimatedPax))
          ? null
          : Math.max(0, Math.round(Number(data.estimatedPax)));
    }
    if (data.quoteItems !== undefined) {
      row.quote_items = data.quoteItems?.length ? data.quoteItems : null;
    }
    if (data.primaryQuoteKind !== undefined || data.primaryQuoteId !== undefined) {
      const kind = data.primaryQuoteKind?.trim();
      const quoteId = data.primaryQuoteId?.trim();
      // 兩欄必須一起有值或一起清空，否則約束會擋。
      if (kind && quoteId) {
        row.primary_quote_kind = kind;
        row.primary_quote_id = quoteId;
      } else {
        row.primary_quote_kind = null;
        row.primary_quote_id = null;
      }
    }
    if (data.userEditedFields !== undefined) {
      row.user_edited_fields = data.userEditedFields?.length ? data.userEditedFields : null;
    }
    if (data.aiSuggestedFields !== undefined) {
      row.ai_suggested_fields = data.aiSuggestedFields?.length ? data.aiSuggestedFields : null;
    }
    let resolvedProjectTypeId: string | null | undefined;
    if (data.projectTypeId !== undefined) {
      const projectType = await projectTypeIdForWrite(data.projectTypeId);
      if (projectType.error) return { error: projectType.error };
      resolvedProjectTypeId = projectType.id;
      row.project_types = projectType.id;
    }
    if (data.assignedPmName !== undefined) row.assigned_pm_name = data.assignedPmName || '';
    if (data.mainPmId !== undefined) row.main_pm_id = data.mainPmId?.trim() || null;
    if (data.asanaLink !== undefined) row.asana_link = data.asanaLink || null;
    if (data.webandsystemListId !== undefined) {
      row.webandsystem_list_id = data.webandsystemListId.trim() || null;
    }
    if (data.status !== undefined) row.status = data.status;
    if (data.notes !== undefined) row.notes = data.notes || null;
    if (data.estimatedIncome !== undefined) row.estimated_income = data.estimatedIncome;
    if (data.estimatedExpenses !== undefined) row.estimated_expenses = data.estimatedExpenses;
    if (data.sla !== undefined) row.sla = data.sla;
    if (data.mediaPublications !== undefined) row.media_publications = parseMediaPublications(data.mediaPublications);

    const { data: updated, error: err } = await supabase
      .from(QUOTATION_CLIENT_PROJECT_TABLE)
      .update(row)
      .eq('id', id)
      .select('pitching_code')
      .single();

    if (!err) {
      invalidateCachedQuery(QUERY_CACHE_KEYS.quotationClientProjects);
      setRecords((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                ...data,
                ...(resolvedProjectTypeId !== undefined ? { projectTypeId: resolvedProjectTypeId ?? '' } : {}),
                pitchingId: updated?.pitching_code || r.pitchingId,
                updatedAt: now,
              }
            : r,
        ),
      );
    }
    return { error: err };
  }, []);

  return { records, loading, error, lastSyncedAt, refresh, addRecord, updateStatus, updateRecord };
}

type ProjectTypeWriteError = { message: string; code: string; details: string; hint: string };

function projectTypeWriteError(message: string): ProjectTypeWriteError {
  return { message, code: '22P02', details: '', hint: '' };
}

function unknownErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return '無法解析專案類型';
}

/** Store quotation_project_types.id. Accepts a UUID or a slug such as bwt_system. */
async function projectTypeIdForWrite(
  ref: string | null | undefined,
): Promise<{ id: string | null; error: ProjectTypeWriteError | null }> {
  const raw = ref?.trim() ?? '';
  if (!raw) return { id: null, error: null };
  try {
    const id = await resolveProjectTypeUuid(raw);
    if (!id) return { id: null, error: projectTypeWriteError('找不到專案類型，請重新選擇') };
    return { id, error: null };
  } catch (error) {
    return { id: null, error: projectTypeWriteError(unknownErrorMessage(error)) };
  }
}

/** @deprecated Use useQuotationClientProjects */
export const usePitchingRecords = useQuotationClientProjects;
