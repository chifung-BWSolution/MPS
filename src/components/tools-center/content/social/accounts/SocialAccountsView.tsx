/**
 * 社媒自動化營運 · 品牌與帳號（`social/accounts`）—— MPS 設計語言
 *
 * 對映 PRD §10「品牌／帳號組（一帳號多組）」、M4-02／M4-03：
 *   兩個分頁：組管理（每組一張卡＋帳號列）／編輯帳號（全量帳號、登入狀態、歸屬）
 *   操作：新建組、編輯組（改名／加現有帳號／批量新增）、改名、歸檔／還原
 *   帳號：編輯（顯示名／handle／平台／登入狀態／備註／多組）、歸檔／還原
 *
 * 設計：MPS（白卡、teal 主色、`#f5f8fc` 底、6px 圓角、shadow-card、shadcn 元件）。
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '@/context/AppContext';
import { PageHero } from '@/components/layout/modern/PageHero';
import {
  AlertTriangle,
  Archive,
  DatabaseZap,
  ExternalLink,
  Loader2,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/context/AuthContext';
import { can } from '@/lib/contentPermissions.ts';
import { contentErrorMessage } from '@/lib/contentApi.ts';
import { formatZoneDateTime } from '@/lib/contentFormat.ts';
import type { ContentViewProps } from '@/lib/contentNavigation.ts';
import { useSocialDirectory } from '@/hooks/useSocialDirectory';
import { useContentSites } from '@/hooks/useContentSites';
import {
  isPrimaryContentSite,
  primarySiteIdentity,
  primarySiteLabel,
} from '@/lib/contentPrimarySites';
import {
  canArchiveSocialGroup,
  credentialExpiryLabel,
  summarizeGroupHealth,
  type SocialAccountWithGroups,
  type SocialGroupWithAccounts,
} from '@/lib/contentSocialGroups.ts';
import {
  promotionPlanSummary,
  promotionStatus,
  distributionLimitLabel,
  delayMinutesLabel,
} from '@/lib/contentSocialPromotion.ts';
import { lockedTagClass, tagChipClass } from '@/lib/contentTags.ts';
import { SOCIAL_OAUTH_MESSAGE, oauthProviderForPlatform } from '@/lib/contentSocialOAuth.ts';
import { SOCIAL_PLATFORM_ORDER, socialPlatformLabel } from '@/lib/contentSocialGenerate.ts';
import { cn } from '@/lib/utils';
import type { CreateSocialAccountInput } from '@/lib/contentSocialApi.ts';
import { ContentEmptyState } from '../../shell/ContentEmptyState';
import {
  AccountsCard,
  AccountsCardHeader,
  ConnectionStatusPill,
  InlineAlert,
  MUTED,
  PlatformLabel,
  unifiedConnection,
} from './socialAccountsUi';
import {
  ArchiveGroupDialog,
  CreateAccountsDialog,
  NewGroupDialog,
  RestoreGroupButton,
} from './GroupDialogs';
import { GroupManagerSheet, type GroupManagerSubmitPayload } from './GroupManagerSheet';
import { AccountEditorDialog, type AccountEditorPayload } from './AccountEditorDialog';

type AccountsTab = 'groups' | 'accounts';

function checkedAtLabel(iso: string | null | undefined): string {
  if (!iso) return '未檢查';
  return formatZoneDateTime(iso, 'Asia/Hong_Kong');
}

/** 統計用的小顆粒（MPS 色票：emerald／amber／slate） */
function CountPill({
  tone,
  children,
}: {
  tone: 'emerald' | 'amber' | 'slate';
  children: ReactNode;
}) {
  const classes = {
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    slate: 'border-slate-200 bg-slate-50 text-slate-600',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-[3px] text-[11px] font-semibold leading-4 ${classes}`}
    >
      {children}
    </span>
  );
}

// ============================================================
// 組卡片
// ============================================================

function GroupCard({
  group,
  siteName,
  sitePrimaryTag,
  promotionAnalyzing,
  canWrite,
  onManage,
  onArchive,
  onEditAccount,
  onOAuth,
  onAnalyzePromotion,
}: {
  group: SocialGroupWithAccounts;
  siteName?: string | null;
  sitePrimaryTag?: string | null;
  promotionAnalyzing?: boolean;
  canWrite: boolean;
  onManage: () => void;
  onArchive: () => void;
  onEditAccount: (account: SocialAccountWithGroups) => void;
  onOAuth: (account: SocialAccountWithGroups) => void;
  onAnalyzePromotion?: () => void;
}) {
  const health = summarizeGroupHealth(group.accounts);
  const description = (group.description || '').trim();
  const promotion = promotionStatus(group);
  const planSummary = promotionPlanSummary(group.promotion_plan);
  const distributionLimit = group.daily_distribution_limit ?? 0;
  const delayMinutes = group.default_delay_minutes ?? 0;
  const groupTags = Array.isArray(group.group_tags) ? group.group_tags : [];
  const lockedTag = (sitePrimaryTag || '').trim();
  const produced = group.today_post_count ?? 0;
  const hasPromotionUrl = Boolean((group.promotion_url || '').trim());

  return (
    <AccountsCard>
      <AccountsCardHeader
        title={group.name}
        badge={
          <>
            {lockedTag ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded border px-1.5 py-[1px] text-[10.5px] font-bold',
                  lockedTagClass(lockedTag),
                )}
                title="主站固定標籤：分組自動繼承，不可修改"
              >
                <Lock size={9} strokeWidth={2.5} />
                {lockedTag}
              </span>
            ) : (
              <CountPill tone="amber">未綁定主站標籤</CountPill>
            )}
            {groupTags.map((tag) => (
              <span
                key={tag}
                className={cn(
                  'inline-flex items-center rounded border px-1.5 py-[1px] text-[10.5px] font-semibold',
                  tagChipClass(tag),
                )}
                title="分組自訂標籤：AI 改寫分流文案的切角"
              >
                #{tag}
              </span>
            ))}
            {health.needsAttention > 0 ? (
              <CountPill tone="amber">
                <AlertTriangle size={11} />
                {health.needsAttention} 個需重新授權
              </CountPill>
            ) : health.total > 0 ? (
              <CountPill tone="emerald">全部已授權</CountPill>
            ) : (
              <CountPill tone="slate">尚無賬號</CountPill>
            )}
            {health.total > 0 && <CountPill tone="slate">{health.total} 個社媒賬號</CountPill>}
          </>
        }
        subtitle={description || '尚未填寫說明'}
        actions={
          <>
            <Button
              size="sm"
              className="h-8 gap-1.5"
              disabled={!canWrite}
              onClick={onManage}
              title="改名、綁定官網、設定每日上限與管理成員"
            >
              <Users size={13} />
              管理分組
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 px-0 text-slate-500"
                  aria-label="更多"
                >
                  <MoreHorizontal size={15} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  className="text-[12px] text-rose-600 focus:text-rose-700"
                  disabled={!canWrite}
                  onSelect={onArchive}
                >
                  <Archive size={12} className="mr-1.5" /> 歸檔這個分組
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {/* 規則摘要列（3 格） */}
      <div className="grid gap-2 border-t border-slate-100 bg-[#fbfdff] px-4 py-2.5 sm:grid-cols-3">
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">綁定主站</p>
          <p
            className="mt-0.5 truncate text-[12px] font-semibold text-[#0d1a2d]"
            title={siteName ?? undefined}
          >
            {siteName || '未綁定（不參與自動生成）'}
          </p>
          {lockedTag && (
            <p className="mt-0.5 flex items-center gap-1 text-[10.5px] text-slate-500">
              <Lock size={9} /> 鎖定主站標籤：{lockedTag}
            </p>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">分流配額與錯峰</p>
          <p className="mt-0.5 text-[12px] font-semibold text-[#0d1a2d]">
            {distributionLimit === 0 ? '跟隨主站全部主文' : `每日最多 ${distributionLimit} 篇`}
            <span className="ml-1 font-normal text-slate-500">· {delayMinutesLabel(delayMinutes)}</span>
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500">
            {group.autopilot_level === 0 ? 'L0 關閉' : group.autopilot_level === 1 ? 'L1 推薦選題' : 'L2 自動生成待審'}
            {' · '}今日已承接 {produced} 篇
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">推廣導流連結（僅社媒）</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {!hasPromotionUrl ? (
              <span className="text-[12px] text-muted-foreground">未設定</span>
            ) : promotion === 'ready' ? (
              <span className="rounded border border-teal-200 bg-teal-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-teal-700">
                ✅ 已分析就緒
              </span>
            ) : promotion === 'failed' ? (
              <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-rose-700">
                分析失敗
              </span>
            ) : (
              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-[1px] text-[10.5px] font-semibold text-amber-700">
                待分析
              </span>
            )}
            {hasPromotionUrl && (
              <a
                href={group.promotion_url ?? undefined}
                target="_blank"
                rel="noreferrer noopener"
                className="truncate text-[11px] text-teal-700 underline-offset-2 hover:underline"
                title={group.promotion_url ?? undefined}
              >
                開啟
              </a>
            )}
            {hasPromotionUrl && canWrite && onAnalyzePromotion && (
              <button
                type="button"
                disabled={promotionAnalyzing}
                onClick={onAnalyzePromotion}
                className="inline-flex items-center gap-1 rounded px-1.5 py-[1px] text-[10.5px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-teal-700 disabled:cursor-wait disabled:opacity-50"
              >
                {promotionAnalyzing ? <Loader2 size={10} className="animate-spin" /> : null}
                {promotionAnalyzing ? '分析中' : '重測'}
              </button>
            )}
          </div>
          {planSummary && (
            <p className="mt-1 line-clamp-2 text-[10.5px] leading-4 text-slate-500" title={planSummary}>
              {planSummary}
            </p>
          )}
          {promotion === 'failed' && group.promotion_analysis_error && (
            <p
              className="mt-1 line-clamp-2 text-[10.5px] leading-4 text-rose-600"
              title={group.promotion_analysis_error}
            >
              {group.promotion_analysis_error}
            </p>
          )}
        </div>
      </div>

      {/* 成員膠囊區 */}
      <div className="border-t border-slate-100 px-4 py-2.5">
        {group.accounts.length === 0 ? (
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            這個分組還沒有賬號。按「管理分組」→「成員賬號管理」勾選現有賬號，或直接新建一個。
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {group.accounts.map((account) => {
              const connection = unifiedConnection(account);
              return (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => (connection.needsAction ? onOAuth(account) : onEditAccount(account))}
                  title={
                    connection.needsAction
                      ? `授權需要重新連結：${connection.detail}（點一下處理）`
                      : `編輯 @${account.handle}`
                  }
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors',
                    connection.needsAction
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700',
                  )}
                >
                  <span className="text-[10px] text-slate-400">
                    {socialPlatformLabel(account.platform)}
                  </span>
                  @{account.handle}
                  {connection.needsAction && <AlertTriangle size={10} className="text-amber-600" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </AccountsCard>
  );
}

// ============================================================
// 帳號表格（「編輯帳號」分頁）
// ============================================================

function AccountsTable({
  accounts,
  canWrite,
  onEdit,
  onOAuth,
}: {
  accounts: readonly SocialAccountWithGroups[];
  canWrite: boolean;
  onEdit: (account: SocialAccountWithGroups) => void;
  onOAuth: (account: SocialAccountWithGroups) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[150px]">平台</TableHead>
            <TableHead className="min-w-[180px]">帳號</TableHead>
            <TableHead className="min-w-[140px]">顯示名稱</TableHead>
            <TableHead className="w-[190px]">授權狀態</TableHead>
            <TableHead className="min-w-[160px]">所屬組</TableHead>
            <TableHead className="w-[150px]">最近檢查</TableHead>
            <TableHead className="w-[80px] text-right">操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map((account) => (
            <TableRow key={account.id} className="cursor-default">
              <TableCell>
                <PlatformLabel platform={account.platform} />
              </TableCell>
              <TableCell>
                <span className="font-mono text-[12.5px] text-slate-600">@{account.handle}</span>
                {account.archived && <CountPill tone="slate">已歸檔</CountPill>}
              </TableCell>
              <TableCell className="text-[12.5px] text-slate-600">
                {account.display_name || <span className="text-slate-400">—</span>}
              </TableCell>
              <TableCell>
                {(() => {
                  const connection = unifiedConnection(account);
                  return (
                    <div className="flex flex-col gap-0.5">
                      <ConnectionStatusPill connection={connection} />
                      <span className="text-[10.5px] text-muted-foreground">{connection.detail}</span>
                    </div>
                  );
                })()}
              </TableCell>
              <TableCell>
                <span className="text-[12px] text-muted-foreground">
                  {account.groups.length === 0
                    ? '未分組'
                    : account.groups
                        .map((group) => `${group.name}${group.archived ? '（已歸檔）' : ''}`)
                        .join('、')}
                </span>
              </TableCell>
              <TableCell className="text-[12px] text-muted-foreground">
                {checkedAtLabel(account.last_checked_at)}
              </TableCell>
              <TableCell className="text-right">
                <div className="flex items-center justify-end gap-1">
                  {oauthProviderForPlatform(account.platform) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1 px-2 text-[11.5px] text-teal-700 hover:bg-teal-50 hover:text-teal-800"
                      disabled={!canWrite}
                      onClick={() => onOAuth(account)}
                      title="用官方帳號重新授權"
                    >
                      <Link2 size={11} />
                      重新授權
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1 px-2 text-[11.5px]"
                    disabled={!canWrite}
                    onClick={() => onEdit(account)}
                  >
                    <Pencil size={11} />
                    編輯
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

// ============================================================
// 主頁
// ============================================================

export function SocialAccountsView({
  route,
  navigate,
  presentation = 'full',
}: ContentViewProps & { presentation?: 'full' | 'groups' | 'accounts' }) {
  const { layoutTheme } = useApp();
  const isModern = layoutTheme === 'modern';
  const { systemUser } = useAuth();
  // 組／帳號管理屬站點層設定，只有管理層可改；寫手只能看與送審文章
  const canWrite = can({ role: systemUser?.role ?? null }, 'manage_sites');
  const lockedTab: AccountsTab | null =
    presentation === 'accounts' ? 'accounts' : presentation === 'groups' ? 'groups' : null;
  const tab: AccountsTab = lockedTab ?? (route.id === 'accounts' ? 'accounts' : 'groups');
  const setTab = (next: AccountsTab) => {
    if (lockedTab) return;
    navigate('social', 'accounts', next === 'accounts' ? 'accounts' : null);
  };

  const {
    directory,
    loading,
    error,
    missingSchema,
    acting,
    refresh,
    createGroup,
    updateGroup,
    analyzePromotion,
    setGroupArchived,
    addMembers,
    createAccounts,
    updateAccount,
    syncAccountGroups,
    setAccountArchived,
    saveCredential,
    clearCredential,
    diagnoseCredentials,
    removeMember,
    oauthProviders,
    startOAuth,
  } = useSocialDirectory();

  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [archiveGroup, setArchiveGroup] = useState<SocialGroupWithAccounts | null>(null);
  const [editorGroupId, setEditorGroupId] = useState<string | null>(null);
  const [editorInitialTab, setEditorInitialTab] = useState<'basic' | 'members'>('basic');
  const [createAccountsOpen, setCreateAccountsOpen] = useState(false);
  const [editAccountId, setEditAccountId] = useState<string | null>(null);
  const [accountSearch, setAccountSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState<string>('all');
  const [needsActionOnly, setNeedsActionOnly] = useState(false);

  const groups = directory?.groups ?? [];
  const archivedGroups = directory?.archivedGroups ?? [];
  const allGroups = useMemo(() => [...groups, ...archivedGroups], [groups, archivedGroups]);
  const accounts = directory?.accounts ?? [];
  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const archivedAccounts = useMemo(() => accounts.filter((account) => account.archived), [accounts]);

  const editorGroup = useMemo(
    () => (editorGroupId ? allGroups.find((group) => group.id === editorGroupId) ?? null : null),
    [editorGroupId, allGroups],
  );
  const currentEditAccount = useMemo(
    () => (editAccountId ? accounts.find((account) => account.id === editAccountId) ?? null : null),
    [editAccountId, accounts],
  );

  const { sites: contentSites } = useContentSites();
  const siteNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const site of contentSites) {
      const identity = primarySiteIdentity(site);
      const name = isPrimaryContentSite(identity)
        ? primarySiteLabel(identity)
        : site.profile?.website_name?.trim() || site.website_profile_id;
      map.set(site.website_profile_id, name);
    }
    return map;
  }, [contentSites]);
  const sitePrimaryTagById = useMemo(() => {
    const map = new Map<string, string>();
    for (const site of contentSites) {
      const tag = (site.primary_tag || '').trim();
      if (tag) map.set(site.website_profile_id, tag);
    }
    return map;
  }, [contentSites]);

  const credentialSummary = useMemo(() => {
    let needsAction = 0;
    for (const account of activeAccounts) {
      if (unifiedConnection(account).needsAction) needsAction += 1;
    }
    return { needsAction, total: activeAccounts.length };
  }, [activeAccounts]);

  /** 賬號搜尋／平台／「只看需處理授權」 */
  const filteredAccounts = useMemo(() => {
    const keyword = accountSearch.trim().toLocaleLowerCase();
    return activeAccounts.filter((account) => {
      if (platformFilter !== 'all' && account.platform !== platformFilter) return false;
      if (needsActionOnly && !unifiedConnection(account).needsAction) return false;
      if (!keyword) return true;
      return [
        account.handle,
        account.display_name ?? '',
        account.notes ?? '',
        account.groups.map((group) => group.name).join(' '),
      ]
        .join(' ')
        .toLocaleLowerCase()
        .includes(keyword);
    });
  }, [accountSearch, activeAccounts, needsActionOnly, platformFilter]);

  const platformOptions = useMemo(() => {
    const present = new Set(activeAccounts.map((account) => account.platform));
    return SOCIAL_PLATFORM_ORDER.filter((platform) => present.has(platform));
  }, [activeAccounts]);

  const notifyError = (thrown: unknown, fallback = '操作失敗') => {
    toast.error(thrown instanceof Error ? thrown.message : contentErrorMessage(thrown) || fallback);
  };

  const handleRefresh = async () => {
    try {
      await refresh();
      toast.success('已重新整理');
    } catch (thrown) {
      notifyError(thrown, '重新整理失敗');
    }
  };

  // ---- 組 ----------------------------------------------------

  const handleCreateGroup = async ({ name, description }: { name: string; description: string }) => {
    const row = await createGroup({ name, description });
    toast.success(`已建立分組「${name.trim()}」`, {
      description: '接著到「成員賬號管理」勾選賬號，這個分組就能開始產稿。',
    });
    // 建組即組隊：直接打開同一個抽屜的成員頁籤
    setEditorInitialTab('members');
    setEditorGroupId(row.id);
  };

  const handleArchiveGroup = async () => {
    if (!archiveGroup) return;
    await setGroupArchived(archiveGroup.id, true);
    toast.success(`已歸檔「${archiveGroup.name}」`, { description: '可在頁面底部「已歸檔」還原。' });
  };

  const handleRestoreGroup = async (group: SocialGroupWithAccounts) => {
    try {
      await setGroupArchived(group.id, false);
      toast.success(`已還原「${group.name}」`);
    } catch (thrown) {
      notifyError(thrown, '還原失敗');
    }
  };

  const handleGroupManagerSubmit = async (payload: GroupManagerSubmitPayload) => {
    if (!editorGroup) return { added: 0, created: 0, errors: [] };
    const groupId = editorGroup.id;
    let added = 0;
    let created = 0;
    let errors: { handle: string; message: string }[] = [];

    if (
      payload.renameTo !== undefined ||
      payload.description !== undefined ||
      payload.targetSiteId !== undefined ||
      payload.promotionUrl !== undefined
    ) {
      await updateGroup(groupId, {
        ...(payload.renameTo !== undefined ? { name: payload.renameTo } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.targetSiteId !== undefined ? { targetSiteId: payload.targetSiteId } : {}),
        ...(payload.promotionUrl !== undefined ? { promotionUrl: payload.promotionUrl } : {}),
      });
    }
    if (payload.analyzePromotion && payload.promotionUrl) {
      toast.success('推廣連結已儲存', { description: '正在分析落地頁，完成後會顯示插入計畫。' });
      void analyzePromotion(groupId)
        .then((result) => {
          toast.success('推廣連結分析完成', {
            description: result.plan?.anchor_text
              ? `建議錨文字：${result.plan.anchor_text}`
              : '之後的文章與社媒文案會帶入這個連結。',
          });
        })
        .catch((thrown) => {
          toast.error('推廣連結分析失敗', { description: contentErrorMessage(thrown) });
        });
    }
    if (payload.addAccountIds.length > 0) {
      await addMembers(groupId, payload.addAccountIds);
      added = payload.addAccountIds.length;
    }
    if (payload.createRows.length > 0) {
      const result = await createAccounts(payload.createRows, { groupId });
      created = result.created.length;
      errors = result.errors;
    }

    if (added > 0 || created > 0) {
      const parts: string[] = [];
      if (payload.renameTo !== undefined) parts.push('組名已更新');
      if (added > 0) parts.push(`加入 ${added} 個賬號`);
      if (created > 0) parts.push(`新增 ${created} 個賬號`);
      toast.success(`「${payload.renameTo || editorGroup.name}」已更新`, { description: parts.join('、') });
    }
    return { added, created, errors };
  };

  /** 立即把成員移出本組（重用既有 removeMember） */
  const handleRemoveMember = async (accountId: string) => {
    if (!editorGroup) return;
    await removeMember(editorGroup.id, accountId);
  };

  // ---- 帳號 --------------------------------------------------

  const handleCreateAccounts = async (rows: CreateSocialAccountInput[]) => {
    const result = await createAccounts(rows);
    if (result.created.length > 0) {
      toast.success(`已新增 ${result.created.length} 個賬號`, {
        description: result.errors.length > 0 ? `另有 ${result.errors.length} 個未能新增` : '記得確認授權狀態。',
      });
    }
    return { created: result.created.length, errors: result.errors };
  };

  const handleAccountSubmit = async (payload: AccountEditorPayload) => {
    if (!currentEditAccount) return;
    await updateAccount(currentEditAccount.id, {
      platform: payload.platform,
      handle: payload.handle,
      display_name: payload.display_name,
      login_status: payload.login_status,
      notes: payload.notes,
    });
    await syncAccountGroups(currentEditAccount.id, payload.groupIds);
    toast.success(`已更新 @${payload.handle}`);
  };

  const handleAccountArchive = async (archived: boolean) => {
    if (!currentEditAccount) return;
    await setAccountArchived(currentEditAccount.id, archived);
    toast.success(archived ? '帳號已歸檔' : '帳號已還原');
  };

  // ---- 登入憑證（半自動） ------------------------------------

  const handleSaveCredential = async (input: {
    secret: string;
    expiresAt: string | null;
    kind: 'oauth_token' | 'app_password' | 'manual_note';
  }) => {
    if (!currentEditAccount) return;
    const meta = await saveCredential({
      accountId: currentEditAccount.id,
      secret: input.secret,
      expiresAt: input.expiresAt,
      kind: input.kind,
    });
    const expiry = credentialExpiryLabel(meta.credential_expires_at);
    toast.success('憑證已加密儲存', {
      description: expiry
        ? `到期日 ${expiry}${meta.days_left != null ? `（剩 ${meta.days_left} 天）` : ''}`
        : '長效 token（無到期日）',
    });
  };

  const handleClearCredential = async () => {
    if (!currentEditAccount) return;
    await clearCredential(currentEditAccount.id);
    toast.success('已清除憑證', { description: '帳號回到「未設定憑證」，不會再被到期檢測。' });
  };

  const handleDiagnoseAll = async () => {
    if (!canWrite) {
      toast.error('沒有檢測憑證的權限（需要生成／編輯權限）');
      return;
    }
    try {
      const result = await diagnoseCredentials();
      const summary = result.summary;
      toast.success('憑證檢測完成', {
        description: `有效 ${summary.active} · 即將到期 ${summary.expiring} · 已過期 ${summary.expired} · 失效 ${summary.invalid} · 未設定 ${summary.missing}`,
      });
    } catch (thrown) {
      notifyError(thrown, '憑證檢測失敗');
    }
  };

  // ---- 平台 OAuth 登入 ---------------------------------------

  const handleStartOAuth = async (accountId: string) => {
    if (!canWrite) {
      toast.error('沒有平台登入的權限（需要生成／編輯權限）');
      return;
    }
    const account = accounts.find((item) => item.id === accountId);
    const provider = account ? oauthProviderForPlatform(account.platform) : null;
    if (!provider) {
      toast.error('此平台沒有公開 OAuth，請手動貼上憑證');
      return;
    }
    const status = oauthProviders.find((item) => item.provider === provider);
    if (!status?.configured) {
      toast.error(`尚未設定 ${status?.label ?? provider} OAuth`, {
        description: `缺少 ${(status?.missing_env ?? []).join('／') || '相關 secrets'}；請管理層補 secrets 與平台 redirect URI。`,
      });
      return;
    }
    try {
      const result = await startOAuth(accountId);
      const popup = window.open(
        result.authorization_url,
        'mps-social-oauth',
        'width=620,height=760,menubar=no,toolbar=no,status=no',
      );
      if (!popup) {
        toast.error('瀏覽器封鎖了授權視窗', { description: '請允許彈出視窗後再按一次「平台登入」。' });
      }
    } catch (thrown) {
      notifyError(thrown, '無法開始平台登入');
    }
  };

  // OAuth callback 頁完成後會 postMessage 回主視窗
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: string; ok?: boolean; message?: string } | null;
      if (!data || data.type !== SOCIAL_OAUTH_MESSAGE) return;
      if (data.ok) {
        toast.success('平台登入完成', { description: data.message });
        void refresh();
      } else {
        toast.error('平台登入未完成', { description: data.message });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [refresh]);

  // ---- 畫面 --------------------------------------------------

  const accountsTitle = presentation === 'accounts' ? '社媒賬號' : '賬號分組';
  const accountsDescription = presentation === 'accounts'
    ? `共 ${credentialSummary.total} 個賬號${
        credentialSummary.needsAction > 0
          ? ` · ${credentialSummary.needsAction} 個授權待更新`
          : ' · 授權都正常'
      }。要組隊發任務，請到「賬號分組」。`
    : '主站必填，社媒賬號可選。綁定官網與主題畫像後，就可以每日選題；社媒賬號只在需要分流時才加。';

  const header = (
    <>
      {isModern ? (
        <PageHero kicker="工具中心" title={accountsTitle} description={accountsDescription} />
      ) : null}
      <div className={isModern ? 'm-toolbar flex flex-wrap items-start justify-end gap-2' : 'flex flex-wrap items-start justify-between gap-2'}>
        {isModern ? null : (
        <div>
          <h1 className="text-[17px] font-bold text-[#0d1a2d]">{accountsTitle}</h1>
          <p className="text-[11.5px] text-muted-foreground">{accountsDescription}</p>
        </div>
        )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={acting !== null}
          onClick={() => void handleRefresh()}
        >
          <RefreshCw size={13} className={acting !== null ? 'animate-spin' : undefined} />
          重新整理
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          disabled={!canWrite || acting !== null}
          onClick={() => void handleDiagnoseAll()}
          title="檢查每個賬號的授權是否過期或失效（不呼叫平台 API）"
        >
          {acting === 'diagnose_credentials' ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <ShieldCheck size={13} />
          )}
          檢查授權狀態
        </Button>
        {presentation !== 'accounts' && (
          <Button
            size="sm"
            className="gap-1"
            disabled={!canWrite}
            onClick={() => {
              setEditorInitialTab('basic');
              setNewGroupOpen(true);
            }}
            title={canWrite ? '建立新的賬號分組' : '需要管理層權限'}
          >
            <Plus size={13} />
            新建賬號分組
          </Button>
        )}
      </div>
      </div>
    </>
  );

  const renderGroups = () => {
    if (groups.length === 0) {
      return (
        <ContentEmptyState
          icon={Users}
          title="還沒有賬號分組"
          description="先建立一個分組（例如「Beauty100 美妝組」），再把官網與社媒賬號加進來；之後生成內容就會整組交付。"
          action={
            <Button size="sm" className="gap-1" disabled={!canWrite} onClick={() => setNewGroupOpen(true)}>
              <Plus size={13} />
              新建組
            </Button>
          }
        />
      );
    }

    return (
      <div className="space-y-3">
        {groups.map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            siteName={group.target_site_id ? siteNameById.get(group.target_site_id) ?? group.target_site_id : null}
            sitePrimaryTag={group.target_site_id ? sitePrimaryTagById.get(group.target_site_id) ?? null : null}
            promotionAnalyzing={acting === `analyze_promotion:${group.id}`}
            canWrite={canWrite}
            onManage={() => {
              setEditorInitialTab('basic');
              setEditorGroupId(group.id);
            }}
            onArchive={() => setArchiveGroup(group)}
            onEditAccount={(account) => setEditAccountId(account.id)}
            onOAuth={(account) => void handleStartOAuth(account.id)}
            onAnalyzePromotion={() => {
              void analyzePromotion(group.id)
                .then((result) => {
                  toast.success('推廣連結分析完成', {
                    description: result.plan?.anchor_text
                      ? `建議錨文字：${result.plan.anchor_text}`
                      : '之後的文章與社媒文案會帶入這個連結。',
                  });
                })
                .catch((thrown) => {
                  toast.error('推廣連結分析失敗', { description: contentErrorMessage(thrown) });
                });
            }}
          />
        ))}

        {archivedGroups.length > 0 && (
          <AccountsCard>
            <AccountsCardHeader
              title={<span className="text-slate-500">已歸檔</span>}
              subtitle={`${archivedGroups.length} 個組 · 可還原`}
            />
            <div className="divide-y divide-slate-100">
              {archivedGroups.map((group) => (
                <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-slate-600">{group.name}</p>
                    <p className={`${MUTED} mt-0.5`}>
                      {group.accounts.length} 個帳號{group.description ? ` · ${group.description}` : ''}
                    </p>
                  </div>
                  <RestoreGroupButton
                    busy={acting === `archive_group:${group.id}:false`}
                    onRestore={() => void handleRestoreGroup(group)}
                  />
                </div>
              ))}
            </div>
          </AccountsCard>
        )}
      </div>
    );
  };

  const renderAccounts = () => (
    <div className="space-y-3">
      <AccountsCard>
        <AccountsCardHeader
          title="全部賬號"
          subtitle={`${activeAccounts.length} 個未歸檔賬號${archivedAccounts.length > 0 ? ` · ${archivedAccounts.length} 個已歸檔` : ''}`}
          actions={
            <Button
              size="sm"
              className="h-8 gap-1.5"
              disabled={!canWrite}
              onClick={() => setCreateAccountsOpen(true)}
            >
              <Plus size={13} />
              新增社媒賬號
            </Button>
          }
        />

        {/* 搜尋與篩選 */}
        {activeAccounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2">
            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={accountSearch}
                onChange={(event) => setAccountSearch(event.target.value)}
                placeholder="搜尋賬號名或備註"
                className="h-7 bg-white pl-7 text-[11.5px]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setPlatformFilter('all')}
                className={cn(
                  'rounded px-2 py-1 text-[11px] font-semibold transition-colors',
                  platformFilter === 'all'
                    ? 'bg-[#0d1a2d] text-white'
                    : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
                )}
              >
                全部平台
              </button>
              {platformOptions.map((platform) => (
                <button
                  key={platform}
                  type="button"
                  onClick={() => setPlatformFilter(platform)}
                  className={cn(
                    'rounded px-2 py-1 text-[11px] font-semibold transition-colors',
                    platformFilter === platform
                      ? 'bg-[#0d1a2d] text-white'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-[#0d1a2d]',
                  )}
                >
                  {socialPlatformLabel(platform)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setNeedsActionOnly((current) => !current)}
              className={cn(
                'inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold transition-colors',
                needsActionOnly
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:text-rose-600',
              )}
            >
              <AlertTriangle size={10} />
              只看需處理授權（{credentialSummary.needsAction}）
            </button>
          </div>
        )}

        {activeAccounts.length === 0 ? (
          <div className="px-4">
            <ContentEmptyState
              icon={Users}
              title="還沒有賬號"
              description="按「新增社媒賬號」逐一新增或批次貼上；建立後再到分組把它們加進來。"
              action={
                <Button
                  size="sm"
                  className="gap-1"
                  disabled={!canWrite}
                  onClick={() => setCreateAccountsOpen(true)}
                >
                  <Plus size={13} />
                  新增社媒賬號
                </Button>
              }
              className="border-0 shadow-none"
            />
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="px-4">
            <ContentEmptyState
              title="沒有符合條件的賬號"
              description="清除搜尋、平台或「需處理授權」篩選再試一次。"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setAccountSearch('');
                    setPlatformFilter('all');
                    setNeedsActionOnly(false);
                  }}
                >
                  清除篩選
                </Button>
              }
              className="border-0 shadow-none"
            />
          </div>
        ) : (
          <AccountsTable
            accounts={filteredAccounts}
            canWrite={canWrite}
            onEdit={(account) => setEditAccountId(account.id)}
            onOAuth={(account) => void handleStartOAuth(account.id)}
          />
        )}
      </AccountsCard>

      {archivedAccounts.length > 0 && (
        <AccountsCard>
          <AccountsCardHeader
            title={<span className="text-slate-500">已歸檔賬號</span>}
            subtitle={`${archivedAccounts.length} 個賬號 · 可還原`}
          />
          <AccountsTable
            accounts={archivedAccounts}
            canWrite={canWrite}
            onEdit={(account) => setEditAccountId(account.id)}
            onOAuth={(account) => void handleStartOAuth(account.id)}
          />
        </AccountsCard>
      )}
    </div>
  );

  const renderBody = () => {
    if (missingSchema) {
      return (
        <ContentEmptyState
          icon={DatabaseZap}
          tone="warning"
          title="功能尚未啟用"
          description="品牌與帳號需要 content_social_* 資料表。請先執行 migration，再重新載入。"
          action={
            <Button size="sm" variant="outline" onClick={() => void handleRefresh()}>
              <RefreshCw size={13} />
              重新檢查
            </Button>
          }
        />
      );
    }

    if (error && !directory) {
      return (
        <ContentEmptyState
          icon={AlertTriangle}
          tone="error"
          title="讀取品牌與帳號失敗"
          description={error}
          action={
            <Button size="sm" onClick={() => void handleRefresh()}>
              <RefreshCw size={13} />
              重試
            </Button>
          }
        />
      );
    }

    if (loading && !directory) {
      return (
        <div className="space-y-3">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="h-[132px] animate-pulse rounded-lg border border-[rgba(13,26,45,0.08)] bg-white shadow-card"
            />
          ))}
        </div>
      );
    }

    return (
      <Tabs value={tab} onValueChange={(value) => setTab(value as AccountsTab)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {presentation === 'full' && (
          <TabsList>
            <TabsTrigger value="groups">賬號分組（{groups.length}）</TabsTrigger>
            <TabsTrigger value="accounts">社媒賬號（{activeAccounts.length}）</TabsTrigger>
          </TabsList>
          )}
          <span className="text-[12px] text-muted-foreground">
            {tab === 'groups'
              ? '每個組決定帳號集合；同一個帳號可以同時屬於多個組（用「編輯組」多選）。'
              : '全量帳號的登入狀態、所屬組與歸檔；v1 手動交付，不會呼叫平台 API。'}
          </span>
        </div>

        {!canWrite && (
          <div className="mt-3">
            <InlineAlert tone="warn">
              你的角色可以查看，但不能修改賬號或分組（需要管理層權限）。
            </InlineAlert>
          </div>
        )}

        <TabsContent value="groups" className="mt-3 space-y-3">
          {renderGroups()}
        </TabsContent>
        <TabsContent value="accounts" className="mt-3">
          {renderAccounts()}
        </TabsContent>
      </Tabs>
    );
  };

  return (
    <div className="space-y-4">
      {header}
      {renderBody()}

      {/* ---- 對話框 ---- */}
      <NewGroupDialog
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        existingNames={allGroups.map((group) => group.name)}
        onSubmit={handleCreateGroup}
      />

      {archiveGroup && (
        <ArchiveGroupDialog
          open
          onClose={() => setArchiveGroup(null)}
          groupName={archiveGroup.name}
          accountCount={archiveGroup.accounts.length}
          blockedReason={
            canArchiveSocialGroup(allGroups, archiveGroup.id)
              ? null
              : '至少保留一個未歸檔的組；請先建立或還原另一個組。'
          }
          onSubmit={handleArchiveGroup}
        />
      )}

      {editorGroup && (
        <GroupManagerSheet
          open
          onClose={() => setEditorGroupId(null)}
          group={editorGroup}
          accounts={accounts}
          groups={groups}
          canWrite={canWrite}
          initialTab={editorInitialTab}
          onSubmit={handleGroupManagerSubmit}
          onRemoveMember={handleRemoveMember}
          onEditAccount={(account) => {
            setEditorGroupId(null);
            setEditAccountId(account.id);
          }}
          onAnalyzePromotion={async () => {
            try {
              const result = await analyzePromotion(editorGroup.id);
              toast.success('推廣連結分析完成', {
                description: result.plan?.anchor_text
                  ? `建議錨文字：${result.plan.anchor_text}`
                  : '之後的文章與社媒文案會帶入這個連結。',
              });
            } catch (thrown) {
              toast.error('推廣連結分析失敗', { description: contentErrorMessage(thrown) });
            }
          }}
        />
      )}

      <CreateAccountsDialog
        open={createAccountsOpen}
        onClose={() => setCreateAccountsOpen(false)}
        onSubmit={handleCreateAccounts}
      />

      {currentEditAccount && (
        <AccountEditorDialog
          open
          onClose={() => setEditAccountId(null)}
          account={currentEditAccount}
          groups={groups}
          onSubmit={handleAccountSubmit}
          onArchive={canWrite ? handleAccountArchive : undefined}
          onSaveCredential={canWrite ? handleSaveCredential : undefined}
          onClearCredential={canWrite ? handleClearCredential : undefined}
          oauthProviders={oauthProviders}
          onStartOAuth={canWrite ? handleStartOAuth : undefined}
        />
      )}
    </div>
  );
}
