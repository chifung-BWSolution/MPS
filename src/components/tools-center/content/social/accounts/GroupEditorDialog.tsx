/**
 * 「編輯組」對話框（MPS 設計語言）。
 *
 * 功能（PRD §10、M4-02）：
 *   1. 改名＋說明
 *   2. 加入現有帳號：搜尋、按平台分組的勾選清單、全選／清除、顯示原有歸屬
 *   3. 按平台批量新增帳號：每行一個 handle（可「顯示名稱 | handle」），逐行問題回報
 *   4. 部分成功：成功的行移出輸入框，失敗的行留原處讓使用者修正
 *
 * v1 為手動交付（PRD D7），因此不提供發布模式切換；登入狀態在「編輯帳號」處理。
 */

import { useEffect, useMemo, useState } from 'react';
import { useContentSites } from '@/hooks/useContentSites';
import { Loader2, UserRoundCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  SOCIAL_DESCRIPTION_MAX,
  SOCIAL_GROUP_NAME_MAX,
  deriveCredentialStatus,
  groupAccountsByPlatform,
  normalizeSocialGroupName,
  normalizeSocialHandle,
  parseBulkAccountLines,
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
  dailyGenerationLimitLabel,
  normalizeDailyGenerationLimit,
  normalizePromotionUrl,
  promotionPlanSummary,
  promotionStatus,
} from '@/lib/contentSocialPromotion.ts';
import {
  CredentialStatusPill,
  FormDialog,
  FormField,
  InlineAlert,
  LoginStatusPill,
  MUTED,
  SECTION,
} from './socialAccountsUi';

const CREATE_PLATFORMS: SocialPlatformKey[] = SOCIAL_PLATFORM_ORDER;

export interface GroupEditorSubmitPayload {
  /** 非空 = 改名；呼叫端只需在有變更時傳 */
  renameTo?: string;
  /** 說明（有變更才傳） */
  description?: string;
  /** 目標主站（content_sites.website_profile_id）；null = 清除 */
  targetSiteId?: string | null;
  /** 推廣連結（已正規化）；null = 清除 */
  promotionUrl?: string | null;
  /** 每日生成上限；0 = 不限 */
  dailyGenerationLimit?: number;
  addAccountIds: string[];
  createRows: BulkAccountRow[];
  /** 已歸檔的 Framer 主站帳號，加入組前先還原 */
  reactivateAccountIds?: string[];
  /** 推廣連結有變更且非空：呼叫端儲存後要分析落地頁 */
  analyzePromotion?: boolean;
}

export interface GroupEditorSubmitResult {
  added: number;
  created: number;
  errors: { handle: string; message: string }[];
}

