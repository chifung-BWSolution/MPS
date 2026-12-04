/**
 * ALT Pilot · 同步流程的共用判斷（純函式）
 *
 * 這裡不放平台 API，只放「什麼時候可以同步、什麼情況算衝突、UI 按鈕何時該停用」，
 * 讓 Edge Function 與前端用同一套規則，避免兩邊判斷不一致。
 */

import { normalizeForCompare, normalizeWhitespace } from './altText.ts';
import type {
  AltPlatform,
  AltPreflightItem,
  AltPreflightResult,
  AltSuggestionRow,
  AltSyncItemRow,
  AltSyncItemStatus,
  AltSyncJobRow,
  AltSyncSummary,
} from './altTypes.ts';

/** 映射狀態的寬鬆型別，方便在 DB 字串與 UI 之間轉換。 */
export type AltMappingStatusLike = AltPreflightItem['mapping_status'];

const MAPPING_STATUSES = new Set<AltMappingStatusLike>([
  'mapped',
  'ambiguous',
  'unsupported',
  'not_found',
  'unmapped',
]);

const ITEM_STATUSES = new Set<AltSyncItemStatus>([
  'pending',
  'ready',
  'conflict',
  'unsupported',
  'syncing',
  'succeeded',
  'failed',
  'skipped',
]);

export function asMappingStatus(value: unknown): AltMappingStatusLike {
  const raw = String(value ?? '').trim() as AltMappingStatusLike;
  return MAPPING_STATUSES.has(raw) ? raw : 'unmapped';
}

export function asItemStatus(value: unknown): AltSyncItemStatus {
  const raw = String(value ?? '').trim() as AltSyncItemStatus;
  return ITEM_STATUSES.has(raw) ? raw : 'pending';
}

export function asPlatform(value: unknown): AltPlatform {
  const raw = String(value ?? '').trim();
  if (
    raw === 'framer' ||
    raw === 'shopify' ||
    raw === 'wordpress' ||
    raw === 'webflow' ||
    raw === 'readdy' ||
    raw === 'beauty100' ||
    raw === 'next_custom' ||
    raw === 'manual'
  ) {
    return raw;
  }
  return 'unknown';
}

/** 批准後要送進 preflight 的目標 ALT。 */
export function targetAltOf(suggestion: AltSuggestionRow): string {
  return normalizeWhitespace(suggestion.final_alt || suggestion.suggested_alt || '');
}

/**
 * 衝突判斷：平台目前 ALT 與分析當下保存的 before ALT 不同 → 有人改過，
 * 不可自動覆蓋。比較用 normalizeForCompare，避免全形／標點差異造成假衝突。
 */
export function hasBaselineConflict(input: {
  beforeAlt: string;
  platformCurrentAlt: string;
  mappingStatus?: AltMappingStatusLike;
}): boolean {
  if (input.mappingStatus && input.mappingStatus !== 'mapped') return false;
  return normalizeForCompare(input.beforeAlt) !== normalizeForCompare(input.platformCurrentAlt);
}

export function conflictReason(input: {
  beforeAlt: string;
  platformCurrentAlt: string;
  mappingStatus?: AltMappingStatusLike;
}): string {
  if (!hasBaselineConflict(input)) return '';
  return `平台目前的 ALT 與分析時不同（分析：${input.beforeAlt || '（空白）'}／現在：${input.platformCurrentAlt || '（空白）'}），已標記衝突，不會自動覆蓋。`;
}

/**
 * 決定單一同步項目的初始狀態。
 * 只有 mapped 才能 ready；mapping 不明就是 unsupported／ambiguous；衝突優先於 ready。
 */
export function resolveInitialItemStatus(input: {
  mappingStatus: AltMappingStatusLike;
  beforeAlt: string;
  platformCurrentAlt: string;
}): AltSyncItemStatus {
  if (input.mappingStatus === 'unsupported' || input.mappingStatus === 'ambiguous') return 'unsupported';
  if (input.mappingStatus === 'not_found') return 'unsupported';
  if (input.mappingStatus !== 'mapped') return 'unsupported';
  return hasBaselineConflict(input) ? 'conflict' : 'ready';
}

export function summarizePreflightItems(items: readonly AltPreflightItem[]): AltSyncSummary {
  const summary: AltSyncSummary = {
    total: items.length,
    ready: 0,
    conflict: 0,
    unsupported: 0,
    succeeded: 0,
    failed: 0,
    pending: 0,
  };
  for (const item of items) {
    if (item.status === 'ready') summary.ready += 1;
    else if (item.status === 'conflict') summary.conflict += 1;
    else if (item.status === 'unsupported' || item.status === 'skipped') summary.unsupported += 1;
    else if (item.status === 'succeeded') summary.succeeded += 1;
    else if (item.status === 'failed') summary.failed += 1;
    else summary.pending += 1;
  }
  return summary;
}

export function summarizeSyncItems(items: readonly AltSyncItemRow[]): AltSyncSummary {
  return summarizePreflightItems(
    items.map((item) => ({
      suggestion_id: item.suggestion_id || '',
      image_key: item.image_key,
      image_url: item.image_url,
      filename: '',
      location: 'unknown',
      after_alt: item.after_alt,
      before_alt: item.before_alt,
      platform_current_alt: item.platform_current_alt,
      mapping_method: item.mapping_method,
      mapping_status: item.mapping_status,
      mapping_note: item.mapping_note,
      external_object_id: item.external_object_id,
      baseline_hash: item.baseline_hash,
      status: item.status,
      conflict_reason: item.status === 'conflict' ? item.error_message : '',
    })),
  );
}

export function canSyncPreflight(preflight: AltPreflightResult | null | undefined): boolean {
  if (!preflight) return false;
  if (!preflight.can_sync) return false;
  if (preflight.summary.ready <= 0) return false;
  return true;
}

