/**
 * 社媒自動化營運 · 品牌組與帳號 CRUD（P4／M4-02、M4-03）
 *
 * 前端資料通道：supabase-js 直連（RLS：authenticated 對 social 三表全開）。
 * 不經過 content-social Edge Function —— 那支負責「產稿／審核／標記」，
 * 這裡是純 CRUD，直連能讓編輯即時生效，content-social 的 list 也會在下次輪詢反映。
 *
 * 錯誤一律轉成可顯示的中文訊息：
 *   - 組名重複 / 同平台 handle 重複 → 明確講是哪一個
 *   - 資料表未建立（42P01）→ isContentSchemaMissing 讓畫面降級
 */

import { supabase } from '@/lib/supabase';
import {
  HONG_KONG_TIME_ZONE,
  todayInZone,
  zonedWallTimeToUtc,
} from '@/lib/contentFormat.ts';
import {
  ContentApiError,
  invokeContentFunction,
  isContentApiError,
  isContentSchemaMissing,
} from '@/lib/contentApi.ts';
import {
  buildSocialDirectory,
  normalizeSocialGroupName,
  normalizeSocialHandle,
  type SocialAccountRow,
  type SocialGroupMemberRow,
  type SocialGroupRow,
  type SocialDirectory,
  type SocialLoginStatus,
} from './contentSocialGroups.ts';
import {
  normalizeDelayMinutes,
  normalizeDistributionLimit,
  normalizePromotionUrl,
  type SocialPromotionPlan,
} from './contentSocialPromotion.ts';
import {
  normalizeTagLabel,
  sanitizeGroupTags,
  type ContentTag,
  type ContentTagKind,
} from './contentTags.ts';
import type {
  ReschedulePackageInput,
  ReschedulePackageResult,
  StudioDetail,
  UpdateGroupInput,
} from './contentWorkbench.ts';

import type {
  SocialOAuthProvider,
  SocialOAuthProviderStatus,
} from './contentSocialOAuth.ts';

const GROUP_COLUMNS =
  'id, name, description, archived, target_site_id, promotion_url, promotion_plan, ' +
  'promotion_analyzed_at, promotion_analysis_error, ' +
  'group_tags, group_angle_note, daily_distribution_limit, default_delay_minutes, ' +
  'autopilot_level, include_keywords, exclude_keywords, relevance_threshold, example_urls, ' +
  'created_at, updated_at';
const ACCOUNT_COLUMNS =
  'id, brand_id, platform, handle, display_name, login_status, last_checked_at, archived, notes, site_id, created_at, updated_at, ' +
  'credential_status, credential_kind, credential_expires_at, credential_fingerprint, credential_updated_at';
const MEMBER_COLUMNS = 'group_id, account_id, created_at';

type PostgrestLikeError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};

/** 把 PostgREST 錯誤轉成使用者看得懂的訊息，同時保留 code 供上層判斷 */
export function socialApiErrorMessage(error: unknown): string {
  if (error instanceof ContentApiError) return error.message;
  const shape = (error ?? {}) as PostgrestLikeError;
  const text = [shape.message, shape.details, shape.hint].filter(Boolean).join(' ');
  if (String(shape.code) === '23505') {
    if (/content_social_groups_name_key|group.*name/i.test(text)) {
      return '已經有同名組，請換一個名稱';
    }
    if (/content_social_accounts_platform_handle_key|platform.*handle/i.test(text)) {
      return '這個平台已經有相同帳號（@handle），請確認是否已在其他組';
    }
    return '資料重複，請重新整理後再試';
  }
  if (String(shape.code) === '23503') {
    return '找不到對應的組或帳號（可能已被刪除），請重新整理';
  }
  if (isContentSchemaMissing(error)) {
    return '功能尚未啟用：請先執行 content_social migration';
  }
  return shape.message || '操作失敗，請稍後再試';
}

function toSocialApiError(error: unknown): ContentApiError {
  if (error instanceof ContentApiError) return error;
  const shape = (error ?? {}) as PostgrestLikeError;
  return new ContentApiError(shape.code || 'social_api_error', socialApiErrorMessage(error));
}

function ensureNoError(error: PostgrestLikeError | null): void {
  if (error) throw toSocialApiError(error);
}

// ============================================================
// 讀取
// ============================================================

