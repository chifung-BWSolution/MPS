/**
 * 「編輯帳號」對話框（設計書 §四 模組 6.1；執行清單 UX-18）
 *
 * 日常畫面只有 4 個清楚區塊：
 *   ① 平台與帳號資訊（平台、@帳號、顯示名稱）
 *   ② 官方授權連線卡片（支援 OAuth 的平台才有；一步白話引導）
 *   ③ 所屬分組（多選膠囊）
 *   ④ 負責人與備註
 *
 * 「憑證類型／到期日／貼上授權碼／尾碼指紋／清除憑證」全部收進
 * 預設折疊的 `▸ 進階：手動貼上授權碼（僅技術人員或特殊平台使用）`。
 */

import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatZoneDateTime } from '@/lib/contentFormat.ts';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  SOCIAL_HANDLE_MAX,
  normalizeSocialHandle,
  type SocialAccountWithGroups,
  type SocialGroupWithAccounts,
  type SocialLoginStatus,
} from '@/lib/contentSocialGroups.ts';
import {
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_PLATFORM_ORDER,
  socialPlatformLabel,
  type SocialPlatformKey,
} from '@/lib/contentSocialGenerate.ts';
import type { SocialCredentialKind } from '@/lib/contentSocialApi.ts';
import { oauthProviderForPlatform, type SocialOAuthProviderStatus } from '@/lib/contentSocialOAuth.ts';
import {
  ConnectionStatusPill,
  FormDialog,
  FormField,
  InlineAlert,
  MUTED,
  PlatformBadge,
  SECTION,
  unifiedConnection,
} from './socialAccountsUi';

const PLATFORMS = SOCIAL_PLATFORM_ORDER;
const CREDENTIAL_KIND_LABEL: Record<SocialCredentialKind, string> = {
  oauth_token: 'OAuth access token',
  app_password: '應用程式密碼',
  manual_note: '手動登入備註（不支援自動判斷）',
};

export interface AccountEditorPayload {
  platform: string;
  handle: string;
  display_name: string | null;
  login_status: SocialLoginStatus;
  notes: string | null;
  groupIds: string[];
}