/**
 * UI 按鈕狀態。`reason` 會顯示在按鈕 tooltip，讓「為什麼不能按」有明確答案。
 */
export interface AltSyncButtonState {
  enabled: boolean;
  reason: string;
}

export function preflightButtonState(input: {
  approvedCount: number;
  targetReady: boolean;
  targetReasons: string[];
  platform: AltPlatform;
  busy: boolean;
}): AltSyncButtonState {
  if (input.busy) return { enabled: false, reason: '正在處理中' };
  if (!input.targetReady) {
    return { enabled: false, reason: input.targetReasons[0] || '站點尚未設定同步' };
  }
  if (input.platform !== 'framer' && input.platform !== 'shopify') {
    return { enabled: false, reason: '這個平台暫不支援自動寫入，請用 CSV／手動指引' };
  }
  if (input.approvedCount <= 0) return { enabled: false, reason: '先批准至少一張 ALT' };
  return { enabled: true, reason: '' };
}

export function syncButtonState(input: {
  preflight: AltPreflightResult | null;
  alreadySucceeded: boolean;
  busy: boolean;
}): AltSyncButtonState {
  if (input.busy) return { enabled: false, reason: '正在同步中' };
  if (!input.preflight) return { enabled: false, reason: '請先執行 preflight 預檢' };
  if (input.alreadySucceeded) return { enabled: false, reason: '這次同步已完成；如需重試請用逐項重試' };
  if (input.preflight.summary.ready <= 0) {
    return { enabled: false, reason: '沒有可同步的項目（全部衝突或不支援）' };
  }
  return { enabled: true, reason: '' };
}

export function retryButtonState(item: AltSyncItemRow | null | undefined): AltSyncButtonState {
  if (!item) return { enabled: false, reason: '找不到同步項目' };
  if (item.status === 'succeeded') return { enabled: false, reason: '已同步成功，不需要重試' };
  if (item.status === 'conflict') return { enabled: false, reason: '內容衝突，需重新分析或手動處理' };
  if (item.status === 'unsupported') return { enabled: false, reason: '平台不支援自動寫入' };
  return { enabled: true, reason: '' };
}

/** 平台不得被宣稱成功的情境：有衝突、有不支援、或 Publish 失敗。 */
export function jobStatusAfterSync(input: {
  summary: AltSyncSummary;
  publishStatus: string;
  publishRequired: boolean;
}): 'succeeded' | 'partial' | 'failed' {
  const attempted = input.summary.succeeded + input.summary.failed;
  if (attempted === 0) return 'failed';
  if (input.summary.failed > 0) return input.summary.succeeded > 0 ? 'partial' : 'failed';
  if (input.publishRequired && input.publishStatus !== 'published') {
    return input.summary.succeeded > 0 ? 'partial' : 'failed';
  }
  if (input.summary.conflict > 0 || input.summary.unsupported > 0) {
    return input.summary.succeeded > 0 ? 'partial' : 'failed';
  }
  return 'succeeded';
}

/** 給 UI 的一句話：同步結果、Publish 結果與讀回要分開講。 */
export function formatSyncOutcome(input: {
  status: string;
  summary: AltSyncSummary;
  publishStatus: string;
  publishNote?: string;
}): string {
  const parts: string[] = [];
  if (input.status === 'succeeded') parts.push(`已同步 ${input.summary.succeeded}/${input.summary.total}`);
  else if (input.status === 'partial') parts.push(`部分成功 ${input.summary.succeeded}/${input.summary.total}`);
  else if (input.status === 'failed') parts.push('同步失敗');
  else parts.push('尚未同步');
  if (input.summary.conflict > 0) parts.push(`衝突 ${input.summary.conflict}`);
  if (input.summary.unsupported > 0) parts.push(`不支援 ${input.summary.unsupported}`);
  if (input.summary.failed > 0) parts.push(`失敗 ${input.summary.failed}`);
  if (input.publishStatus === 'published') parts.push('已 Publish');
  else if (input.publishStatus === 'failed') parts.push('Publish 失敗');
  else if (input.publishStatus === 'pending') parts.push('待 Publish');
  if (input.publishNote) parts.push(input.publishNote);
  return parts.join(' · ');
}

/**
 * 取出要送進 preflight 的已批准建議。
 *
 * 注意：**不**依 `platform_mapping_status` 預先排除。映射狀態是 preflight 的產物，
 * 若先排除，使用者就看不到「為什麼不支援」；實際寫入時仍只會處理 mapped 項目。
 * 但「有硬性品質問題」的 ALT 不可進入自動寫入（伺服器端再擋一次，不只靠 UI）。
 */
export function selectPreflightCandidates(suggestions: readonly AltSuggestionRow[]): {
  candidates: AltSuggestionRow[];
  excluded: Array<{ suggestion: AltSuggestionRow; reason: string }>;
} {
  const candidates: AltSuggestionRow[] = [];
  const excluded: Array<{ suggestion: AltSuggestionRow; reason: string }> = [];
  for (const suggestion of suggestions) {
    if (suggestion.status !== 'approved') {
      excluded.push({ suggestion, reason: '尚未批准' });
      continue;
    }
    if (!suggestion.decorative && !normalizeWhitespace(suggestion.final_alt || suggestion.suggested_alt)) {
      excluded.push({ suggestion, reason: '沒有 ALT 內容' });
      continue;
    }
    const hardIssue = (suggestion.issues || []).find((issue) => issue.severity === 'hard');
    if (hardIssue) {
      excluded.push({ suggestion, reason: `硬性品質問題：${hardIssue.message}` });
      continue;
    }
    candidates.push(suggestion);
  }
  return { candidates, excluded };
}
