/**
 * 「新建 / 管理分組」右側滑出抽屜（設計書 §四 模組 7；執行清單 UX-23）
 *
 * 取代原本 670 行的巨型 GroupEditorDialog，拆成 2 個頁籤：
 *   頁籤 1 基本與產稿規則：組名、說明、綁定官網、每日上限（1／3／5／不限）、推廣連結
 *   頁籤 2 成員帳號管理：**目前組內成員可直接 × 移出**、勾選加入現有帳號、
 *                         底部「＋ 找不到賬號？直接新建一個並加入」
 *
 * 建組後可直接順流切到頁籤 2 勾成員，不必關窗重開。
 */

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { useContentSites } from '@/hooks/useContentSites';
import {
  isPrimaryContentSite,
  primarySiteIdentity,
  primarySiteLabel,
} from '@/lib/contentPrimarySites';
import {
  SOCIAL_DESCRIPTION_MAX,
  SOCIAL_GROUP_NAME_MAX,
  groupAccountsByPlatform,
  normalizeSocialHandle,
  normalizeSocialGroupName,
  validateSocialGroupName,
  type BulkAccountRow,
  type SocialAccountWithGroups,
  type SocialGroupWithAccounts,
} from '@/lib/contentSocialGroups.ts';
import {
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_PLATFORM_ORDER,
  socialPlatformLabel,
  type SocialPlatformKey,
} from '@/lib/contentSocialGenerate.ts';
import {
  SOCIAL_DAILY_GENERATION_MAX,
  SOCIAL_PROMOTION_URL_MAX,
  delayMinutesLabel,
  normalizeDailyGenerationLimit,
  normalizeDelayMinutes,
  normalizeDistributionLimit,
  normalizePromotionUrl,
  promotionPlanSummary,
  promotionStatus,
} from '@/lib/contentSocialPromotion.ts';
import {
  CONTENT_GROUP_TAGS_MAX,
  CONTENT_TAG_LABEL_MAX,
  describeEffectiveTags,
  lockedTagClass,
  normalizeTagLabel,
  recommendGroupTags,
  sanitizeGroupTags,
  tagChipClass,
  validateGroupTags,
} from '@/lib/contentTags.ts';
import {
  countSocialGroupPendingReviews,
  fetchContentTags,
  markSocialGroupPendingStale,
  updateSocialGroup,
} from '@/lib/contentSocialApi.ts';
import {
  ConnectionStatusPill,
  FormField,
  InlineAlert,
  MUTED,
  unifiedConnection,
} from './socialAccountsUi';

const LIMIT_PRESETS = [1, 3, 5, 0];

export interface GroupManagerSubmitPayload {
  renameTo?: string;
  description?: string;
  targetSiteId?: string | null;
  promotionUrl?: string | null;
  dailyGenerationLimit?: number;
  /** V2：分組自訂切角標籤（清洗後；不含主站固定標籤） */
  groupTags?: string[];
  /** V2：分組受眾人設與口吻補充 */
  groupAngleNote?: string | null;
  /** V2：每日承接上限（0 = 跟隨主站全部） */
  dailyDistributionLimit?: number;
  /** V2：預設錯峰分鐘數 */
  defaultDelayMinutes?: number;
  /** V2：是否把該組待審分流包標記為建議重寫 */
  markStale?: boolean;
  addAccountIds: string[];
  createRows: BulkAccountRow[];
  analyzePromotion?: boolean;
}

export interface GroupManagerSubmitResult {
  added: number;
  created: number;
  errors: { handle: string; message: string }[];
}

export interface GroupManagerSheetProps {
  open: boolean;
  onClose: () => void;
  group: SocialGroupWithAccounts;
  accounts: readonly SocialAccountWithGroups[];
  groups: readonly SocialGroupWithAccounts[];
  canWrite: boolean;
  initialTab?: 'basic' | 'members';
  onSubmit: (payload: GroupManagerSubmitPayload) => Promise<GroupManagerSubmitResult>;
  /** 立即把成員移出本組（呼叫既有 removeMember，不需要再按儲存） */
  onRemoveMember: (accountId: string) => Promise<void>;
  /** 重新分析推廣連結 */
  onAnalyzePromotion?: () => Promise<void>;
  onEditAccount?: (account: SocialAccountWithGroups) => void;
}

