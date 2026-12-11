/**
 * ALT 助手 · 前端 API 封裝
 *
 * 兩條通道：
 *   1. supabase-js 直連（RLS）：runs / suggestions / settings / 關鍵字
 *   2. Edge Function `alt-pilot`：抓頁、抓圖、LLM 生成、站點診斷、同步
 *
 * 所有錯誤都收斂成 AltApiError；資料表未建立時是 AltSchemaMissingError，
 * 由外殼顯示「功能尚未啟用」而不是白屏。
 */

import { supabase } from '@/lib/supabase';
import { pickCurrentModelUsage, type AltModelUsagePoint } from '@/lib/altModels.ts';
import {
  ALT_FUNCTION_NAME,
  ALT_SCHEMA_MISSING_MESSAGE,
  ALT_SYNC_SCHEMA_MISSING_MESSAGE,
  DEFAULT_ALT_SETTINGS,
  type AltDiagnoseResult,
  type AltGrokbotFillResponse,
  type AltGrokbotStatusResponse,
  type AltGrokbotTaskRow,
  type AltImageLocation,
  type AltKeywordCandidate,
  type AltKeywordOption,
  type AltLocalEvidence,
  type AltPageEvidence,
  type AltPlatform,
  type AltPlatformMappingStatus,
  type AltPreflightResult,
  type AltRisk,
  type AltRunRow,
  type AltRunStatus,
  type AltSettingsRow,
  type AltSiteTargetRow,
  type AltSuggestionRow,
  type AltSuggestionStatus,
  type AltSuggestionSyncStatus,
  type AltSyncItemRow,
  type AltSyncItemStatus,
  type AltSyncJobRow,
  type AltSyncMappingMethod,
  type AltSyncResult,
  type AltUsageSummary,
} from '@/lib/altTypes.ts';
import { normalizeSiteTarget } from '@/lib/altSiteTargets.ts';
import { normalizeAltPlatformMeta } from '@/lib/altPlatformMeta.ts';
import { asItemStatus, asMappingStatus, asPlatform } from '@/lib/altSync.ts';

export class AltApiError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'AltApiError';
    this.code = code;
    this.status = status;
  }
}

export class AltSchemaMissingError extends AltApiError {
  constructor(message: string = ALT_SCHEMA_MISSING_MESSAGE) {
    super('schema_missing', message);
    this.name = 'AltSchemaMissingError';
  }
}

const SCHEMA_MISSING_PATTERN =
  /42P01|42P10|PGRST205|PGRST204|could not find the table|could not find the ['"][^'"]+['"] column|schema cache|relation ["'][^"']+["'] does not exist|no unique or exclusion constraint matching/i;

export function isAltSchemaMissing(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof AltSchemaMissingError) return true;
  const shape = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = String(shape.code || '');
  if (
    code === 'schema_missing' ||
    code === '42P01' ||
    code === '42P10' ||
    code === 'PGRST205' ||
    code === 'PGRST204'
  ) {
    return true;
  }
  const text = [shape.message, shape.details, shape.hint].filter(Boolean).join(' ');
  return SCHEMA_MISSING_PATTERN.test(text);
}

/** 同步相關表尚未建立時，訊息要指向 v2 migration，避免使用者跑錯檔。 */
export function isAltSyncSchemaMissing(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String((error as { message?: string })?.message || '');
  return /alt_site_targets|alt_sync_jobs|alt_sync_items/i.test(message) && isAltSchemaMissing(error);
}

export function toAltApiError(error: unknown): AltApiError {
  if (error instanceof AltApiError) return error;
  if (isAltSchemaMissing(error)) {
    const message = error instanceof Error ? error.message : String((error as { message?: string })?.message || '');
    if (/alt_site_targets|alt_sync_jobs|alt_sync_items/i.test(message)) {
      return new AltSchemaMissingError(ALT_SYNC_SCHEMA_MISSING_MESSAGE);
    }
    return new AltSchemaMissingError();
  }
  const shape = error as { message?: string; code?: string; status?: number };
  return new AltApiError(shape?.code || 'unknown', shape?.message || 'ALT 助手暫時無法使用', shape?.status);
}