export async function fetchSocialDirectory(): Promise<SocialDirectory> {
  try {
    const today = todayInZone(HONG_KONG_TIME_ZONE);
    const dayStart = zonedWallTimeToUtc(today, '00:00', HONG_KONG_TIME_ZONE).toISOString();
    const [groupsRes, accountsRes, membersRes, postsRes] = await Promise.all([
      supabase.from('content_social_groups').select(GROUP_COLUMNS).order('name', { ascending: true }),
      supabase
        .from('content_social_accounts')
        .select(ACCOUNT_COLUMNS)
        .order('platform', { ascending: true })
        .order('handle', { ascending: true }),
      supabase.from('content_social_group_members').select(MEMBER_COLUMNS),
      // 今日各組已產幾篇（只讀；失敗時當 0，不讓目錄整頁失敗）
      supabase
        .from('content_social_posts')
        .select('group_id')
        .gte('created_at', dayStart)
        .not('group_id', 'is', null)
        .limit(5000),
    ]);
    ensureNoError(groupsRes.error);
    ensureNoError(accountsRes.error);
    ensureNoError(membersRes.error);

    const todayCountByGroup = new Map<string, number>();
    if (!postsRes.error) {
      for (const row of (postsRes.data ?? []) as { group_id: string | null }[]) {
        if (!row.group_id) continue;
        todayCountByGroup.set(row.group_id, (todayCountByGroup.get(row.group_id) ?? 0) + 1);
      }
    }

    const groups = ((groupsRes.data ?? []) as unknown as SocialGroupRow[]).map((group) => ({
      ...group,
      today_post_count: todayCountByGroup.get(group.id) ?? 0,
    }));

    return buildSocialDirectory({
      groups,
      accounts: (accountsRes.data ?? []) as unknown as SocialAccountRow[],
      members: (membersRes.data ?? []) as unknown as SocialGroupMemberRow[],
    });
  } catch (error) {
    throw toSocialApiError(error);
  }
}

// ============================================================
// 組
// ============================================================

export interface SocialGroupEditorPatch {
  name?: string;
  description?: string | null;
  targetSiteId?: string | null;
  promotionUrl?: string | null;
  /** V2：分組自訂切角標籤（主站固定標籤會自動剔除） */
  groupTags?: readonly string[];
  /** V2：分組受眾人設與口吻補充 */
  groupAngleNote?: string | null;
  /** V2：每日最多承接幾篇主文分流；0 = 跟隨主站全部 */
  dailyDistributionLimit?: number;
  /** V2：相對主文發佈時間的預設錯峰延遲（分鐘） */
  defaultDelayMinutes?: number;
  /** V2：儲存後把該組待審分流包標記為建議重寫（走 content-social:update_group） */
  markStale?: boolean;
  autopilotLevel?: number;
  includeKeywords?: readonly string[];
  excludeKeywords?: readonly string[];
  relevanceThreshold?: number;
  exampleUrls?: readonly string[];
}

/** 讀取站點當下的主站固定標籤；查不到回空字串（分組標籤清洗仍可運作）。 */
async function fetchSitePrimaryTag(siteId: string): Promise<string> {
  const id = (siteId || '').trim();
  if (!id) return '';
  const { data, error } = await supabase
    .from('content_sites')
    .select('primary_tag')
    .eq('website_profile_id', id)
    .maybeSingle();
  ensureNoError(error);
  return String((data as { primary_tag?: string | null } | null)?.primary_tag ?? '').trim();
}

/** 分組目前綁定的主站；用於 patch 未帶 targetSiteId 時解析主站標籤。 */
async function fetchGroupTargetSiteId(groupId: string): Promise<string> {
  const { data, error } = await supabase
    .from('content_social_groups')
    .select('target_site_id')
    .eq('id', groupId)
    .maybeSingle();
  ensureNoError(error);
  return String((data as { target_site_id?: string | null } | null)?.target_site_id ?? '').trim();
}