export function GroupManagerSheet({
  open,
  onClose,
  group,
  accounts,
  groups,
  canWrite,
  initialTab = 'basic',
  onSubmit,
  onRemoveMember,
  onAnalyzePromotion,
  onEditAccount,
}: GroupManagerSheetProps) {
  const [tab, setTab] = useState<'basic' | 'members'>(initialTab);
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [targetSiteId, setTargetSiteId] = useState(group.target_site_id ?? '');
  const [promotionUrl, setPromotionUrl] = useState(group.promotion_url ?? '');
  const [dailyLimit, setDailyLimit] = useState(String(group.daily_generation_limit ?? 0));
  // V2：分組標籤與分流規則
  const [groupTags, setGroupTags] = useState<string[]>(group.group_tags ?? []);
  const [angleNote, setAngleNote] = useState(group.group_angle_note ?? '');
  const [distributionLimit, setDistributionLimit] = useState(String(group.daily_distribution_limit ?? 0));
  const [delayMinutes, setDelayMinutes] = useState(String(group.default_delay_minutes ?? 0));
  const [tagDraft, setTagDraft] = useState('');
  const [tagInputOpen, setTagInputOpen] = useState(false);
  const [angleDictionary, setAngleDictionary] = useState<string[]>([]);
  const [pendingStaleCount, setPendingStaleCount] = useState(0);
  const [stalePromptCount, setStalePromptCount] = useState(0);
  const [staleBusy, setStaleBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [createRows, setCreateRows] = useState<BulkAccountRow[]>([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickPlatform, setQuickPlatform] = useState<SocialPlatformKey>('instagram');
  const [quickHandle, setQuickHandle] = useState('');
  const [quickName, setQuickName] = useState('');
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(new Set());
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');

  const { sites } = useContentSites();

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setName(group.name);
    setDescription(group.description ?? '');
    setTargetSiteId(group.target_site_id ?? '');
    setPromotionUrl(group.promotion_url ?? '');
    setDailyLimit(String(group.daily_generation_limit ?? 0));
    setGroupTags(group.group_tags ?? []);
    setAngleNote(group.group_angle_note ?? '');
    setDistributionLimit(String(group.daily_distribution_limit ?? 0));
    setDelayMinutes(String(group.default_delay_minutes ?? 0));
    setTagDraft('');
    setTagInputOpen(false);
    setStalePromptCount(0);
    setStaleBusy(false);
    setSearch('');
    setSelected(new Set());
    setCreateRows([]);
    setQuickOpen(false);
    setQuickPlatform('instagram');
    setQuickHandle('');
    setQuickName('');
    setError('');
    setRemovedIds(new Set());
    setBusy(false);
  }, [open, group.id, initialTab, group.name, group.description, group.target_site_id, group.promotion_url, group.daily_generation_limit, group.group_tags, group.group_angle_note, group.daily_distribution_limit, group.default_delay_minutes]);

  // V2：載入 group_angle 標籤字典（推薦切角）；失敗就用 FALLBACK_GROUP_ANGLE_TAGS
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchContentTags()
      .then((tags) => {
        if (cancelled) return;
        setAngleDictionary(
          tags.filter((tag) => tag.kind === 'group_angle').map((tag) => tag.label),
        );
      })
      .catch(() => {
        if (!cancelled) setAngleDictionary([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // V2：該組待審分流包數量（儲存標籤後詢問是否標記建議重寫）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void countSocialGroupPendingReviews(group.id)
      .then((count) => {
        if (!cancelled) setPendingStaleCount(count);
      })
      .catch(() => {
        if (!cancelled) setPendingStaleCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [open, group.id]);

  const nameProblem = useMemo(
    () =>
      validateSocialGroupName(name, {
        existing: groups.map((item) => item.name),
        selfName: group.name,
      }),
    [name, groups, group.name],
  );

  const inGroup = useMemo(
    () => group.accounts.filter((account) => !removedIds.has(account.id)),
    [group.accounts, removedIds],
  );
  const inGroupIds = useMemo(() => new Set(inGroup.map((account) => account.id)), [inGroup]);

  const available = useMemo(
    () => accounts.filter((account) => !account.archived && !inGroupIds.has(account.id)),
    [accounts, inGroupIds],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    if (!needle) return available;
    return available.filter((account) => {
      const haystack = [
        account.handle,
        account.display_name ?? '',
        account.groups.map((entry) => entry.name).join(' '),
        socialPlatformLabel(account.platform),
      ]
        .join(' ')
        .toLocaleLowerCase();
      return haystack.includes(needle);
    });
  }, [available, search]);

  const visibleByPlatform = useMemo(() => groupAccountsByPlatform(visible), [visible]);

  const siteOptions = useMemo(
    () =>
      sites
        .filter(
          (site) =>
            (site.status !== 'archived' || site.website_profile_id === group.target_site_id) &&
            // V2：只有設定主站固定標籤的站點可作為分組主站（保留目前已綁定的舊值）
            (Boolean((site.primary_tag ?? '').trim()) ||
              site.website_profile_id === group.target_site_id),
        )
        .map((site) => {
          const identity = primarySiteIdentity(site);
          const label = isPrimaryContentSite(identity)
            ? primarySiteLabel(identity)
            : site.profile?.website_name?.trim() || site.website_profile_id;
          const tag = (site.primary_tag ?? '').trim();
          return { id: site.website_profile_id, label: tag ? `${label} · 🔒 ${tag}` : label };
        }),
    [sites, group.target_site_id],
  );

  /** V2：分組 id → 綁定的主站；用於「同主站跨組重複帳號」提示。 */
  const groupSiteById = useMemo(
    () => new Map(groups.map((item) => [item.id, item.target_site_id ?? null])),
    [groups],
  );
  const sameSiteOtherGroups = (account: SocialAccountWithGroups) => {
    const siteId = targetSiteId.trim();
    if (!siteId) return [];
    return account.groups.filter(
      (entry) => entry.id !== group.id && groupSiteById.get(entry.id) === siteId,
    );
  };
  const crossGroupAccounts = useMemo(
    () => visible.filter((account) => sameSiteOtherGroups(account).length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, targetSiteId, groupSiteById, group.id],
  );

  const promotion = promotionStatus(group);
  const planSummary = promotionPlanSummary(group.promotion_plan);
  const currentLimit = normalizeDailyGenerationLimit(dailyLimit);

  // ---- V2：主站固定標籤 / 分組標籤 / 分流規則 ----
  const selectedSite = useMemo(
    () => sites.find((site) => site.website_profile_id === targetSiteId) ?? null,
    [sites, targetSiteId],
  );
  const primaryTag = (selectedSite?.primary_tag ?? '').trim();
  const tagValidation = useMemo(
    () => validateGroupTags(primaryTag, groupTags),
    [groupTags, primaryTag],
  );
  const tagRecommendations = useMemo(
    () =>
      recommendGroupTags(primaryTag, groupTags, {
        dictionary: angleDictionary.length > 0 ? angleDictionary : undefined,
      }),
    [angleDictionary, groupTags, primaryTag],
  );
  const currentDistributionLimit = normalizeDistributionLimit(distributionLimit);
  const currentDelayMinutes = normalizeDelayMinutes(delayMinutes);

  /** 切換主站：鎖定標籤即時變更，並自動剔除與新主站標籤重名的分組自訂標籤。 */
  const handleTargetSiteChange = (value: string) => {
    const nextSiteId = value === '__none__' ? '' : value;
    setTargetSiteId(nextSiteId);
    const nextPrimary = (sites.find((site) => site.website_profile_id === nextSiteId)?.primary_tag ?? '').trim();
    setGroupTags((current) => sanitizeGroupTags(nextPrimary, current));
  };

  const addGroupTag = (rawLabel?: string) => {
    const label = normalizeTagLabel(rawLabel ?? tagDraft);
    if (!label) {
      toast.error('請輸入標籤名稱');
      return;
    }
    if ([...label].length > CONTENT_TAG_LABEL_MAX) {
      toast.error(`標籤最多 ${CONTENT_TAG_LABEL_MAX} 個字`);
      return;
    }
    if (primaryTag && label.toLocaleLowerCase() === primaryTag.toLocaleLowerCase()) {
      toast.error('分組標籤不可與主站固定標籤重名', {
        description: `「${primaryTag}」已由主站鎖定繼承，不需要重複加入。`,
      });
      return;
    }
    if (groupTags.some((tag) => tag.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      toast.error('這個標籤已經加過了');
      return;
    }
    if (groupTags.length >= CONTENT_GROUP_TAGS_MAX) {
      toast.error(`分組標籤最多 ${CONTENT_GROUP_TAGS_MAX} 個`);
      return;
    }
    setGroupTags((current) => [...current, label]);
    setTagDraft('');
    setTagInputOpen(false);
  };

  const removeGroupTag = (label: string) => {
    setGroupTags((current) => current.filter((tag) => tag !== label));
  };

  const confirmMarkStale = async () => {
    setStaleBusy(true);
    try {
      await markSocialGroupPendingStale(group.id);
      toast.success(`已把 ${stalePromptCount} 篇待審分流標記為建議重寫`);
      setStalePromptCount(0);
      window.dispatchEvent(new Event('focus'));
      onClose();
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '標記失敗');
    } finally {
      setStaleBusy(false);
    }
  };

  const toggleAccount = (accountId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  };

  const removeMember = async (account: SocialAccountWithGroups) => {
    setRemovingId(account.id);
    try {
      await onRemoveMember(account.id);
      setRemovedIds((current) => new Set(current).add(account.id));
      toast.success(`已把 @${account.handle} 移出「${group.name}」`);
    } catch (thrown) {
      toast.error(thrown instanceof Error ? thrown.message : '移出失敗');
    } finally {
      setRemovingId(null);
    }
  };

  const addQuickRow = () => {
    const handle = normalizeSocialHandle(quickHandle);
    if (!handle) {
      toast.error('請填賬號 ID（例如 beauty100.hk）');
      return;
    }
    if (createRows.some((row) => row.platform === quickPlatform && row.handle === handle)) {
      toast.error('這一列已經加過了');
      return;
    }
    setCreateRows((current) => [
      ...current,
      {
        platform: quickPlatform,
        handle,
        displayName: quickName.trim() || null,
      },
    ]);
    setQuickHandle('');
    setQuickName('');
    setQuickOpen(false);
  };

  const submit = async () => {
    setError('');
    if (nameProblem) {
      setError(nameProblem);
      setTab('basic');
      return;
    }
    const trimmedDescription = description.trim();
    const renameTo =
      normalizeSocialGroupName(name) !== group.name ? normalizeSocialGroupName(name) : undefined;
    const descriptionChanged = trimmedDescription !== (group.description ?? '');
    const nextTargetSiteId = targetSiteId.trim() || null;
    const targetSiteChanged = nextTargetSiteId !== (group.target_site_id ?? null);
    const nextPromotionUrl = normalizePromotionUrl(promotionUrl.trim());
    if (promotionUrl.trim() && !nextPromotionUrl) {
      setError('推廣連結必須是有效的 http(s) 網址');
      setTab('basic');
      return;
    }
    const promotionChanged = (nextPromotionUrl ?? null) !== (group.promotion_url ?? null);
    const dailyLimitChanged = currentLimit !== normalizeDailyGenerationLimit(group.daily_generation_limit);
    const nextGroupTags = sanitizeGroupTags(primaryTag, groupTags);
    const storedGroupTags = group.group_tags ?? [];
    const tagsChanged =
      JSON.stringify(nextGroupTags) !== JSON.stringify(storedGroupTags.slice(0, CONTENT_GROUP_TAGS_MAX));
    const angleNoteChanged = angleNote.trim() !== (group.group_angle_note ?? '');
    const distributionLimitChanged =
      currentDistributionLimit !== normalizeDistributionLimit(group.daily_distribution_limit);
    const delayChanged = currentDelayMinutes !== normalizeDelayMinutes(group.default_delay_minutes);
    const rulesChanged =
      tagsChanged || angleNoteChanged || distributionLimitChanged || delayChanged;
    const addAccountIds = [...selected];

    if (
      !renameTo &&
      !descriptionChanged &&
      !targetSiteChanged &&
      !promotionChanged &&
      !dailyLimitChanged &&
      !rulesChanged &&
      addAccountIds.length === 0 &&
      createRows.length === 0
    ) {
      if (removedIds.size > 0) {
        // 成員已即時移出，這裡只需要關窗
        onClose();
        toast.success('分組已更新');
        return;
      }
      setError('沒有變更。可以改規則、勾選成員，或直接關閉。');
      return;
    }

    if (!targetSiteId.trim()) {
      toast.warning('尚未綁定主站', {
        description: '未綁定主站的組不會參與熱點自動生成；仍可保存設定，建議盡快綁定。',
      });
    }

    setBusy(true);
    try {
      // V2 規則直接寫入（含主站標籤清洗）；不依賴上層 payload 轉發也能生效
      if (rulesChanged) {
        await updateSocialGroup(group.id, {
          // 主站若一起變更，先寫入新主站，標籤清洗才會對到新主站標籤
          ...(targetSiteChanged ? { targetSiteId: nextTargetSiteId } : {}),
          ...(tagsChanged ? { groupTags: nextGroupTags } : {}),
          ...(angleNoteChanged ? { groupAngleNote: angleNote.trim() || null } : {}),
          ...(distributionLimitChanged
            ? { dailyDistributionLimit: currentDistributionLimit }
            : {}),
          ...(delayChanged ? { defaultDelayMinutes: currentDelayMinutes } : {}),
        });
        // 目錄資料在 hook 內，這裡用 focus 事件觸發既有 refresh（useSocialDirectory 監聽）
        window.dispatchEvent(new Event('focus'));
      }

      const result = await onSubmit({
        renameTo,
        description: descriptionChanged ? trimmedDescription : undefined,
        ...(targetSiteChanged ? { targetSiteId: nextTargetSiteId } : {}),
        ...(promotionChanged ? { promotionUrl: nextPromotionUrl } : {}),
        ...(dailyLimitChanged ? { dailyGenerationLimit: currentLimit } : {}),
        ...(rulesChanged
          ? {
              groupTags: nextGroupTags,
              groupAngleNote: angleNote.trim() || null,
              dailyDistributionLimit: currentDistributionLimit,
              defaultDelayMinutes: currentDelayMinutes,
            }
          : {}),
        ...(promotionChanged && nextPromotionUrl ? { analyzePromotion: true } : {}),
        addAccountIds,
        createRows,
      });
      const parts: string[] = [];
      if (renameTo) parts.push('名稱已更新');
      if (descriptionChanged) parts.push('說明已更新');
      if (targetSiteChanged) parts.push('主站綁定已更新');
      if (dailyLimitChanged) parts.push('每日上限已更新');
      if (promotionChanged) parts.push('推廣連結已更新');
      if (tagsChanged) parts.push('分組標籤已更新');
      if (angleNoteChanged) parts.push('分流角度補充已更新');
      if (distributionLimitChanged) parts.push('每日分流上限已更新');
      if (delayChanged) parts.push('預設錯峰已更新');
      if (result.added > 0) parts.push(`加入 ${result.added} 個賬號`);
      if (result.created > 0) parts.push(`新增 ${result.created} 個賬號`);
      if (removedIds.size > 0) parts.push(`移出 ${removedIds.size} 個賬號`);
      toast.success(`「${renameTo || group.name}」已更新`, {
        description: parts.join('、') || undefined,
      });
      if (result.errors.length > 0) {
        toast.error('部分賬號沒有新增成功', {
          description: result.errors
            .slice(0, 3)
            .map((item) => `@${item.handle}：${item.message}`)
            .join('；'),
        });
        setCreateRows([]);
        setSelected(new Set());
        setTab('members');
        return;
      }
      // 標籤有變更且該組有待審分流 → 詢問是否標記為建議重寫（不強制消耗 Token）
      if (tagsChanged && pendingStaleCount > 0) {
        setStalePromptCount(pendingStaleCount);
        return;
      }
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '儲存失敗');
    } finally {
      setBusy(false);
    }
  };

  const runPromotionAnalysis = async () => {
    if (!onAnalyzePromotion) return;
    setAnalyzing(true);
    try {
      await onAnalyzePromotion();
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={(next) => (!busy && !next ? onClose() : undefined)}>
      <SheetContent
        side="right"
        overlayClassName="bg-[#0d1a2d]/35"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[620px]"
      >
        <SheetHeader className="shrink-0 space-y-1 border-b border-[rgba(13,26,45,0.08)] px-4 py-3 pr-10">
          <SheetTitle className="flex items-center gap-2 text-[15px]">
            <Users size={15} className="text-teal-600" />
            管理分組：{group.name}
          </SheetTitle>
          <SheetDescription className="text-[12px] leading-relaxed">
            {inGroup.length} 個成員
            {group.target_site_id ? ' · 已綁定主站' : ' · 尚未綁定主站（不參與自動生成）'}
            {primaryTag ? ` · 🔒 ${primaryTag}` : ''}
            {currentLimit > 0 ? ` · 每日最多 ${currentLimit} 篇` : ' · 每日不限篇數'}
          </SheetDescription>
          <div className="flex gap-1 pt-1">
            {([
              { id: 'basic' as const, label: '基本與產稿規則' },
              { id: 'members' as const, label: '成員賬號管理' },
            ]).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  '-mb-px border-b-2 px-2.5 py-1.5 text-[12px] font-semibold transition-colors',
                  tab === item.id
                    ? 'border-teal-600 text-[#0d1a2d]'
                    : 'border-transparent text-slate-500 hover:text-[#0d1a2d]',
                )}
              >
                {item.label}
                {item.id === 'members' && (
                  <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] tabular-nums text-slate-500">
                    {inGroup.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {error && <InlineAlert tone="error">{error}</InlineAlert>}

          {tab === 'basic' && (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <FormField label="分組名稱" hint={nameProblem ?? undefined}>
                  <Input
                    value={name}
                    maxLength={SOCIAL_GROUP_NAME_MAX}
                    disabled={!canWrite}
                    onChange={(event) => setName(event.target.value)}
                    className="h-9 bg-white text-[13px]"
                    aria-label="分組名稱"
                  />
                </FormField>
                <FormField
                  label="綁定主站（必填）"
                  hint={targetSiteId ? undefined : '未綁定主站不會參與自動生成'}
                >
                  <Select value={targetSiteId || '__none__'} onValueChange={handleTargetSiteChange}>
                    <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="綁定主站">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">尚未綁定（不參與自動生成）</SelectItem>
                      {siteOptions.map((site) => (
                        <SelectItem key={site.id} value={site.id}>
                          {site.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!targetSiteId && (
                    <p className="mt-1 text-[10.5px] font-semibold text-rose-600">
                      未綁定主站不會參與自動生成，也不會有主站固定標籤。
                    </p>
                  )}
                </FormField>
              </div>

              {/* V2：分組標籤（主站固定標籤鎖定繼承 + 自訂切角） */}
              <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-slate-50/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-[#0d1a2d]">
                    分組標籤
                    <span className="ml-1 text-[10.5px] font-normal text-muted-foreground">
                      決定 AI 改寫社媒分流文案的角度與受眾
                    </span>
                  </p>
                  <span
                    className={cn(
                      'text-[10.5px]',
                      tagValidation.ok ? 'text-muted-foreground' : 'font-semibold text-rose-600',
                    )}
                  >
                    {groupTags.length}/{CONTENT_GROUP_TAGS_MAX}
                    {tagValidation.error ? ` · ${tagValidation.error}` : ''}
                  </span>
                </div>

                <div className="mt-2">
                  <p className="text-[10.5px] font-semibold text-slate-500">主站固定標籤（自動繼承，不可修改）</p>
                  {primaryTag ? (
                    <span
                      className={cn(
                        'mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-semibold',
                        lockedTagClass(primaryTag),
                      )}
                      title="由所綁定主站鎖定；所有分組都繼承同一個主站固定標籤"
                    >
                      <Lock size={10} /> {primaryTag}
                      <span className="font-normal opacity-70">
                        · 來自{' '}
                        {selectedSite
                          ? (selectedSite.profile?.website_name ?? selectedSite.website_profile_id)
                          : '主站'}
                      </span>
                    </span>
                  ) : (
                    <p className="mt-1 text-[11px] text-rose-600">
                      尚未綁定主站，沒有可繼承的主站固定標籤；請先在上面選一個主站。
                    </p>
                  )}
                </div>

                <div className="mt-2">
                  <p className="text-[10.5px] font-semibold text-slate-500">
                    分組自訂標籤（可增刪，建議 1–4 個）
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {groupTags.map((tag) => (
                      <span
                        key={tag}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold',
                          tagChipClass(tag),
                        )}
                      >
                        {tag}
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => removeGroupTag(tag)}
                            className="rounded-full p-0.5 hover:bg-black/10"
                            title={`移除標籤「${tag}」`}
                            aria-label={`移除標籤 ${tag}`}
                          >
                            <X size={10} />
                          </button>
                        )}
                      </span>
                    ))}

                    {canWrite && tagInputOpen ? (
                      <span className="inline-flex items-center gap-1">
                        <Input
                          value={tagDraft}
                          autoFocus
                          maxLength={CONTENT_TAG_LABEL_MAX}
                          disabled={!primaryTag}
                          onChange={(event) => setTagDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              addGroupTag();
                            }
                            if (event.key === 'Escape') {
                              setTagInputOpen(false);
                              setTagDraft('');
                            }
                          }}
                          placeholder="輸入新標籤按 Enter"
                          className="h-7 w-[150px] rounded-full bg-white px-2.5 text-[11.5px]"
                          aria-label="新增分組標籤"
                        />
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 rounded-full px-2 text-[11px]"
                          onClick={() => addGroupTag()}
                        >
                          加入
                        </Button>
                      </span>
                    ) : (
                      canWrite && (
                        <button
                          type="button"
                          onClick={() => setTagInputOpen(true)}
                          disabled={!primaryTag}
                          title={primaryTag ? '新增分組自訂標籤' : '請先綁定主站'}
                          className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-teal-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Plus size={10} /> 新增標籤
                        </button>
                      )
                    )}
                  </div>

                  {tagRecommendations.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[10px] text-slate-400">常用推薦：</span>
                      {tagRecommendations.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          disabled={!canWrite || !primaryTag}
                          onClick={() => addGroupTag(tag)}
                          className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:border-teal-300 hover:text-teal-700 disabled:opacity-50"
                        >
                          + {tag}
                        </button>
                      ))}
                    </div>
                  )}

                  <p className="mt-1.5 rounded-md border border-teal-200/70 bg-teal-50/60 px-2 py-1 text-[10.5px] leading-relaxed text-teal-900">
                    💡 AI 分流角度預覽：每當
                    {selectedSite
                      ? `「${selectedSite.profile?.website_name ?? '主站'}」`
                      : '主站'}
                    產出主文，AI 會以「{describeEffectiveTags(primaryTag, groupTags)}」角度，為本組 IG / FB / Threads 重寫文案。
                  </p>
                </div>

                <div className="mt-2">
                  <p className="text-[10.5px] font-semibold text-slate-500">分組角度補充（選填）</p>
                  <Textarea
                    value={angleNote}
                    maxLength={500}
                    disabled={!canWrite}
                    onChange={(event) => setAngleNote(event.target.value)}
                    placeholder="例如：語氣貼近香港女生日常，多用第一人稱實測心得，避免專業術語。"
                    className="mt-1 min-h-[48px] bg-white text-[11.5px]"
                    aria-label="分組角度補充"
                  />
                </div>
              </section>

              <FormField label="說明" hint="選填（分組用途備註，不影響 AI）">
                <Textarea
                  value={description}
                  maxLength={SOCIAL_DESCRIPTION_MAX}
                  disabled={!canWrite}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="例如：Beauty100 美妝組，主攻轉季保養與產品實測"
                  className="min-h-[56px] bg-white text-[12.5px]"
                  aria-label="分組說明"
                />
              </FormField>

              <div>
                <p className="text-[12px] font-semibold text-slate-600">每日最多自動產幾篇</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {LIMIT_PRESETS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => setDailyLimit(String(value))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                        currentLimit === value
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300',
                      )}
                    >
                      {value === 0 ? '不限' : `${value} 篇`}
                    </button>
                  ))}
                  <Input
                    type="number"
                    min={0}
                    max={SOCIAL_DAILY_GENERATION_MAX}
                    value={dailyLimit}
                    disabled={!canWrite}
                    onChange={(event) => setDailyLimit(event.target.value)}
                    className="h-7 w-[76px] bg-white text-[11.5px]"
                    aria-label="自訂每日上限"
                  />
                </div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                  今日已產 {group.today_post_count ?? 0}
                  {currentLimit > 0 ? ` / ${currentLimit}` : ''} 篇
                  {currentLimit > 0 ? '；到上限後當天不再自動產稿（手動貼熱點仍可）。' : '；不設上限。'}
                </p>
              </div>

              {/* V2：每日分流上限＋預設錯峰 */}
              <section className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#0d1a2d]">每日分流上限</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  控制本組每天最多承接幾篇主文來改寫社媒分流（依熱點評分高到低排序）。
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => setDistributionLimit('0')}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                      currentDistributionLimit === 0
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300',
                    )}
                  >
                    跟隨主站全部
                  </button>
                  {[1, 2, 3].map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => setDistributionLimit(String(value))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                        currentDistributionLimit === value
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300',
                      )}
                    >
                      {value} 篇
                    </button>
                  ))}
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    value={distributionLimit}
                    disabled={!canWrite}
                    onChange={(event) => setDistributionLimit(event.target.value)}
                    className="h-7 w-[76px] bg-white text-[11.5px]"
                    aria-label="自訂每日分流上限"
                  />
                  <span className="text-[10.5px] text-muted-foreground">
                    {currentDistributionLimit === 0 ? '跟隨主站全部' : `每日最多 ${currentDistributionLimit} 篇`}
                  </span>
                </div>

                <p className="mt-2.5 text-[12px] font-semibold text-[#0d1a2d]">預設錯峰時間</p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  分組排期＝主文排期＋錯峰；避免同一篇主文在多組同時洗版。
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {[0, 30, 120].map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => setDelayMinutes(String(value))}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors',
                        currentDelayMinutes === value
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300',
                      )}
                    >
                      {value === 0 ? '與主文同時' : delayMinutesLabel(value)}
                    </button>
                  ))}
                  <Input
                    type="number"
                    min={0}
                    max={1440}
                    value={delayMinutes}
                    disabled={!canWrite}
                    onChange={(event) => setDelayMinutes(event.target.value)}
                    className="h-7 w-[76px] bg-white text-[11.5px]"
                    aria-label="自訂錯峰分鐘數"
                  />
                  <span className="text-[10.5px] text-muted-foreground">
                    {delayMinutesLabel(currentDelayMinutes)}
                  </span>
                </div>
              </section>

              <div>
                <p className="text-[12px] font-semibold text-slate-600">推廣落地頁網址</p>
                <p className="text-[10px] text-teal-700">僅注入本組社媒文案，不改主站文章</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Input
                    value={promotionUrl}
                    maxLength={SOCIAL_PROMOTION_URL_MAX}
                    disabled={!canWrite}
                    onChange={(event) => setPromotionUrl(event.target.value)}
                    placeholder="https://www.example.com/landing（選填）"
                    className="h-8 min-w-[200px] flex-1 bg-white text-[12px]"
                    aria-label="推廣落地頁網址"
                  />
                  {promotion === 'ready' && (
                    <span className="rounded border border-teal-200 bg-teal-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-teal-700">
                      ✅ 已分析就緒
                    </span>
                  )}
                  {promotion === 'failed' && (
                    <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-rose-700">
                      分析失敗
                    </span>
                  )}
                  {promotion === 'none' && promotionUrl.trim() !== '' && (
                    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-amber-700">
                      待分析
                    </span>
                  )}
                  {onAnalyzePromotion && promotionUrl.trim() !== '' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2 text-[11px]"
                      disabled={analyzing || !canWrite}
                      onClick={() => void runPromotionAnalysis()}
                    >
                      {analyzing ? <Loader2 size={11} className="animate-spin" /> : null}
                      重新分析
                    </Button>
                  )}
                </div>
                <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">
                  貼上網址後系統會分析落地頁，之後只會注入本組社媒文案（IG／FB／Threads／小紅書），
                  不會寫進主站文章（主站推廣連結請到站點設定）。
                </p>
                {planSummary && (
                  <p className="mt-1 rounded-md border border-teal-200 bg-teal-50/60 px-2 py-1 text-[10.5px] leading-relaxed text-teal-800">
                    {planSummary}
                  </p>
                )}
              </div>
            </>
          )}

          {tab === 'members' && (
            <>
              <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12.5px] font-bold text-[#0d1a2d]">
                    目前組內成員（{inGroup.length}）
                  </h3>
                  <span className="text-[10.5px] text-slate-400">按 × 立即移出本組</span>
                </div>
                {inGroup.length === 0 ? (
                  <p className="mt-2 text-[11.5px] text-muted-foreground">
                    這個分組還沒有成員。下面可以勾選現有賬號，或直接新建一個。
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {inGroup.map((account) => {
                      const connection = unifiedConnection(account);
                      return (
                        <span
                          key={account.id}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11.5px]"
                        >
                          <span className="font-semibold text-[#0d1a2d]">
                            {socialPlatformLabel(account.platform)}
                          </span>
                          <span className="font-mono text-slate-600">@{account.handle}</span>
                          <ConnectionStatusPill connection={connection} className="px-1.5 py-0 text-[10px]" />
                          {canWrite && (
                            <button
                              type="button"
                              disabled={removingId === account.id}
                              onClick={() => void removeMember(account)}
                              className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                              title="移出本組"
                              aria-label={`把 @${account.handle} 移出本組`}
                            >
                              {removingId === account.id ? (
                                <Loader2 size={10} className="animate-spin" />
                              ) : (
                                <X size={11} />
                              )}
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-[rgba(13,26,45,0.08)] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12.5px] font-bold text-[#0d1a2d]">勾選加入現有賬號</h3>
                  <span className="text-[10.5px] text-slate-400">已選 {selected.size} 個</span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <div className="relative min-w-[160px] flex-1">
                    <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="搜尋賬號或顯示名稱"
                      className="h-7 bg-white pl-7 text-[11.5px]"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[11px]"
                    onClick={() =>
                      setSelected((current) => {
                        const next = new Set(current);
                        visible.forEach((account) => next.add(account.id));
                        return next;
                      })
                    }
                  >
                    全選
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => setSelected(new Set())}
                  >
                    清除
                  </Button>
                </div>

                <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                  同一個熱點不會重複發兩份；賬號可以同時屬於多個組。
                </p>

                {visibleByPlatform.length === 0 ? (
                  <p className="mt-2 text-[11.5px] text-muted-foreground">
                    {available.length === 0 ? '沒有其他可加入的賬號。' : '沒有符合搜尋的賬號。'}
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {visibleByPlatform.map((bucket) => (
                      <div key={bucket.platform}>
                        <p className="text-[10.5px] font-semibold text-slate-400">
                          {socialPlatformLabel(bucket.platform)}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {bucket.accounts.map((account) => {
                            const active = selected.has(account.id);
                            const otherGroups = account.groups.filter((entry) => entry.id !== group.id);
                            const sameSiteGroups = sameSiteOtherGroups(account);
                            return (
                              <button
                                key={account.id}
                                type="button"
                                onClick={() => toggleAccount(account.id)}
                                title={
                                  sameSiteGroups.length > 0
                                    ? `已在同主站的「${sameSiteGroups.map((entry) => entry.name).join('、')}」；同一主文預設會錯開排期或於審核室擇一發佈`
                                    : otherGroups.length > 0
                                      ? `同時在：${otherGroups.map((entry) => entry.name).join('、')}`
                                      : undefined
                                }
                                className={cn(
                                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors',
                                  active
                                    ? 'border-teal-600 bg-teal-600 text-white'
                                    : sameSiteGroups.length > 0
                                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-400'
                                      : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300',
                                )}
                              >
                                {active ? <Check size={10} /> : null}
                                @{account.handle}
                                {account.display_name ? (
                                  <span className={active ? 'text-white/70' : 'text-slate-400'}>
                                    {account.display_name}
                                  </span>
                                ) : null}
                                {sameSiteGroups.length > 0 ? (
                                  <span
                                    className={cn(
                                      'rounded-full px-1 text-[9.5px]',
                                      active ? 'bg-white/25 text-white' : 'bg-amber-200/70 text-amber-900',
                                    )}
                                  >
                                    同主站 +{sameSiteGroups.length}
                                  </span>
                                ) : otherGroups.length > 0 ? (
                                  <span className={active ? 'text-white/60' : 'text-slate-300'}>
                                    +{otherGroups.length}
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {crossGroupAccounts.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[10.5px] leading-relaxed text-amber-900">
                  <p className="flex items-center gap-1 font-semibold">
                    <AlertTriangle size={11} /> 同主站跨組重複帳號
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {crossGroupAccounts.slice(0, 4).map((account) => {
                      const sameSiteGroups = sameSiteOtherGroups(account);
                      return (
                        <li key={account.id} className="truncate">
                          @{account.handle} 已在同主站的「
                          {sameSiteGroups.map((entry) => entry.name).join('、')}」；同一主文預設會錯開排期，
                          或在審核室擇一發佈，避免洗版。
                        </li>
                      );
                    })}
                  </ul>
                  {crossGroupAccounts.length > 4 && (
                    <p className="mt-0.5 text-amber-700">另有 {crossGroupAccounts.length - 4} 個帳號同樣情況。</p>
                  )}
                </div>
              )}

              {createRows.length > 0 && (
                <section className="rounded-lg border border-teal-200 bg-teal-50/50 p-3">
                  <h3 className="text-[12px] font-bold text-teal-900">待新增並加入（{createRows.length}）</h3>
                  <ul className="mt-1.5 space-y-1">
                    {createRows.map((row, index) => (
                      <li
                        key={`${row.platform}:${row.handle}:${index}`}
                        className="flex items-center justify-between gap-2 rounded border border-teal-200 bg-white px-2 py-1 text-[11.5px]"
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-semibold">{socialPlatformLabel(row.platform)}</span>{' '}
                          <span className="font-mono">@{row.handle}</span>
                          {row.displayName ? (
                            <span className="ml-1 text-slate-500">{row.displayName}</span>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCreateRows((current) => current.filter((_, i) => i !== index))}
                          className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="移除這一列"
                        >
                          <Trash2 size={11} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <Collapsible open={quickOpen} onOpenChange={setQuickOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-teal-700 hover:underline"
                  >
                    {quickOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    <Plus size={11} /> 找不到賬號？直接新建一個並加入
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="mt-1.5 grid gap-2 rounded-md border border-[rgba(13,26,45,0.08)] bg-white p-2.5 sm:grid-cols-[130px_1fr_1fr_auto]">
                    <Select
                      value={quickPlatform}
                      onValueChange={(value) => setQuickPlatform(value as SocialPlatformKey)}
                    >
                      <SelectTrigger className="h-8 bg-white text-[12px]" aria-label="新賬號平台">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SOCIAL_PLATFORM_ORDER.map((key) => (
                          <SelectItem key={key} value={key}>
                            {SOCIAL_PLATFORM_LABEL[key] ?? key}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={quickName}
                      onChange={(event) => setQuickName(event.target.value)}
                      placeholder="顯示名稱（選填）"
                      className="h-8 bg-white text-[12px]"
                      aria-label="新賬號顯示名稱"
                    />
                    <Input
                      value={quickHandle}
                      onChange={(event) => setQuickHandle(event.target.value)}
                      placeholder="賬號 ID（例如 beauty100.hk）"
                      className="h-8 bg-white font-mono text-[12px]"
                      aria-label="新賬號 ID"
                    />
                    <Button type="button" size="sm" className="h-8 gap-1 px-2.5 text-[11.5px]" onClick={addQuickRow}>
                      <UserPlus size={11} /> 加入清單
                    </Button>
                  </div>
                </CollapsibleContent>
              </Collapsible>

              {group.accounts.length > 0 && onEditAccount && (
                <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                  需要改授權或備註？到「賬號管理」點該賬號的「編輯」。
                </p>
              )}
            </>
          )}
        </div>

        <div className="shrink-0 border-t border-[rgba(13,26,45,0.08)] bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {removedIds.size > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800">
                  <AlertTriangle size={10} /> 已移出 {removedIds.size} 個（即時生效）
                </span>
              )}
              <span className="truncate text-[10.5px] text-muted-foreground">
                {selected.size > 0 || createRows.length > 0
                  ? `待加入 ${selected.size + createRows.length} 個賬號`
                  : '改完按「儲存變更」'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button type="button" size="sm" variant="ghost" className="h-8 px-2.5 text-[11.5px]" onClick={onClose} disabled={busy}>
                關閉
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1 px-3 text-[11.5px] bg-teal-600 hover:bg-teal-700"
                disabled={busy || !canWrite}
                onClick={() => void submit()}
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : null}
                儲存變更
              </Button>
            </div>
          </div>
        </div>
      </SheetContent>

      {/* V2：標籤變更後，詢問是否把待審分流標記為建議重寫（不強制消耗 Token） */}
      <Dialog
        open={stalePromptCount > 0}
        onOpenChange={(next) => {
          if (!next && !staleBusy) {
            setStalePromptCount(0);
            onClose();
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[15px]">要把待審分流標記為建議重寫嗎？</DialogTitle>
            <DialogDescription className="space-y-2 text-[12.5px] leading-relaxed">
              <span className="block">
                新標籤已儲存，將套用於後續生成。本組目前有
                <strong className="text-[#0d1a2d]"> {stalePromptCount} 篇待審分流</strong>
                是用舊標籤產生的。
              </span>
              <span className="block">
                標記為建議重寫後，審核者會在分流卡看到「依最新主文重寫」提示；不會立刻消耗 Token，
                要等按下重寫才會重新生成。
              </span>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStalePromptCount(0);
                onClose();
              }}
              disabled={staleBusy}
            >
              只儲存標籤
            </Button>
            <Button
              size="sm"
              className="gap-1.5 bg-teal-600 hover:bg-teal-700"
              onClick={() => void confirmMarkStale()}
              disabled={staleBusy}
            >
              {staleBusy ? <Loader2 size={12} className="animate-spin" /> : null}
              標記 {stalePromptCount} 篇為建議重寫
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}
