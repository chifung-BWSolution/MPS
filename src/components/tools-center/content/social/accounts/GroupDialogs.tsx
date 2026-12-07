/**
 * 品牌與帳號 · 組的建立／改名／歸檔對話框，以及「純新增帳號」對話框。
 *
 * 設計語言：MPS（白卡、teal 主色、6px 圓角、shadcn 元件）。
 * 行為沿用 PRD §10 與 M4-02：組名唯一、批量新增逐行回報、成功才關閉。
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Archive, Loader2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  loginStatusMeta,
  normalizeSocialHandle,
  parseBulkAccountLines,
  validateSocialGroupName,
  type SocialLoginStatus,
} from '@/lib/contentSocialGroups.ts';
import {
  SOCIAL_PLATFORM_LABEL,
  SOCIAL_PLATFORM_ORDER,
  type SocialPlatformKey,
} from '@/lib/contentSocialGenerate.ts';
import type { CreateSocialAccountInput } from '@/lib/contentSocialApi.ts';
import { FormDialog, FormField, InlineAlert, MUTED } from './socialAccountsUi';

const CREATE_PLATFORMS: SocialPlatformKey[] = SOCIAL_PLATFORM_ORDER.filter((key) => key !== 'framer');
const LOGIN_STATUS_OPTIONS: SocialLoginStatus[] = ['unknown', 'active', 'expired'];

// ============================================================
// 新建組
// ============================================================

export function NewGroupDialog({
  open,
  onClose,
  existingNames,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  existingNames: readonly string[];
  onSubmit: (input: { name: string; description: string }) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setName('');
      setDescription('');
      setError('');
      setBusy(false);
    }
  }, [open]);

  const nameProblem = useMemo(
    () => validateSocialGroupName(name, { existing: existingNames }),
    [name, existingNames],
  );

  const submit = async () => {
    if (nameProblem) {
      setError(nameProblem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({ name, description });
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '建立失敗');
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
      size="md"
      icon={<Plus size={16} className="text-teal-600" />}
      title="新建組"
      description="一個組＝一組跨平台帳號。建立後把帳號加進來，生成內容時整組交付。"
      footer={
        <>
          <span className={MUTED}>同一個帳號可以同時屬於多個組</span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button size="sm" onClick={() => void submit()} disabled={busy || Boolean(nameProblem)}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              建立
            </Button>
          </div>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label="組名" hint={`最多 ${SOCIAL_GROUP_NAME_MAX} 字`}>
          <Input
            autoFocus
            value={name}
            maxLength={SOCIAL_GROUP_NAME_MAX}
            placeholder="例如：Beauty100 美妝組"
            onChange={(event) => setName(event.target.value)}
            className="h-9 bg-white text-[13px]"
            aria-label="組名"
          />
        </FormField>
        <FormField label="說明" hint="選填">
          <Input
            value={description}
            maxLength={SOCIAL_DESCRIPTION_MAX}
            placeholder="這組負責的內容方向（例：美妝、護膚、成分與保養話題）"
            onChange={(event) => setDescription(event.target.value)}
            className="h-9 bg-white text-[13px]"
            aria-label="組說明"
          />
        </FormField>
        {error && <InlineAlert>{error}</InlineAlert>}
      </form>
    </FormDialog>
  );
}

// ============================================================
// 改名
// ============================================================

export function RenameGroupDialog({
  open,
  onClose,
  currentName,
  existingNames,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  currentName: string;
  existingNames: readonly string[];
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(currentName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName(currentName);
      setError('');
      setBusy(false);
    }
  }, [open, currentName]);

  const nameProblem = useMemo(
    () => validateSocialGroupName(name, { existing: existingNames, selfName: currentName }),
    [name, existingNames, currentName],
  );

  const submit = async () => {
    if (nameProblem) {
      setError(nameProblem);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(name);
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '改名失敗');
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
      size="md"
      icon={<Pencil size={16} className="text-teal-600" />}
      title="組改名"
      description="改名後已生成的稿件不受影響，之後的內容會帶上新組名。"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            size="sm"
            onClick={() => void submit()}
            disabled={busy || Boolean(nameProblem) || name.trim() === currentName}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Pencil size={13} />}
            儲存
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormField label="新的組名">
          <Input
            autoFocus
            value={name}
            maxLength={SOCIAL_GROUP_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
            className="h-9 bg-white text-[13px]"
            aria-label="新的組名"
          />
        </FormField>
        {error && <InlineAlert>{error}</InlineAlert>}
      </form>
    </FormDialog>
  );
}

// ============================================================
// 歸檔／還原
// ============================================================

export function ArchiveGroupDialog({
  open,
  onClose,
  groupName,
  accountCount,
  blockedReason,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  groupName: string;
  accountCount: number;
  /** 非空代表不能歸檔（例如只剩這一組） */
  blockedReason?: string | null;
  onSubmit: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setError('');
      setBusy(false);
    }
  }, [open]);

  const submit = async () => {
    if (blockedReason) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit();
      onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '歸檔失敗');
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
      size="md"
      icon={<Archive size={16} className="text-rose-600" />}
      title={`歸檔「${groupName}」？`}
      description="帳號與歷史紀錄都會保留，但這個組之後不會再收到新內容。"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void submit()}
            disabled={busy || Boolean(blockedReason)}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
            確認歸檔
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          這組目前有 <strong className="font-semibold text-[#0d1a2d]">{accountCount}</strong> 個帳號。
          歸檔後可在頁面底部「已歸檔」把它還原；要移除帳號請用「編輯組」。
        </p>
        {blockedReason && <InlineAlert tone="warn">{blockedReason}</InlineAlert>}
        {error && <InlineAlert>{error}</InlineAlert>}
      </div>
    </FormDialog>
  );
}