export async function createSocialGroup(input: {
  name: string;
  description?: string | null;
  targetSiteId?: string | null;
  promotionUrl?: string | null;
  groupTags?: readonly string[];
  groupAngleNote?: string | null;
  dailyDistributionLimit?: number;
  defaultDelayMinutes?: number;
}): Promise<SocialGroupRow> {
  const name = normalizeSocialGroupName(input.name);
  const promotionUrl = normalizePromotionUrl(input.promotionUrl);
  if (input.promotionUrl != null && String(input.promotionUrl).trim() && !promotionUrl) {
    throw new ContentApiError('invalid_promotion_url', '推廣連結必須是有效的 http(s) 網址');
  }
  const targetSiteId = (input.targetSiteId ?? '').trim() || null;
  const primaryTag = targetSiteId ? await fetchSitePrimaryTag(targetSiteId) : '';
  const groupTags = input.groupTags !== undefined ? sanitizeGroupTags(primaryTag, input.groupTags) : undefined;
  const { data, error } = await supabase
    .from('content_social_groups')
    .insert({
      name,
      description: (input.description ?? '').trim() || null,
      target_site_id: targetSiteId,
      promotion_url: promotionUrl,
      ...(groupTags !== undefined ? { group_tags: groupTags } : {}),
      ...(input.groupAngleNote !== undefined
        ? { group_angle_note: (input.groupAngleNote ?? '').trim() || null }
        : {}),
      ...(input.dailyDistributionLimit !== undefined
        ? { daily_distribution_limit: normalizeDistributionLimit(input.dailyDistributionLimit) }
        : {}),
      ...(input.defaultDelayMinutes !== undefined
        ? { default_delay_minutes: normalizeDelayMinutes(input.defaultDelayMinutes) }
        : {}),
    })
    .select(GROUP_COLUMNS)
    .single();
  ensureNoError(error);
  return data as unknown as SocialGroupRow;
}