export function GroupEditorDialog({
  open,
  onClose,
  group,
  accounts,
  groups,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  group: SocialGroupWithAccounts;
  /** 全部帳號（含其他組；已歸檔帳號不會出現在可加入清單） */
  accounts: readonly SocialAccountWithGroups[];
  /** 未歸檔的組（組名重複檢查用） */
  groups: readonly SocialGroupWithAccounts[];
  onSubmit: (payload: GroupEditorSubmitPayload) => Promise<GroupEditorSubmitResult>;
}) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [platform, setPlatform] = useState<SocialPlatformKey>('instagram');
  const [framerSiteId, setFramerSiteId] = useState('');
  const [targetSiteId, setTargetSiteId] = useState('');
  const [promotionUrl, setPromotionUrl] = useState('');
  const [dailyLimit, setDailyLimit] = useState('0');
  const [lines, setLines] = useState('');
  const { sites, loading: sitesLoading } = useContentSites();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(group.name);
    setDescription(group.description ?? '');
    setSearch('');
    setSelected(new Set());
    setPlatform('instagram');
    setFramerSiteId('');
    setTargetSiteId(group.target_site_id ?? '');
    setPromotionUrl(group.promotion_url ?? '');
    setDailyLimit(String(group.daily_generation_limit ?? 0));
    setLines('');
    setBusy(false);
    setError('');
    setIssues([]);
  }, [open, group.id, group.name, group.description]);

  const nameProblem = useMemo(
    () =>
      validateSocialGroupName(name, {
        existing: groups.map((item) => item.name),
        selfName: group.name,
      }),
    [name, groups, group.name],
  );

  const inGroup = useMemo(() => new Set(group.accounts.map((account) => account.id)), [group.accounts]);

  const available = useMemo(
    () => accounts.filter((account) => !account.archived && !inGroup.has(account.id)),
    [accounts, inGroup],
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
  const parsed = useMemo(
    () => (platform === 'framer' ? { rows: [], problems: [] } : parseBulkAccountLines(lines, platform)),
    [lines, platform],
  );
  const siteOptions = useMemo(
    () => sites.filter((site) => site.status !== 'archived'),
    [sites],
  );
  const targetSiteOptions = useMemo(
    () => sites.filter(
      (site) => site.status !== 'archived' || site.website_profile_id === (group.target_site_id ?? ''),
    ),
    [sites, group.target_site_id],
  );

  const toggle = (accountId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(accountId)) next.delete(accountId);
      else next.add(accountId);
      return next;
    });
  };

  const clearCreatedLines = (serverErrors: { handle: string }[]) => {
    const failed = new Set(
      serverErrors.map((entry) => normalizeSocialHandle(entry.handle).toLocaleLowerCase()),
    );
    const createdHandles = new Set(
      parsed.rows
        .map((row) => normalizeSocialHandle(row.handle).toLocaleLowerCase())
        .filter((handle) => !failed.has(handle)),
    );
    setLines(
      lines
        .split(/\r?\n/)
        .filter((line) => {
          const text = line.trim();
          if (!text) return false;
          const parts = text.split(/[|｜]/);
          const handle = normalizeSocialHandle(parts.length > 1 ? parts[parts.length - 1] : text).toLocaleLowerCase();
          return !createdHandles.has(handle);
        })
        .join('\n'),
    );
  };

  const submit = async () => {
    setError('');
    setIssues([]);

    if (nameProblem) {
      setError(nameProblem);
      return;
    }

    const trimmedDescription = description.trim();
    const baselineDescription = group.description ?? '';
    const renameTo = normalizeSocialGroupName(name) !== group.name ? normalizeSocialGroupName(name) : undefined;
    const descriptionChanged = trimmedDescription !== baselineDescription;
    const addAccountIds = [...selected];
    const reactivateAccountIds: string[] = [];
    let createRows = parsed.rows;

    const baselineTargetSiteId = group.target_site_id ?? null;
    const nextTargetSiteId = targetSiteId.trim() || null;
    const targetSiteChanged = nextTargetSiteId !== baselineTargetSiteId;

    const baselinePromotionUrl = group.promotion_url ?? null;
    const promotionRaw = promotionUrl.trim();
    const nextPromotionUrl = normalizePromotionUrl(promotionRaw);
    if (promotionRaw && !nextPromotionUrl) {
      setError('推廣連結必須是有效的 http(s) 網址，例如 https://www.example.com/landing');
      return;
    }
    const promotionChanged = (nextPromotionUrl ?? null) !== baselinePromotionUrl;

    const baselineDailyLimit = normalizeDailyGenerationLimit(group.daily_generation_limit);
    const nextDailyLimit = normalizeDailyGenerationLimit(dailyLimit);
    const dailyLimitChanged = nextDailyLimit !== baselineDailyLimit;
    const analyzePromotion = promotionChanged && Boolean(nextPromotionUrl);

    if (platform === 'framer') {
      if (!framerSiteId) {
        setError('請選擇要加入組的站點。');
        return;
      }
      const existing = accounts.find(
        (account) => account.platform === 'framer' && account.site_id === framerSiteId,
      );
      if (existing && inGroup.has(existing.id) && !existing.archived) {
        setError('這個站點已在本組。');
        return;
      }
      if (existing) {
        if (!addAccountIds.includes(existing.id)) addAccountIds.push(existing.id);
        if (existing.archived) reactivateAccountIds.push(existing.id);
      } else {
        const site = siteOptions.find((item) => item.website_profile_id === framerSiteId);
        createRows = [{
          platform: 'framer',
          handle: framerSiteId,
          displayName: site?.profile?.website_name?.trim() || framerSiteId,
          siteId: framerSiteId,
        }];
      }
    }

    if (
      !renameTo &&
      !descriptionChanged &&
      !targetSiteChanged &&
      !promotionChanged &&
      !dailyLimitChanged &&
      addAccountIds.length === 0 &&
      createRows.length === 0
    ) {
      if (parsed.problems.length > 0) {
        setIssues(parsed.problems);
        setError('新增帳號的內容有問題，請看下方說明。');
      } else {
        setError('沒有變更。請改名、設定主站／推廣連結／每日上限，或新增帳號。');
      }
      return;
    }

    setBusy(true);
    try {
      const result = await onSubmit({
        renameTo,
        description: descriptionChanged ? trimmedDescription : undefined,
        ...(targetSiteChanged ? { targetSiteId: nextTargetSiteId } : {}),
        ...(promotionChanged ? { promotionUrl: nextPromotionUrl } : {}),
        ...(dailyLimitChanged ? { dailyGenerationLimit: nextDailyLimit } : {}),
        ...(analyzePromotion ? { analyzePromotion: true } : {}),
        addAccountIds,
        createRows,
        reactivateAccountIds,
      });

      const serverIssues = result.errors.map((entry) => `@${entry.handle}：${entry.message}`);
      const nextIssues = [...parsed.problems, ...serverIssues];
      setIssues(nextIssues);
      if (result.created > 0) clearCreatedLines(result.errors);
      if (result.added > 0) setSelected(new Set());

      if (nextIssues.length === 0) onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '儲存失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!busy && !next) onClose();
      }}
      icon={<UserRoundCog size={16} className="text-teal-600" />}
      title={`編輯組：${group.name}`}
      description="組決定「誰會收到內容」。這裡可以改名、把其他組的帳號加進來，或按平台一次過新增帳號。"
      footer={
        <>
          <span className={MUTED}>
            {selected.size > 0 ? `已選 ${selected.size} 個現有帳號` : '未選現有帳號'} · 儲存後即時生效
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button size="sm" onClick={() => void submit()} disabled={busy}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : null}
              儲存
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <InlineAlert>{error}</InlineAlert>}

        <div className="grid gap-2 sm:grid-cols-2">
          <FormField label="組名" hint={`最多 ${SOCIAL_GROUP_NAME_MAX} 字`}>
            <Input
              autoFocus
              value={name}
              maxLength={SOCIAL_GROUP_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              className="h-9 bg-white text-[13px]"
              aria-label="組名"
            />
            {nameProblem ? (
              <span className="text-[11px] font-semibold text-rose-600">{nameProblem}</span>
            ) : (
              <span className={MUTED}>改名後已生成的稿件不受影響。</span>
            )}
          </FormField>
          <FormField label="說明" hint={`選填，最多 ${SOCIAL_DESCRIPTION_MAX} 字`}>
            <Input
              value={description}
              maxLength={SOCIAL_DESCRIPTION_MAX}
              placeholder="這組負責的內容方向"
              onChange={(event) => setDescription(event.target.value)}
              className="h-9 bg-white text-[13px]"
              aria-label="組說明"
            />
          </FormField>
        </div>

        {/* ---- 生成設定 ---- */}
        <section className={SECTION}>
          <div>
            <h3 className="text-[13px] font-bold text-[#0d1a2d]">生成設定</h3>
            <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
              這一組產稿要發哪個主站、要不要帶推廣連結，以及每天最多產幾篇。推廣連結儲存後會先分析落地頁，之後的文章與社媒文案都會帶入。
            </p>
          </div>

          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <FormField
              label="目標主站"
              hint={sitesLoading ? '站點載入中…' : '留空 = 沿用舊的 Framer 主站／網域比對'}
            >
              <Select
                value={targetSiteId || '__none'}
                onValueChange={(value) => setTargetSiteId(value === '__none' ? '' : value)}
              >
                <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="目標主站">
                  <SelectValue placeholder="選擇主站" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">不指定（沿用舊邏輯）</SelectItem>
                  {targetSiteOptions.map((site) => {
                    const name = site.profile?.website_name?.trim() || site.website_profile_id;
                    const domain = site.profile?.domain_url?.trim();
                    return (
                      <SelectItem key={site.website_profile_id} value={site.website_profile_id}>
                        {domain ? `${name} · ${domain}` : name}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </FormField>

            <FormField
              label="每日生成數量"
              hint={`0 = 不限；最多 ${SOCIAL_DAILY_GENERATION_MAX} 篇`}
            >
              <Input
                type="number"
                min={0}
                max={SOCIAL_DAILY_GENERATION_MAX}
                step={1}
                value={dailyLimit}
                onChange={(event) => setDailyLimit(event.target.value)}
                className="h-9 bg-white text-[13px]"
                aria-label="每日生成數量"
              />
              <span className={MUTED}>{dailyGenerationLimitLabel(dailyLimit)}</span>
            </FormField>

            <FormField
              label="推廣連結（選填）"
              hint={`最多 ${SOCIAL_PROMOTION_URL_MAX} 字；只接受 http(s)`}
              className="sm:col-span-2"
            >
              <Input
                value={promotionUrl}
                maxLength={SOCIAL_PROMOTION_URL_MAX}
                placeholder="https://www.example.com/landing-page"
                onChange={(event) => setPromotionUrl(event.target.value)}
                className="h-9 bg-white text-[13px]"
                aria-label="推廣連結"
              />
              {promotionUrl.trim() && !normalizePromotionUrl(promotionUrl) ? (
                <span className="text-[11px] font-semibold text-rose-600">
                  這不是有效的 http(s) 網址；儲存前請修正。
                </span>
              ) : promotionStatus(group) === 'failed' && !promotionUrl.trim() ? (
                <span className="text-[11px] leading-4 text-rose-600">
                  上次分析失敗：{group.promotion_analysis_error}
                </span>
              ) : promotionStatus(group) === 'failed' &&
                (normalizePromotionUrl(promotionUrl) ?? null) === (group.promotion_url ?? null) ? (
                <span className="text-[11px] leading-4 text-rose-600">
                  上次分析失敗：{group.promotion_analysis_error}
                </span>
              ) : promotionStatus(group) === 'ready' &&
                (normalizePromotionUrl(promotionUrl) ?? null) === (group.promotion_url ?? null) ? (
                <span className="text-[11px] leading-4 text-teal-700">
                  已分析：{promotionPlanSummary(group.promotion_plan) || '落地頁已就緒'}
                </span>
              ) : promotionUrl.trim() ? (
                <span className={MUTED}>儲存後會自動抓取落地頁並分析，下一次生成就會帶入。</span>
              ) : null}
            </FormField>
          </div>
        </section>

        {/* ---- 加入現有帳號 ---- */}
        <section className={SECTION}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-[13px] font-bold text-[#0d1a2d]">加入現有帳號</h3>
              <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                勾選其他組的帳號，儲存後會加入本組；同一個帳號同時在多組時，同一則熱點只會收到一份文案。
              </p>
            </div>
            <span className={MUTED}>{available.length} 個可加入</span>
          </div>

          <div className="mt-2">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜尋 @handle、顯示名或所屬組"
              className="h-9 bg-white text-[13px]"
              aria-label="搜尋可加入的帳號"
            />
          </div>

          <div className={MUTED + ' mt-1.5 flex items-center justify-between'}>
            <span>已選 {selected.size} 個</span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11.5px]"
                disabled={visible.length === 0}
                onClick={() => setSelected(new Set([...selected, ...visible.map((account) => account.id)]))}
              >
                全選
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-[11.5px]"
                disabled={selected.size === 0}
                onClick={() => setSelected(new Set())}
              >
                清除
              </Button>
            </div>
          </div>

          <div className="mt-1.5 max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white">
            {visibleByPlatform.map((bucket) => (
              <div key={bucket.platform}>
                <p className="sticky top-0 border-b border-slate-200 bg-slate-100/90 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                  {socialPlatformLabel(bucket.platform)} · {bucket.accounts.length}
                </p>
                {bucket.accounts.map((account) => (
                  <label
                    key={account.id}
                    className="flex cursor-pointer items-start gap-2 border-b border-slate-100 px-2.5 py-1.5 last:border-b-0 hover:bg-slate-50"
                  >
                    <Checkbox
                      checked={selected.has(account.id)}
                      onCheckedChange={() => toggle(account.id)}
                      className="mt-0.5"
                      aria-label={`加入 @${account.handle}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span className="truncate font-mono text-[12.5px] font-semibold text-[#0d1a2d]">
                          @{account.handle}
                        </span>
                        {account.display_name && (
                          <span className="truncate text-[12px] text-slate-500">{account.display_name}</span>
                        )}
                        {deriveCredentialStatus(account) === 'none' ? (
                          <LoginStatusPill status={account.login_status} />
                        ) : (
                          <CredentialStatusPill status={deriveCredentialStatus(account)} />
                        )}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                        所屬組：
                        {account.groups.length === 0
                          ? '未分組'
                          : account.groups
                              .map((entry) => `${entry.name}${entry.archived ? '（已歸檔）' : ''}`)
                              .join('、')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            ))}
            {visible.length === 0 && (
              <p className="px-3 py-4 text-center text-[12px] text-muted-foreground">
                {available.length === 0 ? '所有帳號都已在本組。' : '沒有符合搜尋的帳號。'}
              </p>
            )}
          </div>
        </section>

        {/* ---- 批量新增帳號 ---- */}
        <section className={SECTION}>
          <h3 className="text-[13px] font-bold text-[#0d1a2d]">新增帳號（可批量）</h3>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            每行一個平台帳號；也可以寫「顯示名稱 | 平台帳號」。新帳號會標記「未設定」，之後在「編輯帳號」設定登入狀態。
          </p>

          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <FormField label="平台">
              <Select value={platform} onValueChange={(value) => setPlatform(value as SocialPlatformKey)}>
                <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="新帳號平台">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CREATE_PLATFORMS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {SOCIAL_PLATFORM_LABEL[key] ?? key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {platform === 'framer' ? (
              <FormField label="主站">
                <Select value={framerSiteId || undefined} onValueChange={setFramerSiteId}>
                  <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="選擇已接入的站點">
                    <SelectValue placeholder={sitesLoading ? '站點載入中…' : '選擇站點'} />
                  </SelectTrigger>
                  <SelectContent>
                    {siteOptions.length === 0 ? (
                      <SelectItem value="__empty" disabled>
                        沒有未歸檔的站
                      </SelectItem>
                    ) : null}
                    {siteOptions.map((site) => {
                      const name = site.profile?.website_name?.trim() || site.website_profile_id;
                      const domain = site.profile?.domain_url?.trim();
                      return (
                        <SelectItem key={site.website_profile_id} value={site.website_profile_id}>
                          {domain ? `${name} · ${domain}` : name}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </FormField>
            ) : (
              <div className="flex items-end">
                <p className="text-[11px] leading-4 text-muted-foreground">
                  v1 一律手動交付：不設平台 API，登入狀態只用來提醒負責人。
                </p>
              </div>
            )}
          </div>

          {platform === 'framer' ? (
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              {siteOptions.length === 0
                ? '網站內容自動化裡還沒有未歸檔的站。請先在那裡接入站點。'
                : '選一個已接入的站作為這組的主站。站外文案只會在該站文章上線後帶上文章網址。'}
            </p>
          ) : (
            <>
              <Textarea
                className="mt-2 min-h-[88px] bg-white font-mono text-[12.5px]"
                value={lines}
                onChange={(event) => setLines(event.target.value)}
                placeholder={'beauty100.hk\nBeauty100 編輯室 | beauty100.editor'}
                aria-label="每行一個平台帳號"
              />
              {parsed.problems.length > 0 && (
                <ul className="mt-1 list-disc pl-4 text-[11px] leading-5 text-amber-700">
                  {parsed.problems.slice(0, 6).map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                平台帳號全站唯一（同平台不可重複）；已存在的帳號會被跳過並逐行顯示原因。
              </p>
            </>
          )}
        </section>

        {issues.length > 0 && (
          <InlineAlert tone="warn" title="以下項目未能加入">
            <ul className="mt-1 list-disc pl-4">
              {issues.slice(0, 8).map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </InlineAlert>
        )}
      </div>
    </FormDialog>
  );
}
