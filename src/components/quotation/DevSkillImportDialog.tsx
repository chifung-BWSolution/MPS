import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CrudModal } from '@/components/ui/crud-modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RequiredMark } from '@/components/ui/required-mark';
import { DEV_RULE_SCOPES, DEV_RULE_TYPES } from '@/lib/devRules';
import { discoverGitHubSkills, translateGitHubSkills, DevSkillImportError } from '@/lib/devSkillsApi';
import type { DiscoveredSkillPreview, TranslatedSkillPreview } from '@/lib/devSkills/types';
import type { DevSkillClass } from '@/hooks/useDevSkills';

type Step = 'url' | 'pick' | 'preview';

export function DevSkillImportDialog({
  open,
  onClose,
  onSave,
  defaultType,
  defaultScope,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (
    skills: TranslatedSkillPreview[],
    classification: DevSkillClass,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  defaultType: string;
  defaultScope: string;
}) {
  const [step, setStep] = useState<Step>('url');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<DiscoveredSkillPreview[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<TranslatedSkillPreview[]>([]);
  const [status, setStatus] = useState('');
  const [typeId, setTypeId] = useState(defaultType);
  const [scopeId, setScopeId] = useState(defaultScope);

  useEffect(() => {
    if (!open) return;
    setTypeId(DEV_RULE_TYPES.some((item) => item.id === defaultType) ? defaultType : DEV_RULE_TYPES[0]?.id ?? 'system');
    setScopeId(DEV_RULE_SCOPES.some((item) => item.id === defaultScope) ? defaultScope : DEV_RULE_SCOPES[0]?.id ?? 'process');
  }, [defaultScope, defaultType, open]);

  const reset = () => {
    setStep('url');
    setUrl('');
    setBusy(false);
    setFound([]);
    setSelected([]);
    setPreview([]);
    setStatus('');
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const handleDiscover = async () => {
    setBusy(true);
    try {
      const result = await discoverGitHubSkills(url.trim());
      setFound(result.skills);
      setSelected(result.skills.map((skill) => skill.skillPath));
      setStep('pick');
    } catch (error) {
      const message = error instanceof DevSkillImportError ? error.message : '找不到 skill';
      toast.error('無法讀取 GitHub', { description: message });
    } finally {
      setBusy(false);
    }
  };

  const handleTranslate = async () => {
    if (selected.length === 0) {
      toast.error('請選擇要加入的 skill');
      return;
    }
    setBusy(true);
    setStatus('開始翻譯…');
    try {
      const chosen = found.filter((skill) => selected.includes(skill.skillPath));
      const skills = await translateGitHubSkills(url.trim(), chosen, setStatus);
      setPreview(skills);
      setStep('preview');
    } catch (error) {
      const message = error instanceof DevSkillImportError ? error.message : '翻譯失敗';
      toast.error('無法譯成繁體中文', { description: message });
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    setBusy(true);
    const result = await onSave(preview, { type: typeId, scope: scopeId });
    setBusy(false);
    if (!result.ok) {
      toast.error('儲存 skill 失敗', { description: result.error });
      return;
    }
    toast.success(`已加入 ${preview.length} 個 skill`);
    reset();
    onClose();
  };

  return (
    <CrudModal isOpen={open} onClose={close} title="從 GitHub 加入 Skill" size="lg">
      <div className="space-y-4">
        {step === 'url' ? (
          <>
            <p className="text-[13px] leading-5 text-muted-foreground">
              貼上 GitHub 網址。系統會找出裡面的 SKILL.md，譯成繁體中文後才加入。
            </p>
            <Input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/supabase/agent-skills"
              className="h-9 text-[13px]"
            />
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={close}>取消</Button>
              <Button
                className="bg-teal-600 text-white hover:bg-teal-700"
                disabled={busy || !url.trim()}
                onClick={() => void handleDiscover()}
              >
                {busy ? '搜尋中…' : '找出 Skill'}
              </Button>
            </div>
          </>
        ) : null}

        {step === 'pick' ? (
          <>
            <p className="text-[13px] text-muted-foreground">找到 {found.length} 個 skill。勾選要加入的項目。</p>
            <ul className="max-h-[360px] space-y-2 overflow-y-auto">
              {found.map((skill) => (
                <li key={skill.skillPath || skill.skillName} className="rounded-md border border-border px-3 py-2">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selected.includes(skill.skillPath)}
                      onChange={() => {
                        setSelected((current) => (
                          current.includes(skill.skillPath)
                            ? current.filter((item) => item !== skill.skillPath)
                            : [...current, skill.skillPath]
                        ));
                      }}
                    />
                    <span>
                      <span className="block text-[13px] font-medium text-[#0d1a2d]">{skill.skillName}</span>
                      <span className="mt-0.5 block text-[12px] leading-5 text-muted-foreground">
                        {skill.description || skill.skillPath || '根目錄 skill'}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {busy && status ? <p className="text-[13px] text-muted-foreground">{status}</p> : null}
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={() => setStep('url')}>返回</Button>
              <Button
                className="bg-teal-600 text-white hover:bg-teal-700"
                disabled={busy || selected.length === 0}
                onClick={() => void handleTranslate()}
              >
                {busy ? '翻譯中…' : '譯成繁體中文'}
              </Button>
            </div>
          </>
        ) : null}

        {step === 'preview' ? (
          <>
            <p className="text-[13px] text-muted-foreground">確認譯文後才寫入。下載安裝時會用這份繁體中文檔。</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-muted-foreground">
                  開發類型<RequiredMark />
                </label>
                <select
                  value={typeId}
                  onChange={(event) => setTypeId(event.target.value)}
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
                  value={scopeId}
                  onChange={(event) => setScopeId(event.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-white px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-teal-600"
                >
                  {DEV_RULE_SCOPES.map((scope) => (
                    <option key={scope.id} value={scope.id}>{scope.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <ul className="max-h-[360px] space-y-3 overflow-y-auto">
              {preview.map((skill) => (
                <li key={skill.skillPath || skill.skillName} className="rounded-md border border-border px-3 py-2">
                  <p className="text-[13px] font-medium text-[#0d1a2d]">{skill.title}</p>
                  <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{skill.description}</p>
                  <p className="mt-1 text-[12px] text-muted-foreground">{Object.keys(skill.files).length} 個檔案 · {skill.skillName}</p>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={() => setStep('pick')}>返回</Button>
              <Button
                className="bg-teal-600 text-white hover:bg-teal-700"
                disabled={busy || preview.length === 0}
                onClick={() => void handleSave()}
              >
                {busy ? '儲存中…' : '加入'}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </CrudModal>
  );
}