export async function updateSocialGroup(
  groupId: string,
  patch: SocialGroupEditorPatch,
): Promise<SocialGroupRow> {
  const payload: Record<string, unknown> = {};
  if (patch.name !== undefined) payload.name = normalizeSocialGroupName(patch.name);
  if (patch.description !== undefined) payload.description = (patch.description ?? '').trim() || null;
  if (patch.targetSiteId !== undefined) {
    payload.target_site_id = (patch.targetSiteId ?? '').trim() || null;
  }
  if (patch.dailyDistributionLimit !== undefined) {
    payload.daily_distribution_limit = normalizeDistributionLimit(patch.dailyDistributionLimit);
  }
  if (patch.defaultDelayMinutes !== undefined) {
    payload.default_delay_minutes = normalizeDelayMinutes(patch.defaultDelayMinutes);
  }
  if (patch.groupAngleNote !== undefined) {
    payload.group_angle_note = (patch.groupAngleNote ?? '').trim().slice(0, 500) || null;
  }
  if (patch.groupTags !== undefined) {
    // 主站固定標籤以「切換後的主站」為準；未指定站點時讀目前綁定的主站。
    const siteId =
      patch.targetSiteId !== undefined
        ? (patch.targetSiteId ?? '').trim()
        : await fetchGroupTargetSiteId(groupId);
    const primaryTag = siteId ? await fetchSitePrimaryTag(siteId) : '';
    payload.group_tags = sanitizeGroupTags(primaryTag, patch.groupTags);
  }
  if (patch.autopilotLevel !== undefined) {
    const level = Math.trunc(Number(patch.autopilotLevel));
    payload.autopilot_level = level === 0 || level === 1 ? level : 2;
  }
  if (patch.includeKeywords !== undefined) payload.include_keywords = [...patch.includeKeywords];
  if (patch.excludeKeywords !== undefined) payload.exclude_keywords = [...patch.excludeKeywords];
  if (patch.relevanceThreshold !== undefined) {
    const threshold = Math.trunc(Number(patch.relevanceThreshold));
    payload.relevance_threshold = Number.isFinite(threshold) ? Math.max(0, Math.min(100, threshold)) : 60;
  }
  if (patch.exampleUrls !== undefined) {
    payload.example_urls = [...patch.exampleUrls].filter((url) => /^https?:\/\//i.test(url)).slice(0, 3);
  }
  if (patch.promotionUrl !== undefined) {
    const raw = (patch.promotionUrl ?? '').trim();
    const promotionUrl = normalizePromotionUrl(raw);
    if (raw && !promotionUrl) {
      throw new ContentApiError('invalid_promotion_url', '推廣連結必須是有效的 http(s) 網址');
    }
    payload.promotion_url = promotionUrl;
    // 連結一改（或清空）就作廢舊分析，避免用錯的 anchor／角度生成內容
    payload.promotion_plan = null;
    payload.promotion_analyzed_at = null;
    payload.promotion_analysis_error = null;
  }
  if (Object.keys(payload).length === 0 && patch.markStale !== true) {
    throw new ContentApiError('invalid_patch', '沒有要更新的欄位');
  }

  let updated: SocialGroupRow | null = null;
  if (Object.keys(payload).length > 0) {
    const { data, error } = await supabase
      .from('content_social_groups')
      .update(payload)
      .eq('id', groupId)
      .select(GROUP_COLUMNS)
      .single();
    ensureNoError(error);
    updated = data as unknown as SocialGroupRow;
  }

  if (patch.markStale === true) {
    await invokeContentFunction<UpdateGroupInput>('content-social', {
      action: 'update_group',
      group_id: groupId,
      mark_stale: true,
    });
  }

  if (updated) return updated;
  const { data, error } = await supabase
    .from('content_social_groups')
    .select(GROUP_COLUMNS)
    .eq('id', groupId)
    .single();
  ensureNoError(error);
  return data as unknown as SocialGroupRow;
}

export async function setSocialGroupArchived(groupId: string, archived: boolean): Promise<SocialGroupRow> {
  const { data, error } = await supabase
    .from('content_social_groups')
    .update({ archived })
    .eq('id', groupId)
    .select(GROUP_COLUMNS)
    .single();
  ensureNoError(error);
  return data as unknown as SocialGroupRow;
}

/** V2：該組目前待審／需修改的分流包數量（決定是否提示「標記為建議重寫」）。 */
export async function countSocialGroupPendingReviews(groupId: string): Promise<number> {
  const { count, error } = await supabase
    .from('content_social_posts')
    .select('id', { count: 'exact', head: true })
    .eq('group_id', groupId)
    .in('status', ['pending_review', 'changes_requested']);
  ensureNoError(error);
  return count ?? 0;
}

/** V2：把該組待審分流包標記為建議重寫（走 content-social:update_group 的 mark_stale）。 */
export async function markSocialGroupPendingStale(groupId: string): Promise<void> {
  await updateSocialGroup(groupId, { markStale: true });
}

export interface SocialPromotionAnalysisResult {
  group: SocialGroupRow;
  plan: SocialPromotionPlan | null;
  source: {
    title: string;
    description: string;
    final_url: string;
    text_chars: number;
  };
  cached?: boolean;
}

/**
 * 分析組的推廣連結落地頁，產生 promotion_plan。
 * 只由 Edge Function 抓取與呼叫模型；前端只傳 group_id（避免任意 URL SSRF）。
 */
export async function analyzeSocialGroupPromotion(
  groupId: string,
  options?: { force?: boolean },
): Promise<SocialPromotionAnalysisResult> {
  if (!groupId) throw new ContentApiError('invalid_group_id', '缺少組 ID');
  return invokeContentFunction<SocialPromotionAnalysisResult>('content-social', {
    action: 'analyze_promotion',
    group_id: groupId,
    force: options?.force === true,
  });
}

// ============================================================
// 組成員
// ============================================================

export async function addSocialGroupMembers(groupId: string, accountIds: readonly string[]): Promise<void> {
  const ids = [...new Set(accountIds.filter(Boolean))];
  if (ids.length === 0) return;
  const { error } = await supabase
    .from('content_social_group_members')
    .upsert(
      ids.map((accountId) => ({ group_id: groupId, account_id: accountId })),
      { onConflict: 'group_id,account_id', ignoreDuplicates: true },
    );
  ensureNoError(error);
}

export async function removeSocialGroupMember(groupId: string, accountId: string): Promise<void> {
  const { error } = await supabase
    .from('content_social_group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('account_id', accountId);
  ensureNoError(error);
}

// ============================================================
// 帳號
// ============================================================

export interface CreateSocialAccountInput {
  platform: SocialAccountRow['platform'];
  handle: string;
  displayName?: string | null;
  /** 未給時預設 unknown（待人工核對） */
  loginStatus?: SocialLoginStatus;
  /** Framer 主站，指向 content_sites.website_profile_id */
  siteId?: string | null;
}

export interface CreateSocialAccountsResult {
  created: SocialAccountRow[];
  errors: { handle: string; message: string }[];
}

/**
 * 批量新增帳號（逐筆 insert，單筆重複不影響其他筆）。
 * 若給了 groupId，成功建立的帳號會同時加入該組。
 */
export async function createSocialAccounts(
  rows: readonly CreateSocialAccountInput[],
  options: { groupId?: string | null } = {},
): Promise<CreateSocialAccountsResult> {
  const created: SocialAccountRow[] = [];
  const errors: CreateSocialAccountsResult['errors'] = [];

  for (const row of rows) {
    const handle = normalizeSocialHandle(row.handle);
    if (!handle) {
      errors.push({ handle: row.handle, message: '缺少平台帳號' });
      continue;
    }
    const loginStatus: SocialLoginStatus = ['active', 'expired', 'unknown'].includes(
      String(row.loginStatus ?? ''),
    )
      ? (row.loginStatus as SocialLoginStatus)
      : 'unknown';
    const { data, error } = await supabase
      .from('content_social_accounts')
      .insert({
        platform: row.platform,
        handle,
        display_name: (row.displayName ?? '').trim() || null,
        login_status: loginStatus,
        site_id: row.siteId?.trim() || null,
      })
      .select(ACCOUNT_COLUMNS)
      .single();
    if (error) {
      errors.push({ handle, message: socialApiErrorMessage(error) });
      continue;
    }
    created.push(data as unknown as SocialAccountRow);
  }

  const groupId = options.groupId || '';
  if (groupId && created.length > 0) {
    await addSocialGroupMembers(groupId, created.map((account) => account.id));
  }

  return { created, errors };
}

export async function updateSocialAccount(
  accountId: string,
  patch: {
    platform?: SocialAccountRow['platform'];
    handle?: string;
    display_name?: string | null;
    login_status?: SocialAccountRow['login_status'];
    notes?: string | null;
    archived?: boolean;
  },
): Promise<SocialAccountRow> {
  const payload: Record<string, unknown> = {};
  if (patch.platform !== undefined) payload.platform = patch.platform;
  if (patch.handle !== undefined) payload.handle = normalizeSocialHandle(patch.handle);
  if (patch.display_name !== undefined) payload.display_name = (patch.display_name ?? '').trim() || null;
  if (patch.login_status !== undefined) {
    payload.login_status = patch.login_status;
    payload.last_checked_at = new Date().toISOString();
  }
  if (patch.notes !== undefined) payload.notes = (patch.notes ?? '').trim() || null;
  if (patch.archived !== undefined) payload.archived = patch.archived;
  if (Object.keys(payload).length === 0) {
    throw new ContentApiError('invalid_patch', '沒有要更新的欄位');
  }

  const { data, error } = await supabase
    .from('content_social_accounts')
    .update(payload)
    .eq('id', accountId)
    .select(ACCOUNT_COLUMNS)
    .single();
  ensureNoError(error);
  return data as unknown as SocialAccountRow;
}

/**
 * 設定帳號所屬組（多選）。
 * 以 diff 方式只做必要的 add／remove，避免「先刪後插」中途失敗造成歸屬全失。
 */
export async function syncSocialAccountGroups(
  accountId: string,
  nextGroupIds: readonly string[],
): Promise<void> {
  const { data, error } = await supabase
    .from('content_social_group_members')
    .select('group_id')
    .eq('account_id', accountId);
  ensureNoError(error);

  const current = new Set((data ?? []).map((row) => String((row as { group_id: string }).group_id)));
  const next = new Set(nextGroupIds.filter(Boolean));
  const toAdd = [...next].filter((groupId) => !current.has(groupId));
  const toRemove = [...current].filter((groupId) => !next.has(groupId));

  for (const groupId of toAdd) {
    const { error: addError } = await supabase
      .from('content_social_group_members')
      .insert({ group_id: groupId, account_id: accountId });
    if (addError && String(addError.code) !== '23505') ensureNoError(addError);
  }
  for (const groupId of toRemove) {
    await removeSocialGroupMember(groupId, accountId);
  }
}

export function isSocialSchemaMissingError(error: unknown): boolean {
  return isContentSchemaMissing(error);
}

export function isSocialApiError(error: unknown): error is ContentApiError {
  return isContentApiError(error);
}

// ============================================================
// 登入憑證（半自動，M4-03）
//
// 透過 content-social Edge Function：
//   - save_credential       ：加密儲存（前端永不讀回明文）
//   - clear_credential      ：刪除密文並恢復「未設定」
//   - diagnose_credentials  ：解密自檢 + 到期日判斷（不呼叫平台 API）
// ============================================================

export type SocialCredentialKind = 'oauth_token' | 'app_password' | 'manual_note';

export interface SocialCredentialMeta {
  account_id: string;
  kind: string;
  credential_status: 'active' | 'expiring' | 'expired' | 'invalid';
  credential_expires_at: string | null;
  credential_fingerprint: string | null;
  days_left: number | null;
  checked_at: string;
}

export interface SocialCredentialDiagnoseItem {
  account_id: string;
  handle: string;
  platform: string;
  credential_status: 'none' | 'active' | 'expiring' | 'expired' | 'invalid';
  credential_expires_at: string | null;
  days_left: number | null;
  login_status: string | null;
  last_error: string | null;
}

export interface SocialCredentialDiagnoseResult {
  checked_at: string;
  summary: {
    accounts: number;
    with_credential: number;
    active: number;
    expiring: number;
    expired: number;
    invalid: number;
    missing: number;
  };
  accounts: SocialCredentialDiagnoseItem[];
}

/** 儲存憑證；expiresAt 接受 `YYYY-MM-DD`（當天 23:59 HKT 到期）或 ISO 時間 */
export async function saveSocialAccountCredential(input: {
  accountId: string;
  secret: string;
  expiresAt?: string | null;
  kind?: SocialCredentialKind;
}): Promise<SocialCredentialMeta> {
  const secret = (input.secret || '').trim();
  if (!secret) throw new ContentApiError('missing_secret', '請貼上平台憑證（access token／應用程式密碼）');
  return invokeContentFunction<SocialCredentialMeta>('content-social', {
    action: 'save_credential',
    account_id: input.accountId,
    secret,
    ...(input.expiresAt ? { expires_at: input.expiresAt } : {}),
    ...(input.kind ? { kind: input.kind } : {}),
  });
}

export async function clearSocialAccountCredential(accountId: string): Promise<void> {
  await invokeContentFunction('content-social', {
    action: 'clear_credential',
    account_id: accountId,
  });
}

/** 批次（或單一）檢測；不傳 accountId = 全部未歸檔帳號（上限 500） */
export async function diagnoseSocialAccountCredentials(
  accountId?: string | null,
): Promise<SocialCredentialDiagnoseResult> {
  return invokeContentFunction<SocialCredentialDiagnoseResult>('content-social', {
    action: 'diagnose_credentials',
    ...(accountId ? { account_id: accountId } : {}),
  });
}

// ============================================================
// 半自動交付頁（C）
// ============================================================

export interface SocialDeliveryPost {
  id: string;
  title: string;
  body_md: string;
  status: string;
  scheduled_at: string | null;
  group_name: string | null;
  event_title: string | null;
  cover_asset_id: string | null;
  cover_url: string | null;
  targets: Array<{
    id: string;
    account_id: string;
    platform: string;
    handle: string;
    display_name: string | null;
    copy_text: string;
    status: string;
    published_url: string | null;
    published_at: string | null;
  }>;
}

export interface SocialDeliveryResponse {
  post: SocialDeliveryPost;
  generated_at: string;
}

/** 交付頁資料（只讀） */
export async function fetchSocialDelivery(postId: string): Promise<SocialDeliveryResponse> {
  return invokeContentFunction<SocialDeliveryResponse>('content-social', {
    action: 'delivery',
    post_id: postId,
  });
}

/** 標記已發（整批或單一帳號；可附平台連結） */
export async function markSocialTargetPublished(
  postId: string,
  targetId?: string | null,
  url?: string | null,
): Promise<void> {
  await invokeContentFunction('content-social', {
    action: 'mark',
    post_id: postId,
    ...(targetId ? { target_id: targetId } : {}),
    ...(url ? { url } : {}),
  });
}

/** 回各 provider 是否已設定（缺哪些 secrets） */
export async function fetchSocialOAuthProviders(): Promise<SocialOAuthProviderStatus[]> {
  const result = await invokeContentFunction<{ providers: SocialOAuthProviderStatus[] }>(
    'content-social',
    { action: 'oauth_providers' },
  );
  return Array.isArray(result?.providers) ? result.providers : [];
}

export interface SocialOAuthStartResult {
  provider: SocialOAuthProvider;
  provider_label: string;
  authorization_url: string;
  state: string;
  redirect_uri: string;
  expires_at: string;
  expires_minutes: number;
}

/** 發起 OAuth：回平台授權 URL（由前端開 popup） */
export async function startSocialOAuth(accountId: string): Promise<SocialOAuthStartResult> {
  return invokeContentFunction<SocialOAuthStartResult>('content-social', {
    action: 'oauth_start',
    account_id: accountId,
    return_origin: typeof window === 'undefined' ? undefined : window.location.origin,
  });
}

/** OAuth callback 頁用：用 code + state 換 token 並加密落庫 */
export async function completeSocialOAuth(
  code: string,
  state: string,
): Promise<SocialCredentialMeta & { provider: SocialOAuthProvider; provider_label: string; account_id: string }> {
  return invokeContentFunction('content-social', {
    action: 'oauth_callback',
    code,
    state,
  });
}

// ============================================================
// V2：主站固定標籤字典（content-sites:list_tags / create_tag）
// ============================================================

/** 未歸檔的內容標籤（含 site_primary / group_angle）；失敗由呼叫端 fallback。 */
export async function fetchContentTags(): Promise<ContentTag[]> {
  const result = await invokeContentFunction<{ tags?: ContentTag[] }>('content-sites', {
    action: 'list_tags',
  });
  const tags = Array.isArray(result?.tags) ? result.tags : [];
  return tags.filter((tag) => !tag.archived);
}

/** 新增標籤（label 重複時後端回 409 tag_exists）。 */
export async function createContentTag(input: {
  label: string;
  kind: ContentTagKind;
  colorToken?: ContentTag['color_token'];
  promptHint?: string | null;
}): Promise<ContentTag> {
  const label = normalizeTagLabel(input.label);
  if (!label) throw new ContentApiError('invalid_tag_label', '請輸入標籤名稱');
  const result = await invokeContentFunction<{ tag?: ContentTag }>('content-sites', {
    action: 'create_tag',
    label,
    kind: input.kind,
    ...(input.colorToken ? { color_token: input.colorToken } : {}),
    ...(input.promptHint ? { prompt_hint: input.promptHint } : {}),
  });
  if (!result?.tag) throw new ContentApiError('tag_missing', '新增標籤失敗，請稍後再試');
  return result.tag;
}

// ============================================================
// V2：統一工作台 / 審核工作室 / 排期同步
// ============================================================

/** 統一審核工作室完整資料（主文＋全部分組）；articleId / postId 二擇一。 */
export async function fetchStudioDetail(input: {
  articleId?: string | null;
  postId?: string | null;
}): Promise<StudioDetail> {
  const articleId = (input.articleId ?? '').trim();
  const postId = (input.postId ?? '').trim();
  if (!articleId && !postId) {
    throw new ContentApiError('missing_target', '缺少 article_id 或 post_id');
  }
  return invokeContentFunction<StudioDetail>('content-social', {
    action: 'studio_detail',
    ...(articleId ? { article_id: articleId } : {}),
    ...(postId ? { post_id: postId } : {}),
  });
}

/** 主文與分組排期同步平移（日曆拖曳）；回傳 synced_post_ids 供 UI 顯示同步組數。 */
export async function fetchSocialReschedulePackage(
  input: ReschedulePackageInput,
): Promise<ReschedulePackageResult> {
  const articleId = (input.article_id ?? '').trim();
  const postId = (input.post_id ?? '').trim();
  if (!articleId && !postId) {
    throw new ContentApiError('missing_target', '缺少 article_id 或 post_id');
  }
  if (!input.scheduled_at) {
    throw new ContentApiError('missing_scheduled_at', '缺少新的排期時間');
  }
  return invokeContentFunction<ReschedulePackageResult>('content-social', {
    action: 'reschedule_package',
    ...(articleId ? { article_id: articleId } : {}),
    ...(postId ? { post_id: postId } : {}),
    scheduled_at: input.scheduled_at,
    sync_distributions: input.sync_distributions !== false,
  });
}