export function altErrorMessage(error: unknown): string {
  return toAltApiError(error).message;
}

async function authHeaders(): Promise<Record<string, string>> {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !anonKey) {
    throw new AltApiError('config_missing', '缺少 Supabase 環境設定，無法呼叫 ALT 助手。');
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token || anonKey;
  return {
    Authorization: `Bearer ${token}`,
    apikey: anonKey,
    'Content-Type': 'application/json',
  };
}

export type AltFunctionAction =
  | 'discover'
  | 'analyze'
  | 'generate'
  | 'regenerate'
  | 'verify'
  | 'delete_run'
  | 'diagnose_site'
  | 'list_site_targets'
  | 'save_site_target'
  | 'preflight_sync'
  | 'sync_approved'
  | 'retry_sync_item'
  | 'verify_sync'
  | 'sync_job'
  | 'plugin_create_pairing'
  | 'plugin_presence'
  | 'plugin_create_task'
  | 'grokbot_status'
  | 'grokbot_fill'
  | 'grokbot_task';

/** 呼叫 Edge Function `alt-pilot`；契約：`{ ok:true, data }` 或 `{ ok:false, code, error }`。 */
export async function invokeAltFunction<TResponse>(
  action: AltFunctionAction,
  payload: Record<string, unknown> = {},
): Promise<TResponse> {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  let headers: Record<string, string>;
  try {
    headers = await authHeaders();
  } catch (error) {
    throw toAltApiError(error);
  }

  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/${ALT_FUNCTION_NAME}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action, ...payload }),
    });
  } catch (error) {
    throw new AltApiError(
      'network_error',
      `無法連線 ALT 助手：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const body = (await response.json().catch(() => null)) as
    | { ok?: boolean; data?: unknown; code?: string; error?: string; message?: string }
    | null;

  if (!response.ok || body?.ok === false) {
    const code = body?.code || `http_${response.status}`;
    const message = body?.error || body?.message || `${response.status} ${response.statusText}`;
    if (isAltSchemaMissing({ code, message })) {
      if (/alt_site_targets|alt_sync_jobs|alt_sync_items/i.test(message)) {
        throw new AltSchemaMissingError(ALT_SYNC_SCHEMA_MISSING_MESSAGE);
      }
      throw new AltSchemaMissingError();
    }
    throw new AltApiError(code, message, response.status);
  }

  if (body && typeof body === 'object' && 'data' in body) {
    return body.data as TResponse;
  }
  return body as TResponse;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asStringArray(value: unknown): string[] {
  return asArray<unknown>(value)
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
}

function asRecord(value: unknown): Record<string, string> {
  const record = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Record<
    string,
    unknown
  >;
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(record)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      result[key] = String(item);
    }
  }
  return result;
}

function asStatus(value: unknown): AltSuggestionStatus {
  return value === 'approved' ||
    value === 'rejected' ||
    value === 'exported' ||
    value === 'failed' ||
    value === 'pending'
    ? value
    : 'pending';
}

function asRunStatus(value: unknown): AltRunStatus {
  return value === 'analyzed' ||
    value === 'generating' ||
    value === 'ready' ||
    value === 'exported' ||
    value === 'failed' ||
    value === 'archived'
    ? value
    : 'analyzed';
}

function asRisk(value: unknown): AltRisk {
  return value === 'low' || value === 'medium' || value === 'high' ? value : 'medium';
}

function asLocation(value: unknown): AltImageLocation {
  return value === 'header' || value === 'main' || value === 'footer' ? value : 'unknown';
}

function asSyncStatus(value: unknown): AltSuggestionSyncStatus {
  return value === 'pending' ||
    value === 'synced' ||
    value === 'conflict' ||
    value === 'unsupported' ||
    value === 'failed'
    ? value
    : 'unsynced';
}

export function normalizeAltSettings(row: Partial<AltSettingsRow> | null | undefined): AltSettingsRow {
  return {
    ...DEFAULT_ALT_SETTINGS,
    ...(row || {}),
    enabled: row?.enabled === true,
    model: asString(row?.model, DEFAULT_ALT_SETTINGS.model),
    fallback_model: asString(row?.fallback_model, DEFAULT_ALT_SETTINGS.fallback_model),
    daily_call_limit: Math.max(0, Math.round(asNumber(row?.daily_call_limit, DEFAULT_ALT_SETTINGS.daily_call_limit))),
    max_images_per_run: Math.max(1, Math.round(asNumber(row?.max_images_per_run, DEFAULT_ALT_SETTINGS.max_images_per_run))),
    max_images_per_call: Math.max(1, Math.round(asNumber(row?.max_images_per_call, DEFAULT_ALT_SETTINGS.max_images_per_call))),
  };
}

export function normalizeAltRun(row: Partial<AltRunRow> | null | undefined): AltRunRow {
  return {
    id: asString(row?.id),
    site_id: row?.site_id ? String(row.site_id) : null,
    page_url: asString(row?.page_url),
    page_host: asString(row?.page_host),
    page_title: asString(row?.page_title),
    page_lang: asString(row?.page_lang),
    page_hash: asString(row?.page_hash),
    context_summary: asString(row?.context_summary),
    keyword: asString(row?.keyword),
    status: asRunStatus(row?.status),
    image_count: Math.max(0, Math.round(asNumber(row?.image_count))),
    generated_count: Math.max(0, Math.round(asNumber(row?.generated_count))),
    approved_count: Math.max(0, Math.round(asNumber(row?.approved_count))),
    model: asString(row?.model),
    error: row?.error ? String(row.error) : null,
    created_by: row?.created_by ? String(row.created_by) : null,
    created_at: asString(row?.created_at, new Date(0).toISOString()),
    updated_at: asString(row?.updated_at, new Date(0).toISOString()),
    image_total: row?.image_total == null ? undefined : Math.max(0, Math.round(asNumber(row.image_total))),
    image_offset: row?.image_offset == null ? undefined : Math.max(0, Math.round(asNumber(row.image_offset))),
    image_limit: row?.image_limit == null ? undefined : Math.max(0, Math.round(asNumber(row.image_limit))),
    page_evidence: (row?.page_evidence as AltPageEvidence | null) ?? null,
    keyword_candidates: asArray<AltKeywordCandidate>(row?.keyword_candidates),
    platform: row?.platform ? asPlatform(row.platform) : undefined,
    site_target_id: row?.site_target_id ? String(row.site_target_id) : null,
    render_mode: row?.render_mode === 'rendered' ? 'rendered' : 'static',
    platform_meta: normalizeAltPlatformMeta(row?.platform_meta),
  };
}

function normalizeIssues(value: unknown): AltSuggestionRow['issues'] {
  if (!Array.isArray(value)) return [];
  const issues: AltSuggestionRow['issues'] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      issues.push({ id: 'model_note', severity: 'soft', message: item });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const message = asString(record.message).trim();
    if (!message) continue;
    issues.push({
      id: asString(record.id, 'issue'),
      severity: record.severity === 'hard' ? 'hard' : 'soft',
      message,
    });
  }
  return issues;
}

function normalizeLocalEvidence(value: unknown): AltLocalEvidence[] {
  return asArray<Record<string, unknown>>(value)
    .map((item) => ({
      id: asString(item?.id),
      kind: (asString(item?.kind, 'paragraph') as AltLocalEvidence['kind']) || 'paragraph',
      text: asString(item?.text),
      chars: Math.max(0, Math.round(asNumber(item?.chars))),
    }))
    .filter((item) => item.text.length > 0);
}

function normalizeKeywordCandidates(value: unknown): AltKeywordCandidate[] {
  return asArray<Record<string, unknown>>(value)
    .map((item): AltKeywordCandidate => ({
      id: asString(item?.id),
      keyword: asString(item?.keyword),
      level: asString(item?.level, 'level_3'),
      search_volume: item?.search_volume == null ? null : asNumber(item.search_volume),
      impressions: item?.impressions == null ? null : asNumber(item.impressions),
      target_page: item?.target_page ? String(item.target_page) : null,
      source: asString(item?.source, 'manual'),
      match:
        item?.match === 'canonical_exact' || item?.match === 'path_exact' || item?.match === 'site_related'
          ? item?.match
          : 'site_related',
      score: asNumber(item?.score),
      reason: asString(item?.reason),
      kind:
        item?.kind === 'primary' || item?.kind === 'competitor_alt' || item?.kind === 'keyword'
          ? item.kind
          : undefined,
    }))
    .filter((item) => item.keyword.length > 0);
}

export function normalizeAltSuggestion(
  row: Partial<AltSuggestionRow> | null | undefined,
): AltSuggestionRow {
  return {
    id: asString(row?.id),
    run_id: asString(row?.run_id),
    image_url: asString(row?.image_url),
    image_host: asString(row?.image_host),
    image_hash: row?.image_hash ? String(row.image_hash) : null,
    filename: asString(row?.filename),
    location: asLocation(row?.location),
    current_alt: asString(row?.current_alt),
    context_excerpt: asString(row?.context_excerpt),
    suggested_alt: asString(row?.suggested_alt),
    short_alt: asString(row?.short_alt),
    alternatives: asStringArray(row?.alternatives),
    rationale: asString(row?.rationale),
    keyword: asString(row?.keyword),
    confidence: Math.min(1, Math.max(0, asNumber(row?.confidence, 0.5))),
    risk: asRisk(row?.risk),
    issues: normalizeIssues(row?.issues),
    decorative: Boolean(row?.decorative),
    provider: asString(row?.provider),
    status: asStatus(row?.status),
    final_alt: row?.final_alt == null ? null : String(row.final_alt),
    reviewed_by: row?.reviewed_by ? String(row.reviewed_by) : null,
    reviewed_at: row?.reviewed_at ? String(row.reviewed_at) : null,
    created_at: asString(row?.created_at, new Date(0).toISOString()),
    updated_at: asString(row?.updated_at, new Date(0).toISOString()),
    image_key: asString(row?.image_key),
    occurrence_index: Math.max(0, Math.round(asNumber(row?.occurrence_index))),
    dom_path: asString(row?.dom_path),
    resolved_srcset: asString(row?.resolved_srcset),
    source_attributes: asRecord(row?.source_attributes),
    context_before: asString(row?.context_before),
    context_after: asString(row?.context_after),
    context_before_chars: Math.max(0, Math.round(asNumber(row?.context_before_chars))),
    context_after_chars: Math.max(0, Math.round(asNumber(row?.context_after_chars))),
    local_evidence: normalizeLocalEvidence(row?.local_evidence),
    page_evidence: (row?.page_evidence as AltPageEvidence | null) ?? null,
    keyword_candidates: normalizeKeywordCandidates(row?.keyword_candidates),
    decorative_reason: asString(row?.decorative_reason),
    platform_mapping_status: asMappingStatus(row?.platform_mapping_status),
    used_local_evidence_ids: asStringArray(row?.used_local_evidence_ids),
    used_keyword_candidate_ids: asStringArray(row?.used_keyword_candidate_ids),
    uncertainties: asStringArray(row?.uncertainties),
    external_object_id: asString(row?.external_object_id),
    mapping_method: asString(row?.mapping_method),
    baseline_hash: asString(row?.baseline_hash),
    sync_status: asSyncStatus(row?.sync_status),
    synced_at: row?.synced_at ? String(row.synced_at) : null,
  };
}

export async function fetchAltSettings(): Promise<AltSettingsRow> {
  const { data, error } = await supabase
    .from('alt_settings')
    .select('*')
    .eq('id', 'default')
    .maybeSingle();
  if (error) throw toAltApiError(error);
  return normalizeAltSettings((data as Partial<AltSettingsRow> | null) ?? null);
}

export function hongKongDayStartIso(now = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const startUtc = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  ) - 8 * 60 * 60 * 1000;
  return new Date(startUtc).toISOString();
}

export async function fetchAltUsageToday(limit: number): Promise<AltUsageSummary> {
  const start = hongKongDayStartIso();
  const [usageResult, runResult] = await Promise.all([
    supabase
      .from('alt_llm_usage')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', start),
    supabase
      .from('alt_runs')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', start),
  ]);
  if (usageResult.error) throw toAltApiError(usageResult.error);
  if (runResult.error) throw toAltApiError(runResult.error);
  return {
    today: usageResult.count ?? 0,
    limit,
    analyses: runResult.count ?? 0,
  };
}

function toModelUsagePoints(
  rows: Array<{ model?: string | null; created_at?: string | null; run_id?: string | null }> | null,
): AltModelUsagePoint[] {
  return (rows || [])
    .map((row) => ({
      model: asString(row.model),
      createdAt: asString(row.created_at),
      runId: row.run_id ? String(row.run_id) : null,
    }))
    .filter((point) => point.model.length > 0 && point.createdAt.length > 0);
}

async function fetchRunModelUsage(runId: string): Promise<AltModelUsagePoint[]> {
  const { data, error } = await supabase
    .from('alt_llm_usage')
    .select('model, created_at')
    .eq('run_id', runId)
    .order('created_at', { ascending: true });
  if (error) throw toAltApiError(error);
  return toModelUsagePoints(data as Array<{ model?: string | null; created_at?: string | null }>);
}

/**
 * 目前這次分析實際呼叫過的模型。這次還沒生成時，改看最近一次有用量的分析。
 */
export async function fetchAltModelUsage(preferredRunId?: string | null): Promise<AltModelUsagePoint[]> {
  const preferredRows = preferredRunId ? await fetchRunModelUsage(preferredRunId) : [];
  if (preferredRows.length > 0) return preferredRows;

  const recent = await supabase
    .from('alt_llm_usage')
    .select('model, created_at, run_id')
    .order('created_at', { ascending: false })
    .limit(80);
  if (recent.error) throw toAltApiError(recent.error);

  const recentRows = toModelUsagePoints(
    recent.data as Array<{ model?: string | null; created_at?: string | null; run_id?: string | null }>,
  );
  const picked = pickCurrentModelUsage(preferredRunId, preferredRows, recentRows);
  const runId = (picked[0]?.runId || '').trim();
  if (runId) return fetchRunModelUsage(runId);
  return picked;
}

export const ALT_RUN_TTL_DAYS = 7;

export async function listAltRuns(limit = 30, siteId?: string | null): Promise<AltRunRow[]> {
  const cutoff = new Date(Date.now() - ALT_RUN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let query = supabase
    .from('alt_runs')
    .select('*')
    .gte('created_at', cutoff)
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(100, limit)));
  const scopedSiteId = (siteId || '').trim();
  if (scopedSiteId) query = query.eq('site_id', scopedSiteId);
  const { data, error } = await query;
  if (error) throw toAltApiError(error);
  return (data || []).map((row) => normalizeAltRun(row as Partial<AltRunRow>));
}

export async function fetchAltRunBundle(runId: string): Promise<{
  run: AltRunRow;
  suggestions: AltSuggestionRow[];
}> {
  const [runResult, suggestionResult] = await Promise.all([
    supabase.from('alt_runs').select('*').eq('id', runId).maybeSingle(),
    supabase
      .from('alt_suggestions')
      .select('*')
      .eq('run_id', runId)
      .order('created_at', { ascending: true }),
  ]);

  if (runResult.error) throw toAltApiError(runResult.error);
  if (suggestionResult.error) throw toAltApiError(suggestionResult.error);
  if (!runResult.data) throw new AltApiError('not_found', '找不到這次 ALT 分析紀錄。');

  return {
    run: normalizeAltRun(runResult.data as Partial<AltRunRow>),
    suggestions: (suggestionResult.data || []).map((row) =>
      normalizeAltSuggestion(row as Partial<AltSuggestionRow>),
    ),
  };
}

export async function fetchSeoKeywordOptions(siteId: string): Promise<AltKeywordOption[]> {
  if (!siteId) return [];
  const { data, error } = await supabase
    .from('seo_keywords')
    .select('id, keyword, level, search_volume, target_page, source')
    .eq('website_profile_id', siteId)
    .order('level', { ascending: true })
    .order('search_volume', { ascending: false })
    .limit(200);
  if (error) throw toAltApiError(error);
  return (data || []).map((row) => ({
    id: String(row.id),
    keyword: String(row.keyword || ''),
    level: String(row.level || 'level_3'),
    search_volume: row.search_volume == null ? null : Number(row.search_volume),
    target_page: row.target_page ? String(row.target_page) : null,
    source: String(row.source || 'manual'),
    impressions: null,
  }));
}

export async function updateAltSuggestion(
  id: string,
  patch: Pick<
    Partial<AltSuggestionRow>,
    | 'suggested_alt'
    | 'short_alt'
    | 'final_alt'
    | 'status'
    | 'platform_mapping_status'
    | 'uncertainties'
    | 'issues'
    | 'risk'
    | 'decorative'
    | 'decorative_reason'
  >,
): Promise<AltSuggestionRow> {
  const { data, error } = await supabase
    .from('alt_suggestions')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw toAltApiError(error);
  return normalizeAltSuggestion(data as Partial<AltSuggestionRow>);
}

export async function updateAltRunKeyword(runId: string, keyword: string): Promise<void> {
  const { error } = await supabase
    .from('alt_runs')
    .update({ keyword })
    .eq('id', runId);
  if (error) throw toAltApiError(error);
}

export async function approveAltSuggestions(
  ids: string[],
  reviewerId: string | null,
): Promise<AltSuggestionRow[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from('alt_suggestions')
    .select('id, suggested_alt, status, decorative, issues')
    .in('id', ids);
  if (error) throw toAltApiError(error);

  const reviewable = (data || []).filter(
    (row) =>
      row.status !== 'approved' &&
      typeof row.suggested_alt === 'string' &&
      (row.suggested_alt.trim().length > 0 || row.decorative === true),
  );
  if (reviewable.length === 0) return [];

  const reviewedAt = new Date().toISOString();
  const results = await Promise.all(
    reviewable.map(async (row) => {
      const { data: updated, error: updateError } = await supabase
        .from('alt_suggestions')
        .update({
          status: 'approved',
          final_alt: row.suggested_alt,
          reviewed_by: reviewerId,
          reviewed_at: reviewedAt,
        })
        .eq('id', row.id)
        .select('*')
        .single();
      if (updateError) throw toAltApiError(updateError);
      return normalizeAltSuggestion(updated as Partial<AltSuggestionRow>);
    }),
  );
  return results;
}

export async function rejectAltSuggestions(
  ids: string[],
  reviewerId: string | null,
): Promise<AltSuggestionRow[]> {
  if (ids.length === 0) return [];
  const reviewedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from('alt_suggestions')
    .update({
      status: 'rejected',
      final_alt: null,
      reviewed_by: reviewerId,
      reviewed_at: reviewedAt,
    })
    .in('id', ids)
    .select('*');
  if (error) throw toAltApiError(error);
  return (data || []).map((row) => normalizeAltSuggestion(row as Partial<AltSuggestionRow>));
}

export async function resetAltSuggestion(id: string): Promise<AltSuggestionRow> {
  const { data, error } = await supabase
    .from('alt_suggestions')
    .update({
      status: 'pending',
      final_alt: null,
      reviewed_by: null,
      reviewed_at: null,
    })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw toAltApiError(error);
  return normalizeAltSuggestion(data as Partial<AltSuggestionRow>);
}

export async function deleteAltRun(runId: string): Promise<void> {
  await invokeAltFunction<{ deleted: string }>('delete_run', { run_id: runId });
}

export async function markAltRunExported(runId: string, approvedCount: number): Promise<void> {
  const { error } = await supabase
    .from('alt_runs')
    .update({ status: 'exported', approved_count: approvedCount })
    .eq('id', runId);
  if (error) throw toAltApiError(error);
}

// ---------------------------------------------------------------------------
// 站點診斷與站點 target
// ---------------------------------------------------------------------------

export async function diagnoseAltSite(input: {
  url?: string;
  site_id?: string;
  site_target_id?: string;
}): Promise<AltDiagnoseResult> {
  return invokeAltFunction<AltDiagnoseResult>('diagnose_site', input);
}

export async function fetchAltSiteTargets(): Promise<AltSiteTargetRow[]> {
  const { data, error } = await supabase.from('alt_site_targets').select('*').order('created_at', {
    ascending: true,
  });
  if (error) throw toAltApiError(error);
  return (data || []).map((row) => normalizeSiteTarget(row as Partial<AltSiteTargetRow>));
}

export async function saveAltSiteTarget(
  target: Record<string, unknown>,
): Promise<AltSiteTargetRow> {
  const data = await invokeAltFunction<{ target: AltSiteTargetRow }>('save_site_target', { target });
  return normalizeSiteTarget(data?.target ?? null);
}

// ---------------------------------------------------------------------------
// 同步：preflight / sync / retry / readback / verify
// ---------------------------------------------------------------------------

export async function preflightAltSync(input: {
  run_id: string;
  site_target_id?: string;
  suggestion_ids?: string[];
}): Promise<AltPreflightResult> {
  return invokeAltFunction<AltPreflightResult>('preflight_sync', input);
}

export interface AltPluginPairing {
  session_id: string;
  code: string;
  expires_at: string;
  project_id: string;
}

export interface AltPluginPresence {
  online: boolean;
  project_id: string;
  last_seen_at: string;
}

export interface AltPluginTaskCreated {
  task_id: string;
  created_at: string;
  items_count: number;
  page_url: string;
}

export async function createAltPluginPairing(
  siteTargetId: string,
): Promise<AltPluginPairing> {
  return invokeAltFunction<AltPluginPairing>('plugin_create_pairing', {
    site_target_id: siteTargetId,
  });
}

export async function fetchAltPluginPresence(
  siteTargetId: string,
): Promise<AltPluginPresence> {
  return invokeAltFunction<AltPluginPresence>('plugin_presence', {
    site_target_id: siteTargetId,
  });
}

export async function createAltPluginTask(input: {
  run_id: string;
  site_target_id: string;
  suggestion_ids: string[];
}): Promise<AltPluginTaskCreated> {
  return invokeAltFunction<AltPluginTaskCreated>('plugin_create_task', input);
}

export async function runAltSync(input: {
  job_id: string;
  confirm: boolean;
  publish?: boolean;
}): Promise<AltSyncResult> {
  return invokeAltFunction<AltSyncResult>('sync_approved', input);
}

export async function retryAltSyncItem(input: {
  job_id: string;
  item_id: string;
}): Promise<AltSyncResult> {
  return invokeAltFunction<AltSyncResult>('retry_sync_item', input);
}

export async function verifyAltSync(jobId: string): Promise<AltSyncResult> {
  return invokeAltFunction<AltSyncResult>('verify_sync', { job_id: jobId });
}

export interface AltSyncJobBundle {
  job: AltSyncJobRow | null;
  items: AltSyncItemRow[];
}

function normalizeSyncItem(row: Partial<AltSyncItemRow>): AltSyncItemRow {
  return {
    id: asString(row.id),
    job_id: asString(row.job_id),
    suggestion_id: row.suggestion_id ? String(row.suggestion_id) : null,
    run_id: row.run_id ? String(row.run_id) : null,
    image_key: asString(row.image_key),
    image_url: asString(row.image_url),
    external_object_id: asString(row.external_object_id),
    external_object_type: asString(row.external_object_type),
    mapping_method: (asString(row.mapping_method, 'none') as AltSyncMappingMethod) || 'none',
    mapping_status: asMappingStatus(row.mapping_status),
    mapping_note: asString(row.mapping_note),
    baseline_hash: asString(row.baseline_hash),
    before_alt: asString(row.before_alt),
    after_alt: asString(row.after_alt),
    platform_current_alt: asString(row.platform_current_alt),
    node_index: Math.max(0, Math.round(asNumber(row.node_index))),
    status: asItemStatus(row.status) as AltSyncItemStatus,
    error_code: asString(row.error_code),
    error_message: asString(row.error_message),
    attempt_count: Math.max(0, Math.round(asNumber(row.attempt_count))),
    idempotency_key: asString(row.idempotency_key),
    readback_alt: asString(row.readback_alt),
    readback_status:
      row.readback_status === 'matched' ||
      row.readback_status === 'mismatch' ||
      row.readback_status === 'failed' ||
      row.readback_status === 'unsupported'
        ? row.readback_status
        : 'unverified',
    readback_at: row.readback_at ? String(row.readback_at) : null,
    public_verify_status:
      row.public_verify_status === 'matched' ||
      row.public_verify_status === 'mismatch' ||
      row.public_verify_status === 'failed' ||
      row.public_verify_status === 'pending'
        ? row.public_verify_status
        : 'unverified',
    public_verify_alt: asString(row.public_verify_alt),
    public_verified_at: row.public_verified_at ? String(row.public_verified_at) : null,
    created_at: asString(row.created_at, new Date(0).toISOString()),
    updated_at: asString(row.updated_at, new Date(0).toISOString()),
  };
}

export async function fetchAltSyncJob(jobId: string): Promise<AltSyncJobBundle> {
  const result = await invokeAltFunction<{
    job: AltSyncJobRow | null;
    items: AltSyncItemRow[];
  }>('sync_job', { job_id: jobId });
  return {
    job: result?.job ? ({ ...result.job, platform: asPlatform(result.job.platform) } as AltSyncJobRow) : null,
    items: (result?.items || []).map((item) => normalizeSyncItem(item)),
  };
}

export async function listAltSiteTargetsForSite(siteId: string): Promise<AltSiteTargetRow | null> {
  if (!siteId) return null;
  const { data, error } = await supabase
    .from('alt_site_targets')
    .select('*')
    .eq('site_id', siteId)
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isAltSchemaMissing(error)) return null;
    throw toAltApiError(error);
  }
  return data ? normalizeSiteTarget(data as Partial<AltSiteTargetRow>) : null;
}

export async function fetchGrokbotStatus(params: {
  site_id?: string | null;
  run_id?: string | null;
}): Promise<AltGrokbotStatusResponse> {
  return invokeAltFunction<AltGrokbotStatusResponse>('grokbot_status', {
    site_id: params.site_id || undefined,
    run_id: params.run_id || undefined,
  });
}

export async function executeGrokbotFill(params: {
  run_id: string;
  suggestion_ids: string[];
  site_target_id?: string | null;
  publish?: boolean;
  enqueue_offline?: boolean;
}): Promise<AltGrokbotFillResponse> {
  return invokeAltFunction<AltGrokbotFillResponse>('grokbot_fill', {
    run_id: params.run_id,
    suggestion_ids: params.suggestion_ids,
    site_target_id: params.site_target_id || undefined,
    publish: params.publish === true,
    enqueue_offline: params.enqueue_offline === true,
  });
}

export async function fetchGrokbotTask(taskId: string): Promise<AltGrokbotTaskRow | null> {
  const result = await invokeAltFunction<{ task: AltGrokbotTaskRow | null }>('grokbot_task', {
    task_id: taskId,
  });
  return result?.task ?? null;
}

export async function startShopifyOAuth(params: {
  site_id: string;
  shop_domain: string;
}): Promise<{ authorization_url: string; redirect_uri: string; shop_domain: string }> {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  const headers = await authHeaders();
  let response: Response;
  try {
    response = await fetch(`${supabaseUrl}/functions/v1/shopify-oauth`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'start',
        site_id: params.site_id,
        shop_domain: params.shop_domain,
        return_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }),
    });
  } catch (error) {
    throw new AltApiError(
      'network_error',
      `無法連線 Shopify OAuth：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const body = (await response.json().catch(() => null)) as
    | { ok?: boolean; authorization_url?: string; redirect_uri?: string; shop_domain?: string; code?: string; error?: string }
    | null;
  if (!response.ok || body?.ok === false || !body?.authorization_url) {
    throw new AltApiError(
      body?.code || `http_${response.status}`,
      body?.error || '無法取得 Shopify OAuth 授權連結',
      response.status,
    );
  }
  return {
    authorization_url: body.authorization_url,
    redirect_uri: body.redirect_uri || '',
    shop_domain: body.shop_domain || params.shop_domain,
  };
}

export type { AltPlatform, AltPlatformMappingStatus };