export function AccountEditorDialog({
  open,
  onClose,
  account,
  groups,
  onSubmit,
  onArchive,
  onSaveCredential,
  onClearCredential,
  oauthProviders,
  onStartOAuth,
}: {
  open: boolean;
  onClose: () => void;
  account: SocialAccountWithGroups;
  /** 未歸檔的組（可勾選）；已歸檔的歸屬只顯示不可勾 */
  groups: readonly SocialGroupWithAccounts[];
  onSubmit: (payload: AccountEditorPayload) => Promise<void>;
  onArchive?: (archived: boolean) => Promise<void>;
  onSaveCredential?: (input: {
    secret: string;
    expiresAt: string | null;
    kind: SocialCredentialKind;
  }) => Promise<void>;
  onClearCredential?: () => Promise<void>;
  oauthProviders?: readonly SocialOAuthProviderStatus[];
  onStartOAuth?: (accountId: string) => Promise<void>;
}) {
  const [displayName, setDisplayName] = useState(account.display_name ?? '');
  const [platform, setPlatform] = useState(String(account.platform));
  const [handle, setHandle] = useState(account.handle);
  const [loginStatus, setLoginStatus] = useState<SocialLoginStatus>(
    (account.login_status as SocialLoginStatus) || 'unknown',
  );
  const [notes, setNotes] = useState(account.notes ?? '');
  const [groupIds, setGroupIds] = useState<Set<string>>(
    new Set(account.groups.filter((group) => !group.archived).map((group) => group.id)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  // ---- 進階：手動授權碼 ----
  const [secret, setSecret] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [credentialKind, setCredentialKind] = useState<SocialCredentialKind>('oauth_token');
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [credentialError, setCredentialError] = useState('');

  useEffect(() => {
    if (!open) return;
    setDisplayName(account.display_name ?? '');
    setPlatform(String(account.platform));
    setHandle(account.handle);
    setLoginStatus((account.login_status as SocialLoginStatus) || 'unknown');
    setNotes(account.notes ?? '');
    setGroupIds(new Set(account.groups.filter((group) => !group.archived).map((group) => group.id)));
    const kind = (account.credential_kind as SocialCredentialKind) || 'oauth_token';
    setCredentialKind(['oauth_token', 'app_password', 'manual_note'].includes(kind) ? kind : 'oauth_token');
    setExpiryDate(account.credential_expires_at ? account.credential_expires_at.slice(0, 10) : '');
    setSecret('');
    setCredentialError('');
    setBusy(false);
    setError('');
    setAdvancedOpen(false);
  }, [open, account]);

  const archivedGroups = useMemo(
    () => account.groups.filter((group) => group.archived),
    [account.groups],
  );

  const connection = unifiedConnection(account);
  const oauthProvider = oauthProviderForPlatform(account.platform);
  const oauthStatus = oauthProvider
    ? oauthProviders?.find((item) => item.provider === oauthProvider)
    : undefined;
  const oauthConfigured = oauthStatus?.configured !== false;
  const oauthLabel = oauthStatus?.label ?? (oauthProvider ? socialPlatformLabel(account.platform) : '');
  const needsRelink = connection.kind === 'relink';

  const saveCredential = async () => {
    if (!onSaveCredential) return;
    const value = secret.trim();
    if (!value) {
      setCredentialError('請貼上平台授權碼（access token／應用程式密碼）');
      return;
    }
    setCredentialBusy(true);
    setCredentialError('');
    try {
      await onSaveCredential({ secret: value, expiresAt: expiryDate || null, kind: credentialKind });
      setSecret('');
    } catch (thrown) {
      setCredentialError(thrown instanceof Error ? thrown.message : '儲存授權碼失敗');
    } finally {
      setCredentialBusy(false);
    }
  };

  const clearCredential = async () => {
    if (!onClearCredential) return;
    setCredentialBusy(true);
    setCredentialError('');
    try {
      await onClearCredential();
      setSecret('');
      setExpiryDate('');
    } catch (thrown) {
      setCredentialError(thrown instanceof Error ? thrown.message : '清除授權碼失敗');
    } finally {
      setCredentialBusy(false);
    }
  };

  const startOAuth = async () => {
    if (!onStartOAuth) return;
    setOauthBusy(true);
    try {
      await onStartOAuth(account.id);
    } finally {
      setOauthBusy(false);
    }
  };

  const handleProblem = normalizeSocialHandle(handle) ? null : '請輸入平台帳號';

  const toggleGroup = (groupId: string) => {
    setGroupIds((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const submit = async () => {
    if (handleProblem) {
      setError(handleProblem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({
        platform,
        handle: normalizeSocialHandle(handle),
        display_name: displayName.trim() || null,
        login_status: loginStatus,
        notes: notes.trim() || null,
        groupIds: [...groupIds],
      });
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '儲存失敗');
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!onArchive) return;
    setBusy(true);
    setError('');
    try {
      await onArchive(!account.archived);
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '操作失敗');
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
      icon={<PlatformBadge platform={platform} />}
      title={`編輯賬號：@${account.handle}`}
      description="設定這個賬號怎麼發佈。日常只需要確認平台、授權與所屬分組。"
      footer={
        <>
          {onArchive ? (
            <Button
              variant={account.archived ? 'outline' : 'ghost'}
              size="sm"
              className={
                account.archived
                  ? 'h-8 gap-1.5'
                  : 'h-8 gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700'
              }
              disabled={busy}
              onClick={() => void archive()}
            >
              {account.archived ? <RotateCcw size={12} /> : <Archive size={12} />}
              {account.archived ? '還原賬號' : '歸檔賬號'}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button size="sm" disabled={busy || Boolean(handleProblem)} onClick={() => void submit()}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              儲存
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <InlineAlert>{error}</InlineAlert>}

        {/* ① 平台與帳號資訊 */}
        <section className={SECTION}>
          <h3 className="text-[13px] font-bold text-[#0d1a2d]">① 平台與帳號</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <FormField label="平台">
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="平台">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLATFORMS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {SOCIAL_PLATFORM_LABEL[key] ?? key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="賬號 ID" hint={`上限 ${SOCIAL_HANDLE_MAX} 字元`}>
              <Input
                value={handle}
                maxLength={SOCIAL_HANDLE_MAX}
                onChange={(event) => setHandle(event.target.value)}
                className="h-9 bg-white font-mono text-[12.5px]"
                aria-label="賬號 ID"
              />
            </FormField>
            <FormField label="顯示名稱" className="sm:col-span-2">
              <Input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="例如：Beauty100 美妝誌"
                className="h-9 bg-white text-[13px]"
                aria-label="顯示名稱"
              />
            </FormField>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ConnectionStatusPill connection={connection} />
            <span className={MUTED}>{connection.detail}</span>
          </div>
        </section>

        {/* ② 官方授權連線 */}
        <section className={SECTION}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[#0d1a2d]">
              <ShieldCheck size={13} className="text-teal-600" />
              ② 官方授權連線
            </h3>
            {oauthProvider ? (
              <span className="text-[10.5px] text-slate-500">{oauthLabel}</span>
            ) : null}
          </div>

          {oauthProvider ? (
            <div className="mt-2 rounded-md border border-teal-200 bg-white px-3 py-2.5">
              <p className="text-[12px] font-semibold text-[#0d1a2d]">
                {needsRelink ? `重新連結 ${oauthLabel} 官方授權` : `用 ${oauthLabel} 官方帳號登入連結`}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">
                {oauthConfigured
                  ? '點下方按鈕登入官方帳號即可完成連結，系統會自動監控授權是否快過期。'
                  : '此平台尚未開通自動授權，目前請先使用「手動複製發佈」；需要開通請聯絡管理員。'}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {onStartOAuth && (
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 bg-teal-600 hover:bg-teal-700"
                    disabled={oauthBusy || credentialBusy || !oauthConfigured}
                    onClick={() => void startOAuth()}
                  >
                    {oauthBusy ? <Loader2 size={12} className="animate-spin" /> : <Link2 size={12} />}
                    {needsRelink
                      ? `🔗 一鍵重新授權（${oauthLabel}）`
                      : `🔗 立即使用 ${oauthLabel} 登入授權`}
                  </Button>
                )}
                {!oauthConfigured && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    onClick={() => setAdvancedOpen(true)}
                  >
                    <KeyRound size={12} /> 改用手動授權碼
                  </Button>
                )}
              </div>
              {!oauthConfigured && oauthStatus && (
                <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-400">
                  管理員需要的設定：缺少 {oauthStatus.missing_env.join('／') || '相關環境設定'}；
                  並需在平台後台登記 redirect URI。
                </p>
              )}
            </div>
          ) : (
            <div className="mt-2 rounded-md border border-slate-200 bg-white px-3 py-2.5">
              <p className="text-[12px] font-semibold text-[#0d1a2d]">這個平台走手動發佈</p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">
                {SOCIAL_PLATFORM_LABEL[account.platform] ?? account.platform} 沒有公開的官方授權，
                到「今日待辦 · 待我發佈」複製文案貼上即可；費用與權限都跟平常發文一樣。
              </p>
            </div>
          )}
        </section>

        {/* ③ 所屬分組 */}
        <section className={SECTION}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[13px] font-bold text-[#0d1a2d]">③ 所屬分組（可多選）</h3>
            <span className={MUTED}>已選 {groupIds.size} 組</span>
          </div>
          {groups.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted-foreground">
              目前沒有未歸檔的分組，請先在「賬號分組」建立。
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {groups.map((group) => {
                const active = groupIds.has(group.id);
                return (
                  <button
                    key={group.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleGroup(group.id)}
                    className={
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-semibold transition-colors ' +
                      (active
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-teal-300 hover:text-teal-700')
                    }
                  >
                    {group.name}
                    <span className={active ? 'text-white/70' : 'text-slate-400'}>{group.accounts.length}</span>
                  </button>
                );
              })}
            </div>
          )}
          {archivedGroups.length > 0 && (
            <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
              已歸檔的歸屬：
              {archivedGroups.map((group) => (
                <span
                  key={group.id}
                  className="ml-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px]"
                >
                  {group.name}
                </span>
              ))}
            </p>
          )}
        </section>

        {/* ④ 負責人與備註 */}
        <section className={SECTION}>
          <h3 className="text-[13px] font-bold text-[#0d1a2d]">④ 負責人與備註</h3>
          <FormField label="備註" hint="選填；會顯示在賬號列表" className="mt-2">
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="例如：由 Amy 負責、每週三更新、登入需要公司 VPN"
              className="min-h-[64px] bg-white text-[13px]"
              aria-label="賬號備註"
            />
          </FormField>
        </section>

        {/* 進階：手動授權碼 */}
        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <div className="rounded-md border border-[rgba(13,26,45,0.08)] bg-white">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[11.5px] font-semibold text-slate-500 hover:text-slate-700"
              >
                {advancedOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                進階：手動貼上授權碼（僅技術人員或特殊平台使用）
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="space-y-2 border-t border-slate-100 p-3">
                <p className="text-[10.5px] leading-relaxed text-slate-500">
                  一般情況請用上面的官方授權。只有在平台沒有 OAuth、或技術人員需要手動補授權時才用這裡；
                  授權碼只會加密存在後端，之後不會再顯示。
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <FormField label="授權類型">
                    <Select
                      value={credentialKind}
                      onValueChange={(value) => setCredentialKind(value as SocialCredentialKind)}
                    >
                      <SelectTrigger className="h-8 bg-white text-[12px]" aria-label="授權類型">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(CREDENTIAL_KIND_LABEL) as SocialCredentialKind[]).map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {CREDENTIAL_KIND_LABEL[kind]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField label="到期日" hint="留空＝長期有效">
                    <Input
                      type="date"
                      value={expiryDate}
                      onChange={(event) => setExpiryDate(event.target.value)}
                      className="h-8 bg-white text-[12px]"
                      aria-label="授權到期日"
                    />
                  </FormField>
                  <FormField label="授權碼" className="sm:col-span-2">
                    <Input
                      type="password"
                      autoComplete="new-password"
                      value={secret}
                      onChange={(event) => setSecret(event.target.value)}
                      placeholder="貼上 access token／應用程式密碼"
                      className="h-8 bg-white font-mono text-[12px]"
                      aria-label="授權碼"
                    />
                  </FormField>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-500">
                  {account.credential_fingerprint && <span>尾碼 {account.credential_fingerprint}</span>}
                  {account.credential_updated_at && (
                    <span>更新於 {formatZoneDateTime(account.credential_updated_at, 'Asia/Hong_Kong')}</span>
                  )}
                </div>

                {credentialError && <InlineAlert>{credentialError}</InlineAlert>}

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    className="h-8 gap-1.5"
                    disabled={credentialBusy || !secret.trim()}
                    onClick={() => void saveCredential()}
                  >
                    {credentialBusy ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
                    {connection.kind === 'manual' ? '儲存授權碼' : '更新授權碼'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    disabled={credentialBusy || connection.kind === 'manual'}
                    onClick={() => void clearCredential()}
                  >
                    <Trash2 size={12} />
                    清除授權碼
                  </Button>
                  {oauthProvider && oauthConfigured && (
                    <a
                      href="#"
                      onClick={(event) => {
                        event.preventDefault();
                        void startOAuth();
                      }}
                      className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      <ExternalLink size={11} /> 改用官方授權
                    </a>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </div>
        </Collapsible>
      </div>
    </FormDialog>
  );
}
