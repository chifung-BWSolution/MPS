import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CrudModal } from '@/components/ui/crud-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RequiredMark } from '@/components/ui/required-mark';
import { Textarea } from '@/components/ui/textarea';
import { DEV_RULE_SCOPES, DEV_RULE_TYPES } from '@/lib/devRules';
import {
  emptyInternalSkillDraft,
  extraFilesFromSkillFiles,
  type InternalSkillDraft,
} from '@/lib/devSkills/internal';
import type { DevSkillRecord } from '@/lib/devSkills/types';

export function DevSkillEditorDialog({
  open,
  skill,
  defaultType,
  defaultScope,
  onClose,
  onSave,
}: {
  open: boolean;
  skill: DevSkillRecord | null;
  defaultType: string;
  defaultScope: string;
  onClose: () => void;
  onSave: (draft: InternalSkillDraft, existingId?: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}) {
  const [draft, setDraft] = useState<InternalSkillDraft>(() => emptyInternalSkillDraft(defaultType, defaultScope));
  const [saving, setSaving] = useState(false);
  const editing = Boolean(skill);

  useEffect(() => {
    if (!open) return;
    if (skill) {
      setDraft({
        skillName: skill.skillName,
        title: skill.title,
        description: skill.description,
        type: skill.type,
        scope: skill.scope,
        skillMarkdown: skill.files['SKILL.md'] ?? '',
        extraFiles: extraFilesFromSkillFiles(skill.files),
      });
      return;
    }
    setDraft(emptyInternalSkillDraft(
      DEV_RULE_TYPES.some((item) => item.id === defaultType) ? defaultType : DEV_RULE_TYPES[0]?.id ?? 'system',
      DEV_RULE_SCOPES.some((item) => item.id === defaultScope) ? defaultScope : DEV_RULE_SCOPES[0]?.id ?? 'process',
    ));
  }, [defaultScope, defaultType, open, skill]);

  const close = () => {
    if (saving) return;
    onClose();
  };

  const handleSave = async () => {
    setSaving(true);
    const result = await onSave(draft, skill?.id);
    setSaving(false);
    if (result.ok === false) {
      toast.error(editing ? '更新 skill 失敗' : '新增 skill 失敗', { description: result.error });
      return;
    }
    toast.success(editing ? '已更新 skill' : '已新增 skill');
    onClose();
  };

  return (
    <CrudModal isOpen={open} onClose={close} title={editing ? '編輯內部 Skill' : '新增 Skill'} size="lg">
      <div className="space-y-4">
        <p className="text-[13px] leading-5 text-muted-foreground">
          內部 skill 不連 GitHub。請直接貼上繁體中文的 SKILL.md。
        </p>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            Skill 名稱<RequiredMark />
          </label>
          <Input
            value={draft.skillName}
            disabled={editing}
            onChange={(event) => setDraft((prev) => ({ ...prev, skillName: event.target.value }))}
            placeholder="adversarial-security-verification"
            className="h-9 text-[13px]"
          />
        </div>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            標題<RequiredMark />
          </label>
          <Input
            value={draft.title}
            onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
            className="h-9 text-[13px]"
          />
        </div>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            說明<RequiredMark />
          </label>
          <Textarea
            value={draft.description}
            onChange={(event) => setDraft((prev) => ({ ...prev, description: event.target.value }))}
            className="min-h-[72px] text-[13px]"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              開發類型<RequiredMark />
            </label>
            <select
              value={draft.type}
              onChange={(event) => setDraft((prev) => ({ ...prev, type: event.target.value }))}
              className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
            >
              {DEV_RULE_TYPES.map((type) => (
                <option key={type.id} value={type.id}>{type.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
              範圍<RequiredMark />
            </label>
            <select
              value={draft.scope}
              onChange={(event) => setDraft((prev) => ({ ...prev, scope: event.target.value }))}
              className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
            >
              {DEV_RULE_SCOPES.map((scope) => (
                <option key={scope.id} value={scope.id}>{scope.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
            SKILL.md<RequiredMark />
          </label>
          <Textarea
            value={draft.skillMarkdown}
            onChange={(event) => setDraft((prev) => ({ ...prev, skillMarkdown: event.target.value }))}
            className="min-h-[240px] font-mono text-[12.5px] leading-5"
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium text-muted-foreground">其他檔案</p>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, extraFiles: [...prev.extraFiles, { path: '', contents: '' }] }))}
              className="rounded-md px-2 py-1 text-[12.5px] text-[#0d1a2d] hover:bg-[rgba(13,26,45,0.06)]"
            >
              新增檔案
            </button>
          </div>
          {draft.extraFiles.map((file, index) => (
            <div key={`extra-${index}`} className="space-y-2 rounded-md border border-border px-3 py-2">
              <Input
                value={file.path}
                onChange={(event) => setDraft((prev) => ({
                  ...prev,
                  extraFiles: prev.extraFiles.map((item, itemIndex) => (
                    itemIndex === index ? { ...item, path: event.target.value } : item
                  )),
                }))}
                placeholder="reference.md"
                className="h-9 text-[13px]"
              />
              <Textarea
                value={file.contents}
                onChange={(event) => setDraft((prev) => ({
                  ...prev,
                  extraFiles: prev.extraFiles.map((item, itemIndex) => (
                    itemIndex === index ? { ...item, contents: event.target.value } : item
                  )),
                }))}
                className="min-h-[96px] font-mono text-[12.5px] leading-5"
              />
              <button
                type="button"
                onClick={() => setDraft((prev) => ({
                  ...prev,
                  extraFiles: prev.extraFiles.filter((_, itemIndex) => itemIndex !== index),
                }))}
                className="rounded-md px-2 py-1 text-[12.5px] text-rose-700 hover:bg-rose-50"
              >
                刪除此檔
              </button>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" disabled={saving} onClick={close}>取消</Button>
          <Button
            className="bg-teal-600 text-white hover:bg-teal-700"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? '儲存中…' : '儲存'}
          </Button>
        </div>
      </div>
    </CrudModal>
  );
}