export function RestoreGroupButton({ busy, onRestore }: { busy?: boolean; onRestore: () => void }) {
  return (
    <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={busy} onClick={onRestore}>
      {busy ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
      還原
    </Button>
  );
}

// ============================================================
// 純新增帳號（「帳號」分頁用；不加入任何組）
// ============================================================

export function CreateAccountsDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  /** 回傳成功建立的數量與逐筆錯誤；不負責 toast */
  onSubmit: (rows: CreateSocialAccountInput[]) => Promise<{
    created: number;
    errors: { handle: string; message: string }[];
  }>;
}) {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [platform, setPlatform] = useState<SocialPlatformKey>('instagram');
  const [loginStatus, setLoginStatus] = useState<SocialLoginStatus>('unknown');
  const [rows, setRows] = useState<{ platform: SocialPlatformKey; name: string; handle: string }[]>([
    { platform: 'instagram', name: '', handle: '' },
  ]);
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issues, setIssues] = useState<string[]>([]);

  useEffect(() => {
    if (!open) {
      setMode('single');
      setPlatform('instagram');
      setLoginStatus('unknown');
      setRows([{ platform: 'instagram', name: '', handle: '' }]);
      setLines('');
      setError('');
      setIssues([]);
      setBusy(false);
    }
  }, [open]);

  const parsed = useMemo(() => parseBulkAccountLines(lines, platform), [lines, platform]);

  /** 逐一新增：只留填了賬號 ID 的列，並去掉同平台重複 */
  const singleRows = useMemo(
    () =>
      rows
        .map((row) => ({ ...row, handle: normalizeSocialHandle(row.handle) }))
        .filter((row) => row.handle.length > 0)
        .filter(
          (row, index, list) =>
            list.findIndex((item) => item.platform === row.platform && item.handle === row.handle) === index,
        ),
    [rows],
  );

  const pendingCount = mode === 'single' ? singleRows.length : parsed.rows.length;

  /** 只移除「已成功建立」的行；格式錯誤與伺服器回報失敗的行留在原處 */
  const removeCreatedLines = (errors: { handle: string }[]) => {
    const failed = new Set(errors.map((entry) => normalizeSocialHandle(entry.handle).toLocaleLowerCase()));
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

  const removeCreatedRows = (errors: { handle: string }[]) => {
    const failed = new Set(errors.map((entry) => normalizeSocialHandle(entry.handle).toLocaleLowerCase()));
    setRows((current) =>
      current.filter((row) => {
        const handle = normalizeSocialHandle(row.handle).toLocaleLowerCase();
        if (!handle) return true;
        return failed.has(handle);
      }),
    );
  };

  const submit = async () => {
    if (pendingCount === 0) {
      setIssues(mode === 'bulk' ? parsed.problems : []);
      setError(
        mode === 'single'
          ? '請至少填一個賬號 ID（例如 beauty100.hk）。'
          : parsed.problems.length > 0
            ? '新增賬號的內容有問題，請看下方說明。'
            : '請至少輸入一行平台賬號。',
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload: CreateSocialAccountInput[] =
        mode === 'single'
          ? singleRows.map((row) => ({
              platform: row.platform,
              handle: row.handle,
              displayName: row.name.trim() || null,
              loginStatus: 'unknown' as SocialLoginStatus,
            }))
          : parsed.rows.map((row) => ({ ...row, loginStatus }));
      const result = await onSubmit(payload);
      const serverIssues = result.errors.map((entry) => `@${entry.handle}：${entry.message}`);
      const nextIssues = [...(mode === 'bulk' ? parsed.problems : []), ...serverIssues];
      setIssues(nextIssues);
      if (result.created > 0) {
        if (mode === 'bulk') removeCreatedLines(result.errors);
        else removeCreatedRows(result.errors);
      }
      if (result.created > 0 && nextIssues.length === 0) onClose();
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : '新增失敗');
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
      icon={<Plus size={16} className="text-teal-600" />}
      title="新增社媒賬號"
      description="預設可以一筆一筆加；熟悉的人也可以切到「批次貼上」。新賬號建立後再到分組把它們加進來。"
      footer={
        <>
          <span className={MUTED}>
            {pendingCount > 0 ? `將新增 ${pendingCount} 個賬號` : '尚未輸入賬號'}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              取消
            </Button>
            <Button size="sm" onClick={() => void submit()} disabled={busy || pendingCount === 0}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              新增
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex gap-1 border-b border-slate-200">
          {([
            { id: 'single' as const, label: '逐一新增' },
            { id: 'bulk' as const, label: '批次貼上' },
          ]).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id);
                setError('');
                setIssues([]);
              }}
              className={
                ' -mb-px border-b-2 px-2.5 py-1.5 text-[12px] font-semibold transition-colors ' +
                (mode === item.id
                  ? 'border-teal-600 text-[#0d1a2d]'
                  : 'border-transparent text-slate-500 hover:text-[#0d1a2d]')
              }
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === 'single' ? (
          <div className="space-y-2">
            {rows.map((row, index) => (
              <div
                key={index}
                className="grid gap-1.5 rounded-md border border-slate-200 bg-slate-50/60 p-2 sm:grid-cols-[120px_1fr_1fr_auto]"
              >
                <Select
                  value={row.platform}
                  onValueChange={(value) =>
                    setRows((current) =>
                      current.map((item, i) =>
                        i === index ? { ...item, platform: value as SocialPlatformKey } : item,
                      ),
                    )
                  }
                >
                  <SelectTrigger className="h-8 bg-white text-[12px]" aria-label={`第 ${index + 1} 個平台`}>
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
                <Input
                  value={row.name}
                  onChange={(event) =>
                    setRows((current) =>
                      current.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)),
                    )
                  }
                  placeholder="顯示名稱（如 Beauty100 官方）"
                  className="h-8 bg-white text-[12px]"
                  aria-label={`第 ${index + 1} 個顯示名稱`}
                />
                <Input
                  value={row.handle}
                  onChange={(event) =>
                    setRows((current) =>
                      current.map((item, i) => (i === index ? { ...item, handle: event.target.value } : item)),
                    )
                  }
                  placeholder="賬號 ID（如 beauty100.hk）"
                  className="h-8 bg-white font-mono text-[12px]"
                  aria-label={`第 ${index + 1} 個賬號 ID`}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 px-0 text-slate-400 hover:text-rose-600"
                  disabled={rows.length <= 1}
                  onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                  aria-label="移除這一列"
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 px-2 text-[11.5px]"
              onClick={() =>
                setRows((current) => [
                  ...current,
                  { platform: current[current.length - 1]?.platform ?? 'instagram', name: '', handle: '' },
                ])
              }
            >
              <Plus size={11} /> 再加一筆
            </Button>
            <p className={MUTED}>
              賬號 ID 就是平台上的 @handle（不用打 @）。同平台同 ID 不會重複建立。
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-3">
              <FormField label="平台">
                <Select value={platform} onValueChange={(value) => setPlatform(value as SocialPlatformKey)}>
                  <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="批次新增平台">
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
              <FormField label="預設狀態">
                <Select value={loginStatus} onValueChange={(value) => setLoginStatus(value as SocialLoginStatus)}>
                  <SelectTrigger className="h-9 bg-white text-[13px]" aria-label="批次新增預設狀態">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOGIN_STATUS_OPTIONS.map((status) => (
                      <SelectItem key={status} value={status}>
                        {loginStatusMeta(status).label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <FormField label="賬號清單" hint="每行一個；也支援「顯示名稱 | @handle」">
              <Textarea
                value={lines}
                onChange={(event) => setLines(event.target.value)}
                placeholder={'beauty100.hk\nBeauty100 編輯室 | beauty100.editor'}
                className="min-h-[96px] bg-white font-mono text-[12.5px]"
                aria-label="每行一個平台賬號"
              />
            </FormField>
          </div>
        )}

        {error && <InlineAlert>{error}</InlineAlert>}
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
